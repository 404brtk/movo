# movo

A local browser application for managing media and optional local transcription.

## Project constraints

- Node runs the application and tooling. Bun manages packages and invokes scripts. Keep one root lockfile and use the workspace catalog for shared dependency versions.
- Browser code belongs in `src/web`, server code in `src/server`, and browser-safe contracts in `src/shared`. Browser imports of server definitions must be type-only.
- Hono owns HTTP, Effect owns backend orchestration and shared schemas, and Drizzle owns SQLite. Validate external inputs and process output with Effect Schema.
- TanStack Query owns cached backend data, Router owns navigable URL state, and React owns temporary UI state. Keep each value in one owner.
- Use shadcn with Base UI, Tailwind and Hugeicons. Keep `components.json` consistent with generated components.
- Authored code is comment-free: explain intent with names, structure and tests. Generate `src/web/routeTree.gen.ts` through the routing tools rather than editing it; its lint exemption is specific to that file.
- Jobs continue independently of browser requests. Invoke external executables with argument arrays, and keep managed files separate from imported originals.
- Model weights are optional at startup and downloaded only through an explicit action. Ordinary tests run without model downloads, media websites or credentials.

## Website

- The Astro workspace lives in `website/`. Keep its English and Polish messages together in `website/src/i18n`.
- Use the shared `src/web/theme.css` and import UI components directly from `@/components/ui`. Keep shared controls independent of application routing, cached data and backend services.
- Render static sections at build time. Hydrate only interactive islands. Keep sample transcript language separate from the page language.
- Run `bun run --cwd website check` for website changes. The static build checks the latest public GitHub release. See [website setup](website/README.md).

## Keyboard shortcuts

- Name a shortcut by its key codes, such as `Control+KeyF`, `Escape` or `F2`. The components in `src/web/components/ui/shortcut.tsx` turn it into the platform's labels.
- In menus and dropdown lists, show the shortcut as plain text: pass `shortcut` to `DropdownMenuItem`, or use `MenuShortcut` in other lists. Everywhere else, including buttons, tooltips, field hints and settings, show keycaps with `Shortcut`.
- In a full sentence, such as a setting description or an error message, name keys as plain text. Keycaps are for a shortcut shown on its own or beside a short label.
- For a field or editor that saves and cancels from the keyboard, show `EditingShortcuts` next to it.
- Show a shortcut only where it works, and put it in a tooltip rather than in a native `title`.

## Interface languages

- Use react-i18next with the existing feature namespaces in `src/web/locales`. Add English and Polish messages together. Use complete messages, named interpolation variables and `count` for plurals.
- Translate at render time. Keep stable IDs in state, query keys, persisted data and URLs. The interface language is independent of the selected transcript language.
- For a new fixed media error use `MediaError.fromCode`, add its English diagnostic to `src/shared/contracts/error-messages.json` and the matching Polish entry to `src/web/locales/pl/errors.json`. Use `MediaError.withParameters` when the message names a file, limit or other value.
- Job failures are stored as their English diagnostic and recognized from it when displayed, so build stored messages with `errorMessage` or `MediaError` rather than inline text. The values of `detail`, `source` and `tools` are translated too when they are diagnostics themselves.
- Generated content does not follow the interface language: summaries and chapters use the transcript's language, and Ask answers in the language of the question or the translation being read. Labels of unnamed speakers follow the interface language on screen, in copies and in exports.

## Verification

- Before adding, changing or removing a test, read [docs/testing.md](docs/testing.md). Add a test only for behavior whose breakage would matter and that no existing test covers, at the cheapest level that catches it.
- For a new lint constraint, prefer an existing Oxlint rule; otherwise follow [tooling/lint/README.md](tooling/lint/README.md) and add valid/invalid regression cases.
- While working, run only the tests of the code you change. Run `bun run check` once when the change is finished.
- When a browser flow changes, run `bun run build` and then its file with `bun run test:e2e tests/e2e/<name>.spec.ts`; CI runs the whole browser suite. Add a browser test only for a main user path or a failure that lower levels cannot show.
- Storage integration tests use real temporary SQLite databases and filesystem directories.

## Documentation

Shared documentation describes current behavior and contributor workflows. Keep exploratory research, planning history and personal notes in ignored `.agent-notes/`; shared documentation must not depend on those local files.
