import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/dictation.js is a classic browser script, so load it the way the page does: as a script defining a global.
const source = readFileSync(new URL("../public/dictation.js", import.meta.url), "utf8");
const Dictation = vm.runInNewContext(`${source}\nDictation`, { Event });

class FakeRecognition {
  static instances = [];
  constructor() { this.calls = []; FakeRecognition.instances.push(this); }
  start() { this.calls.push("start"); }
  stop() { this.calls.push("stop"); }
  abort() { this.calls.push("abort"); }
}

function controller() {
  FakeRecognition.instances = [];
  const seen = { texts: [], listening: [], errors: [] };
  const dictation = Dictation.createDictation({
    Recognition: FakeRecognition, lang: "nl-NL",
    onText: text => seen.texts.push(text),
    onListening: value => seen.listening.push(value),
    onError: message => seen.errors.push(message),
  });
  return { dictation, seen };
}

test("appendTranscript adds spoken text after the existing text with one space", () => {
  assert.equal(Dictation.appendTranscript("Buy milk", " and eggs "), "Buy milk and eggs");
  assert.equal(Dictation.appendTranscript("", "  hello "), "hello");
  assert.equal(Dictation.appendTranscript("line one\n", "two"), "line one\ntwo");
  assert.equal(Dictation.appendTranscript("keep", "   "), "keep");
});

test("recognitionClass finds the standard class, then the webkit one, else null", () => {
  const standard = function Standard() {}, webkit = function Webkit() {};
  assert.equal(Dictation.recognitionClass({ SpeechRecognition: standard, webkitSpeechRecognition: webkit }), standard);
  assert.equal(Dictation.recognitionClass({ webkitSpeechRecognition: webkit }), webkit);
  assert.equal(Dictation.recognitionClass({}), null);
});

test("start configures a single-phrase recognition in the given language", () => {
  const { dictation, seen } = controller();
  dictation.start();
  const [recognition] = FakeRecognition.instances;
  assert.equal(recognition.lang, "nl-NL");
  assert.equal(recognition.continuous, false);
  assert.equal(recognition.interimResults, false);
  assert.deepEqual(recognition.calls, ["start"]);
  assert.equal(dictation.isListening(), true);
  assert.deepEqual(seen.listening, [true]);
});

test("a result delivers the final transcript and the end flips listening off", () => {
  const { dictation, seen } = controller();
  dictation.start();
  const [recognition] = FakeRecognition.instances;
  recognition.onresult({ results: [[{ transcript: "hello" }], [{ transcript: "world" }]].map(r => Object.assign(r, { isFinal: true })) });
  assert.deepEqual(seen.texts, ["hello world"]);
  recognition.onend();
  assert.equal(dictation.isListening(), false);
  assert.deepEqual(seen.listening, [true, false]);
});

test("start while listening does not create a second recognition", () => {
  const { dictation } = controller();
  dictation.start();
  dictation.start();
  assert.equal(FakeRecognition.instances.length, 1);
});

test("stop and abort reach the running recognition", () => {
  const { dictation } = controller();
  dictation.start();
  dictation.stop();
  dictation.abort();
  assert.deepEqual(FakeRecognition.instances[0].calls, ["start", "stop", "abort"]);
});

