/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Container } from 'validup';
import type { SchemaInput } from '../schema/types';
import { isSchemaEntryInput } from '../entry/check';
import { OptionsError } from '../errors';
import { assertSchemaValue, isSchemaInput } from '../schema/check';

/**
 * Mount one optional validator per schema key onto the container, so the
 * declared validator is what a parsed configuration is checked against.
 *
 * A nested section is mounted as a child container under its own key. It has
 * to be ATTACHED, not merely built: validup strips what nothing claims, so an
 * unmounted section is neither validated nor carried over into the result.
 */
export function mountSchema<T extends Record<string, any>>(
    container: Container<T>,
    schema: SchemaInput<T>,
) : void {
    const keys = Object.keys(schema) as (keyof SchemaInput<T>)[];

    for (const key of keys) {
        const entry = schema[key];

        // validup reads a mount name as a path, so the key would never be found
        if ((key as string).includes('.')) {
            throw new OptionsError(`The config key "${key as string}" contains a dot; nest a section, or give the entry a "path".`);
        }

        if (isSchemaEntryInput(entry)) {
            container.mount(key as string, { optional: true }, entry.validator);

            continue;
        }

        if (isSchemaInput(entry)) {
            const child = new Container();

            mountSchema<any>(child, entry);

            container.mount(key as string, { optional: true }, child);

            continue;
        }

        assertSchemaValue(key as string);
    }
}
