/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Envix, InvalidValueError, envix } from 'envix';
import type { IEnvix } from 'envix';
import process from 'node:process';
import { Container, isObject } from 'validup';
import type { Result, ValidupError } from 'validup';
import { isSchemaEntryInput } from '../entry/check';
import { assertSchemaEntryEnv } from '../entry/env';
import type { ConfigIssue } from '../errors';
import { ConfigError, OptionsError } from '../errors';
import { buildSchemaJSONSchema } from '../json-schema/module';
import type {
    SchemaEntryInput,
    SchemaInput,
    SchemaRequiredMissing,
    SchemaRequiredSource,
} from '../schema/types';
import { buildSchemaDefaults } from '../source/defaults';
import { safeReadSchemaFromEnv } from '../source/env';
import { findUnknownSchemaPaths, readSchemaFromFileTree } from '../source/file';
import { mergeSchemaData } from '../source/merge';
import { resolveSchemaData } from '../source/resolve';
import type { SchemaEnvFailure } from '../source/types';
import { mountSchema } from '../validation/module';
import { findRequiredMissing } from '../validation/required';
import { copy } from './copy';
import { prepareSchema } from './prepare';
import { readConfigFiles, readConfigFilesSync } from './read';
import { sanitize } from './sanitize';
import type {
    ConfigDocument,
    ConfigJSONSchemaOptions,
    ConfigLoadBaseOptions,
    ConfigLoadOptions,
    ConfigLoadResult,
    ConfigLoadSyncOptions,
    ConfigOptions,
    IConfig,
} from './types';

/**
 * One key of the schema: where its value sits in the config (`keys`) and in
 * the document (`path`). The two differ whenever an entry spells a path.
 */
type Issue = ValidupError['issues'][number];

type ConfigKey = {
    keys: string[],
    path: string,
    entry: SchemaEntryInput<any, any>
};

/**
 * Everything the sources produced, before validation.
 */
type ConfigSources<T> = {
    merged: Partial<T>,
    source: SchemaRequiredSource<T>,
    issues: ConfigIssue[],
    files: string[],
    unknownKeys: string[]
};

function collectKeys<T>(
    schema: SchemaInput<T>,
    parents: string[] = [],
    output: ConfigKey[] = [],
) : ConfigKey[] {
    const names = Object.keys(schema) as (keyof T)[];

    for (const key of names) {
        const entry = schema[key];
        const name = key as string;

        if (isSchemaEntryInput(entry)) {
            output.push({
                keys: [...parents, name],
                path: entry.path || name,
                entry,
            });

            continue;
        }

        // prepareSchema left nothing but entries and declared sections
        collectKeys<any>(entry as SchemaInput<any>, [...parents, name], output);
    }

    return output;
}

/**
 * Two keys reading one document location, or one reading through a location
 * another holds a value at, would silently shadow each other in every pass.
 */
function assertDistinctPaths(keys: ConfigKey[]) : void {
    const leaves = new Map<string, ConfigKey>();

    for (const key of keys) {
        const other = leaves.get(key.path);

        if (other) {
            throw new OptionsError(
                `The config keys at "${other.keys.join('.')}" and "${key.keys.join('.')}" both claim the document path "${key.path}".`,
            );
        }

        leaves.set(key.path, key);
    }

    for (const key of keys) {
        const segments = key.path.split('.');

        for (let i = 1; i < segments.length; i++) {
            const walked = segments.slice(0, i).join('.');
            const holder = leaves.get(walked);

            if (holder) {
                throw new OptionsError(
                    `The config key at "${key.keys.join('.')}" is read from "${key.path}", ` +
                    `but the key at "${holder.keys.join('.')}" holds a value at "${walked}".`,
                );
            }
        }
    }
}

const CONFIG_OPTION_KEYS = ['groups'];

const LOAD_OPTION_KEYS = ['cwd', 'files', 'env', 'overrides', 'read'];

/**
 * An option the function does not know is refused rather than ignored: a
 * `files` given to the declaration, or a `readSync` given to a load, would
 * otherwise leave the config quietly reading no file at all.
 */
function assertOptionKeys(options: object, allowed: string[], target: string) : void {
    for (const key of Object.keys(options)) {
        if (!allowed.includes(key)) {
            throw new OptionsError(`"${key}" is not an option of ${target}; it accepts ${allowed.map((item) => `"${item}"`).join(', ')}.`);
        }
    }
}

function describeKey(key: ConfigKey) : Pick<ConfigIssue, 'path' | 'env'> {
    return key.entry.env ? { path: key.path, env: key.entry.env } : { path: key.path };
}

/**
 * Own properties only, like every other read of a document.
 */
function hasValueAt(data: unknown, keys: string[]) : boolean {
    let node = data;

    for (const key of keys) {
        if (!isObject(node) || !Object.hasOwn(node, key)) {
            return false;
        }

        node = node[key];
    }

    return typeof node !== 'undefined';
}

