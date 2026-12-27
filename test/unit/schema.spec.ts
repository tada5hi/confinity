/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Envix, InvalidValueError } from 'envix';
import process from 'node:process';
import { Container, defineValidator } from 'validup';
import {
    describe,
    expect,
    it,
} from 'vitest';
import { createValidator } from '@validup/zod';
import { z } from 'zod';
import type { SchemaEntryInput, SchemaInput } from '../../src';
import {
    OptionsError,
    assertSchemaRequired,
    buildSchemaDefaults,
    buildSchemaJSONSchema,
    defineSchema,
    findSchemaRequiredMissing,
    findUnknownSchemaPaths,
    isSchemaEntryInput,
    mergeSchemaData,
    mountSchema,
    readEnvArray,
    readEnvBoolOrString,
    readEnvBoolStrict,
    readEnvInt,
    readEnvJSON,
    readEnvJSONOrString,
    readEnvNumber,
    readEnvString,
    readEnvStringTrimmed,
    readSchemaEntryFromEnv,
    readSchemaFromEnv,
    readSchemaFromFileTree,
    resolveSchemaData,
    resolveSchemaEnvNames,
    resolveSchemaEnvReader,
} from '../../src';

/**
 * The document shape every registry has: deployment-wide keys at the root,
 * and one section per service, declared in that service's own vocabulary.
 */
type Fixture = {
    publicUrl: string,
    trustedOrigins: string[],
    host: string,
    core: {
        port: number,
        host: string
    },
    adminConsole: {
        enabled: boolean,
        host: string
    }
};

const HOST = {
    validator: createValidator(z.string()),
    description: 'The address every listener binds.',
    default: '0.0.0.0',
    path: 'host',
    env: 'HOST',
    readEnv: readEnvString,
};

const SCHEMA : SchemaInput<Fixture> = {
    publicUrl: {
        validator: createValidator(z.string()),
        description: 'The public url.',
        path: 'publicUrl',
    },
    trustedOrigins: {
        validator: createValidator(z.array(z.string())),
        description: 'The trusted origins.',
        default: [],
        path: 'trustedOrigins',
    },
    host: HOST,
    core: defineSchema( {
        port: {
            validator: createValidator(z.number()),
            description: 'The port to listen on.',
            default: 3001,
            env: 'PORT',
            readEnv: readEnvInt,
        },
        host: {
            validator: createValidator(z.string()),
            description: 'The address this listener binds.',
            default: '',
            resolve: ({ value, get }) => value || get('host') as string,
        },
    }, { pathPrefix: 'server.core' }),
    adminConsole: defineSchema( {
        enabled: {
            validator: createValidator(z.boolean()),
            description: 'Serve the admin console.',
            default: true,
        },
        host: {
            validator: createValidator(z.string()),
            description: 'The address this listener binds.',
            default: '',
            env: 'ADMIN_CONSOLE_HOST',
            readEnv: readEnvString,
            resolve: ({ value, get }) => value || get('host') as string,
        },
    }, { pathPrefix: 'server.adminConsole' }),
};

describe('readSchemaFromFileTree', () => {
    it('should read every key at its resolved path', () => {
        const data = readSchemaFromFileTree({
            publicUrl: 'https://idp.example.com',
            trustedOrigins: ['https://app.example.com'],
            server: {
                core: { port: 3002 },
                adminConsole: { enabled: false },
            },
        }, SCHEMA);

        expect(data).toEqual({
            publicUrl: 'https://idp.example.com',
            trustedOrigins: ['https://app.example.com'],
            core: { port: 3002 },
            adminConsole: { enabled: false },
        });
    });

    /**
     * The whole point of a section: one key per listener, and the document
     * says where it lives once.
     */
    it('should read a section into a value of its own', () => {
        const data = readSchemaFromFileTree({ server: { core: { port: 4001, host: '10.0.0.1' } } }, SCHEMA);

        expect(data).toEqual({ core: { port: 4001, host: '10.0.0.1' } });
    });

    it('should skip a key, and a section, the document says nothing about', () => {
        const data = readSchemaFromFileTree({ publicUrl: 'https://idp.example.com' }, SCHEMA);

        expect(data).toEqual({ publicUrl: 'https://idp.example.com' });
    });

    it('should collect a falsy value', () => {
        const data = readSchemaFromFileTree({
            publicUrl: '',
            server: { core: { port: 0 }, adminConsole: { enabled: false } },
        }, SCHEMA);

        expect(data).toEqual({
            publicUrl: '',
            core: { port: 0 },
            adminConsole: { enabled: false },
        });
    });

    it('should yield nothing for a non object tree', () => {
        expect(readSchemaFromFileTree(undefined, SCHEMA)).toEqual({});
        expect(readSchemaFromFileTree('authup.yml', SCHEMA)).toEqual({});
        expect(readSchemaFromFileTree([], SCHEMA)).toEqual({});
    });

    it('should not read an inherited value', () => {
        // the guard that matters is not the `__proto__` PATH below (that walk
        // dies on its next segment anyway), it is a key the document does not
        // carry: without an own-property check a polluted Object.prototype
        // answers for it and silently becomes the configured value.
        const schema : SchemaInput<{ port: number }> = {
            port: {
                validator: createValidator(z.number()),
                description: '',
                path: 'server.core.port',
            },
        };

        const prototype = Object.prototype as Record<string, unknown>;

        prototype.port = 9999;
        prototype.core = { port: 9999 };

        try {
            expect(readSchemaFromFileTree({ server: { core: {} } }, schema)).toEqual({});
            expect(readSchemaFromFileTree({ server: {} }, schema)).toEqual({});
            expect(readSchemaFromFileTree({ server: { core: { port: 1 } } }, schema)).toEqual({ port: 1 });
        } finally {
            delete prototype.port;
            delete prototype.core;
        }
    });

    it('should not descend onto the prototype', () => {
        const schema : SchemaInput<{ polluted: string, name: string }> = {
            polluted: {
                validator: createValidator(z.string()),
                description: '',
                path: '__proto__.polluted',
            },
            name: {
                validator: createValidator(z.string()),
                description: '',
                path: 'constructor.name',
            },
        };

        expect(readSchemaFromFileTree({}, schema)).toEqual({});
    });
});

