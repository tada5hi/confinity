/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isDeepStrictEqual } from 'node:util';
import { isObject } from 'validup';
import { copy } from '../config/copy';
import { isSchemaEntryInput } from '../entry/check';
import { describeSchemaEntry } from '../entry/describe';
import { OptionsError } from '../errors';
import { assertSchemaValue, isSchemaInput } from '../schema/check';
import type { SchemaEntryInput, SchemaInput } from '../schema/types';
import type { SchemaJSONSchemaOptions } from './types';

const JSON_SCHEMA_DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema';

/**
 * Move a described property's `$defs` into the document's, since a `$ref`
 * like `#/$defs/Host` resolves against the document root, not against the
 * property it sits in. One name defined twice must mean one thing: two
 * validators disagreeing on it would make every `$ref` to it ambiguous.
 * A definition is copied on the way, so the document never shares an object
 * with what the validator handed out.
 */
function hoistDefinitions(
    key: string,
    property: Record<string, unknown>,
    definitions: Record<string, unknown>,
) : void {
    const { $defs } = property;

    delete property.$defs;

    if (!isObject($defs)) {
        return;
    }

    for (const [name, definition] of Object.entries($defs)) {
        if (
            Object.hasOwn(definitions, name) &&
            !isDeepStrictEqual(definitions[name], definition)
        ) {
            throw new OptionsError(
                `The config key "${key}" defines the JSON Schema definition "${name}" differently than another key does.`,
            );
        }

        // defined, not assigned: `__proto__` is a legal definition name
        Object.defineProperty(definitions, name, {
            value: structuredClone(definition),
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }
}

function buildProperty<T, K extends keyof T>(
    entry: SchemaEntryInput<T, K>,
    envKey: string,
) : Record<string, unknown> {
    // copied whole: a validator may answer the same description every time
    const property = copy(describeSchemaEntry(entry) ?? {}) as Record<string, unknown>;

    delete property.$schema;

    property.description = entry.description;

    const value : unknown = entry.default;

    if (typeof value !== 'undefined' && typeof value !== 'function') {
        // copied, so mutating the exported document cannot reach the schema
        property.default = copy(value);
    }

    if (typeof entry.env !== 'undefined') {
        property[envKey] = entry.env;
    }

    return property;
}

/**
 * Every entry the schema holds, its nested sections included, each paired
 * with the key it is declared under.
 *
 * The document is described by PATH, and every entry carries an absolute one,
 * so a section contributes to the same tree its parent does. Building a
 * section into a property of its own instead would place `core.port`
 * under a second `core` property and describe a file nobody writes.
 */
function collectSchemaEntries<T>(
    schema: SchemaInput<T>,
    entries: [string, SchemaEntryInput<any, any>][] = [],
) : [string, SchemaEntryInput<any, any>][] {
    const keys = Object.keys(schema) as (keyof T)[];

    for (const key of keys) {
        const entry = schema[key];

        if (isSchemaEntryInput(entry)) {
            entries.push([key as string, entry]);

            continue;
        }

        if (isSchemaInput(entry)) {
            collectSchemaEntries<any>(entry, entries);

            continue;
        }

        assertSchemaValue(key as string);
    }

    return entries;
}

/**
 * A schema as a JSON Schema (draft 2020-12) document, shaped like the
 * configuration file itself: each key's property sits at its resolved path,
 * with plain object intermediates in between, so a `$schema` line validates
 * a nested document. A property is what the entry's validator describes
 * (`{}` when it describes nothing), plus the description, the static
 * default and the environment variable name (under `options.envKey`,
 * `x-env` unless given). A validator's `$defs` are hoisted into the
 * document's own.
 *
 * Only `$defs` are relocated. Any other root-relative `$ref` a validator
 * describes (`#`, `#/properties/…`) is NOT rewritten, so it resolves against
 * this document's root rather than against the property it was written for.
 *
 * A function-valued default is process-derived (cwd, NODE_ENV) and not
 * portable, so it is omitted.
 */
export function buildSchemaJSONSchema<T>(
    schema: SchemaInput<T>,
    options: SchemaJSONSchemaOptions,
) : Record<string, unknown> {
    const envKey = options.envKey ?? 'x-env';

    const properties : Record<string, unknown> = {};
    const definitions : Record<string, unknown> = {};

    // A location may hold either an intermediate or a value, never both, and
    // an overwrite would silently drop a key from the published schema. The
    // sets span every section, so two keys claiming one location fail here
    // rather than in an operator's editor.
    const intermediates = new Set<string>();
    const leaves = new Set<string>();

    const entries = collectSchemaEntries(schema);

    for (const [key, entry] of entries) {
        const path = entry.path || key;
        const segments = path.split('.');
        const name = segments.pop() as string;

        let container = properties;
        let walked = '';

        for (const segment of segments) {
            walked = walked ? `${walked}.${segment}` : segment;

            if (leaves.has(walked)) {
                throw new OptionsError(`The config key "${key}" can not be placed at "${path}", because "${walked}" already holds a value.`);
            }

            if (!intermediates.has(walked)) {
                container[segment] = { type: 'object', properties: {} };
                intermediates.add(walked);
            }

            container = (container[segment] as { properties: Record<string, unknown> }).properties;
        }

        const leaf = walked ? `${walked}.${name}` : name;

        if (intermediates.has(leaf) || leaves.has(leaf)) {
            throw new OptionsError(`The config key "${key}" can not be placed at "${path}", because the location is already taken.`);
        }

        const property = buildProperty(entry, envKey);

        hoistDefinitions(key, property, definitions);

        container[name] = property;
        leaves.add(leaf);
    }

    // No $id or additionalProperties until a consumer needs one.
    const document : Record<string, unknown> = {
        $schema: JSON_SCHEMA_DRAFT_2020_12,
        title: options.title,
        type: 'object',
        properties,
    };

    if (Object.keys(definitions).length > 0) {
        document.$defs = definitions;
    }

    return document;
}
