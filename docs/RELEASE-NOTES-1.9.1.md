## ShotRef 1.9.1

A fix release for updates.

- **Later works.** Choosing **Later** on a downloaded update now really installs it the next time you close ShotRef, without opening it again. (Before, Later did nothing and the update waited for the next check.)
- **One message at a time.** Clicking **Check for updates** several times shows one message, not a pile of them.
- **Clearer messages.** A failed update check says plainly what went wrong, and the portable version gives you the download address if it cannot open your browser.

These fixes are in the updater itself, so you see them from the update after this one. Installed copies offer 1.9.1 by themselves (or use **Help, Check for updates…**).

### Download

| You want | File |
|---|---|
| Windows app with installer (updates itself) | `ShotRef-Setup-1.9.1.exe` |
| Windows app, no install | `ShotRef-1.9.1-portable.exe` |
| Any computer with Chrome or Edge | `ShotRef.html` |

The Windows builds are not code-signed yet, so SmartScreen may say "Windows protected your PC". Click **More info**, then **Run anyway**.

`latest.yml` and the `.blockmap` file are what the in-app updater reads. You can ignore them.
