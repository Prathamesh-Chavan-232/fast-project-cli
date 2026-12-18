// Where projects come from. Three kinds of source:
//   1. fast-project-templates (recommended): your own templates, with deploy configs
//   2. official starters: hands over to create-vite, create-next-app, ...
//   3. any GitHub repo, optionally a subfolder and/or branch
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

export const DEFAULT_REPO = process.env.FASTPROJECT_REPO ?? "Prathamesh-Chavan-232/fast-project-templates";

const DAY = 24 * 60 * 60 * 1000;

/** Official generators. `args` are passed to pnpm; `target` is a folder name or ".". */
export const STARTERS = [
  { id: "create-vite", name: "Vite", description: "React, Vue, Svelte, Solid, vanilla…", args: (t) => ["create", "vite@latest", t, "--no-immediate"] },
  { id: "create-next-app", name: "Next.js", description: "official Next.js starter", args: (t) => ["create", "next-app@latest", t] },
  { id: "create-astro", name: "Astro", description: "content sites, blogs, docs", args: (t) => ["create", "astro@latest", t] },
  { id: "create-react-router", name: "React Router", description: "full-stack React (ex-Remix)", args: (t) => ["create", "react-router@latest", t] },
  { id: "create-svelte", name: "SvelteKit", description: "official Svelte CLI", args: (t) => ["dlx", "sv@latest", "create", t] },
  { id: "create-nuxt", name: "Nuxt", description: "full-stack Vue", args: (t) => ["create", "nuxt@latest", t] },
  { id: "create-t3-app", name: "T3", description: "Next.js + tRPC + Tailwind + ORM", args: (t) => ["create", "t3-app@latest", t] },
  { id: "create-hono", name: "Hono", description: "small APIs, edge runtimes", args: (t) => ["create", "hono@latest", t] },
  { id: "create-expo-app", name: "Expo", description: "React Native mobile apps", args: (t) => ["create", "expo-app@latest", t] },
];

function git(args, opts = {}) {
  return execFileSync("git", args, {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    // Fail instead of hanging on a hidden credential prompt
    env: { GIT_SSH_COMMAND: "ssh -o BatchMode=yes", ...process.env, GIT_TERMINAL_PROMPT: "0" },
    ...opts,
  });
}

/**
 * Parses user/repo[/subdir][#branch], github:user/repo…, or a github.com URL
 * (including /tree/<branch>/<subdir>). Returns null when it isn't one of those.
 */
export function parseRepo(spec) {
  const m = spec
    .trim()
    .replace(/\/+$/, "")
    .match(/^(?:github:|gh:|https:\/\/github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/([^#]+))?(?:#(.+))?$/);
  if (!m) return null;
  let [, owner, repo, subdir = "", ref] = m;
  const tree = subdir.match(/^tree\/([^/]+)(?:\/(.+))?$/);
  if (tree) [ref, subdir] = [tree[1], tree[2] ?? ""];
  if (subdir.split("/").includes("..")) return null;
  return { owner, repo, subdir, ref };
}

function clone({ owner, repo, ref }, dir) {
  const flags = ["clone", "--depth", "1", "--quiet", ...(ref ? [`--branch=${ref}`] : [])];
  try {
    git([...flags, `https://github.com/${owner}/${repo}.git`, dir]);
  } catch {
    try {
      git([...flags, `git@github.com:${owner}/${repo}.git`, dir]); // private repos
    } catch (err) {
      const why = String(err.stderr ?? err.message).trim().split("\n")[0];
      throw new Error(`Could not clone ${owner}/${repo}${ref ? `#${ref}` : ""}: ${why}`);
    }
  }
}

/** Copies a GitHub repo (or subfolder) into dest, without its git history. */
export function copyRepo(spec, dest) {
  const tmp = mkdtempSync(join(tmpdir(), "fastproject-"));
  try {
    const checkout = join(tmp, "repo");
    clone(spec, checkout);
    const from = join(checkout, spec.subdir);
    if (!existsSync(from) || !statSync(from).isDirectory()) {
      throw new Error(`No folder "${spec.subdir}" in ${spec.owner}/${spec.repo}`);
    }
    cpSync(from, dest, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (src) => basename(src) !== ".git",
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Checkout of fast-project-templates: --source / $FASTPROJECT_TEMPLATES if given,
 * otherwise a cached shallow clone refreshed at most once a day.
 */
export function resolveSource({ source, update, offline, log }) {
  const local = source ?? process.env.FASTPROJECT_TEMPLATES;
  if (local) {
    const dir = resolve(local);
    if (!existsSync(join(dir, "templates"))) throw new Error(`No templates/ folder in ${dir}`);
    return dir;
  }

  const spec = parseRepo(DEFAULT_REPO);
  if (!spec) throw new Error(`FASTPROJECT_REPO should look like user/repo, got "${DEFAULT_REPO}"`);
  const cache = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
  const dir = join(cache, "fastproject", `${spec.owner}__${spec.repo}${spec.ref ? `__${spec.ref.replaceAll("/", "_")}` : ""}`);

  if (!existsSync(join(dir, ".git"))) {
    if (offline) throw new Error("No cached templates yet, and --offline was given");
    log(`Fetching ${DEFAULT_REPO}`);
    clone(spec, dir);
  } else if (!offline) {
    const fetchHead = join(dir, ".git", "FETCH_HEAD");
    const last = statSync(existsSync(fetchHead) ? fetchHead : join(dir, ".git", "HEAD")).mtimeMs;
    if (update || Date.now() - last > DAY) {
      try {
        log("Updating cached templates");
        git(["-C", dir, "pull", "--ff-only", "--quiet"], { timeout: 15_000 });
      } catch {
        log("Could not update templates. Using the cached copy");
      }
    }
  }
  if (!existsSync(join(dir, "templates"))) throw new Error(`${DEFAULT_REPO} has no templates/ folder`);
  return dir;
}

/**
 * @typedef {{ id: string, dir: string, name: string, description: string, order: number,
 *             deploy: Record<string, string> }} Template
 * @returns {Template[]}
 */
export function listTemplates(sourceDir) {
  const root = join(sourceDir, "templates");
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "template.json")))
    .map((d) => {
      const meta = JSON.parse(readFileSync(join(root, d.name, "template.json"), "utf8"));
      return {
        id: d.name,
        dir: join(root, d.name),
        name: meta.name ?? d.name,
        description: meta.description ?? "",
        order: meta.order ?? 99,
        deploy: meta.deploy ?? { none: "" },
      };
    })
    .sort((a, b) => a.order - b.order);
}
