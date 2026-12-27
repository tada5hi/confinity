/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Envix, InvalidValueError } from 'envix';
import type { IEnvix } from 'envix';
import fs from 'node:fs';
import os from 'node:os';
import process from 'node:process';
import path from 'node:path';
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import { createValidator } from '@validup/zod';
import { ValidupError } from 'validup';
import { z } from 'zod';
import type {
    ConfigLoadBaseOptions,
    ConfigLoadOptions,
    ConfigLoadSyncOptions,
    ConfigOptions,
    Reader,
    ReaderSync,
} from '../../src';
import {
    Config,
    ConfigError,
    LoadError,
    OptionsError,
    assertSchemaEntryEnv,
    defineConfig,
    defineSchema,
    readConfigFiles,
    readConfigFilesSync,
    readEnvJSON,
    readEnvJSONOrString,
    readSchemaEntryFromEnv,
    readSchemaFromEnv,
    resolveSchemaEnvNames,
    safeReadSchemaFromEnv,
} from '../../src';

const DATA = path.resolve(import.meta.dirname, '..', 'data', 'config');

type App = {
    env: string,
    token: string,
    tags: Record<string, string>,
    server: {
        host: string,
        port: number,
        debug: boolean
    },
    db: {
        user: string,
        password: string
    }
};

const DEFAULTS : App = {
    env: 'development',
    token: undefined as unknown as string,
    tags: {},
    server: {
        host: '0.0.0.0',
        port: 3000,
        debug: false,
    },
    db: {
        user: '',
        password: '',
    },
};

/**
 * A fresh declaration per call, so no test sees a schema another one built
 * a config from.
 */
function createConfig(options: Omit<ConfigOptions<App>, 'schema'> = {}) {
    return defineConfig<App, 'token'>({
        schema: {
            env: {
                validator: createValidator(z.enum(['development', 'production'])),
                description: 'The runtime environment.',
                default: 'development',
                env: 'NODE_ENV',
            },
            token: {
                validator: createValidator(z.string().min(8)),
                description: 'The token signing secret.',
                env: 'TOKEN',
                envFile: true,
                required: { condition: ({ get }) => get('env') === 'production' },
            },
            tags: {
                validator: createValidator(z.record(z.string(), z.string())),
                description: 'Free-form labels.',
                default: () => ({}),
                env: 'TAGS',
                readEnv: readEnvJSON,
            },
            server: defineSchema<App['server']>({
                host: {
                    validator: createValidator(z.string()),
                    description: 'The address to bind.',
                    default: '0.0.0.0',
                    env: 'HOST',
                },
                port: {
                    validator: createValidator(z.number().int().min(1)),
                    description: 'The port to listen on.',
                    default: 3000,
                    env: 'PORT',
                },
                debug: {
                    validator: createValidator(z.boolean()),
                    description: 'Verbose logging.',
                    default: false,
                    env: 'DEBUG',
                },
            }, { pathPrefix: 'server' }),
            db: defineSchema<App['db']>({
                user: {
                    validator: createValidator(z.string()),
                    description: 'The database user.',
                    default: '',
                    env: 'DB_USER',
                },
                password: {
                    validator: createValidator(z.string()),
                    description: 'The database password.',
                    default: '',
                    env: 'DB_PASSWORD',
                    envFile: true,
                },
            }, { pathPrefix: 'db' }),
        },
        groups: [['db.user', 'db.password']],
        ...options, 
    });
}

function catchSync(fn: () => unknown) : unknown {
    try {
        fn();
    } catch (error) {
        return error;
    }

    return undefined;
}

/**
 * What `loadBoth` and `failBoth` pass on: `read` to `load`, `readSync` as
 * `read` to `loadSync`. `cwd` is the fixture directory unless given.
 */
type BothOptions<T> = ConfigLoadBaseOptions<T> & {
    read?: Reader,
    readSync?: ReaderSync
};

function splitBoth<T>(options: BothOptions<T>) : [ConfigLoadOptions<T>, ConfigLoadSyncOptions<T>] {
    const {
        read,
        readSync,
        ...base
    } = options;
    const shared = { cwd: DATA, ...base };

    return [{ ...shared, read }, { ...shared, read: readSync }];
}

/**
 * Both twins, so every behaviour is pinned for `load` and `loadSync` alike.
 */
async function loadBoth<T = App>(config: Config<T>, options: BothOptions<NoInfer<T>> = {}) {
    const [asyncOptions, syncOptions] = splitBoth(options);
    const sync = config.loadSync(syncOptions);
    const async = await config.load(asyncOptions);

    expect(async).toEqual(sync);

    return async;
}

async function failBoth<T = App>(config: Config<T>, options: BothOptions<T> = {}) : Promise<ConfigError> {
    const [asyncOptions, syncOptions] = splitBoth(options);
    let sync : unknown;

    try {
        config.loadSync(syncOptions);
    } catch (error) {
        sync = error;
    }

    const async = await config.load(asyncOptions).catch((error: unknown) => error);

    expect(sync).toBeInstanceOf(ConfigError);
    expect(async).toBeInstanceOf(ConfigError);
    expect((async as ConfigError).issues).toEqual((sync as ConfigError).issues);
    expect((async as ConfigError).message).toEqual((sync as ConfigError).message);

    return async as ConfigError;
}

describe('defineConfig', () => {
    it('should declare the root schema itself', () => {
        const config = createConfig();

        expect(config).toBeInstanceOf(Config);
        expect(Object.keys(config.schema)).toEqual(['env', 'token', 'tags', 'server', 'db']);
    });

    it('should load defaults alone', async () => {
        const result = await loadBoth(createConfig(), { env: {} });

        expect(result).toEqual({
            data: DEFAULTS,
            files: [],
            unknownKeys: [],
        });
    });

    it('should not touch the filesystem without files', async () => {
        const access = vi.spyOn(fs.promises, 'access');
        const exists = vi.spyOn(fs, 'accessSync');
        const readFile = vi.spyOn(fs, 'readFileSync');

        try {
            await loadBoth(createConfig(), { env: { PORT: '8080' } });

            expect(access).not.toHaveBeenCalled();
            expect(exists).not.toHaveBeenCalled();
            expect(readFile).not.toHaveBeenCalled();
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('should read the process environment by default', async () => {
        vi.stubEnv('PORT', '8181');
        vi.stubEnv('NODE_ENV', 'development');
        vi.stubEnv('TOKEN', undefined);

        try {
            const result = await loadBoth(createConfig());

            expect(result.data.server.port).toEqual(8181);
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it('should read from an Envix instance', async () => {
        const env = new Envix({ read: (key) => (key === 'HOST' ? 'envix.example' : undefined) });

        const result = await loadBoth(createConfig(), { env });

        expect(result.data.server.host).toEqual('envix.example');
    });

    it('should infer the env reader from the validator', async () => {
        const result = await loadBoth(createConfig(), {
            env: {
                HOST: 'env.example',
                PORT: '8080',
                DEBUG: 'yes',
                TAGS: '{"tier":"gold"}',
            },
        });

        expect(result.data.server).toEqual({
            host: 'env.example',
            port: 8080,
            debug: true,
        });
        expect(result.data.tags).toEqual({ tier: 'gold' });
    });

    it('should not read an inherited key of a plain env record', async () => {
        const env = Object.create({ PORT: '8080' }) as Record<string, string>;

        const result = await loadBoth(createConfig(), { env });

        expect(result.data.server.port).toEqual(3000);
    });
});

describe('precedence', () => {
    it('should layer defaults, file, env and overrides', async () => {
        const config = createConfig();

        const file = await loadBoth(config, { env: {}, files: 'base.yml' });

        expect(file.data.server).toEqual({
            host: 'base.example',
            port: 4000,
            debug: false,
        });

        const env = await loadBoth(config, { env: { PORT: '8080' }, files: 'base.yml' });

        expect(env.data.server).toEqual({
            host: 'base.example',
            port: 8080,
            debug: false,
        });

        const overrides = await loadBoth(config, {
            env: { PORT: '8080' },
            files: 'base.yml',
            overrides: { server: { port: 9090 } },
        });

        expect(overrides.data.server).toEqual({
            host: 'base.example',
            port: 9090,
            debug: false,
        });
    });

    it('should layer files in the order given', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: ['base.yml', 'local.json'] });

        expect(result.data.server).toEqual({
            host: 'base.example',
            port: 5000,
            debug: false,
        });
        expect(result.files).toEqual([
            path.join(DATA, 'base.yml'),
            path.join(DATA, 'local.json'),
        ]);

        const reversed = await loadBoth(createConfig(), { env: {}, files: ['local.json', 'base.yml'] });

        expect(reversed.data.server.port).toEqual(4000);
    });
});

describe('files', () => {
    it('should skip a file that does not exist', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: ['missing.yml', 'base.yml'] });

        expect(result.files).toEqual([path.join(DATA, 'base.yml')]);
        expect(result.data.server.port).toEqual(4000);
    });

    it('should resolve against cwd, leave absolutes alone and read a file once', async () => {
        const absolute = path.join(DATA, 'base.yml');

        const result = await loadBoth(createConfig(), { env: {}, files: [absolute, 'base.yml', './base.yml'] });

        expect(result.files).toEqual([absolute]);
    });

    it('should throw a LoadError naming an unparseable file', async () => {
        const config = createConfig();
        const options = {
            env: {},
            cwd: DATA,
            files: ['base.yml', 'broken.json'],
        };
        const file = path.join(DATA, 'broken.json');

        const error = await config.load(options).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(LoadError);
        expect((error as LoadError).path).toEqual(file);
        expect((error as LoadError).cause).toBeInstanceOf(Error);

        let sync : unknown;

        try {
            config.loadSync(options);
        } catch (e) {
            sync = e;
        }

        expect(sync).toBeInstanceOf(LoadError);
        expect((sync as LoadError).path).toEqual(file);
    });

    it('should read a .conf file', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: 'app.conf' });

        expect(result.data.server.host).toEqual('conf.example');
        expect(result.data.db).toEqual({ user: 'conf-user', password: 'conf-password' });
    });

    it('should unwrap the default export of a module', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: 'module.mjs' });

        expect(result.data.server.host).toEqual('module.example');
        expect(result.files).toEqual([path.join(DATA, 'module.mjs')]);
    });

    it('should skip a document that is not an object', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: ['scalar.yml', 'base.yml'] });

        expect(result.files).toEqual([path.join(DATA, 'base.yml')]);
    });

    it('should strip prototype keys', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: 'proto.json' });

        expect(result.data.server.host).toEqual('proto.example');
        expect(result.data.tags).toEqual({ kept: 'yes' });
        expect(Object.hasOwn(result.data.tags, '__proto__')).toBe(false);
        expect(result.unknownKeys).toEqual([]);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('should strip prototype keys from the environment and the overrides', () => {
        type Labels = { fromEnv: Record<string, string>, fromCode: Record<string, string> };

        const entry = {
            validator: (ctx: { value: unknown }) => ctx.value as Record<string, string>,
            description: 'Labels.',
            default: () => ({}),
        };

        const config = defineConfig<Labels>({
            schema: {
                fromEnv: {
                    ...entry,
                    env: 'LABELS',
                    readEnv: readEnvJSON,
                },
                fromCode: entry,
            }, 
        });

        const document = '{"__proto__":{"polluted":"yes"},"kept":"yes"}';

        const { data } = config.loadSync({
            env: { LABELS: document },
            overrides: { fromCode: JSON.parse(document) },
        });

        expect(data).toEqual({ fromEnv: { kept: 'yes' }, fromCode: { kept: 'yes' } });
        expect(Object.getPrototypeOf(data.fromEnv)).toBe(Object.prototype);
        expect(Object.getPrototypeOf(data.fromCode)).toBe(Object.prototype);
    });

    it('should report unknown keys across files once, in first-seen order', async () => {
        const result = await loadBoth(createConfig(), { env: {}, files: ['base.yml', 'local.json'] });

        expect(result.unknownKeys).toEqual(['server.legacyPort', 'legacy', 'retired']);
    });

    it('should parse through injected readers', async () => {
        const seen : string[] = [];

        const result = await loadBoth(createConfig(), {
            env: {},
            files: 'base.yml',
            read: async (filePath) => {
                seen.push(`async:${filePath}`);

                return { server: { port: 7000 } };
            },
            readSync: (filePath) => {
                seen.push(`sync:${filePath}`);

                return { server: { port: 7000 } };
            },
        });

        expect(result.data.server.port).toEqual(7000);
        expect(seen).toEqual([
            `sync:${path.join(DATA, 'base.yml')}`,
            `async:${path.join(DATA, 'base.yml')}`,
        ]);
    });
});

