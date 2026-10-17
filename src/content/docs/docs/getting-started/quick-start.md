---
title: Quick start
description: Set up Valence in an existing web and Flutter project with one command, then build the host and ship your first signed bundle.
sidebar:
  order: 1
---

This page takes a project with a web app and (optionally) a Flutter app to a working Valence setup.

:::caution[Android today, iOS experimental]
Everything in Valence has been built and run on **Android** — real devices and emulators. The **iOS** paths are specified and implemented but **nobody has run them**, because there is no Apple hardware on the machines Valence is developed and tested on. Keep them; just don't plan around them being proven. If you ship to iOS first, you are the first, and the host tests and [§8 test matrix](/docs/reference/spec/) are what you have.
:::


**The wizard takes a few minutes.** Getting to a running app also needs the Flutter host, which is either one `/valence init` run or a real implementation job — see [build the host](#build-the-host) before you plan your day.

## Requirements

- **Node.js 22.13 or later.** The CLI is plain Node with no dependencies. It uses `node:crypto`, `node:sqlite` and `node:util`.
- **A web app that builds to static files.** SvelteKit, a Next.js static export, Astro and Vite are detected automatically. Any single-page app that outputs static files works.
- **Flutter**, for the host. If you do not have a Flutter project yet, the wizard uses `mobile/`.
- **Claude Code**, for the Flutter host. The CLI works fine without it, but the CLI does not produce the host: `/valence init` is the generated path, and the alternative is implementing [the spec](/docs/reference/spec/) yourself.

## Run the wizard

From your project root:

```sh
npm create valence@latest
```

The wizard sets up everything that does not need AI, in a few seconds:

1. **Detects** your web app, its package manager, an existing Flutter project and your app id. It only asks for what it cannot detect.
2. **Writes** `valence/valence.config.json`, the bridge schema and the web bridge client. It also adds `.gitattributes` and `.gitignore` entries.
3. **Generates** an Ed25519 signing key **outside the repo**, and the typed bridge code for Dart and TypeScript.
4. **Installs** the `/valence` Claude Code skill and its agents into `.claude/`, or into `~/.claude/` with `--global`.
5. **Offers to launch** `claude "/valence init"`, which builds the Flutter host, wires your web app, runs the tests and has a separate reviewer agent check the result.

It is safe to run again. It never overwrites your config, your schema or files you have edited. Pass `--yes` to accept the detected defaults without prompts, for example in CI.

Two things it deliberately leaves to you:

- **Your buckets.** It writes `"data": {}` and `"writable": []`, because it cannot guess them. Name them in `valence/valence.config.json` and re-run `codegen` before `seed`: `seed` validates against `data`, `bundle` writes `requires.data` from it, and `codegen` compiles `writable` into the host, so nothing can store anything until they are declared. See [configuration](/docs/reference/config/).
- **`shim.ts`.** Only `bridge.g.ts` and `client.ts` are written. The shim is the browser-fallback half, and it is yours: see [the web app guide](/docs/guides/web-app/#use-the-same-build-as-a-website).

### Wizard options

| Option | Meaning |
|---|---|
| `-y`, `--yes` | Accept the detected defaults, no prompts. |
| `--web <dir>` | Which web app to use. Required when there are several and no prompt. |
| `--host <dir>` | Flutter host directory. Default: the existing Flutter app, otherwise `mobile`. |
| `--app-id <id>` | For example `com.company.app`. |
| `--ota <url>` | The static host for signed bundles. |
| `--sync <url>` | The sync API base URL. |
| `--global` | Install the skill and agents into `~/.claude` instead of `./.claude`. |
| `--force` | Replace locally edited skill, agent and `valence.mjs` files. |
| `--no-launch` | Do not offer to start Claude Code. |
| `--root <dir>` | The project root. Default: the current directory. |

## Build the host

If you use Claude Code, run this **in a new session**:

```sh
claude "/valence init"
```

The skill is installed into `.claude/` during the wizard's run, and a Claude Code session that was already open does not pick up a skill that appeared mid-session — `/valence` will come back as an unknown skill until you start a fresh one. The command above starts one.

`/valence init` uses three kinds of agents: a docs scout that checks the current Flutter and store documentation, two builders working in parallel on the Flutter host and the web side, and a separate reviewer agent that checks the result. It finishes by writing an `AGENTS.md` section so every later contributor follows the same rules. It needs an interactive session with subagents available; if yours cannot spawn agents, `SKILL.md` has a single-agent order to follow instead.

### Without Claude Code

The spec is the contract, and it is complete enough to build from — beta testers wrote working hosts from it with no access to the Valence source. Be realistic about the size, though: it is around 1,500 lines of Dart implementing a signature check order, an activation state machine, a content-addressed store, a loopback server and an incremental sync engine.

Start at [**the spec**](/docs/reference/spec/), which links the normative `contracts.md`, maps every section to the page that explains it, and lists the acceptance criteria your host has to meet.

## Ship the first release

1. Build your web app so its output exists at the path in `web.out`.
2. Build the built-in bundle that ships inside the app, for the store submission:

   ```sh
   node valence/valence.mjs bundle --store
   ```

3. Build and submit the Flutter app.
4. After that, every UI change is an over-the-air release. See [Releasing](/docs/guides/releasing/).

## Other commands

```sh
npx create-valence@latest update    # update the vendored CLI, skill and agents
npx create-valence doctor           # quick health check
npx create-valence codegen --check  # any CLI command: keygen | codegen | bundle | verify | pointer | seed | version
```

For the full audit, run `claude "/valence doctor"`. See the [CLI reference](/docs/reference/cli/).

## Next steps

- Read [How Valence works](/docs/getting-started/concepts/) to see which kind of change travels how.
- Exercise the update and sync paths on your own machine first: [testing OTA and sync locally](/docs/guides/local-testing/).
- Wire your web code to native features with the [web app guide](/docs/guides/web-app/).
