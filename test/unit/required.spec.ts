/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Envix, InvalidValueError, NotSetError } from 'envix';
import {
    describe,
    expect,
    it,
} from 'vitest';
import { createValidator } from '@validup/zod';
import { z } from 'zod';
import {
    OptionsError,
    assertSchemaRequired,
    buildSchemaDefaults,
    defineSchema,
    findSchemaRequiredMissing,
    mergeSchemaData,
    readEnvInt,
    readEnvString,
    readSchemaFromEnv,
    readSchemaFromFileTree,
    resolveSchemaData,
} from '../../src';

type Fixture = {
    env: string,
    clientId: string,
    clientSecret: string,
    port: number,
    listener: {
        url: string
    }
};

function createSchema() {
    const listener = defineSchema<Fixture['listener']>({
        url: {
            validator: createValidator(z.string()),
            description: 'The listener url.',
            default: 'http://localhost:3000',
            env: 'LISTENER_URL',
            readEnv: readEnvString,
            required: true,
        },
    }, { pathPrefix: 'listener' });

    return defineSchema<Fixture, 'env'>({
        env: {
            validator: createValidator(z.string()),
            description: 'The environment.',
            env: 'NODE_ENV',
            readEnv: readEnvString,
            resolve: ({ value }) => (value as string | undefined) ?? 'development',
        },
        clientId: {
            validator: createValidator(z.string()),
            description: 'The client id.',
            default: 'system',
            env: 'CLIENT_ID',
            readEnv: readEnvString,
            rejectEmpty: true,
            required: { when: ({ get }) => get('env') === 'production' },
        },
        clientSecret: {
            validator: createValidator(z.string()),
            description: 'The client secret.',
            default: 'start123',
            env: 'CLIENT_SECRET',
            readEnv: readEnvString,
            required: { when: ({ get }) => get('env') === 'production' },
        },
        port: {
            validator: createValidator(z.number().int()),
            description: 'The port.',
            default: 3000,
            env: 'PORT',
            readEnv: readEnvInt,
            rejectEmpty: true,
        },
        listener,
    });
}

const createSource = (values: Record<string, string>) => new Envix({ read: (key) => values[key] });

function check(values: Record<string, string>, tree: unknown = undefined) {
    const schema = createSchema();
    const env = readSchemaFromEnv(schema, createSource(values));
    const file = typeof tree === 'undefined' ? undefined : readSchemaFromFileTree(tree, schema);

    const data = mergeSchemaData(schema, buildSchemaDefaults(schema), file ?? {}, env);

    assertSchemaRequired(schema, data, { source: { env, file } });

    return resolveSchemaData(schema, data);
}

function catchError(fn: () => unknown) : unknown {
    try {
        fn();
    } catch (e) {
        return e;
    }

    return undefined;
}

describe('assertSchemaRequired', () => {
    it('should report every missing key in one error', () => {
        const error = catchError(() => check({ NODE_ENV: 'production' }));

        expect(error).toBeInstanceOf(NotSetError);
        expect((error as NotSetError).keys).toEqual(['CLIENT_ID', 'CLIENT_SECRET', 'LISTENER_URL']);
        expect((error as NotSetError).message).toContain('CLIENT_ID');
        expect((error as NotSetError).message).toContain('CLIENT_SECRET');
        expect((error as NotSetError).message).toContain('LISTENER_URL');
    });

    it('should skip a key whose when answers false', () => {
        expect(() => check({ LISTENER_URL: 'http://localhost:3000' })).not.toThrow();
    });

    it('should require an unconditional key whatever when answers elsewhere', () => {
        const error = catchError(() => check({}));

        expect((error as NotSetError).keys).toEqual(['LISTENER_URL']);
    });

    it('should count a value equal to its default as set when a source supplied it', () => {
        expect(() => check({
            NODE_ENV: 'production',
            CLIENT_ID: 'system',
            CLIENT_SECRET: 'start123',
            LISTENER_URL: 'http://localhost:3000',
        })).not.toThrow();
    });

    it('should count a default alone as unset', () => {
        const schema = createSchema();
        const env = readSchemaFromEnv(schema, createSource({ NODE_ENV: 'production', LISTENER_URL: 'http://a' }));
        const data = mergeSchemaData(schema, buildSchemaDefaults(schema), env);

        // the merged document holds the defaults, the source does not
        expect(data.clientSecret).toEqual('start123');

        const error = catchError(() => assertSchemaRequired(schema, data, { source: { env } }));

        expect((error as NotSetError).keys).toEqual(['CLIENT_ID', 'CLIENT_SECRET']);
    });

    it('should accept a value the file supplied, sections included', () => {
        expect(() => check({ NODE_ENV: 'production' }, {
            clientId: 'messenger',
            clientSecret: 'secret',
            listener: { url: 'https://example.com' },
        })).not.toThrow();
    });

    it('should name the variable and the document path when both sources count', () => {
        const error = catchError(() => check({}, {}));

        expect((error as NotSetError).message).toEqual(
            'Required configuration is not set: LISTENER_URL or "listener.url" in the configuration file.',
        );
    });

    it('should count a blank variable that was skipped as unset', () => {
        const error = catchError(() => check({ LISTENER_URL: '' }));

        expect((error as NotSetError).keys).toEqual(['LISTENER_URL']);
    });

    it('should not mutate the data it reads', () => {
        const schema = createSchema();
        const data = { listener: { url: 'http://a' } };

        assertSchemaRequired(schema, data, { source: { env: data } });

        expect(data).toEqual({ listener: { url: 'http://a' } });
    });
});

