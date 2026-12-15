/* Quiet windows, for test runs only and optional: with SHOTREF_TEST_QUIET=1 in the environment the app's windows never come in
 * front of the owner's work or take keyboard focus. test/desktop.cjs no longer sets it (Ali, 2026-12-15: visible windows test the real thing). A packaged build ignores the variable, and without it every
 * call below does exactly what the app did before (show, focus).
 * Quiet windows are still real, shown windows at their real place and size (so the placement, maximize and message
 * box checks still prove the real thing), but: fully transparent (opacity 0), click-through, never focusable (which on
 * Windows also keeps them off the taskbar), shown with showInactive (show for a modal box), and never focused. Chromium's occlusion tracking
 * is off so a window behind other windows keeps drawing (requestAnimationFrame) as if it were in view. */
const { app } = require('electron');

const on = !app.isPackaged && process.env.SHOTREF_TEST_QUIET === '1';
if (on) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const quiet = {
  on,
  /* extra BrowserWindow options */
  opts: () => (on ? { focusable: false, opacity: 0 } : {}),
  show(win) {
    if (!on) { win.show(); return; }
    win.setIgnoreMouseEvents(true);
    win.setOpacity(0);
    /* Electron's showInactive does nothing for a modal window: show() it (focusable: false keeps it from taking focus) */
    if (win.isModal()) win.show(); else win.showInactive();
  },
  /* maximize, as the app does on ready-to-show; quiet: shown inactive first so maximize cannot activate it */
  maximize(win) {
    if (on && !win.isVisible()) quiet.show(win);
    win.maximize();
  },
  focus(win) { if (!on) win.focus(); },
};
module.exports = quiet;
