// audio.js — Web Audio + SpeechSynthesis for KS5 Meipayattu
// Cloned from high_kick/js/audio.js. State-change / event-edge audio only.
// sfxGreen uses ascending pitch per zone index (body wave arpeggio).

let audioCtx = null;

function getCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.onstatechange = () => {
      if (audioCtx.state === 'interrupted' || audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    };
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playTone(freq, durationMs, type = 'sine', gain = 0.3) {
  try {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const g   = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.value = gain;
    const endTime = ctx.currentTime + durationMs / 1000;
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, endTime);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(endTime);
  } catch (e) {
    console.warn('[KS5][AUDIO] tone failed:', e.message);
  }
}

// Zone activated — ascending arpeggio: zone 0 (KNEE) = low, zone 4 (OVERHEAD) = high
// Tones: 330, 440, 550, 660, 880 Hz (pentatonic-ish ascending wave)
const ZONE_FREQS = [330, 440, 550, 660, 880];
export function playGreen(zoneIdx) {
  const freq = ZONE_FREQS[Math.min(zoneIdx, 4)];
  playTone(freq, 100, 'sine', 0.28);
  setTimeout(() => playTone(freq * 1.5, 120, 'sine', 0.18), 90);
}

// Sequence break — descending dissonant tone
export function playRed() {
  playTone(400, 150, 'sine', 0.3);
  setTimeout(() => playTone(280, 200, 'sine', 0.25), 160);
}

// Wave complete (reached overhead) — ascending chime flourish
export function playChime() {
  playTone(660, 80, 'sine', 0.22);
  setTimeout(() => playTone(880, 80, 'sine', 0.22), 90);
  setTimeout(() => playTone(1100, 80, 'sine', 0.22), 180);
  setTimeout(() => playTone(1320, 180, 'sine', 0.22), 270);
}

// Go — each new wave start / countdown→playing
export function playGo() {
  playTone(700, 100, 'sine', 0.25);
  setTimeout(() => playTone(900, 100, 'sine', 0.25), 110);
  setTimeout(() => playTone(1100, 180, 'sine', 0.25), 220);
}

// Calibration confirm
export function playCalibrationBeep() {
  playTone(800, 200, 'sine', 0.3);
}

// Rising tone during calibration hold
export function playRisingTone(durationMs = 500) {
  try {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const g   = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(400, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(700, ctx.currentTime + durationMs / 1000);
    g.gain.value = 0.15;
    const endTime = ctx.currentTime + durationMs / 1000;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, endTime);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(endTime);
  } catch (e) {}
}

// Game complete
export function playCompleteChime() {
  playTone(800, 100, 'sine', 0.3);
  setTimeout(() => playTone(1000, 100, 'sine', 0.3), 120);
  setTimeout(() => playTone(1300, 200, 'sine', 0.3), 250);
}

// Countdown tick
export function playCountdownTick() {
  playTone(900, 70, 'sine', 0.2);
}

// ============================================================
// Speech — queue-based with priority (cloned from high_kick)
// ============================================================
let speechQueue      = [];
let isSpeaking       = false;
let currentUtterance = null;
let safetyTimeoutId  = null;
const hasSpeech      = ('speechSynthesis' in window);

export function speak(text, priority = 'normal') {
  if (!hasSpeech) return;
  if (priority === 'high') {
    window.speechSynthesis.cancel();
    clearTimeout(safetyTimeoutId);
    speechQueue      = [];
    isSpeaking       = false;
    currentUtterance = null;
    _speakNext(text);
  } else {
    const alreadyQueued   = speechQueue.includes(text);
    const alreadySpeaking = isSpeaking && currentUtterance && currentUtterance._text === text;
    if (!alreadyQueued && !alreadySpeaking) speechQueue.push(text);
    _processQueue();
  }
}

export function cancelAllSpeech() {
  if (hasSpeech) window.speechSynthesis.cancel();
  clearTimeout(safetyTimeoutId);
  speechQueue      = [];
  isSpeaking       = false;
  currentUtterance = null;
}

function _processQueue() {
  if (isSpeaking || speechQueue.length === 0) return;
  _speakNext(speechQueue.shift());
}

function _speakNext(text) {
  const utterance  = new SpeechSynthesisUtterance(text);
  utterance.rate   = 0.95;
  utterance.pitch  = 1.0;
  utterance.volume = 1.0;
  utterance._text  = text;
  isSpeaking       = true;
  currentUtterance = utterance;

  utterance.onend = () => {
    clearTimeout(safetyTimeoutId);
    isSpeaking       = false;
    currentUtterance = null;
    _processQueue();
  };
  utterance.onerror = (e) => {
    clearTimeout(safetyTimeoutId);
    isSpeaking       = false;
    currentUtterance = null;
    if (e.error !== 'interrupted') console.warn('[KS5][AUDIO] speech error:', e.error);
    _processQueue();
  };

  const maxDuration = Math.max(3000, text.length * 120);
  safetyTimeoutId   = setTimeout(() => {
    if (isSpeaking && currentUtterance === utterance) {
      isSpeaking       = false;
      currentUtterance = null;
      _processQueue();
    }
  }, maxDuration);

  window.speechSynthesis.speak(utterance);
}