describe('declaration snapshots', () => {
    it('should refuse a key that contains a dot', () => {
        expect(() => defineConfig<Record<string, string>>({
            schema: {
                'a.b': {
                    validator: createValidator(z.string()),
                    description: 'A dotted key.',
                    default: '',
                },
            }, 
        })).toThrow(OptionsError);
    });

    it('should refuse a required that is neither true nor { condition }', () => {
        expect(() => defineConfig<{ token: string | undefined }, 'token'>({
            schema: {
                token: {
                    validator: createValidator(z.string().optional()),
                    description: 'A token.',
                    required: { when: () => true } as unknown as true,
                },
            },
        })).toThrow('"token": "required" is true or { condition: (ctx) => boolean }.');
    });

    it('should not follow a later change of an entry it was given', async () => {
        const name = {
            validator: createValidator(z.string()),
            description: 'A name.',
            default: 'declared',
        };
        const config = defineConfig<{ name: string }>({ schema: { name } });

        name.default = 'changed';

        expect((await loadBoth(config, { env: {} })).data.name).toEqual('declared');
    });

    it('should report a literal dotted document key as unknown', async () => {
        const result = await loadBoth(createConfig(), {
            env: {},
            files: 'base.yml',
            read: async () => ({ 'server.port': 9 }),
            readSync: () => ({ 'server.port': 9 }),
        });

        expect(result.unknownKeys).toEqual(['server.port']);
        expect(result.data.server.port).toEqual(DEFAULTS.server.port);
    });

    it('should export a JSON Schema that shares nothing with a validator description', () => {
        const description = {
            type: 'array',
            items: { $ref: '#/$defs/__proto__' },
            $defs: JSON.parse('{"__proto__":{"type":"string"}}') as Record<string, unknown>,
        };
        const config = defineConfig<{ list: string[] }>({
            schema: {
                list: {
                    validator: { run: (ctx) => ctx.value as string[], describe: () => description },
                    description: 'A list.',
                    default: [],
                },
            }, 
        });

        const document = config.toJSONSchema({ title: 'List' }) as {
            $defs: Record<string, unknown>,
            properties: { list: { items: Record<string, unknown> } }
        };

        expect(Object.hasOwn(document.$defs, '__proto__')).toBe(true);

        document.properties.list.items.changed = true;

        expect(description.items).toEqual({ $ref: '#/$defs/__proto__' });
    });
});

describe('unknown options', () => {
    it('should refuse a schema given in place of the options object', () => {
        const schema = {
            name: {
                validator: createValidator(z.string()),
                description: 'A name.',
                default: '',
            },
        };

        expect(() => new Config(schema as unknown as ConfigOptions<{ name: string }>)).toThrow(new OptionsError(
            'defineConfig takes one object holding the "schema" (and optionally "groups" and "rejectEmpty").',
        ));
        expect(() => new Config(undefined as unknown as ConfigOptions<{ name: string }>)).toThrow(OptionsError);
    });

    it('should refuse an option the declaration or a load does not know', async () => {
        const options = { files: 'base.yml' } as Omit<ConfigOptions<App>, 'schema'>;

        expect(() => createConfig(options)).toThrow(new OptionsError(
            '"files" is not an option of defineConfig; it accepts "schema", "groups", "rejectEmpty".',
        ));

        const config = createConfig();
        const load = { readSync: () => ({}) } as ConfigLoadBaseOptions<App>;

        expect(() => config.loadSync(load)).toThrow(OptionsError);
        await expect(config.load(load)).rejects.toThrow(OptionsError);
    });
});

describe('load defaults', () => {
    it('should resolve against process.cwd() and accept any IEnvix', async () => {
        const config = createConfig();
        const file = path.relative(process.cwd(), path.join(DATA, 'base.yml'));
        const env = { read: (key?: string) => (key === 'PORT' ? '6001' : undefined) } as unknown as IEnvix;

        const sync = config.loadSync({ env, files: file });
        const result = await config.load({ env, files: file });

        expect(result).toEqual(sync);
        expect(result.files).toEqual([path.join(DATA, 'base.yml')]);
        expect(result.data.server.port).toEqual(6001);
    });

    it('should wrap a rejecting or throwing async reader in a LoadError', async () => {
        const config = createConfig();
        const file = path.join(DATA, 'base.yml');

        const rejected = await config.load({
            env: {}, 
            files: file, 
            read: () => Promise.reject(new Error('rejected')), 
        })
            .catch((error: unknown) => error);
        const thrown = await config.load({
            env: {},
            files: file,
            read: () => {
                throw new Error('thrown');
            },
        }).catch((error: unknown) => error);

        expect(rejected).toBeInstanceOf(LoadError);
        expect((rejected as LoadError).path).toEqual(file);
        expect(thrown).toBeInstanceOf(LoadError);
    });
});

describe('files and cwd per load', () => {
    it('should read only the files given to the load', async () => {
        const config = createConfig();

        const result = await loadBoth(config, { env: {}, files: 'local.json' });

        expect(result.files).toEqual([path.join(DATA, 'local.json')]);

        const none = await loadBoth(config, { env: {} });

        expect(none.files).toEqual([]);
        expect(none.data.server.port).toEqual(DEFAULTS.server.port);
    });

    it('should resolve relative files and *_FILE secrets against the cwd of the load', async () => {
        const config = createConfig();
        const options = { env: { TOKEN_FILE: 'secret.txt' }, files: 'base.yml' };

        const result = await config.load({ ...options, cwd: DATA });
        const sync = config.loadSync({ ...options, cwd: DATA });

        expect(sync).toEqual(result);
        expect(result.files).toEqual([path.join(DATA, 'base.yml')]);
        expect(result.data.server.port).toEqual(4000);
        expect(result.data.token).toEqual('file-secret-value');

        const error = await failBoth(createConfig(), { ...options, cwd: os.tmpdir() });

        expect(error.issues).toEqual([
            {
                path: 'token',
                env: 'TOKEN',
                code: 'env',
                message: `The file "${path.join(os.tmpdir(), 'secret.txt')}" named by the environment variable TOKEN_FILE could not be read.`,
            },
        ]);
    });
});

