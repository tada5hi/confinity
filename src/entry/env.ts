/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { type Envix, InvalidValueError, envix } from 'envix';
import { OptionsError } from '../errors';
import type { SchemaEntryInput, SchemaEnvReader } from '../schema/types';
import {
    readEnvBoolStrict,
    readEnvInt,
    readEnvNumber,
    readEnvString,
} from '../source/env';
import { describeSchemaEntry } from './describe';

/**
 * The environment variable a key is read from, if it declares one. A list
 * because callers describe a registry's whole variable surface with it.
 */
export function resolveSchemaEnvNames(entry: SchemaEntryInput<any, any>) : string[] {
    return entry.env ? [entry.env] : [];
}

/**
 * The reader an entry's environment variable is parsed with: its own
 * `readEnv`, else the one the JSON Schema `type` its validator describes
 * maps to (`string`, `integer`, `number`, `boolean`). The boolean reader is
 * the strict one, so an inferred toggle fails loud on a value it does not
 * recognize rather than silently keeping its default.
 *
 * Anything else (no description, no `type`, a list of types, an object or
 * an array) infers nothing: a structured value has more than one plausible
 * spelling in a single variable, so it names its reader explicitly.
 */
export function resolveSchemaEnvReader(entry: SchemaEntryInput<any, any>) : SchemaEnvReader | undefined {
    if (entry.readEnv) {
        return entry.readEnv;
    }

    switch (describeSchemaEntry(entry)?.type) {
        case 'string':
            return readEnvString;
        case 'integer':
            return readEnvInt;
        case 'number':
            return readEnvNumber;
        case 'boolean':
            return readEnvBoolStrict;
        default:
            return undefined;
    }
}

/**
 * The value one entry reads from the environment.
 *
 * An unset variable, and a set one whose reader answers undefined (which is
 * how every reader reports a blank value), both leave the key to the passes
 * below it. A key that INHERITS another one's value says so with `resolve`,
 * which runs over merged data and can therefore see what the other key
 * actually resolved to; this pass sees one entry and one variable.
 *
 * An entry naming a variable no reader can be inferred for is a declaration
 * error, refused with an `OptionsError` whether or not the variable is set.
 *
 * An entry declaring `blank: 'reject'` refuses a set but blank (empty or
 * whitespace-only) variable instead, with envix's `InvalidValueError` naming
 * it in `keys`, before its reader runs.
 *
 * The variable is read from `source`, the process environment unless given.
 */
export function readSchemaEntryFromEnv<T, K extends keyof T>(
    entry: SchemaEntryInput<T, any>,
    source: Envix = envix,
) : T[K] | undefined {
    if (!entry.env) {
        return undefined;
    }

    const reader = resolveSchemaEnvReader(entry);

    if (!reader) {
        throw new OptionsError(
            `The config key at "${entry.path || entry.env}" names the environment variable ${entry.env} ` +
            'but no reader can be inferred; set readEnv.',
        );
    }

    const raw = source.read(entry.env);

    if (typeof raw !== 'string') {
        return undefined;
    }

    if (entry.blank === 'reject' && raw.trim().length === 0) {
        throw new InvalidValueError({
            message: `The environment variable ${entry.env} is set but blank.`,
            keys: [entry.env],
        });
    }

    return reader(raw, entry.env) as T[K] | undefined;
}
