/* How windows open in test runs only. A packaged build ignores both switches, and without them every call below does
 * exactly what the app does for real (show, focus).
 *
 * Behind (SHOTREF_TEST_BEHIND=1, which test/desktop.cjs sets; Ali's rule, 2026-12-16): real, visible windows at their real
 * place and size, opened behind all of the owner's windows without taking focus, so he can keep working. A window is
 * shown see-through and inactive, sent to the bottom of the stack (~/.claude/bin/send-to-back.ps1, skipped when that
 * script isn't there), then made opaque. Electron's showInactive does nothing for a modal window, so a modal message box
 * is unfocusable in this mode and shown with show(). Chromium's occlusion tracking and background throttling are off so a
 * covered window keeps drawing (requestAnimationFrame) as if it were in view.
 *
 * Quiet (SHOTREF_TEST_QUIET=1, set by hand, optional; wins over Behind): fully transparent, click-through, never
 * focusable (which on Windows also keeps them off the taskbar), shown inactive and never focused. */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

const test = !app.isPackaged;
const on = test && process.env.SHOTREF_TEST_QUIET === '1';
const behind = test && !on && process.env.SHOTREF_TEST_BEHIND === '1';
if (on || behind) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (behind) app.commandLine.appendSwitch('disable-renderer-backgrounding');

const TO_BACK = path.join(os.homedir(), '.claude', 'bin', 'send-to-back.ps1');
const canSendBack = behind && process.platform === 'win32' && fs.existsSync(TO_BACK);

function hwnd(win) {
  const b = win.getNativeWindowHandle();
  return String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0));
}
/* send the window to the bottom of the stack without activating it, then make it opaque */
function toBack(win) {
  const done = () => { if (!win.isDestroyed()) win.setOpacity(1); };
  if (!canSendBack) { done(); return; }
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', TO_BACK, '-Hwnd', hwnd(win)],
    { windowsHide: true }, done);
}

const quiet = {
  on,
  behind,
  /* extra BrowserWindow options (modal: a message box with an owner) */
  opts: (modal) => (on ? { focusable: false, opacity: 0 } : behind ? { opacity: 0, ...(modal ? { focusable: false } : {}) } : {}),
  /* extra webPreferences */
  web: () => (behind ? { backgroundThrottling: false } : {}),
  show(win) {
    if (!on && !behind) { win.show(); return; }
    if (on) win.setIgnoreMouseEvents(true);
    if (behind && win.isVisible()) { toBack(win); return; } /* already shown (maximize did it): showing again would restore it */
    win.setOpacity(0);
    /* Electron's showInactive does nothing for a modal window: show() it (focusable: false keeps it from taking focus) */
    if (win.isModal()) win.show(); else win.showInactive();
    if (behind) toBack(win);
  },
  /* maximize, as the app does on ready-to-show; test runs: shown inactive first so maximize cannot activate it */
  maximize(win) {
    if ((on || behind) && !win.isVisible()) quiet.show(win);
    win.maximize();
  },
  focus(win) { if (!on && !behind) win.focus(); },
};
module.exports = quiet;
