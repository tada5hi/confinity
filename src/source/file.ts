/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from 'validup';
import type { SchemaInput } from '../schema/types';
import type { SchemaKey } from '../schema/walk';
import { indexSchema, visitSchema } from '../schema/walk';
import { isUnsafeKey, sanitize } from '../utils/copy';

/**
 * Own properties only, so a `constructor` or `__proto__` segment cannot walk
 * off the document and onto a prototype.
 */
function readTreePath(tree: Record<string, unknown>, path: string) : unknown {
    let node : unknown = tree;

    for (const segment of path.split('.')) {
        if (!isObject(node) || !Object.hasOwn(node, segment)) {
            return undefined;
        }

        node = node[segment];
    }

    return node;
}

/**
 * The values a parsed configuration document holds for the schema's keys,
 * each read at its resolved path. A key the document is silent about is
 * absent, so the caller's own defaults stand; a key explicitly set to
 * `false`, `null` or `0` is collected. Values are taken verbatim: coercion
 * and validation happen downstream, against the declared validators.
 *
 * A nested schema is read into a nested value, so the result mirrors the
 * config type rather than the document: the entries carry absolute paths, so
 * a section is read out of the same tree its parent was.
 *
 * The values are read from a sanitized copy of the tree: `__proto__`,
 * `constructor` and `prototype` keys are dropped at every depth, so a
 * document parsed by the caller is as safe as one `readConfigFiles` read.
 */
export function readSchemaFromFileTree<T>(
    tree: unknown,
    schema: SchemaInput<T>,
) : Partial<T> {
    indexSchema(schema);

    if (!isObject(tree)) {
        return {};
    }

    return readTree(sanitize(tree), schema);
}

/**
 * {@link readSchemaFromFileTree} over a tree that is already sanitized and a
 * schema already checked for colliding paths. Internal.
 */
export function readTree<T>(
    tree: Record<string, unknown>,
    schema: SchemaInput<T>,
) : Partial<T> {
    const data : Record<string, unknown> = {};

    visitSchema(schema, {
        entry: (name, _entry, path) => {
            const value = readTreePath(tree, path);

            if (typeof value !== 'undefined') {
                data[name] = value;
            }
        },
        section: (name, section) => {
            const value = readTree(tree, section);

            // a section the document does not spell stays absent, like a key
            if (Object.keys(value).length > 0) {
                data[name] = value;
            }
        },
    });

    return data as Partial<T>;
}

/**
 * The dotted paths a parsed configuration document holds that no schema entry
 * claims. Reading is deliberately permissive (an unclaimed path is skipped, so
 * a document written for a newer version still boots), which leaves a key at a
 * retired location indistinguishable from one that was never set. This is what
 * a `config validate` command reports so the difference is visible.
 *
 * The whole schema is collected before the document is walked, sections
 * included: each entry carries an absolute path, so a section claims
 * locations of the same tree its parent does, and walking once per section
 * would report every other section's keys as unknown.
 *
 * A path is walked no deeper than the schema does, so an option whose VALUE is
 * an object (a logger setup, middleware options) contributes its own path, not
 * its contents. A key prefixed `x-` is the established extension convention
 * for a document meant to be read by more than one tool, so it is never
 * reported. Neither is a prototype-reaching key (`__proto__`, `constructor`,
 * `prototype`), which every read of a document drops.
 */
export function findUnknownSchemaPaths<T>(
    tree: unknown,
    schema: SchemaInput<T>,
) : string[] {
    const keys = indexSchema(schema);

    return isObject(tree) ? findUnknownPaths(tree, keys) : [];
}

/**
 * {@link findUnknownSchemaPaths} over the keys of an already indexed schema.
 * Internal.
 */
export function findUnknownPaths(tree: Record<string, unknown>, keys: SchemaKey[]) : string[] {
    // every location the schema reads from, plus the locations walked
    // through on the way there
    const claimed = new Set<string>();
    const traversed = new Set<string>();

    for (const { path } of keys) {
        claimed.add(path);

        const segments = path.split('.');

        for (let i = 1; i < segments.length; i++) {
            traversed.add(segments.slice(0, i).join('.'));
        }
    }

    const unknown : string[] = [];

    const walk = (node: Record<string, unknown>, prefix: string) => {
        for (const [name, value] of Object.entries(node)) {
            const path = prefix ? `${prefix}.${name}` : name;

            // a literal dotted key is never what a path addresses
            const addressable = !name.includes('.');

            // never read (every read strips them), so there is nothing to report
            if ((addressable && claimed.has(path)) || name.startsWith('x-') || isUnsafeKey(name)) {
                continue;
            }

            if (addressable && traversed.has(path) && isObject(value)) {
                walk(value, path);

                continue;
            }

            unknown.push(path);
        }
    };

    walk(tree, '');

    return unknown;
}
