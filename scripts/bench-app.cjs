/* What scripts/ai-effort.cjs and scripts/ai-bench.cjs share: ShotRef started with a temporary profile of its own, the folder a run writes to,
 * and the check of a dollar limit. */
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.join(__dirname, '..');

const killTree = app => { try { const pid = app.process().pid; if (process.platform === 'win32') require('child_process').execSync('taskkill /T /F /PID ' + pid, { stdio: 'ignore' }); else process.kill(pid); } catch (e) { /* gone */ } };
const REAL = () => path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'shotref');
const start = profile => require('playwright-core')._electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + profile], cwd: ROOT, env: { ...process.env, SHOTREF_TEST_QUIET: '1' } });
const PREFIX = 'shotref-bench-';
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const wipe = dir => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });

/* runs use(app) in ShotRef with a profile of its own (never the owner's autosave, Recent projects or open window). withKey: it holds a copy of
   the stored key (shotref-ai.json, and Chromium's Local State, whose key unlocks it for this Windows user); a dry run gets none. However it
   ends (the start fails too, or Ctrl+C), ShotRef is closed and the profile deleted. The names carry the process number, so the next run clears
   what a killed one left. launch, from and tmp are for the checks. */
async function withApp({ withKey, launch = start, from = REAL(), tmp = os.tmpdir() }, use) {
  for (const n of fs.readdirSync(tmp)) { const m = /^shotref-bench-(\d+)-/.exec(n); if (m && !alive(+m[1])) try { fs.rmSync(path.join(tmp, n), { recursive: true, force: true }); } catch (e) { /* next time */ } }
  let app = null, profile = null;
  const end = () => { if (app) killTree(app); };
  const stop = () => { end(); try { if (profile) wipe(profile); } catch (e) { /* the next run clears it */ } process.exit(130); };
  process.once('SIGINT', stop);
  try {
    profile = fs.mkdtempSync(path.join(tmp, PREFIX + process.pid + '-'));
    if (withKey) for (const f of ['shotref-ai.json', 'Local State']) if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(profile, f));
    app = await launch(profile);
    return await use(app);
  } finally {
    process.removeListener('SIGINT', stop); end();
    if (app) await new Promise(r => setTimeout(r, 800)); /* Windows lets go of the files a moment later */
    if (profile) try { wipe(profile); } catch (e) { console.log('The temporary profile could not be deleted, delete it by hand' + (withKey ? ' (it holds a copy of the key)' : '') + ': ' + profile); }
  }
}

/* a run's name is one plain folder name, the same on every computer: no '.' or '..', slashes, names Windows keeps for itself, or a dot at the end */
const runName = n => typeof n === 'string' && /^[\w.-]{1,60}$/.test(n) && !/^\.|\.$/.test(n) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n);
const MARK = '.ai-bench-run';
/* dist/bench/<name>, empty and ready; replaces only an earlier run of ai-bench.cjs (its marker, or its report), one with a report only with force */
function runFolder(bench, name, force) {
  if (!runName(name)) throw new Error('Give the run a name: --name baseline (letters, digits, . - _; not starting or ending with a dot).');
  const dir = path.join(bench, name);
  if (path.dirname(path.resolve(dir)) !== path.resolve(bench)) throw new Error('A run has its folder directly in dist/bench.');
  let st = null; try { st = fs.lstatSync(dir); } catch (e) { /* new */ }
  if (st) {
    let report = null; try { report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')); } catch (e) { /* none */ }
    const ours = st.isDirectory() && (fs.existsSync(path.join(dir, MARK)) || !!(report && report.set && Array.isArray(report.runs)) || !fs.readdirSync(dir).length);
    if (!ours) throw new Error('dist/bench/' + name + ' is not a run of this script, so it stays. Choose another --name.');
    if (fs.existsSync(path.join(dir, 'report.json')) && !force) throw new Error('dist/bench/' + name + ' already has a report. Choose another --name, or add --force to replace it.');
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, MARK), '');
  return dir;
}

/* a limit in dollars, or null when it isn't one: a mistyped limit must never switch the spending stop off */
const dollars = v => { const n = typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(n) && n >= 0 ? n : null; };

module.exports = { ROOT, withApp, runName, runFolder, dollars };