test("error codes become messages that say what to do", () => {
  const { dictation, seen } = controller();
  for (const code of ["not-allowed", "service-not-allowed", "no-speech", "network", "audio-capture", "weird"]) {
    dictation.start();
    FakeRecognition.instances.at(-1).onerror({ error: code });
    FakeRecognition.instances.at(-1).onend();
  }
  assert.match(seen.errors[0], /blocked.*site settings/i);
  assert.equal(seen.errors[1], seen.errors[0]);
  assert.match(seen.errors[2], /Didn't hear anything/);
  assert.match(seen.errors[3], /internet connection/);
  assert.match(seen.errors[4], /No microphone/);
  assert.equal(seen.errors[5], "Voice typing stopped: weird");
});

test("an aborted session is silent", () => {
  const { dictation, seen } = controller();
  dictation.start();
  FakeRecognition.instances[0].onerror({ error: "aborted" });
  assert.deepEqual(seen.errors, []);
});

test("a failing start reports an error and leaves the controller usable", () => {
  const { dictation, seen } = controller();
  class Throwing extends FakeRecognition { start() { throw new Error("already started"); } }
  const failing = Dictation.createDictation({ Recognition: Throwing, lang: "en", onText() {},
    onListening: value => seen.listening.push(value), onError: message => seen.errors.push(message) });
  failing.start();
  assert.equal(failing.isListening(), false);
  assert.deepEqual(seen.errors, ["Couldn't start voice typing. Try again."]);
  dictation.start();
  assert.equal(dictation.isListening(), true);
});

test("abort finishes at once and the old session's late events are ignored", () => {
  const { dictation, seen } = controller();
  dictation.start();
  dictation.abort();
  assert.equal(dictation.isListening(), false);
  dictation.start();
  const [old, fresh] = FakeRecognition.instances;
  old.onend();
  old.onresult({ results: [Object.assign([{ transcript: "late" }], { isFinal: true })] });
  assert.equal(dictation.isListening(), true);
  assert.deepEqual(seen.texts, []);
  assert.deepEqual(old.calls, ["start", "abort"]);
  assert.deepEqual(fresh.calls, ["start"]);
});

test("an error followed by end leaves the controller reusable", () => {
  const { dictation } = controller();
  dictation.start();
  FakeRecognition.instances[0].onerror({ error: "no-speech" });
  FakeRecognition.instances[0].onend();
  dictation.start();
  assert.equal(FakeRecognition.instances.length, 2);
});

test("words still being recognised are left out of the transcript", () => {
  const { dictation, seen } = controller();
  dictation.start();
  const final = Object.assign([{ transcript: "done" }], { isFinal: true });
  const partial = Object.assign([{ transcript: "pending" }], { isFinal: false });
  FakeRecognition.instances[0].onresult({ results: [final, partial] });
  assert.deepEqual(seen.texts, ["done"]);
});

function fakeField({ isConnected = true, value = "" } = {}) {
  const field = { value, isConnected, events: [], submits: 0, form: { requestSubmit() { field.submits += 1; } },
    dispatchEvent(event) { field.events.push(event.type); } };
  return field;
}

test("deliverText appends, announces the change and submits only when asked", () => {
  const plainField = fakeField({ value: "Buy" });
  Dictation.deliverText(plainField, "milk", false);
  assert.equal(plainField.value, "Buy milk");
  assert.deepEqual(plainField.events, ["input"]);
  assert.equal(plainField.submits, 0);
  const quickAdd = fakeField();
  Dictation.deliverText(quickAdd, "call mum", true);
  assert.equal(quickAdd.value, "call mum");
  assert.equal(quickAdd.submits, 1);
});

test("deliverText ignores a field that is no longer on the page", () => {
  const gone = fakeField({ isConnected: false });
  Dictation.deliverText(gone, "lost", true);
  assert.equal(gone.value, "");
  assert.deepEqual(gone.events, []);
  assert.equal(gone.submits, 0);
});

test("deliverText ignores empty speech, so a quick-add box is not submitted by it", () => {
  const typed = fakeField({ value: "half typed" });
  Dictation.deliverText(typed, "  ", true);
  assert.equal(typed.value, "half typed");
  assert.equal(typed.submits, 0);
});

test("attachMic adds no mic on a phone-width screen", () => {
  const phone = { SpeechRecognition: FakeRecognition, matchMedia: query => ({ matches: query === "(max-width: 760px)" }) };
  assert.equal(Dictation.attachMic({}, { label: "x", win: phone, onError() {} }), null);
});

test("attachMic returns null where speech recognition is missing", () => {
  assert.equal(Dictation.attachMic({}, { label: "x", win: {}, onError() {} }), null);
});
