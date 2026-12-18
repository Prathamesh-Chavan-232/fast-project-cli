import { randomBytes } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

// Never copied out of a template
const SKIP = new Set([
  "node_modules",
  "dist",
  ".next",
  ".turbo",
  "_deploy",
  "template.json",
  "next-env.d.ts",
  ".env",
]);

// Placeholders used inside templates
const SLUG_TOKEN = "fastproject-app";
const TITLE_TOKEN = "Fastproject App";

export function toSlug(name) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function toTitle(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

export function isEmptyDir(dir) {
  return !existsSync(dir) || readdirSync(dir).length === 0;
}

/**
 * Copies a template (plus the chosen deploy config) into `dest` and personalises it.
 * @param {{ template: import("./source.js").Template, deploy: string, dest: string, slug: string }} o
 */
export function scaffold({ template, deploy, dest, slug }) {
  cpSync(template.dir, dest, {
    recursive: true,
    filter: (src) => !SKIP.has(basename(src)) && !src.endsWith(".tsbuildinfo"),
  });

  const deployDir = join(template.dir, "_deploy", deploy);
  if (deploy !== "none" && existsSync(deployDir)) {
    cpSync(deployDir, dest, { recursive: true });
  }

  replaceInTree(dest, [
    [SLUG_TOKEN, slug],
    [TITLE_TOKEN, toTitle(slug)],
  ]);

  // .env from .env.example, with generated secrets
  const example = join(dest, ".env.example");
  if (existsSync(example)) {
    const env = readFileSync(example, "utf8").replaceAll(
      "change-me",
      randomBytes(18).toString("base64url"),
    );
    writeFileSync(join(dest, ".env"), env);
  }
}

function replaceInTree(dir, pairs) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== ".git" && entry.name !== "node_modules") replaceInTree(path, pairs);
      continue;
    }
    if (entry.name === "pnpm-lock.yaml" || statSync(path).size > 1_000_000) continue;
    const buf = readFileSync(path);
    if (buf.includes(0)) continue; // binary
    const text = buf.toString("utf8");
    let out = text;
    for (const [from, to] of pairs) out = out.replaceAll(from, to);
    if (out !== text) writeFileSync(path, out);
  }
}