describe('readSchemaFromEnv', () => {
    const createSource = (values: Record<string, string>) => new Envix({ read: (key) => values[key] });

    it('should read every key carrying a variable', () => {
        const source = createSource({ PORT: '4001', HOST: '127.0.0.1' });

        // the READ fills only the keys that declare a variable of their own.
        // A listener inheriting the deployment-wide host does it in
        // `resolveSchemaData`, over merged data, not here.
        expect(readSchemaFromEnv(SCHEMA, source)).toEqual({
            host: '127.0.0.1',
            core: { port: 4001 },
            adminConsole: {},
        });
    });

    /**
     * What the fallback is for: the shared variable is set and the listener's
     * own is not, which is how an operator binds every listener at once. It
     * settles in `resolveSchemaData`, because inheriting another key's VALUE
     * means seeing what that key resolved to.
     */
    it('should let a listener inherit the deployment-wide host', () => {
        const source = createSource({ HOST: '127.0.0.1' });

        const resolved = resolveSchemaData(
            SCHEMA,
            mergeSchemaData(SCHEMA, buildSchemaDefaults(SCHEMA), readSchemaFromEnv(SCHEMA, source)),
        ) as any;

        expect(resolved.core.host).toEqual('127.0.0.1');
        expect(resolved.adminConsole.host).toEqual('127.0.0.1');
    });

    it('should prefer a listener own variable over the deployment-wide one', () => {
        const source = createSource({ HOST: '127.0.0.1', ADMIN_CONSOLE_HOST: '10.0.0.5' });

        const resolved = resolveSchemaData(
            SCHEMA,
            mergeSchemaData(SCHEMA, buildSchemaDefaults(SCHEMA), readSchemaFromEnv(SCHEMA, source)),
        ) as any;

        expect(resolved.core.host).toEqual('127.0.0.1');
        expect(resolved.adminConsole.host).toEqual('10.0.0.5');
    });

    it('should skip a key whose variables are all unset', () => {
        expect(readSchemaFromEnv(SCHEMA, createSource({}))).toEqual({ core: {}, adminConsole: {} });
    });

    it('should read the given source alone, the process environment by default', () => {
        const previous = process.env.PORT;

        process.env.PORT = '4999';

        try {
            expect(readSchemaFromEnv(SCHEMA, createSource({}))).toEqual({ core: {}, adminConsole: {} });
            // only PORT is controlled here: HOST or ADMIN_CONSOLE_HOST may be inherited
            expect(readSchemaFromEnv(SCHEMA)).toMatchObject({ core: { port: 4999 } });
        } finally {
            if (typeof previous === 'undefined') {
                delete process.env.PORT;
            } else {
                process.env.PORT = previous;
            }
        }
    });
});

describe('readEnvBoolStrict', () => {
    it('should read the boolean vocabulary in any case', () => {
        for (const raw of ['true', 'T', '1', 'yes', 'Y', 'on']) {
            expect(readEnvBoolStrict(raw, 'MFA_REQUIRED')).toEqual(true);
        }

        for (const raw of ['false', 'F', '0', 'no', 'N', 'OFF']) {
            expect(readEnvBoolStrict(raw, 'MFA_REQUIRED')).toEqual(false);
        }

        expect(readEnvBoolStrict('  ', 'MFA_REQUIRED')).toBeUndefined();
    });

    it('should name the variable but never the value it refuses', () => {
        const secret = 's3cr3t-pasted-by-mistake';

        let error : unknown;

        try {
            readEnvBoolStrict(secret, 'MFA_REQUIRED');
        } catch (e) {
            error = e;
        }

        expect(error).toBeInstanceOf(InvalidValueError);
        expect((error as InvalidValueError).keys).toEqual(['MFA_REQUIRED']);
        expect((error as InvalidValueError).message).toContain('MFA_REQUIRED');
        expect((error as InvalidValueError).message).not.toContain(secret);
    });
});

describe('buildSchemaDefaults', () => {
    it('should keep the cycle of a self-referencing array through the merge and resolve passes', () => {
        const tree : unknown[] = ['leaf'];

        tree.push(tree);

        const schema = defineSchema<{ tree: unknown[] }>({
            tree: {
                validator: (ctx) => ctx.value as unknown[],
                description: 'A tree.',
                default: tree,
            },
        });

        const data = resolveSchemaData(schema, mergeSchemaData(schema, buildSchemaDefaults(schema)));

        expect(data.tree).not.toBe(tree);
        expect(data.tree?.[1]).toBe(data.tree);
    });

    it('should build a default per key, sections included', () => {
        expect(buildSchemaDefaults(SCHEMA)).toEqual({
            trustedOrigins: [],
            host: '0.0.0.0',
            core: { port: 3001, host: '' },
            adminConsole: { enabled: true, host: '' },
        });
    });
});

