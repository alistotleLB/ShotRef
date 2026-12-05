# AI assistant: the chat popup (UI design)

Date: 5 December 2026. Status: mockups approved by Ali ("yeah they look good", 5 December 2026), not built.
Engine it sits on: `docs/superpowers/specs/2026-12-05-ai-assistant-design.md` (branch `claude/project-thread-vsc82o`).
Mockups: `ai-chat-popup/*.png`, made from `ai-chat-popup/mockup.html` (open it with `#setup`, `#empty`, `#question`, `#building`, `#done`, `#angles`, `#photo`, `#photosent`, `#errors`, `#hidden`). The backgrounds and the three angle pictures are real renders of the built page.

## The task, walked through

Ali types "Two cops chase a runner between parked cars at sunset, low angle". The assistant asks which way they run and how long the shot is, with tap-to-answer choices. He taps "Towards the camera" and "8 s". The stage fills in while he watches the 3D view and the camera picture; the popup ticks off each change as it lands. When it's done, the whole answer is one undo step, with an "Undo this" button on it. He asks for 3 angles, points at each to see it in the camera picture, and clicks one to add it as Shot 2.

Where he looks while it works: the 3D view and the camera picture. The popup never covers them.

## Three lines

- **Layout:** a floating card, 328 px wide, anchored to the bottom right, exactly over the right-hand panel (the right panel is 336 px). The 3D view and the camera picture stay fully visible. Height grows with the conversation up to the space between the top bar and the timeline, then the thread scrolls.
- **Signature element: the build list.** Each answer that builds anything shows one list of plain-English changes ("Added Runner, Cop 1 and Cop 2", "Camera low, 24 mm, behind the cars"), each ticked as it lands on the stage, headed "Building · 4 of 7" then "Built · 7 changes · one undo step", with "Undo this" underneath. It reads like a call sheet, not a chatbot.
- **Live response:** the scene builds on the stage step by step as the list ticks (one `onTool` = one line). Pointing at a proposed angle shows it in the camera picture straight away; leaving puts the real camera back. Nothing animates for decoration.
- **Palette, type, density:** ShotRef's own tokens (`--panel`, `--card`, `--field`, `--line2`, `--ink`, `--mute`, `--ok`, `--danger`), Segoe UI at 11.5 / 13 / 15 px, radius 7 px, the floating shadow the menus use. Orange only on the Send button and the Save key button (the audit's rule: orange points at the one next action).

## Where it lives