describe('readConfigFiles', () => {
    it('should answer the whole document of every existing file, in order', async () => {
        const files = ['missing.yml', 'base.yml', 'scalar.yml', 'module.mjs', 'base.yml'];

        const sync = readConfigFilesSync(files, { cwd: DATA });
        const documents = await readConfigFiles(files, { cwd: DATA });

        expect(documents).toEqual(sync);
        expect(documents.map((document) => document.file)).toEqual([
            path.join(DATA, 'base.yml'),
            path.join(DATA, 'module.mjs'),
        ]);
        expect(documents[0]?.data.server).toMatchObject({ port: 4000 });
        expect(Object.keys(documents[1]?.data ?? {})).not.toContain('default');
    });

    it('should accept one file and a custom reader', async () => {
        const file = path.join(DATA, 'base.yml');

        expect(readConfigFilesSync('base.yml', { cwd: DATA, read: () => ({ a: 1 }) }))
            .toEqual([{ file, data: { a: 1 } }]);
        await expect(readConfigFiles('base.yml', { cwd: DATA, read: async () => ({ a: 1 }) }))
            .resolves.toEqual([{ file, data: { a: 1 } }]);
    });

    it('should strip prototype-reaching keys and throw a LoadError for a broken file', async () => {
        const [document] = readConfigFilesSync('proto.json', { cwd: DATA });

        expect(Object.hasOwn(document?.data ?? {}, '__proto__')).toBe(false);

        expect(() => readConfigFilesSync('broken.json', { cwd: DATA })).toThrow(LoadError);
        await expect(readConfigFiles('broken.json', { cwd: DATA })).rejects.toThrow(LoadError);
    });
});

describe('combined error', () => {
    it('should collect every kind of issue in one throw, without a value', async () => {
        const error = await failBoth(createConfig(), {
            env: {
                NODE_ENV: 'production',
                PORT: 'SECRET-port',
                DB_USER: 'SECRET-user',
                TAGS: 'SECRET-not-json',
            },
            overrides: { server: { debug: 'SECRET-debug' as unknown as boolean } },
        });

        expect(error.issues).toEqual([
            {
                path: 'tags',
                env: 'TAGS',
                code: 'env',
                message: 'The environment variable TAGS must be a JSON document.',
            },
            {
                path: 'server.port',
                env: 'PORT',
                code: 'env',
                message: 'The environment variable PORT must be an integer.',
            },
            {
                path: 'server.debug',
                env: 'DEBUG',
                code: 'invalid',
                message: 'is invalid (value_invalid).',
            },
            {
                path: 'token',
                env: 'TOKEN',
                code: 'required',
                message: 'is required but not set.',
            },
            {
                path: 'db.password',
                env: 'DB_PASSWORD',
                code: 'group',
                message: 'must be set together with "db.user".',
            },
        ]);

        expect(error.message).toEqual([
            'The configuration is invalid:',
            '- TAGS / "tags": The environment variable TAGS must be a JSON document.',
            '- PORT / "server.port": The environment variable PORT must be an integer.',
            '- DEBUG / "server.debug": is invalid (value_invalid).',
            '- TOKEN / "token": is required but not set.',
            '- DB_PASSWORD / "db.password": must be set together with "db.user".',
        ].join('\n'));

        expect(error.message).not.toContain('SECRET');
        expect(JSON.stringify(error.issues)).not.toContain('SECRET');
        expect(error.cause).toBeUndefined();
    });

    it('should not repeat a validator message that embeds the value', async () => {
        const config = defineConfig<{ payload: string }>({
            schema: {
                payload: {
                // JSON.parse quotes what it could not parse
                    validator: (ctx) => JSON.parse(ctx.value as string) as string,
                    description: 'A JSON payload.',
                    default: '""',
                },
            }, 
        });

        const error = await config.load({ env: {}, overrides: { payload: 'SECRET-payload' } })
            .catch((e: unknown) => e) as ConfigError;

        expect(error).toBeInstanceOf(ConfigError);
        expect(error.issues).toEqual([
            {
                path: 'payload',
                code: 'invalid',
                message: 'is invalid (value_invalid).',
            },
        ]);
        expect(error.message).toEqual('The configuration is invalid:\n- "payload": is invalid (value_invalid).');
    });

    it('should not repeat what a custom env reader threw', async () => {
        const config = defineConfig<{ payload: string }>({
            schema: {
                payload: {
                    validator: createValidator(z.string()),
                    description: 'A payload.',
                    default: '',
                    env: 'PAYLOAD',
                    readEnv: (raw) => {
                        throw new Error(`can not read ${raw}`);
                    },
                },
            }, 
        });

        const error = await failBoth(config, { env: { PAYLOAD: 'SECRET-payload' } });

        expect(error.message).not.toContain('SECRET');
        expect(error.issues).toEqual([
            {
                path: 'payload',
                env: 'PAYLOAD',
                code: 'env',
                message: 'The environment variable PAYLOAD could not be read.',
            },
        ]);
    });

    it('should address an issue inside an object value by its document path', async () => {
        type Nested = { section: { connection: { host: string } } };

        const config = defineConfig<Nested>({
            schema: {
                section: defineSchema<Nested['section']>({
                    connection: {
                        validator: createValidator(z.object({ host: z.string() })),
                        description: 'A connection.',
                        default: { host: 'localhost' },
                        path: 'database.connection',
                        env: 'CONNECTION',
                        readEnv: readEnvJSON,
                    },
                }),
            }, 
        });

        const error = await config.load({ env: { CONNECTION: '{"host":5}' } })
            .catch((e: unknown) => e) as ConfigError;

        expect(error.issues).toEqual([
            {
                path: 'database.connection.host',
                env: 'CONNECTION',
                code: 'invalid',
                message: 'is invalid (value_invalid).',
            },
        ]);
    });

    it('should report a failure that carries no leaf issue', async () => {
        const group = defineConfig<{ name: string }>({
            schema: {
                name: {
                    validator: () => {
                        throw new ValidupError([{
                            type: 'group',
                            path: [],
                            message: 'SECRET',
                            issues: [],
                        }]);
                    },
                    description: 'A name.',
                    default: '',
                },
            }, 
        });

        expect(() => group.loadSync({ env: {} })).toThrow(new ConfigError([
            {
                path: 'name',
                code: 'invalid',
                message: 'is invalid.',
            },
        ]));

        const empty = defineConfig<{ name: string }>({
            schema: {
                name: {
                    validator: () => {
                        throw new ValidupError([]);
                    },
                    description: 'A name.',
                    default: '',
                },
            }, 
        });

        expect(() => empty.loadSync({ env: {} })).toThrow(new ConfigError([
            {
                path: '',
                code: 'invalid',
                message: 'is invalid.',
            },
        ]));
    });

    it('should let a resolver throw as is', async () => {
        const failure = new Error('resolver');

        const config = defineConfig<{ name: string }>({
            schema: {
                name: {
                    validator: createValidator(z.string()),
                    description: 'A name.',
                    default: '',
                    resolve: () => {
                        throw failure;
                    },
                },
            }, 
        });

        await expect(config.load({ env: {} })).rejects.toBe(failure);
        expect(() => config.loadSync({ env: {} })).toThrow(failure);
    });

    it('should resolve a valid document', async () => {
        const config = defineConfig<{ host: string, url: string }, 'url'>({
            schema: {
                host: {
                    validator: createValidator(z.string()),
                    description: 'A host.',
                    default: 'localhost',
                    env: 'HOST',
                },
                url: {
                    validator: createValidator(z.string()),
                    description: 'A url.',
                    resolve: ({ value, get }) => value ?? `http://${get('host') as string}`,
                },
            }, 
        });

        expect((await loadBoth(config, { env: { HOST: 'example' } })).data).toEqual({
            host: 'example',
            url: 'http://example',
        });
    });
});

describe('required', () => {
    it('should not require a key whose `condition` is false', async () => {
        const result = await loadBoth(createConfig(), { env: { NODE_ENV: 'development' } });

        expect(result.data.token).toBeUndefined();
    });

    it('should require a key whose `condition` is true', async () => {
        const error = await failBoth(createConfig(), { env: { NODE_ENV: 'production' } });

        expect(error.issues).toEqual([
            {
                path: 'token',
                env: 'TOKEN',
                code: 'required',
                message: 'is required but not set.',
            },
        ]);
    });

    it('should accept a required key from env, a file or the overrides', async () => {
        const fromEnv = await loadBoth(createConfig(), { env: { NODE_ENV: 'production', TOKEN: 'env-token-value' } });

        expect(fromEnv.data.token).toEqual('env-token-value');

        const fromFile = await loadBoth(createConfig(), { env: { NODE_ENV: 'production' }, files: 'token.json' });

        expect(fromFile.data.token).toEqual('file-token-value');

        const fromOverrides = await loadBoth(createConfig(), {
            env: { NODE_ENV: 'production' },
            overrides: { token: 'override-token-value' },
        });

        expect(fromOverrides.data.token).toEqual('override-token-value');
    });

    it('should not call a set but unreadable variable unset', async () => {
        const config = defineConfig<{ port: number }, 'port'>({
            schema: {
                port: {
                    validator: createValidator(z.number()),
                    description: 'A port.',
                    env: 'PORT',
                    required: true,
                },
            },
            groups: [], 
        });

        const error = await failBoth(config, { env: { PORT: 'abc' } });

        expect(error.issues.map((issue) => issue.code)).toEqual(['env']);
    });
});

