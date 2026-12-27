/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Validator, ValidatorFn } from 'validup';

export type SchemaEnvReader = (raw: string, name: string) => unknown;

export type SchemaResolveContext<V = unknown> = {
    /**
     * What defaults, the file, the environment and the overrides produced
     * for this key; undefined when none of them did. `load` has validated
     * it, except where a `condition` runs the resolver over a document
     * validation refused. `resolveSchemaData` takes it as it is given.
     */
    value: V | undefined,
    /**
     * Any other key of the document, by its absolute dotted path. Resolved on
     * demand, so the declaration order of a schema never matters; a
     * reference cycle throws rather than deadlocking or returning undefined.
     */
    get: (path: string) => unknown,
};

/**
 * Spelled as a method, whose parameter TypeScript compares bivariantly: a
 * plain function type would make `V` invariant, so an entry of a `string`
 * key could no longer be used for a `string | undefined` one.
 */
export type SchemaEntryResolver<V> = {
    bivarianceHack(ctx: SchemaResolveContext<V>): V
}['bivarianceHack'];

export type SchemaRequiredContext = Pick<SchemaResolveContext, 'get'> & {
    /**
     * Whether a source (a file, the environment, an override) supplied the
     * key at this absolute document path, or any key below it, so a section
     * is asked for by its location (`isSupplied('smtp')`). A default never
     * counts, which `get` cannot tell: it answers the merged value. Like
     * `get`, it takes the path in the document, which is not the key's
     * place in the config when a `path` or a `pathPrefix` moved it. A path
     * the schema does not reach throws an `OptionsError`.
     */
    isSupplied: (path: string) => boolean
};

/**
 * `true` requires the key unconditionally; `condition` decides per document, over
 * the same lazy path getter the resolve pass uses (e.g. production only) and
 * over what the sources supplied (e.g. only with the rest of its section).
 */
export type SchemaEntryRequired = true | {
    condition: (ctx: SchemaRequiredContext) => boolean
};

/**
 * The source data {@link assertSchemaRequired} checks a required key's
 * presence in: what `readSchemaFromEnv` and `readSchemaFromFileTree` returned,
 * and the overrides a caller passed in code. Only the sources given count: a value
 * the defaults alone produced is unset, while one a source supplied is set,
 * even when it equals the default.
 */
export type SchemaRequiredSource<T> = {
    env?: Partial<T>,
    file?: Partial<T>,
    overrides?: Partial<T>
};

/**
 * A required key no source supplied: its document path and, when it declares
 * one, its environment variable.
 */
export type SchemaRequiredMissing = {
    path: string,
    env?: string
};

export type SchemaRequiredOptions<T> = {
    source: SchemaRequiredSource<T>
};

/**
 * What a key's value is checked against: a validup validator, either a
 * descriptor (`{ run, describe? }`) or a bare validator function.
 */
export type SchemaEntryValidator<V = unknown> = Validator<any, V> | ValidatorFn<any, V>;

/**
 * The strict declaration shape a schema is written in: every key needs an
 * entry, a default is required unless K is one of the derived keys D, a
 * reader needs a variable to read, and E narrows the environment variable
 * name type.
 *
 * `validator` is bound to the key's own output (`T[K]`) rather than to
 * `unknown`, so an entry whose validator produces the wrong type fails the
 * build where it is declared. Unbound, a string validator for `port` would
 * compile and only surface as a rejected value at runtime.
 */
export type SchemaEntry<
    T,
    KEY extends keyof T,
    DEFAULT_KEY extends keyof T = never,
    ENV_KEY extends string = string,
