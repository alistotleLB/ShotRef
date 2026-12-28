/* Puts a released ShotRef on its web page, https://alistotlelb.github.io/ShotRef/ (GitHub Pages, branch gh-pages).
 *   npm run publish:web                the GitHub release of package.json's version; publish-release.mjs runs this by itself at its end
 *   npm run publish:web -- --dry-run   everything except the push
 *   npm run publish:web -- --allow-older   puts an older release over a newer page (a way back from a bad release); without it that stops
 * The files come from the release, never from dist/: the web page is exactly what was released and tested. Open pages find out from
 * version.json (src/web-updates.js). Needs the GitHub CLI (gh), logged in. Nothing on this computer's branches changes. */
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import notes from '../electron/notes.cjs';
import { webProblems } from './release-files.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'alistotleLB/ShotRef', PAGE = 'https://alistotlelb.github.io/ShotRef/';
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const tag = 'v' + version, dry = process.argv.includes('--dry-run');
const run = (cmd, args, cwd = root, env = process.env) => execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sha = buf => createHash('sha256').update(buf).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Stop extends Error {}
const stop = m => { throw new Stop(m); };
const get = async file => { const r = await fetch(PAGE + file + '?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; };

const tmp = mkdtempSync(path.join(tmpdir(), 'shotref-web-'));
try {
  /* who the commit is from: public, so never a personal address */
  const name = run('git', ['config', 'user.name']), email = run('git', ['config', 'user.email']);
  if (!/@users\.noreply\.github\.com$/i.test(email)) stop('git\'s user.email here is not the GitHub no-reply address, and this commit would be public. Set it first: git config user.email <id>+<name>@users.noreply.github.com');

  let rel;
  try { rel = JSON.parse(run('gh', ['release', 'view', tag, '-R', REPO, '--json', 'isDraft,assets'])); } catch (e) { stop('No release ' + tag + ' found on GitHub, or gh is not logged in (gh auth status). The web page only gets released versions.'); }
  if (rel.isDraft) stop(tag + ' is still a draft. Publish it on GitHub first, then run this again.');
  const lacks = ['ShotRef.html', 'version.json'].filter(f => !rel.assets.some(a => a.name === f));
  if (lacks.length) stop('Release ' + tag + ' has no ' + lacks.join(' and no ') + '. ' + (lacks.includes('version.json') ? 'Releases have it from the first one made with this script on; the web page can\'t announce an older one.' : '') + ' Nothing was changed.');
  run('gh', ['release', 'download', tag, '-R', REPO, '-p', 'ShotRef.html', '-p', 'version.json', '-D', tmp]);

  const html = readFileSync(path.join(tmp, 'ShotRef.html')), news = JSON.parse(readFileSync(path.join(tmp, 'version.json'), 'utf8'));
  if (!html.includes('<meta name="version" content="' + version + '">')) stop('The release\'s ShotRef.html is not version ' + version + '.');
  if (news.version !== version || !Array.isArray(news.notes) || !news.notes.some(n => n.version === version)) stop('The release\'s version.json is not for ' + version + ', or has no What\'s new for it.');
  /* the page belongs to the same packaging run as the installers, built from the commit the release is tagged on. Releases up to 1.19.0 have no record */
  if (rel.assets.some(a => a.name === 'build.json')) {
    run('gh', ['release', 'download', tag, '-R', REPO, '-p', 'build.json', '-D', tmp]);
    let record = null; try { record = JSON.parse(readFileSync(path.join(tmp, 'build.json'), 'utf8')); } catch (e) { /* told below */ }
    const bad = webProblems(record, version, run('gh', ['api', 'repos/' + REPO + '/commits/' + tag, '--jq', '.sha']), { 'ShotRef.html': html, 'version.json': readFileSync(path.join(tmp, 'version.json')) });
    if (bad.length) stop(bad.join(' ') + ' Nothing was changed.');
  } else if (notes.verCmp(version, '1.19.0') > 0) stop('Release ' + tag + ' has no build.json, the record of what it was built from. Nothing was changed.');
  if (/[\w.+-]+@(gmail|outlook|hotmail|yahoo|icloud)\./i.test(html.toString('utf8') + JSON.stringify(news))) stop('A personal email address is in the released page. Nothing was changed.');

  const site = path.join(tmp, 'site');
  run('git', ['clone', '--quiet', '--depth', '1', '--branch', 'gh-pages', '--single-branch', 'https://github.com/' + REPO + '.git', site]);
  run('git', ['config', 'user.name', name], site); run('git', ['config', 'user.email', email], site); run('git', ['config', 'core.autocrlf', 'false'], site);
  /* what is there now, from the branch itself: the page before version.json existed was 1.16.0 */
  const nowFile = path.join(site, 'version.json'); let now = '1.16.0';
  if (existsSync(nowFile)) { try { now = JSON.parse(readFileSync(nowFile, 'utf8')).version; } catch (e) { now = null; } }
  if (!process.argv.includes('--allow-older')) {
    if (!/^\d+\.\d+\.\d+$/.test(String(now))) stop('Can\'t tell which version the web page has now (its version.json is damaged). Nothing was changed. To replace it anyway: npm run publish:web -- --allow-older');
    if (notes.verCmp(now, version) > 0) stop('The web page already has the newer version ' + now + ', so ' + version + ' was not put over it. To go back to the older one on purpose: npm run publish:web -- --allow-older');
  }
  copyFileSync(path.join(tmp, 'ShotRef.html'), path.join(site, 'index.html')); copyFileSync(path.join(tmp, 'version.json'), path.join(site, 'version.json')); writeFileSync(path.join(site, '.nojekyll'), '');
  run('git', ['add', 'index.html', 'version.json', '.nojekyll'], site);
  const changed = run('git', ['diff', '--cached', '--name-only'], site);
  if (dry) console.log('Dry run: ' + tag + ' would be put on the web page (' + (changed ? 'changes: ' + changed.split('\n').join(', ') : 'it is there already') + '). Nothing was pushed.');
  else {
    if (changed) {
      /* both identities by hand: GIT_AUTHOR_* and GIT_COMMITTER_* in the environment beat git's own settings. Then the commit itself is looked at */
      run('git', ['commit', '--quiet', '-m', 'ShotRef ' + version], site, { ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
      if (run('git', ['log', '-1', '--format=%ae %ce'], site) !== email + ' ' + email) stop('The commit for the web page doesn\'t carry the GitHub no-reply address. Nothing was pushed.');
      run('git', ['push', '--quiet', 'origin', 'gh-pages'], site); console.log('Pushed. Waiting for the page to change (usually a minute or two)…');
    }
    let live = false; const want = [['', sha(html)], ['version.json', sha(readFileSync(path.join(tmp, 'version.json')))]];
    for (const t0 = Date.now(); !live && Date.now() - t0 < 10 * 60000;) {
      try { live = true; for (const [f, h] of want) { const b = await get(f); if (!b || sha(b) !== h) { live = false; break; } } } catch (e) { live = false; }
      if (!live) await sleep(10000);
    }
    if (!live) stop('The files are pushed, but ' + PAGE + ' still shows the old version after 10 minutes. Look at the repository\'s Actions tab (pages build), then run this again: it only checks.');
    console.log('Done. ' + PAGE + ' is ShotRef ' + version + ', the same file as the release.');
  }
} catch (e) {
  console.error('\nWeb page: ' + (e instanceof Stop ? e.message : String((e && e.stderr) || (e && e.message) || e).trim()) + '\n');
  process.exitCode = 1;
} finally { try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* a leftover temp folder is harmless */ } }
