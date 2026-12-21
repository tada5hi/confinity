/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { createValidator } from '@validup/zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineConfig, readEnvString } from '../../src';

/**
 * Type-level guarantees of the declaration shape. `npm run typecheck`
 * covers this file: every `@ts-expect-error` must meet an error, and every
 * other declaration must compile. The runtime part only lets vitest report
 * the file.
 */

const text = {
    validator: createValidator(z.string()),
    description: 'A string.',
    default: '',
};

const count = {
    validator: createValidator(z.number()),
    description: 'A number.',
    default: 0,
};

type App = { name: string, port: number };

function declarations() {
    // a key of T without an entry
    // @ts-expect-error `port` has no entry
    defineConfig<App>({ schema: { name: text } });

    defineConfig<App>({
        schema: {
            name: text,
            port: count,
            // @ts-expect-error `extra` is not a key of App
            extra: text,
        }, 
    });

    defineConfig<App>({
        schema: {
            name: text,
            // @ts-expect-error a string validator for a number key
            port: { ...count, validator: createValidator(z.string()) },
        }, 
    });

    defineConfig<App>({
        schema: {
            name: text,
            // @ts-expect-error a reader without a variable to read
            port: { ...count, readEnv: readEnvString },
        }, 
    });

    defineConfig<App>({
        schema: {
            name: text,
            // @ts-expect-error a key not listed in D needs a default
            port: { validator: createValidator(z.number()), description: 'A number.' },
        }, 
    });

    // the controls for the cases above: the same spreads, made valid
    defineConfig<App>({
        schema: {
            name: text,
            port: { ...count, validator: createValidator(z.number().int()) },
        }, 
    });

    defineConfig<App>({
        schema: {
            name: text,
            port: {
                ...count,
                env: 'PORT',
                readEnv: readEnvString,
            },
        }, 
    });

    const config = defineConfig<App>({ schema: { name: text, port: count } });

    config.loadSync({ overrides: { port: 1 } });

    // @ts-expect-error an override shaped unlike the config
    config.loadSync({ overrides: { port: 'x' } });

    // files, cwd and the reader belong to the load, not the declaration
    // @ts-expect-error files is not a definition option
    defineConfig<App>({ schema: { name: text, port: count }, files: 'x' });

    void config.load({
        files: 'x',
        cwd: '.',
        read: async () => ({}),
    });
    config.loadSync({ read: () => ({}) });

    // a plain nested section
    defineConfig<{ db: { host: string, port: number } }>({ schema: { db: { host: text, port: count } } });

    // an entry for an object-valued key
    defineConfig<{ connection: { host: string } }>({
        schema: {
            connection: {
                validator: createValidator(z.object({ host: z.string() })),
                description: 'A connection.',
                default: { host: 'localhost' },
            },
        }, 
    });

    // a root key listed in D carries no default
    defineConfig<App, 'port'>({
        schema: {
            name: text,
            port: { validator: createValidator(z.number()), description: 'A number.' },
        }, 
    });

    // a nested key without a default admits undefined and says so
    defineConfig<{ db: { password: string | undefined } }>({
        schema: {
            db: {
                password: {
                    validator: createValidator(z.string().optional()),
                    description: 'A password.',
                    default: undefined,
                    required: true,
                },
            },
        }, 
    });
}

describe('declaration types', () => {
    it('should be checked by the typecheck', () => {
        expect(typeof declarations).toEqual('function');
    });
});
