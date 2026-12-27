/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isSchemaEntryInput } from '../entry/check';
import { SCHEMA_PREFIX_SYMBOL, SCHEMA_SYMBOL } from './constants';
import type { Schema, SchemaDefineOptions } from './types';

/**
 * Declare an object to BE a schema, and stamp the document
 * location of the keys it holds.
 *
 * A schema and one key's entry are both plain objects, and so is the VALUE of
 * a config key like `db`, `redis` or `smtp`. Which of the three an object is
 * cannot be read off its shape without guessing, so it is declared. The
 * single passes walk only declared nested sections; `defineConfig` declares
 * the plain sections it is given itself.
 *
 * The marker is symbol-keyed and NON-enumerable, so it is invisible to
 * `Object.keys`, to `JSON.stringify` and therefore to every pass. That also
 * means a SPREAD drops it: `{ ...SCHEMA }` is a new object and a new
 * declaration, which is why a schema composed out of others declares
 * itself again.
 *
 * `pathPrefix` fills in the absolute location of every entry that spells
 * none, so a section declares its keys by their short names (`url`, `port`,
 * `host`) and places them under one location. An entry that DOES spell a
 * path keeps it. The prefix is also recorded on the section, so
 * `defineConfig` places a plain section nested inside it under the prefix.
 * The stamped entries are written back into the object given.
 *
 * The parameter type is the exhaustiveness guard: a key of `T` with no entry
 * fails the build here, at the declaration. The cost is that the return type
 * is the declared `Schema<T, D, E, L>` rather than the argument's literal type,
 * so `T`, `D`, `E` and `L` are supplied explicitly at every call site. Inferring
 * them instead collapses `E` to `string` and reconstructs `T` structurally,
 * which the nested sections of a composed document then reject.
 */
export function defineSchema<
    T,
    D extends keyof T = never,
    E extends string = string,
    L extends keyof T = never,
>(
    schema: Schema<T, D, E, L>,
    options: SchemaDefineOptions = {},
) : Schema<T, D, E, L> {
    // configurable, so declaring the same object twice is a no-op rather
    // than a TypeError, so a schema can be declared again wherever it is reused.
    Object.defineProperty(schema, SCHEMA_SYMBOL, {
        value: true,
        enumerable: false,
        configurable: true,
    });

    // the first prefix stays, like the paths it already stamped on entries
    if (options.pathPrefix && !Object.hasOwn(schema, SCHEMA_PREFIX_SYMBOL)) {
        Object.defineProperty(schema, SCHEMA_PREFIX_SYMBOL, {
            value: options.pathPrefix,
            enumerable: false,
            configurable: true,
        });

        const keys = Object.keys(schema) as (keyof Schema<T, D, E, L>)[];

        for (const key of keys) {
            const entry = schema[key];

            if (isSchemaEntryInput(entry)) {
                schema[key] = {
                    ...entry,
                    path: entry.path ?? `${options.pathPrefix}.${String(key)}`,
                };
            }
        }
    }

    return schema;
}
