// Never leave voice selection to the browser, which may use a remote service.
export function attachReader(button, text, report) {
  const doc = button.ownerDocument;
  const { speechSynthesis: synth, SpeechSynthesisUtterance } = doc.defaultView;
  button.hidden = true;
  if (!text?.trim() || !synth?.getVoices || !SpeechSynthesisUtterance)
    return () => {};

  const language = (doc.documentElement.lang || "en")
    .split("-")[0]
    .toLowerCase();
  const matches = (lang) => (v) => v.lang.toLowerCase().split("-")[0] === lang;
  let current = null;

  function stop() {
    if (!current) return;
    current = null; // Ignore late callbacks from a cancelled utterance.
    button.textContent = "Listen";
    synth.cancel();
  }

  function refresh() {
    let voice;
    try {
      const local = synth.getVoices().filter((v) => v.localService === true);
      voice =
        local.find(matches(language)) || local.find(matches("en")) || local[0];
    } catch {
      // Some browsers expose the API but disable voice discovery.
    }
    button.hidden = !voice;
    if (!voice) stop();
    return voice;
  }

  function toggle() {
    if (current) return stop();
    // Prefer word boundaries and keep surrogate pairs intact in long tokens.
    const parts = text.trim().match(/.{1,180}(?=\s|$)|.{1,180}/gsu);
    function next() {
      current = null;
      button.textContent = "Listen";
      if (!parts.length) return;
      const voice = refresh();
      if (!voice) return;
      function fail() {
        current = null;
        button.textContent = "Listen";
        report("Couldn’t read this card aloud with a local voice.");
      }
      try {
        const utterance = new SpeechSynthesisUtterance(parts.shift());
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.onend = () => current === utterance && next();
        utterance.onerror = () => current === utterance && fail();
        current = utterance;
        button.textContent = "Stop";
        synth.speak(utterance);
      } catch {
        fail();
      }
    }
    next();
  }

  refresh();
  synth.addEventListener?.("voiceschanged", refresh);
  button.addEventListener("click", toggle);
  return () => {
    synth.removeEventListener?.("voiceschanged", refresh);
    button.removeEventListener("click", toggle);
    stop();
  };
}
