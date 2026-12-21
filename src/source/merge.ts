/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from 'validup';
import { isSchemaEntryInput } from '../entry/check';
import { assertSchemaValue, isSchemaInput } from '../schema/check';
import type { SchemaInput } from '../schema/types';

/**
 * Own properties only: every source is a plain object, so a key named like
 * an inherited member (`toString`, `hasOwnProperty`) must not read the
 * member off its prototype.
 */
function readOwn(source: unknown, name: string) : unknown {
    return isObject(source) && Object.hasOwn(source, name) ? source[name] : undefined;
}

/**
 * Layer the passes over a schema onto one another, lowest precedence
 * first: defaults, then the configuration file, then the environment.
 *
 * A plain spread cannot do it once the schema has sections. Each pass
 * yields a value shaped like the config, so a later pass carrying one key of
 * a section (`PORT` alone) would REPLACE the whole section object and take
 * every other key's file value and default with it. The merge is therefore
 * schema-aware: it recurses exactly where the schema declares a section,
 * and treats every other value as one value, so an array or a connection
 * object is replaced rather than merged element by element. A source whose
 * value for a section is not an object (an override of `null`, say) leaves
 * that section to the other sources.
 */
export function mergeSchemaData<T>(
    schema: SchemaInput<T>,
    ...sources: Partial<T>[]
) : Partial<T> {
    const output : Record<string, unknown> = {};

    const keys = Object.keys(schema) as (keyof T)[];

    for (const key of keys) {
        const entry = schema[key];
        const name = key as string;

        if (isSchemaInput(entry)) {
            const sections = sources
                .map((source) => readOwn(source, name))
                .filter((value) : value is Partial<T[keyof T]> => isObject(value));

            output[name] = mergeSchemaData<any>(entry, ...sections);

            continue;
        }

        if (!isSchemaEntryInput(entry)) {
            assertSchemaValue(name);
        }

        for (let i = sources.length - 1; i >= 0; i--) {
            const value = readOwn(sources[i], name);

            if (typeof value !== 'undefined') {
                output[name] = value;

                break;
            }
        }
    }

    return output as Partial<T>;
}
