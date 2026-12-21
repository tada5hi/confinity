/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

function isPlainObject(value: unknown) : value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    const prototype = Object.getPrototypeOf(value);

    return prototype === null || prototype === Object.prototype;
}

/**
 * Structural copy of plain objects and arrays. Everything else, including
 * `Date`s, class instances and the functions a `.ts`/`.mjs` config may
 * legitimately export, is carried through by reference.
 *
 * `seen` maps each original to its copy, so a self-referencing config (which
 * a module config may well be) is copied with its cycles intact instead of
 * recursing until the stack runs out.
 */
export function copy<T>(value: T, seen: Map<object, unknown> = new Map()) : T {
    if (Array.isArray(value)) {
        if (seen.has(value)) {
            return seen.get(value) as T;
        }

        const output : unknown[] = [];

        seen.set(value, output);

        for (const item of value) {
            output.push(copy(item, seen));
        }

        return output as T;
    }

    if (isPlainObject(value)) {
        if (seen.has(value)) {
            return seen.get(value) as T;
        }

        const output : Record<string, unknown> = {};

        seen.set(value, output);

        for (const [key, item] of Object.entries(value)) {
            // defined, not assigned: an own `__proto__` key stays an own key
            Object.defineProperty(output, key, {
                value: copy(item, seen),
                enumerable: true,
                writable: true,
                configurable: true,
            });
        }

        return output as T;
    }

    return value;
}
