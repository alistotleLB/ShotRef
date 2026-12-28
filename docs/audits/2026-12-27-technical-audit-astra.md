<!-- Astra 6.3, ultra, read-only audit of 1.19.0 (de4c07a), 2026-12-27, word for word. Checked list: 2026-12-27-technical-audit.md. Line numbers are those of de4c07a. -->
# ShotRef 1.19.0 — technical audit

**My recommendation is to fix the project-saving and export problems before releasing the next version.** The most serious finding is that choosing **Save** when reopening the current file can leave the editor displaying the old version, marked as saved, and subsequently overwrite the work the user just saved.

I found **36 problems worth addressing**. The most consequential ones concern project identity, assets crossing between projects, and exporting a scene while it is still changing.

I confirmed that the checkout is `main` at `de4c07a`, and the camera-path worktree is at `1c89684`. The working tree was clean before and after the review. I changed nothing. This was a source audit with small, read-only Node checks and published advisory research. I did not run ShotRef, its build or its test suite.

The evidence and coverage limitations are detailed at the end. I have excluded the camera-path faults already recorded in the handoff and the other known problems listed in the brief's reference documents.

## High severity

### 1. Reopening the current project can undo the Save the user just requested
**High · High confidence · Defect**

- **Location** — `electron/main.cjs:132–137,169–201,271–275`, `readProject`, `shotref:save-project`. `src/main.js:9730–9754,12748–12752`, `loadProjectText`, `guardUnsaved`.
- **Trigger** — Open a saved project A, edit it, choose File → Open and select A again. Choose Save when asked.
- **Result** — The saved changes should remain on screen. Electron has already read the old file before asking the question. The callback installs that old copy after saving the new one, starts a fresh undo history and clears the unsaved mark.
- **Evidence** — The next Save can overwrite the newer file without a conflict warning because the main process also accepts its own last write time at line 183.
- **Fix** — Recognize the same file before replacing the document and reread it after a successful Save. Associate write authorization with the document revision. **Risk** — Medium, particularly around Save As and Windows path equivalence.

### 2. An edit that arrives during Save can disappear when opening something else
**High · High confidence · Defect**

- **Location** — `src/main.js:12748–12752,12772–12776,16217–16218`, `guardUnsaved`, `closeSave`. `src/platform.js:177–196`, `saveProject`.
- **Trigger** — Open B over a dirty A, choose Save, then edit A or allow a pending import to finish while the disk write is still running.
- **Result** — The new edit should trigger another save question. The confirmation closes immediately, and `guardUnsaved` proceeds on `r.ok`, even when the platform deliberately leaves A dirty because its revision changed.
- **Evidence** — The equivalent close-window workflow already checks `!platform.isDirty()` after Save. The replacement workflow omits that check. The asynchronous Don't save callback also lacks a document check.
- **Fix** — Capture the document and revision for the entire transition, serialize conflicting transitions and recheck before replacing. **Risk** — Low to medium.

### 3. A project can silently acquire another project's photos or models
**High · High confidence · Defect**

- **Location** — `src/project.js:311`, `normalizeProject`. `src/main.js:9384–9406,9689–9694,9741–9745,16810–16829`, `replaceProject`, `projectText`, `loadProjectText`, `boot`.
- **Trigger** — Open A containing an asset, then open an older or damaged B that references the same asset ID without supplying its bytes.
- **Result** — B should report a missing asset. The missing-file check accepts A's copy, and the replacement merges both projects' asset dictionaries even when starting a fresh history. Saving B can embed A's private material.
- **Evidence** — The boot-time asset read also merges its results before checking whether the original document is still active. This creates another way for the wrong bytes to enter a project.
- **Fix** — Give each document its own asset mapping. Keep older mappings with their undo histories and validate missing files against the incoming document. **Risk** — Medium to high because takes, pictures and templates also reference assets.

### 4. Reused asset IDs can show one picture and recover another
**High · High confidence · Defect**

- **Location** — `src/main.js:1116–1134,3576–3591,4815–4844,9400–9406`, `idbWriteScene`, `lookSig`, `syncScene`, `plateDecode`, `replaceProject`.
- **Trigger** — Open two versions of a project that use the same object and asset IDs but contain different image or model bytes. Allow the first version to autosave before opening the second.
- **Result** — The second version should replace the contents consistently. Existing scene views and location-photo caches can retain the old bytes. IndexedDB only adds an asset when its ID is absent, so recovery can restore the old bytes too.
- **Evidence** — `lookSig` records the asset ID and presence, not its content revision. The photo cache is keyed solely by ID. The IndexedDB write skips existing keys.
- **Fix** — Remap conflicting asset IDs on import or introduce immutable content identities shared by the caches, history and storage. **Risk** — Medium. This belongs in the same repair as finding 3.

### 5. Removing a location photo can leave its bytes inside the saved project
**High · High confidence · Defect**

- **Location** — `src/main.js:1028–1036,1175–1182,9689–9694,10145,10180–10184`, `usedAssetIds`, `writeAutosave`, `projectText`, `stateForSave`.
- **Trigger** — Give shot B a private location photo, switch to A and back, remove B's photo, then save immediately. Use a project without another take, picture or prompt referencing that photo.
- **Result** — The removed photo should be absent from the file. Its old reference remains in the stored copy of the active shot. Asset collection runs before the active shot is corrected for serialization.
- **Evidence** — The resulting scene can correctly show no photo while its `assets` dictionary still contains the original image. The same ordering affects autosave and project-based templates.
- **Fix** — Compute `stateForSave()` first and collect assets from that exact state everywhere. **Risk** — Low.

### 6. Undo across projects can overwrite the wrong Recent projects entry
**High · High confidence · Defect**

