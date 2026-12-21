/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    describe,
    expect,
    it,
} from 'vitest';
import { createValidator } from '@validup/zod';
import { z } from 'zod';
import type { SchemaInput } from '../../src';
import { OptionsError, defineSchema } from '../../src';
import { collectSchemaKeys, indexSchema, visitSchema } from '../../src/schema/walk';

const text = (extra: Record<string, unknown> = {}) => ({
    validator: createValidator(z.string()),
    description: 'A string.',
    ...extra,
});

describe('visitSchema', () => {
    it('should hand an entry its path, or its key name without one', () => {
        const schema = {
            a: text(),
            b: text({ path: 'x.b' }),
        } as unknown as SchemaInput<any>;

        const seen : [string, string][] = [];

        visitSchema(schema, {
            entry: (name, _entry, path) => {
                seen.push([name, path]);
            },
            section: () => {
                throw new Error('no section');
            },
        });

        expect(seen).toEqual([['a', 'a'], ['b', 'x.b']]);
    });

    it('should hand a declared section to the section visitor', () => {
        const section = defineSchema<{ c: string }>({ c: text() as any });
        const schema = { s: section } as unknown as SchemaInput<any>;

        const seen : [string, unknown][] = [];

        visitSchema(schema, {
            entry: () => {
                throw new Error('no entry');
            },
            section: (name, value) => {
                seen.push([name, value]);
            },
        });

        expect(seen).toEqual([['s', section]]);
    });

    it('should refuse a plain nested object', () => {
        const schema = { s: { c: text() } } as unknown as SchemaInput<any>;

        expect(() => visitSchema(schema, { entry: () => {}, section: () => {} }))
            .toThrow(OptionsError);
        expect(() => visitSchema(schema, { entry: () => {}, section: () => {} }))
            .toThrow(/"s"/);
    });
});

describe('collectSchemaKeys', () => {
    it('should list every entry with its value keys and document path', () => {
        const schema = {
            a: text(),
            s: defineSchema<{ b: string, t: { c: string } }>({
                b: text() as any,
                t: defineSchema<{ c: string }>({ c: text({ path: 'deep.c' }) as any }),
            }, { pathPrefix: 'server' }),
        } as unknown as SchemaInput<any>;

        expect(collectSchemaKeys(schema).map(({ keys, path }) => ({ keys, path }))).toEqual([
            { keys: ['a'], path: 'a' },
            { keys: ['s', 'b'], path: 'server.b' },
            { keys: ['s', 't', 'c'], path: 'deep.c' },
        ]);
    });

    it('should not check for collisions', () => {
        const schema = {
            a: text({ path: 'shared' }),
            b: text({ path: 'shared' }),
        } as unknown as SchemaInput<any>;

        expect(collectSchemaKeys(schema)).toHaveLength(2);
    });
});

describe('indexSchema', () => {
    it('should refuse two keys claiming one path', () => {
        const schema = {
            a: text({ path: 'shared' }),
            b: defineSchema<{ c: string }>({ c: text({ path: 'shared' }) as any }),
        } as unknown as SchemaInput<any>;

        expect(() => indexSchema(schema)).toThrow(new OptionsError(
            'The config keys at "a" and "b.c" both claim the document path "shared".',
        ));
    });

    it('should refuse a key read through a location another holds a value at', () => {
        const schema = {
            other: defineSchema<{ host: string }>({ host: text({ path: 'db.host' }) as any }),
            db: text(),
        } as unknown as SchemaInput<any>;

        expect(() => indexSchema(schema)).toThrow(new OptionsError(
            'The config key at "other.host" is read from "db.host", but the key at "db" holds a value at "db".',
        ));
    });

    it('should answer the keys of a schema without collisions', () => {
        const schema = {
            a: text(),
            b: text({ path: 'x.b' }),
        } as unknown as SchemaInput<any>;

        expect(indexSchema(schema).map((key) => key.path)).toEqual(['a', 'x.b']);
    });
});
