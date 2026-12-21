/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Container } from 'validup';
import { OptionsError } from '../errors';
import type { SchemaInput } from '../schema/types';
import { visitSchema } from '../schema/walk';

/**
 * validup reads a mount name as a path, so a dotted key would never be found.
 */
function assertMountName(name: string) : void {
    if (name.includes('.')) {
        throw new OptionsError(`The config key "${name}" contains a dot; nest a section, or give the entry a "path".`);
    }
}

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
    visitSchema(schema, {
        entry: (name, entry) => {
            assertMountName(name);

            container.mount(name, { optional: true }, entry.validator);
        },
        section: (name, section) => {
            assertMountName(name);

            const child = new Container();

            mountSchema<any>(child, section);

            container.mount(name, { optional: true }, child);
        },
    });
}
