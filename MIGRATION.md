# Migrating from v2 to v3

v3 replaces the store API with a declared configuration. In v2 you loaded files into a store and read untyped values by dotted key; in v3 you declare every key once (validator, default, environment variable, description) and one `load()` returns the validated, typed configuration from defaults, files, environment variables and overrides.

## Requirements

- **Node.js `>=24`** (v2 ran on `>=22`).
- **`validup`** is a new dependency of confinity and is installed with it. Validators are validup validators; to write them with zod, install `zod` and `@validup/zod` yourself.
- `pathtrace` and `smob` are no longer dependencies.

## What was removed

| v2                                                          | v3                                                                                         |
|-------------------------------------------------------------|--------------------------------------------------------------------------------------------|
| `FSStore`, `Store`                                          | `defineConfig({ schema, groups })` returns a `Config`; `load()` / `loadSync()` read everything. |
| `Container` (read-only view)                                | Hand out the `data` that `load()` returns. Its plain objects and arrays are copies, so a consumer cannot change the config through them. |
| `store.get(key)` / `store.getSync(key)` / `store.has(key)`  | Plain property access on the typed `data`.                                                  |
| `NamingScheme`, `INamingScheme`, `prefix` / `suffix` / `extensions` discovery | `load({ files })`: the files are named, in order. Nothing is discovered.  |
| Namespaces from file names (`project.server.conf` answering `server.*`) | Every file is read from its root. Nest the keys in the file (`server: { … }`) and nest the section in `defineConfig` (`server: { host: …, port: … }`); an entry can also spell an explicit `path`. |
| `DATA_EXTENSIONS`, `MODULE_EXTENSIONS`, `DEFAULT_EXTENSIONS` | Removed with discovery: a module file is only executed if you name it in `files`.         |
| `ElementError`, `store.add(element)`                        | Removed. Values set in code go in `load({ overrides })`.                                   |
| `store.elements()` (provenance)                             | `result.files` lists the files that contributed; `result.unknownKeys` the paths no key claims. |
| `store.reset()`, lazy memoized `get`                        | Removed. Every `load()` reads the sources afresh.                                          |
| `mergeFn` (custom merge)                                    | Removed. The merge follows the schema: sections merge key by key, every other value is replaced whole. |
| `onError: 'skip'`                                           | Removed. A missing file is skipped; a file that exists but cannot be parsed throws a `LoadError`. |
| `Reader` / `ReaderSync` (store options `read` / `readSync`) | Same shapes, now the `read` option of `load()` (a `Reader`) and of `loadSync()` (a `ReaderSync`).                 |
| Types `IStore`, `ReadableStore`, `Resolution`, `Element`, `MergeFn`, `LoadErrorMode`, `StoreOptions`, `NamingOptions`, `FSStoreOptions` | Removed. See `ConfigOptions`, `ConfigLoadOptions`, `ConfigLoadResult`. |

`ConfinityError`, `OptionsError` and `LoadError` remain. `ConfigError` is new: it collects every problem of one load.

## Example

v2:

```typescript
import { FSStore } from 'confinity';

const store = new FSStore({ cwd: 'config', prefix: 'project' });
await store.load();          // project.conf, project.server.conf, …

const port = store.getSync<number>('server.port') ?? 3000;   // unchecked
```

v3:

```typescript
import { createValidator } from '@validup/zod';
import { defineConfig } from 'confinity';
import { z } from 'zod';

type Server = { host: string, port: number };
type AppConfig = { server: Server };

const config = defineConfig<AppConfig>({
    schema: {
        server: {                // a section: read from `server.host`, `server.port`
            host: {
                validator: createValidator(z.string()),
                description: 'The address to bind.',
                default: '0.0.0.0',
                env: 'HOST',
            },
            port: {
                validator: createValidator(z.number().int().min(1)),
                description: 'The port to listen on.',
                default: 3000,
                env: 'PORT',
            },
        },
    },
});

const { data } = await config.load({ cwd: 'config', files: ['project.conf', 'project.local.conf'] });
data.server.port;            // number, validated
```

A v2 file `project.server.conf` holding `port=4010` was answered under `server`. In v3 that value lives in a named file under its full path (`server.port=4010` in `project.conf`, or `server: { port: 4010 }` in YAML).

Behaviours worth checking in your own code:

- A **v2 `get` fallback chain** (`getSync('server.db.host') ?? getSync('db.host')`) becomes a `resolve` on the more specific key, which reads the other one by its document path: `resolve: ({ value, get }) => (value ?? get('db.host')) as string` (`value` and `get()` are `unknown`). `get` reaches keys, not sections.
- **Values are validated.** A value v2 passed through (a port given as the string `"4010"` in a JSON file) is now refused unless its validator accepts it; environment variables are parsed by their reader first.
- **Unknown keys are not errors.** They are listed in `result.unknownKeys`; report them if you want them reported.

## From `@authup/server-config-kit`

confinity v3 contains the config kit, with these changes:

| `@authup/server-config-kit`                        | confinity v3                                                                              |
|----------------------------------------------------|-------------------------------------------------------------------------------------------|
| `type: z.string()`                                 | `validator: createValidator(z.string())` (from `@validup/zod`), or any validup validator. |
| `env` and `readEnv` always given together          | `readEnv` is optional: it is inferred for string, integer, number and boolean validators. `readEnv` without `env` is still refused. |
| JSON Schema draft-07                               | Draft 2020-12, built from each validator's `describe()`.                                  |
| `x-authup-env` annotation                          | `x-env` by default; `buildSchemaJSONSchema(schema, { title, envKey: 'x-authup-env' })` keeps the old key. |
| `SCHEMA_SYMBOL = Symbol.for('authup.server-config-kit.schema')` | `Symbol.for('confinity.schema')`. For the bare passes, declare every section with confinity's `defineSchema`; inside `defineConfig` a plain nested object is a section. |
| A plain `Error` for a resolve cycle, an unknown `get` path, a value that is neither entry nor schema, a JSON Schema location conflict | `OptionsError` (extends `ConfinityError`). |
| `readEnvInt` throwing a plain `Error`              | envix's `InvalidValueError` naming the variable in `keys`, like the other strict readers.  |
| `isSchema`, `isSchemaEntry`, `assertSchemaValue`, `SchemaPathGetter` exported | Internal. Use `isSchemaInput` for a declared section and `isSchemaEntryInput` for an entry. |
| `SchemaRequiredSource` = `{ env, file }`           | Also `overrides`.                                                                         |
| Hand-written layering of the passes                | `defineConfig({ schema: ... }).load()` runs them all and throws one `ConfigError`; the passes are still exported. |

Behaviours to check when moving from hand-written kit layering to `load()`:

- **Sections passed to `defineConfig` without a `pathPrefix` read under their key.** Kit code that hands its existing `defineSchema` sections to `defineConfig` keeps the location of a prefixed section, but an unprefixed one, which the kit read at the file root, is now read under the key it is nested at. The bare passes (`readSchemaFromFileTree`, `mergeSchemaData`, …) read an unprefixed section's entries at their own key names, as in the kit.
- **The path-addressed passes refuse two keys at one path.** `readSchemaFromFileTree`, `findUnknownSchemaPaths`, `resolveSchemaData`, `findSchemaRequiredMissing`, `assertSchemaRequired` and `buildSchemaJSONSchema` throw an `OptionsError` when two keys claim one document path. Two unprefixed sections holding the same key name (`db.host` and `redis.host`, both read at `host`) need a `pathPrefix`, also in an env-only composition.
- **Required keys are checked before the final resolve.** Where a required key is missing and a resolver would also throw, `load` reports the missing key in its `ConfigError`.
- **An override counts as supplied** for `required` and groups whenever its value is not `undefined`, `null` and `''` included, as a file or environment value always did.
- **No `safeParse` on an entry.** `entry.type.safeParse(value)` has no counterpart on a validup validator: mount `entry.validator` on a validup `Container` and call `safeRunSync` (or `mountSchema` for a whole schema).
- **A named config file that does not exist is skipped.** v2's `loadFile` threw for one. A file that exists but cannot be accessed or read still throws a `LoadError`. A caller with an explicit `--config` path checks that the resolved path (`path.resolve(cwd, file)`; `files` holds absolute paths) is in the returned `files`.

New on top of the kit: `readEnvNumber`, `envFile` (`*_FILE` secrets), `groups`, `safeReadSchemaFromEnv` and `findSchemaRequiredMissing`. `assertSchemaRequired` still throws envix's `NotSetError`, and the readers still throw envix's `InvalidValueError`.