describe('mergeSchemaData', () => {
    /**
     * The precedence every service composes its configuration with. A plain
     * spread would let the environment's `core` object replace the file's,
     * and the file's replace the defaults, so one variable would blank every
     * other key of that listener.
     */
    it('should layer a section key by key rather than wholesale', () => {
        const defaults = buildSchemaDefaults(SCHEMA);
        const file = readSchemaFromFileTree({
            publicUrl: 'https://idp.example.com',
            server: { core: { host: '10.0.0.1' } },
        }, SCHEMA);
        // a section arrives partial, which validup's own shallow
        // `ContainerInput<T> = Partial<T>` cannot express.
        const env : Record<string, any> = { core: { port: 4001 } };

        expect(mergeSchemaData(SCHEMA, defaults, file, env)).toEqual({
            publicUrl: 'https://idp.example.com',
            trustedOrigins: [],
            host: '0.0.0.0',
            core: { port: 4001, host: '10.0.0.1' },
            adminConsole: { enabled: true, host: '' },
        });
    });

    it('should read only own keys of a source', () => {
        const schema = defineSchema<{
            toString: string,
            hasOwnProperty: string,
            section: { valueOf: string }
        }>({
            toString: {
                validator: createValidator(z.string()),
                description: '',
                default: 'configured',
            },
            hasOwnProperty: {
                validator: createValidator(z.string()),
                description: '',
                default: 'own',
            },
            section: defineSchema<{ valueOf: string }>({
                valueOf: {
                    validator: createValidator(z.string()),
                    description: '',
                    default: 'nested',
                },
            }),
        });

        expect(mergeSchemaData(schema, buildSchemaDefaults(schema), {}, {})).toEqual({
            toString: 'configured',
            hasOwnProperty: 'own',
            section: { valueOf: 'nested' },
        });
    });

    it('should treat a non-object section value as absent', () => {
        const defaults = buildSchemaDefaults(SCHEMA);

        for (const value of [null, 'text', 5, true]) {
            const merged = mergeSchemaData(SCHEMA, defaults, { core: value } as Record<string, any>);

            expect(merged.core).toEqual(defaults.core);
        }
    });

    it('should replace a value rather than merge into it', () => {
        const merged = mergeSchemaData(
            SCHEMA,
            { trustedOrigins: ['https://a.example.com', 'https://b.example.com'] },
            { trustedOrigins: ['https://c.example.com'] },
        );

        expect(merged.trustedOrigins).toEqual(['https://c.example.com']);
    });
});

describe('mountSchema', () => {
    it('should validate a section rather than drop it', async () => {
        const container = new Container<Fixture>();

        mountSchema(container, SCHEMA);

        // what a parsed document actually carries: untrusted, and a section
        // arrives partial, which validup's own shallow `ContainerInput<T> =
        // Partial<T>` cannot express.
        const invalid : Record<string, any> = {
            publicUrl: 'https://idp.example.com',
            core: { port: 'not-a-port' },
        };

        await expect(container.run(invalid)).rejects.toThrow();

        // a mounted section is also what carries the value over: validup
        // strips whatever nothing claims.
        const valid : Record<string, any> = {
            publicUrl: 'https://idp.example.com',
            core: { port: 4001 },
        };

        expect(await container.run(valid)).toEqual({
            publicUrl: 'https://idp.example.com',
            core: { port: 4001 },
        });
    });
});

describe('findUnknownSchemaPaths', () => {
    it('should report a key at a path no entry claims', () => {
        expect(findUnknownSchemaPaths({
            publicUrl: 'https://idp.example.com',
            server: {
                core: {
                    port: 3002,
                    publicUrl: 'https://idp.example.com',
                    typo: true,
                },
            },
        }, SCHEMA)).toEqual([
            'server.core.publicUrl',
            'server.core.typo',
        ]);
    });

    it('should report nothing for a document that only holds claimed paths', () => {
        expect(findUnknownSchemaPaths({
            publicUrl: 'https://idp.example.com',
            host: '0.0.0.0',
            server: {
                core: { port: 3002 },
                adminConsole: { enabled: false },
            },
        }, SCHEMA)).toEqual([]);
    });

    it('should not walk into the value of a claimed key', () => {
        expect(findUnknownSchemaPaths({
            trustedOrigins: ['https://app.example.com'],
            server: { core: { port: 3002 } },
        }, SCHEMA)).toEqual([]);
    });

    it('should not report a prototype-reaching key of a tree the caller parsed', () => {
        const tree = JSON.parse('{"__proto__":{"a":1},"constructor":1,"server":{"core":{"prototype":{},"typo":1}}}');

        expect(findUnknownSchemaPaths(tree, SCHEMA)).toEqual(['server.core.typo']);
    });

    it('should report a whole section no entry reaches', () => {
        expect(findUnknownSchemaPaths({ client: { adminConsole: { port: 3000 } } }, SCHEMA)).toEqual(['client']);
    });

    it('should never report an x- extension key', () => {
        expect(findUnknownSchemaPaths({
            'x-common': { anything: true },
            server: { core: { 'x-anchor': 1 } },
        }, SCHEMA)).toEqual([]);
    });

    it('should report nothing for a non object tree', () => {
        expect(findUnknownSchemaPaths(undefined, SCHEMA)).toEqual([]);
    });
});

describe('readEnvBoolOrString', () => {
    it('should skip a blank value', () => {
        expect(readEnvBoolOrString('', 'REDIS')).toBeUndefined();
    });

    it('should read a boolean word', () => {
        expect(readEnvBoolOrString('false', 'REDIS')).toEqual(false);
        expect(readEnvBoolOrString('true', 'REDIS')).toEqual(true);
    });

    it('should pass a connection string through', () => {
        expect(readEnvBoolOrString('redis://127.0.0.1', 'REDIS')).toEqual('redis://127.0.0.1');
    });
});

describe('readEnvStringTrimmed', () => {
    it('should trim the value and skip a blank one', () => {
        expect(readEnvStringTrimmed(' a b\n', 'NAME')).toEqual('a b');
        expect(readEnvStringTrimmed('', 'NAME')).toBeUndefined();
        expect(readEnvStringTrimmed('  ', 'NAME')).toBeUndefined();
    });
});

