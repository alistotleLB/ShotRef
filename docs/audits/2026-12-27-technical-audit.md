# Technical audit of ShotRef 1.19.0, 27 December 2026

Two independent audits, by Codex [Astra 6.3](2026-12-27-technical-audit-astra.md) and [Sol 6.2](2026-12-27-technical-audit-sol.md). Claude checked every finding in the code: 44 confirmed (A), 5 ideas for more speed (I), 4 not proven (U). The numbers under Astra and Sol are theirs. **Status, 29 December 2026: all 44 are fixed, in `main` since 28 December and not in 1.20.0,** each with a check named after its number (`node test/smoke.cjs --only "audit A7"`, some in `test/desktop.cjs`). Of the speed ideas, I1, I3, I4 and the photo half of I5 are in; I2 and the key search of I5 gave no gain worth having and are out. U1 to U4 got a guard each. Three review rounds by Astra and Sol found 28, 21 and 17 more problems in the fixes themselves, all corrected. A fourth round (29 December) on the corrections of the third found 11 more, 5 of them serious, also corrected; those last corrections were checked by tests only. Two of its claims were not followed: marks written by unreleased test builds, and 0.12 s once for reading a 300 MB model. The Group column says which side copy did the work.

Known and left: a project opened and saved under another name within about 1.5 s is not listed under its first name; the link to a file saved for the first time can be lost when the page is reloaded within milliseconds (Save then asks where; seen about once in 11 busy test runs); the stricter Sketchfab page reader has only seen made-up pages. Not tried: Firefox and Safari, a really full disk, a zip over 4 GB, a graphics card without half-float buffers, an update from GitHub through the new host rule, the Stop button in the Claude app.

| | Astra | Sol | Problem | Group |
|---|---|---|---|---|
| A1 | 1 |  | Opening the file that is already open and choosing Save brings the old version back | files |
| A2 | 2 | 1 | An edit made while Save runs, before opening something else, is lost | files |
| A3 | 6 |  | Undo into the previous unnamed project overwrites the new one's Recent entry | recent |
| A4 | 7 | 11 | Recent entries lose their identity when reopened (two tabs, Save as, unnamed) | recent |
| A5 | 8 | 12 | New takes and pictures don't reach Recent projects | recent |
| A6 |  | 2 | A failed IndexedDB write still deletes older Recent projects (and autosave's old assets) | recent |
| A7 |  | 3 | Web: a reload right after adding a photo or model loses that file | recent |
| A8 | 15 | 14 | An extreme seat angle in a damaged file freezes the app | scene |
| A9 | 17 |  | Shorten a shot, delete the long one, lengthen: hidden keys are thrown far out, then dropped on reopening | scene |
| A10 | 11 | 4 | Export starts before models and photos are ready | export |
| A11 | 14 | 5 | A slow import lands in the wrong shot, take or project, or in a running export | files |
| A12 | 13 |  | Export during a camera recording gives a frozen camera and a stuck recording | export |
| A13 | 12 | 8 | Every shot releases the lock between clips; its temporary shot switches can reach autosave | export |
| A14 | 23 |  | A WebM recorder failure can be saved as a finished video | export |
| A15 | 9 | 7 | scripts/ai-effort.cjs uses the real ShotRef profile | tools |
| A16 | 10 | 22 | scripts/ai-bench.cjs --name .. deletes the parent output folder | tools |
| A17 | 5 |  | A removed location photo stays inside the saved file | files |
| A18 | 27 |  | File > Save while placing an item keeps the cancelled item in the file | files |
| A19 |  | 13 | The storage-full retry brings back edits the person chose not to save | recent |
| A20 | 26 | 9 | The web page says Saved for a download the browser may have blocked | files |
| A21 | 16 |  | Very large photos, models and projects aren't stopped before they fill the memory | files |
| A22 | 25 | 30 | Cancel while the zip is packed still saves | export |
| A23 | 24 |  | A stalled MP4 encoder can't be cancelled; muxer errors escape | export |
| A24 | 32 |  | Compare distorts a take with another picture shape | export |
| A25 | 31 |  | Undo restores a Still prompt with the wrong photos | export |
| A26 |  | 28 | K adds a key to a locked item | scene |
| A27 | 29 |  | A locked item's marker can still be moved | scene |
| A28 | 28 |  | Changing the frame rate leaves the playhead and actions past the last frame | scene |
| A29 | 30 |  | Duplicating people together: the copy looks at the original person | scene |
| A30 |  | 29 | A very fast walk gives a negative stride | scene |
| A31 |  | 10 | A held camera stop overwrites the assistant's new path | scene |
| A32 | 19 | 6 | The automatic retry works on the wrong take or shot | ai |
| A33 | 18 |  | The $2 limit per answer isn't checked before a retry | ai |
| A34 |  | 27 | Play shot and angle previews on a result card act on the wrong shot | ai |
| A35 | 20 | 17 | The connector sends its key before authentication | ai |
| A36 | 21 | 18 | A cancelled connector call still changes the scene | ai |
| A37 | 22 |  | Idle connector connections never expire; "looked at the scene" is shared between clients | ai |
| A38 |  | 16 | Sketchfab models marked NoAI only on their page are offered | tools |
| A39 |  | 26 | Find a model mixes two searches, or hides later pages behind an empty one | tools |
| A40 | D1 | 20 | Electron 45.4.1 is behind 45.8.2 | last |
| A41 | D2, D3 | 32 | Packages with published warnings | last |
| A42 | 36 | 21 | A release can mix files from different builds | tools |
| A43 |  | 19 | The updater's host rule isn't applied to the updater's own session | tools |
| A44 |  | 31 | The car chase checker can overwrite its own sample | tools |
| I1 |  | 23 | Speed: keep the distance a vehicle has travelled | speed |
| I2 |  | 24 | Speed: cull wet tracks before building them | speed |
| I3 |  | 25 | Speed: a plain colour only needs its own textures analysed | speed |
| I4 | 34 |  | Speed: Recent projects list without reading whole projects | speed |
| I5 | 35 |  | Speed: free old photos, find keys faster | speed |
| U1 | 3 |  | Not proven: a project takes a missing file from another open project with the same id | files |
| U2 | 4 |  | Not proven: two versions with the same file ids show the old picture | files |
| U3 |  | 15 | Not proven: depth of field blank without half-float buffers | export |
| U4 | 33 | NV | Not proven: a zip over 4 GB can't be opened | export |
