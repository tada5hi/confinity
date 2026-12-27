# Architecture

## Overview

A configuration is a **schema** of **entries**, one per key of the config type `T`, with nested **sections**. `defineConfig({ schema, groups })` returns a `Config`, whose constructor prepares the schema (`prepareSchema`); `load()` / `loadSync()` run one pipeline:

```
defaults ─┐
files ────┤  mergeSchemaData (lowest precedence first)
env ──────┤──────────────► merged ──► validup Container.safeRun[Sync] ──► complete()
overrides ┘                                                              │
                                    env failures + invalid + required + group issues
                                          │ any? ──► throw ConfigError(issues)
                                          └ none ──► resolveSchemaData ──► copy ──► { data, files, unknownKeys }
```

Every pass is also an exported function over a `SchemaInput`, so a caller can layer sources itself. `Config` composes them (or the internal core of one); it does not duplicate them.

## Entries and Sections

An **entry** is an object with a `validator` (a validup `Validator` descriptor, i.e. `{ run, describe? }` checked by `isValidator`, or a bare `ValidatorFn`) and a string `description`. Optional fields: `default` (value or function), `path`, `env`, `readEnv`, `envFile`, `rejectEmpty`, `resolve`, `required`.

- **Typing.** `Schema<T, D, E, L>` maps every key of `T` (`-?`, so optional keys too) to an entry or, for a plain-object value, a nested `Schema`. `default` is required unless the key is in `D`, which names root keys only (a nested key declares `default: undefined` with a type admitting `undefined`). `L` names root keys with an object value that are one entry, typed without the section arm. The validator is bound to `T[K]`. `readEnv` without `env` is a type error; `env` without `readEnv` is fine (the reader is inferred). `SchemaInput` / `SchemaEntryInput` are the loose shapes every pass accepts.
- **Sections for the passes are declared.** `defineSchema` defines a non-enumerable, configurable `SCHEMA_SYMBOL` (`Symbol.for('confinity.schema')`) property; `isSchemaInput` checks only that. A spread drops it. A value that is neither entry nor declared section throws `OptionsError` via `assertSchemaValue` in every pass.
- **Paths.** Each entry is read from its absolute dotted `path` in a file; in the bare passes an entry without one is read at its own key name. `pathPrefix` fills in `<prefix>.<key>` for entries that spell none (cloning them, written back into the given object) and records the prefix under `SCHEMA_PREFIX_SYMBOL`. Every pass addresses files by path and values by the config's own key shape.
- **The walk (`src/schema/walk/`, internal).** Every pass but `prepareSchema` walks a schema through it. `visitSchema` visits one level in declaration order, handing each entry its path (`entry.path`, else its key name) and each declared section, and throws `assertSchemaValue`'s `OptionsError` for anything else. `indexSchema` lists every entry depth-first as `{ keys, path, entry }` and checks for collisions: two keys claiming one document path, or one key read through a location another holds a value at, throw `OptionsError`. The passes that address a document by path (`readSchemaFromFileTree`, `findUnknownSchemaPaths`, `resolveSchemaData`, `findSchemaRequiredMissing`, `assertSchemaRequired`, `buildSchemaJSONSchema`, the `Config` constructor) run it once per call; `Config` hands the keys its constructor indexed to internal variants of these passes (`readTree`, `findUnknownPaths`, `resolveData`, `findRequiredMissing`) instead, and `readTree` relies on `readConfigFiles` having sanitized the document; the defaults, env, merge and mount passes address values by key and do not, so one key name in two sections is legitimate there.
- **`prepareSchema` (`src/config/prepare.ts`, internal).** Recursively copies the schema given to `Config`: an entry stays an entry; any other plain object becomes a declared section; an entry without a `path` nested at `a.b` gets `path: 'a.b.<key>'` (root entries and entries with a `path`, including `pathPrefix`-stamped ones, are kept); a section carrying a recorded prefix is the location of what it nests, so a plain section inside it reads from `<prefix>.<key>`. With the config's `rejectEmpty: true`, an entry that declares an `env` and no `rejectEmpty` of its own is stamped `rejectEmpty: true`. Nothing the caller passed is written into, so one section object can sit at several locations. An object with a validator but no description (or a description but no validup validator) throws `OptionsError` naming the location; any other non-object, non-entry value throws its own `OptionsError` naming the location. `Config.schema` is the prepared copy.