describe('readEnvJSON', () => {
    it('should skip a blank value and parse a document', () => {
        expect(readEnvJSON('  ', 'POLICY_ENDPOINTS')).toBeUndefined();
        expect(readEnvJSON('{"pdp":{"url":"https://pdp.example"}}', 'POLICY_ENDPOINTS'))
            .toEqual({ pdp: { url: 'https://pdp.example' } });
    });

    it('should refuse a value that does not parse, naming the variable but not the value', () => {
        expect(() => readEnvJSON('{"token":"s3cret"', 'POLICY_ENDPOINTS')).toThrow(/POLICY_ENDPOINTS/);
        expect(() => readEnvJSON('{"token":"s3cret"', 'POLICY_ENDPOINTS')).not.toThrow(/s3cret/);
    });
});

describe('readEnvJSONOrString', () => {
    it('should skip a blank value and parse a document', () => {
        expect(readEnvJSONOrString('  ', 'PRICES')).toBeUndefined();
        expect(readEnvJSONOrString('{"a":1}', 'PRICES')).toEqual({ a: 1 });
        expect(readEnvJSONOrString('null', 'PRICES')).toBeNull();
    });

    it('should hand a value that does not parse on as written', () => {
        expect(readEnvJSONOrString(' {"a":1 ', 'PRICES')).toEqual(' {"a":1 ');
    });
});

describe('readEnvInt', () => {
    it('should skip a blank value', () => {
        expect(readEnvInt('', 'PORT')).toBeUndefined();
        expect(readEnvInt('  ', 'PORT')).toBeUndefined();
    });

    it('should read a decimal integer', () => {
        expect(readEnvInt('3000', 'PORT')).toEqual(3000);
        expect(readEnvInt(' 0 ', 'PORT')).toEqual(0);
    });

    it('should refuse a value that is not a plain integer, naming the variable', () => {
        for (const raw of ['1h', '3000x', '0x10', '1e3', '1.5', 'abc']) {
            expect(() => readEnvInt(raw, 'TOKEN_ACCESS_MAX_AGE')).toThrow(/TOKEN_ACCESS_MAX_AGE/);
        }
    });

    it('should not echo the value', () => {
        expect(() => readEnvInt('s3cret', 'PORT')).not.toThrow(/s3cret/);
    });
});

describe('readEnvArray', () => {
    it('should skip a list without entries', () => {
        expect(readEnvArray('', 'CORS')).toBeUndefined();
        expect(readEnvArray(' , ,', 'CORS')).toBeUndefined();
    });

    it('should trim the entries and drop the empty ones', () => {
        expect(readEnvArray('a, b,,c ', 'CORS')).toEqual(['a', 'b', 'c']);
    });
});

describe('buildSchemaJSONSchema', () => {
    it('should nest every key at its resolved path', () => {
        const document = buildSchemaJSONSchema(SCHEMA, { title: 'authup' });

        expect(document.$schema).toEqual('https://json-schema.org/draft/2020-12/schema');
        expect(document.title).toEqual('authup');

        const properties = document.properties as Record<string, any>;

        expect(properties.publicUrl.type).toEqual('string');
        expect(properties.server.type).toEqual('object');
        expect(properties.server.properties.core.properties.port.type).toEqual('number');
        expect(properties.server.properties.adminConsole.properties.enabled.type).toEqual('boolean');
    });

    /**
     * A section describes locations of the same document its parent does, so
     * it must not become a property of its own: the emitted schema is what an
     * editor validates a real file against.
     */
    it('should describe a section by its path, never by its key', () => {
        const properties = buildSchemaJSONSchema(SCHEMA, { title: 'authup' }).properties as Record<string, any>;

        expect(properties).not.toHaveProperty('core');
        expect(properties).not.toHaveProperty('adminConsole');
        expect(properties.server.properties.core.properties).not.toHaveProperty('server');
    });

    it('should carry the description, default and env name on the leaf', () => {
        const document = buildSchemaJSONSchema(SCHEMA, { title: 'authup' });
        const properties = document.properties as Record<string, any>;

        expect(properties.server.properties.core.properties.port).toMatchObject({
            description: 'The port to listen on.',
            default: 3001,
            'x-env': 'PORT',
        });
        expect(properties.publicUrl).not.toHaveProperty('default');
        expect(properties.publicUrl).not.toHaveProperty('x-env');
    });

    /**
     * An alternative belongs to the key that declares it, and is published
     * there: repeating it would say this key owns a variable it borrows.
     */
    it('should publish the key own variable, never an alternative', () => {
        const properties = buildSchemaJSONSchema(SCHEMA, { title: 'authup' }).properties as Record<string, any>;

        expect(properties.server.properties.adminConsole.properties.host['x-env'])
            .toEqual('ADMIN_CONSOLE_HOST');
        expect(properties.server.properties.core.properties.host).not.toHaveProperty('x-env');
        expect(properties.host['x-env']).toEqual('HOST');
    });

    it('should refuse to overwrite an existing location', () => {
        const schema : SchemaInput<{ server: string, port: number }> = {
            server: {
                validator: createValidator(z.string()),
                description: '',
                path: 'server',
            },
            port: {
                validator: createValidator(z.number()),
                description: '',
                path: 'server.core.port',
            },
        };

        expect(() => buildSchemaJSONSchema(schema, { title: 'authup' })).toThrow(/"port"/);

        const inverse : SchemaInput<{ port: number, server: string }> = {
            port: {
                validator: createValidator(z.number()),
                description: '',
                path: 'server.core.port',
            },
            server: {
                validator: createValidator(z.string()),
                description: '',
                path: 'server',
            },
        };

        expect(() => buildSchemaJSONSchema(inverse, { title: 'authup' })).toThrow(/"server"/);
    });
});

