# movo website

Use the repository's [Node version](../.node-version) and Bun 1.4.4. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run --cwd website dev
```

Open `/` or `/pl/`. To check types, build the static site and inspect the output locally, run the following commands.

```sh
bun run --cwd website check
bun run --cwd website preview
```

The root `bun run check` also builds the website. Building requires the public [latest release](https://github.com/404brtk/movo/releases/latest) and fails if any of the three expected installers is absent. Set a read-only `GITHUB_TOKEN` in the build environment if needed. The unit tests for parsing releases and detecting platforms run offline with `bun run test tests/unit/website`.

The site reads the latest release only at build time. The [Website workflow](../.github/workflows/website.yml) therefore rebuilds it on Cloudflare after each published release. It needs a [Deploy Hook](https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/) for `main`, with its URL stored in the repository secret `CLOUDFLARE_DEPLOY_HOOK`. To rebuild manually, run **Actions → Website → Run workflow**.

The application uses TypeScript 7. The website pins TypeScript 6 for [Astro's checker](https://github.com/withastro/astro/tree/main/packages/astro/src/cli/check). Keep Bun's isolated installation. [bunfig.toml](../bunfig.toml) exposes the transitive native dependencies used by [desktop packaging](../tooling/desktop/prepare.ts).
