<p align="center">
    <img src="assets/logo.svg" alt="Confinity" width="128" height="128" />
</p>

<h1 align="center">Confinity</h1>

<p align="center">
    <b>Declare a typed configuration once; load and validate it from files, environment variables and overrides.</b><br>
    Each key names its validator, default, environment variable and description in one place,<br>
    and one <code>load()</code> layers every source, validates the result and reports every bad key at once.
</p>

<p align="center">
    <a href="https://github.com/tada5hi/confinity/actions/workflows/main.yml"><img src="https://github.com/tada5hi/confinity/actions/workflows/main.yml/badge.svg" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/confinity"><img src="https://img.shields.io/npm/v/confinity.svg?logo=npm&logoColor=white" alt="npm version" /></a>
    <a href="https://snyk.io/test/github/tada5hi/confinity"><img src="https://snyk.io/test/github/tada5hi/confinity/badge.svg" alt="Known Vulnerabilities" /></a>
    <a href="https://conventionalcommits.org"><img src="https://img.shields.io/badge/Conventional%20Commits-1.0.0-%23FE5196?logo=conventionalcommits&logoColor=white" alt="Conventional Commits" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License" /></a>
</p>

<p align="center">
    <a href="#-quick-start"><b>Quick Start</b></a>
    ·
    <a href="#-declaring-keys">Declaring Keys</a>
    ·
    <a href="#-sources-and-precedence">Sources</a>
    ·
    <a href="#-errors">Errors</a>
</p>

<br>

## Table of Contents

