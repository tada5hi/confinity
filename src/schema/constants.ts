/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

export const SCHEMA_SYMBOL = Symbol.for('confinity.schema');

/**
 * The `pathPrefix` a schema was declared with, so `defineConfig` places a
 * section nested inside it under the same prefix.
 */
export const SCHEMA_PREFIX_SYMBOL = Symbol.for('confinity.schema.prefix');
