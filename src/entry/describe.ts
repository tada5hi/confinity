/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { JSONSchema } from 'validup';
import type { SchemaEntryInput } from '../schema/types';

/**
 * The JSON Schema (draft 2020-12) an entry's validator describes itself as,
 * or `undefined` when it cannot: a bare validator function carries no
 * `describe`, a descriptor may omit it, and one that throws describes
 * nothing either.
 */
export function describeSchemaEntry(entry: SchemaEntryInput<any, any>) : JSONSchema | undefined {
    if (typeof entry.validator === 'function') {
        return undefined;
    }

    try {
        return entry.validator.describe?.({});
    } catch {
        return undefined;
    }
}
