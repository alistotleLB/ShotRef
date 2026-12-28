/* Publishes the Windows build in release/ as a GitHub release, so installed copies of ShotRef offer the update.
 *   1. raise "version" in package.json
 *   2. npm run dist:win          (builds the installer and latest.yml in release/, and release/build.json, the record of that run)
 *   3. npm run publish:win       (this script; at its end it puts the release on the web page too, scripts/publish-web.mjs)
 * It publishes only the files of one packaging run, built from exactly the commit that is released (scripts/release-files.mjs).
 * Optional: write docs/RELEASE-NOTES-<version>.md first; otherwise GitHub writes notes from the commits since the last release.
 * Needs the GitHub CLI (gh), logged in. Add --draft to review the release on GitHub before it goes out. */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { RECORD, releaseFiles, releaseProblems, remoteTagCommit } from './release-files.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const tag = 'v' + version;
const draft = process.argv.includes('--draft');
const fail = m => { console.error('\n' + m + '\n'); process.exit(1); };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts }).trim();

try { run('gh', ['--version']); } catch { fail('The GitHub CLI (gh) is not available. Install it from https://cli.github.com and run "gh auth login".'); }
let exists = true;
try { run('gh', ['release', 'view', tag, '--json', 'tagName']); } catch { exists = false; }
if (exists) fail('Release ' + tag + ' already exists. Raise the version in package.json, then run "npm run dist:win" again.');

const status = run('git', ['status', '--porcelain']);
if (status) fail('There are uncommitted changes:\n' + status + '\nCommit and push them first, so the release matches the code.');
run('git', ['fetch', 'origin', 'main']);
const head = run('git', ['rev-parse', 'HEAD']); /* the release is tagged on exactly this commit */
if (head !== run('git', ['rev-parse', 'origin/main'])) fail(run('git', ['rev-list', '--count', 'origin/main..HEAD']) !== '0'
  ? 'There are commits here that are not on GitHub\'s main yet. Push them there first.'
  : 'GitHub\'s main has newer commits than this folder. Run "git pull", then "npm run dist:win" again, so the release is what is on GitHub.');

/* a tag that is there already keeps its commit, whatever --target says: the files would go out under older code */
const tagged = remoteTagCommit(run('git', ['ls-remote', 'origin', 'refs/tags/' + tag, 'refs/tags/' + tag + '^{}']), tag);
if (tagged && tagged !== head) fail('The tag ' + tag + ' is on GitHub already, on another commit (' + tagged.slice(0, 7) + ', this folder is at ' + head.slice(0, 7) + '). Nothing was uploaded. Raise the version in package.json, then run "npm run dist:win" again.');

const problems = await releaseProblems(root, version, head);
if (problems.length) fail(problems.join('\n'));
if (JSON.parse(readFileSync(path.join(root, 'dist/version.json'), 'utf8')).version !== version || !readFileSync(path.join(root, 'dist/ShotRef.html'), 'utf8').includes('<meta name="version" content="' + version + '">')) fail('dist/ is not version ' + version + '. Run "npm run dist:win" again.');
const files = [...releaseFiles(version), RECORD]; /* the record goes along: publish-web.mjs checks the page against it */

const notes = path.join(root, `docs/RELEASE-NOTES-${version}.md`);
const args = ['release', 'create', tag, '--target', head, '--title', 'ShotRef ' + version, ...(existsSync(notes) ? ['--notes-file', notes] : ['--generate-notes']), ...(draft ? ['--draft'] : []), ...files.map(f => path.join(root, f))];
console.log('Publishing ' + tag + (draft ? ' as a draft' : '') + ' with ' + files.length + ' files (about 230 MB, this takes a few minutes)…');
console.log(run('gh', args, { stdio: ['ignore', 'pipe', 'inherit'] }));
console.log(draft ? 'Draft created. Publish it on GitHub when you are happy with it.' : 'Done. Installed copies of ShotRef will offer this update the next time they check.');
if (!draft) {
  console.log('\nNow the web page…');
  try { execFileSync(process.execPath, [path.join(root, 'scripts/publish-web.mjs')], { cwd: root, stdio: 'inherit' }); }
  catch { console.error('The release itself is fine: ' + tag + ' is out, and installed copies will offer it. Only the web page was not finished. To try again: npm run publish:web'); process.exitCode = 1; }
} else console.log('The web page stays as it is until the draft is published: then run "npm run publish:web".');
