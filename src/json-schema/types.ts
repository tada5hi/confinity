/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

export type SchemaJSONSchemaOptions = {
    title: string,
    /**
     * The annotation key a property names its environment variable under.
     *
     * default: 'x-env'
     */
    envKey?: string
};
