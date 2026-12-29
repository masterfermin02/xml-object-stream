// Packs the library, installs it in an empty project and uses it the way a user would.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const project = mkdtempSync(join(tmpdir(), 'xml-each-e2e-'));

function run(command, args, cwd = project) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

try {
  const [{ filename }] = JSON.parse(
    run('npm', ['pack', '--json', '--pack-destination', project], root),
  );
  writeFileSync(join(project, 'package.json'), '{ "private": true }');
  run('npm', ['install', '--no-audit', '--no-fund', `./${filename}`]);
  cpSync(join(root, 'e2e/fixtures'), project, { recursive: true });

  // Types resolve for ESM and CommonJS users.
  run(process.execPath, [
    join(root, 'node_modules/typescript/bin/tsc'),
    ...['--noEmit', '--strict', '--module', 'nodenext', '--target', 'es2023'],
    ...['--typeRoots', join(root, 'node_modules/@types'), '--types', 'node'],
    ...['types-esm.mts', 'types-cjs.cts'],
  ]);
  console.log('ok types');

  // The heap limit is far below what the uncompressed feed needs in memory.
  for (const script of ['esm.mjs', 'cjs.cjs']) {
    console.log(run(process.execPath, ['--max-old-space-size=32', script]).trim());
  }
} finally {
  rmSync(project, { recursive: true, force: true });
}