- **Location** — `src/main.js:505–514,945–967,9402,9416–9423,15739–15740,15778–15790`, `defaultState`, `undo`, `redo`, `replaceProject`, `recentId`.
- **Trigger** — Edit an unnamed project A, start a built-in scene B, edit B and let it enter Recent projects. Undo across the project boundary back into A, then allow another recent-list write.
- **Result** — A and B should retain separate recovery copies. Undo restores the platform document ID but does not restore `recentSession`, `ownRecent` or the recent-list rollback state. A scene without `meta.id` now uses B's identity.
- **Evidence** — `recentSession` is regenerated only on replacement. `recentId()` falls back to this global value, and `recentPut` replaces the row under that ID.
- **Fix** — Store the recent-list identity and rollback information alongside each platform document. **Risk** — Medium around existing unnamed projects.

### 7. The separate Recent projects copies created for two tabs can merge again
**High · High confidence · Defect**

- **Location** — `src/main.js:1244–1257,9402,9743–9744,15739–15740,15789,16022–16041`, `onTabMessage`, `replaceProject`, `openRecentRow`.
- **Trigger** — Open a named scene in two browser tabs, make different edits, allow both copies to enter Recent projects, then reopen the newer tab's stored copy.
- **Result** — The separate recovery copy should remain independent. Its database row has a new ID, but the saved scene still carries the original project's `meta.id`. Opening it clears `ownRecent` and resumes writing under the original ID.
- **Evidence** — `test/smoke.cjs:15755–15767` explicitly confirms that the two row IDs differ while both scenes retain the same internal ID. It stops before reopening either row.
- **Fix** — Carry the recovery row's identity through `openRecentRow` and subsequent writes. **Risk** — Medium. The deliberate shared-autosave behavior can remain unchanged.

### 8. New takes and pictures can be missing from Recent projects
**High · High confidence · Defect**

- **Location** — `src/main.js:907–929,11111–11140,11403–11454,15766–15780`, `pushHistory`, `changed`, `takeChanged`, `switchTake`, `recentFlush`.
- **Trigger** — Save A, then make a new take or capture, replace, delete or reorder pictures without making an ordinary scene edit. Open another project on the web and later reopen A through Recent projects.
- **Result** — The recent copy should contain those changes. These operations push history and schedule autosave but omit `markRecentDirty()`. The next project replaces the shared autosave.
- **Evidence** — `recentFlush()` does nothing when its separate dirty flag is false. Ordinary `changed(true)` sets that flag, while `takeChanged()` only pushes history.
- **Fix** — Mark recent data dirty in the common committed-history path, with explicit exceptions for initialization and temporary previews. **Risk** — Low.

### 9. The AI effort benchmark can overwrite the owner's real recovery session
**High · High confidence · Defect**

- **Location** — `scripts/ai-effort.cjs:37–55,120–122`, main runner. `src/main.js:9539–9541,9384–9405,1203–1209,16847`, `newProject`, `replaceProject`, `autosave`.
- **Trigger** — With ShotRef closed, an unsaved recovery session and an existing assistant key, run the effort benchmark, including its dry mode.
- **Result** — A benchmark should leave the user's data alone. It launches the application with its ordinary profile, calls the test hook that starts a new project without confirmation and performs edits that schedule normal autosaves.
- **Evidence** — `SHOTREF_TEST_QUIET` changes window behavior. It does not supply a separate user-data directory. The benchmark forcibly terminates the application at the end. `ai-bench.cjs` already demonstrates a separate profile.
- **Fix** — Use a temporary profile, an artificial key in dry mode and guaranteed cleanup. **Risk** — Low.

### 10. The benchmark runner can delete a parent output directory
**High · High confidence · Defect**

- **Location** — `scripts/ai-bench.cjs:22,65–88`, `run`.
- **Trigger** — Supply a benchmark name that resolves to its directory or parent rather than a child run directory. The accepted name syntax permits both dot-only path segments.
- **Result** — Invalid names should be rejected before filesystem changes. The runner joins the name to `dist/bench`, checks for one particular report file, then recursively removes the resulting directory.
- **Evidence** — The validation allows periods without requiring another character. Path normalization can therefore select the entire benchmark directory or `dist`. The report-file check does not establish ownership.
- **Fix** — Reject dot segments and reserved names, require a resolved direct child of the benchmark directory and require an ownership marker before replacing an existing run. **Risk** — Low.

### 11. An export can contain orange placeholders or models that appear halfway through
**High · High confidence · Defect**

- **Location** — `src/main.js:2199–2234,4830–4854,10949–10960,11018,11611–11639,12088–12096,12205–12208,12333–12352`, `BUILD.model`, `ensurePlate`, `prepPic`, `exportVideo`.
- **Trigger** — Open a project containing a slow model, image or location photo and immediately export a video, PNG or frame pack. Also try an unreadable model inside a captured picture.
- **Result** — All required visuals should be ready before frame zero, or the export should explain which file failed. The live model starts as an orange wireframe and is replaced asynchronously while rendering can proceed.
- **Evidence** — Video waits for the codec, with no equivalent scene-readiness check. Every shot waits only for its location photo, with a timeout. Still preparation treats a completed but unsuccessful model load as ready.
- **Fix** — Add one shared export preflight that awaits every required asset, distinguishes failure from completion and offers cancellation. **Risk** — Medium around deliberately optional or hidden assets.

### 12. Every shot can temporarily change the project outside the export lock
**High · High confidence · Defect**

- **Location** — `src/main.js:1175–1185,10191–10196,10974–10990,11011–11023,12315–12322,12393–12404`, `writeAutosave`, `loadShot`, `exportAllShots`, `exportVideo`. Still present in the fixes worktree at `11338–11349`.
- **Trigger** — Start Every shot with an uncached photo in the first shot. Open something else during preparation, or start the operation shortly after editing a later shot while its autosave is pending.
- **Result** — The project and recovery copy should remain on the user's original shot. Preparation awaits work before acquiring the export lock, and each video independently releases it. Temporary `loadShot` changes can also reach autosave.
- **Evidence** — `writeAutosave` excludes `swapping` but does not exclude batch rendering. The batch's `finally` assumes the current project still contains its old shots. Compare takes already flushes and marks its temporary state.
- **Fix** — Acquire one lock before the first wait, flush the original scene, suppress temporary-state persistence and restore once in an outer `finally`. **Risk** — Medium.