- **Launcher:** a top-bar button "Assistant" (chat icon), left of Video | Still. Click toggles the popup; Ctrl+K also toggles it (check it's free in the keymap first). Shown only where `hasFeature('assistant')` is true (desktop now, Pro later); on the web page and claude.ai neither the button nor the popup exists.
- **While hidden and working**, the launcher reads "Building… 4 of 7" with a small spinner; when a reply arrives unseen it shows a small dot. Hiding never stops the work.
- **Header:** "Assistant", then "New chat" (+) and "Hide" (chevron). No close (×): hiding is the only way out, the conversation stays until New chat.
- **Context line** under the header once a chat starts: project name · current shot, so it's clear what the assistant will change.
- The popup sits above panels but below modals (z-index between `#movePeek` 45 and `.modal` 50). It hides itself during the tour and practice stage, and during an export.

## States

1. **No API key** (`nokey`, `setup.png`): "Connect your Anthropic account". Text: "The assistant builds scenes for you, using your own Anthropic API key. Anthropic bills that account for what you use." Field "API key" (placeholder `sk-ant-…`, shown as dots after saving), note "Kept on this computer only, in Windows' secure storage.", button **Save key**, link "Get a key from Anthropic" (opens the system browser). The same field lives in Settings, AI assistant; this is a shortcut to it, not a second store.
2. **Empty** (`empty.png`): "What's the shot?" / "Describe it in your own words, or drop a location photo. I'll ask if anything's unclear, then build it on the stage." Three starters, clicking fills the box (doesn't send): "Two cops chase a runner between parked cars at sunset, low angle", "A couple argues across a kitchen table, slow push in", "Rebuild a location from a photo" (opens the file picker). The box has focus.
3. **Question** (`question.png`): the assistant's text, with the question in bold, and choices as outlined round buttons. Clicking a choice sends it as the user's reply. Typing still works ("Answer, or tap a choice above"). Choices come from the assistant's reply (a short list it gives with the question); no engine change needed.
4. **Building** (`building.png`): one line before the list ("Building it now. Watch the stage."), the build list with done (green tick), now (spinner, ink colour) and waiting (`--mute` dot, still readable at 4.5:1) lines. A line is ticked only after its change is on the stage, so the list, the stage and the timeline always agree. Send turns into **Stop**. The box stays typeable so the next note can be ready.
5. **Built** (`done.png`): list header "Built", "7 changes · one undo step", quiet **Undo this** button (it calls the app's undo only if that answer's step is still the latest; otherwise it's greyed with the tip "Undo the later changes first"). Then a short next-step line and two suggestion choices.
6. **Angles** (`angles.png`): "Three other ways to cover it. Point at one to preview it in the camera picture." Three rows: 16:9 thumbnail (the real render), bold name, one line of reasoning, and its own **Add as Shot 2** button. Pointing at (or focusing) a row previews it in the camera picture, whose label changes from "CAMERA" to "Preview · Long lens from the side"; leaving puts the real camera and label back. Only the button adds: a new shot from that camera, toast "Shot 2 added", and the button becomes "Added as Shot 2" with a tick.
7. **Photo drop** (`photo.png`): dragging a file over the popup shows a dashed outline "Drop the photo to build from it / JPG, PNG or WebP". The photo button in the box opens the file picker. Dropping a photo on the 3D view keeps today's behaviour (location photo); the popup is the only place a photo goes to the assistant.
8. **Photo sent** (`photosent.png`): the photo shows inside the user's message, then the assistant says what it sees and asks before using it as the backdrop.
9. **Errors** (`errors.png`), each inline in the thread, never a toast or modal, always saying whether the stage changed:
   - `offline`: "Couldn't reach Anthropic" / "Check your internet connection, then try again. Nothing on the stage changed." [Try again]
   - `credit`: "Your Anthropic account is out of credit" / "Add credit on Anthropic's site, then try again." [Add credit] [Try again]
   - `busy`: "Anthropic is busy right now" / "Trying again in 20 s." [Try now] (count down in place; the number changes instantly, no animation)
   - `refusal`: "I can't help with that one." / "Try describing the scene a different way." (no button)
   - `rounds`: list header "Stopped", "I hit my step limit, so I stopped there. What's built stays, or undo it in one go."
   - `cancelled` (Stop pressed): list header "Stopped", "Stopped. What's built stays." with Undo this.
   - A failed single action is a red × line in the list ("Couldn't add puddles"), with a word, not colour alone.
10. **Hidden** (`hidden.png`): see Launcher.

Long text: messages wrap; a very long user message is clipped to 8 lines with "Show all". Narrow window (1100 × 700): the popup keeps 328 px and caps its height to the space available; the thread scrolls, the box never leaves the screen.

## Behaviour

- Enter sends, Shift+Enter makes a new line, Esc hides the popup (Esc first stops nothing). Focus goes to the box on open and after each reply.
- The popup is a `role="dialog"` without `aria-modal` (the stage stays usable). The thread is `role="log"` `aria-live="polite"`, so replies and list lines are read out.
- New chat during a build asks nothing: it's greyed until the build ends or Stop is pressed.
- The conversation lasts for the window's life; it is not saved in the project (the project only keeps what was built). Switching project starts a new chat, with a line "New project, new chat."
- Names from the project (items, shots) go into the page as text (`textContent` / `h()`), never markup. The assistant's own text is also shown as plain text, with only **bold** turned into `<b>` by the popup.
- Text never goes through `alert`/`confirm`/`prompt`.

## Code shape

All in one module, `src/assistant-ui.js`, imported by `main.js` only behind `hasFeature('assistant')`, so the Pro switch removes the whole thing. It talks to the engine only through `ask`, `stop`, `reset` and the `onText`/`onTool` callbacks; undo through the app's own undo. CSS goes in `src/index.html` under one `/* assistant */` block using the existing tokens.

## Astra's review (5 December 2026) and what changed

Astra (Codex) saw only five screenshots. Changes made from it: pending lines and the list's count are brighter and 13 px; each angle has its own Add button, separate from previewing; the camera picture is labelled while previewing; the mockups no longer show a list that disagrees with the stage (8 s now matches the timeline); the errors screen shows one error at a time. Kept as approved: the floating popup over the right panel (Astra suggested docking it into the panel). Hiding it gives the panel back, and the launcher keeps showing "Building… 4 of 7". Astra's own mockup: `ai-chat-popup/astra-popup.jpg` if copied in, otherwise on Ali's PC in `%TEMP%\shotref-ai-review\astra`.

## Not in this design

- The "Add this to the main objects library" right-click on project models belongs to the Add panel (engine thread, step 1).
- Voice input, saved chat history, and several chats at once.
