/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { type IEnvix, envix } from 'envix';
import { isSchemaEntryInput } from '../entry/check';
import { readSchemaEntryFromEnv } from '../entry/env';
import type { SchemaEnvReadOptions } from '../entry/types';
import { ConfinityError } from '../errors';
import { assertSchemaValue, isSchemaInput } from '../schema/check';
import type { SchemaInput } from '../schema/types';
import type { SchemaEnvFailure, SchemaEnvResult } from './types';

/**
 * {@link readSchemaFromEnv}, but a key whose read fails (a blank value it
 * rejects, a value its reader refuses, an unreadable `*_FILE`) is collected
 * into `failures` rather than thrown, so every broken variable is reported
 * at once. A declaration error (an `OptionsError`) is not a property of the
 * environment and still throws.
 */
export function safeReadSchemaFromEnv<T>(
    schema: SchemaInput<T>,
    source: IEnvix = envix,
    options: SchemaEnvReadOptions = {},
) : SchemaEnvResult<T> {
    const data : Record<string, unknown> = {};
    const failures : SchemaEnvFailure[] = [];

    const keys = Object.keys(schema) as (keyof T)[];

    for (const key of keys) {
        const entry = schema[key];
        const name = key as string;

        if (isSchemaEntryInput(entry)) {
            try {
                const value = readSchemaEntryFromEnv(entry, source, options);

                if (typeof value !== 'undefined') {
                    data[name] = value;
                }
            } catch (error) {
                if (error instanceof ConfinityError) {
                    throw error;
                }

                failures.push({
                    path: entry.path || name,
                    env: entry.env as string,
                    error,
                });
            }

            continue;
        }

        if (isSchemaInput(entry)) {
            const section = safeReadSchemaFromEnv<any>(entry, source, options);

            data[name] = section.data;
            failures.push(...section.failures);

            continue;
        }

        assertSchemaValue(name);
    }

    return { data: data as Partial<T>, failures };
}

/**
 * The values every schema key carrying an environment variable name reads
 * from the environment. A key without one, an unset variable, and a reader
 * answering undefined are all skipped, so the caller's own defaults stand.
 * The first key whose read fails throws what its read threw.
 *
 * Variables are read from `source`, the process environment unless given.
 */
export function readSchemaFromEnv<T>(
    schema: SchemaInput<T>,
    source: IEnvix = envix,
    options: SchemaEnvReadOptions = {},
) : Partial<T> {
    const { data, failures } = safeReadSchemaFromEnv(schema, source, options);

    const [failure] = failures;

    if (failure) {
        throw failure.error;
    }

    return data;
}
