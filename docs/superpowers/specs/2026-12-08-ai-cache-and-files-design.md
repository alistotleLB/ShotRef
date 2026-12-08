# A cheaper cache inside one answer, and pictures sent once (design)

Date: 2026-12-08. Steps 6 and 7 of the seven assistant improvements Ali picked. Main process only (`electron/ai.cjs`); the page and the
agent don't change. Facts checked with the claude-api skill on 2026-12-08: Opus 5.5 cache writes cost 1.25x the input price for 5 minutes and
2x for an hour; reads cost $0.20 per million tokens (0.05x); within one request, hour-long breakpoints must come before 5-minute ones; at most
4 breakpoints; `max_tokens: 0` prewarms the cache without a reply. The Files API is out of beta (`client.files.upload/delete`, SDK 1.17.0);
an image block takes `source: { type: 'file', file_id }`, also inside a tool result; uploads may expire by themselves (`expires_in_seconds`,
1 hour to 90 days); upload and delete are free; the content costs the same tokens as inline.

## Step 6: the cache

What the numbers say:

- **Inside an answer:** in the paid test set (9 answers) and the usage log, rounds start a few seconds to about 3 minutes apart, never 5
  (start to start). A 5-minute entry is always read back in time, so the hour-long price buys nothing there. Every round's new part (tool
  results, pictures, the scene text) is stored at 2x today; that is 9k to 57k tokens an answer, 25% to 56% of its cost.
- **Between answers:** the person reads, watches the shot and edits by hand, often for more than 5 minutes (audit X2). With only 5
  minutes, the whole last answer would be stored again at the next message (2x), not read (0.05x). That break-even is a pause of over 5
  minutes after about 38% of answers, which is likely, so the tail alone can't simply go to 5 minutes.

Design:

- Tools and the system prompt: an hour, as now (shared by every chat).
- The conversation's moving tail (the automatic breakpoint): 5 minutes.
- **The seal:** when the answer is over, the page asks for the seal of the reply the chat ends on (only it knows: a final check's "OK" is
  taken back out), and one more request goes out at once, in the background: the same request with
  the reply appended, an hour-long breakpoint on the reply's last text or tool call, a one-character placeholder question, and
  `max_tokens: 0` (no reply). It costs a cache read of the chat so far (0.05x) plus storing the last round for an hour, and the next
  message then reads the whole chat back at the cache price whenever it comes within the hour. It is skipped for a reply written by a
  fallback model (another model's cache), and when the window's last request began over 4.5 minutes before (the chat's 5-minute entries
  may be gone, and the seal would store it all at 2x). It is stopped with the window's requests, retried once, logged in the usage log as
  `seal-<id>`, and its cost joins the chat's; a failure is logged and ignored.

Expected: the rounds' storing cost falls by 37.5% (2x to 1.25x). The seal adds about 0.05x of the chat's length per answer. On the test
set that is 7% to 18% off an answer's cost. Measuring it needs a paid run (Ali's yes first).

## Step 7: pictures sent once

Today every request carries every picture of the chat again as base64 (up to 40 pictures, 12 MB). The tokens are cached, but the bytes
still go up each round.

- Only the assistant's own look and scan pictures (images inside tool results) go up; the person's photos stay inline.
- Each picture is decided once for the session by its content's hash: uploaded (then sent as a file reference) or inline. A picture never
  switches between the two, because that would change the cached chat and it would be stored again.
- An upload that fails, or takes over 8 s, keeps that picture inline. At most 400 uploads a session.
- A request refused because a file is missing (deleted, expired, another key's) is sent once more at once with every picture inline, and
  the pictures stay inline after that.
- Cleanup: uploads expire on Anthropic's side after 3 days whatever happens. Each id is noted in `userData/shotref-ai-files.json` (ids
  and a hash of the key, never the key) and deleted at quit (waiting up to 2.5 s); any left over are deleted at the next start, with the
  same key. A key that is removed or replaced has its uploads deleted first. An upload that ends after the key changed is deleted, not
  used. Stop aborts uploads under way.
- The usage log gets `pics: { file, inline }` per request.

## Tests

`npm run test:desktop`: the request's cache settings (system an hour, tail 5 minutes); the seal after each answer (same messages plus the
reply, `max_tokens` 0, an hour on the reply's last text); pictures uploaded once and referenced after, a failed upload staying inline, a
missing file sent again inline, the person's photos not uploaded, uploads noted and deleted.

## Outcome (2026-12-08): measured, then undone

Built in ea20eb1, measured with paid runs (Ali's yes, $1.65 in all), undone at Ali's choice ("undo the problematic changes").

- **5-minute tail inside an answer:** worked. Test-set requests 1 and 4 wrote 25.6k and 22.2k tokens at $5 instead of $8 a million:
  about $0.08 (9%) and $0.07 (13%) cheaper an answer. But without the seal, every message sent after a pause of over 5 minutes pays to
  store the whole chat again (about $0.15 to $0.25 in a typical chat), and Ali often stops to look at the scene.
- **The seal:** accepted (`max_tokens: 0` with fallbacks and context management: stop reason `max_tokens`, 0.6 s) and it worked (after a
  6.5-minute pause the next message read all 30.3k tokens from the cache). But it read only the system and tools (23.9k, an hour) and
  wrote the rest of the chat again at the hour price: Anthropic does not read 5-minute entries for a later hour-long breakpoint. So each
  answer's seal costs about the whole chat at $8 a million, more than the tail saves.
- **Pictures sent once:** uploads and file references worked and were read from the cache. A picture costs the same tokens either way:
  only upload time is saved. A missing file (a 404) was caught, but sending the pictures inline then changes earlier messages, and
  Anthropic refused the request: "Invalid `signature` in `thinking` block. The block is bound to a different conversation." The chat
  then fails on every message. A key change in a chat, or a renewed upload near its expiry, would do the same.
- So the tail is an hour again and pictures go inline, as before. Lesson: within a chat, never change what an earlier message sent, and
  measure caching changes with a paid run before building on them.
