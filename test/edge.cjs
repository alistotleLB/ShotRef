/* The one place a test, picture or script starts Edge or Chrome (Ali, 2026-12-20: test browsers never download anything, his internet
 * data is limited). OFFLINE turns off Edge's own downloads (components, extensions, sync) and sends every host but this computer
 * nowhere; the pages are served from 127.0.0.1. A job that really needs a website leaves out only the last switch.
 * The check "only test/edge.cjs starts a browser" (test/smoke.cjs) fails when any other file calls chromium.launch itself. */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');

const OFFLINE = ['--disable-component-update', '--disable-background-networking', '--disable-extensions', '--disable-sync', '--disable-default-apps',
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost'];

/* test-edge.exe (24 December 2026) is Ali's shared starter: Edge on its own invisible desktop, so Explorer doesn't keep a copy of every page's icon and break,
 * and closed with the run however it ends. */
/* SHOTREF_BROWSER, else test-edge.exe, else the installed Edge, else Chrome (never a downloaded browser) */
function browserPath() {
  const list = [process.env.SHOTREF_BROWSER, path.join(require('os').homedir(), '.claude/bin/test-edge.exe'), 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
  const found = list.find(p => fs.existsSync(p));
  if (!found) throw new Error('No browser found. Set SHOTREF_BROWSER to msedge.exe or chrome.exe');
  return found;
}

function launchBrowser(extra = []) {
  return chromium.launch({ executablePath: browserPath(), headless: true, args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...OFFLINE, ...extra] });
}

/* files under test/ and scripts/ that start a browser without this launcher */
function ownLaunchers(root) {
  const bad = [];
  for (const dir of ['test', 'scripts']) {
    let names = [];
    try { names = fs.readdirSync(path.join(root, dir)); } catch (e) { continue; }
    for (const n of names) {
      if (!/\.(c|m)?js$/.test(n) || (dir === 'test' && n === 'edge.cjs')) continue;
      const text = fs.readFileSync(path.join(root, dir, n), 'utf8');
      if (/chromium\s*\.\s*launch/.test(text) || /msedge\.exe|chrome\.exe/.test(text)) bad.push(dir + '/' + n);
    }
  }
  return bad;
}

module.exports = { OFFLINE, browserPath, launchBrowser, ownLaunchers };