## Sources

### Files (`readConfigFiles[Sync]`, then `readSchemaFromFileTree`)

- `Config.load` / `loadSync` call the exported `readConfigFiles` / `readConfigFilesSync` (`src/config/read.ts`), which answer one `ConfigDocument` (`{ file, data }`) per file holding an object.
- `files`, `cwd` and `read` are load options (`defineConfig` takes only `schema`, `groups` and `rejectEmpty`; an option either does not know throws `OptionsError`): the declaration says what the config is, a load says where one run reads it from. `files` (each a path or `{ path, required? }`; anything else throws `OptionsError`) are resolved against `cwd` (default `process.cwd()`), deduplicated, kept in order; no `files` reads no file. A file that does not exist (`ENOENT`, or `ENOTDIR` for a parent that is a file) is skipped and absent from `result.files`, unless a naming of it says `required: true`, which throws `LoadError` with the fs error as `cause`; any other `fs.promises.access` / `fs.accessSync` failure (e.g. `EACCES`) throws `LoadError` with the fs error as `cause`.
- The reader (the load's `read`, default locter's `read` / `readSync`) is wrapped: a throw or a rejection becomes `LoadError(path, { cause })`, and so does a synchronous reader answering a promise.
- A module's `default` export is unwrapped when the value is a locter module record or a module namespace object (never because a `default` key exists); anything that is not an object is skipped, and the document is `sanitize`d.
- `readSchemaFromFileTree` reads each entry at its path (own properties only); a section the document does not spell stays absent. `findUnknownSchemaPaths` lists document paths no entry claims, walking no deeper than the schema and ignoring `x-` keys and the prototype-reaching keys `sanitize` drops.

### Environment (`safeReadSchemaFromEnv` → `readSchemaEntryFromEnv`)

- The reader is `entry.readEnv`, else `resolveSchemaEnvReader` maps the JSON Schema `type` of `validator.describe({})` (guarded by try/catch in `describeSchemaEntry`): `string` → `readEnvString`, `integer` → `readEnvInt`, `number` → `readEnvNumber`, `boolean` → `readEnvBoolStrict`. A nullable form (`type: [T, 'null']`, or `anyOf` of exactly one typed branch and `{ type: 'null' }`) maps as `T`; anything else infers nothing. An `env` with no reader, or `envFile` with no `env`, throws `OptionsError` (`assertSchemaEntryEnv`, called for every key in the `Config` constructor and again per read).
- `envFile: true` also reads `<env>_FILE`: set and not blank, it names a file (relative to `cwd`) whose content, minus one trailing `\n` / `\r\n`, is the raw value. Both variables set (non-blank), or an unreadable file, throw envix `InvalidValueError`.
- `rejectEmpty: true` refuses a set but blank raw value before the reader runs (naming the variable, or the file named by `X_FILE`), and a blank `X_FILE` while `X` is unset. Otherwise every reader answers `undefined` for an empty value and the key falls through to lower sources.
- `readSchemaEntryFromEnv` `sanitize`s what the reader answers, built-in or the entry's own `readEnv`: `__proto__`, `constructor` and `prototype` keys are dropped at every depth.
- Readers throw envix `InvalidValueError` naming the variable in `keys`, never the value. `readEnvInt` accepts plain decimal integers only; `readEnvNumber` accepts decimals and exponent notation, rejects hex and `Infinity`.
- `safeReadSchemaFromEnv` collects read failures into `failures` (each `{ path, env, error }`); a `ConfinityError` (a declaration error) still throws. `readSchemaFromEnv` throws the first failure. The source is an envix `IEnvix`; `Config` builds one from a plain record via `toEnvix`.

### Merge (`mergeSchemaData`)

Schema-aware, lowest precedence first: recurse where the schema declares a section; for an entry, the last source with a defined value wins and is taken whole (arrays and object values are never merged element-wise). Defaults come from `buildSchemaDefaults` (function defaults called per load; plain objects and arrays copied at every depth, anything else carried by reference).

## Validation and Completion (`Config.complete`)

