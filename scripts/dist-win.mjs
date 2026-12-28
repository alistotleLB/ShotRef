/* npm run dist:win: one packaging run. Builds the page, packs the Windows installers into release/ (electron-builder, never published from
 * here), then writes release/build.json: the commit and exactly the files that came out (scripts/release-files.mjs). A run that stops
 * half way leaves no record, so publish-release.mjs can't take its files for a finished build. */
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { RECORD, makeRecord } from './release-files.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const state = () => ({ commit: git('rev-parse', 'HEAD'), clean: !git('status', '--porcelain') });
const node = (...a) => execFileSync(process.execPath, a, { cwd: root, stdio: 'inherit' });

const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')), before = state();
rmSync(path.join(root, RECORD), { force: true });
try {
  node('build.mjs');
  node(createRequire(import.meta.url).resolve('electron-builder/cli.js'), '--win', '--publish', 'never');
} catch (e) { console.error('\nPackaging stopped (see above). There is no finished build in release/.\n'); process.exit(1); }
const after = state(), record = await makeRecord(root, { version, commit: before.commit, clean: before.clean && after.clean && after.commit === before.commit });
writeFileSync(path.join(root, RECORD), JSON.stringify(record, null, 2) + '\n');
console.log('\nPackaged ShotRef ' + version + ' from ' + record.commit.slice(0, 7) + ' (' + RECORD + ').');
if (!record.clean) console.log('The folder had uncommitted changes or changed meanwhile: fine for trying it out, but npm run publish:win will refuse these files.');
if (record.inside.missing.length) console.log('Missing in the packaged app: ' + record.inside.missing.join(', ') + '. npm run publish:win will refuse these files.');
