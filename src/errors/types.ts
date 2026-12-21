/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * One reason a configuration was refused. `message` never contains the
 * offending value, which may be a secret: only variable names, document
 * paths and file paths.
 */
export type ConfigIssue = {
    /**
     * The absolute document path of the key.
     */
    path: string,
    /**
     * The key's environment variable, when it declares one.
     */
    env?: string,
    /**
     * `env`: the variable (or its `*_FILE`) could not be read; `invalid`: the
     * validator refused the value; `required`: no source supplied the key;
     * `group`: other keys of its group are set, this one is not.
     */
    code: 'invalid' | 'required' | 'group' | 'env',
    message: string
};
