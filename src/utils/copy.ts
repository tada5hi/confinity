/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * Own keys that would let parsed input reach an object's prototype once the
 * value is spread or assigned downstream.
 */
const UNSAFE_KEYS : ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Whether an own key is one {@link sanitize} drops.
 */
export function isUnsafeKey(key: string) : boolean {
    return UNSAFE_KEYS.has(key);
}

/**
 * An object whose prototype is `null` or `Object.prototype`; arrays,
 * `Date`s, `Map`s and class instances are not.
 */
export function isPlainObject(value: unknown) : value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }

    const prototype = Object.getPrototypeOf(value);

    return prototype === null || prototype === Object.prototype;
}

/**
 * The walk behind {@link copy} and {@link sanitize}. `seen` maps each
 * original to its copy, so a self-referencing value (which a module config
 * may well be) keeps its cycles instead of recursing until the stack runs
 * out.
 */
function walk(
    value: unknown,
    omit: ReadonlySet<string> | undefined,
    seen: Map<object, unknown>,
) : unknown {
    if (Array.isArray(value)) {
        if (seen.has(value)) {
            return seen.get(value);
        }

        const output : unknown[] = [];

        seen.set(value, output);

        for (const item of value) {
            output.push(walk(item, omit, seen));
        }

        return output;
    }

    if (!isPlainObject(value)) {
        return value;
    }

    if (seen.has(value)) {
        return seen.get(value);
    }

    const output : Record<string, unknown> = {};

    seen.set(value, output);

    for (const [key, item] of Object.entries(value)) {
        if (omit && omit.has(key)) {
            continue;
        }

        // defined, not assigned: an own `__proto__` key stays an own key
        Object.defineProperty(output, key, {
            value: walk(item, omit, seen),
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }

    return output;
}

/**
 * Structural copy of plain objects and arrays, cycles kept. Everything
 * else, including `Date`s, `Map`s, class instances and the functions a
 * `.ts`/`.mjs` config may legitimately export, is carried through by
 * reference.
 */
export function copy<T>(value: T) : T {
    return walk(value, undefined, new Map()) as T;
}

/**
 * {@link copy}, minus the prototype-reaching keys `__proto__`,
 * `constructor` and `prototype` at every depth.
 */
export function sanitize<T>(value: T) : T {
    return walk(value, UNSAFE_KEYS, new Map()) as T;
}