describe('a throwing `condition`', () => {
    const failure = new Error('when');

    const config = defineConfig<{ mode: string, token: string }, 'token'>({
        schema: {
            mode: {
                validator: createValidator(z.enum(['a', 'b'])),
                description: 'A mode.',
                default: 'a',
                env: 'MODE',
            },
            token: {
                validator: createValidator(z.string()),
                description: 'A token.',
                required: {
                    condition: () => {
                        throw failure;
                    },
                },
            },
        }, 
    });

    it('should propagate over a valid document', () => {
        expect(() => config.loadSync({ env: {} })).toThrow(failure);
    });

    it('should not replace the issues of a document validation refused', async () => {
        const error = await failBoth(config, { env: { MODE: 'c' } });

        expect(error).toBeInstanceOf(ConfigError);
        expect(error.issues.map((issue) => issue.path)).toEqual(['mode']);
    });

    it('should keep every other missing key when a `condition` throws over a refused document', async () => {
        const mixed = defineConfig<{
            mode: string,
            token: string,
            secret: string
        }, 'token' | 'secret'>({
            schema: {
                mode: {
                    validator: createValidator(z.enum(['a', 'b'])),
                    description: 'A mode.',
                    default: 'a',
                    env: 'MODE',
                },
                token: {
                    validator: createValidator(z.string()),
                    description: 'A token.',
                    required: {
                        condition: () => {
                            throw failure;
                        },
                    },
                },
                secret: {
                    validator: createValidator(z.string()),
                    description: 'A secret.',
                    env: 'SECRET',
                    required: true,
                },
            }, 
        });

        const error = await failBoth(mixed, { env: { MODE: 'c' } });

        expect(error.issues.map((issue) => [issue.path, issue.code])).toEqual([
            ['mode', 'invalid'],
            ['secret', 'required'],
        ]);
    });

    it('should propagate when only a variable could not be read', async () => {
        const withPort = defineConfig<{ port: number, token: string }, 'token'>({
            schema: {
                port: {
                    validator: createValidator(z.number()),
                    description: 'A port.',
                    default: 1,
                    env: 'PORT',
                },
                token: {
                    validator: createValidator(z.string()),
                    description: 'A token.',
                    required: {
                        condition: () => {
                            throw failure;
                        },
                    },
                },
            }, 
        });

        // the unreadable PORT leaves a document that validates
        expect(() => withPort.loadSync({ env: { PORT: 'abc' } })).toThrow(failure);
        await expect(withPort.load({ env: { PORT: 'abc' } })).rejects.toThrow(failure);
    });
});

describe('groups', () => {
    it('should accept a group with every key set', async () => {
        const result = await loadBoth(createConfig(), { env: { DB_USER: 'admin', DB_PASSWORD: 'start123' } });

        expect(result.data.db).toEqual({ user: 'admin', password: 'start123' });
    });

    it('should accept a group with no key set', async () => {
        const result = await loadBoth(createConfig(), { env: {} });

        expect(result.data.db).toEqual({ user: '', password: '' });
    });

    it('should accept a group supplied across sources', async () => {
        const result = await loadBoth(createConfig(), {
            env: {},
            files: 'app.conf',
            overrides: { db: { password: 'override' } },
        });

        expect(result.data.db).toEqual({ user: 'conf-user', password: 'override' });
    });

    it('should report every missing key of a partial group', async () => {
        type Mail = {
            host: string,
            user: string,
            password: string
        };

        const entry = (env: string) => ({
            validator: createValidator(z.string()),
            description: 'A mail setting.',
            default: '',
            env,
        });

        const config = defineConfig<Mail>({
            schema: {
                host: entry('MAIL_HOST'),
                user: entry('MAIL_USER'),
                password: entry('MAIL_PASSWORD'),
            },
            groups: [['host', 'user', 'password']], 
        });

        const error = await failBoth(config, { env: { MAIL_USER: 'admin' } });

        expect(error.issues).toEqual([
            {
                path: 'host',
                env: 'MAIL_HOST',
                code: 'group',
                message: 'must be set together with "user", "password".',
            },
            {
                path: 'password',
                env: 'MAIL_PASSWORD',
                code: 'group',
                message: 'must be set together with "host", "user".',
            },
        ]);
    });

    it('should not call a set but unreadable key of a group unset', async () => {
        const error = await failBoth(createConfig(), { env: { DB_USER: 'admin', DB_PASSWORD_FILE: 'missing.txt' } });

        expect(error.issues.map((issue) => [issue.path, issue.code])).toEqual([['db.password', 'env']]);
    });

    it('should not count a default as set', async () => {
        const error = await failBoth(createConfig(), { env: { DB_PASSWORD: 'start123' } });

        expect(error.issues).toEqual([
            {
                path: 'db.user',
                env: 'DB_USER',
                code: 'group',
                message: 'must be set together with "db.password".',
            },
        ]);
    });
});

describe('*_FILE', () => {
    it('should read the value from the file the variable names', async () => {
        const result = await loadBoth(createConfig(), {
            env: {
                TOKEN_FILE: 'secret.txt',
                DB_USER: 'admin',
                DB_PASSWORD_FILE: path.join(DATA, 'secret-crlf.txt'),
            },
        });

        // one trailing line break is removed, \n and \r\n alike
        expect(result.data.token).toEqual('file-secret-value');
        expect(result.data.db.password).toEqual('crlf-secret-value');
    });

    it('should count a value read from a file as supplied', async () => {
        const result = await loadBoth(createConfig(), {
            env: {
                NODE_ENV: 'production',
                TOKEN_FILE: 'secret.txt',
            },
        });

        expect(result.data.token).toEqual('file-secret-value');
    });

    it('should ignore a blank *_FILE variable', async () => {
        const result = await loadBoth(createConfig(), { env: { TOKEN: 'direct-token-value', TOKEN_FILE: ' ' } });

        expect(result.data.token).toEqual('direct-token-value');
    });

    it('should not read *_FILE for an entry without envFile', async () => {
        const result = await loadBoth(createConfig(), { env: { HOST_FILE: 'secret.txt' } });

        expect(result.data.server.host).toEqual('0.0.0.0');
    });

    it('should report both variables being set', async () => {
        const error = await failBoth(createConfig(), { env: { TOKEN: 'SECRET-token-value', TOKEN_FILE: 'secret.txt' } });

        expect(error.message).not.toContain('SECRET');

        expect(error.issues).toEqual([
            {
                path: 'token',
                env: 'TOKEN',
                code: 'env',
                message: 'The environment variables TOKEN and TOKEN_FILE are both set; set only one of them.',
            },
        ]);
    });

    it('should report an unreadable file, naming the variable and the path', async () => {
        const error = await failBoth(createConfig(), { env: { TOKEN_FILE: 'missing.txt' } });

        expect(error.issues).toEqual([
            {
                path: 'token',
                env: 'TOKEN',
                code: 'env',
                message: `The file "${path.join(DATA, 'missing.txt')}" named by the environment variable TOKEN_FILE could not be read.`,
            },
        ]);
    });

    it('should call a blank file blank, not the variable naming it', async () => {
        const config = defineConfig<{ secret: string }>({
            schema: {
                secret: {
                    validator: createValidator(z.string()),
                    description: 'A secret.',
                    default: '',
                    env: 'SECRET',
                    envFile: true,
                    rejectEmpty: true,
                },
            }, 
        });

        const error = await failBoth(config, { env: { SECRET_FILE: 'blank.txt' } });

        expect(error.issues).toEqual([
            {
                path: 'secret',
                env: 'SECRET',
                code: 'env',
                message: `The file "${path.join(DATA, 'blank.txt')}" named by the environment variable SECRET_FILE is blank.`,
            },
        ]);
    });

    describe('with rejectEmpty', () => {
        const config = defineConfig<{ secret: string }>({
            schema: {
                secret: {
                    validator: createValidator(z.string()),
                    description: 'A secret.',
                    default: 'insecure-default',
                    env: 'SECRET',
                    envFile: true,
                    rejectEmpty: true,
                },
            },
        });

        it.each(['', '  '])('should refuse a set but blank *_FILE variable (%j)', async (value) => {
            const error = await failBoth(config, { env: { SECRET_FILE: value } });

            expect(error.issues).toEqual([
                {
                    path: 'secret',
                    env: 'SECRET',
                    code: 'env',
                    message: 'The environment variable SECRET_FILE is set but blank.',
                },
            ]);
        });

        it('should ignore a blank *_FILE variable next to a set direct one', async () => {
            const result = await loadBoth(config, { env: { SECRET: 'direct', SECRET_FILE: '' } });

            expect(result.data.secret).toEqual('direct');
        });

        it('should ignore a blank direct variable next to a set *_FILE one', async () => {
            const result = await loadBoth(config, { env: { SECRET: '', SECRET_FILE: 'secret.txt' } });

            expect(result.data.secret).toEqual('file-secret-value');
        });

        it('should name the direct variable when both are blank', async () => {
            const error = await failBoth(config, { env: { SECRET: '', SECRET_FILE: '' } });

            expect(error.issues.map((issue) => issue.message)).toEqual(['The environment variable SECRET is set but blank.']);
        });
    });

    it('should name the *_FILE variable when the file content is refused', async () => {
        const config = defineConfig<{ port: number }>({
            schema: {
                port: {
                    validator: createValidator(z.number()),
                    description: 'A port.',
                    default: 1,
                    env: 'PORT',
                    envFile: true,
                },
            }, 
        });

        const error = await failBoth(config, { env: { PORT_FILE: 'secret.txt' }, cwd: DATA });

        expect(error.issues[0]?.message).toEqual('The environment variable PORT_FILE must be a number.');
        expect(error.message).not.toContain('file-secret-value');
    });
});

