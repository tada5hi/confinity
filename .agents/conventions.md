# Conventions

## Tooling

| Tool                          | Purpose                                                              |
|-------------------------------|----------------------------------------------------------------------|
| **TypeScript 6**              | Source language; `strict` + `noUncheckedIndexedAccess`, extends `@tada5hi/tsconfig`. |
| **[tsdown](https://tsdown.dev)** | Bundles `src/index.ts` to ESM + `.d.mts` types in one step (`build`). |
| **[Vitest](https://vitest.dev)** | Test runner + v8 coverage (see [testing.md](testing.md)).         |
| **ESLint** (`@tada5hi/eslint-config`, flat config) | Linting via `eslint.config.js` (ESLint 10 + typescript-eslint 8). |
| **commitlint** (`@tada5hi/commitlint-config`) | Enforces Conventional Commits on the `commit-msg` hook. |
| **release-please**            | Automated versioning, changelog, and release PRs from commit history. |
| **husky**                     | Git hooks; `prepare` script installs them, `.husky/commit-msg` runs commitlint. |

## Workflow

- After changing source, **build** (`npm run build`), **typecheck** (`npm run typecheck`), and **lint** (`npm run lint`); lint, typecheck, and test all run in CI and gate the branch. Note: `tsdown` (the build) does **not** fail on type errors, so `npm run typecheck` is what actually catches them.
- Run `npm run test` (and `npm run test:coverage` when touching logic) before opening a PR — coverage thresholds (80%) are enforced.
- Keep the public surface flowing through `src/index.ts`; don't export internal helpers.

## Code Style

- **Module format**: ESM only (`"type": "module"`); source and build output are both ESM.
- **Indentation**: 4 spaces, LF line endings, UTF-8, final newline (`.editorconfig`).
- **Linting**: `@tada5hi/eslint-config` (flat config) via `eslint.config.js`, ignoring `dist/**`. The config is `@stylistic`-based — prefer running `npm run lint:fix` for formatting (operator line-breaks, object-curly-newline, import list style) rather than hand-formatting.
- **File headers**: source files carry the standard copyright/license block (see existing files) — preserve it when creating new files.

## Naming Conventions

- **Files**: lowercase, single-word module names (`module.ts`, `define.ts`, `check.ts`, `types.ts`, `index.ts`).
- **Types**: PascalCase. Option/config shapes are `type` aliases (`ConfigOptions`, `ConfigLoadOptions`, `SchemaDefineOptions`).
- **Functions**: verb-first, with the subject in the name (`defineSchema`, `readSchemaFromEnv`, `buildSchemaDefaults`, `findSchemaRequiredMissing`); a `safe` prefix collects failures instead of throwing (`safeReadSchemaFromEnv`).
- **Errors**: `<Subject>Error`, all extending `ConfinityError`, one class per file under `src/errors/` (`max-classes-per-file`).

### `interface` vs `type`

- Use an **`interface` only for a contract that a class implements**, prefixed `I` and named after the class (`IConfig` → `Config`). Everything else (data shapes, option bags, unions, function types such as `Reader`, `SchemaEnvReader`) is a **`type` alias**.

## File Organization

- Each concern is a **directory** with an `index.ts` barrel: `config/`, `entry/`, `errors/`, `json-schema/`, `schema/`, `source/`, `validation/`. Types sit in the directory's `types.ts`; a class or the main function in `module.ts` (or a file named for what it does: `define.ts`, `check.ts`, `env.ts`).
- One class per file (`max-classes-per-file`).
- Internal helpers live in files the barrel does not re-export (`config/prepare.ts`, `entry/describe.ts`, `schema/walk/`, `source/getter.ts`, `utils/copy.ts`, `validation/presence/`).
- Imports inside `src/` are extensionless relative imports (`'./module'`).

## TypeScript

- `tsconfig.json` extends `@tada5hi/tsconfig` and sets: `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `noEmit: true` (tsdown emits the build), `allowImportingTsExtensions: true`, and `types: ["node"]`.
- The base config enables `strict`, `noUncheckedIndexedAccess`, and `verbatimModuleSyntax` — index accesses must be guarded (prefer `for…of`/`.map` over indexed `for` loops), and type-only imports must use `import type`.
- `"types": ["node"]` is required because the library uses Node APIs (`node:path`, `process`); without it the Node globals are not in scope.

## Commit Convention

Commits follow **[Conventional Commits](https://www.conventionalcommits.org)** and are validated by commitlint on the `commit-msg` hook:

```
<type>(<optional scope>): <subject>

# e.g.
feat: add readEnvNumber
fix(deps): bump validup to v3.1
build(deps-dev): bump vitest from 4.1.9 to 4.1.10
```

The commit `type` drives the next release version — release-please reads the history to decide `major`/`minor`/`patch`.

## Build Output

- `npm run build` runs `tsdown` (config in `tsdown.config.ts`): `entry: src/index.ts`, `format: esm`, `dts: true`, `sourcemap: true`.
- Produces `dist/index.mjs`, `dist/index.mjs.map`, and `dist/index.d.mts`. tsdown cleans `dist/` on each build.
- Runtime dependencies (`envix`, `locter`, `validup`) are treated as external and are not bundled.
- Only `dist/` is published to npm (`files` field).

## Release Process

- Automated via **release-please** (`release-please-config.json`, `.release-please-manifest.json`), run by `.github/workflows/release.yml` on push to `master`; publishing is handled by `tada5hi/monoship` through npm trusted publishing (GitHub Actions OIDC, `id-token: write`); the workflow passes no npm token.
- `release-please-config.json` uses `release-type: node`, `include-v-in-tag: true` (tags look like `v1.0.0`), and `bump-minor-pre-major: true`.
- Version bumps are computed from the commit history (Conventional Commit types).
- Do not hand-edit `version` in `package.json`, `CHANGELOG.md`, or `.release-please-manifest.json` — release-please manages them via its release PR.

## CI/CD

- `.github/workflows/main.yml` (CI) triggers on push/PR to `develop`, `master`, `next`, `beta`, `alpha` (Node 24): **Install → Build → (Lint, Test)** plus an independent **Typecheck** job. Composite actions live in `.github/actions/install` and `.github/actions/build`, caching `node_modules` (keyed on `package-lock.json`) and `dist/`.
- `.github/workflows/release.yml` (Release) runs release-please on `master`.
- `master` is the default and release branch; dependabot targets `master` (`.github/dependabot.yml`).

## Best Practices

- Prefer the delegated dependencies over local code: parsing is locter's, validation validup's, env conversion envix's. See [architecture.md](architecture.md).
- No zod in `src/`; zod and `@validup/zod` are for tests only. Use `isObject` / `isValidator` from `validup`.
- **Never put a config value in an error.** Name variables, document paths and file paths only.
- **Validate at construction; report at load.** Anything decidable from the declaration throws an `OptionsError` in `defineConfig`; everything about the document goes into the one `ConfigError`.
- **Never let an internal reference escape.** Inputs are `sanitize`d where they enter (a file document, an env value, an override), defaults are `copy`'d where they are built, and the result is `copy`'d on the way out.
- **Prefer removing API to adding a flag.** A new option needs to justify itself against the caller writing one obvious line.
- Keep changes covered by tests in `test/` and consistent with the conventions above.
