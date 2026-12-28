<!-- Sol 6.2, ultra, read-only audit of 1.19.0 (de4c07a), 2026-12-27, word for word. Checked list: 2026-12-27-technical-audit.md. Line numbers are those of de4c07a. -->
# ShotRef 1.19.0 technical audit

The first fixes should protect the last complete project and prevent incomplete exports from being marked as saved. I confirmed defects in both paths at released commit `de4c07a`. I also found one camera-path race that survives the fix worktree, and verified a live Sketchfab case that passes ShotRef’s NoAI filter despite the model page declaring NoAI.

## High severity

**1. Desktop Open can discard an edit made during Save**  
High confidence · Defect  
Open another project, choose Save, and let an edit finish while the disk write is pending. The platform correctly keeps the original document dirty, but `guardUnsaved()` proceeds on `r.ok` alone. A fresh Open clears the old undo history, and recovery then depends on an optional Recent copy.  
**Fix:** Require the original document to remain current and clean before replacing it. If it is still dirty, show the question again, as `closeSave()` does. Low risk. [Replacement and close guards](src/main.js:12748) · [Save revision check](src/platform.js:177) · [Fresh Open](src/main.js:9739)

**2. A failed IndexedDB write can still delete recovery data**  
High confidence · Defect  
When an individual IndexedDB request fails, `idbTx()` suppresses the transaction’s default abort and reports failure immediately. The quota retry deletes older Recent rows before writing the replacement. If that write fails at request level, the deletions can still commit. Autosave can likewise commit a scene and remove old assets while a new asset write fails.  
**Fix:** Abort failed write transactions and report the result after completion or abort. Keep optional file-handle writes separate where their failure should be tolerated. Medium risk because the helper serves several stores. [Transaction helper](src/main.js:1074) · [Autosave transaction](src/main.js:1124) · [Recent quota retry](src/main.js:15829) · [IndexedDB error handling](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB)

**3. An immediate browser reload can restore a scene without its new files**  
High confidence · Defect  
Place a model or add a location photo, then reload before its first autosave completes. `leaveUnsafe()` can still see the previous successful autosave and allow the reload. `pagehide` writes the newer scene to localStorage without the asset bytes and starts an IndexedDB write that may never finish. Boot prefers the newer localStorage record.  
**Fix:** Keep the leave guard armed while referenced bytes are pending. Publish a recovery record only once its referenced bytes are durable, or include them inline when they fit. Medium risk because this changes which recovery record wins at boot. [Leave guard and final write](src/main.js:1164) · [Restore priority](src/main.js:1241) · [Page exit handlers](src/main.js:16843)

**4. Export can save a clip with missing props or backgrounds**  
High confidence · Defect  
Open a model-heavy scene or switch to a shot with an uncached location photo, then export immediately. `exportVideo()`, `buildFramePack()` and the live PNG path start rendering without waiting for the required assets. Models can still be orange placeholders and photos can appear partway through a clip. Every shot waits up to five seconds for its photo, then proceeds regardless of the result.  
**Fix:** Check asset readiness before the first frame. Wait with cancellation, and identify assets that failed. Reuse the Still picture preparation path where possible, with an explicit success check for required assets. Medium risk because this changes export startup across formats. [Model placeholder](src/main.js:2219) · [Frame pack](src/main.js:10949) · [Batch photo wait](src/main.js:11011) · [Video render loop](src/main.js:12332)

**5. A local photo or model can land in a different scene, including during export**  
High confidence · Defect  
Start a slow location photo import and switch shots or projects before decoding finishes. `importPlate()` applies the photo and possibly the aspect ratio to the scene now open, using the camera position captured earlier. A decode that finishes mid-export can change the framing of later frames. Local image and model imports also lack a destination check after their file reads.  
**Fix:** Capture the document, take, and, for location photos, shot and request identity when the import starts. Recheck them and the export lock immediately before applying it. The Real look importer already uses this pattern. Low to medium risk. [Location photo import](src/main.js:10082) · [Model import](src/main.js:9763) · [Image import](src/main.js:10149) · [Existing import guard](src/main.js:10035)

**6. An automatic assistant retry can edit the wrong take or shot**  
High confidence · Defect  
When Anthropic reports busy, switch takes or delete the original shot during the retry countdown. The timer still retries within the same document. `aiPinned()` falls back to the current shot when the original target no longer qualifies, so the old instruction can build on another take without a new click.  
**Fix:** Give continuations a required document, take and shot identity. Cancel the countdown when that target becomes unavailable and leave the request available for explicit resubmission. Low to medium risk around undo and the first shot’s implicit ID. [Retry countdown](src/assistant-ui.js:546) · [Continuation target](src/main.js:14364)

