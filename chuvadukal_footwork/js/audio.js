// audio.js — Web Audio + SpeechSynthesis for NN7 Chuvadukal Footwork
// Event/edge-only audio — never fire inside the raw frame loop without a guard.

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
    console.warn('[Chuvadukal][AUDIO] tone failed:', e.message);
  }
}

// Countdown tick
export function sfxTick() {
  playTone(900, 70, 'sine', 0.2);
}

// Tier/session start — rising three-tone
export function sfxGo() {
  playTone(700, 80, 'sine', 0.25);
  setTimeout(() => playTone(900, 80, 'sine', 0.25), 90);
  setTimeout(() => playTone(1100, 140, 'sine', 0.25), 180);
}

// Green target spawned — short rising blip
export function sfxSpawn() {
  playTone(600, 60, 'sine', 0.18);
  setTimeout(() => playTone(800, 80, 'sine', 0.15), 70);
}

// Green target hit — pitch rises with speed bonus (0..3)
export function sfxGreen(speedBonus) {
  const base = 660 + (speedBonus || 0) * 110;
  playTone(base, 70, 'sine', 0.25);
  setTimeout(() => playTone(base + 220, 100, 'sine', 0.20), 80);
}

// Red trap step — descending harsh tone
export function sfxRed() {
  playTone(400, 150, 'sine', 0.3);
  setTimeout(() => playTone(300, 200, 'sine', 0.25), 160);
}

// Miss — soft dull thud
export function sfxMiss() {
  playTone(220, 120, 'triangle', 0.15);
}

// Calibration confirm
export function playCalibrationBeep() {
  playTone(800, 200, 'sine', 0.3);
}

// Rising tone during calibration hold
export function playRisingTone(durationMs = 300) {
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

// Game complete chime
export function playCompleteChime() {
  playTone(800, 100, 'sine', 0.3);
  setTimeout(() => playTone(1000, 100, 'sine', 0.3), 120);
  setTimeout(() => playTone(1300, 200, 'sine', 0.3), 250);
}

// ============================================================
// Speech — queue-based with priority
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
    if (e.error !== 'interrupted') console.warn('[Chuvadukal][AUDIO] speech error:', e.error);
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
