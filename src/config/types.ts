/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IEnvix } from 'envix';
import type { SchemaJSONSchemaOptions } from '../json-schema/types';
import type { Schema, SchemaInput } from '../schema/types';

/**
 * Parses one config file. Given the absolute path, resolves to whatever the
 * file holds; the config unwraps a module's default export and skips a
 * document that is not an object.
 */
export type Reader = (filePath: string) => Promise<unknown>;

/**
 * Synchronous twin of {@link Reader}, used by `loadSync`.
 */
export type ReaderSync = (filePath: string) => unknown;

export type ConfigOptions<T> = {
    /**
     * The root schema: one entry per key of the config, a plain nested
     * object per section.
     */
    schema: SchemaInput<T>,
    /**
     * Keys that are set all together or not at all, each inner list naming
     * them by absolute document path. Only a file, the environment and the
     * overrides set a key; a default does not.
     */
    groups?: string[][],
    /**
     * What `rejectEmpty` is for an entry that reads a variable and does not
     * say itself: with `true`, a set but blank variable is an error for the
     * whole config, and an entry opts out with `rejectEmpty: false`.
     *
     * default: false
     */
    rejectEmpty?: boolean
};

/**
 * {@link ConfigOptions} as `defineConfig` takes them: the schema is typed
 * against `T`, so a key of `T` without an entry is a type error.
 */
export type ConfigDefineOptions<
    T,
    D extends keyof T = never,
    E extends string = string,
    L extends keyof T = never,
> = Omit<ConfigOptions<T>, 'schema'> & {
    schema: Schema<T, D, E, L>
};

/**
 * A config file that was read and holds an object.
 */
export type ConfigDocument = {
    /**
     * The absolute path of the file.
     */
    file: string,
    data: Record<string, unknown>
};

/**
 * A config file named with what a bare path cannot say: `required` makes a
 * file that does not exist an error, not a skip (a path the operator
 * passed explicitly, say).
 */
export type ConfigFile = {
    /**
     * Resolved against `cwd`, like a bare path.
     */
    path: string,
    required?: boolean
};

/**
 * The files of a load: one or several, each a path or a {@link ConfigFile}.
 */
export type ConfigFiles = string | ConfigFile | (string | ConfigFile)[];

/**
 * `T` with every key optional at every depth. An array is one value, so it
 * is given whole.
 */
export type DeepPartial<T> = T extends readonly unknown[] ?
    T :
    T extends Record<string, any> ?
        { [K in keyof T]?: DeepPartial<T[K]> } :
        T;

/**
 * What `load` and `loadSync` share. Each adds its own `read`.
 */
export type ConfigLoadBaseOptions<T> = {
    /**
     * The directory a relative file path (a config file, a `*_FILE` secret)
     * is resolved against.
     *
     * default: process.cwd()
     */
    cwd?: string,
    /**
     * The config files, lowest precedence first. One that does not exist is
     * skipped, unless it is named `{ path, required: true }`; that one, and
     * one that exists but cannot be accessed or read, throws a `LoadError`.
     *
     * default: none
     */
    files?: ConfigFiles,
    /**
     * Where environment variables are read from: an envix `IEnvix` (an `Envix` instance), or a
     * plain record of them.
     *
     * default: the process environment
     */
    env?: IEnvix | Record<string, string | undefined>,
    /**
     * Values set in code, shaped like the config. The highest precedence.
     */
    overrides?: DeepPartial<T>
};

export type ConfigLoadOptions<T> = ConfigLoadBaseOptions<T> & {
    /**
     * default: locter's `read`
     */
    read?: Reader
};

export type ConfigLoadSyncOptions<T> = ConfigLoadBaseOptions<T> & {
    /**
     * default: locter's `readSync`
     */
    read?: ReaderSync
};

/**
 * The options of `readConfigFiles` / `readConfigFilesSync`: the file part of
 * a load.
 */
export type ConfigFilesOptions = Pick<ConfigLoadOptions<unknown>, 'cwd' | 'read'>;

export type ConfigFilesSyncOptions = Pick<ConfigLoadSyncOptions<unknown>, 'cwd' | 'read'>;

export type ConfigLoadResult<T> = {
    data: T,
    /**
     * The absolute paths of the files that contributed, in order.
     */
    files: string[],
    /**
     * The document paths no key claims, across all files, each once, in the
     * order first seen.
     */
    unknownKeys: string[]
};

export type ConfigJSONSchemaOptions = SchemaJSONSchemaOptions;

export interface IConfig<T> {
    /**
     * The prepared copy of the declared schema, for reading only: it is
     * checked, indexed and mounted once, at construction, so a change to it
     * afterwards is not supported.
     */
    readonly schema: SchemaInput<T>;

    /**
     * Read every source (defaults, files, environment, overrides), validate
     * the merged document and resolve its derived keys. Everything wrong
     * with the document is thrown as ONE `ConfigError`.
     */
    load(options?: ConfigLoadOptions<T>): Promise<ConfigLoadResult<T>>;

    /**
     * Synchronous twin of {@link IConfig.load}. A validator that answers a
     * promise makes it throw validup's `RunSyncViolationError`.
     */
    loadSync(options?: ConfigLoadSyncOptions<T>): ConfigLoadResult<T>;

    /**
     * The JSON Schema (draft 2020-12) document of the configuration file.
     */
    toJSONSchema(options: ConfigJSONSchemaOptions): Record<string, unknown>;
}
