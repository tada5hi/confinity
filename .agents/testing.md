# Testing

## Setup

- **Runner**: [Vitest](https://vitest.dev) 5 (config at `test/vitest.config.ts`).
- **Test location**: `test/unit/**/*.{test,spec}.{js,ts}` (the `include` glob).
- **Fixtures**: `test/data/config/` — real config files and secret files.
- **Coverage**: v8 provider (`@vitest/coverage-v8`), over `src/**`.
- **Validators in tests**: zod schemas wrapped with `createValidator` from `@validup/zod` (both devDependencies), plus hand-written validup validators where a test needs a validator without `describe()` or an async one.

## Running Tests

```bash
npm run test              # run all tests once
npm run test:coverage     # run once with coverage (thresholds enforced)

# a single file / pattern:
npm run test -- test/unit/config.spec.ts
npm run test -- -t "groups"
```

Both scripts pass `--run`, so Vitest executes once and exits. `tsconfig.json` includes `src/` and `test/`, so `npm run typecheck` checks the specs too.

## Test Layers

| File                        | Boundary                                                                                       |
|-----------------------------|------------------------------------------------------------------------------------------------|
| `test/unit/config.spec.ts`  | `defineConfig` / `Config` end to end: precedence, files, the combined `ConfigError`, `required`, groups, `*_FILE`, construction errors, result isolation, async validators. |
| `test/unit/schema.spec.ts`  | The single passes and entry helpers: file tree, env reads and readers, defaults, merge, mounting, unknown paths, reader inference, JSON Schema export, document path collisions per pass. |
| `test/unit/walk.spec.ts`    | The internal schema walk: `visitSchema`, `indexSchema` and its collision messages. |
| `test/unit/required.spec.ts`| `assertSchemaRequired` / `findSchemaRequiredMissing` over hand-layered passes, and `rejectEmpty`. |
| `test/unit/presence.spec.ts`| The internal presence module: what counts as supplied, and `findSchemaGroupMissing`.       |
| `test/unit/typescript.spec.ts` | TypeScript config files through locter: syntax Node cannot strip, a throwing config, the README's reload recipe. |
| `test/unit/types.spec.ts`   | Declaration types: `@ts-expect-error` cases enforced by `npm run typecheck`, plus declarations that must compile. |

`config.spec.ts` pins every load behaviour for both twins through its `loadBoth` / `failBoth` helpers, which run `loadSync` and `load` and assert they agree. Use them for any new `Config` behaviour.

## Fixtures (`test/data/config/`)

Config files layered by the `Config` tests (`base.yml`, `local.json`, `app.conf`, `module.mjs`, `token.json`, `nested.yml` for section locations and `smtp.yml` for a partly supplied section), TypeScript modules (`enum.ts`, `throwing.ts`), edge cases (`broken.json` for `LoadError`, `scalar.yml` for the non-object skip, `proto.json` for prototype-key stripping) and `*_FILE` secrets (`secret.txt`, `secret-crlf.txt`, `blank.txt`). Tests load with `cwd` set to this directory. Add a fixture here rather than mocking file I/O; a missing file is a valid fixture by name alone, since `Config` skips it.

## Testing Philosophy

- Assert the documented contract (see [architecture.md](architecture.md)), not whatever the code happens to do; a failing test may mean a real bug.
- An error-path test should also assert that no config value appears in the message or issues.
- Do not certify behaviour through a stub that can express what the real dependency cannot (a plain `{ default: … }` object is not a module record); use a real fixture for anything locter brands or parses.
- Test each pass at its own boundary (`schema.spec.ts`) and the composition through `Config` (`config.spec.ts`).

## Code Coverage

`npm run test:coverage` fails if branches, functions, lines or statements drop below **80%** (`test.coverage.thresholds` in `test/vitest.config.ts`). Add tests with new code paths; never lower the thresholds.

## CI Pipeline

GitHub Actions (`.github/workflows/main.yml`) on push/PR to `develop`, `master`, `next`, `beta`, `alpha`, on Node 24:

```
Install ──┬─► Build ──┬─► Lint
          │           └─► Test  (npm run test)
          └─► Typecheck  (npm run typecheck)
```

Typecheck runs separately because **tsdown does not fail on type errors**. Releases are handled by `.github/workflows/release.yml` (release-please) on `master`, see [conventions.md](conventions.md).
