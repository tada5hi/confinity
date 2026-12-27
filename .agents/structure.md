# Project Structure

Confinity is a **single-package**, **ESM-only** TypeScript library. Source lives in `src/`, tests and fixtures in `test/`, and build output goes to `dist/` (git-ignored).

## Directory Layout

```
confinity/
├── src/
│   ├── index.ts            # Root barrel: config, entry, errors, json-schema, schema, source, validation
│   ├── config/
│   │   ├── define.ts       # defineConfig: declares the root schema, returns a Config
│   │   ├── module.ts       # Config implements IConfig: load / loadSync / toJSONSchema
│   │   ├── types.ts        # IConfig, ConfigOptions, ConfigDefineOptions, ConfigLoadOptions, ConfigLoadSyncOptions, ConfigLoadResult, ConfigDocument, ConfigFile, ConfigFiles, Reader, ReaderSync, DeepPartial
│   │   ├── prepare.ts      # prepareSchema: plain nested sections + derived paths, internal
│   │   └── read.ts         # readConfigFiles / readConfigFilesSync: existing files → documents (public)
│   ├── entry/
│   │   ├── check.ts        # isSchemaEntryInput
│   │   ├── describe.ts     # describeSchemaEntry: the validator's describe(), guarded (internal)
│   │   ├── env.ts          # resolveSchemaEnvNames / resolveSchemaEnvReader / assertSchemaEntryEnv / readSchemaEntryFromEnv
│   │   ├── readers.ts      # readEnv* readers
│   │   └── types.ts        # SchemaEnvReadOptions
│   ├── errors/             # ConfinityError (base), ConfigError, LoadError, OptionsError, ConfigIssue
│   ├── json-schema/        # buildSchemaJSONSchema, SchemaJSONSchemaOptions
│   ├── schema/
│   │   ├── check.ts        # isSchemaInput; assertSchemaValue (internal)
│   │   ├── constants.ts    # SCHEMA_SYMBOL; SCHEMA_PREFIX_SYMBOL (internal)
│   │   ├── define.ts       # defineSchema (+ pathPrefix)
│   │   ├── types.ts        # Schema, SchemaEntry, SchemaInput, SchemaEntryInput, resolver/required types
│   │   └── walk/           # visitSchema / indexSchema + SchemaKey, SchemaVisitor (internal)
│   ├── source/
│   │   ├── defaults.ts     # buildSchemaDefaults
│   │   ├── env.ts          # readSchemaFromEnv / safeReadSchemaFromEnv
│   │   ├── file.ts         # readSchemaFromFileTree / findUnknownSchemaPaths
│   │   ├── getter.ts       # createSchemaPathGetter + SchemaPathGetter: lazy, memoized get(path) (internal)
│   │   ├── merge.ts        # mergeSchemaData
│   │   ├── resolve.ts      # resolveSchemaData
│   │   └── types.ts        # SchemaEnvFailure, SchemaEnvResult
│   ├── utils/
│   │   └── copy.ts         # isPlainObject / isUnsafeKey / copy / sanitize: one cycle-safe walk of plain objects and arrays (internal)
│   └── validation/
│       ├── module.ts       # mountSchema: validators onto a validup Container
│       ├── presence/       # createSchemaPresence / findSchemaGroupMissing + SchemaPresence, SchemaGroupMissing (internal)
│       └── required.ts     # findSchemaRequiredMissing / assertSchemaRequired
├── test/
│   ├── vitest.config.ts    # include globs + v8 coverage thresholds
│   ├── unit/               # *.spec.ts
│   └── data/config/        # fixture config files and secret files
├── MIGRATION.md            # v2 → v3 guide
├── tsdown.config.ts        # Build config (ESM + .d.mts, sourcemaps)
├── tsconfig.json           # Typecheck config (noEmit; src and test)
├── eslint.config.js        # ESLint flat config (@tada5hi/eslint-config)
├── commitlint.config.mjs
├── release-please-config.json / .release-please-manifest.json
└── package.json
```

## Module Responsibilities

| Module            | Owns                                                                                              |
|-------------------|---------------------------------------------------------------------------------------------------|
| `src/config/`     | The configuration object: file reading, source layering, validation run, issue collection, the result copy. |
| `src/entry/`      | One key: what an entry is, its env variable names, its reader (explicit or inferred) and its env read (incl. `*_FILE`, `rejectEmpty`). |
| `src/schema/`     | What a schema is: the declaration shapes, `defineSchema`, telling a section from an entry, and the one walk every pass shares (`walk/`). |
| `src/source/`     | Where values come from, one pass per source, plus the schema-aware merge and the `resolve` pass. |
| `src/validation/` | Mounting validators onto a validup `Container`, whether a source supplied a key (`presence/`), and the `required` check. |
| `src/utils/`      | Internal helpers shared by the passes: the structural `copy` and the prototype-key-stripping `sanitize`. |
| `src/json-schema/`| The JSON Schema (draft 2020-12) export.                                                         |
| `src/errors/`     | The `ConfinityError` taxonomy, one class per file.                                              |

### `Config` (`src/config/module.ts`)

| Member                          | Visibility | Role                                                                          |
|---------------------------------|------------|-------------------------------------------------------------------------------|
| `constructor({ schema, groups?, rejectEmpty? })` | public     | Prepares the schema (`prepareSchema`), collects the keys, asserts every env declaration, checks `groups`, mounts the validators. Throws `OptionsError`. |
| `load(options?)`                | public     | Reads existing files (`readConfigFiles`), then `readSources` → `safeRun` → `complete`. |
| `loadSync(options?)`            | public     | Same with `readConfigFilesSync` and `safeRunSync`.                                       |
| `toJSONSchema(options)`         | public     | `buildSchemaJSONSchema(this.schema, options)`.                                |
| `readSources(documents, options, cwd)` | protected | Defaults, file values, unknown keys, env (collected failures), overrides, merged. |
| `complete(sources, result)`     | protected  | Turns validation, required and group findings into issues; throws `ConfigError` or resolves and copies. |
| `toGroup` / `toInvalidIssue` | protected | Helpers of the above. |

## Package Exports

```json
{
    "./package.json": "./package.json",
    ".": {
        "types": "./dist/index.d.mts",
        "import": "./dist/index.mjs"
    }
}
```

- **ESM-only**: no CJS entry. Only `dist/` is published; `sideEffects: false`.
- The public API is whatever `src/index.ts` re-exports. Files not re-exported by a directory barrel (`config/prepare.ts`, `entry/describe.ts`, `schema/walk/`, `source/getter.ts`, `utils/copy.ts`, `validation/presence/`) are internal, and the `entry/`, `schema/`, `source/` and `validation/` barrels re-export selectively, so `assertSchemaValue`, `SCHEMA_PREFIX_SYMBOL`, `readTree`, `findUnknownPaths`, `resolveData` and `findRequiredMissing` stay internal too. `protected` members of `Config` are a subclassing surface, not part of the semver contract.