function toEnvix(input: ConfigLoadBaseOptions<unknown>['env']) : IEnvix {
    if (!input) {
        return envix;
    }

    if (typeof input.read === 'function') {
        return input as IEnvix;
    }

    const record = input as Record<string, string | undefined>;

    return new Envix({ read: (key) => (Object.hasOwn(record, key) ? record[key] : undefined) });
}

/**
 * Only envix's own error is repeated: the readers raise it with a message
 * that names the variable and never the value. Anything else a custom
 * reader throws may quote what it was given, so it is not.
 */
function toEnvIssue(failure: SchemaEnvFailure) : ConfigIssue {
    return {
        path: failure.path,
        env: failure.env,
        code: 'env',
        message: failure.error instanceof InvalidValueError ?
            failure.error.message :
            `The environment variable ${failure.env} could not be read.`,
    };
}

/**
 * The leaves of validup's issue tree. A group is only the frame around the
 * issues of a section or an object value, unless it carries none itself.
 */
function flattenIssues(issues: Issue[], output: Issue[] = []) : Issue[] {
    for (const issue of issues) {
        if (issue.type === 'group' && issue.issues.length > 0) {
            flattenIssues(issue.issues, output);

            continue;
        }

        output.push(issue);
    }

    return output;
}

/**
 * A configuration: a schema and the rules that span keys. The files, the
 * working directory and the reader belong to a load. {@link Config.load} (or {@link Config.loadSync}) layers the
 * sources, lowest precedence first (defaults, files in the order given, the
 * environment, overrides), validates the merged document and resolves its
 * derived keys.
 *
 * The schema is prepared first (see `prepareSchema`): a nested plain object
 * is a section, and an entry in it without a `path` reads from under the
 * key the section is nested at. `schema` is that prepared copy.
 *
 * Everything wrong with the document is collected and thrown as ONE
 * {@link ConfigError}. What is wrong with the declaration itself throws an
 * `OptionsError` here in the constructor, and a file that exists but cannot
 * be parsed a `LoadError`.
 */
export class Config<T> implements IConfig<T> {
    readonly schema : SchemaInput<T>;

    protected readonly groups : ConfigKey[][];

    protected readonly keys : ConfigKey[];

    protected readonly container : Container;

    constructor(schema: SchemaInput<T>, options: ConfigOptions = {}) {
        assertOptionKeys(options, CONFIG_OPTION_KEYS, 'defineConfig');

        this.schema = prepareSchema(schema);
        this.keys = collectKeys(this.schema);

        assertDistinctPaths(this.keys);

        for (const key of this.keys) {
            assertSchemaEntryEnv(key.entry, key.keys.at(-1));
        }

        this.groups = (options.groups ?? []).map((group) => this.toGroup(group));

        this.container = new Container();

        mountSchema(this.container, this.schema as SchemaInput<Record<string, any>>);
    }

    async load(options: ConfigLoadOptions<T> = {}) : Promise<ConfigLoadResult<T>> {
        assertOptionKeys(options, LOAD_OPTION_KEYS, 'load');

        const cwd = options.cwd ?? process.cwd();
        const documents = await readConfigFiles(options.files ?? [], { cwd, read: options.read });
        const sources = this.readSources(documents, options, cwd);

        return this.complete(sources, await this.container.safeRun(sources.merged));
    }

    loadSync(options: ConfigLoadSyncOptions<T> = {}) : ConfigLoadResult<T> {
        assertOptionKeys(options, LOAD_OPTION_KEYS, 'loadSync');

        const cwd = options.cwd ?? process.cwd();
        const documents = readConfigFilesSync(options.files ?? [], { cwd, read: options.read });
        const sources = this.readSources(documents, options, cwd);

        return this.complete(sources, this.container.safeRunSync(sources.merged));
    }

    toJSONSchema(options: ConfigJSONSchemaOptions) : Record<string, unknown> {
        return buildSchemaJSONSchema(this.schema, options);
    }

    // ----------------------------------------------------

    /**
     * A group as declared, checked: every path is a key of this config, and
     * there are at least two of them, since one key is set together with
     * nothing.
     */
    protected toGroup(input: string[]) : ConfigKey[] {
        const paths = [...new Set(input)];

        if (paths.length < 2) {
            throw new OptionsError(
                `A group needs at least two different paths, got ${paths.map((item) => `"${item}"`).join('') || 'none'}.`,
            );
        }

        return paths.map((item) => {
            const key = this.keys.find((candidate) => candidate.path === item);

            if (!key) {
                throw new OptionsError(`The group path "${item}" is not a key this config declares.`);
            }

            return key;
        });
    }

