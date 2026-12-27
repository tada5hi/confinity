/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { FormatRegistry } from 'locter';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest';
import { LoadError, readConfigFiles, readConfigFilesSync } from '../../src';

const DATA = fileURLToPath(new URL('../data/config/', import.meta.url));

const scope = globalThis as { throwingConfigRuns?: number };

async function catchAsync(fn: () => unknown) : Promise<unknown> {
    try {
        await fn();
    } catch (error) {
        return error;
    }

    throw new Error('expected a throw');
}

const TWINS = [
    ['readConfigFiles', readConfigFiles],
    ['readConfigFilesSync', readConfigFilesSync],
] as const;

describe('TypeScript config files', () => {
    it.each(TWINS)('should load syntax Node cannot strip (%s)', async (_name, read) => {
        const documents = await read('enum.ts', { cwd: DATA });

        expect(documents.map((document) => document.data)).toEqual([{ host: 'enum-host' }]);
    });

    // one file, one run: a module that failed to evaluate must not be
    // executed again by the transpiling loader
    it.each(TWINS)('should not run a config that throws a second time (%s)', async (_name, read) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'confinity-'));

        try {
            fs.copyFileSync(path.join(DATA, 'throwing.ts'), path.join(dir, 'throwing.ts'));
            delete scope.throwingConfigRuns;

            const error = await catchAsync(() => read('throwing.ts', { cwd: dir }));

            expect(error).toBeInstanceOf(LoadError);
            expect(scope.throwingConfigRuns).toEqual(1);
        } finally {
            delete scope.throwingConfigRuns;
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('the reload recipe', () => {
    let dir : string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'confinity-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function write(port: number) {
        fs.writeFileSync(path.join(dir, 'port.ts'), `export const port : number = ${port};\n`);
        fs.writeFileSync(path.join(dir, 'app.ts'), `import { port } from './port.ts';\n\nexport default { port, own: ${port} };\n`);
    }

    it('should read an edited TypeScript config and its imports fresh', async () => {
        const registry = new FormatRegistry({ module: { strategy: 'transpile', cache: false } });

        const readBoth = async () => [
            await readConfigFiles('app.ts', { cwd: dir, read: (file) => registry.read(file) }),
            readConfigFilesSync('app.ts', { cwd: dir, read: (file) => registry.readSync(file) }),
        ].map((documents) => documents[0]?.data);

        write(1);

        expect(await readBoth()).toEqual([{ port: 1, own: 1 }, { port: 1, own: 1 }]);

        write(2);

        expect(await readBoth()).toEqual([{ port: 2, own: 2 }, { port: 2, own: 2 }]);
    });

    it.each(['mjs', 'cjs'])('should unwrap the default export of a JavaScript config (.%s)', async (extension) => {
        const registry = new FormatRegistry({ module: { strategy: 'transpile', cache: false } });
        const file = `app.${extension}`;

        fs.writeFileSync(
            path.join(dir, file),
            extension === 'mjs' ? 'export default { port: 1 };\n' : 'module.exports = { port: 1 };\n',
        );

        const [document] = await readConfigFiles(file, { cwd: dir, read: (filePath) => registry.read(filePath) });
        const [documentSync] = readConfigFilesSync(file, { cwd: dir, read: (filePath) => registry.readSync(filePath) });

        expect(document?.data).toEqual({ port: 1 });
        expect(documentSync?.data).toEqual({ port: 1 });
    });
});
