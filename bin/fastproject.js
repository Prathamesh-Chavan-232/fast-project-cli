#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import * as p from "@clack/prompts";
import { copyRepo, listTemplates, parseRepo, resolveSource, STARTERS } from "../src/source.js";
import { isEmptyDir, scaffold, toSlug } from "../src/scaffold.js";

const HELP = `
fastproject: start a project from your templates, an official starter, or any GitHub repo

Usage
  fastproject [name] [options]
  fastproject .            use the current (empty) directory

Options
  -t, --template <what>    one of:
                             react-spa, static, …        from fast-project-templates (recommended)
                             create-vite, create-astro…  an official starter
                             user/repo[/folder][#branch] any GitHub repo
  -d, --deploy <target>    fast-project-templates only: vercel, netlify, docker, none
  -y, --yes                use defaults instead of asking
      --no-install         skip installing dependencies
      --no-git             skip git init + first commit
  -s, --source <dir>       local fast-project-templates checkout (or set FASTPROJECT_TEMPLATES)
      --update             refresh the cached templates now
      --offline            use cached templates without checking for updates
  -l, --list               list templates and starters
  -h, --help               show this help

Examples
  fastproject my-site -t static -d netlify
  fastproject blog -t create-astro
  fastproject app -t someone/cool-starter
`;

const bail = (msg) => {
  p.cancel(msg);
  process.exit(1);
};
const unwrap = (value) => (p.isCancel(value) ? bail("Cancelled.") : value);
const attempt = (fn) => {
  try {
    return fn();
  } catch (err) {
    return bail(err.message);
  }
};