### 13. Exporting during camera recording can produce a frozen camera move
**High · High confidence · Defect**

- **Location** — `src/main.js:3630–3643,3770–3776,5614–5628,8892–8904,10802,12315–12347,16675–16676`, `applyAll`, `startRecord`, `propsExport`, `exportVideo`. Still present on the fixes branch at `3661`, `9203`, `11129`, `12642`.
- **Trigger** — Open the Export panel, start a recording with R in the normal mode, then use the existing Export video button while the recording is active.
- **Result** — Export should require completion or cancellation of the recording. Instead it stops playback while leaving `rec` and `pilotActive` set. Rendering then uses the live camera pose instead of evaluating the recorded path at successive times.
- **Evidence** — `prepRenderCam` copies that camera. The normal frame loop is suspended during export, so the recording cannot finish normally either.
- **Fix** — Reject all export entry points while recording or piloting, including buttons already visible. **Risk** — Low.

### 14. Local file imports can finish in the wrong project or shot
**High · High confidence · Defect**

- **Location** — `src/main.js:9759–9777,10082–10098,10149–10160,16189–16212`, `pickImport`, `importModel`, `importPlate`, `importImage`, drop handler.
- **Trigger** — Start loading a large local photo or model, switch shots or projects during decoding, or drop a project together with another file while a replacement confirmation is needed.
- **Result** — The import should stay with its original destination or cancel. Completion writes into the current global state. A photo can replace another shot's background, change its aspect ratio and switch the user's view.
- **Evidence** — The photo captures its camera pin before awaiting decoding but never checks the document or shot afterward. The drop loop also continues after `loadProjectText` opens an asynchronous confirmation. Some failed file reads escape as rejected promises.
- **Fix** — Capture a destination and operation token, await the open decision, recheck ownership before mutation and handle read failures centrally. **Risk** — Medium.

### 15. A damaged project can hang the editor indefinitely
**High · High confidence · Defect**

- **Location** — `src/project.js:146–157,171–175`, `normalizeProject`. `src/main.js:547,3174–3184,3209–3213,3364–3369,3393–3401,10516`, `unwrap`, `actPlace`, `wrapNear`.
- **Trigger** — Load a person with a seated-action placement containing an extremely large but finite yaw, then evaluate that action.
- **Result** — Invalid angles should be repaired. Several angle-normalizing loops repeatedly subtract or add 360, which can cease to change a sufficiently large floating-point value.
- **Evidence** — A read-only Node check confirmed that `normalizeProject` retained the oversized yaw and that subtracting 360 left the number unchanged. I did not run the nonterminating loop.
- **Fix** — Use bounded angle normalization with finite-value checks and sensible import limits. Apply it to all three helpers. **Risk** — Low, with regression checks for intentional multi-turn animation.

### 16. Large local models and images bypass important resource limits
**High · High confidence · Defect**

- **Location** — `electron/main.cjs:132–137,284–291`, `readProject`, `shotref:pick-file`. `src/main.js:2447–2478,2570–2584,9763–9793,10149–10158`, `embeddedTexturePlugin`, `loadModel`, `projectRoom`.
- **Trigger** — Import a very large local photo, project or model, a model with many instances of the same geometry, or a model containing high-resolution data-URI textures.
- **Result** — ShotRef should reject work beyond its memory and rendering limits before allocating the expensive representation. Local files are read in full. The model's project-size check happens after base64 conversion, and flat images lack the equivalent check.
- **Evidence** — Geometry accounting counts accessors once, irrespective of repeated scene use. The custom texture-reduction path handles `bufferView` images. I checked three.js's `GLTFLoader.js:3343–3417,4304` to confirm the other loading path remains available.
- **Fix** — Check file sizes before reading, bound decoded image dimensions, node and instance counts, and the overall scene resource budget. **Risk** — Medium because legitimate large assets need useful rejection messages.

### 17. Expanding the last remaining shot can destroy hidden animation on reopening
**High · High confidence · Defect**

- **Location** — `src/main.js:8944–8988,10222–10231`, `resnapKeys`, `retimeShot`, `deleteShot`. `src/project.js:35–40,57–59,157,171`, `cleanKeys`, `normalizeProject`. Still present in the fixes worktree at `9295–9299`.
- **Trigger** — Make a 120-second shot with an object's key at 100 seconds. Add a second shot, shorten that shot to one second, delete the long shot, then lengthen the remaining shot to 120 seconds. Save and reopen.
- **Result** — Shared animation outside the short shot should remain recoverable. Once only one shot remains, retiming scales even its hidden keys. They can become much later than the loader's 600-second acceptance limit.
- **Evidence** — A pure Node check confirmed the original key survives normalization and the scaled key is discarded. The camera-path branch retains the same single-shot retiming rule.
- **Fix** — Distinguish animation inside the old shot from hidden animation when retiming, and prevent creating key times the loader will discard. **Risk** — Medium around intended stretch behavior.

## Medium severity

### 18. A failed AI request can exceed the answer budget and trigger another paid request
**Medium · High confidence · Defect**

- **Location** — `src/ai/agent.js:130–139,176–181,211–226`, `ask`, `answer`, `pay`. `electron/ai-core.cjs:64–72,212–218`, `plain`, `fail`. `src/assistant-ui.js:546–550,588–589,643`.
- **Trigger** — A partially billed request reports a busy or temporary server error after consuming the remaining answer allowance. Let the automatic retry run.
- **Result** — ShotRef should pause for Keep going. It carries the accumulated allowance forward but checks the limit only after the new attempt's first round and only when that attempt has already been priced.
- **Evidence** — A pure `createAgent` check using a mock transport and a $2 limit produced two requests and a cumulative $4.20 after two simulated $2.10 failures. No paid call was made.
- **Fix** — Check the cumulative allowance before every send, including round zero of a continuation. Only explicit renewal resets it. **Risk** — Low.

### 19. A delayed automatic AI retry can edit a different take
**Medium · High confidence · Defect**