function catchError(fn: () => unknown) : unknown {
    try {
        fn();
    } catch (e) {
        return e;
    }

    return undefined;
}

const createEnvSource = (values: Record<string, string>) => new Envix({ read: (key) => values[key] });

/**
 * A hand-written descriptor, so the description is exactly what the test
 * says rather than what an adapter happens to emit.
 */
function describedAs(schema: Record<string, unknown>) {
    return {
        run: (ctx: { value: unknown }) => ctx.value,
        describe: () => schema,
    };
}

describe('resolveSchemaEnvReader', () => {
    const entry = (validator: SchemaEntryInput<any, any>['validator'], extra: Partial<SchemaEntryInput<any, any>> = {}) : SchemaEntryInput<any, any> => ({
        validator,
        description: '',
        env: 'VALUE',
        ...extra,
    });

    it('should infer a reader from the type the validator describes', () => {
        expect(resolveSchemaEnvReader(entry(createValidator(z.string())))).toBe(readEnvString);
        expect(resolveSchemaEnvReader(entry(createValidator(z.number().int())))).toBe(readEnvInt);
        expect(resolveSchemaEnvReader(entry(createValidator(z.number())))).toBe(readEnvNumber);
        expect(resolveSchemaEnvReader(entry(createValidator(z.boolean())))).toBe(readEnvBoolStrict);
    });

    it('should infer from the one plain type of a nullable validator', () => {
        // the zod adapter describes these as `type: [T, 'null']` or as
        // `anyOf: [{ type: T, … }, { type: 'null' }]`; both are covered
        expect(resolveSchemaEnvReader(entry(createValidator(z.string().nullable())))).toBe(readEnvString);
        expect(resolveSchemaEnvReader(entry(createValidator(z.number().int().nullable())))).toBe(readEnvInt);
        expect(resolveSchemaEnvReader(entry(createValidator(z.number().nullable())))).toBe(readEnvNumber);
        expect(resolveSchemaEnvReader(entry(createValidator(z.boolean().nullable())))).toBe(readEnvBoolStrict);
        expect(resolveSchemaEnvReader(entry(createValidator(z.enum(['a', 'b']).nullable())))).toBe(readEnvString);
        expect(resolveSchemaEnvReader(entry(describedAs({ type: ['null', 'integer'] })))).toBe(readEnvInt);
        expect(resolveSchemaEnvReader(entry(describedAs({ anyOf: [{ type: 'null' }, { type: 'boolean' }] })))).toBe(readEnvBoolStrict);
    });

    it('should infer nothing for a union of plain types', () => {
        expect(resolveSchemaEnvReader(entry(createValidator(z.union([z.string(), z.number()]))))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(createValidator(z.union([z.string(), z.number()]).nullable())))).toBeUndefined();
    });

    it('should prefer an explicit reader', () => {
        expect(resolveSchemaEnvReader(entry(createValidator(z.number()), { readEnv: readEnvInt }))).toBe(readEnvInt);
        expect(resolveSchemaEnvReader(entry(createValidator(z.object({})), { readEnv: readEnvJSON }))).toBe(readEnvJSON);
    });

    it('should infer nothing when the description names no single scalar type', () => {
        expect(resolveSchemaEnvReader(entry(createValidator(z.object({ a: z.string() }))))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(createValidator(z.array(z.string()))))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ type: ['string', 'integer'] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ type: ['string', 'null', 'number'] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ type: ['null'] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ type: ['object', 'null'] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ anyOf: [{ type: 'string' }, { type: 'number' }] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ anyOf: [{ type: 'string' }, { type: 'null' }, { type: 'number' }] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({ anyOf: [{ type: ['string', 'null'] }, { type: 'null' }] })))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry(describedAs({})))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry({ run: (ctx) => ctx.value }))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry((ctx) => ctx.value))).toBeUndefined();
        expect(resolveSchemaEnvReader(entry({
            run: (ctx) => ctx.value,
            describe: () => {
                throw new Error('not describable');
            },
        }))).toBeUndefined();
    });

    it('should read through the inferred reader', () => {
        const schema = defineSchema<{
            port: number,
            ratio: number,
            debug: boolean,
            name: string
        }>({
            port: {
                validator: createValidator(z.number().int()),
                description: '',
                default: 0,
                env: 'PORT',
            },
            ratio: {
                validator: createValidator(z.number()),
                description: '',
                default: 0,
                env: 'RATIO',
            },
            debug: {
                validator: createValidator(z.boolean()),
                description: '',
                default: false,
                env: 'DEBUG',
            },
            name: {
                validator: createValidator(z.string()),
                description: '',
                default: '',
                env: 'NAME',
            },
        });

        expect(readSchemaFromEnv(schema, createEnvSource({
            PORT: '4001',
            RATIO: '0.5',
            DEBUG: 'yes',
            NAME: 'confinity',
        }))).toEqual({
            port: 4001,
            ratio: 0.5,
            debug: true,
            name: 'confinity',
        });

        // inferred readers keep failing loud: the strict boolean, not the lenient one
        expect(catchError(() => readSchemaFromEnv(schema, createEnvSource({ DEBUG: 'maybe' }))))
            .toBeInstanceOf(InvalidValueError);
    });

    it('should refuse a variable no reader can be inferred for, set or not', () => {
        const schema : SchemaInput<{ db: Record<string, any> }> = {
            db: {
                validator: createValidator(z.object({ host: z.string() })),
                description: '',
                path: 'database',
                env: 'DB',
            },
        };

        for (const values of [{}, { DB: '{"host":"x"}' }] as Record<string, string>[]) {
            const error = catchError(() => readSchemaFromEnv(schema, createEnvSource(values)));

            expect(error).toBeInstanceOf(OptionsError);
            expect((error as OptionsError).message).toEqual(
                'The config key at "database" names the environment variable DB but no reader can be inferred; set readEnv.',
            );
        }

        const unnamed : SchemaInput<{ db: Record<string, any> }> = {
            db: {
                validator: (ctx) => ctx.value as Record<string, any>,
                description: '',
                env: 'DB',
            },
        };

        expect(() => readSchemaFromEnv(unnamed, createEnvSource({}))).toThrow(/"DB" names the environment variable DB/);
    });
});

