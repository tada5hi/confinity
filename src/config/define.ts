/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Config } from './module';
import type { ConfigDefineOptions, ConfigOptions } from './types';

/**
 * Declare a configuration: the schema of its keys, plus which keys belong
 * together. Where it is read from is said per load.
 *
 * `schema` is the root schema, and a nested section in it is a plain
 * object: it is declared here, and an entry in it without a `path` reads
 * from under the key the section is nested at (see `Config`). The
 * parameter type is the exhaustiveness guard, so `T` (and the derived keys
 * `D`, the variable names `E`) are supplied explicitly.
 */
export function defineConfig<
    T,
    D extends keyof T = never,
    E extends string = string,
>(options: ConfigDefineOptions<T, D, E>) : Config<T> {
    return new Config<T>(options as ConfigOptions<T>);
}