- **Location** — `src/assistant-ui.js:546–550,643,794–802`, `errorCard`, UI synchronization. `src/main.js:11112–11124,14364–14374,15683,15698`, `switchTake`, `aiPinned`, `aiInterrupt`.
- **Trigger** — Receive a busy response, switch takes during the retry countdown, and leave ShotRef alone. The same problem arises if the original shot is removed.
- **Result** — The queued request should remain attached to its original working context or pause. The retry falls back to the current shot if the old take or shot no longer matches.
- **Evidence** — Switching takes interrupts a currently busy agent. The countdown runs while the agent is idle, and the UI's project-change check only compares document IDs.
- **Fix** — Bind each automatic retry to its original document, take and shot. Cancel the countdown when that destination becomes unavailable. **Risk** — Low.

### 20. The connector sends its persistent credential to unauthenticated connections
**Medium · High confidence · Defect**

- **Location** — `electron/connector.cjs:129,146–152,168–190,264–270`, `sameKey`, `onCall`, `onSock`, `shotref:link-ready`. `connector/bridge.mjs:97–114`, `connect`.
- **Trigger** — Enable the connector and have a local process with pipe access connected while the renderer becomes ready again.
- **Result** — Access to scene-changing tools should require independent evidence of client identity. The renderer-ready notification broadcasts the persistent credential to every socket, including connections that have never authenticated.
- **Evidence** — `docs/ARCHITECTURE.md:32` documents the deliberate server-identification handshake. The additional unsolicited broadcast is worse than that description. The subsequent client check accepts the same credential supplied by the server.
- **Fix** — Remove credentials from notifications and use established mutual authentication with explicit user-scoped pipe access. **Risk** — Medium because installed bridges require a compatibility plan. I established no remote-access route.

### 21. Cancelling a connector request does not cancel queued scene changes
**Medium · High confidence · Defect**

- **Location** — `connector/bridge.mjs:55–61,163–174`, tool request handler and `call`. `electron/connector.cjs:140–143,159–165,194–200`, `drop`, `onCall`. `src/ai/connector.js:244–247,325–329`, `run`, `call`.
- **Trigger** — Submit a change behind a slow connector operation, then cancel the waiting request in the client while keeping the connection open.
- **Result** — A change that has not started should be abandoned. The bridge checks the cancellation signal once before sending and never forwards a later cancellation.
- **Evidence** — ShotRef already supports dropping pending renderer requests on socket loss and timeout. A cancelled request on a surviving socket does not reach that mechanism.
- **Fix** — Forward cancellation by request ID and reuse the existing drop mechanism. Return a different result if the operation already committed. **Risk** — Low to medium.

### 22. Connector availability and scene-read requirements are shared too broadly
**Medium · High confidence · Defect**

- **Location** — `electron/connector.cjs:51,168–200`, `onSock`. `src/ai/connector.js:109–113,152–166,244–262,306,329`, `createConnector`, `close`, `run`.
- **Trigger** — Leave several incomplete connections open, or have a second client begin working immediately after the first client has inspected and finished a scene.
- **Result** — Incomplete connections should expire, and each client should satisfy its own requirement to inspect the scene. Eight idle connections can occupy all available slots indefinitely. The successful scene-read timestamp is global.
- **Evidence** — There is no authentication deadline in `onSock`. The renderer checks turn ownership while a turn exists, but freshness survives closing the turn and carries no client identity.
- **Fix** — Expire incomplete connections and bind inspection freshness to the connection that earned it. **Risk** — Low.

### 23. The WebM fallback can save an incomplete recording as a successful export
**Medium · High confidence · Defect**