- [Why Confinity?](#-why-confinity)
- [Installation](#-installation)
- [Quick Start](#-quick-start)
- [Declaring Keys](#-declaring-keys)
- [Nested Sections](#-nested-sections)
- [Sources and Precedence](#-sources-and-precedence)
- [Config Files](#-config-files)
- [Environment Variables](#-environment-variables)
- [Secrets from `*_FILE`](#-secrets-from-_file)
- [Derived Keys: `resolve`](#-derived-keys-resolve)
- [Required Keys](#-required-keys)
- [Groups](#-groups)
- [Errors](#-errors)
- [JSON Schema Export](#-json-schema-export)
- [Lower-Level Passes](#-lower-level-passes)
- [Validators: zod and Hand-Written](#-validators-zod-and-hand-written)
- [Requirements](#-requirements)
- [License](#-license)

## ✨ Why Confinity?

A service reads its configuration from a file in development, from environment variables in a container and from mounted secrets in production. Confinity lets you declare each key once and serves all three:

- **🧾 One declaration per key** — validator, default, environment variable and description sit together, and the TypeScript type checks that every key of your config has one.
- **🪜 Layered sources** — defaults, config files (in order), environment variables and code overrides; later sources win, key by key.
- **✅ Validated by [validup](https://github.com/tada5hi/validup)** — any validup validator works; zod schemas plug in through [`@validup/zod`](https://www.npmjs.com/package/@validup/zod).
- **🚨 One error for everything** — a load collects every unreadable variable, rejected value, missing required key and incomplete group into one `ConfigError`, naming each by its environment variable and path, never by its value.
- **🔐 Secrets from files** — `DB_PASSWORD_FILE=/run/secrets/db` reads the value from a mounted file.
- **🔢 Inferred env readers** — a string, integer, number or boolean validator needs no hand-written parser.
- **📐 JSON Schema export** — a draft 2020-12 document of your config file, with each key's environment variable as an annotation.

## 📥 Installation

```bash
npm install confinity
```

To declare validators with zod, also install `zod` and its validup adapter:

```bash
npm install zod @validup/zod
```

> **ESM-only.** Confinity ships as an ES module and requires **Node.js `>=24`**.

## 🚀 Quick Start

```typescript
import { createValidator } from '@validup/zod';
import { defineConfig } from 'confinity';
import { z } from 'zod';

type AppConfig = {
    env: 'development' | 'production',
    port: number,
    token: string | undefined,              // only required in production
    db: { host: string, port: number },
};

// 'token' has no default, so it is listed in the second type argument
const config = defineConfig<AppConfig, 'token'>({
    schema: {
        env: {
            validator: createValidator(z.enum(['development', 'production'])),
            description: 'The runtime environment.',
            default: 'development',
            env: 'NODE_ENV',
        },
        port: {
            validator: createValidator(z.number().int().min(1)),
            description: 'The port to listen on.',
            default: 3000,
            env: 'PORT',
        },
        token: {
            validator: createValidator(z.string().min(8)),
            description: 'The token signing secret.',
            env: 'TOKEN',
            envFile: true,
            required: { condition: ({ get }) => get('env') === 'production' },
        },
        db: {                                   // a section: read from `db.host`, `db.port`
            host: {
                validator: createValidator(z.string()),
                description: 'The database host.',
                default: 'localhost',
                env: 'DB_HOST',
            },
            port: {
                validator: createValidator(z.number().int()),
                description: 'The database port.',
                default: 5432,
                env: 'DB_PORT',
            },
        },
    },
});

const { data, files, unknownKeys } = await config.load({ files: ['app.yml', 'app.local.yml'] });

data.port; // → number, from PORT, else app.local.yml, else app.yml, else 3000
```

`load()` reads the defaults, then each file that exists, then the environment, then the `overrides` you pass, validates the merged document, resolves derived keys and returns:

| Field         | Meaning                                                                    |
|---------------|----------------------------------------------------------------------------|
| `data`        | The validated, typed configuration (`T`). Its plain objects and arrays are copies, shared with no default or override; other objects (a `Date`, a class instance) are passed as they are. |
| `files`       | The absolute paths of the files that contributed, in order. A file that does not exist is skipped and absent here, unless it was named as required. |
| `unknownKeys` | Document paths the files hold that no key claims, each once, e.g. a key at a retired location. |

`loadSync()` does the same synchronously; it needs synchronous validators (an async one makes it throw validup's `RunSyncViolationError`). Both take the same options, everything about one run; only `read` differs (an async `Reader` on `load()`, a `ReaderSync` on `loadSync()`). An option neither knows throws an `OptionsError`:

```typescript
const result = config.loadSync({
    files: 'app.yml',
    env: { NODE_ENV: 'production', TOKEN: 'a-long-secret' }, // a record, or an envix `IEnvix`
    overrides: { port: 8080 },                                 // highest precedence
});
```

| Option      | Type                               | Default               | Description                                                                 |
|-------------|------------------------------------|-----------------------|-----------------------------------------------------------------------------|
| `files`     | `string` \| `{ path, required? }`, or a list of them | none | Config files, lowest precedence first. Relative paths resolve against `cwd`. See [Config Files](#-config-files) for `required`. |
| `cwd`       | `string`                           | `process.cwd()`       | Base directory for relative config files and `*_FILE` paths.               |
| `env`       | `IEnvix` \| `Record<string, string \| undefined>` | the process environment | Where environment variables are read from.                               |
| `overrides` | `DeepPartial<T>`                   | none                  | Values set in code, shaped like the config.                                 |
| `read`      | `Reader` / `ReaderSync`            | locter's              | Parses a file: async on `load()`, synchronous on `loadSync()`.              |

The environment is read unless you say otherwise, so a load from code alone passes an empty one. That also validates a set of values, or a single key declared as a config of its own; an override of `undefined` is not set, while `null` is a value like any other:

```typescript
config.loadSync({ env: {}, overrides });                  // defaults and overrides only

const port = defineConfig<{ port: number }>({ schema: { port: portEntry } });

port.loadSync({ overrides: { port: options.port } }).data.port; // the option, else PORT, else the default
```

## 🧾 Declaring Keys

`defineConfig<T, D, E, L>({ schema, groups?, rejectEmpty? })` takes one object; its `schema` holds one entry per key of `T`. The type is the completeness check: a key of `T` without an entry fails the build. `D` lists the root keys that carry no `default` (they are derived by `resolve`, or left unset until a source supplies them); `E` optionally narrows the environment variable names; `L` lists the root keys whose value is an object but which are one entry, see [Nested Sections](#-nested-sections). `D` applies to root keys only: a key in a nested section always declares a `default`, see [Nested Sections](#-nested-sections).

| Field         | Type                                      | Description                                                                 |
|---------------|-------------------------------------------|-----------------------------------------------------------------------------|
| `validator`   | validup `Validator` or `ValidatorFn`      | **Required.** Checks (and may transform) the merged value.                  |
| `description` | `string`                                  | **Required.** Also emitted into the JSON Schema.                            |
| `default`     | `T[K]` or `() => T[K]`                    | Required unless the key is listed in `D`. A function is called per load.    |
| `path`        | `string`                                  | The absolute dotted location in a config file. Default: the key's own location (`db.host` for `host` in section `db`); see [`pathPrefix`](#defineschema-and-pathprefix) for placing a section elsewhere, and for the rule the bare passes use. |
| `env`         | `string`                                  | The environment variable the key is read from.                              |
| `readEnv`     | `(raw, name) => unknown`                  | Parses the variable. Inferred from the validator when absent; needs `env`. |
| `envFile`     | `boolean`                                 | Also read the value from the file `<env>_FILE` names. Needs `env`.         |
| `rejectEmpty` | `boolean`                                 | Report a variable that is set but empty or whitespace-only. Default: the `rejectEmpty` of `defineConfig`, else it counts as not set. |
| `resolve`     | `({ value, get }) => T[K]`                | Derives the value after the sources merged.                                 |
| `required`    | `true` \| `{ condition: ({ get, isSupplied }) => boolean }` | A source must supply the key (always, or when `condition` answers `true`). |

Next to the `schema`, the object holds what spans keys: `groups` (`string[][]`), keys set all together or not at all, by document path, see [Groups](#-groups); and `rejectEmpty` (`boolean`), the default for every entry that reads a variable, which an entry overrides with its own `rejectEmpty`. Files, the working directory and the reader belong to a load, not to the declaration.

A declaration that can never work throws an `OptionsError` in `defineConfig`: an option other than `schema`, `groups` and `rejectEmpty`, an `env` no reader can be inferred for, `envFile` without `env`, a group path the config does not declare, a group of fewer than two paths.

## 🧩 Nested Sections

Inside `defineConfig`, a plain object that is not an entry is a section, and its keys are read from under the key it is nested at, at any depth:

```typescript
import { createValidator } from '@validup/zod';
import { defineConfig } from 'confinity';
import { z } from 'zod';

type AppConfig = {
    port: number,
    cache: { redis: { host: string } },
};

const config = defineConfig<AppConfig>({
    schema: {
        port: {
            validator: createValidator(z.number().int()),
            description: 'The port to listen on.',
            default: 3000,
            env: 'PORT',
        },
        cache: {
            redis: {
                host: {                         // read from `cache.redis.host` in a file
                    validator: createValidator(z.string()),
                    description: 'The redis host.',
                    default: 'localhost',
                    env: 'REDIS_HOST',
                },
            },
        },
    },
});
```

A key in a nested section always declares a `default`, since `D` names root keys only. One without a usable default is typed to admit `undefined` and declares `default: undefined`, plus `required: true` if a source must supply it:

```typescript
type Db = { host: string, password: string | undefined };

const config = defineConfig<{ db: Db }>({
    schema: {
        db: {
            host: {
                validator: createValidator(z.string()),
                description: 'The database host.',
                default: 'localhost',
            },
            password: {
                validator: createValidator(z.string().optional()),
                description: 'The database password.',
                default: undefined,
                env: 'DB_PASSWORD',
                required: true,
            },
        },
    },
});
```

An object is an entry when it has a validup `validator` and a string `description`; every other plain object is a section. A key whose *value* is an object (a connection options object, say) is therefore declared as one entry with an object validator, and stays one. Its type admits both forms, so code that reads the entry's fields off a declared schema lists the key in `L`, which types it as an entry alone: `defineSchema<AppConfig, never, string, 'prices'>({ … }).prices.env`. Like `D`, `L` names root keys only. An object that spells only half an entry (a validator without a description, or the reverse) throws an `OptionsError` naming its location. An entry that spells its own `path` keeps it.

A section object can be shared: `defineConfig` copies what it places and does not write into the objects it is given, so the same object nested under `primary` and under `replica` reads `primary.*` and `replica.*`.

### `defineSchema` and `pathPrefix`

`defineSchema(schema, { pathPrefix })` declares a section explicitly. It is needed in two cases:

- **To place a section elsewhere than under its key.** `pathPrefix` stamps `<prefix>.<key>` on every entry without a `path`, writing the stamped entries back into the object it is given, and `defineConfig` keeps them: `db: defineSchema({ host }, { pathPrefix: 'database' })` reads `database.host`. A plain section nested inside a prefixed one is placed under the prefix too (`database.replica.host`). Declaring the same object again with a different `pathPrefix` changes nothing: the first prefix stays.
- **To call the lower-level passes yourself.** `defineConfig` derives a nested section's location from its key; the bare passes (see [Lower-Level Passes](#-lower-level-passes)) only walk sections declared with `defineSchema`, and read an entry without a `path` at its own key name.

The declaration is a non-enumerable `SCHEMA_SYMBOL` marker, so a spread (`{ ...db }`) copies no declaration.

## 🪜 Sources and Precedence

Lowest precedence first:

1. **Defaults** — each entry's `default` (a function default is called).
2. **Files** — `load({ files })`, in the order given.
3. **Environment** — each entry's `env` (and `<env>_FILE`).
4. **Overrides** — `load({ overrides })`, shaped like the config.

The merge follows the schema: it recurses into declared sections, and every other value (an array, an object-valued key) is replaced whole. So `PORT` alone replaces `port` and leaves the other keys of its section untouched, while a file that sets `tags: { a: '1' }` replaces the whole `tags` object from a lower layer.

## 📄 Config Files

Files are parsed by [locter](https://github.com/tada5hi/locter): `.json`, `.yml`/`.yaml`, `.conf`, and modules (`.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, …), whose default export is used. A file that does not exist is skipped (and missing from `files`); a document that is not an object is skipped; a file that exists but cannot be accessed, read or parsed throws a `LoadError` naming it, with the original error (the file system's or the reader's) as `cause`. That `cause` is not confinity's own text: a parser may quote the offending line of the file, so do not log the cause chain of a `LoadError` for a file that can hold secrets. Keys named `__proto__`, `constructor` or `prototype` are dropped from every file, JSON variable and override.

A file the operator named explicitly (a `--config` path, say) should not be skipped when it is missing. Name it as an object and it throws a `LoadError` instead, with the file system's error as `cause`:

```typescript
await config.load({ files: ['app.yml', { path: options.config, required: true }] });
```

A file named more than once is read once, and is required if any naming says so.

A file is read at each key's `path`; `unknownKeys` lists everything else it holds, walking no deeper than the schema does. A key starting with `x-` is never reported, so a file can carry extension keys for other tools.

To parse with something else, pass `read` to the load (an async `Reader` on `load`, a `ReaderSync` on `loadSync`):

```typescript
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import type { Reader, ReaderSync } from 'confinity';

const read: Reader = async (filePath) => JSON.parse(await readFile(filePath, 'utf8'));
const readSync: ReaderSync = (filePath) => JSON.parse(readFileSync(filePath, 'utf8'));

await config.load({ files: 'app.json', read });
config.loadSync({ files: 'app.json', read: readSync });
```

A module is loaded once per process, so a second load of an edited `.ts` file still sees the old one. To read TypeScript configs (and the TypeScript files they import) fresh every time, pass a [locter](https://github.com/tada5hi/locter) registry that transpiles without a cache; plain JavaScript modules stay cached by Node:

```typescript
import { FormatRegistry } from 'locter';

const registry = new FormatRegistry({ module: { strategy: 'transpile', cache: false } });

await config.load({ files: 'app.config.ts', read: (filePath) => registry.read(filePath) });
config.loadSync({ files: 'app.config.ts', read: (filePath) => registry.readSync(filePath) });
```

`readConfigFiles` / `readConfigFilesSync` are that file step on its own, for a caller that needs the whole document and not only the keys a schema declares (to hand a section to another tool, say). They follow the same rules and answer one `{ file, data }` per file that exists and holds an object:

```typescript
import { readConfigFiles } from 'confinity';

const documents = await readConfigFiles(['app.yml', 'app.local.yml'], { cwd, read });
```

## 🌱 Environment Variables

An entry with `env` is read through its `readEnv`. Without one, the reader is inferred from the JSON Schema `type` the validator describes (validup's `describe()`). A nullable type (`type: [T, 'null']`, or `anyOf` of one typed branch and `{ type: 'null' }`) infers the reader of `T`, since a variable never yields `null`:

| Described `type` | Inferred reader      |
|------------------|----------------------|
| `string`         | `readEnvString`      |
| `integer`        | `readEnvInt`         |
| `number`         | `readEnvNumber`      |
| `boolean`        | `readEnvBoolStrict`  |

Anything else (a bare validator function, no `type`, a list of types, an object or an array) infers nothing, and the entry needs an explicit `readEnv`. The exported readers:

| Reader                | Reads                                                                              |
|-----------------------|------------------------------------------------------------------------------------|
| `readEnvString`       | The string; an empty one is skipped.                                               |
| `readEnvStringTrimmed` | The string without surrounding whitespace; a blank one is skipped.                |
| `readEnvInt`          | A plain decimal integer. Anything else (`1h`, `0x10`, `1e3`) is reported.          |
| `readEnvNumber`       | A decimal number, exponent notation included (`1.5`, `-2`, `1e3`). Anything else (`1.5x`, `0x10`, `Infinity`) is reported. |
| `readEnvBoolStrict`   | `true`/`t`/`1`/`yes`/`y`/`on` and `false`/`f`/`0`/`no`/`n`/`off`, any case. Anything else is reported. |
| `readEnvBool`         | `true`/`t`/`1` and `false`/`f`/`0`, any case. Anything else is skipped.             |
| `readEnvArray`        | A comma-separated list of trimmed entries; an empty list is skipped.               |
| `readEnvJSON`         | A JSON document, for a structured key. One that does not parse is reported.        |
| `readEnvJSONOrString` | A JSON document, else the untrimmed string, for the validator to refuse (reported as `invalid`, not `env`). |
| `readEnvBoolOrString` | A boolean word as a boolean, anything else as the string.                          |
| `readEnvRaw`          | The untrimmed string.                                                              |

Every reader skips an empty value, so the key keeps what a lower source gave it; all but `readEnvString` and `readEnvBoolOrString` skip a whitespace-only one too. With `rejectEmpty: true` (on the entry, or as the default in `defineConfig`), a set but blank (empty or whitespace-only) variable is reported instead, before its reader runs. A reader's message names the variable and never the value.

A custom `readEnv` reports a bad value by throwing envix's `InvalidValueError` (`import { InvalidValueError } from 'envix'`), with a message that names the variable but not the value; `ConfigError` repeats that message. Any other error a reader throws shows up as `The environment variable <NAME> could not be read.`, since its message might quote the value. A `ConfinityError` thrown by a reader is not collected; it propagates.

## 🔐 Secrets from `*_FILE`

An entry with `envFile: true` also answers to `<env>_FILE`. Set and not blank, it names a file (relative to `cwd`) whose content is the raw value; one trailing line break is removed, and the content is parsed by the entry's reader like the variable itself:

```bash
DB_PASSWORD_FILE=/run/secrets/db_password node server.mjs
```

Setting both `DB_PASSWORD` and `DB_PASSWORD_FILE` (neither blank), or naming a file that cannot be read, is reported, and so are a blank file and a set but blank `DB_PASSWORD_FILE` under `rejectEmpty: true` (without it, a blank `*_FILE` variable counts as not set). When one of the two variables is blank and the other is not, the blank one is ignored. A value read from a file counts as supplied for `required` and groups.

## 🧮 Derived Keys: `resolve`

`resolve` runs over the merged, validated document. `value` is what the sources produced for the key, typed as the key's own type or `undefined`, and `get(path)` reads any other key by its absolute document path, resolving it first if it derives too:

```typescript
publicUrl: {
    validator: createValidator(z.string()),
    description: 'The URL the service is reached at.',
    env: 'PUBLIC_URL',
    resolve: ({ value, get }) => value ?? `http://localhost:${get('port')}`,
},
```

Declaration order does not matter, a cycle throws an `OptionsError` naming the chain, and so does `get` of a path the config does not declare. Keys whose value comes only from `resolve` are listed in `D`.

`resolve` runs last, once the document has passed validation and the required and group checks. An error a resolver throws is therefore not collected into a `ConfigError`: it propagates from `load` unchanged.

`resolve` and `required.condition` must be pure: a resolver can run more than once per load (once when a `condition` reads its key, again in the final resolve).

## ❗ Required Keys

`required: true` demands that a file, the environment or an override supply the key; `required: { condition }` demands it when `condition` answers `true` (it reads the document through the same `get`). Required keys and groups are checked on the merged document before the final resolve produces the result. A **default never counts**: the check looks at what the sources supplied, not at the merged value, so a key that is required in production can still carry a development default.

`condition` can ask the same question with `isSupplied(path)`: whether a source supplied the key at that document path, or any key below it. `get` cannot tell, since it answers the merged value, default included:

```typescript
from: {
    validator: createValidator(z.string()),
    description: 'The sender address.',
    default: '',
    env: 'MAIL_FROM',
    // required as soon as any key of the `smtp` section is set
    required: { condition: ({ isSupplied }) => isSupplied('smtp') },
},
```

Like `get`, `isSupplied` takes the path in the document, which differs from the key's place in the config where a `path` or `pathPrefix` moved it. A path the schema does not reach throws an `OptionsError` when `condition` asks for it. In a `load`, a variable that is set but could not be read counts as supplied.

## 🔗 Groups

```typescript
defineConfig<AppConfig>({
    schema: { /* … */ },
    groups: [['smtp.host', 'smtp.user', 'smtp.password']],
});
```

The keys of a group are set all together or not at all, judged on what the sources supplied (again, never the defaults). Every key missing from a partly set group is reported.

## 🚨 Errors

Every error confinity raises itself extends `ConfinityError`. Errors from its dependencies pass through as they are: `loadSync` throws validup's `RunSyncViolationError` for an async validator, and the env readers and the bare passes (`readSchemaFromEnv`, `assertSchemaRequired`, …) throw envix's `InvalidValueError` / `NotSetError`; `load` folds the latter into its `ConfigError`.

| Error          | Thrown when                                                                          |
|----------------|--------------------------------------------------------------------------------------|
| `ConfigError`  | `load`/`loadSync` refused the configuration. Carries every problem in `issues`.     |
| `OptionsError` | A declaration cannot work (thrown by `defineConfig`, see [Declaring Keys](#-declaring-keys)); or, when that pass runs, a `resolve` cycle, a `get` of an undeclared path, or a JSON Schema conflict. |
| `LoadError`    | A config file exists but could not be accessed, read or parsed, or a required one does not exist. Carries `path` and, as `cause`, the reader's original error (which may quote the file). |

A `ConfigError` lists every issue of one load, so a deployment is fixed in one pass:

```text
The configuration is invalid:
- PORT / "port": The environment variable PORT must be an integer.
- TOKEN / "token": is required but not set.
- SMTP_USER / "smtp.user": must be set together with "smtp.host", "smtp.password".
```

Each `ConfigIssue` is `{ path, env?, code, message }`, with `code` one of `env` (the variable or its `*_FILE` could not be read), `invalid` (the validator refused the value), `required` and `group`. No message contains a config value, since it may be a secret: a validation issue reads only `is invalid (<code>).`, because a validator's own message can quote the value it refused.

Only problems with the document are collected. An error thrown by a `resolve` function, or by a `required.condition` over a document that passed validation, is not an issue: it propagates from `load` / `loadSync` unchanged.

## 📐 JSON Schema Export

```typescript
const document = config.toJSONSchema({ title: 'app' });
```

The result is a JSON Schema **draft 2020-12** document shaped like the config file: each key's property sits at its `path`, built from what its validator `describe()`s, plus its `description`, its static `default` (a function default is left out) and its environment variable under the annotation key `x-env` (set `envKey` to change it). `$defs` a validator describes are hoisted into the document's own; two keys defining one name differently, or two keys claiming one location, throw an `OptionsError`. A key whose validator describes nothing carries only these annotations.

## 🧱 Lower-Level Passes

`Config` is built from passes that are exported on their own, for a caller that layers sources itself:

| Function                                        | Does                                                                     |
|-------------------------------------------------|--------------------------------------------------------------------------|
| `buildSchemaDefaults(schema)`                   | The defaults.                                                            |
| `readSchemaFromFileTree(tree, schema)`          | The values a parsed document holds, read at each key's path.             |
| `findUnknownSchemaPaths(tree, schema)`          | The document paths no key claims (`x-` and prototype-reaching keys aside). |
| `readSchemaFromEnv(schema, source?, options?)`  | The environment values; throws the first failed read.                   |
| `safeReadSchemaFromEnv(schema, source?, options?)` | The same, collecting failed reads into `failures`.                    |
| `readSchemaEntryFromEnv(entry, source?, options?)` | One entry's environment value.                                       |
| `mergeSchemaData(schema, ...sources)`           | The schema-aware merge, lowest precedence first.                        |
| `mountSchema(container, schema)`                | Mounts every validator onto a validup `Container`.                       |
| `resolveSchemaData(schema, data)`               | Runs every `resolve`.                                                    |
| `findSchemaRequiredMissing(schema, data, { source })` | The required keys no source supplied.                              |
| `assertSchemaRequired(schema, data, { source })` | Throws envix's `NotSetError` naming every one of them.                 |
| `buildSchemaJSONSchema(schema, options)`        | The JSON Schema document.                                                |
| `resolveSchemaEnvReader(entry)` / `resolveSchemaEnvNames(entry)` | An entry's reader, and the variables it is read from. |
| `isSchemaEntryInput(value)`                     | Whether a value is an entry (a validator and a description).             |
| `isSchemaInput(value)`                          | Whether a value is a schema declared by `defineSchema`.                  |

`source` is an envix `IEnvix`, e.g. an `Envix` instance (default: the process environment).

Every pass that addresses a document by path (`readSchemaFromFileTree`, `findUnknownSchemaPaths`, `resolveSchemaData`, `findSchemaRequiredMissing`, `assertSchemaRequired`, `buildSchemaJSONSchema`) throws an `OptionsError` when two keys claim one path, or one key is read through a location another holds a value at; the defaults, environment, merge and mount passes address values by key, so one key name in two sections is fine there. Two sections that each hold a `host` therefore need a `pathPrefix` (or their entries a `path`) before they go through a path-addressed pass, also when no file is involved; `defineConfig` derives those paths itself.

`readSchemaFromFileTree` and the environment passes drop `__proto__`, `constructor` and `prototype` keys from what they read. Values you hand to `mergeSchemaData` yourself (overrides, a tree read some other way) are taken as they are.

The root handed to a pass may be a plain object; only a section nested in it has to be declared with `defineSchema` (a spread copies no declaration), and an entry without a `path` is read at its own key name. Keep shared entries in constants and compose a selection from them:

```typescript
import { createValidator } from '@validup/zod';
import { buildSchemaDefaults, defineSchema, readSchemaFromEnv } from 'confinity';
import { z } from 'zod';

const port = {
    validator: createValidator(z.number().int().min(1)),
    description: 'The port to listen on.',
    default: 3000,
    env: 'PORT',
};

const host = {
    validator: createValidator(z.string()),
    description: 'The database host.',
    default: 'localhost',
    env: 'DB_HOST',
};

const selection = {
    port,                                                    // the root may be plain
    db: defineSchema<{ host: string }>({ host }, { pathPrefix: 'db' }), // a nested section is declared
};

const defaults = buildSchemaDefaults(selection);   // { port: 3000, db: { host: 'localhost' } }
const env = readSchemaFromEnv(selection);          // { port: 81, db: {} } when only PORT=81
```

## 🧪 Validators: zod and Hand-Written

An entry takes any validup validator. To use zod, wrap the schema with `createValidator` from `@validup/zod`; it describes itself from zod's JSON Schema, so env readers are inferred and the export is filled in.

A validator can also be written by hand: a function of validup's context that returns the value or throws, or a descriptor that adds `describe()`:

```typescript
const port = {
    validator: {
        run: ({ value }: { value: unknown }) => {
            if (typeof value !== 'number' || !Number.isInteger(value)) {
                throw new Error('must be an integer');
            }

            return value;
        },
        describe: () => ({ type: 'integer' }),   // so PORT is read with readEnvInt
    },
    description: 'The port to listen on.',
    default: 3000,
    env: 'PORT',
};
```

A bare function describes nothing, so an entry using one with `env` names its `readEnv`.

## ✅ Requirements

- **Node.js** `>=24`
- **ESM only**; there is no CommonJS (`require`) entry point.

Upgrading from v2? See [MIGRATION.md](./MIGRATION.md).

## 📄 License

Published under the [MIT License](./LICENSE). Copyright © Peter Placzek ([tada5hi](https://github.com/tada5hi)).
