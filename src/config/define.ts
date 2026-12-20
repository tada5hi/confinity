/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { defineSchema } from '../schema/define';
import type { Schema, SchemaInput } from '../schema/types';
import { Config } from './module';
import type { ConfigOptions } from './types';

/**
 * Declare a configuration: the schema of its keys, plus where its files are
 * and which keys belong together.
 *
 * The object given IS the root schema: it is declared with `defineSchema`
 * here, so only a nested section is declared by hand. As there, the
 * parameter type is the exhaustiveness guard, so `T` (and the derived keys
 * `D`, the variable names `E`) are supplied explicitly.
 */
export function defineConfig<
    T,
    D extends keyof T = never,
    E extends string = string,
>(
    schema: Schema<T, D, E>,
    options: ConfigOptions = {},
) : Config<T> {
    return new Config<T>(defineSchema(schema) as SchemaInput<T>, options);
}