describe('rejectEmpty', () => {
    it('should refuse an empty variable naming it', () => {
        const error = catchError(() => readSchemaFromEnv(createSchema(), createSource({ CLIENT_ID: '' })));

        expect(error).toBeInstanceOf(InvalidValueError);
        expect((error as InvalidValueError).keys).toEqual(['CLIENT_ID']);
        expect((error as InvalidValueError).message).toContain('CLIENT_ID');
    });

    it('should refuse a whitespace-only integer', () => {
        const error = catchError(() => readSchemaFromEnv(createSchema(), createSource({ PORT: '  ' })));

        expect(error).toBeInstanceOf(InvalidValueError);
        expect((error as InvalidValueError).keys).toEqual(['PORT']);
    });

    it('should read a set value as usual', () => {
        expect(readSchemaFromEnv(createSchema(), createSource({ PORT: '4000', CLIENT_ID: 'x' })))
            .toMatchObject({ port: 4000, clientId: 'x' });
    });

    it('should keep skipping a blank variable by default', () => {
        expect(readSchemaFromEnv(createSchema(), createSource({ CLIENT_SECRET: '', LISTENER_URL: '' })))
            .toEqual({ listener: {} });
    });
});

describe('findSchemaRequiredMissing', () => {
    it('should return the missing keys and count the overrides as a source', () => {
        type Required = { a: string, nested: { b: string } };

        const entry = (env?: string) => ({
            validator: createValidator(z.string()),
            description: '',
            default: '',
            required: true as const,
            ...(env ? { env } : {}),
        });

        const schema = defineSchema<Required>({
            a: entry('A'),
            nested: defineSchema<Required['nested']>({ b: entry() }, { pathPrefix: 'nested' }),
        });

        expect(findSchemaRequiredMissing(schema, {}, { source: {} })).toEqual([
            { path: 'a', env: 'A' },
            { path: 'nested.b' },
        ]);

        expect(findSchemaRequiredMissing(schema, {}, { source: { overrides: { a: 'x', nested: { b: 'y' } } } })).toEqual([]);
    });
});

describe('a throwing `when` over a supplied key', () => {
    it('should propagate from findSchemaRequiredMissing', () => {
        const failure = new Error('when failed');

        const schema = defineSchema<{ a: string }>({
            a: {
                validator: createValidator(z.string()),
                description: '',
                default: '',
                required: {
                    when: () => {
                        throw failure;
                    },
                },
            },
        });

        let caught : unknown;

        try {
            findSchemaRequiredMissing(schema, { a: 'supplied-value' }, { source: { overrides: { a: 'supplied-value' } } });
        } catch (error) {
            caught = error;
        }

        // the caller's own error, unchanged, so the supplied value is not in it
        expect(caught).toBe(failure);
        expect((caught as Error).message).not.toContain('supplied-value');
    });
});

describe('isSupplied in `when`', () => {
    type Mail = {
        from: string,
        smtp: { host: string, port: number },
        smtpx: string
    };

    function createMail(path: string = 'smtp') {
        return defineSchema<Mail>({
            from: {
                validator: createValidator(z.string()),
                description: 'The sender.',
                default: '',
                required: { when: ({ isSupplied }) => isSupplied(path) },
            },
            smtp: defineSchema<Mail['smtp']>({
                host: {
                    validator: createValidator(z.string()),
                    description: 'The host.',
                    default: 'localhost',
                },
                port: {
                    validator: createValidator(z.number()),
                    description: 'The port.',
                    default: 25,
                },
            }, { pathPrefix: 'mail.smtp' }),
            smtpx: {
                validator: createValidator(z.string()),
                description: 'A key whose path only starts like the section.',
                default: '',
                path: 'mail.smtpx',
            },
        });
    }

    function missing(path: string, source: Record<string, unknown>) {
        const schema = createMail(path);
        const data = mergeSchemaData(schema, buildSchemaDefaults(schema), source as Partial<Mail>);

        return findSchemaRequiredMissing(schema, data, { source: { overrides: source as Partial<Mail> } })
            .map((item) => item.path);
    }

    it('should not take a default for supplied', () => {
        expect(missing('mail.smtp.host', {})).toEqual([]);
    });

    it('should see an entry a source supplied, even with the default value', () => {
        expect(missing('mail.smtp.host', { smtp: { host: 'localhost' } })).toEqual(['from']);
        expect(missing('mail.smtp.host', { smtp: { port: 25 } })).toEqual([]);
    });

    it('should see a section when any entry below its path was supplied', () => {
        expect(missing('mail.smtp', { smtp: { port: 587 } })).toEqual(['from']);
        expect(missing('mail', { smtpx: 'a' })).toEqual(['from']);
        expect(missing('mail.smtp', {})).toEqual([]);
    });

    it('should match a prefix by segment, not by character', () => {
        expect(missing('mail.smtp', { smtpx: 'a' })).toEqual([]);
    });

    it('should refuse a path the schema does not declare', () => {
        for (const path of ['mail.smt', 'mail.smtp.host.name', 'nope', '']) {
            const error = catchError(() => missing(path, {}));

            expect(error).toBeInstanceOf(OptionsError);
            expect((error as Error).message).toContain(`"${path}"`);
        }
    });
});
