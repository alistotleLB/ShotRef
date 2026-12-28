/* The record of one packaging run: which commit it was built from and exactly which files came out of it. dist-win.mjs writes it as
 * release/build.json at its end; publish-release.mjs refuses to publish unless the files are still those and the commit is the one being
 * released, and puts it in the release; publish-web.mjs checks the page it downloads against it. File names, sizes and hashes only. */
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';

export const RECORD = 'release/build.json';
/* what a release is made of */
export const releaseFiles = v => ['release/latest.yml', `release/ShotRef-Setup-${v}.exe`, `release/ShotRef-Setup-${v}.exe.blockmap`, `release/ShotRef-${v}-portable.exe`, 'dist/ShotRef.html', 'dist/version.json'];
/* what the installed app can't do without: inside app.asar, and beside it. The Poly Pizza key: only that it is there, never what is in it */
const PACKED = ['package.json', 'dist/ShotRef.html', 'electron/main.cjs', 'electron/preload.cjs', 'electron/whats-new.json', 'electron/polypizza-key.txt', 'node_modules/electron-updater/package.json', 'node_modules/@anthropic-ai/sdk/package.json'];
const BESIDE = ['app.asar', 'app-update.yml', 'connector/ShotRef.mcpb', 'connector/bridge.cjs'];

const sha = (buf, kind = 'sha256', as = 'hex') => createHash(kind).update(buf).digest(as);
/* an installer is over 100 MB: read in pieces */
const digest = (file, kind = 'sha256', as = 'hex') => new Promise((res, rej) => { const h = createHash(kind); createReadStream(file).on('data', d => h.update(d)).on('error', rej).on('end', () => res(h.digest(as))); });
const lastName = f => f.split('/').pop();

/* the unpacked app the installers were made from (release/win-unpacked/resources): what is missing in it, and the page it carries */
export function lookInside(resources) {
  const missing = BESIDE.filter(f => !existsSync(path.join(resources, f))); let page = null;
  if (!missing.includes('app.asar')) {
    const asar = createRequire(import.meta.url)('@electron/asar'), file = path.join(resources, 'app.asar');
    const names = new Set(asar.listPackage(file, { isPack: false }).map(n => n.replace(/\\/g, '/').replace(/^\//, '')));
    missing.push(...PACKED.filter(f => !names.has(f))); if (names.has('dist/ShotRef.html')) page = sha(asar.extractFile(file, path.join('dist', 'ShotRef.html')));
    asar.uncache(file);
  }
  return { missing, page };
}

/* the record itself. commit and clean: as they were when the run began */
export async function makeRecord(root, { version, commit, clean, resources = path.join(root, 'release/win-unpacked/resources') }) {
  const files = {};
  for (const f of releaseFiles(version)) files[lastName(f)] = { size: statSync(path.join(root, f)).size, sha256: await digest(path.join(root, f)) };
  return { app: 'ShotRef', version, commit, clean, built: new Date().toISOString(), inside: lookInside(resources), files };
}

/* the update feed as electron-builder writes it: the installer's name, sha512 and size, which installed copies check a download against */
export function readFeed(text) {
  const one = re => { const m = re.exec(text); return m ? m[1].trim().replace(/^(['"])(.*)\1$/, '$2') : null; };
  return { version: one(/^version:(.*)$/m), url: one(/^\s+- url:(.*)$/m), sha512: one(/^\s+sha512:(.*)$/m), size: Number(one(/^\s+size:(.*)$/m)), path: one(/^path:(.*)$/m), pathSha512: one(/^sha512:(.*)$/m) };
}

const AGAIN = ' Run "npm run dist:win" again.';
/* the commit a tag on GitHub names, from `git ls-remote origin refs/tags/<tag> refs/tags/<tag>^{}`, or null when it isn't there. An annotated tag
   has an id of its own; its ^{} line is the commit */
export function remoteTagCommit(text, tag) {
  const at = Object.fromEntries(String(text).split(/\r?\n/).filter(Boolean).map(l => l.split(/\s+/).reverse()));
  return at['refs/tags/' + tag + '^{}'] || at['refs/tags/' + tag] || null;
}

/* everything that keeps this build from being released as version from commit head: a list of plain sentences, empty when it is fine */
export async function releaseProblems(root, version, head) {
  const files = releaseFiles(version), missing = files.filter(f => !existsSync(path.join(root, f)));
  if (missing.length) return ['Missing: ' + missing.join(', ') + '. Run "npm run dist:win" first (and check that package.json says version ' + version + ').'];
  let r; try { r = JSON.parse(readFileSync(path.join(root, RECORD), 'utf8')); } catch (e) { r = null; }
  if (!r || r.app !== 'ShotRef' || !r.files || !r.inside) return ['There is no record of the packaging run (' + RECORD + '), so nobody can tell what these files were built from.' + AGAIN];
  const bad = [];
  if (r.version !== version) bad.push('The packaged files are version ' + r.version + ', not ' + version + '.' + AGAIN);
  if (r.commit !== head) bad.push('The packaged files were built from commit ' + String(r.commit).slice(0, 7) + ', and this release would be ' + String(head).slice(0, 7) + '.' + AGAIN);
  if (r.clean !== true) bad.push('The packaged files were built with uncommitted changes in the folder. Commit them first.' + AGAIN);
  if (bad.length) return bad;
  for (const f of files) { const was = r.files[lastName(f)], file = path.join(root, f); if (!was || statSync(file).size !== was.size || await digest(file) !== was.sha256) bad.push(f + ' is not the file the packaging run made.' + AGAIN); }
  if (r.inside.missing.length) bad.push('The packaged app lacks ' + r.inside.missing.join(', ') + '.');
  if (r.inside.page !== (r.files['ShotRef.html'] || {}).sha256) bad.push('The page inside the packaged app is not dist/ShotRef.html.' + AGAIN);
  const setup = `ShotRef-Setup-${version}.exe`, feed = readFeed(readFileSync(path.join(root, 'release/latest.yml'), 'utf8')), exe = path.join(root, 'release', setup), h = await digest(exe, 'sha512', 'base64');
  if (feed.version !== version || feed.url !== setup || feed.path !== setup || feed.sha512 !== h || feed.pathSha512 !== h || feed.size !== statSync(exe).size) bad.push('release/latest.yml does not describe ' + setup + ', so installed copies would refuse the update.' + AGAIN);
  return bad;
}

/* the web page's two files, downloaded from the release, against the record in the same release. tagged: the commit the release's tag is on */
export function webProblems(record, version, tagged, got) {
  if (!record || record.app !== 'ShotRef' || !record.files) return ['The release\'s build.json can\'t be read.'];
  const bad = [];
  if (record.version !== version || record.commit !== tagged) bad.push('The release\'s build.json is for ' + record.version + ' at ' + String(record.commit).slice(0, 7) + ', not for ' + version + ' at ' + String(tagged).slice(0, 7) + '.');
  for (const [name, buf] of Object.entries(got)) if (sha(buf) !== (record.files[name] || {}).sha256) bad.push('The release\'s ' + name + ' is not the file that was packaged with it.');
  return bad;
}