describe('a config of one key', () => {
    const config = defineConfig<{ port: number }>({
        schema: {
            port: {
                validator: createValidator(z.number().int()),
                description: 'A port.',
                default: 3000,
                env: 'PORT',
            },
        },
    });

    it('should answer the override, else the variable, else the default', async () => {
        const env = { PORT: '4000' };

        expect((await loadBoth(config, { env, overrides: { port: 5000 } })).data.port).toEqual(5000);
        expect((await loadBoth(config, { env, overrides: { port: undefined } })).data.port).toEqual(4000);
        expect((await loadBoth(config, { env: {}, overrides: { port: undefined } })).data.port).toEqual(3000);
    });
});

describe('readEnvJSONOrString in a load', () => {
    const config = defineConfig<{ prices: Record<string, number> }>({
        schema: {
            prices: {
                validator: createValidator(z.record(z.string(), z.number())),
                description: 'The prices.',
                default: {},
                env: 'PRICES',
                readEnv: readEnvJSONOrString,
                rejectEmpty: true,
            },
        },
    });

    it('should tell a value that is no JSON apart from a blank one', async () => {
        const invalid = await failBoth(config, { env: { PRICES: '{"s3cret"' } });
        const blank = await failBoth(config, { env: { PRICES: ' ' } });

        expect(invalid.issues.map((issue) => issue.code)).toEqual(['invalid']);
        expect(invalid.message).not.toContain('s3cret');
        expect(JSON.stringify(invalid.issues)).not.toContain('s3cret');
        expect(blank.issues.map((issue) => issue.code)).toEqual(['env']);
    });
});

describe('construction', () => {
    const entry = {
        validator: createValidator(z.string()),
        description: 'A key.',
        default: '',
    };

    it('should refuse a group path the schema does not declare', () => {
        expect(() => createConfig({ groups: [['db.user', 'db.pass']] }))
            .toThrow(new OptionsError('The group path "db.pass" is not a key this config declares.'));
    });

    it('should refuse a group of fewer than two paths', () => {
        expect(() => createConfig({ groups: [['db.user']] })).toThrow(OptionsError);
        expect(() => createConfig({ groups: [['db.user', 'db.user']] })).toThrow(OptionsError);
        expect(() => createConfig({ groups: [[]] })).toThrow(OptionsError);
    });

    it('should refuse an env no reader can be inferred for', () => {
        expect(() => defineConfig<{ list: string[] }>({
            schema: {
                list: {
                    validator: createValidator(z.array(z.string())),
                    description: 'A list.',
                    default: [],
                    env: 'LIST',
                },
            }, 
        })).toThrow(new OptionsError(
            'The config key at "list" names the environment variable LIST but no reader can be inferred; set readEnv.',
        ));
    });

    it('should refuse envFile without env', () => {
        const nested = defineSchema<{ secret: string }>({ secret: { ...entry, envFile: true } });

        expect(() => defineConfig<{ nested: { secret: string } }>({ schema: { nested } })).toThrow(new OptionsError(
            'The config key at "nested.secret" sets envFile but names no environment variable; set env.',
        ));
    });

    it('should be constructible from an already declared schema', async () => {
        const schema = defineSchema<{ name: string }>({ name: entry });
        const config = new Config({ schema });

        expect((await loadBoth(config, { env: {} })).data).toEqual({ name: '' });
    });
});

describe('nested sections', () => {
    type Db = { host: string, port: number };
    type Nested = { port: number, db: Db };

    const string = (extra: Record<string, unknown> = {}) => ({
        validator: createValidator(z.string()),
        description: 'A string.',
        default: 'localhost',
        ...extra,
    });

    const number = (extra: Record<string, unknown> = {}) => ({
        validator: createValidator(z.number().int()),
        description: 'A number.',
        default: 5432,
        ...extra,
    });

    const NESTED = { cwd: DATA, files: 'nested.yml' };

    function createNested() {
        return defineConfig<Nested>({
            schema: {
                port: number({ default: 3000, env: 'PORT' }),
                db: {
                    host: string({ env: 'DB_HOST' }),
                    port: number({ env: 'DB_PORT' }),
                },
            }, 
        });
    }

    it('should read a plain nested section under its key, from a file and from env', async () => {
        const file = await loadBoth(createNested() as unknown as Config<App>, { env: {}, files: 'nested.yml' });

        expect(file.data).toEqual({ port: 4000, db: { host: 'db.example', port: 5432 } });

        const env = await loadBoth(createNested() as unknown as Config<App>, { env: { DB_HOST: 'env.example', DB_PORT: '6000' }, files: 'nested.yml' });

        expect(env.data).toEqual({ port: 4000, db: { host: 'env.example', port: 6000 } });
    });

    it('should derive the path through two levels', async () => {
        const config = defineConfig<{ cache: { redis: { host: string } } }>({ schema: { cache: { redis: { host: string() } } } });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ cache: { redis: { host: 'redis.example' } } });
    });

    it('should keep an explicit path', async () => {
        const config = defineConfig<{ db: { host: string } }>({ schema: { db: { host: string({ path: 'legacy.host' }) } } });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ db: { host: 'legacy.example' } });
    });

    it('should keep the prefix of a section declared with pathPrefix', async () => {
        const db = defineSchema<{ host: string }>({ host: string() }, { pathPrefix: 'database' });
        const config = defineConfig<{ db: { host: string } }>({ schema: { db } });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ db: { host: 'prefixed.example' } });
    });

    it('should read a declared section without pathPrefix under its key', async () => {
        const db = defineSchema<{ host: string }>({ host: string() });
        const config = defineConfig<{ db: { host: string } }>({ schema: { db } });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ db: { host: 'db.example' } });
        // the caller's section is not rewritten
        expect(db.host.path).toBeUndefined();
    });

    it('should read a section nested in a pathPrefix section under that prefix', async () => {
        type Replica = { host: string, port: number };
        type Prefixed = { db: { host: string, replica: Replica } };

        const createPrefixed = () => defineConfig<Prefixed>({
            schema: {
                db: defineSchema<Prefixed['db']>({
                    host: string({ env: 'DB_HOST' }),
                    replica: {
                        host: string({ env: 'REPLICA_HOST' }),
                        port: number({ path: 'database.replica.port', env: 'REPLICA_PORT' }),
                    },
                }, { pathPrefix: 'database' }),
            }, 
        });

        const file = await loadBoth(createPrefixed() as unknown as Config<App>, { env: {}, files: 'nested.yml' });

        expect(file.data).toEqual({ db: { host: 'prefixed.example', replica: { host: 'replica.example', port: 6543 } } });
        expect(file.unknownKeys).not.toContain('database.replica.host');

        const env = await loadBoth(createPrefixed() as unknown as Config<App>, { env: { REPLICA_HOST: 'env.example', REPLICA_PORT: '7000' }, files: 'nested.yml' });

        expect(env.data).toEqual({ db: { host: 'prefixed.example', replica: { host: 'env.example', port: 7000 } } });
    });

    it('should keep the first prefix when a section is declared twice', async () => {
        type Twice = { host: string, replica: { host: string } };

        const section = defineSchema<Twice>({
            host: string(),
            replica: { host: string() },
        }, { pathPrefix: 'database' });

        defineSchema<Twice>(section, { pathPrefix: 'elsewhere' });

        const config = defineConfig<{ db: Twice }>({ schema: { db: section } });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ db: { host: 'prefixed.example', replica: { host: 'replica.example' } } });
    });

    it('should place a prefixed section two levels deep at its prefix', async () => {
        type Store = { host: string, replica: { host: string } };
        type Deep = { a: { b: { store: Store } } };

        const config = defineConfig<Deep>({
            schema: {
                a: {
                    b: {
                        store: defineSchema<Store>({
                            host: string(),
                            replica: { host: string() },
                        }, { pathPrefix: 'outer.inner.store' }),
                    },
                },
            }, 
        });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ a: { b: { store: { host: 'deep-prefixed.example', replica: { host: 'deep-replica.example' } } } } });
    });

    it('should keep an explicit path inside a section nested in a prefixed one', async () => {
        const config = defineConfig<{ db: { replica: { host: string } } }>({ schema: { db: defineSchema<{ replica: { host: string } }>({ replica: { host: string({ path: 'legacy.host' }) } }, { pathPrefix: 'database' }) } });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({ db: { replica: { host: 'legacy.example' } } });
    });

    it('should place one section object at every location it is used', async () => {
        const section = { host: string() };

        const first = defineConfig<{ db: { host: string } }>({ schema: { db: section } });
        const second = defineConfig<{ legacy: { host: string } }>({ schema: { legacy: section } });
        const both = defineConfig<{ db: { host: string }, legacy: { host: string } }>({
            schema: {
                db: section,
                legacy: section,
            }, 
        });

        expect((await loadBoth(first, { env: {}, ...NESTED })).data).toEqual({ db: { host: 'db.example' } });
        expect((await loadBoth(second, { env: {}, ...NESTED })).data).toEqual({ legacy: { host: 'legacy.example' } });
        expect((await loadBoth(both, { env: {}, ...NESTED })).data).toEqual({
            db: { host: 'db.example' },
            legacy: { host: 'legacy.example' },
        });
        expect(section.host).not.toHaveProperty('path');
    });

    it('should use the derived paths for groups, required, resolve, unknown keys and the JSON Schema', async () => {
        const config = defineConfig<{ url: string, db: Db }, 'url'>({
            schema: {
                url: {
                    validator: createValidator(z.string()),
                    description: 'A url.',
                    resolve: ({ get }) => `postgres://${get('db.host') as string}:${get('db.port') as number}`,
                },
                db: {
                    host: string({ env: 'DB_HOST', required: true }),
                    port: number({ env: 'DB_PORT' }),
                },
            },
            groups: [['db.host', 'db.port']], 
        });

        const error = await failBoth(config, { env: { DB_PORT: '6000' } });

        expect(error.issues).toEqual([
            {
                path: 'db.host',
                env: 'DB_HOST',
                code: 'required',
                message: 'is required but not set.',
            },
            {
                path: 'db.host',
                env: 'DB_HOST',
                code: 'group',
                message: 'must be set together with "db.port".',
            },
        ]);

        // a fresh plain declaration, so this checks derivation rather than re-preparation
        const withFile = defineConfig<{ url: string, db: Db }, 'url'>({
            schema: {
                url: {
                    validator: createValidator(z.string()),
                    description: 'A url.',
                    resolve: ({ get }) => `postgres://${get('db.host') as string}:${get('db.port') as number}`,
                },
                db: {
                    host: string({ env: 'DB_HOST', required: true }),
                    port: number({ env: 'DB_PORT' }),
                },
            }, 
        });
        const result = withFile.loadSync({ env: {}, ...NESTED });

        expect(result.data.url).toEqual('postgres://db.example:5432');
        expect(result.unknownKeys).toContain('db.retired');
        expect(result.unknownKeys).not.toContain('db.host');

        const document = config.toJSONSchema({ title: 'nested' }) as { properties: Record<string, any> };

        expect(document.properties.db).toEqual({
            type: 'object',
            properties: {
                host: {
                    type: 'string',
                    description: 'A string.',
                    default: 'localhost',
                    'x-env': 'DB_HOST',
                },
                port: expect.objectContaining({ type: 'integer', 'x-env': 'DB_PORT' }),
            },
        });
    });

    it('should refuse an entry without a description, naming its location', () => {
        expect(() => defineConfig<{ db: { host: string } }>({ schema: { db: { host: { validator: createValidator(z.string()), default: 'x' } as any } } })).toThrow(new OptionsError(
            'The config key at "db.host" declares a validator but no description; set description.',
        ));
    });

    it('should refuse an entry whose validator is not a validup validator, naming its location', () => {
        expect(() => defineConfig<{ db: { host: string } }>({
            schema: {
                db: {
                    host: {
                        validator: 'string',
                        description: 'A host.',
                        default: 'x',
                    } as any,
                },
            }, 
        })).toThrow(new OptionsError(
            'The config key at "db.host" declares a description but no validup validator; set validator.',
        ));
    });

    it('should refuse a value that is neither an entry nor an object, naming its location', () => {
        expect(() => defineConfig<{ db: { host: string } }>({ schema: { db: { host: 5 as any } } }))
            .toThrow(new OptionsError(
                'The config key at "db.host" is neither an entry nor a section; ' +
                'an entry declares a validup `validator` and a `description`, a section is a plain object.',
            ));
        expect(() => defineConfig<{ db: { host: string } }>({ schema: { db: [] as any } })).toThrow(OptionsError);
    });

    it('should not mistake an object-valued entry for a section', async () => {
        type Connection = { host: string };

        const connection = {
            validator: createValidator(z.object({ host: z.string() })),
            description: 'A connection.',
            default: { host: 'default.example' },
        };

        const config = defineConfig<{ connection: Connection, db: { connection: Connection } }>({
            schema: {
                connection,
                db: { connection },
            }, 
        });

        expect((await loadBoth(config, { env: {}, ...NESTED })).data).toEqual({
            connection: { host: 'conn.example' },
            db: { connection: { host: 'default.example' } },
        });
    });
});

