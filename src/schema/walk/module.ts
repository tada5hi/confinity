/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isSchemaEntryInput } from '../../entry/check';
import { OptionsError } from '../../errors';
import { assertSchemaValue, isSchemaInput } from '../check';
import type { SchemaInput } from '../types';
import type { SchemaKey, SchemaVisitor } from './types';

/**
 * One level of a schema, in declaration order: each entry with the document
 * path it reads from (its `path`, else its own key name), each declared
 * section as it is. A value that is neither throws an `OptionsError`.
 */
export function visitSchema<T>(schema: SchemaInput<T>, visitor: SchemaVisitor) : void {
    for (const [name, value] of Object.entries(schema as Record<string, unknown>)) {
        if (isSchemaEntryInput(value)) {
            visitor.entry(name, value, value.path || name);

            continue;
        }

        if (isSchemaInput(value)) {
            visitor.section(name, value);

            continue;
        }

        assertSchemaValue(name);
    }
}

function collect(schema: SchemaInput<any>, parents: string[], output: SchemaKey[]) : void {
    visitSchema(schema, {
        entry: (name, entry, path) => {
            output.push({
                keys: [...parents, name],
                path,
                entry,
            });
        },
        section: (name, section) => {
            collect(section, [...parents, name], output);
        },
    });
}

/**
 * Every entry of a schema, its sections included, depth-first in
 * declaration order.
 */
export function collectSchemaKeys<T>(schema: SchemaInput<T>) : SchemaKey[] {
    const output : SchemaKey[] = [];

    collect(schema as SchemaInput<any>, [], output);

    return output;
}

/**
 * Two keys reading one document location, or one reading through a location
 * another holds a value at, would silently shadow each other in every pass
 * that addresses the document by path.
 */
function assertDistinctPaths(keys: SchemaKey[]) : void {
    const leaves = new Map<string, SchemaKey>();

    for (const key of keys) {
        const other = leaves.get(key.path);

        if (other) {
            throw new OptionsError(
                `The config keys at "${other.keys.join('.')}" and "${key.keys.join('.')}" both claim the document path "${key.path}".`,
            );
        }

        leaves.set(key.path, key);
    }

    for (const key of keys) {
        const segments = key.path.split('.');

        for (let i = 1; i < segments.length; i++) {
            const walked = segments.slice(0, i).join('.');
            const holder = leaves.get(walked);

            if (holder) {
                throw new OptionsError(
                    `The config key at "${key.keys.join('.')}" is read from "${key.path}", ` +
                    `but the key at "${holder.keys.join('.')}" holds a value at "${walked}".`,
                );
            }
        }
    }
}

/**
 * {@link collectSchemaKeys}, refusing a schema whose keys collide in the
 * document: the entry point of every pass that addresses a document by path.
 */
export function indexSchema<T>(schema: SchemaInput<T>) : SchemaKey[] {
    const keys = collectSchemaKeys(schema);

    assertDistinctPaths(keys);

    return keys;
}