describe('readEnvNumber', () => {
    it('should read a decimal number', () => {
        expect(readEnvNumber('1.5', 'RATIO')).toEqual(1.5);
        expect(readEnvNumber(' -2 ', 'RATIO')).toEqual(-2);
        expect(readEnvNumber('0', 'RATIO')).toEqual(0);
    });

    it('should skip a blank value', () => {
        expect(readEnvNumber('', 'RATIO')).toBeUndefined();
        expect(readEnvNumber('  ', 'RATIO')).toBeUndefined();
    });

    it('should refuse a value that is not a number, naming the variable but not the value', () => {
        for (const raw of ['1.5x', '0x10', 'Infinity', 'NaN', 's3cret']) {
            const error = catchError(() => readEnvNumber(raw, 'RATIO'));

            expect(error).toBeInstanceOf(InvalidValueError);
            expect((error as InvalidValueError).keys).toEqual(['RATIO']);
            expect((error as InvalidValueError).message).toContain('RATIO');
            expect((error as InvalidValueError).message).not.toContain(raw);
        }
    });
});

describe('readEnvInt (error class)', () => {
    it('should refuse with an InvalidValueError naming the variable in keys', () => {
        const error = catchError(() => readEnvInt('1h', 'PORT'));

        expect(error).toBeInstanceOf(InvalidValueError);
        expect((error as InvalidValueError).keys).toEqual(['PORT']);
    });
});

describe('declaration errors', () => {
    it('should refuse a value that is neither an entry nor a schema', () => {
        const schema = { port: { description: 'no validator' } } as unknown as SchemaInput<{ port: number }>;

        expect(() => buildSchemaDefaults(schema)).toThrow(OptionsError);
        expect(() => buildSchemaDefaults(schema)).toThrow(/"port"/);
    });

    it('should refuse a resolver reading a path the schema does not declare', () => {
        const schema : SchemaInput<{ a: string }> = {
            a: {
                validator: createValidator(z.string()),
                description: '',
                resolve: ({ get }) => get('missing') as string,
            },
        };

        expect(() => resolveSchemaData(schema, {})).toThrow(OptionsError);
        expect(() => resolveSchemaData(schema, {})).toThrow(new OptionsError(
            'The config key "missing" is not declared in this schema, so a resolver cannot read it.',
        ));
    });

    it('should refuse resolvers reading each other in a cycle', () => {
        const schema : SchemaInput<{ a: string, b: string }> = {
            a: {
                validator: createValidator(z.string()),
                description: '',
                resolve: ({ get }) => get('b') as string,
            },
            b: {
                validator: createValidator(z.string()),
                description: '',
                resolve: ({ get }) => get('a') as string,
            },
        };

        expect(() => resolveSchemaData(schema, {})).toThrow(OptionsError);
        expect(() => resolveSchemaData(schema, {})).toThrow('"a" -> "b" -> "a"');
    });

    it('should refuse two keys claiming one JSON Schema location with an OptionsError', () => {
        const schema : SchemaInput<{ server: string, port: number }> = {
            server: {
                validator: createValidator(z.string()),
                description: '',
                path: 'server',
            },
            port: {
                validator: createValidator(z.number()),
                description: '',
                path: 'server.core.port',
            },
        };

        expect(() => buildSchemaJSONSchema(schema, { title: 'app' })).toThrow(OptionsError);
    });
});

describe('buildSchemaJSONSchema (validup)', () => {
    it('should describe a validator that cannot describe itself as any value', () => {
        const schema : SchemaInput<{
            fn: string,
            plain: string,
            broken: string
        }> = {
            fn: { validator: (ctx) => ctx.value as string, description: 'A function.' },
            plain: { validator: { run: (ctx) => ctx.value as string }, description: 'A descriptor.' },
            broken: {
                validator: {
                    run: (ctx) => ctx.value as string,
                    describe: () => {
                        throw new Error('not describable');
                    },
                },
                description: 'A broken descriptor.',
            },
        };

        const properties = buildSchemaJSONSchema(schema, { title: 'app' }).properties as Record<string, any>;

        expect(properties.fn).toEqual({ description: 'A function.' });
        expect(properties.plain).toEqual({ description: 'A descriptor.' });
        expect(properties.broken).toEqual({ description: 'A broken descriptor.' });
    });

    it('should not carry a nested $schema keyword', () => {
        const properties = buildSchemaJSONSchema(SCHEMA, { title: 'app' }).properties as Record<string, any>;

        expect(properties.publicUrl).not.toHaveProperty('$schema');
    });

    it('should annotate the variable under the given key', () => {
        const properties = buildSchemaJSONSchema(SCHEMA, { title: 'app', envKey: 'x-app-env' })
            .properties as Record<string, any>;

        expect(properties.host['x-app-env']).toEqual('HOST');
        expect(properties.host).not.toHaveProperty('x-env');
    });

    it('should hoist $defs into the document root', () => {
        const host = { type: 'string', format: 'hostname' };
        const schema : SchemaInput<{ a: string, b: string }> = {
            a: {
                validator: describedAs({ $ref: '#/$defs/Host', $defs: { Host: host } }),
                description: '',
                path: 'server.a',
            },
            b: { validator: describedAs({ $ref: '#/$defs/Host', $defs: { Host: { ...host } } }), description: '' },
        };

        const document = buildSchemaJSONSchema(schema, { title: 'app' });
        const properties = document.properties as Record<string, any>;

        expect(document.$defs).toEqual({ Host: host });
        expect(properties.server.properties.a).toEqual({ $ref: '#/$defs/Host', description: '' });
        expect(properties.b).toEqual({ $ref: '#/$defs/Host', description: '' });
    });

    it('should copy a hoisted definition rather than share it', () => {
        const host = { type: 'string', examples: ['localhost'] };

        // `a` carries no default, so it is listed as a derived key
        const schema = defineSchema<{ a: unknown }, 'a'>({ a: { validator: describedAs({ $ref: '#/$defs/Host', $defs: { Host: host } }), description: '' } });
        const document = buildSchemaJSONSchema(schema, { title: 'app' }) as { $defs: { Host: typeof host } };

        expect(document.$defs.Host).toEqual(host);
        expect(document.$defs.Host).not.toBe(host);
        expect(document.$defs.Host.examples).not.toBe(host.examples);
    });

    it('should emit no $defs when nothing defines one', () => {
        expect(buildSchemaJSONSchema(SCHEMA, { title: 'app' })).not.toHaveProperty('$defs');
    });

    it('should refuse two definitions of one name that disagree', () => {
        const schema : SchemaInput<{ a: string, b: string }> = {
            a: { validator: describedAs({ $defs: { Host: { type: 'string' } } }), description: '' },
            b: { validator: describedAs({ $defs: { Host: { type: 'number' } } }), description: '' },
        };

        const error = catchError(() => buildSchemaJSONSchema(schema, { title: 'app' }));

        expect(error).toBeInstanceOf(OptionsError);
        expect((error as OptionsError).message).toContain('"Host"');
    });
});