describe('a root schema declared with pathPrefix', () => {
    type Prefixed = { a: string, sub: { b: string } };

    const text = (env: string) => ({
        validator: createValidator(z.string()),
        description: 'A string.',
        default: '',
        env,
    });

    function createPrefixed() {
        return defineConfig<Prefixed>({
            schema: defineSchema<Prefixed>({
                a: text('A'),
                sub: { b: text('B') },
            }, { pathPrefix: 'app' }), 
        });
    }

    it('should place a nested plain section under the root prefix', async () => {
        const file = await loadBoth(createPrefixed() as unknown as Config<App>, { env: {}, files: 'prefixed-root.yml' });

        expect(file.data).toEqual({ a: 'from-app', sub: { b: 'from-app-sub' } });
        expect(file.unknownKeys).toEqual([]);

        const env = await loadBoth(createPrefixed() as unknown as Config<App>, { env: { B: 'from-env' }, files: 'prefixed-root.yml' });

        expect(env.data).toEqual({ a: 'from-app', sub: { b: 'from-env' } });
    });
});

describe('a non-object section value', () => {
    it('should be absent, from overrides and from a file', async () => {
        for (const value of [null, 'text', 5]) {
            const result = await loadBoth(createConfig(), {
                env: {},
                overrides: { server: value } as unknown as ConfigLoadOptions<App>['overrides'],
            });

            expect(result.data.server).toEqual(DEFAULTS.server);
        }
    });
});

describe('a synchronous reader answering a promise', () => {
    it('should throw a LoadError naming the file', () => {
        const rejection = Promise.reject(new Error('SECRET-content'));
        const config = defineConfig<{ name: string }>({
            schema: {
                name: {
                    validator: createValidator(z.string()),
                    description: 'A name.',
                    default: '',
                },
            }, 
        });

        const error = catchSync(() => config.loadSync({
            env: {},
            cwd: DATA,
            files: 'base.yml',
            read: () => rejection,
        }));

        expect(error).toBeInstanceOf(LoadError);
        expect((error as LoadError).path).toEqual(path.join(DATA, 'base.yml'));
        expect(((error as LoadError).cause as Error).message)
            .toEqual('The synchronous reader returned a promise; it must return the parsed file.');
    });
});

describe('document path conflicts', () => {
    const text = (extra: Record<string, unknown> = {}) => ({
        validator: createValidator(z.string()),
        description: 'A string.',
        default: '',
        ...extra,
    });

    it('should refuse two keys claiming one path', () => {
        expect(() => defineConfig<{ a: string, b: { c: string } }>({
            schema: {
                a: text({ path: 'shared' }),
                b: { c: text({ path: 'shared' }) },
            }, 
        })).toThrow(new OptionsError(
            'The config keys at "a" and "b.c" both claim the document path "shared".',
        ));
    });

    it('should refuse a key placed where another walks through', () => {
        expect(() => defineConfig<{ db: string, other: { host: string } }>({
            schema: {
                db: text(),
                other: { host: text({ path: 'db.host' }) },
            }, 
        })).toThrow(new OptionsError(
            'The config key at "other.host" is read from "db.host", but the key at "db" holds a value at "db".',
        ));

        expect(() => defineConfig<{ other: { host: string }, db: string }>({
            schema: {
                other: { host: text({ path: 'db.host' }) },
                db: text(),
            }, 
        })).toThrow(new OptionsError(
            'The config key at "other.host" is read from "db.host", but the key at "db" holds a value at "db".',
        ));
    });
});

describe('default isolation', () => {
    it('should hand every load a fresh copy of an object default', () => {
        const config = defineConfig<{ tags: Record<string, string> }>({
            schema: {
                tags: {
                    validator: (ctx) => {
                        const value = ctx.value as Record<string, string>;

                        value.mutated = 'yes';

                        return value;
                    },
                    description: 'Labels.',
                    default: { tier: 'free' },
                },
            }, 
        });

        expect(config.loadSync({ env: {} }).data.tags).toEqual({ tier: 'free', mutated: 'yes' });
        expect((config.schema.tags as { default: unknown }).default).toEqual({ tier: 'free' });
        expect(config.loadSync({ env: {} }).data.tags).toEqual({ tier: 'free', mutated: 'yes' });
    });
});

describe('a config file that cannot be accessed', () => {
    const unsupported = process.platform === 'win32' || (typeof process.getuid === 'function' && process.getuid() === 0);

    it.skipIf(unsupported)('should throw a LoadError rather than skip it', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'confinity-'));
        const locked = path.join(root, 'locked');
        const file = path.join(locked, 'app.json');

        fs.mkdirSync(locked);
        fs.writeFileSync(file, '{ "name": "hidden" }');
        fs.chmodSync(locked, 0o000);

        try {
            const config = defineConfig<{ name: string }>({
                schema: {
                    name: {
                        validator: createValidator(z.string()),
                        description: 'A name.',
                        default: '',
                    },
                }, 
            });

            const sync = catchSync(() => config.loadSync({ env: {}, files: file }));
            const async = await config.load({ env: {}, files: file }).catch((error: unknown) => error);

            for (const error of [sync, async]) {
                expect(error).toBeInstanceOf(LoadError);
                expect((error as LoadError).path).toEqual(file);
                expect(((error as LoadError).cause as NodeJS.ErrnoException).code).toEqual('EACCES');
            }
        } finally {
            fs.chmodSync(locked, 0o700);
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('should skip a file under a parent that is a file', async () => {
        const config = defineConfig<{ name: string }>({
            schema: {
                name: {
                    validator: createValidator(z.string()),
                    description: 'A name.',
                    default: 'default',
                },
            }, 
        });

        const result = await loadBoth(config as unknown as Config<App>, { env: {}, files: ['secret.txt/app.json', 'missing.json'] });

        expect(result.files).toEqual([]);
        expect(result.data).toEqual({ name: 'default' });
    });
});