> = {
    validator: SchemaEntryValidator<T[KEY]>,
    description: string,
    /**
     * The absolute dotted location of the key in the configuration document.
     * Absent means it is derived from the key name, or from the section the
     * entry was declared in (see `defineSchema`'s `pathPrefix`).
     */
    path?: string,
    /**
     * Derive this key from the document, after the passes have merged.
     *
     * `value` is what defaults, file and environment produced, and `get`
     * reaches ANY other key by its absolute document path, resolving it
     * first if it derives too. So normalization is declared next to the key
     * it normalizes, and every program reading the same document computes
     * the same answer without calling anything itself:
     *
     *   publicUrl:  ({ value, get }) => value ?? `http://${get('server.host')}:${get('server.port')}`
     *   loginUrl:   ({ value, get }) => value || `${get('publicUrl')}/login`
     *
     * By PATH rather than by entry reference: {@link defineSchema} clones an
     * entry when it stamps a path prefix, so an object held from elsewhere is
     * not the object in the schema, and a caller composes its own selection
     * by spreading, which flattens sections. The absolute path is the one
     * address that survives both.
     */
    resolve?: SchemaEntryResolver<T[KEY]>,
    /**
     * The key must be supplied explicitly by a source, see
     * {@link assertSchemaRequired}.
     */
    required?: SchemaEntryRequired,
    /**
     * Fail the environment read, naming the variable, when it is set but
     * empty or whitespace-only. By default such a variable counts as not
     * set and the key is left to the lower sources.
     */
    rejectEmpty?: boolean,
    /**
     * Also read the key from the file `<env>_FILE` names (a mounted secret),
     * see `readSchemaEntryFromEnv`. Needs an `env`.
     */
    envFile?: boolean
} & (KEY extends DEFAULT_KEY ?
    { default?: undefined } :
    { default: T[KEY] | (() => T[KEY]) }
) & (
    /**
     * `readEnv` is optional: absent, it is inferred from what the validator
     * describes (see `resolveSchemaEnvReader`). A reader without a variable
     * never fires, so it is refused.
     */
    { env: ENV_KEY, readEnv?: SchemaEnvReader } |
    { env?: undefined, readEnv?: undefined }
);

/**
 * Whether a key's value could be described by a nested SCHEMA rather than by
 * one entry: only a plain object could, so a string, a number, a boolean, an
 * array or a union of them leaves the entry as the sole possibility.
 *
 * The `[V]` tuple stops the check distributing over a union, which is what a
 * key like `redis` (a URL, a boolean or an options object) needs: distributed,
 * its object arm alone would make the key ambiguous.
 */
type IsSchema<V> = [V] extends [readonly any[]] ?
    false :
    [V] extends [Record<string, any>] ? true : false;

/**
 * `-?` strips the optional modifier an optional key would otherwise carry
 * over: every key needs an entry, derived or not.
 *
 * `L` lists the keys whose value is an object but which are one entry (a
 * leaf), never a section: typed as a `SchemaEntry` alone, its fields can be
 * read without narrowing. Like `D`, it names keys of this level only.
 */
export type Schema<
    T,
    D extends keyof T = never,
    E extends string = string,
    L extends keyof T = never,
> = {
    [K in keyof T]-?: K extends L ?
        SchemaEntry<T, K, D, E> :
        IsSchema<T[K]> extends true ?
            SchemaEntry<T, K, D, E> | Schema<T[K], never, E> :
            SchemaEntry<T, K, D, E>
};

/**
 * The loose consumption shape the helpers take. Every strict schema is
 * assignable to it, so a helper needs to know neither which keys are
 * derived nor which environment variable names exist.
 */
export type SchemaEntryInput<T, K extends keyof T> = {
    validator: SchemaEntryValidator,
    description: string,
    path?: string,
    default?: T[K] | (() => T[K]),
    env?: string,
    readEnv?: SchemaEnvReader,
    resolve?: SchemaEntryResolver<T[K]>,
    required?: SchemaEntryRequired,
    rejectEmpty?: boolean,
    envFile?: boolean
};

export type SchemaInput<T> = {
    [K in keyof T]-?: IsSchema<T[K]> extends true ?
        SchemaEntryInput<T, K> | SchemaInput<T[K]> :
        SchemaEntryInput<T, K>
};

export type SchemaDefineOptions = {
    pathPrefix?: string
};
