/*
 * Throws from executed code, after a side effect a test can count.
 */
const scope = globalThis as { throwingConfigRuns?: number };

scope.throwingConfigRuns = (scope.throwingConfigRuns ?? 0) + 1;

throw new SyntaxError('thrown by the config');
