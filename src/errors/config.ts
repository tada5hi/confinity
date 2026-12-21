/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { ConfinityError } from './base';
import type { ConfigIssue } from './types';

function formatIssue(issue: ConfigIssue) : string {
    const subject = issue.env ? `${issue.env} / "${issue.path}"` : `"${issue.path}"`;

    return `- ${subject}: ${issue.message}`;
}

/**
 * A configuration was refused. Carries EVERY issue found in one load (a
 * variable that could not be read, a rejected value, a missing required key,
 * an incomplete group), so an operator fixes a deployment in one pass.
 */
export class ConfigError extends ConfinityError {
    readonly issues : ConfigIssue[];

    constructor(issues: ConfigIssue[]) {
        super(['The configuration is invalid:', ...issues.map((issue) => formatIssue(issue))].join('\n'));

        this.issues = issues;
    }
}
