/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject, isValidator } from 'validup';
import { isSchemaEntryInput } from '../entry/check';
import { OptionsError } from '../errors';
import { SCHEMA_PREFIX_SYMBOL } from '../schema/constants';
import { defineSchema } from '../schema/define';
import type { SchemaInput } from '../schema/types';
import { isPlainObject } from '../utils/copy';

/**
 * The location a schema declared with a `pathPrefix` places what it nests.
 */
function readPrefix(schema: unknown) : string[] | undefined {
    const prefix = isObject(schema) ? (schema as Record<symbol, unknown>)[SCHEMA_PREFIX_SYMBOL] : undefined;

    return typeof prefix === 'string' ? prefix.split('.') : undefined;
}

/**
 * An object that spells half an entry: a validator without a description,
 * or a description without a usable validator. Taken for a section, it
 * would silently turn into a section of nothing.
 */
function assertNotHalfEntry(value: Record<string, unknown>, location: string) : void {
    const hasValidator = Object.hasOwn(value, 'validator') &&
        (typeof value.validator === 'function' || isValidator(value.validator));

    if (hasValidator) {
        throw new OptionsError(
            `The config key at "${location}" declares a validator but no description; set description.`,
        );
    }

    if (typeof value.description === 'string') {
        throw new OptionsError(
            `The config key at "${location}" declares a description but no validup validator; set validator.`,
        );
    }
}

type PrepareOptions = {
    /**
     * Stamped as `rejectEmpty: true` on every entry that reads a variable
     * and does not spell `rejectEmpty` itself.
     */
    rejectEmpty?: boolean
};

/**
 * The schema `defineConfig` works with: every plain object that is not an
 * entry is a section, declared whether or not the caller declared it, and
 * an entry without a `path` in a section nested at `a.b` reads from
 * `a.b.<key>`. An entry with a `path` (one spelled, or one a `pathPrefix`
 * stamped) keeps it, and a root-level entry is left as it is. A section
 * declared with a `pathPrefix` is the location of what it nests, so a
 * plain section inside it reads from `<prefix>.<key>`; that includes the
 * root, when it was declared with one.
 *
 * With `options.rejectEmpty`, an entry that reads a variable and does not
 * say whether a blank one is an error is stamped `rejectEmpty: true`.
 *
 * Entries and sections are copied where they are stamped, never written
 * into, so one section object can be placed at several locations.
 */
export function prepareSchema<T>(
    input: SchemaInput<T>,
    options: PrepareOptions = {},
    parents: string[] = readPrefix(input) ?? [],
) : SchemaInput<T> {
    const output : Record<string, unknown> = {};

    for (const [key, value] of Object.entries(input)) {
        const keys = [...parents, key];
        const location = keys.join('.');

        if (isSchemaEntryInput(value)) {
            const entry : Record<string, unknown> = parents.length > 0 && !value.path ?
                { ...value, path: location } :
                { ...value };

            if (options.rejectEmpty && value.env && typeof value.rejectEmpty === 'undefined') {
                entry.rejectEmpty = true;
            }

            output[key] = entry;

            continue;
        }

        if (!isPlainObject(value)) {
            throw new OptionsError(
                `The config key at "${location}" is neither an entry nor a section; ` +
                'an entry declares a validup `validator` and a `description`, a section is a plain object.',
            );
        }

        assertNotHalfEntry(value, location);

        // a section declared with a pathPrefix places what it nests there
        output[key] = prepareSchema<any>(value as SchemaInput<any>, options, readPrefix(value) ?? keys);
    }

    return defineSchema(output as any) as SchemaInput<T>;
}
