# Redesign confinity (v3): declare a config once, load it from files and env

Status: accepted (2026-12-20). Both decisions are made, see below.

**Goal:** one package, one entry point. It replaces `@authup/server-config-kit` and the hand-written config code in hub, skrivo, chamvi and auctaria.

## Design
- `defineConfig<T>({ port: { validator, env: 'PORT', default: 3000, description } })`, with nested sections declared by `defineSchema`.
- `config.load()` and `config.loadSync()` run every step: defaults, files, env, overrides, validate, resolve, required. Later sources win.
- They return the typed data, the files read and any unknown keys. Env-only apps name no file, and none is looked for.
- Kept from the config kit: `resolve` with `get(path)`, `required` with `when`, `blank`, typed completeness (every key needs an entry), and the single passes as exported functions.
- Kept from confinity: reading through locter, errors naming the file, stripping of prototype keys, copied results.
- New: one error listing every bad key by env name and path, never its value.
- New: all-or-none key groups, `*_FILE` secrets, and an env reader inferred for plain string, number and boolean types.
- JSON Schema export stays, built from each validator's `describe()` (draft 2020-12); the env annotation key is configurable.
- Dependencies: `validup` (peer), `envix`, `locter`. `pathtrace` and `smob` go. Node floor rises to 24.

## Decisions
- `Store`, `FSStore`, `Container`, `NamingScheme` and file-name namespaces are removed. Several files still layer in order.
- Validation is pure validup: an entry carries a validup `Validator`, not a zod type. confinity has no zod dependency; a caller who wants zod wraps it with `@validup/zod`.
- Type information for the JSON Schema export and the inferred env readers comes from `validator.describe()`.

## Steps
1. Branch from `origin/master` and commit this plan.
2. Port the config kit's source and its two spec files, without `@authup/kit` and without zod.
3. Add file loading, `load` / `loadSync` and the combined error, then groups and `*_FILE`.
4. Replace the old store API and its tests; rewrite the README, agent docs and a v2 to v3 guide.
5. Before release, try a packed build in auctaria (env only) and authup (`authup.yml` plus env). Their existing config tests must pass.
6. Release v3, then one PR per app: auctaria, authup (deletes `server-config-kit`), skrivo, hub, chamvi.

## Not in this plan
- authup's own keys (`@authup/server-config`) stay in authup.
- The entity repo gets its own plan, with `save` and transaction behaviour as options, as you suggested.