const { values: opts, positionals } = attempt(() =>
  parseArgs({
    allowPositionals: true,
    allowNegative: true,
    options: {
      template: { type: "string", short: "t" },
      deploy: { type: "string", short: "d" },
      yes: { type: "boolean", short: "y", default: false },
      install: { type: "boolean", default: true },
      git: { type: "boolean", default: true },
      source: { type: "string", short: "s" },
      update: { type: "boolean", default: false },
      offline: { type: "boolean", default: false },
      list: { type: "boolean", short: "l", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  }),
);

// Only fetched when needed, so the other sources work without it
const ownTemplates = () => listTemplates(resolveSource({ ...opts, log: (m) => p.log.info(m) }));

if (opts.help) {
  console.log(HELP);
  process.exit(0);
}

if (opts.list) {
  console.log("fast-project-templates (recommended)");
  try {
    for (const t of ownTemplates()) {
      console.log(`  ${t.id.padEnd(20)} ${t.description} [${Object.keys(t.deploy).join(", ")}]`);
    }
  } catch (err) {
    console.log(`  unavailable: ${err.message}`);
  }
  console.log("\nOfficial starters");
  for (const s of STARTERS) console.log(`  ${s.id.padEnd(20)} ${s.name}: ${s.description}`);
  console.log("\nAny GitHub repo\n  user/repo[/folder][#branch]");
  process.exit(0);
}

p.intro(" fastproject ");

// --- name / destination
const name =
  positionals[0] ??
  (opts.yes
    ? "my-app"
    : unwrap(
        await p.text({
          message: "Project name",
          placeholder: "my-app",
          defaultValue: "my-app",
          validate: (v) => (v && v !== "." && !toSlug(v) ? "Use letters or numbers" : undefined),
        }),
      ));
const inPlace = name === ".";
const slug = toSlug(inPlace ? basename(process.cwd()) : name);
if (!slug) bail(`"${name}" isn't a usable project name`);
const dest = resolve(inPlace ? "." : slug);
if (!isEmptyDir(dest)) bail(`${dest} already exists and isn't empty`);

// --- what to start from: { kind: "own" | "starter" | "github", ... }
async function choose() {
  const t = opts.template;
  if (t) {
    const starter = STARTERS.find((s) => s.id === t);
    if (starter) return { kind: "starter", starter };
    const repo = parseRepo(t);
    if (repo) return { kind: "github", repo };
    const templates = attempt(ownTemplates);
    const template = templates.find((x) => x.id === t);
    if (template) return { kind: "own", template };
    bail(`Unknown template "${t}". Run fastproject --list to see the options`);
  }

  const kind = opts.yes
    ? "own"
    : unwrap(
        await p.select({
          message: "Start from",
          options: [
            { value: "own", label: "fast-project-templates (Recommended)", hint: "your design system + deploy config" },
            { value: "starter", label: "Official starter", hint: "Vite, Next.js, Astro, SvelteKit, Expo…" },
            { value: "github", label: "GitHub repo", hint: "any user/repo" },
          ],
        }),
      );

  if (kind === "starter") {
    const starter = unwrap(
      await p.select({
        message: "Starter",
        options: STARTERS.map((s) => ({ value: s, label: s.name, hint: s.description })),
      }),
    );
    return { kind, starter };
  }
  if (kind === "github") {
    const spec = unwrap(
      await p.text({
        message: "Repo",
        placeholder: "user/repo, user/repo/folder#branch or a github.com URL",
        validate: (v) => (parseRepo(v ?? "") ? undefined : "Use user/repo[/folder][#branch]"),
      }),
    );
    return { kind, repo: parseRepo(spec) };
  }
  const templates = attempt(ownTemplates);
  const template = opts.yes
    ? templates[0]
    : unwrap(
        await p.select({
          message: "Template",
          options: templates.map((x) => ({ value: x, label: x.name, hint: x.description })),
        }),
      );
  return { kind, template };
}

const choice = await choose();
if (opts.deploy && choice.kind !== "own") bail("--deploy only works with fast-project-templates");

const run = (cmd, args, cwd = dest) => spawnSync(cmd, args, { cwd, stdio: "inherit" }).status === 0;
// Run inside the project when it exists, so Corepack uses the version it pins
const has = (cmd, cwd = process.cwd()) => spawnSync(cmd, ["--version"], { cwd, stdio: "ignore" }).status === 0;

// --- create
let label;
let deployNote;
if (choice.kind === "own") {
  const { template } = choice;
  const targets = Object.keys(template.deploy);
  if (opts.deploy && !targets.includes(opts.deploy)) {
    bail(`"${template.id}" supports deploy targets: ${targets.join(", ")}`);
  }
  const deploy =
    opts.deploy ??
    (opts.yes || targets.length === 1
      ? targets[0]
      : unwrap(
          await p.select({ message: "Deploy target", options: targets.map((t) => ({ value: t, label: t })) }),
        ));
  attempt(() => scaffold({ template, deploy, dest, slug }));
  label = template.id;
  if (template.deploy[deploy]) deployNote = [template.deploy[deploy], `Deploy (${deploy})`];
} else if (choice.kind === "starter") {
  if (!has("pnpm")) bail("Official starters need pnpm: corepack enable pnpm");
  label = choice.starter.id;
  p.log.step(`Handing over to ${label}`);
  // The generator asks its own questions
  if (!run("pnpm", choice.starter.args(inPlace ? "." : slug), process.cwd()) || isEmptyDir(dest)) {
    bail(`${label} didn't create a project`);
  }
} else {
  const { owner, repo, subdir } = choice.repo;
  label = [owner, repo, subdir].filter(Boolean).join("/");
  p.log.step(`Copying ${label}`);
  attempt(() => copyRepo(choice.repo, dest));
}
p.log.success(`Created ${relative(process.cwd(), dest) || "."} from ${label}`);

// --- install, with whichever package manager the project uses
const inDest = (f) => existsSync(join(dest, f));
const isNode = inDest("package.json");
const pm = inDest("pnpm-lock.yaml") ? "pnpm"
  : inDest("package-lock.json") ? "npm"
  : inDest("yarn.lock") ? "yarn"
  : inDest("bun.lock") || inDest("bun.lockb") ? "bun"
  : "pnpm";
// Make sure node_modules and secrets never land in the first commit
if (!inDest(".gitignore")) {
  if (inDest("_gitignore")) renameSync(join(dest, "_gitignore"), join(dest, ".gitignore"));
  else if (isNode) writeFileSync(join(dest, ".gitignore"), "node_modules\ndist\n.env\n");
}
let installed = inDest("node_modules");
if (opts.install && isNode && !installed) {
  if (has(pm, dest)) {
    p.log.step(`${pm} install`);
    installed = run(pm, ["install"]);
    if (!installed) p.log.warn(`${pm} install failed. Run it yourself`);
  } else {
    p.log.warn(`This project uses ${pm}, which isn't installed or doesn't run`);
  }
}

// --- git (some official starters already do this)
if (opts.git && !inDest(".git")) {
  try {
    const g = (...args) => execFileSync("git", args, { cwd: dest, stdio: "ignore" });
    g("init", "-q", "-b", "main");
    g("add", "-A");
    g("commit", "-q", "-m", `chore: scaffold from ${label}`);
    p.log.step("git repo initialised with first commit");
  } catch {
    p.log.warn("git init/commit failed (is git user.name/email set?)");
  }
}

// --- next steps
const scripts = isNode ? (JSON.parse(readFileSync(join(dest, "package.json"), "utf8")).scripts ?? {}) : {};
const steps = [];
if (!inPlace) steps.push(`cd ${slug}`);
if (isNode && !installed) steps.push(`${pm} install`);
if (scripts["db:up"]) steps.push(`${pm} run db:up   # start the database`);
const start = ["dev", "start"].find((s) => scripts[s]);
if (start) steps.push(`${pm} run ${start}`);
else steps.push("see its README for how to run it");
p.note(steps.join("\n"), "Next");
if (deployNote) p.note(...deployNote);
p.outro("Happy shipping 🚀");