- **Location** — `src/main.js:12366–12388,12393–12399`, `exportVideo`.
- **Trigger** — Use a browser without a supported MP4 configuration and encounter a recorder failure after some WebM data has been produced.
- **Result** — Recording should stop with an error and no completed-file message. The code listens for data and stop, but never for recorder errors. A partial file larger than 1 KB can pass its success check.
- **Evidence** — The [MediaStream Recording specification](https://www.w3.org/TR/mediastream-recording/) describes runtime failure paths that deliver an error followed by data and a stop event. The capture track is also assigned to the cleanup variable only after constructing the recorder.
- **Fix** — Handle errors explicitly, monitor recorder state, retain the track immediately and invalidate partial output. **Risk** — Low.

### 24. A stalled MP4 encoder can leave the editor locked, and muxing errors can escape
**Medium · High confidence · Defect**

- **Location** — `src/main.js:12339–12360,12389–12403,16223`, `exportVideo`, Cancel handler.
- **Trigger** — An encoder stops draining its queue, a flush never settles, or the MP4 muxer rejects an output chunk inside the encoder callback.
- **Result** — Cancel or a clearly explained failure should return the editor to normal. The queue loop does not check cancellation or elapsed time. `flush()` has no escape, and the output callback does not pass muxing errors to the main export loop.
- **Evidence** — The outer `finally` performs good cleanup once reached. A pending wait prevents reaching it. The final size check cannot establish that every requested frame was muxed.
- **Fix** — Capture callback errors, keep an accepted-frame count and add a cancellable progress watchdog around queue draining and flushing. **Risk** — Medium. Slow hardware needs a progress-based timeout.

### 25. Cancel during AI video ZIP preparation can still save the file
**Medium · High confidence · Defect**

- **Location** — `src/main.js:10838–10839,12327–12328,12357–12363,12382–12387,16223`, `exportVideo`, `packed`.
- **Trigger** — Export the clip, reference photos and prompt as one ZIP. Click Cancel while the finished video is being converted to an array buffer.
- **Result** — Cancellation before handoff to the save mechanism should prevent saving. Both codec paths check cancellation before packing but proceed directly to `saveFile` after the asynchronous packing step.
- **Evidence** — The Cancel button remains available and only sets `exCancel`. The existing flush-cancellation test covers an earlier wait.
- **Fix** — Recheck cancellation immediately after packing and before every file handoff. **Risk** — Low.

### 26. Browser downloads are reported as saved without confirmation
**Medium · High confidence · Defect**

- **Location** — `src/platform.js:91–104,177–186`, `saveBlob`, `saveProject`. `src/main.js:296–302,11011–11022,12324`, `saveFile`, `exportAllShots`.
- **Trigger** — Use the ordinary browser-download fallback, particularly Every shot when automatic multiple downloads are blocked or a download is declined.
- **Result** — ShotRef should distinguish a requested download from a confirmed write. It returns success immediately after clicking a temporary link, adds the file to the saved list and can clear the project's dirty flag.
- **Evidence** — [MDN's download property documentation](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAnchorElement/download) explains that this property cannot determine whether a download will occur. [Chrome's site settings](https://support.google.com/chrome/answer/95759?hl=en) include automatic-download permissions.
- **Fix** — Return a distinct download-requested outcome and use one ZIP for multiple files where confirmation is unavailable. **Risk** — Medium because web completion wording and dirty-state behavior need to agree.

### 27. Saving through the menu can preserve an object the user cancels
**Medium · High confidence · Defect**

- **Location** — `src/main.js:6023–6033,7600–7601,8053–8065,12820–12824,16644–16650`, `addObject`, `fileMenuItems`, `cancelPlacing`, `onDesktopMenu`.
- **Trigger** — Start placing a prop, use File → Save before placing it, then press Escape. Reopen the file.
- **Result** — A cancelled prop should not appear in the saved scene. The provisional object already exists in `state.objects`. Menu Save serializes it. Escape removes it with `changed(false)`, which does not mark a new committed edit.
- **Evidence** — The keyboard Save handler already calls `endModes()` for this case. The menu handlers bypass that preparation.
- **Fix** — Put mode settlement in the common save entry point and consistently exclude provisional objects. **Risk** — Low.

### 28. Changing frame rate can leave the playhead and actions beyond the last frame
**Medium · High confidence · Defect**

- **Location** — `src/main.js:522–526,7155–7159,7461–7469,8944–8982`, `snapT`, `setTime`, `resnapActs`, `setFps`. Fixes branch `9250–9259,9273–9278,9287–9302`.
- **Trigger** — Make a one-second, 60 fps shot, place an action and playhead on its last frame, then change it to 24 fps.
- **Result** — Both should remain on a visible frame. Rounding `59/60` to the new frame grid gives 1 second, which is frame 25 of a 24-frame shot. The action disappears from the visible timeline.
- **Evidence** — Confirmed the arithmetic with Node. The unmerged fixes correctly constrain previously in-range ordinary keys, but still use the unclamped `setTime(snapT(T))` and the old action retiming rule.
- **Fix** — Apply the same previously-in-range rule to actions and clamp the playhead independently. **Risk** — Low.

### 29. Locked animation keys can still move without an undo step
**Medium · High confidence · Defect**

- **Location** — `src/main.js:7148–7159,7198–7227,7238–7259`, `renderTimeline`, `keyDrag`, `actDrag`. Still present on the fixes branch at `7518–7526,7556–7563`.
- **Trigger** — Drag a locked object's marker more than three pixels, return within three pixels of the original pointer position while still pressing, then release. A long timeline makes the resulting time difference easier to see.
- **Result** — Locked keys and actions should never move. The code assigns `moved = 'no'`, which is truthy, so subsequent small movements pass the `if (!moved)` guard and change the time.
- **Evidence** — Pointer release then exits on `moved === 'no'`, skipping history, dirty-state notification and normal collision cleanup.
- **Fix** — Reject locked movement before any time mutation and use separate boolean states for refusal and actual movement. **Risk** — Low.

### 30. Duplicating a group can send actors back to the original group
**Medium · High confidence · Defect**

- **Location** — `src/main.js:3198–3213,3364–3369,3469–3475,9096–9126`, `rides`, `seatAlong`, `lookOf`, `duplicateObjs`.
- **Trigger** — Duplicate together two people with an established eyeline, or duplicate an actor and stationary chair after recording a sit action.
- **Result** — The duplicate should preserve the relationships within the copied group. The copied actor can look at the original person or blend back to the original chair position.
- **Evidence** — Duplication remaps `acts[].look` and `acts[].at.on` but leaves `opts.lookAt` and stored action placement coordinates unchanged. Stationary seats use the stored placement directly.
- **Fix** — Remap the base eyeline and offset world-space action placements when their copied root moves. **Risk** — Medium around parented riders and moving vehicles.

### 31. Undo can restore a Still prompt with the wrong reference photos
**Medium · High confidence · Defect**

- **Location** — `src/main.js:944–947,966–967,11875–11890,11913–11926,11934–11945`, `leaveDoc`, `docDrafts`, `stillUpload`, `saveStillPack`.
- **Trigger** — Edit a live Still prompt in A using its reference photo. Start B through a workflow that preserves undo, edit its prompt with a different photo, then undo back into A and save the AI pack.
- **Result** — A's text and its associated images should return together. The document notes retain only the prompt string. The independent `stillEditIm` list can still contain B's references.
- **Evidence** — `stillUpload` explicitly prefers the cached edit-image list whenever edited text exists. Both projects' photo bytes can still be retained in memory.
- **Fix** — Store the edited text and its associated image identities as a single document-bound value. **Risk** — Low. This preserves the deliberate temporary nature of Still drafts.

### 32. Comparing takes with different aspect ratios distorts one of them
**Medium · High confidence · Defect**

- **Location** — `src/main.js:3643,11061,11259–11286,11297–11299,12088–12094`, `applyAll`, `takeSceneJSON`, `renderCompare`, `renderExportFrame`.
- **Trigger** — Make a widescreen take, duplicate it, switch the duplicate to a vertical aspect ratio and compare both takes.
- **Result** — Each camera should be displayed with its own framing and proportions. Compare allocates one width and height from the initially active take, then changes camera aspect when swapping scenes without changing output dimensions.
- **Evidence** — Both result images are subsequently assigned the original aspect ratio. The comparison can therefore mislead a user choosing between compositions.
- **Fix** — Render each take at its own aspect ratio and fit both into equal comparison areas with unused space around them. **Risk** — Low.

### 33. Large picture collections can exceed the ZIP format used by ShotRef
**Medium · High confidence · Defect**

- **Location** — `src/main.js:10914–10932,11995–12010,12193`, `zipStore`, `buildPictureZip`, `fileSafe`.
- **Trigger** — Build a large collection of high-resolution PNGs and reference images whose combined archive exceeds classic ZIP limits. An excessively long imported filename can also exceed a ZIP name field.
- **Result** — The application should split the collection or explain its limits. It accumulates all the PNG data and writes sizes and offsets into 32-bit fields, plus counts and name lengths into 16-bit fields without checking their ranges.
- **Evidence** — Those fields cannot represent offsets above 4 GiB. The implementation has no ZIP64 support or preflight, so a sufficiently large collection can produce an unreadable archive or exhaust memory beforehand.
- **Fix** — Check every limit before assembly and split large exports into numbered archives. **Risk** — Low to medium.

### 34. Recent projects loads every complete project to display names and thumbnails
**Medium · High confidence · Improvement**

- **Location** — `src/main.js:15742–15745,15764,15847–15860,16017–16020,16046–16059,16841`, `recentRows`, `renderRecent`, `recentReadable`, `syncRecentMenu`, `openRecentById`.
- **Trigger** — Accumulate numerous recent scenes containing models and photos, then start the desktop app, display the recent list or select one item from its menu.
- **Result** — Listing names should require small metadata reads. `getAll()` retrieves every full stored project. Opening the visual list additionally parses and normalizes each readable copy.
- **Evidence** — The code permits project text up to 40 million characters per copied row. Even the desktop menu's initial load reads the complete rows before slimming them down.
- **Fix** — Separate recent metadata and project contents. Fetch one project's contents by ID on demand, with lazy readability checks. **Risk** — Medium because existing IndexedDB data needs migration.

### 35. Long sessions retain discarded photo data and repeat expensive animation searches
**Medium · High confidence · Improvement**

- **Location** — `src/main.js:2492–2497,2519–2521,9400–9406,9784–9787`, `assetURL`, `pruneModelCache`, `replaceProject`, `pruneModels`. `src/keys.js:29–55`, `sampleField`, `sampleSize`.
- **Trigger** — Open successive photo-heavy projects with fresh histories, or play and export long tracks containing dense animation keys.
- **Result** — Assets beyond undo reach should leave memory. Interpolation should locate the relevant key interval once. Photo entries survive fresh replacements because the pruning pass only considers models. Each sampled field also scans forward from the first key again.
- **Evidence** — The URL cache only removes entries absent from `assets`. `sampleSize` repeats its search and can perform 31 additional field interpolations when checking a potential size undershoot. Motion blur multiplies this work.
- **Fix** — Extend reference-based pruning to images and plates. Share interval lookup across fields, use binary search and cache the size-safety decision per interval. **Risk** — Medium. Compare interpolated results before and after.

### 36. Publishing can combine artifacts from different revisions
**Medium · High confidence · Defect**

- **Location** — `build.mjs:22–33`, `scripts/publish-release.mjs:19–30,37–53`, `scripts/publish-web.mjs:33–42,65–68`, `package.json:12,41–49`, release and packaging entry points.
- **Trigger** — Build an installer, change and commit source without changing its version, rebuild only the HTML or experience a later failed packaging run, then publish.
- **Result** — The release should identify one verified build. The publisher validates file presence, version strings and Git state independently. A clean checkout cannot establish which commit produced existing binaries. It also does not independently reconcile the installer hash and size with the update metadata.
- **Evidence** — The publisher accepts pre-existing outputs. The web publisher's byte comparison can faithfully propagate an already mismatched release. The broad `electron/**/*` inclusion also lacks a preflight establishing the intended private/default-key packaging state.
- **Fix** — Have one complete packaging run produce a manifest containing commit, version, artifact hashes and required-file checks. Verify it before publishing. **Risk** — Low.

## Dependency and advisory findings

These are additional **build and runtime maintenance findings**, separated from the application defects above because their installed versions are confirmed while their applicability depends on how their APIs are reached.

### D1. Electron remains on a substantially older patch of its release line
**Medium · High confidence · Improvement**

- **Location** — `package.json:27`, `package-lock.json:2214–2215`, Electron `45.4.1`.
- **Trigger** — Use the desktop application to decode imported media, render complex graphics or process externally supplied data.
- **Evidence** — The [45.4.1 release](https://releases.electronjs.org/release/v45.4.1) predates [45.8.0](https://releases.electronjs.org/release/v45.8.0), which includes upstream fixes in ANGLE, Chromium, Dawn, PDFium, Skia and V8. [45.8.2](https://releases.electronjs.org/release/v45.8.2) contains Chromium `156.0.8078.159` and Node `24.24.0`. I have not established a specific remotely exploitable ShotRef vulnerability.
- **Fix** — Move to a current supported patch within the same Electron major and run the desktop graphics, encoding, updater and OAuth checks. **Risk** — Medium around graphics-driver and codec behavior.

### D2. The build toolchain contains an affected tar release
**Medium · High confidence · Defect**

- **Location** — `package-lock.json:1299,3775,4829–4830`, `tar@7.5.23`, brought in through build tooling.
- **Trigger** — An installation or packaging dependency extracts an affected archive.
- **Evidence** — The locked version falls within the published ranges for [archive symlink escape, CVE-2026-140249](https://github.com/advisories/GHSA-4pf9-5fpx-xmr6), [incomplete synchronous extraction, CVE-2026-140252](https://github.com/advisories/GHSA-25mm-r35j-6hgm), and [archive metadata handling](https://github.com/advisories/GHSA-qv2w-fc3h-pm27). I found no direct use of this dependency when ShotRef opens a user's project.
- **Fix** — Upgrade the parent packaging dependencies to a compatible patched dependency tree. The advisories identify `8.0.0` for these fixes. **Risk** — Medium because a forced major-version override can break the build tools.

### D3. Both locked minimatch versions have published matching defects
**Low · High confidence · Improvement**

- **Location** — `package-lock.json:305–306,1293,3627–3628`, `minimatch@9.0.9` and `10.2.6`.
- **Trigger** — A consuming build tool uses affected pattern optimization or escaping behavior.
- **Evidence** — Both versions are covered by the [glob expansion advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249) and the [incorrect literal escaping advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4). The latter identifies `11.0.8` as its fix. No user-controlled ShotRef path into the affected operations was established.
- **Fix** — Update the consuming toolchain and inspect its final resolved versions. **Risk** — Low to medium due to major-version compatibility.

**Other exact-version checks.** The lock contains `@modelcontextprotocol/sdk@1.32.2`, past the affected range of [GHSA-22jm-h49p-29qw](https://github.com/advisories/GHSA-22jm-h49p-29qw), and `undici@6.29.1` and `7.30.2`, at or beyond the fixes listed in [GHSA-xjj6-f33q-929c](https://github.com/advisories/GHSA-xjj6-f33q-929c). The locked `js-yaml@4.3.2` is outside the affected 5.x range of [GHSA-pm4m-ph32-ghv5](https://github.com/advisories/GHSA-pm4m-ph32-ghv5). These checks do not constitute a clean bill of health for the dependency tree.

## Needs verification

The following have credible code paths, but I would verify them before filing them as additional confirmed defects.

| Suspicion | Smallest check that would settle it |
|---|---|
| **A first desktop Save can create duplicate recent entries for the same physical file.** `src/main.js:9658–9665,9712–9714,15924–15941` creates a missing `meta.id` after serializing the file. A stale entry could then point at the currently open file during deletion. | Save a newly created unnamed project exactly once, reopen it from disk, inspect the two recent identities and the deletion dialog. Do not confirm deletion. |
| **Replacing a browser project during playback can skip its pending recent update.** `src/main.js:9395–9396,15766–15774` checks recent-list eligibility before ending modes. | Make an edit, start playback and open a second project without pausing. Read A's stored recent row afterward. |
| **A late Find a model result can survive cancellation.** `src/ai/agent.js:328–337`, `src/ai/engine.js:1768–1777,1853–1863`, `src/main.js:9848–9874`, `electron/models.cjs:119–120`. The model request can outlast the assistant step, whose cancellation only stops camera-look work. | Delay a mock model result until after the answer finishes. Inspect project model tiles, asset keys and retained model counts without starting another answer. |
| **The AI effort benchmark understates some spending.** `scripts/ai-effort.cjs:32–36,47,78–79,103–107` calculates its own prices and records only successful message usage. | Feed it a mock partially billed error followed by a fallback-model response. Compare the report to the application's usage accounting. |
| **A failed benchmark launch can leave an extra credential-bearing profile in the temporary directory.** `scripts/ai-bench.cjs:87–90,230` copies the stored key and Chromium state before entering the cleanup block, including during dry runs. | Use a disposable profile with artificial credentials and force launch rejection. Check whether the temporary directory remains. Move setup inside the cleanup scope regardless. |
| **The bridge can throw on an unexpected credential encoding.** `connector/bridge.mjs:107–109` checks JavaScript string length before comparing UTF-8 buffers. | Exercise the comparison independently with equal character counts and different encoded byte counts. Verify controlled connection refusal instead of an uncaught exception. |
| **The local connector's effective Windows pipe permissions are unclear.** `electron/connector.cjs:58,203–215` does not establish an explicit user-only access policy in the application code. | Inspect the Windows security descriptor of the connector in an isolated desktop test. Establish which accounts have access before assigning a higher security severity to finding 20. |
| **Some still sheets and comparisons may return black frames after a graphics reset.** `src/main.js:10982,11281,12034–12036` lacks the explicit graphics-loss checks used by `picRender` and video export. | Inject the existing simulated context-loss condition into each of those render paths. Confirm that no successful sheet or comparison is presented. |
| **A PNG can acquire another scene's filename.** `src/main.js:11957–11969,12199–12213` computes its final name after asynchronous rendering. | Delay the canvas-to-blob callback and switch projects or rename the shot before releasing it. Compare the output name with the pixels captured. |
| **The default Poly Pizza credential is recoverable from a distributed desktop package if included.** The design already acknowledges the bundled key, and `package.json:41–46` includes the Electron folder. | Inspect an authorized packaged build's file inventory for the expected filename and verify its service-side restrictions. No credential contents are needed. The web build does not deliberately import that file. |
| **Sketchfab sign-in can be interrupted during application shutdown or its final token exchange.** The source has useful generation checks and PKCE. The external service and packaged behavior were untested. | Cancel after the callback but before token persistence, then sign in with a second disposable account. Verify that only the second session survives restart. |
| **The real release updater's restart behavior and artifact consistency remain unverified.** | Use an isolated installed copy and a small controlled update to exercise download, interrupted download, discard, Save, restart and recovery. The existing updater mocks cannot establish the actual installer behavior. |

## Overall judgement of the architecture

ShotRef's single-file approach is reasonable for its delivery requirements. I would keep it.

The main weakness is that the current document, its asset dictionary, the renderer, recovery identities and temporary rendering state have different lifetimes, but are managed through shared mutable variables.

This explains several otherwise unrelated failures. Save protects file revisions, yet Open ignores the remaining dirty state. Compare protects its temporary scene, yet batch export does not. History remembers document identity, yet some related state lives elsewhere.

The smallest worthwhile architectural change is a **document object** holding the scene, asset mapping, recent identity, file association, revision and document-specific drafts.

Add a shared export operation that owns preparation, cancellation, temporary scene changes and restoration. Route every committed edit through the same history and persistence notification.

The existing pure project loader, platform adapter, assistant engine and keyframe modules provide useful boundaries. A framework migration or full rewrite would add substantial regression risk without resolving the underlying ownership problems.

## Important behavior with no adequate automated check found

The suite already covers a substantial amount of ordinary behavior. The missing checks are concentrated around overlaps, recovery and failure halfway through an operation.

| Priority | Regression test to add | Existing coverage nearby |
|---|---|---|
| P0 | Reopen the currently dirty file, choose Save, edit again and verify both the scene and final disk contents. | `test/desktop.cjs:323` exercises closing during Save. |
| P0 | Edit during the Save-before-Open operation. Repeat with a late import and two successive Open commands. | The close-window revision test covers a different transition. |
| P0 | Open unrelated projects with identical asset IDs, missing assets and changed asset bytes. Save, undo and restart after each. | Existing boot-file tests include `test/smoke.cjs:23171`. |
| P0 | Remove the active shot's only private photo and inspect the serialized asset inventory, including templates. | Existing photo tests mainly establish rendering and restoration. |
| P0 | Recover takes and pictures after switching projects without an intervening scene edit. | Ordinary take and picture undo coverage does not establish recent-list persistence. |
| P0 | Reopen the second tab's independent recent copy, edit it and confirm both copies remain independent. | `test/smoke.cjs:15755–15767` checks initial separation only. |
| P0 | Hold a model or image decoder pending through the first requested export frame. Reject it in a second run. Decode the saved video and inspect every sampled frame. | `test/smoke.cjs:3367,4224,23260` covers eventual model placement and successful shot exports. |
| P0 | Export all shots while an autosave is pending. Delay the first photo, attempt another Open and cancel between shots. | `test/smoke.cjs:4200,4224,7719,15818` covers normal batches and selected failure paths. |
| P1 | Start recording from the Export panel and exercise every export button during recording. | Export locking tests at `test/smoke.cjs:598,621` start after export has acquired the lock. |
| P1 | Simulate a stalled encoder queue, rejected muxer callback, runtime WebM error and cancellation during ZIP assembly. | `test/smoke.cjs:15791,23236` checks graphics loss and cancellation during flush. |
| P1 | Test frame-rate changes on the last frame, locked-marker reversal and the long-shot → short-shot → delete → expand sequence. | Existing fps coverage includes `test/smoke.cjs:17843`. |
| P1 | Compare a vertical take with a widescreen take using a circular reference object to detect distortion. | `test/smoke.cjs:4440` exercises the comparison workflow. |
| P1 | Retry a billed busy response after the answer allowance is exhausted. Switch takes during the automatic countdown. | `test/smoke.cjs:17312–17332` uses an unbilled busy response and changes shots within one take. |
| P1 | Undo across two edited Still prompts with distinct attachment inventories and inspect the ZIP contents. | `test/smoke.cjs:22824` checks prompt text restoration. |
| P1 | Cancel a queued connector mutation without closing the client. Verify client-specific inspection requirements and handshake expiry. | Existing connector checks need these additional lifecycle cases. |
| P1 | Give the benchmark runners disposable profiles and output directories, then check invalid names, preparation failures and cleanup. | I found no equivalent protection test in the two requested suites. |
| P2 | Exercise release preflight with stale same-version artifacts, changed installer bytes and missing package resources. | Desktop updater mocks, including `test/desktop.cjs:468`, cannot establish release provenance. |

## Honest gaps and qualifications

**Read in full or essentially in full**

- The principal project rules and requested known-fault, handoff and next-work sections.
- `src/project.js`, the functional sections of `src/platform.js`, `src/look.js`, `src/ai/web-link.js`, `src/ai/models.js`.
- The main Electron shell, connector, updater, preload, popup and supporting modules, with some headings, explanatory comments and repetitive definitions compressed during review.
- The bridge, connector manifest, build entry points, release publisher, web publisher and `package.json`.
- The dependency names and exact resolved versions across the lockfile.

**Read substantially, with some sections only partially**

- `src/main.js` — I mapped the whole file and followed the principal persistence, replacement, asset, recording, timeline, shot, take, picture, export and assistant integration paths. I did not perform a literal line-by-line reading of all 16,945 lines.
- `docs/ARCHITECTURE.md` — I covered the document's structure and read the relevant detailed sections, but some exceptionally long entries were reviewed selectively.
- The assistant engine, agent, connector, UI, model browser, project templates, interpolation, animation, camera, weather and rendering modules. The highest coverage was on lifecycle, input validation, cleanup and the calculations implicated in findings.
- `src/index.html`, the remaining UI and instructional content, visual construction code, shader and procedural-art modules, scene-generator scripts, benchmark scripts and documentation screenshot tools.
- `test/smoke.cjs` and `test/desktop.cjs` — I surveyed test descriptions and inspected the relevant test implementations. I did not read every statement of the approximately 28,000 combined test lines.
- The camera-path worktree — I checked the changes and corresponding paths for retained findings. I did not conduct a second complete independent audit of that branch.

**Not inspected or executed**

- The private key file, any other credential file, release binaries, generated HTML, excluded samples, other worktrees and excluded asset directories.
- No browser, Electron session, GPU job, actual model download, OAuth sign-in, paid assistant request, build, publisher, installer or automated test suite.
- I consulted dependency implementation where necessary to confirm behavior. The advisory research covered exact direct versions and selected transitive dependencies. I did not complete an exhaustive independent advisory lookup for every one of the roughly 400 lockfile package records.
- I found two apparently unreferenced exported helpers, `src/dof.js:47` (`cocPx`) and `scripts/make-street-chase.mjs:499` (`objPose`). A source-wide identifier scan found only their declarations within the inspected files. Their possible external or manual use remains unproven, so I excluded them from the ranked findings.

**Where the brief needs qualification**

The checkout and recorded release identity agree, but source alone cannot establish that the distributed executable and HTML were produced from precisely this checkout. The instruction to exclude generated artifacts prevented that verification. Likewise, yesterday's camera-path fixes address several important issues but do not cover every adjacent retiming and export interaction.

I would start with findings **1–8 and 11–14**, adding their failure-path tests before changing the shared state machinery. Those repairs give ShotRef the strongest immediate protection against losing a user's work or delivering footage that differs from what they composed.