**7. The effort benchmark writes to the user’s real workspace**  
High confidence · Defect  
Run `ai-effort.cjs` with ShotRef closed as its header directs, including in dry mode with a key already configured. It launches with the normal profile, invokes the no-confirmation New Project hook, then edits benchmark scenes. Those scenes can replace the working autosave and enter Recent. The locked Playwright launcher supplies debugging flags and leaves the profile selection to the caller.  
**Fix:** Use a temporary profile and clean it up even if startup fails. A dry run should need no key. Validate `--max` as well, since an invalid value disables the script’s spending check. Low risk to the app. [Benchmark launch and reset](scripts/ai-effort.cjs:32) · [New Project test hook](src/main.js:16847)

## Medium severity

**8. Every shot releases the project lock between clips**  
High confidence · Defect  
Export several shots with a slow, uncached photo on a later shot. `exportVideo()` unlocks the page at the end of each clip, while `exportAllShots()` may still be awaiting the next photo. An assistant reply or a Windows file-open event can then change the live project. The batch continues with its old shot list against current global state.  
**Fix:** Hold one lock from batch preparation through final restoration, including between clips. Keep temporary shot switches out of autosave and check cancellation at each wait. Medium risk because lock ownership is currently shared by several export entry points. [Batch loop](src/main.js:11011) · [Per-clip unlock](src/main.js:12393) · [Windows file-open handler](src/main.js:16795)

**9. The web batch can claim videos were saved when the browser blocked them**  
High confidence · Defect  
Run Every shot in Edge with its default successive-download policy. The batch requests multiple downloads from one user action. `platform.saveBlob()` returns `ok: true` immediately after each synthetic click, and `exportVideo()` counts that as a saved file. Edge can require another gesture for an additional download.  
**Fix:** Offer one ZIP or show an explicit download action per completed clip. Describe a browser download as handed off unless the platform provides a completion result. Medium risk for large batches, especially if a ZIP is held in memory. [Browser save implementation](src/platform.js:91) · [Saved-file accounting](src/main.js:12323) · [Edge successive-download policy](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-browser-policies/defaultautomaticdownloadssetting)

**10. A held camera stop can overwrite a new path from the assistant**  
High confidence · Defect · **Still present in the fix worktree**  
Hold a stop on a paced path while a pending assistant reply replaces the path with the same number of stops. The next pointer move can splice the drag’s old section back into the replacement. The worktree checks camera identity and stop count, but the paced branch fetches its key from the replacement array, so that check still passes.  
**Fix:** Cancel the drag when its keys array changes outside the drag, or defer the assistant’s camera edit until pointer release. Low to medium risk around drag cleanup and undo. [Released drag](src/main.js:4302) · [Assistant replaces keys](src/ai/engine.js:1241) · [Fix worktree guard](.claude/worktrees/camera-path-audit-fixes-5a8747/src/main.js:4511)

**11. Recent projects can merge separate files and duplicate unnamed projects**  
High confidence · Defect  
Save As a named project under a new filename, or open a filesystem copy. Both files retain the same `meta.id`, so their recovery drafts compete for one Recent row. Conversely, reopening an unnamed Recent snapshot renews its session ID and can create a second row for that same project.  
**Fix:** Preserve the Recent row’s identity when reopening it and distinguish recovery drafts for different linked files. Assign a fresh project identity on a successful Save As fork and account for older copies that already share IDs. Medium risk around reopening, renaming and deleting existing rows. [Save serialization](src/main.js:9689) · [Recent identity](src/main.js:15739) · [Recent Open](src/main.js:16035)

**12. Recent can omit changes made only to takes or the Still strip**  
High confidence · Defect  
After a Recent snapshot exists, add a take or take, delete or reorder a Still picture. Then replace the scene and later reopen its Recent row. Those paths update Undo and autosave but can leave Recent’s dirty flag clear. Once the new project supersedes the autosave, the older Recent snapshot lacks those changes.  
**Fix:** Mark Recent dirty at the shared commit point for these operations. Low risk if initialization, previews and practice remain outside that commit. [Take commit](src/main.js:11111) · [Still operations](src/main.js:11403) · [Recent flush gate](src/main.js:15767)