describe('isSchemaEntryInput', () => {
    it('should recognize an entry by its validator and description', () => {
        expect(isSchemaEntryInput({ validator: createValidator(z.string()), description: '' })).toEqual(true);
        expect(isSchemaEntryInput({ validator: defineValidator({ run: (ctx) => ctx.value }), description: '' })).toEqual(true);
        expect(isSchemaEntryInput({ validator: (ctx: { value: unknown }) => ctx.value, description: '' })).toEqual(true);
    });

    it('should refuse an object without a validator or a description', () => {
        expect(isSchemaEntryInput({ validator: createValidator(z.string()) })).toEqual(false);
        expect(isSchemaEntryInput({ type: z.string(), description: '' })).toEqual(false);
        expect(isSchemaEntryInput({ validator: { describe: () => ({}) }, description: '' })).toEqual(false);
        // a container is mounted as a section, never declared as one key's validator
        expect(isSchemaEntryInput({ validator: new Container(), description: '' })).toEqual(false);
        expect(isSchemaEntryInput('entry')).toEqual(false);
    });
});

describe('resolveSchemaEnvNames', () => {
    it('should list the variable an entry declares', () => {
        expect(resolveSchemaEnvNames(HOST)).toEqual(['HOST']);
        expect(resolveSchemaEnvNames({ validator: createValidator(z.string()), description: '' })).toEqual([]);
    });
});

describe('document path collisions', () => {
    const text = (extra: Record<string, unknown> = {}) => ({
        validator: createValidator(z.string()),
        description: 'A string.',
        ...extra,
    });

    const passes : [string, (schema: SchemaInput<any>) => unknown][] = [
        ['readSchemaFromFileTree', (schema) => readSchemaFromFileTree({}, schema)],
        ['findUnknownSchemaPaths', (schema) => findUnknownSchemaPaths({}, schema)],
        ['resolveSchemaData', (schema) => resolveSchemaData(schema, {})],
        ['findSchemaRequiredMissing', (schema) => findSchemaRequiredMissing(schema, {}, { source: {} })],
        ['assertSchemaRequired', (schema) => assertSchemaRequired(schema, {}, { source: {} })],
        ['buildSchemaJSONSchema', (schema) => buildSchemaJSONSchema(schema, { title: 'app' })],
    ];

    it.each(passes)('should refuse two keys claiming one path in %s', (_name, pass) => {
        const schema = {
            a: text({ path: 'shared' }),
            b: text({ path: 'shared' }),
        } as unknown as SchemaInput<any>;

        expect(() => pass(schema)).toThrow(new OptionsError(
            'The config keys at "a" and "b" both claim the document path "shared".',
        ));
    });

    it('should refuse colliding keys before reading a document that is not an object', () => {
        const schema = {
            a: text({ path: 'shared' }),
            b: text({ path: 'shared' }),
        } as unknown as SchemaInput<any>;

        expect(() => readSchemaFromFileTree(null, schema)).toThrow(OptionsError);
        expect(() => findUnknownSchemaPaths('x', schema)).toThrow(OptionsError);
    });

    it.each(passes)('should refuse one declared section object placed at two keys in %s', (_name, pass) => {
        const section = defineSchema<{ host: string }>({ host: text() as any }, { pathPrefix: 'db' });

        const schema = { db: section, legacy: section } as unknown as SchemaInput<any>;

        expect(() => pass(schema)).toThrow(new OptionsError(
            'The config keys at "db.host" and "legacy.host" both claim the document path "db.host".',
        ));
    });

    it('should refuse to resolve colliding keys rather than run only one resolver', () => {
        const resolved : string[] = [];

        const schema = {
            a: text({
                path: 'shared',
                resolve: () => {
                    resolved.push('a');

                    return 'a';
                },
            }),
            b: text({
                path: 'shared',
                resolve: () => {
                    resolved.push('b');

                    return 'b';
                },
            }),
        } as unknown as SchemaInput<any>;

        expect(() => resolveSchemaData(schema, {})).toThrow(OptionsError);
        expect(resolved).toEqual([]);
    });

    it('should read one key name in two declared sections from the environment alone', () => {
        type Env = { core: { port: number }, admin: { port: number } };

        const port = (env: string, value: number) => ({
            validator: createValidator(z.number()),
            description: 'A port.',
            default: value,
            env,
            readEnv: readEnvInt,
        });

        const schema = {
            core: defineSchema<{ port: number }>({ port: port('CORE_PORT', 3001) }),
            admin: defineSchema<{ port: number }>({ port: port('ADMIN_PORT', 3002) }),
        } as unknown as SchemaInput<Env>;

        const defaults = buildSchemaDefaults(schema);
        const env = readSchemaFromEnv(schema, createEnvSource({ ADMIN_PORT: '4002' }));
        const merged = mergeSchemaData(schema, defaults, env);

        expect(defaults).toEqual({ core: { port: 3001 }, admin: { port: 3002 } });
        expect(env).toEqual({ core: {}, admin: { port: 4002 } });
        expect(merged).toEqual({ core: { port: 3001 }, admin: { port: 4002 } });

        const container = new Container<Env>();

        expect(() => mountSchema(container, schema)).not.toThrow();
        expect(container.runSync(merged)).toEqual({ core: { port: 3001 }, admin: { port: 4002 } });
    });
});

