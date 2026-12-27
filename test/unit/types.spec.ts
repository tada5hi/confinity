/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { createValidator } from '@validup/zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Schema, SchemaEntry } from '../../src';
import { defineConfig, defineSchema, readEnvString } from '../../src';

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

    // an object-valued key listed in L is one entry, so its fields are readable
    type Shop = { port: number, prices: { a?: number, b?: number } };

    const prices = {
        validator: createValidator(z.object({ a: z.number().optional(), b: z.number().optional() })),
        description: 'The prices.',
        default: {},
    };

    const shop = defineSchema<Shop, never, string, 'prices'>({
        port: count,
        prices: {
            ...prices,
            env: 'PRICES',
            readEnv: readEnvString,
        },
    });

    const { env } = shop.prices;
    const anyEnv : string | undefined = shop['port' as keyof Shop].env;

    void env;
    void anyEnv;

    defineConfig<Shop, never, string, 'prices'>({ schema: shop });
    defineConfig<Shop>({ schema: shop });

    defineConfig<Shop, never, string, 'prices'>({
        schema: {
            port: count,
            // @ts-expect-error a key listed in L is no section
            prices: { a: count, b: count },
        },
    });

    // the control: unlisted, the same key may be a section
    const section = defineSchema<{ prices: { a: number } }>({ prices: { a: count } });

    // @ts-expect-error unlisted, the key may be a section, which has no `env`
    void section.prices.env;

    // a resolver is handed its key's own type
    defineConfig<App & { db: { host: string } }>({
        schema: {
            name: { ...text, resolve: ({ value }) => value?.toUpperCase() ?? '' },
            // @ts-expect-error `value` is a number, not a string
            port: { ...count, resolve: ({ value }) => value?.length ?? 0 },
            db: { host: { ...text, resolve: ({ value }) => value?.trim() ?? '' } },
        },
    });

    // a typed resolver keeps an entry usable for a key of a wider type
    type Base = { name: string, port: number };

    const base = {
        name: { ...text, resolve: ({ value }) => value ?? '' },
        port: count,
    } satisfies Pick<Schema<Base>, 'name' | 'port'>;

    defineSchema<{ name?: string, port: number | string }>(base);

    const narrow = defineSchema<{ name: 'a' | 'b', port: number }>({
        name: {
            validator: createValidator(z.enum(['a', 'b'])), 
            description: 'A name.', 
            default: 'a', 
        },
        port: count,
    });

    const wide : Schema<Base> = narrow;
    const entry : SchemaEntry<{ other: string | undefined }, 'other'> = wide.name;

    void entry;
}

describe('declaration types', () => {
    it('should be checked by the typecheck', () => {
        expect(typeof declarations).toEqual('function');
    });
});
