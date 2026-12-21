/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { SchemaInput } from '../schema/types';
import { visitSchema } from '../schema/walk';
import { copy } from '../utils/copy';

/**
 * The static defaults of every key that carries one. A function-valued
 * default is called; a key declared without one (a derived key) is absent.
 * Plain objects and arrays are copied at every depth, so two calls never
 * share an instance and mutating a result cannot change the declared
 * default; anything else (a `Date`, a `Map`, a class instance) is carried
 * through by reference.
 */
export function buildSchemaDefaults<T>(schema: SchemaInput<T>) : Partial<T> {
    const defaults : Record<string, unknown> = {};

    visitSchema(schema, {
        entry: (name, entry) => {
            const value: unknown = entry.default;

            if (typeof value === 'undefined') {
                return;
            }

            const resolved: unknown = typeof value === 'function' ? value() : value;

            defaults[name] = copy(resolved);
        },
        section: (name, section) => {
            defaults[name] = buildSchemaDefaults<any>(section);
        },
    });

    return defaults as Partial<T>;
}
