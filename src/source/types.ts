/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * One key whose environment read failed: the document path of the key, the
 * variable it names and what the read threw.
 */
export type SchemaEnvFailure = {
    path: string,
    env: string,
    error: unknown
};

export type SchemaEnvResult<T> = {
    data: Partial<T>,
    failures: SchemaEnvFailure[]
};
