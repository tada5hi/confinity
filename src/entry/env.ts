/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { type IEnvix, InvalidValueError, envix } from 'envix';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { isObject } from 'validup';
import type { JSONSchema } from 'validup';
import { OptionsError } from '../errors';
import type { SchemaEntryInput, SchemaEnvReader } from '../schema/types';
import { sanitize } from '../utils/copy';
import {
    readEnvBoolStrict,
    readEnvInt,
    readEnvNumber,
    readEnvString,
} from './readers';
import { describeSchemaEntry } from './describe';
import type { SchemaEnvReadOptions } from './types';

/**
 * The environment variables a key is read from, if it declares one: its
 * `env`, and `<env>_FILE` when it declares `envFile`. A list because callers
 * describe a schema's whole variable surface with it.
 */
export function resolveSchemaEnvNames(entry: SchemaEntryInput<any, any>) : string[] {
    if (!entry.env) {
        return [];
    }

    return entry.envFile ? [entry.env, `${entry.env}_FILE`] : [entry.env];
}

/**
 * The one plain JSON Schema `type` a description names, a nullable one
 * included: an environment variable never yields `null`, so `[T, 'null']`
 * and `anyOf: [{ type: T, … }, { type: 'null' }]` (the two forms the zod
 * adapter emits for `.nullable()`) are read as `T`. Any other list or union
 * names no single type.
 */
function toPlainType(schema: JSONSchema | undefined) : unknown {
    if (!schema) {
        return undefined;
    }

    if (Array.isArray(schema.type)) {
        const types = schema.type.filter((type) => type !== 'null');

        return types.length === 1 && schema.type.length === 2 ? types[0] : undefined;
    }

    if (typeof schema.type !== 'undefined') {
        return schema.type;
    }

    if (Array.isArray(schema.anyOf) && schema.anyOf.length === 2) {
        const branches = (schema.anyOf as JSONSchema[]).filter((branch) => !isObject(branch) || branch.type !== 'null');
        const [branch] = branches;

        if (branches.length === 1 && isObject(branch) && typeof branch.type === 'string') {
            return branch.type;
        }
    }

    return undefined;
}

/**
 * The reader an entry's environment variable is parsed with: its own
 * `readEnv`, else the one the JSON Schema `type` its validator describes
 * maps to (`string`, `integer`, `number`, `boolean`, each also when it is
 * nullable). The boolean reader is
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

    switch (toPlainType(describeSchemaEntry(entry))) {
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
 * Refuse an entry whose environment declaration can never work, with an
 * `OptionsError`: `envFile` without an `env` to derive the `*_FILE` variable
 * from, or an `env` no reader can be inferred for. Both are decidable from
 * the declaration alone, so they are raised whether or not a variable is set.
 *
 * `key` names the entry when it spells no `path` of its own.
 */
export function assertSchemaEntryEnv(entry: SchemaEntryInput<any, any>, key?: string) : void {
    assertEnvDeclaration(entry, entry.env ? resolveSchemaEnvReader(entry) : undefined, key);
}

/**
 * {@link assertSchemaEntryEnv} over a reader already resolved, so a read
 * resolves it once.
 */
function assertEnvDeclaration(
    entry: SchemaEntryInput<any, any>,
    reader: SchemaEnvReader | undefined,
    key?: string,
) : void {
    if (!entry.env) {
        if (entry.envFile) {
            const label = entry.path || key;

            throw new OptionsError(
                `The config key${label ? ` at "${label}"` : ''} sets envFile but names no environment variable; set env.`,
            );
        }

        return;
    }

    if (!reader) {
        throw new OptionsError(
            `The config key at "${entry.path || key || entry.env}" names the environment variable ${entry.env} ` +
            'but no reader can be inferred; set readEnv.',
        );
    }
}

type RawValue = {
    /**
     * The variable the value came from: the entry's own, or its `*_FILE`.
     */
    name: string,
    /**
     * The absolute path of the file the value was read from, if it was.
     */
    file?: string,
    value: string
};

/**
 * The raw value of an entry's variable, or the content of the file its
 * `*_FILE` variable names (one trailing line break removed, since an editor
 * or `echo` appends one a secret does not contain). The file is read
 * synchronously: a secret file is a few bytes. A blank `*_FILE` counts as
 * not set, unless the entry declares `rejectEmpty` and the variable itself
 * is unset: then the blank value is answered, for the caller to refuse.
 */
function readRawValue(
    entry: SchemaEntryInput<any, any>,
    env: string,
    source: IEnvix,
    options: SchemaEnvReadOptions,
) : RawValue | undefined {
    const direct = source.read(env);

    if (entry.envFile) {
        const fileEnv = `${env}_FILE`;
        const file = source.read(fileEnv);

        if (typeof file === 'string' && file.trim().length > 0) {
            if (typeof direct === 'string' && direct.trim().length > 0) {
                throw new InvalidValueError({
                    message: `The environment variables ${env} and ${fileEnv} are both set; set only one of them.`,
                    keys: [env, fileEnv],
                });
            }

            const filePath = path.resolve(options.cwd ?? process.cwd(), file);

            try {
                return {
                    name: fileEnv,
                    file: filePath,
                    value: fs.readFileSync(filePath, 'utf8').replace(/\r?\n$/, ''),
                };
            } catch (cause) {
                throw new InvalidValueError({
                    message: `The file "${filePath}" named by the environment variable ${fileEnv} could not be read.`,
                    keys: [fileEnv],
                    cause,
                });
            }
        }

        // the mistake `rejectEmpty` reports, unless the variable itself says something
        if (entry.rejectEmpty && typeof file === 'string' && typeof direct !== 'string') {
            return { name: fileEnv, value: file };
        }
    }

    return typeof direct === 'string' ? { name: env, value: direct } : undefined;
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
 * A declaration that can never work is refused with an `OptionsError`
 * whether or not the variable is set, see {@link assertSchemaEntryEnv}.
 *
 * An entry declaring `envFile` also answers to `<env>_FILE`: set and not
 * blank, it names a file (relative to `options.cwd`) whose content is the
 * raw value, parsed by the same reader. Setting both variables, or naming a
 * file that cannot be read, throws envix's `InvalidValueError`.
 *
 * An entry declaring `rejectEmpty: true` refuses a set but blank (empty or
 * whitespace-only) value instead, with envix's `InvalidValueError` naming
 * the variable in `keys`, before its reader runs. That includes a blank
 * `<env>_FILE`; of the two variables, a blank one is ignored when the other
 * is not blank.
 *
 * Whatever the reader answers is returned without the prototype-reaching
 * keys `__proto__`, `constructor` and `prototype`, at every depth of a
 * plain object or array.
 *
 * The variable is read from `source`, the process environment unless given.
 */
export function readSchemaEntryFromEnv<T, K extends keyof T>(
    entry: SchemaEntryInput<T, any>,
    source: IEnvix = envix,
    options: SchemaEnvReadOptions = {},
) : T[K] | undefined {
    const reader = entry.env ? resolveSchemaEnvReader(entry) : undefined;

    assertEnvDeclaration(entry, reader);

    if (!entry.env || !reader) {
        return undefined;
    }

    const raw = readRawValue(entry, entry.env, source, options);

    if (!raw) {
        return undefined;
    }

    if (entry.rejectEmpty && raw.value.trim().length === 0) {
        throw new InvalidValueError({
            message: raw.file ?
                `The file "${raw.file}" named by the environment variable ${raw.name} is blank.` :
                `The environment variable ${raw.name} is set but blank.`,
            keys: [raw.name],
        });
    }

    return sanitize(reader(raw.value, raw.name)) as T[K] | undefined;
}
