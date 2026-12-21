/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from 'validup';
import type { SchemaRequiredSource } from '../../schema/types';
import type { SchemaKey } from '../../schema/walk';
import type { SchemaGroupMissing, SchemaPresence } from './types';

/**
 * Own properties only, like every other read of a document.
 */
function hasValueAt(data: unknown, keys: string[]) : boolean {
    let node = data;

    for (const key of keys) {
        if (!isObject(node) || !Object.hasOwn(node, key)) {
            return false;
        }

        node = node[key];
    }

    return typeof node !== 'undefined';
}

/**
 * A key is supplied when a file, the environment or the overrides hold an
 * own, defined value for it, or when its path is `unreadable`: a variable
 * that was set but could not be read is broken, not missing.
 */
export function createSchemaPresence(
    source: SchemaRequiredSource<any>,
    unreadable: Iterable<string> = [],
) : SchemaPresence {
    const broken = new Set(unreadable);
    const sources = [source.file, source.env, source.overrides];

    return {
        isSupplied: (key) => broken.has(key.path) ||
            sources.some((data) => hasValueAt(data, key.keys)),
    };
}

/**
 * For each group a source supplied only part of, one finding per key it
 * lacks. A group supplied whole, or not at all, is complete.
 */
export function findSchemaGroupMissing(
    groups: SchemaKey[][],
    presence: SchemaPresence,
) : SchemaGroupMissing[] {
    const missing : SchemaGroupMissing[] = [];

    for (const group of groups) {
        const absent = group.filter((key) => !presence.isSupplied(key));

        if (absent.length === 0 || absent.length === group.length) {
            continue;
        }

        for (const key of absent) {
            missing.push({ key, others: group.filter((other) => other !== key) });
        }
    }

    return missing;
}
