/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from 'validup';

/**
 * Own keys that would let parsed config reach an object's prototype once the
 * value is spread or assigned downstream.
 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Strip prototype-reaching keys and detach the result from whatever it was
 * given. Descends into plain objects and arrays only, so functions, `Date`s
 * and class instances exported by a `.ts`/`.mjs` config survive intact.
 *
 * `seen` maps each original to its copy, so a self-referencing value keeps
 * its cycles rather than recursing until the stack runs out.
 */
export function sanitize<T>(input: T, seen: Map<object, unknown> = new Map()) : T {
    if (Array.isArray(input)) {
        if (seen.has(input)) {
            return seen.get(input) as T;
        }

        const output : unknown[] = [];

        seen.set(input, output);

        for (const item of input) {
            output.push(sanitize(item, seen));
        }

        return output as T;
    }

    if (!isObject(input)) {
        return input;
    }

    if (seen.has(input)) {
        return seen.get(input) as T;
    }

    const prototype = Object.getPrototypeOf(input);

    if (
        prototype !== null &&
        prototype !== Object.prototype
    ) {
        return input;
    }

    const output : Record<string, unknown> = {};

    seen.set(input, output);

    for (const [key, value] of Object.entries(input)) {
        if (UNSAFE_KEYS.has(key)) {
            continue;
        }

        output[key] = sanitize(value, seen);
    }

    return output as T;
}
