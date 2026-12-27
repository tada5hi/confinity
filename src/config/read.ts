/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isModuleRecord, read, readSync } from 'locter';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { isObject } from 'validup';
import { LoadError, OptionsError } from '../errors';
import { sanitize } from '../utils/copy';
import type {
    ConfigDocument,
    ConfigFiles,
    ConfigFilesOptions,
    ConfigFilesSyncOptions,
} from './types';

type ResolvedFile = {
    /**
     * The absolute path.
     */
    path: string,
    required: boolean
};

/**
 * A file that does not exist (or whose parent is not a directory) is
 * skipped, unless it is required; any other failure to reach it, a
 * directory the process cannot traverse for one, is an error naming the
 * file rather than a silent skip.
 */
function toMissing(file: ResolvedFile, error: unknown) : false {
    const code = isObject(error) ? error.code : undefined;

    if (!file.required && (code === 'ENOENT' || code === 'ENOTDIR')) {
        return false;
    }

    throw new LoadError(file.path, { cause: error });
}

function isThenable(value: unknown) : value is PromiseLike<unknown> {
    return (typeof value === 'object' || typeof value === 'function') &&
        value !== null &&
        typeof (value as { then?: unknown }).then === 'function';
}

/**
 * The files as given, each once under its absolute path and in the order
 * first named. A file named twice is required if either naming says so.
 */
function resolveFiles(files: ConfigFiles, cwd: string = process.cwd()) : ResolvedFile[] {
    const output = new Map<string, ResolvedFile>();

    for (const item of Array.isArray(files) ? files : [files]) {
        const file = typeof item === 'string' ? { path: item } : item;

        const unknown = isObject(file) ?
            Object.keys(file).filter((key) => key !== 'path' && key !== 'required') :
            [];

        if (
            !isObject(file) ||
            typeof file.path !== 'string' ||
            (typeof item !== 'string' && file.path.length === 0) ||
            (typeof file.required !== 'undefined' && typeof file.required !== 'boolean') ||
            unknown.length > 0
        ) {
            throw new OptionsError(
                'Every item of "files" is a path, or an object holding a `path` and optionally a boolean `required`.',
            );
        }

        const resolved = path.resolve(cwd, file.path);
        const required = file.required === true || output.get(resolved)?.required === true;

        output.set(resolved, { path: resolved, required });
    }

    return output.values().toArray();
}

/**
 * A module namespace, by its tag, so the proxy locter's transpiling reader
 * wraps one in counts too. Parsed data cannot carry the tag.
 */
function isModuleNamespace(value: unknown) : boolean {
    return Object.prototype.toString.call(value) === '[object Module]';
}

/**
 * Keep what a reader returned as a document, if it holds one: a module's
 * default export is unwrapped, anything that is not an object is skipped,
 * and prototype-reaching keys are stripped.
 *
 * A module is told by locter's brand or by being a module namespace
 * (which is what locter's `readSync` answers for an ES module), never by
 * the presence of a `default` key: a data file may spell one itself.
 */
function addDocument(documents: ConfigDocument[], file: string, raw: unknown) : void {
    const data : unknown = isModuleRecord(raw) || isModuleNamespace(raw) ?
        (raw as Record<string, unknown>).default :
        raw;

    if (isObject(data)) {
        documents.push({ file, data: sanitize(data) });
    }
}

/**
 * Read the config files that exist, in the order given: one document per
 * file that holds an object, as the reader parsed it (a module's default
 * export unwrapped, prototype-reaching keys stripped). This is the file
 * step of `Config.load`, for a caller that needs the whole document, not
 * only the keys a schema declares.
 *
 * A file that does not exist is skipped, unless it is named
 * `{ path, required: true }`; that one, and one that exists but cannot be
 * accessed, read or parsed, throws a `LoadError`.
 */
export async function readConfigFiles(
    files: ConfigFiles,
    options: ConfigFilesOptions = {},
) : Promise<ConfigDocument[]> {
    const reader = options.read ?? ((filePath: string) => read(filePath));
    const documents : ConfigDocument[] = [];

    for (const entry of resolveFiles(files, options.cwd)) {
        const file = entry.path;
        const exists = await fs.promises.access(file).then(() => true, (error: unknown) => toMissing(entry, error));

        if (!exists) {
            continue;
        }

        let raw : unknown;

        try {
            raw = await reader(file);
        } catch (cause) {
            throw new LoadError(file, { cause });
        }

        addDocument(documents, file, raw);
    }

    return documents;
}

/**
 * Synchronous twin of {@link readConfigFiles}.
 *
 * A reader that answers a promise anyway (an async function is assignable
 * to `ReaderSync`) is refused with a `LoadError` rather than read as an
 * empty document; its promise is given a handler, so a later rejection is
 * not reported as unhandled.
 */
export function readConfigFilesSync(
    files: ConfigFiles,
    options: ConfigFilesSyncOptions = {},
) : ConfigDocument[] {
    const reader = options.read ?? ((filePath: string) => readSync(filePath));
    const documents : ConfigDocument[] = [];

    for (const entry of resolveFiles(files, options.cwd)) {
        const file = entry.path;

        try {
            fs.accessSync(file);
        } catch (error) {
            toMissing(entry, error);

            continue;
        }

        let raw : unknown;

        try {
            raw = reader(file);
        } catch (cause) {
            throw new LoadError(file, { cause });
        }

        if (isThenable(raw)) {
            raw.then(undefined, () => undefined);

            throw new LoadError(file, { cause: new Error('The synchronous reader returned a promise; it must return the parsed file.') });
        }

        addDocument(documents, file, raw);
    }

    return documents;
}
