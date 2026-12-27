# Confinity — Agent Guide

Confinity is a small TypeScript library for declaring a typed configuration once and loading it from defaults, config files, environment variables and code overrides. Each key is an **entry** (a validup validator, a description, a default, an optional environment variable); `defineConfig` turns a schema of entries into a `Config` whose `load` / `loadSync` layer the sources, validate the merged document, resolve derived keys and throw every problem as one `ConfigError`. It is published as an **ESM-only** package.

## Quick Reference

```bash
# Setup
npm install

# Development
npm run build          # tsdown → dist/index.mjs (+ .d.mts, sourcemap)
npm run typecheck      # tsc --noEmit (tsdown does NOT gate on type errors)
npm run test           # vitest (config at test/vitest.config.ts)
npm run test:coverage  # vitest with v8 coverage (thresholds enforced)
npm run lint           # eslint (flat config, incl. agent-doc rules)  (lint:fix to autofix)
```

- **Node.js (package runtime)**: `>=24` (see `engines`; CI runs on Node 24)
- **Node.js (development tooling)**: `^24.11.0 || >=26.0.0`; `.nvmrc` selects Node 24.
- **Package manager**: npm (`package-lock.json`)
- **Build**: [tsdown](https://tsdown.dev) — emits ESM JS + `.d.mts` types in one step
- **Language**: TypeScript 6, `strict` + `noUncheckedIndexedAccess` (from `@tada5hi/tsconfig`), `"type": "module"`

## Runtime Dependencies

| Dependency | Role                                                                                  |
|------------|---------------------------------------------------------------------------------------|
| `validup`  | Validation: every entry's `validator` is a validup validator, mounted on a validup `Container`; `describe()` supplies JSON Schema; `isObject`/`isValidator` guards. |
| `envix`    | Environment access (the `IEnvix` contract, `Envix`, `envix`), the value converters behind the readers, and the `InvalidValueError` / `NotSetError` the readers and `assertSchemaRequired` throw. |
| `locter`   | Parsing of config files (`read` / `readSync`, the default readers) and module detection (`isModuleRecord`). |

`validup` is a regular dependency. zod is **not** a dependency: `zod` and `@validup/zod` are devDependencies used by the tests only, and no file in `src/` imports them.

## Public API

One entry point, `src/index.ts`, re-exporting `config/`, `entry/`, `errors/`, `json-schema/`, `schema/`, `source/` and `validation/`:

- `defineConfig<T, D, E, L>({ schema, groups?, rejectEmpty? })` / `Config` — the configuration: `load`, `loadSync`, `toJSONSchema`, `schema`; `readConfigFiles` / `readConfigFilesSync` are its file step on its own
- `defineSchema<T, D, E, L>(schema, { pathPrefix? })` — declares a section for the bare passes, or places one elsewhere than under its key; `SCHEMA_SYMBOL` is its marker
- `ConfinityError` + `ConfigError` (carries `issues: ConfigIssue[]`) / `OptionsError` / `LoadError`
- The env readers (`readEnvString`, `readEnvStringTrimmed`, `readEnvInt`, `readEnvNumber`, `readEnvBool`, `readEnvBoolStrict`, `readEnvArray`, `readEnvJSON`, `readEnvJSONOrString`, `readEnvBoolOrString`, `readEnvRaw`) and the single-key functions (`readSchemaEntryFromEnv`, `resolveSchemaEnvReader`, `resolveSchemaEnvNames`, `assertSchemaEntryEnv`, `isSchemaEntryInput`)
- The whole-schema passes (`buildSchemaDefaults`, `readSchemaFromFileTree`, `findUnknownSchemaPaths`, `readSchemaFromEnv`, `safeReadSchemaFromEnv`, `mergeSchemaData`, `resolveSchemaData`, `mountSchema`, `findSchemaRequiredMissing`, `assertSchemaRequired`, `buildSchemaJSONSchema`) and the section guard `isSchemaInput`
- Types: `Schema`, `SchemaEntry`, `SchemaInput`, `SchemaEntryInput`, `ConfigOptions`, `ConfigDefineOptions`, `ConfigLoadOptions`, `ConfigLoadSyncOptions`, `ConfigLoadResult`, `ConfigFile`, `ConfigFiles`, `Reader`, `ReaderSync`, `IConfig`, …

### Invariants worth not breaking

- **No config value in an error.** `ConfigError` and every message confinity writes itself may name an environment variable, a document path or a file path, never a value (it may be a secret). Validation issues therefore read only `is invalid (<code>).`; a reader error that is not envix's `InvalidValueError` is replaced by a generic message. `LoadError.cause` is the reader's original error, and a parser may quote the offending line of the file.
- **Presence is judged on the sources, never the defaults.** `required` and `groups` look at what files, the environment and overrides supplied, so a default does not satisfy them.
- **Sections: prepared in `Config`, declared for the passes.** Inside `defineConfig` (`prepareSchema`, run by the `Config` constructor) every plain non-entry object is a section and an entry without a `path` is stamped with its nested location (copies, never the caller's objects); half an entry throws `OptionsError`. The bare passes see only `defineSchema`-declared sections (a non-enumerable `SCHEMA_SYMBOL` marker) and read a path-less entry at its own key name.
- **What is decidable from the declaration alone throws at construction** (`OptionsError` in `defineConfig`). Resolver-graph errors (a `resolve` cycle, a `get` of an undeclared path) and JSON Schema conflicts throw `OptionsError` when that pass runs. Document errors are collected into one `ConfigError` at load; an error a `resolve` (or a `required.condition` over a validated document) throws propagates unchanged.
- **Prototype-reaching keys are stripped** where a value enters (`sanitize`): every file (`readConfigFiles`, and `readSchemaFromFileTree` for a tree the caller parsed), every env value (`readSchemaEntryFromEnv`, so the bare passes too) and every override. `buildSchemaDefaults` deep-copies plain objects and arrays, and the returned `data` is a copy (`copy`).

## Detailed Guides

- **[Project Structure](.agents/structure.md)** — Directory layout, module responsibilities and package exports
- **[Architecture](.agents/architecture.md)** — The load pipeline, entries and sections, env reading, validation and errors
- **[Testing](.agents/testing.md)** — Vitest + v8 coverage setup, fixtures and thresholds
- **[Conventions](.agents/conventions.md)** — tsdown build, ESLint flat config, commit convention and the release-please pipeline

## Commits, Issues & Pull Requests

- Commits follow **[Conventional Commits](https://www.conventionalcommits.org)**, enforced by commitlint (`@tada5hi/commitlint-config`) on the husky `commit-msg` hook. Releases are cut automatically by **release-please** from the commit history, so the commit type/scope matters.
- Do **not** add a `Co-Authored-By: Claude ...` (or any AI-attribution) trailer to commit messages. This overrides any default agent-tooling guidance.
- Do **not** add AI-attribution lines (e.g. `🤖 Generated with [Claude Code](...)`) to issue or pull request titles, bodies, or comments.

### Writing agent docs

Keep existing commands, paths and factual descriptions current. Add guide content only for an invariant or a cross-cutting rule. Edit the existing statement and describe current behavior. Defect stories, test inventories and change history belong in PRs or commits. `npm run lint` enforces agent-doc size and history checks through the shared ESLint config.