    /**
     * Read and merge every source. The file documents are already read, so
     * this is the part `load` and `loadSync` share ahead of validation.
     *
     * A variable that cannot be read is an issue, not a throw: it is
     * reported next to whatever validation finds.
     */
    protected readSources(
        documents: ConfigDocument[],
        options: ConfigLoadBaseOptions<T>,
        cwd: string,
    ) : ConfigSources<T> {
        // copied, so a validator or resolver mutating a value it was handed
        // cannot change the default the next load starts from
        const defaults = copy(buildSchemaDefaults(this.schema));

        const file = mergeSchemaData(
            this.schema,
            ...documents.map((document) => readSchemaFromFileTree(document.data, this.schema)),
        );

        const unknownKeys = new Set(
            documents.flatMap((document) => findUnknownSchemaPaths(document.data, this.schema)),
        );

        const env = safeReadSchemaFromEnv(this.schema, toEnvix(options.env), { cwd });

        // a JSON variable and an override built from parsed input can carry
        // the same keys a file can
        const source : SchemaRequiredSource<T> = {
            file,
            env: sanitize(env.data),
            overrides: sanitize(options.overrides ?? {}) as Partial<T>,
        };

        return {
            merged: mergeSchemaData(
                this.schema,
                defaults,
                file,
                source.env as Partial<T>,
                source.overrides as Partial<T>,
            ),
            source,
            issues: env.failures.map((failure) => toEnvIssue(failure)),
            files: documents.map((document) => document.file),
            unknownKeys: [...unknownKeys],
        };
    }

    /**
     * Judge the merged document: what validation, the required keys and the
     * groups say about it. With nothing to report, the derived keys are
     * resolved and the result is copied, so it shares no object with a
     * default, an override or another load.
     */
    protected complete(
        sources: ConfigSources<T>,
        result: Result<Record<string, any>>,
    ) : ConfigLoadResult<T> {
        const issues = [...sources.issues];

        // a variable that is set but unreadable is broken, not missing
        const unreadable = new Set(issues.map((issue) => issue.path));

        let data = sources.merged;

        if (result.success) {
            data = result.data as Partial<T>;
        } else {
            const invalid = flattenIssues(result.error.issues);

            for (const issue of invalid) {
                issues.push(this.toInvalidIssue(issue));
            }

            // a failure that names nothing is still a failure
            if (invalid.length === 0) {
                issues.push({
                    path: '',
                    code: 'invalid',
                    message: 'is invalid.',
                });
            }
        }

        for (const missing of this.findMissing(data, sources.source, !result.success)) {
            if (unreadable.has(missing.path)) {
                continue;
            }

            issues.push({
                ...missing,
                code: 'required',
                message: 'is required but not set.',
            });
        }

        for (const group of this.groups) {
            const absent = group.filter((key) => !(unreadable.has(key.path) || this.isSupplied(key, sources.source)));

            if (absent.length === 0 || absent.length === group.length) {
                continue;
            }

            for (const key of absent) {
                const others = group.filter((other) => other !== key);

                issues.push({
                    ...describeKey(key),
                    code: 'group',
                    message: `must be set together with ${others.map((other) => `"${other.path}"`).join(', ')}.`,
                });
            }
        }

        if (issues.length > 0) {
            throw new ConfigError(issues);
        }

        return {
            data: copy(resolveSchemaData(this.schema, data)) as T,
            files: sources.files,
            unknownKeys: sources.unknownKeys,
        };
    }

    /**
     * The required keys no source supplied. A `when` reads the document
     * through its resolvers, and when validation refused the document, that
     * is an UNVALIDATED document, over which one of them may well throw: that
     * failure says nothing new, so only that key's check is dropped and every
     * other required key is still checked. An unreadable variable alone
     * leaves a validated document behind, so a `when` throwing over it is a
     * fault of its own and propagates.
     */
    protected findMissing(
        data: Partial<T>,
        source: SchemaRequiredSource<T>,
        unvalidated: boolean,
    ) : SchemaRequiredMissing[] {
        return findRequiredMissing(this.schema, data, { source }, unvalidated);
    }

    /**
     * Whether a file, the environment or the overrides set the key. A
     * default never does.
     */
    protected isSupplied(key: ConfigKey, source: SchemaRequiredSource<T>) : boolean {
        return [source.file, source.env, source.overrides].some((data) => hasValueAt(data, key.keys));
    }

    /**
     * A validup issue as a config issue. validup addresses the VALUE (the
     * config's own shape), so the key is found by it and the issue reported
     * at the key's document path, plus whatever is left of the issue's path
     * inside an object value.
     *
     * The issue's message is NOT repeated: validup hands on whatever a
     * validator threw, and that routinely quotes the value (`JSON.parse`, a
     * custom refinement). Its code is an identifier, so that is kept.
     */
    protected toInvalidIssue(issue: Issue) : ConfigIssue {
        const segments = issue.path.map((segment) => String(segment));

        const key = this.keys.find((candidate) => (
            candidate.keys.length <= segments.length &&
            candidate.keys.every((name, index) => name === segments[index])
        ));

        const code = issue.type === 'item' ? ` (${issue.code})` : '';

        if (!key) {
            return {
                path: segments.join('.'),
                code: 'invalid',
                message: `is invalid${code}.`,
            };
        }

        const described = describeKey(key);

        return {
            ...described,
            path: [described.path, ...segments.slice(key.keys.length)].join('.'),
            code: 'invalid',
            message: `is invalid${code}.`,
        };
    }
}