- `mountSchema` mounts each entry's validator `optional: true` on a validup `Container`, and each section as a child container (validup strips unmounted keys). `load` uses `safeRun`, `loadSync` `safeRunSync` (an async validator makes it throw validup's `RunSyncViolationError`).
- Issues, in order: env read failures (`code: 'env'`; the message is the `InvalidValueError`'s, anything else becomes a generic message), validup issues flattened to leaves (`code: 'invalid'`, mapped from the value path back to the key's document path, message only `is invalid (<code>).`), missing required keys (`'required'`), incomplete groups (`'group'`).
- **Presence (`src/validation/presence/`, internal).** `createSchemaPresence(source, unreadable?)` judges whether a key was supplied: a file, env (incl. `*_FILE`) or override holds an own, defined value at its keys, or its path is among `unreadable` (a variable that was set but could not be read). `Config.complete` builds one presence per load from the sources and the env failures, and both the required and the group check ask it.
- **Required** (`findSchemaRequiredMissing`): `required: true` or a `condition({ get })` answering `true`, and the key not supplied. `condition` is evaluated before presence, so a throwing `condition` propagates even for a supplied key; it reads the merged document through the lazy getter, and presence through `isSupplied(path)`: whether the entry at that path, or any entry below it (matched by segment), was supplied; a path the schema does not reach throws `OptionsError`. If it throws anything but a `ConfinityError` while validation refused the document, only that key's check is dropped and the other required keys are still checked; otherwise its error propagates. A key whose variable was set but unreadable is supplied, so it is not also reported as missing.
- **Groups** (`options.groups`, by absolute path, ≥ 2 distinct declared paths, checked in the constructor): `findSchemaGroupMissing` reports, for a partly supplied group, each absent key with the others of its group; each becomes an issue.
- Any issue → `throw new ConfigError(issues)`. Otherwise `resolveSchemaData` runs every `resolve` and the result is `copy`'d. An error a resolver throws there is not collected; it propagates.

### `resolve` (`source/getter.ts`, `source/resolve.ts`)

`createSchemaPathGetter` indexes every entry by absolute path over a copy of the data; `get(path)` runs that entry's `resolve({ value, get })` (`value` typed `T[K] | undefined`) once (memoized) and writes the result back. Declaration order does not matter; a cycle or an undeclared path throws `OptionsError`. A resolver can run more than once per load (for a `condition` and again in the final resolve), so `resolve` and `condition` must be pure. `get` addresses entries, not sections.

## JSON Schema (`buildSchemaJSONSchema`, `Config.toJSONSchema`)

Draft 2020-12, shaped like the file: each entry's property sits at its path with `{ type: 'object', properties }` intermediates. A property is the validator's `describe()` output (minus `$schema`; `{}` if none) plus `description`, a non-function `default` and the env name under `options.envKey` (default `x-env`). `$defs` are hoisted to the root; a name defined twice differently throws `OptionsError`, and so does a location collision (`indexSchema`). No `$id`, no `additionalProperties`.

## Errors

Every error confinity raises itself extends `ConfinityError`:

- `OptionsError` — a declaration that cannot work: bad entry/section value, env without reader, envFile without env, bad group, bad `files` item, an `isSupplied` of an unknown path, JSON Schema conflict, `resolve` cycle or unknown path.
- `LoadError` — a config file exists but cannot be accessed, read or parsed, or a required one does not exist; `path` + `cause` (the fs or reader error, which may quote the file).
- `ConfigError` — the document was refused; `issues: ConfigIssue[]` (`{ path, env?, code, message }`), message lists `- ENV / "path": message` per issue.

validup's `RunSyncViolationError` surfaces from `loadSync` over an async validator. envix's `InvalidValueError` / `NotSetError` surface from the readers and standalone passes (`readSchemaFromEnv`, `assertSchemaRequired`); `Config` folds them into `ConfigError`.

## Design Decisions

- **Thin core.** Parsing is locter's, validation validup's, env conversion envix's. Confinity owns declaration, layering, issue collection and the guarantees above.
- **Validate at construction, report at load.** What is decidable from the declaration alone throws `OptionsError` in `defineConfig`; resolver-graph errors and JSON Schema conflicts throw `OptionsError` when that pass runs; everything about the document is collected and thrown once as `ConfigError`.
- **Files are named, not discovered.** A missing file is skipped so one declaration serves env-only deployments; a module file is executed only when named.
- **No value in a message.** Validator messages are dropped because validup hands on whatever a validator threw, which can quote the input.
