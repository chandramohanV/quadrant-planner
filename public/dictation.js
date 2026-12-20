// Voice typing: a mic button beside a text field that appends what the browser's speech recognition hears.
const Dictation = (() => {
  const ERROR_MESSAGES = {
    "not-allowed": "Voice typing is blocked. Allow the microphone in the browser's site settings (on iPhone, also turn on Dictation in Settings).",
    "service-not-allowed": "Voice typing is blocked. Allow the microphone in the browser's site settings (on iPhone, also turn on Dictation in Settings).",
    "no-speech": "Didn't hear anything. Tap the mic and try again.",
    "network": "Voice typing needs an internet connection.",
    "audio-capture": "No microphone found.",
  };
  const START_FAILED_MESSAGE = "Couldn't start voice typing. Try again.";
  // Stopping on purpose (or closing the editor) is not a failure worth telling the user about.
  const SILENT_ERRORS = ["aborted"];
  // Phones already have a mic on their keyboard, so the button only appears on wider screens.
  // Same width as the phone layout breakpoint in index.html.
  const PHONE_SCREEN = "(max-width: 760px)";
  const MIC_ICON = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

  // Spoken text goes after what is already typed, so nothing the user wrote is lost.
  function appendTranscript(existing, spoken) {
    const addition = spoken.trim();
    if (!addition) return existing;
    if (!existing || /\s$/.test(existing)) return existing + addition;
    return `${existing} ${addition}`;
  }

  const isPhoneScreen = win => Boolean(win.matchMedia && win.matchMedia(PHONE_SCREEN).matches);

  const recognitionClass = win => win.SpeechRecognition || win.webkitSpeechRecognition || null;

  const errorMessage = code => ERROR_MESSAGES[code] || `Voice typing stopped: ${code}`;

  function createDictation({ Recognition, lang, onText, onListening, onError }) {
    let recognition = null;
    const isListening = () => recognition !== null;
    const finish = () => { recognition = null; onListening(false); };
    const transcriptOf = event => [...event.results].filter(r => r.isFinal).map(r => r[0].transcript).join(" ");
    // A session that was aborted or replaced may still fire late events; only the current one may change state.
    const whenCurrent = (session, handler) => event => { if (session === recognition) handler(event); };

    function start() {
      if (isListening()) return;
      const session = new Recognition();
      session.lang = lang;
      session.continuous = false;
      session.interimResults = false;
      session.maxAlternatives = 1;
      session.onresult = whenCurrent(session, event => onText(transcriptOf(event)));
      session.onerror = whenCurrent(session, event => { if (!SILENT_ERRORS.includes(event.error)) onError(errorMessage(event.error)); });
      session.onend = whenCurrent(session, finish);
      recognition = session;
      try {
        session.start();
      } catch {
        finish();
        onError(START_FAILED_MESSAGE);
        return;
      }
      onListening(true);
    }
    const stop = () => { if (recognition) recognition.stop(); };
    const abort = () => {
      if (!recognition) return;
      const session = recognition;
      finish();
      session.abort();
    };
    return { start, stop, abort, isListening };
  }

  // The view may have re-rendered while the user spoke; writing into a field that is gone would lose the text silently.
  // Quick-add boxes submit their form so the existing add-task handler runs as if Enter was pressed.
  function deliverText(field, text, submitOnText) {
    if (!field.isConnected || !text.trim()) return;
    field.value = appendTranscript(field.value, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    if (submitOnText) field.form.requestSubmit();
  }

  let active = null;
  const stopAll = () => { if (active) active.abort(); };

  function attachMic(field, { label, win = window, submitOnText = false, onError }) {
    const Recognition = recognitionClass(win);
    if (!Recognition || isPhoneScreen(win)) return null;
    const wrap = document.createElement("div");
    wrap.className = "dictate";
    field.replaceWith(wrap);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mic";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = MIC_ICON;
    wrap.append(field, button);

    const dictation = createDictation({
      Recognition,
      lang: win.navigator.language,
      onText: text => deliverText(field, text, submitOnText),
      onListening: listening => button.setAttribute("aria-pressed", String(listening)),
      onError,
    });
    button.setAttribute("aria-pressed", "false");
    button.onclick = () => {
      if (dictation.isListening()) return dictation.stop();
      stopAll();
      active = dictation;
      dictation.start();
    };
    return button;
  }

  return { appendTranscript, recognitionClass, deliverText, createDictation, attachMic, stopAll };
})();
