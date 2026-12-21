/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { SchemaKey } from '../../schema/walk';

/**
 * Whether a source supplied a key: a file, the environment or the
 * overrides, never a default.
 */
export type SchemaPresence = {
    isSupplied: (key: SchemaKey) => boolean,
};

/**
 * A key a partly supplied group lacks, with the other keys of its group.
 */
export type SchemaGroupMissing = {
    key: SchemaKey,
    others: SchemaKey[],
};
