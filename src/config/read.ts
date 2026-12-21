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
import { types } from 'node:util';
import { isObject } from 'validup';
import { LoadError } from '../errors';
import { sanitize } from './sanitize';
import type {
    ConfigDocument,
    ConfigFilesOptions,
    ConfigFilesSyncOptions,
} from './types';

/**
 * A file that does not exist (or whose parent is not a directory) is
 * skipped; any other failure to reach it, a directory the process cannot
 * traverse for one, is an error naming the file rather than a silent skip.
 */
function toMissing(file: string, error: unknown) : false {
    const code = isObject(error) ? error.code : undefined;

    if (code === 'ENOENT' || code === 'ENOTDIR') {
        return false;
    }

    throw new LoadError(file, { cause: error });
}

function isThenable(value: unknown) : value is PromiseLike<unknown> {
    return (typeof value === 'object' || typeof value === 'function') &&
        value !== null &&
        typeof (value as { then?: unknown }).then === 'function';
}

function resolveFiles(files: string | string[], cwd: string = process.cwd()) : string[] {
    const input = typeof files === 'string' ? [files] : files;

    return [...new Set(input.map((file) => path.resolve(cwd, file)))];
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
    const data : unknown = isModuleRecord(raw) || types.isModuleNamespaceObject(raw) ?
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
 * A file that does not exist is skipped; one that exists but cannot be
 * accessed, read or parsed throws a `LoadError`.
 */
export async function readConfigFiles(
    files: string | string[],
    options: ConfigFilesOptions = {},
) : Promise<ConfigDocument[]> {
    const reader = options.read ?? ((filePath: string) => read(filePath));
    const documents : ConfigDocument[] = [];

    for (const file of resolveFiles(files, options.cwd)) {
        const exists = await fs.promises.access(file).then(() => true, (error: unknown) => toMissing(file, error));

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
    files: string | string[],
    options: ConfigFilesSyncOptions = {},
) : ConfigDocument[] {
    const reader = options.read ?? ((filePath: string) => readSync(filePath));
    const documents : ConfigDocument[] = [];

    for (const file of resolveFiles(files, options.cwd)) {
        try {
            fs.accessSync(file);
        } catch (error) {
            toMissing(file, error);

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

            throw new LoadError(file, { cause: new Error('The synchronous reader returned a promise; readSync must return the parsed file.') });
        }

        addDocument(documents, file, raw);
    }

    return documents;
}
