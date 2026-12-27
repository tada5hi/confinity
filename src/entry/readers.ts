/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    InvalidValueError,
    toArray,
    toBool,
    toInt,
    toNumber,
} from 'envix';
import type { SchemaEnvReader } from '../schema/types';

const BOOLEAN_TRUE_VALUES = new Set(['true', 't', '1', 'yes', 'y', 'on']);
const BOOLEAN_FALSE_VALUES = new Set(['false', 'f', '0', 'no', 'n', 'off']);

/**
 * An empty string is skipped, the key keeps its default.
 */
export const readEnvString : SchemaEnvReader = (raw) => (raw || undefined);

/**
 * The string without surrounding whitespace. A blank one is skipped, the
 * key keeps its default.
 */
export const readEnvStringTrimmed : SchemaEnvReader = (raw) => (raw.trim() || undefined);

/**
 * Lenient boolean: only true/t/1 and false/f/0 (any case) are recognized,
 * anything else is silently skipped.
 */
export const readEnvBool : SchemaEnvReader = (raw) => toBool(raw);

/**
 * Boolean env reader that FAILS LOUD on a set-but-unrecognized value instead
 * of silently falling back to the default, as {@link readEnvBool} does
 * (`FEATURE_ENABLED=enabled` is skipped there, refused here). It also
 * accepts yes/y/on and no/n/off. Suited to toggles where a silent default
 * would weaken the setup. The error is envix's `InvalidValueError`
 * naming the variable in `keys`; the value stays out of it, since a
 * mis-pasted secret must not reach the boot log. Returns `undefined` when the
 * var is blank.
 */
export const readEnvBoolStrict : SchemaEnvReader = (raw, name) => {
    if (raw.trim().length === 0) {
        return undefined;
    }

    const normalized = raw.trim().toLowerCase();

    if (BOOLEAN_TRUE_VALUES.has(normalized)) {
        return true;
    }

    if (BOOLEAN_FALSE_VALUES.has(normalized)) {
        return false;
    }

    throw new InvalidValueError({
        message: `The environment variable ${name} must be a boolean value.`,
        keys: [name],
    });
};

/**
 * A plain decimal integer. A set value that is not one (`1h`, `3000x`,
 * `0x10`, `1e3`) FAILS LOUD naming the variable rather than being cut to its
 * numeric prefix: `CACHE_TTL=1h` must not mean one second. The
 * value stays out of the message. Returns `undefined` when the var is blank.
 */
export const readEnvInt : SchemaEnvReader = (raw, name) => {
    if (raw.trim().length === 0) {
        return undefined;
    }

    const value = toInt(raw, { strict: true });

    if (typeof value === 'undefined') {
        throw new InvalidValueError({
            message: `The environment variable ${name} must be an integer.`,
            keys: [name],
        });
    }

    return value;
};

/**
 * A decimal number (`1.5`, `-2`, `1e3`). A set value that is not one
 * (`1.5x`, `0x10`, `Infinity`) FAILS LOUD naming the variable, like
 * {@link readEnvInt}; the value stays out of the message. Returns
 * `undefined` when the var is blank.
 */
export const readEnvNumber : SchemaEnvReader = (raw, name) => {
    if (raw.trim().length === 0) {
        return undefined;
    }

    const value = toNumber(raw, { strict: true });

    if (typeof value === 'undefined') {
        throw new InvalidValueError({
            message: `The environment variable ${name} must be a number.`,
            keys: [name],
        });
    }

    return value;
};

/**
 * A comma-separated list of trimmed entries; an empty list is skipped.
 */
export const readEnvArray : SchemaEnvReader = (raw) => toArray(raw, { min: 1 });

/**
 * A boolean word switches a feature on or off, anything else is a
 * connection string. An empty string is skipped, the key keeps its default.
 */
export const readEnvBoolOrString : SchemaEnvReader = (raw) => toBool(raw) ?? (raw || undefined);

/**
 * The raw (untrimmed) string, skipped when blank. For a key whose
 * validator or `resolve` canonicalizes the value itself, so the env read
 * hands it over as written.
 */
export const readEnvRaw : SchemaEnvReader = (raw) => (raw.trim().length > 0 ? raw : undefined);

/**
 * A JSON document, for a key whose value is a structure. A set value that
 * does not parse FAILS LOUD naming the variable; the value stays out of the
 * message, since it may carry a secret. The entry's validator checks the
 * parsed value. Returns `undefined` when the var is blank.
 */
export const readEnvJSON : SchemaEnvReader = (raw, name) => {
    if (raw.trim().length === 0) {
        return undefined;
    }

    try {
        return JSON.parse(raw);
    } catch {
        throw new InvalidValueError({
            message: `The environment variable ${name} must be a JSON document.`,
            keys: [name],
        });
    }
};

/**
 * A JSON document like {@link readEnvJSON}, but a set value that does not
 * parse is handed on as written, so the entry's validator refuses it like
 * any other wrong value: a load reports it as `invalid`, where the `env`
 * issue of {@link readEnvJSON} reads the same as the one of a blank variable
 * under `rejectEmpty`. For a key whose validator accepts no bare string.
 * Returns `undefined` when the var is blank.
 */
export const readEnvJSONOrString : SchemaEnvReader = (raw) => {
    if (raw.trim().length === 0) {
        return undefined;
    }

    try {
        return JSON.parse(raw);
    } catch {
        return raw;
    }
};