**13. A quota retry can bring back changes the user discarded**  
High confidence · Defect  
Choose Don’t save while a Recent write is pending, then have that write fail for quota. `writeRecentNow()` can queue the replacement retry after the discard cleanup. It checks the discard token after `recentSwap()` has already run, so the discarded draft can be written back.  
**Fix:** Check the token before scheduling the retry and again before issuing its writes. Low risk. [Discard cleanup](src/main.js:12789) · [Quota retry ordering](src/main.js:15790)

**14. A damaged seat yaw can freeze the renderer**  
High confidence · Defect  
Open or scrub a project containing a seat action with a finite yaw far outside the usable range. Normalization preserves the value. `actPlace()` reduces the difference by repeatedly adding or subtracting 360. For sufficiently large finite values, that subtraction leaves the number unchanged. A pure Node arithmetic check confirmed the non-progress condition.  
**Fix:** Normalize or reject unreasonable action angles and replace the loop with constant-time angle wrapping. Preserve intentional full turns on ordinary animation tracks. Low risk for seat actions. [Saved seat normalization](src/project.js:170) · [Seat interpolation](src/main.js:3393)

**15. Depth of field can produce blank output on a WebGL2 device that rejects its buffers**  
High confidence in the missing fallback · Defect  
Enable depth of field where the required half-float framebuffer configuration is unavailable. `lensReady()` probes the exact-lens accumulation path, but the fallback still uses the same unconditionally allocated half-float live targets, including a multisampled scene target. The locked Three.js renderer has no fallback for that configuration.  
**Fix:** Probe the actual scene and post-processing configurations, then render sharp with one clear notice if they fail. Medium risk across GPUs. [Live rendering and exact-lens gate](src/main.js:1555) · [Framebuffer allocation](src/dof.js:298) · [WebGL float renderability](https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float)

