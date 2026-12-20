/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isSchemaEntryInput } from '../entry/check';
import { OptionsError } from '../errors';
import { assertSchemaValue, isSchemaInput } from '../schema/check';
import type { SchemaEntryInput, SchemaInput } from '../schema/types';

/**
 * The resolve pass's lazy getter over a copy of a document: `output` is that
 * copy, which `get` writes each resolved value into, and `paths` every
 * absolute path the schema holds.
 */
type SchemaPathGetter = {
    output: Record<string, unknown>,
    paths: string[],
    get: (path: string) => unknown
};


type Slot = {
    entry: SchemaEntryInput<any, any>,
    container: Record<string, unknown>,
    key: string,
};

/**
 * A slot's own value: a key named like an inherited member (`toString`)
 * must not read that member when no source set the key.
 */
function readSlot(slot: Slot) : unknown {
    return Object.hasOwn(slot.container, slot.key) ? slot.container[slot.key] : undefined;
}

/**
 * Every entry of a schema, indexed by the absolute document path it reads
 * from, paired with the place in the VALUE its result belongs.
 *
 * A schema is shaped like the config while the document is addressed by
 * path, so the index is what lets one key reach another regardless of how
 * the schema arranges it: one schema spreads a section flat, another nests
 * it, and `core.port` means the same location to both.
 */
function indexByPath<T>(
    schema: SchemaInput<T>,
    data: Record<string, unknown>,
    slots: Map<string, Slot>,
) : void {
    const keys = Object.keys(schema) as (keyof T)[];

    for (const key of keys) {
        const entry = schema[key];
        const name = key as string;

        if (isSchemaEntryInput(entry)) {
            slots.set(entry.path || name, {
                entry,
                container: data,
                key: name,
            });

            continue;
        }

        if (isSchemaInput(entry)) {
            // copied, so resolving never writes into the caller's section objects
            const nested = { ...(Object.hasOwn(data, name) ? data[name] as Record<string, unknown> | undefined : undefined) };

            data[name] = nested;

            indexByPath<any>(entry, nested, slots);

            continue;
        }

        assertSchemaValue(name);
    }
}

/**
 * The lazy, memoized path getter of the resolve pass, over a copy of `data`:
 * `get(path)` runs the entry's `resolve` (and, through it, every key that one
 * reads) on first access, writes the result into `output` and throws on a
 * cycle or an unknown path.
 */
export function createSchemaPathGetter<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
) : SchemaPathGetter {
    const output = { ...data } as Record<string, unknown>;

    const slots = new Map<string, Slot>();

    indexByPath(schema, output, slots);

    const resolved = new Set<string>();
    const visiting : string[] = [];

    const get = (path: string) : unknown => {
        const slot = slots.get(path);

        if (!slot) {
            throw new OptionsError(
                `The config key "${path}" is not declared in this schema, so a resolver cannot read it.`,
            );
        }

        if (resolved.has(path)) {
            return readSlot(slot);
        }

        if (visiting.includes(path)) {
            throw new OptionsError(
                `The config keys ${[...visiting, path].map((p) => `"${p}"`).join(' -> ')} resolve in a cycle.`,
            );
        }

        visiting.push(path);

        try {
            if (slot.entry.resolve) {
                slot.container[slot.key] = slot.entry.resolve({
                    value: readSlot(slot),
                    get,
                });
            }

            resolved.add(path);
        } finally {
            visiting.pop();
        }

        return readSlot(slot);
    };

    return {
        output,
        paths: slots.keys().toArray(),
        get,
    };
}
