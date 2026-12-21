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
import { defineSchema } from '../../src';
import type { SchemaKey } from '../../src/schema/walk';
import { indexSchema } from '../../src/schema/walk';
import { createSchemaPresence, findSchemaGroupMissing } from '../../src/validation/presence';

const text = (extra: Record<string, unknown> = {}) => ({
    validator: createValidator(z.string()),
    description: 'A string.',
    ...extra,
});

function createKeys() : Record<'a' | 'host' | 'port', SchemaKey> {
    const schema = {
        a: text({ default: 'x' }),
        db: defineSchema<{ host: string, port: string }>({
            host: text() as any,
            port: text() as any,
        }, { pathPrefix: 'db' }),
    } as unknown as SchemaInput<any>;

    const [a, host, port] = indexSchema(schema) as [SchemaKey, SchemaKey, SchemaKey];

    return {
        a,
        host,
        port,
    };
}

describe('createSchemaPresence', () => {
    it.each(['file', 'env', 'overrides'])('should count a value the %s supplied', (name) => {
        const {
            a,
            host,
            port,
        } = createKeys();
        const presence = createSchemaPresence({ [name]: { a: 'x', db: { host: 'h' } } });

        expect(presence.isSupplied(a)).toBe(true);
        expect(presence.isSupplied(host)).toBe(true);
        expect(presence.isSupplied(port)).toBe(false);
    });

    it('should not count a key no source holds, whatever its default', () => {
        const { a } = createKeys();

        expect(createSchemaPresence({}).isSupplied(a)).toBe(false);
        expect(createSchemaPresence({
            file: {},
            env: {},
            overrides: {},
        }).isSupplied(a)).toBe(false);
    });

    it('should not count an explicit undefined', () => {
        const { a, host } = createKeys();
        const presence = createSchemaPresence({ overrides: { a: undefined, db: { host: undefined } } });

        expect(presence.isSupplied(a)).toBe(false);
        expect(presence.isSupplied(host)).toBe(false);
    });

    it('should not count an inherited property', () => {
        const { a, host } = createKeys();

        const inherited = Object.create({ a: 'x', db: { host: 'h' } });
        const section = { db: Object.create({ host: 'h' }) };

        const presence = createSchemaPresence({ file: inherited, env: section });

        expect(presence.isSupplied(a)).toBe(false);
        expect(presence.isSupplied(host)).toBe(false);
    });

    it('should count a path whose variable was set but unreadable', () => {
        const { host, port } = createKeys();
        const presence = createSchemaPresence({}, ['db.host']);

        expect(presence.isSupplied(host)).toBe(true);
        expect(presence.isSupplied(port)).toBe(false);
    });
});

describe('findSchemaGroupMissing', () => {
    it('should find nothing for a group fully supplied or fully absent', () => {
        const {
            a,
            host,
            port,
        } = createKeys();
        const groups = [[host, port]];

        expect(findSchemaGroupMissing(groups, createSchemaPresence({}))).toEqual([]);
        expect(findSchemaGroupMissing(groups, createSchemaPresence({ file: { db: { host: 'h', port: '1' } } }))).toEqual([]);
        expect(findSchemaGroupMissing([[a, host, port]], createSchemaPresence({ env: { a: 'x' } }, ['db.host', 'db.port']))).toEqual([]);
    });

    it('should report each absent key of a partly supplied group with the others', () => {
        const {
            a,
            host,
            port,
        } = createKeys();

        const missing = findSchemaGroupMissing(
            [[a, host, port]],
            createSchemaPresence({ overrides: { db: { host: 'h' } } }),
        );

        expect(missing).toEqual([
            { key: a, others: [host, port] },
            { key: port, others: [a, host] },
        ]);
    });
});