describe('source hygiene', () => {
    const createSource = (values: Record<string, string>) => new Envix({ read: (key) => values[key] });

    const POLLUTED = '{"__proto__":{"polluted":true},"constructor":1,"ok":2}';

    const JSON_ENTRY = {
        validator: createValidator(z.record(z.string(), z.unknown())),
        description: 'A JSON value.',
        env: 'POLICY',
        readEnv: readEnvJSON,
    };

    it('should strip prototype-reaching keys from an env JSON value in readSchemaFromEnv', () => {
        const schema = { policy: JSON_ENTRY } as SchemaInput<{ policy: Record<string, unknown> }>;

        const data = readSchemaFromEnv(schema, createSource({ POLICY: POLLUTED })) as { policy: Record<string, unknown> };

        expect(Object.keys(data.policy)).toEqual(['ok']);
        expect(Object.getOwnPropertyNames(data.policy)).toEqual(['ok']);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('should strip prototype-reaching keys from a tree in readSchemaFromFileTree', () => {
        const schema = {
            policy: {
                ...JSON_ENTRY, 
                env: undefined, 
                readEnv: undefined, 
            }, 
        } as SchemaInput<{ policy: Record<string, unknown> }>;
        const tree = { policy: JSON.parse(POLLUTED) as Record<string, unknown> };

        const data = readSchemaFromFileTree(tree, schema) as { policy: Record<string, unknown> };

        expect(Object.getOwnPropertyNames(data.policy)).toEqual(['ok']);
        expect(data.policy).not.toBe(tree.policy);
        expect(Object.getOwnPropertyNames(tree.policy)).toContain('__proto__');
    });

    it('should strip prototype-reaching keys from an env JSON value in readSchemaEntryFromEnv', () => {
        const value = readSchemaEntryFromEnv(JSON_ENTRY, createSource({ POLICY: POLLUTED })) as unknown as Record<string, unknown>;

        expect(Object.getOwnPropertyNames(value)).toEqual(['ok']);
    });

    it('should strip prototype-reaching keys from what a custom reader returns', () => {
        const entry = {
            ...JSON_ENTRY,
            readEnv: () => JSON.parse(POLLUTED) as unknown,
        };

        const value = readSchemaEntryFromEnv(entry, createSource({ POLICY: 'x' })) as unknown as Record<string, unknown>;

        expect(Object.getOwnPropertyNames(value)).toEqual(['ok']);
    });

    it('should copy an object default, and an array nested in one, per call', () => {
        const entry = {
            validator: createValidator(z.object({ tags: z.array(z.string()) })),
            description: 'An object default.',
            default: { tags: ['a'] },
        };
        const schema = { policy: entry } as SchemaInput<{ policy: { tags: string[] } }>;

        const first = buildSchemaDefaults(schema) as { policy: { tags: string[] } };
        const second = buildSchemaDefaults(schema) as { policy: { tags: string[] } };

        expect(first.policy).not.toBe(second.policy);
        expect(first.policy).not.toBe(entry.default);
        expect(first.policy.tags).not.toBe(second.policy.tags);
        expect(first.policy.tags).not.toBe(entry.default.tags);

        first.policy.tags.push('b');

        expect(entry.default).toEqual({ tags: ['a'] });
        expect(second.policy).toEqual({ tags: ['a'] });
    });

    it('should carry a class instance, Date or Map in a default or env value through by reference', () => {
        class Client {
            name = 'client';
        }

        const client = new Client();
        const date = new Date(0);
        const map = new Map([['a', 1]]);

        const any = createValidator(z.any());
        const schema = {
            holder: {
                validator: any,
                description: 'Holds non-plain values.',
                default: {
                    client,
                    date,
                    map,
                },
            },
            fromEnv: {
                validator: any,
                description: 'Read by a custom reader.',
                env: 'HOLDER',
                readEnv: () => ({
                    client,
                    date,
                    map,
                }),
            },
        } as SchemaInput<{ holder: unknown, fromEnv: unknown }>;

        const defaults = buildSchemaDefaults(schema) as { holder: Record<string, unknown> };

        expect(defaults.holder.client).toBe(client);
        expect(defaults.holder.date).toBe(date);
        expect(defaults.holder.map).toBe(map);
        expect(map.get('a')).toEqual(1);

        const env = readSchemaFromEnv(schema, createSource({ HOLDER: 'x' })) as { fromEnv: Record<string, unknown> };

        expect(env.fromEnv.client).toBe(client);
        expect(env.fromEnv.date).toBe(date);
        expect(env.fromEnv.map).toBe(map);
    });
});
