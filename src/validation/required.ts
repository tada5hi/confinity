/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { NotSetError } from 'envix';
import { ConfinityError, OptionsError } from '../errors';
import type {
    SchemaInput,
    SchemaRequiredContext,
    SchemaRequiredMissing,
    SchemaRequiredOptions,
    SchemaRequiredSource,
} from '../schema/types';
import type { SchemaKey } from '../schema/walk';
import { indexSchema } from '../schema/walk';
import { createSchemaPathGetter } from '../source/getter';
import type { SchemaPresence } from './presence';
import { createSchemaPresence } from './presence';

/**
 * Whether a `condition` asks for its key. With `skipFailedCondition`, a `condition` that
 * throws drops only its own key's check, unless what it threw is
 * confinity's own error: an undeclared path or a resolve cycle is wrong
 * with the declaration, whatever the document holds.
 */
function isRequiredByCondition(
    condition: (ctx: SchemaRequiredContext) => boolean,
    ctx: SchemaRequiredContext,
    skipFailedCondition: boolean,
) : boolean {
    if (!skipFailedCondition) {
        return condition(ctx);
    }

    try {
        return condition(ctx);
    } catch (error) {
        if (error instanceof ConfinityError) {
            throw error;
        }

        return false;
    }
}

/**
 * `isSupplied` of the `condition` context: the entry at a document path, or any
 * entry below it, so a section is asked for by the path its keys share. A
 * path is matched by segment, and one the schema does not reach throws.
 */
function createIsSupplied(keys: SchemaKey[], presence: SchemaPresence) : SchemaRequiredContext['isSupplied'] {
    return (path) => {
        const matches = keys.filter((key) => key.path === path || key.path.startsWith(`${path}.`));

        if (matches.length === 0) {
            throw new OptionsError(
                `The config path "${path}" is neither a key of this schema nor the location of one, so \`isSupplied\` cannot answer for it.`,
            );
        }

        return matches.some((key) => presence.isSupplied(key));
    };
}

function collectMissing(
    keys: SchemaKey[],
    presence: SchemaPresence,
    get: (path: string) => unknown,
    skipFailedCondition: boolean,
) : SchemaRequiredMissing[] {
    const missing : SchemaRequiredMissing[] = [];
    const ctx : SchemaRequiredContext = { get, isSupplied: createIsSupplied(keys, presence) };

    for (const key of keys) {
        const { entry, path } = key;

        if (!entry.required) {
            continue;
        }

        if (entry.required !== true && !isRequiredByCondition(entry.required.condition, ctx, skipFailedCondition)) {
            continue;
        }

        if (!presence.isSupplied(key)) {
            missing.push({ path, ...(entry.env ? { env: entry.env } : {}) });
        }
    }

    return missing;
}

function describeMissing(item: SchemaRequiredMissing, source: SchemaRequiredSource<any>) : string {
    const labels : string[] = [];

    if (source.env && item.env) {
        labels.push(item.env);
    }

    if (source.file) {
        labels.push(`"${item.path}" in the configuration file`);
    }

    return labels.length > 0 ? labels.join(' or ') : `"${item.path}"`;
}

/**
 * Every entry declared `required` (unconditionally, or by its `condition`) that
 * none of the given sources supplied explicitly.
 *
 * Presence is read from the SOURCE data (the results of `readSchemaFromEnv`
 * and `readSchemaFromFileTree`, and the overrides), never from the merged
 * document, so a value the defaults alone produced still counts as unset (one a
 * source supplied is set, even when it equals the default). `data` is the merged document, the input
 * `resolveSchemaData` takes: `condition` reads it through the same lazy path
 * getter, so it may ask for a derived key.
 */
export function findSchemaRequiredMissing<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
    options: SchemaRequiredOptions<T>,
) : SchemaRequiredMissing[] {
    return findRequiredMissing(schema, indexSchema(schema), data, createSchemaPresence(options.source), false);
}

/**
 * {@link findSchemaRequiredMissing} over the schema's indexed keys and a given presence, optionally
 * dropping only the check of a key whose `condition` throws (over a document
 * validation refused, which says nothing new) while every other key is still
 * checked. Internal.
 */
export function findRequiredMissing<T>(
    schema: SchemaInput<T>,
    keys: SchemaKey[],
    data: Partial<T>,
    presence: SchemaPresence,
    skipFailedCondition: boolean,
) : SchemaRequiredMissing[] {
    const { get } = createSchemaPathGetter(schema, data);

    return collectMissing(keys, presence, get, skipFailedCondition);
}

/**
 * Throw when {@link findSchemaRequiredMissing} finds a missing key.
 *
 * Every missing key is reported in ONE envix `NotSetError`, its message
 * naming the variable and/or the document path of each, its `keys` the
 * variables.
 */
export function assertSchemaRequired<T>(
    schema: SchemaInput<T>,
    data: Partial<T>,
    options: SchemaRequiredOptions<T>,
) : void {
    const missing = findSchemaRequiredMissing(schema, data, options);

    if (missing.length === 0) {
        return;
    }

    throw new NotSetError({
        message: `Required configuration is not set: ${missing.map((item) => describeMissing(item, options.source)).join('; ')}.`,
        keys: missing
            .map((item) => item.env)
            .filter((env) : env is string => typeof env === 'string'),
    });
}
