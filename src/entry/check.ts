/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject, isValidator } from 'validup';
import type { SchemaEntry, SchemaEntryInput } from '../schema/types';

/**
 * An ENTRY rather than a nested section: it declares a validup validator (a
 * function, or a descriptor with a `run` function) and a description, which
 * a section (a bag of entries) never does at its own level.
 */
export function isSchemaEntryInput(input: unknown) : input is SchemaEntryInput<any, any> {
    return isObject(input) &&
        (typeof input.validator === 'function' || isValidator(input.validator)) &&
        typeof input.description === 'string';
}

/**
 * The strict shape: a `readEnv` comes with the `env` it reads, since a reader
 * with no variable is a declaration that never fires. An `env` without a
 * `readEnv` is fine: the reader is inferred from the validator.
 */
export function isSchemaEntry(input: unknown) : input is SchemaEntry<any, any> {
    if (!isSchemaEntryInput(input)) {
        return false;
    }

    return typeof input.readEnv === 'undefined' || typeof input.env !== 'undefined';
}
