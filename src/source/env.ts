/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { type IEnvix, envix } from 'envix';
import { readSchemaEntryFromEnv } from '../entry/env';
import type { SchemaEnvReadOptions } from '../entry/types';
import { ConfinityError } from '../errors';
import type { SchemaInput } from '../schema/types';
import { visitSchema } from '../schema/walk';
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

    visitSchema(schema, {
        entry: (name, entry, path) => {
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
                    path,
                    env: entry.env as string,
                    error,
                });
            }
        },
        section: (name, section) => {
            const result = safeReadSchemaFromEnv<any>(section, source, options);

            data[name] = result.data;
            failures.push(...result.failures);
        },
    });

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
