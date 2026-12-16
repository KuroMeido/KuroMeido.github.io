// Voice dictation with the browser's own speech recognition (Chrome on Android, Safari on iPhone).
// Where it is missing, the phone keyboard's microphone key still works in any text box.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

export function speechSupported() {
  return !!SR && window.isSecureContext;
}

// Start listening. onText(finalText, interimText) is called as words arrive; returns a stop() function.
export function listen({ lang = 'vi-VN', continuous = true, onText, onEnd, onError }) {
  if (!speechSupported()) {
    onError && onError(new Error(SR ? 'Voice needs the page to open over HTTPS.' : 'This browser has no voice typing. Use the microphone key on the keyboard.'));
    return () => {};
  }
  const rec = new SR();
  rec.lang = lang;
  rec.continuous = continuous;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += (finalText ? ' ' : '') + r[0].transcript.trim();
      else interim += r[0].transcript;
    }
    onText && onText(finalText, interim);
  };
  rec.onerror = (e) => {
    const msg = e.error === 'not-allowed' ? 'Microphone permission was refused.'
      : e.error === 'network' ? 'Voice typing needs an internet connection.'
        : e.error === 'no-speech' ? 'No speech heard.' : 'Voice typing stopped (' + e.error + ').';
    onError && onError(new Error(msg));
  };
  rec.onend = () => onEnd && onEnd(finalText);
  try { rec.start(); } catch (err) { onError && onError(err); }
  return () => { try { rec.stop(); } catch (e) { /* already stopped */ } };
}
