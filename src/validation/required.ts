/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { NotSetError } from 'envix';
import { isSchemaEntryInput } from '../entry/check';
import { assertSchemaValue, isSchemaInput } from '../schema/check';
import { createSchemaPathGetter } from '../source/getter';
import type {
    SchemaInput,
    SchemaRequiredMissing,
    SchemaRequiredOptions,
    SchemaRequiredSource,
} from '../schema/types';

function readSection(value: unknown, key: string) : Record<string, unknown> | undefined {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) {
        return undefined;
    }

    const section = (value as Record<string, unknown>)[key];

    return typeof section === 'object' && section !== null ?
        section as Record<string, unknown> :
        undefined;
}

/**
 * Whether a `when` asks for its key. With `skipFailedWhen`, a `when` that
 * throws drops only its own key's check.
 */
function isRequiredWhen(
    when: (ctx: { get: (path: string) => unknown }) => boolean,
    get: (path: string) => unknown,
    skipFailedWhen: boolean,
) : boolean {
    if (!skipFailedWhen) {
        return when({ get });
    }

    try {
        return when({ get });
    } catch {
        return false;
    }
}

function collectMissing<T>(
    schema: SchemaInput<T>,
    source: SchemaRequiredSource<any>,
    get: (path: string) => unknown,
    missing: SchemaRequiredMissing[],
    skipFailedWhen: boolean,
) : void {
    const keys = Object.keys(schema) as (keyof T)[];

    for (const key of keys) {
        const entry = schema[key];
        const name = key as string;

        if (isSchemaInput(entry)) {
            collectMissing<any>(entry, {
                env: readSection(source.env, name),
                file: readSection(source.file, name),
                overrides: readSection(source.overrides, name),
            }, get, missing, skipFailedWhen);

            continue;
        }

        if (!isSchemaEntryInput(entry)) {
            assertSchemaValue(name);
        }

        if (!entry.required) {
            continue;
        }

        if (entry.required !== true && !isRequiredWhen(entry.required.when, get, skipFailedWhen)) {
            continue;
        }

        const supplied = [source.env, source.file, source.overrides].some(
            (data) => typeof data === 'object' &&
                data !== null &&
                Object.hasOwn(data, name) &&
                typeof (data as Record<string, unknown>)[name] !== 'undefined',
        );

        if (!supplied) {
            missing.push({ path: entry.path || name, ...(entry.env ? { env: entry.env } : {}) });
        }
    }
}

function describeMissing(item: SchemaRequiredMissing, source: SchemaRequiredSource<any>) : string {
    const labels : string[] = [];

    if (source.env && item.env) {
        labels.push(item.env);
    }

    if (source.file) {
        labels.push(`"${item.path}" in the configuration file`);
    }

    return labels.length > 0 ? labels.join(' or ') : `"${item.path}"`;
}

/**
 * Every entry declared `required` (unconditionally, or by its `when`) that
 * none of the given sources supplied explicitly.
 *
 * Presence is read from the SOURCE data (the results of `readSchemaFromEnv`
 * and `readSchemaFromFileTree`, and the overrides), never from the merged
 * document, so a value the defaults alone produced still counts as unset (one a
 * source supplied is set, even when it equals the default). `data` is the merged document, the input
 * `resolveSchemaData` takes: `when` reads it through the same lazy path
 * getter, so it may ask for a derived key.
 */
export function findSchemaRequiredMissing<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
    options: SchemaRequiredOptions<T>,
) : SchemaRequiredMissing[] {
    return findRequiredMissing(schema, data, options, false);
}

/**
 * {@link findSchemaRequiredMissing}, optionally dropping only the check of a
 * key whose `when` throws (over a document validation refused, which says
 * nothing new) while every other key is still checked. Internal.
 */
export function findRequiredMissing<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
    options: SchemaRequiredOptions<T>,
    skipFailedWhen: boolean,
) : SchemaRequiredMissing[] {
    const { get } = createSchemaPathGetter(schema, data);

    const missing : SchemaRequiredMissing[] = [];

    collectMissing(schema, options.source, get, missing, skipFailedWhen);

    return missing;
}

/**
 * Throw when {@link findSchemaRequiredMissing} finds a missing key.
 *
 * Every missing key is reported in ONE envix `NotSetError`, its message
 * naming the variable and/or the document path of each, its `keys` the
 * variables.
 */
export function assertSchemaRequired<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
    options: SchemaRequiredOptions<T>,
) : void {
    const missing = findSchemaRequiredMissing(schema, data, options);

    if (missing.length === 0) {
        return;
    }

    throw new NotSetError({
        message: `Required configuration is not set: ${missing.map((item) => describeMissing(item, options.source)).join('; ')}.`,
        keys: missing
            .map((item) => item.env)
            .filter((env) : env is string => typeof env === 'string'),
    });
}