describe('keys named like inherited members', () => {
    type Inherited = {
        toString: string,
        hasOwnProperty: string,
        section: { valueOf: string }
    };

    const entry = (defaultValue: string | undefined, extra: Record<string, unknown> = {}) => ({
        validator: createValidator(z.string()),
        description: 'A string.',
        default: defaultValue as string,
        ...extra,
    });

    const createInherited = () => defineConfig<Inherited>({
        schema: {
            toString: entry('configured', { env: 'TO_STRING' }),
            hasOwnProperty: entry('own'),
            section: { valueOf: entry('nested', { env: 'VALUE_OF' }) },
        }, 
    });

    it('should keep the default when nothing supplies the key', async () => {
        const result = await loadBoth(createInherited() as unknown as Config<App>, { env: {} });

        expect(result.data).toEqual({
            toString: 'configured',
            hasOwnProperty: 'own',
            section: { valueOf: 'nested' },
        });
    });

    it('should read the key from env, a file and overrides', async () => {
        const env = await loadBoth(createInherited() as unknown as Config<App>, { env: { TO_STRING: 'from-env', VALUE_OF: 'from-env' } });

        expect(env.data).toMatchObject({ toString: 'from-env', section: { valueOf: 'from-env' } });

        const file = await loadBoth(createInherited() as unknown as Config<App>, {
            env: {},
            files: 'inherited.json',
            overrides: { hasOwnProperty: 'override' } as unknown as ConfigLoadOptions<App>['overrides'],
        });

        expect(file.data).toEqual({
            toString: 'from-file',
            hasOwnProperty: 'override',
            section: { valueOf: 'from-file' },
        });
    });

    it('should not take an inherited member for a supplied required key', async () => {
        const config = defineConfig<{ toString: string, section: { valueOf: string } }>({
            schema: {
                toString: entry(undefined, {
                    default: '',
                    required: true,
                    env: 'TO_STRING',
                }),
                section: { valueOf: entry('', { required: true }) },
            },
            groups: [['toString', 'section.valueOf']], 
        });

        const error = await failBoth(config, { env: {} });

        expect(error.issues.map((issue) => [issue.path, issue.code])).toEqual([
            ['toString', 'required'],
            ['section.valueOf', 'required'],
        ]);
    });

    it('should resolve a key named like an inherited member from its own value', async () => {
        const config = defineConfig<{ toString: string, label: string }, 'toString'>({
            schema: {
                toString: {
                    validator: createValidator(z.string()),
                    description: 'A string.',
                    resolve: ({ value }) => (typeof value === 'string' ? value : 'resolved'),
                },
                label: {
                    validator: createValidator(z.string()),
                    description: 'A string.',
                    default: 'x',
                    resolve: ({ get }) => `label:${String(get('toString'))}`,
                },
            }, 
        });

        expect((await loadBoth(config, { env: {} })).data).toEqual({ toString: 'resolved', label: 'label:resolved' });
    });
});

describe('JSON Schema default isolation', () => {
    it('should not let a mutated export change the next load', async () => {
        const config = defineConfig<{ tags: Record<string, string>, list: string[] }>({
            schema: {
                tags: {
                    validator: createValidator(z.record(z.string(), z.string())),
                    description: 'Labels.',
                    default: { tier: 'free' },
                },
                list: {
                    validator: createValidator(z.array(z.string())),
                    description: 'A list.',
                    default: ['a'],
                },
            }, 
        });

        const document = config.toJSONSchema({ title: 'app' }) as { properties: Record<string, { default: any }> };

        document.properties.tags!.default.tier = 'mutated';
        document.properties.list!.default.push('mutated');

        expect((await loadBoth(config, { env: {} })).data).toEqual({ tags: { tier: 'free' }, list: ['a'] });
        expect(config.toJSONSchema({ title: 'app' })).toMatchObject({ properties: { tags: { default: { tier: 'free' } }, list: { default: ['a'] } } });
    });
});

describe('result isolation', () => {
    it('should return pristine values after a result was mutated', async () => {
        const overrides = { tags: { tier: 'gold' } };
        const config = createConfig();

        const first = await config.load({
            env: {},
            cwd: DATA,
            files: 'base.yml',
            overrides,
        });

        first.data.tags.tier = 'mutated';
        first.data.server.host = 'mutated';
        first.files.push('mutated');
        first.unknownKeys.push('mutated');

        expect(overrides).toEqual({ tags: { tier: 'gold' } });

        const second = await loadBoth(config, {
            env: {},
            files: 'base.yml',
            overrides,
        });

        expect(second.data.tags).toEqual({ tier: 'gold' });
        expect(second.data.tags).not.toBe(overrides.tags);
        expect(second.data.server.host).toEqual('base.example');
        expect(second.files).toEqual([path.join(DATA, 'base.yml')]);
        expect(second.unknownKeys).toEqual(['server.legacyPort', 'legacy']);
    });

    it('should not share a default object between results', async () => {
        type Shared = { list: string[], nested: { options: { deep: string[] } } };

        const options = { deep: ['a'] };

        const config = defineConfig<Shared>({
            schema: {
                list: {
                    validator: createValidator(z.array(z.string())),
                    description: 'A list.',
                    default: ['a'],
                },
                nested: defineSchema<Shared['nested']>({
                    options: {
                        validator: (ctx) => ctx.value as Shared['nested']['options'],
                        description: 'An options object.',
                        default: options,
                    },
                }),
            }, 
        });

        const first = config.loadSync({ env: {} });

        expect(first.data.nested.options).not.toBe(options);
        expect(first.data.nested.options.deep).not.toBe(options.deep);

        first.data.list.push('b');
        first.data.nested.options.deep.push('b');

        expect(config.loadSync({ env: {} }).data).toEqual({
            list: ['a'],
            nested: { options: { deep: ['a'] } },
        });
    });

    it('should carry an exotic value through by reference', () => {
        const date = new Date(0);

        const config = defineConfig<{ since: Date }>({
            schema: {
                since: {
                    validator: (ctx) => ctx.value as Date,
                    description: 'A date.',
                    default: date,
                },
            }, 
        });

        expect(config.loadSync({ env: {} }).data.since).toBe(date);
    });

    it('should keep a cycle of a module config intact', () => {
        type Cyclic = { tree: { self?: unknown, list: unknown[] } };

        const tree : Cyclic['tree'] = { list: [] };

        tree.self = tree;
        tree.list.push(tree.list);

        const config = defineConfig<Cyclic>({
            schema: {
                tree: {
                    validator: (ctx) => ctx.value as Cyclic['tree'],
                    description: 'A self-referencing value.',
                    default: { list: [] },
                },
            }, 
        });

        const result = config.loadSync({
            env: {},
            cwd: DATA,
            files: 'module.mjs',
            read: () => ({ tree }),
        });

        expect(result.data.tree).not.toBe(tree);
        expect(result.data.tree.self).toBe(result.data.tree);
        expect(result.data.tree.list[0]).toBe(result.data.tree.list);
    });
});

describe('toJSONSchema', () => {
    it('should describe the document, naming variables under envKey', () => {
        const config = createConfig();

        const document = config.toJSONSchema({ title: 'App', envKey: 'x-variable' }) as any;

        expect(document.title).toEqual('App');
        expect(document.properties.server.properties.port).toMatchObject({
            type: 'integer',
            default: 3000,
            'x-variable': 'PORT',
        });
        expect(config.toJSONSchema({ title: 'App' }) as any).toMatchObject({ properties: { env: { 'x-env': 'NODE_ENV' } } });
    });
});

describe('async validators', () => {
    const config = defineConfig<{ name: string }>({
        schema: {
            name: {
                validator: async (ctx) => (ctx.value as string).toUpperCase(),
                description: 'A name.',
                default: 'default',
            },
        }, 
    });

    it('should run in load', async () => {
        const result = await config.load({ env: {} });

        expect(result.data).toEqual({ name: 'DEFAULT' });
    });

    it('should make loadSync throw validup\'s RunSyncViolationError', () => {
        expect(() => config.loadSync({ env: {} }))
            .toThrow(expect.objectContaining({ name: 'RunSyncViolationError' }));
    });
});

