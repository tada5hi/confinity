/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { SchemaInput } from '../schema/types';
import { indexSchema } from '../schema/walk';
import { createSchemaPathGetter } from './getter';

/**
 * Run every entry's `resolve` over already-merged data, so a key derived from
 * other keys is computed once, by the schema that declares it, for every
 * program that reads the document.
 *
 * This is the pass that makes normalization a property of the DOCUMENT rather
 * than of whichever caller happens to read it first: a derived value is
 * declared next to its key, so every reader of the same document computes the
 * same answer.
 *
 * Resolution is LAZY and memoized rather than topologically sorted: a
 * resolver asks for what it needs and gets it resolved, so the declaration
 * order of a schema never matters and a section can be composed into
 * another schema without re-ordering anything. A cycle throws,
 * naming the chain, because the alternative is a value that is silently
 * undefined.
 */
export function resolveSchemaData<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
) : Partial<T> {
    indexSchema(schema);

    return resolveData(schema, data);
}

/**
 * {@link resolveSchemaData} over a schema already checked for colliding
 * paths. Internal.
 */
export function resolveData<T>(schema: SchemaInput<T>, data: Partial<T>) : Partial<T> {
    const {
        output,
        paths,
        get,
    } = createSchemaPathGetter(schema, data);

    for (const path of paths) {
        get(path);
    }

    return output as Partial<T>;
}