**16. Sketchfab’s filter misses NoAI declarations outside public tags**  
High confidence · Defect  
I queried a public downloadable model whose page declares NoAI. Its search record passed ShotRef’s licence, face count and GLB size gates, and both search and model-detail JSON had zero public tags. `noAI()` only checks those tags. Sketchfab documents that the account-wide setting updates page metadata without updating the public tags.  
**Fix:** Check an authoritative NoAI signal before offering and again before downloading a model. If Sketchfab offers no reliable API field, confirm a supported way to read the designation and withhold results whose status cannot be resolved. Medium risk to search availability. [Filter and download recheck](electron/sketchfab.cjs:238) · [Public model designation](https://sketchfab.com/3d-models/naruto-eb8c3f9a617f420cb30e98dff569c780) · [Sketchfab’s account-wide NoAI rule](https://sketchfab.com/blogs/community/introducing-the-noai-createdwithai-tags)

**17. The connector sends its reusable credential before authentication**  
Medium confidence in cross-account reach · Defect  
With the connector enabled, `onSock()` includes the credential in its pre-authentication reply and renderer-ready broadcasts it to every connected socket. The bridge treats that value as proof of ShotRef’s identity. The bundled Node pipe implementation uses Windows’ default security descriptor, which grants read access beyond the owner. I verified the implementation and documented defaults, without a second-account host test.  
**Fix:** Limit pipe access to the current Windows user and local connections. Remove reusable credentials from greeting messages and migrate installed bridges deliberately. High compatibility risk because installed bridges do not update themselves. [Pipe handshake](electron/connector.cjs:168) · [Renderer-ready broadcast](electron/connector.cjs:264) · [Node pipe implementation](https://github.com/nodejs/node/blob/v24.22.3/deps/uv/src/win/pipe.c) · [Windows pipe permissions](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-createnamedpipew)

**18. Cancelling a queued connector request can still change the scene**  
High confidence · Defect  
Cancel an MCP call after the bridge has sent it, while an earlier call is still running. The bridge checks the cancellation signal before dispatch only. The queued call still runs unless the socket disconnects or ShotRef’s own timeout drops it.  
**Fix:** Forward cancellation by call ID and retire queued work before it starts. Return a distinct result if edits already committed. Medium risk because old bridge messages must still work. [Bridge handler](connector/bridge.mjs:55) · [Pending call](connector/bridge.mjs:163) · [Renderer queue](src/ai/connector.js:244)

**19. The updater’s requests bypass ShotRef’s host allowlist**  
High confidence · Defect  
On any installed update check, ShotRef attaches its network rule to `session.defaultSession`, while locked `electron-updater` 6.8.11 sends requests through its own partition. The rule therefore never sees the updater’s requests or redirects. Package checksum verification is a separate control and still applies.  
**Fix:** Apply the origin rule to the updater’s actual `netSession` and test the redirects GitHub Releases uses. Medium risk because an incomplete allowlist can prevent legitimate updates. [Session hardening](electron/main.cjs:435) · [Intended updater rule](electron/updater.cjs:47) · [Locked updater executor](node_modules/electron-updater/out/electronHttpExecutor.js:6)

**20. The desktop runtime predates published Chromium and Node security fixes**  
High confidence in the version gap · Improvement  
The lock pins Electron 45.4.1, which ships Chromium `156.0.8078.100` and Node `24.22.3`. Chromium `156.0.8078.157` includes nine later security fixes, and Node `24.24.0` is a later security release. Both are covered by the available Electron 45.8.2. I did not establish which upstream defects are reachable through ShotRef.  
**Fix:** Update within the 45.x line and check Windows installation and updating, model and image import, and hardware video export. Medium regression risk. [Electron lock entry](package-lock.json:2214) · [45.4.1 runtime](https://releases.electronjs.org/release/v45.4.1) · [Chromium security fixes](https://chromereleases.googleblog.com/2026/12/extended-stable-update-for-desktop_01746129279.html) · [Node security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) · [Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2)

**21. Publishing can tag artifacts built from a different commit**  
High confidence · Defect  
Build candidate A, commit and push a fix B without changing the version, then run `publish:win`. The script checks that B equals remote main and that the local outputs contain the right version. It does not tie those outputs to B or verify the installer against the update feed before publishing. Windows and web artifacts can also come from different builds with the same version.  
**Fix:** Require a build manifest containing the commit and output digests, and check it alongside `latest.yml` before creating the release. Low risk to runtime and medium risk to release tooling. [Artifact checks and tag creation](scripts/publish-release.mjs:19) · [Page build metadata](build.mjs:21)

**22. A benchmark run name can delete its parent output directory**  
High confidence · Defect  
`ai-bench.cjs` accepts dot-only names that resolve to the benchmark root or its parent. The replacement guard checks only for a report at the resolved destination, then recursively deletes that destination. A pure Windows path check confirmed both resolutions.  
**Fix:** Validate a resolved direct child before any cleanup and require explicit replacement for any existing output directory. Low risk. [Name validation and cleanup](scripts/ai-bench.cjs:65)

**23. Long vehicle shots repeatedly calculate distance from the first key**  
High confidence · Improvement  
Late in a long car or bike shot, every rendered pose recomputes the vehicle’s entire distance travelled in 1/40-second steps for wheel or crank rotation. That work grows with elapsed shot time, vehicle count and render samples, so motion blur multiplies it. People already use a cumulative distance table.  
**Fix:** Cache cumulative vehicle distance by track and interpolation, with a short final partial interval at the requested time. Medium risk to wheel phase across waits, reversals and scrubs. [Distance loop](src/main.js:2849) · [Wheel and crank consumers](src/main.js:3665)

**24. Wet scenes build track and spray geometry before culling it**  
High confidence in work scaling · Improvement  
In a long rain or snow shot with many moving vehicles, the first wet frame after a path change can process the whole shot at 24 Hz per vehicle. It concatenates the resulting arrays and constructs geometry before applying distance and time culling. Off-camera cars contribute to the startup work.  
**Fix:** Index events by time and ground region before creating geometry. Reuse each vehicle’s cached events across unrelated edits. Medium risk to tracks that need to persist after a car leaves the frame. [Whole-shot generation](src/main.js:1463) · [Geometry creation and culling](src/weather-ground.js:276)

**25. A saved plain colour can remove the work limit from unrelated textures**  
High confidence · Defect  
Recolour an ordinary material on an imported model that also has a complex painted texture. Any saved colour override sends the model through full texture analysis, even for textures untouched by the override. The full path replaces the normal analysis budget with `Infinity`, on the UI thread.  
**Fix:** Reanalyse only the textured materials referenced by saved overrides and keep other materials on the bounded path. Medium risk to compatibility with older saved colours. [Full analysis switch](src/main.js:2272) · [Unbounded call](src/main.js:2313) · [Saved override caller](src/main.js:2336)

## Low severity

**26. Find a model can mix queries or hide results beyond an empty page**  
High confidence · Defect  
Type a new query, then click Show more before the debounce fires. The append reads the new text with old pagination and marks the new query as already loaded. Separately, Sketchfab can return no accepted results and a valid continuation cursor, but the drawer’s empty-state return hides Show more.  
**Fix:** Tie continuation to the query represented by the displayed grid, and expose a valid cursor even after an empty page. Low risk. [Drawer debounce and pagination](src/find-model.js:103) · [Sketchfab continuation](electron/sketchfab.cjs:258)

**27. Assistant result controls lose the shot they refer to**  
High confidence · Defect  
Start a build on Shot 1, switch to Shot 2 while it runs, then click the result’s Play shot. It plays Shot 2. Also, from an implicit single-shot project, adding the first suggested angle creates a real Shot 1 ID. The remaining cards still use the old implicit ID, so their previews stop working on Shot 1 while Add still acts against whichever shot is current.  
**Fix:** Carry a stable document, take and shot identity on each result card and use it for Play, Preview and Add. Low to medium risk around first-shot creation and undo. [Play control](src/assistant-ui.js:456) · [Angle ownership](src/main.js:14268) · [Playback callback](src/main.js:15680)

**28. A locked item can receive a key that changes its motion**  
High confidence · Defect  
Lock a keyframed object and use **K** or **Add key** between its keys. `addKeySel()` writes the key without a lock check. Adding the sampled pose can change the curve between the other keys. A pure Node check confirmed that inserting such a key changes a sample under both Smooth and Ease interpolation.  
**Fix:** Apply the same lock guard used by key removal before writing the key. Low risk. [Key insertion](src/main.js:7272) · [Interpolation](src/keys.js:29)

**29. A fast Walk can produce a negative stride and cadence**  
High confidence · Defect  
Give a walker closely spaced keys over a large distance, or scale it down enough that its speed in body units becomes large. The stride polynomial crosses zero and cadence divides by it. A pure Node check returned a negative stride and cadence for a standard-height Walk at 23 m/s. This can break leg motion even though the position keys remain valid.  
**Fix:** Saturate the stride law in its valid range and bound cadence before advancing the gait phase. Low to medium risk to fast gait transitions. [Stride and cadence](src/gait.js:81) · [Path-speed input](src/main.js:2963)

**30. Packaged-video cancellation has a gap before download handoff**  
High confidence · Defect  
Export the video, photos and prompt as a ZIP. Press Cancel while the encoded video is being read into the pack. Both encoding paths have already made their final cancellation check. They await packaging and then call `saveFile()` unconditionally.  
**Fix:** Check the cancel flag immediately before handing the file over. Low risk. [Packing and save handoff](src/main.js:12326) · [MP4 completion path](src/main.js:12355) · [WebM completion path](src/main.js:12382)

**31. The car-chase checker can overwrite its sample and certify the wrong output**  
High confidence · Defect  
`--set` and `--bake` together write preview settings into the tracked sample. The bake branch also exits successfully after logged page errors. Separately, the playback check counts independent `requestAnimationFrame` callbacks, and its video check accepts WebM where the recorded target calls for MP4.  
**Fix:** Reject the incompatible flags and abort before replacing the sample on page errors. Measure ShotRef’s draw counter and playhead progression, and assert MP4 for the MP4 target. Low risk to production code. [Bake path](scripts/check-street-chase.cjs:65) · [Video check](scripts/check-street-chase.cjs:190) · [Playback check](scripts/check-street-chase.cjs:290)

**32. The lockfile has affected build packages and one affected updater dependency**  
High confidence in the version matches · Improvement  
OSV matched `tar` 7.5.23, `cross-spawn` 7.0.6, `minimatch` 9.0.9 and 10.2.6, `semver` 7.7.4, and `hono` 4.13.24. The Windows build dependencies merit an upgrade. I found the updater using version parsing and comparison, while the reported `semver` weakness is in range parsing. The `hono` advisory concerns an AWS adapter, while the shipped connector uses stdio.  
**Fix:** Upgrade via compatible parent packages or tested overrides. Verify packaging and updater behavior after resolving the lockfile. Medium risk for the major `tar` and `minimatch` upgrades. [Lockfile](package-lock.json) · [Builder dependency issue](https://github.com/electron-userland/electron-builder/issues/10683) · [tar](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m) · [cross-spawn](https://github.com/advisories/GHSA-w3gc-668g-rf8f) · [minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) · [Hono](https://github.com/advisories/GHSA-fchq-xxfc-3c5m)

## Needs verification

- **WebM timing under load.** The fallback requests frames from a live canvas and paces them with timers. Force the fallback on a demanding shot, then compare the resulting container’s frame timestamps, count and duration with the requested timeline. The existing WebM context-loss test checks a different property. [WebM render loop](src/main.js:12365) · [Canvas capture behavior](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream)
- **Timeline drag interrupted by a rebuild.** The object key and pose drag handlers listen for pointer up and cancel. Unlike the selection box, they have no `lostpointercapture` cleanup. Hold a key while resizing the timeline or letting an assistant edit rebuild its DOM, then inspect the track and undo step. [Key and pose drag](src/main.js:7198) · [Timeline rebuild](src/main.js:7132)
- **Large contact sheets and ZIPs.** The sheet grows with shot count, and the ZIP writer uses classic 32-bit sizes and offsets. Use generated fixtures near the canvas and ZIP limits to establish whether each supported host reports a clean failure, produces a partial result, or exhausts memory first. [Contact sheet sizing](src/main.js:10992) · [ZIP footer](src/main.js:10914)
- **Installed and hosted behavior.** Verify an update using a previously installed copy, pipe access from a second Windows account, and download refusal in the real claude.ai artifact. A static check or stub cannot settle those host-specific behaviors.

## Overall judgement

Keep the shared project format and the single-page build. The recurring cost is that long operations borrow mutable renderer state while saving, importing or acting on behalf of the assistant. Small, explicit ownership checks at those boundaries would fix several failures together. Recovery writes likewise need one definition of complete: the scene and its required assets are durable. The older `reseatRiders()` helper is a small example of drift: repository search found its definition, host exposure and documentation, while the actual kind-change flow uses `switchKind()`. Remove the dead host entry and update the architecture when that area next changes. [Vehicle helpers](src/main.js:8490) · [Assistant host](src/main.js:14756)

## Important behavior with no automated check found

- **Recover complete work after a failure.** Inject a request-level IndexedDB error after earlier writes or deletes have queued. Reload immediately after placing a new model. Hold a desktop Save pending, edit, and then try Open. The current quota tests throw synchronously, the immediate-reload test adds a box, and the desktop edit-during-Save test covers Close. [Quota tests](test/smoke.cjs:23198) · [Reload test](test/smoke.cjs:15769) · [Close test](test/desktop.cjs:323)
- **Verify the exported result.** Check the first and last decoded video frames after a delayed asset load, the batch lock across a delayed shot photo, actual saved file counts under browser download policy, and duration and frame timing in the WebM fallback. Existing batch tests check normal completion, cancellation during rendering and a failed save. [Batch success test](test/smoke.cjs:4224) · [Batch failure test](test/smoke.cjs:7719)
- **Keep late work on its original target.** Cover a retry after changing takes or deleting its shot, a paced-stop drag interleaved with a replacement path, and cancellation after a connector call has entered the queue. Add an account-wide NoAI fixture with empty API tags. [Existing retry test](test/smoke.cjs:17312) · [Existing NoAI test](test/desktop.cjs:2570)

## Honest coverage and gaps

- **Read in full:** the build and publishing scripts, all other tracked `scripts/` files, the core project normalizer, and the rendering helpers for animals, boarding, depth of field, follow, gait, paint, sky, trees and weather. The audit also traced the Electron shell, IPC, connector, updater, model search and OAuth handlers, the renderer assistant and Find a model workflows, and the relevant project rules and recorded decisions.
- **Read in part:** `src/main.js` across the named workflows and their failure paths, `src/index.html` with emphasis on its controls and modal wiring, and the smoke and desktop suites by relevant test and fixture. Several renderer helpers, construction and UI sections, and the remaining tests did not receive a line-by-line pass. I enumerated the complete lockfile and queried OSV for all **376** distinct package-version pairs. The independent upstream bug search was selective.
- **Verification limits:** The code findings are static unless I indicated a pure Node check or a public API check. I did not start a browser or ShotRef, build the app, or run either test suite. The camera fix worktree was at `1c89684` and already had local changes to `src/main.js`. I checked the finding against that working copy. The main checkout remained clean.
- **Scope deviation:** A delegated check read generated `release/latest.yml` and `release/win-unpacked/resources/app-update.yml`, listed release metadata and hashed the installer before the exclusion was relayed. The findings above do not rely on those reads. No secret file or application archive was opened. The source explicitly packages the shared Poly Pizza key in the Windows app, as recorded in the project decisions. I did not treat that deliberate distribution as a new leak.
