# Voice dictation in the task editor

## Problem
Adding a task means typing on a phone. The user wants to tap a mic, speak, and have the words appear in the field,
for free.

## Decisions (agreed with the user)
- A mic button on the **Task** title field and on the **Notes** box of the task editor (new and edit).
- Spoken text is **appended** to what is already in the field (a space between them; nothing is lost).
- Language: the **browser's language** (`navigator.language`), no setting.
- Listening **stops by itself after a pause**; tapping the mic again stops it early.

## Approach
The browser's Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`): free, no key, no server change.
Chrome, Edge and Safari support it; Firefox does not, so where it is missing the mic buttons are not shown at all.
Chrome sends the audio to Google to transcribe it; it needs a connection.

## Design
- New classic script `public/dictation.js`, defining one global `Dictation` (IIFE, same style as `sync.js`).
  - Pure: `appendTranscript(existing, spoken)` and `recognitionClass(win)`.
  - DOM-free controller: `createDictation({ Recognition, lang, onText, onListening, onError })` → `{ start, stop, abort,
    isListening }`. One recognition at a time; `continuous = false`, `interimResults = false`.
  - DOM wiring: `attachMic(field, options)` adds a mic button beside the field; tapping toggles listening; the result is
    appended and an `input` event is dispatched so the editor's listeners see the change.
  - `stopAll()` aborts any listening; called when the sheet closes.
- Errors become a toast with what to do: microphone blocked → allow it in the browser's site settings; no speech →
  try again; network → needs a connection. An aborted session is silent.
- Button: accessible name ("Dictate task" / "Dictate notes"), `aria-pressed` while listening, a visible listening
  state (pulse that honours `prefers-reduced-motion`), at least 44px touch target, matches the app's field styling.
- `_headers`: `Permissions-Policy` allows `microphone=(self)` (it currently blocks it).
- `index.html` loads `dictation.js` before `app.js`; `sw.js` caches it and the cache name is bumped.

## Tests
`test/dictation.test.js` loads the script in `vm` (like `test/sync.test.js`) and covers `appendTranscript`,
`recognitionClass`, and the controller with a fake recognition class (start, result appended, stop, auto end,
errors mapped, second start while listening ignored). The existing public-scripts test guards global name clashes.

## Quick add
The "+ Add a task" boxes on the matrix quadrants and the Goals screen (stage tasks and daily practice) get a mic too.
Once speech is recognised the task is added at once, as if Enter was pressed: `attachMic(field, { submitOnText: true })`
calls `field.form.requestSubmit()`, so the existing submit handlers run unchanged. `render()` attaches these mics after
every rebuild of the page. If the view re-rendered while the user was speaking, the field is gone (`!isConnected`) and
the result is dropped instead of written into a detached box; the same guard covers the editor mics.

## Accepted trade-off
Words still being recognised when the editor is saved or closed mid-dictation are dropped (closing aborts the session).

## Phones (2026-12-20)
The user does not want the mic on phones: their keyboards already have one. `attachMic` adds no button on screens
up to 760px wide, the app's phone layout breakpoint.
