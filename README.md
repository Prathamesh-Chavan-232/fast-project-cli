# fastproject

One command to start a project from your own templates, an official starter, or any GitHub repo.
It then installs dependencies, makes the first git commit and prints the next steps.

```sh
fastproject                                  # asks what to start from
fastproject my-site -t static -d netlify     # fast-project-templates
fastproject blog -t create-astro             # official starter (asks its own questions)
fastproject app -t user/repo/folder#branch   # any GitHub repo
fastproject --list
```

## What you can start from

**[fast-project-templates](https://github.com/Prathamesh-Chavan-232/fast-project-templates) (recommended)**:
shared CSS reset, design tokens and dark mode, plus config for the deploy target you pick.

| Template | Deploy targets |
|---|---|
| `react-spa`: Vite + React + TS + Tailwind v4 + router | `vercel`, `netlify`, `none` |
| `static`: Vite + HTML/CSS/JS | `vercel`, `netlify`, `none` |
| `nextjs`: Next.js App Router + Tailwind v4 | `vercel`, `netlify`, `none` |
| `fullstack`: React + Express 5 + Postgres | `docker` (Compose + Caddy HTTPS), `none` |

**Official starters**: `create-vite`, `create-next-app`, `create-astro`, `create-react-router`,
`create-svelte`, `create-nuxt`, `create-t3-app`, `create-hono`, `create-expo-app`.
To add one, add a line to `STARTERS` in `src/source.js`.

**Any GitHub repo**: `user/repo[/folder][#branch]` or a github.com URL. Copied without its git history.
Installing a project can run its code, so only use repos you trust.

## Install

Needs Node ≥ 22.12, git and pnpm (`corepack enable pnpm`).

```sh
git clone git@github.com:Prathamesh-Chavan-232/fast-project-cli.git
cd fast-project-cli && pnpm install && pnpm link --global
```

## Where fast-project-templates is read from

By default, a clone cached in `~/.cache/fastproject`, refreshed at most once a day (`--update` forces it,
`--offline` skips it). While editing templates, point at your local checkout with `--source <dir>` or
`FASTPROJECT_TEMPLATES=<dir>`. `FASTPROJECT_REPO=user/repo` uses a different templates repo.

Run `fastproject --help` for all options.

## Other files here

`docker-postgres-main/`, `mongo-docker/` and `postgres_server/` are standalone database compose setups,
kept for reference. The CLI doesn't use them.
