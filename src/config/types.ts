/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Envix } from 'envix';
import type { SchemaJSONSchemaOptions } from '../json-schema/types';
import type { SchemaInput } from '../schema/types';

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

export type ConfigOptions = {
    /**
     * The directory a relative file path (a config file, a `*_FILE` secret)
     * is resolved against.
     *
     * default: process.cwd()
     */
    cwd?: string,
    /**
     * The config files, lowest precedence first. One that does not exist is
     * skipped; one that exists but cannot be accessed or read throws a
     * `LoadError`.
     *
     * default: none
     */
    files?: string | string[],
    /**
     * Keys that are set all together or not at all, each inner list naming
     * them by absolute document path. Only a file, the environment and the
     * overrides set a key; a default does not.
     */
    groups?: string[][],
    /**
     * default: locter's `read`
     */
    read?: Reader,
    /**
     * default: locter's `readSync`
     */
    readSync?: ReaderSync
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

export type ConfigFilesOptions = {
    /**
     * The directory a relative file path is resolved against.
     *
     * default: process.cwd()
     */
    cwd?: string,
    /**
     * default: locter's `read`
     */
    read?: Reader
};

export type ConfigFilesSyncOptions = {
    /**
     * default: process.cwd()
     */
    cwd?: string,
    /**
     * default: locter's `readSync`
     */
    read?: ReaderSync
};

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
     * Replaces the `cwd` the config was defined with, for this load: the
     * directory its files and `*_FILE` secrets are resolved against.
     */
    cwd?: string,
    /**
     * Replaces (never extends) the `files` the config was defined with, for
     * this load. Lowest precedence first.
     */
    files?: string | string[],
    /**
     * Where environment variables are read from: an `Envix` instance, or a
     * plain record of them.
     *
     * default: the process environment
     */
    env?: Envix | Record<string, string | undefined>,
    /**
     * Values set in code, shaped like the config. The highest precedence.
     */
    overrides?: DeepPartial<T>
};

export type ConfigLoadOptions<T> = ConfigLoadBaseOptions<T> & {
    /**
     * Replaces the `read` the config was defined with, for this load.
     */
    read?: Reader
};

export type ConfigLoadSyncOptions<T> = ConfigLoadBaseOptions<T> & {
    /**
     * Replaces the `readSync` the config was defined with, for this load.
     */
    read?: ReaderSync
};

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
