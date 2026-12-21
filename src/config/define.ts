/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Schema, SchemaInput } from '../schema/types';
import { Config } from './module';
import type { ConfigOptions } from './types';

/**
 * Declare a configuration: the schema of its keys, plus which keys belong
 * together. Where it is read from is said per load.
 *
 * The object given IS the root schema, and a nested section is a plain
 * object: it is declared here, and an entry in it without a `path` reads
 * from under the key the section is nested at (see `Config`). The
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
    return new Config<T>(schema as SchemaInput<T>, options);
}
