/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { SchemaEntryInput, SchemaInput } from '../types';

/**
 * One key of the schema: where its value sits in the config (`keys`) and in
 * the document (`path`). The two differ whenever an entry spells a path.
 */
export type SchemaKey = {
    keys: string[],
    path: string,
    entry: SchemaEntryInput<any, any>,
};

export type SchemaVisitor = {
    entry: (name: string, entry: SchemaEntryInput<any, any>, path: string) => void,
    section: (name: string, section: SchemaInput<any>) => void,
};