describe('safeReadSchemaFromEnv', () => {
    it('should still throw a declaration error', () => {
        const schema = defineSchema<{ list: string[] }>({
            list: {
                validator: createValidator(z.array(z.string())),
                description: 'A list.',
                default: [],
                env: 'LIST',
            },
        });

        expect(() => safeReadSchemaFromEnv(schema, new Envix({ read: () => undefined }))).toThrow(OptionsError);
    });

    it('should collect every failing variable', () => {
        const entry = (env: string) => ({
            validator: createValidator(z.number()),
            description: 'A number.',
            default: 0,
            env,
        });

        const schema = defineSchema<{ a: number, nested: { b: number, c: number } }>({
            a: entry('A'),
            nested: defineSchema<{ b: number, c: number }>({
                b: entry('B'),
                c: entry('C'),
            }, { pathPrefix: 'deep' }),
        });

        const source = new Envix({
            read: (key) => ({
                A: 'x',
                B: 'y',
                C: '3',
            } as Record<string, string>)[key],
        });

        const { data, failures } = safeReadSchemaFromEnv(schema, source);

        expect(data).toEqual({ nested: { c: 3 } });
        expect(failures.map(({ path: p, env }) => ({ path: p, env }))).toEqual([
            { path: 'a', env: 'A' },
            { path: 'deep.b', env: 'B' },
        ]);
        expect(failures[0]?.error).toBeInstanceOf(InvalidValueError);

        expect(() => readSchemaFromEnv(schema, source)).toThrow(failures[0]?.error as Error);
    });
});

describe('env declaration helpers', () => {
    it('should list the *_FILE variable of an envFile entry', () => {
        const entry = {
            validator: createValidator(z.string()),
            description: '',
            env: 'TOKEN',
        };

        expect(resolveSchemaEnvNames(entry)).toEqual(['TOKEN']);
        expect(resolveSchemaEnvNames({ ...entry, envFile: true })).toEqual(['TOKEN', 'TOKEN_FILE']);
    });

    it('should refuse envFile without env, with or without a name', () => {
        const entry = {
            validator: createValidator(z.string()),
            description: '',
            envFile: true,
        };

        expect(() => assertSchemaEntryEnv(entry))
            .toThrow('The config key sets envFile but names no environment variable; set env.');
        expect(() => assertSchemaEntryEnv({ ...entry, path: 'a.b' }, 'b'))
            .toThrow('The config key at "a.b" sets envFile');
        expect(() => readSchemaEntryFromEnv(entry)).toThrow(OptionsError);
    });
});

describe('isSupplied in `condition`', () => {
    type Mail = {
        from: string,
        smtp: { host: string, port: number }
    };

    function createMail(path: string = 'smtp') {
        return defineConfig<Mail>({
            schema: {
                from: {
                    validator: createValidator(z.string()),
                    description: 'The sender.',
                    default: '',
                    env: 'MAIL_FROM',
                    required: { condition: ({ isSupplied }) => isSupplied(path) },
                },
                smtp: {
                    host: {
                        validator: createValidator(z.string()),
                        description: 'The host.',
                        default: 'localhost',
                        env: 'SMTP_HOST',
                    },
                    port: {
                        validator: createValidator(z.number().int()),
                        description: 'The port.',
                        default: 25,
                        env: 'SMTP_PORT',
                    },
                },
            },
        });
    }

    it('should not require the key while its trigger keeps a default', async () => {
        const result = await loadBoth(createMail(), { env: {} });

        expect(result.data).toEqual({ from: '', smtp: { host: 'localhost', port: 25 } });
    });

    it('should require the key once a source supplied any key of the section', async () => {
        for (const options of [
            { env: { SMTP_PORT: '587' } },
            { env: {}, overrides: { smtp: { host: 'localhost' } } },
            { env: {}, files: 'smtp.yml' },
        ]) {
            const error = await failBoth(createMail(), options);

            expect(error.issues).toEqual([
                {
                    path: 'from',
                    env: 'MAIL_FROM',
                    code: 'required',
                    message: 'is required but not set.',
                },
            ]);
        }
    });

    it('should take a set but unreadable variable for supplied', async () => {
        const error = await failBoth(createMail('smtp.port'), { env: { SMTP_PORT: 'unreadable-port' } });

        expect(error.issues.map((issue) => [issue.path, issue.code])).toEqual([
            ['smtp.port', 'env'],
            ['from', 'required'],
        ]);
        expect(error.message).not.toContain('unreadable-port');
        expect(JSON.stringify(error.issues)).not.toContain('unreadable-port');
    });

    it('should refuse a path the config does not declare, over a refused document too', async () => {
        const config = createMail('smtp.user');

        for (const host of ['localhost', 5]) {
            const options = { env: {}, overrides: { smtp: { host: host as string } } };
            const sync = catchSync(() => config.loadSync(options));
            const async = await config.load(options).catch((error: unknown) => error);

            for (const error of [sync, async]) {
                expect(error).toBeInstanceOf(OptionsError);
                expect((error as Error).message).toContain('"smtp.user"');
            }
        }
    });
});

describe('a required config file', () => {
    const missing = path.join(DATA, 'missing.yml');

    async function catchBoth(files: ConfigLoadBaseOptions<App>['files']) : Promise<unknown[]> {
        const options = {
            cwd: DATA, 
            env: {}, 
            files, 
        };

        return [
            catchSync(() => createConfig().loadSync(options)),
            await createConfig().load(options).catch((error: unknown) => error),
            catchSync(() => readConfigFilesSync(files ?? [], { cwd: DATA })),
            await readConfigFiles(files ?? [], { cwd: DATA }).catch((error: unknown) => error),
        ];
    }

    it('should throw a LoadError naming the file when it does not exist', async () => {
        for (const files of [
            { path: 'missing.yml', required: true },
            ['base.yml', { path: 'missing.yml', required: true }],
            [{ path: 'nested.yml/missing.yml', required: true }],
        ]) {
            for (const error of await catchBoth(files)) {
                expect(error).toBeInstanceOf(LoadError);
                expect((error as LoadError).path).toContain('missing.yml');
                expect(((error as LoadError).cause as NodeJS.ErrnoException).code).toMatch(/^ENOENT|ENOTDIR$/);
            }
        }
    });

    it('should let required win when the file is named twice', async () => {
        for (const files of [
            ['missing.yml', { path: missing, required: true }],
            [{ path: 'missing.yml', required: true }, './missing.yml'],
        ]) {
            for (const error of await catchBoth(files)) {
                expect(error).toBeInstanceOf(LoadError);
                expect((error as LoadError).path).toEqual(missing);
            }
        }
    });

    it('should read a required file that exists, in the order given', async () => {
        const result = await loadBoth(createConfig(), {
            env: {},
            files: [{ path: 'base.yml', required: true }, { path: 'missing.yml' }, { path: 'local.json', required: false }],
        });

        expect(result.files).toEqual([path.join(DATA, 'base.yml'), path.join(DATA, 'local.json')]);
    });

    it('should refuse an item that names no path', async () => {
        for (const files of [
            [{ required: true }],
            [5],
            [{ path: '' }],
            { path: 5 },
            { path: 'missing.yml', required: 'yes' },
            [{ path: 'missing.yml', requried: true }],
        ] as unknown as ConfigLoadBaseOptions<App>['files'][]) {
            for (const error of await catchBoth(files)) {
                expect(error).toBeInstanceOf(OptionsError);
                expect((error as Error).message).toContain('files');
            }
        }
    });
});

describe('a rejectEmpty default', () => {
    type Service = {
        name: string,
        label: string,
        plain: string,
        db: { user: string }
    };

    function createService(rejectEmpty?: unknown) {
        return defineConfig<Service>({
            schema: {
                name: {
                    validator: createValidator(z.string()),
                    description: 'The name.',
                    default: 'service',
                    env: 'NAME',
                },
                label: {
                    validator: createValidator(z.string()),
                    description: 'A label that may be blank.',
                    default: 'none',
                    env: 'LABEL',
                    rejectEmpty: false,
                },
                plain: {
                    validator: createValidator(z.string()),
                    description: 'A key without a variable.',
                    default: '',
                },
                db: {
                    user: {
                        validator: createValidator(z.string()),
                        description: 'The user.',
                        default: 'root',
                        env: 'DB_USER',
                    },
                },
            },
            ...(typeof rejectEmpty === 'undefined' ? {} : { rejectEmpty: rejectEmpty as boolean }),
        });
    }

    const blank = {
        NAME: '',
        LABEL: ' ',
        DB_USER: '  ',
    };

    it('should refuse a blank variable of every entry that does not opt out', async () => {
        const error = await failBoth(createService(true), { env: blank });

        expect(error.issues).toEqual([
            {
                path: 'name',
                env: 'NAME',
                code: 'env',
                message: 'The environment variable NAME is set but blank.',
            },
            {
                path: 'db.user',
                env: 'DB_USER',
                code: 'env',
                message: 'The environment variable DB_USER is set but blank.',
            },
        ]);
    });

    it('should state the default on the prepared entries that read a variable', () => {
        const schema = createService(true).schema as Record<string, any>;

        expect(schema.name.rejectEmpty).toBe(true);
        expect(schema.db.user.rejectEmpty).toBe(true);
        expect(schema.label.rejectEmpty).toBe(false);
        expect(Object.hasOwn(schema.plain, 'rejectEmpty')).toBe(false);
    });

    it('should leave a blank variable to the lower sources without it', async () => {
        const env = {
            NAME: '',
            LABEL: '',
            DB_USER: '',
        };

        for (const config of [createService(), createService(false)]) {
            const result = await loadBoth(config, { env });

            expect(result.data).toEqual({
                name: 'service',
                label: 'none',
                plain: '',
                db: { user: 'root' },
            });
            expect(Object.hasOwn(config.schema.name, 'rejectEmpty')).toBe(false);
        }
    });

    it('should refuse a default that is not a boolean', () => {
        const error = catchSync(() => createService('yes'));

        expect(error).toBeInstanceOf(OptionsError);
        expect((error as Error).message).toContain('rejectEmpty');
    });
});
