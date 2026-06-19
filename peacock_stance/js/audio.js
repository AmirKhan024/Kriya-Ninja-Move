// audio.js — Web Audio + SpeechSynthesis for BB6 Peacock Stance
// Policy B: audio state-change only; never per-frame.

let audioCtx = null;

function getCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.onstatechange = () => {
      if (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') {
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
    osc.type  = type;
    osc.frequency.value = freq;
    g.gain.value = gain;
    const end = ctx.currentTime + durationMs / 1000;
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, end);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(end);
  } catch (e) {
    console.warn('[Peacock][AUDIO] tone failed:', e.message);
  }
}

export function playGreenPop() {
  playTone(880, 70, 'sine', 0.22);
  setTimeout(() => playTone(1100, 110, 'sine', 0.18), 80);
}

export function playHeadHold() {
  playTone(660, 80, 'sine', 0.20);
  setTimeout(() => playTone(880, 80, 'sine', 0.20), 90);
  setTimeout(() => playTone(1100, 160, 'sine', 0.20), 180);
}

export function playRedPenalty() {
  playTone(380, 160, 'sine', 0.28);
  setTimeout(() => playTone(280, 220, 'sine', 0.22), 170);
}

export function playRepComplete() {
  playTone(660, 70, 'sine', 0.20);
  setTimeout(() => playTone(880, 70, 'sine', 0.20), 80);
  setTimeout(() => playTone(1200, 160, 'sine', 0.22), 160);
}

export function playLegSwitch() {
  playTone(700, 100, 'sine', 0.24);
  setTimeout(() => playTone(900, 100, 'sine', 0.24), 110);
  setTimeout(() => playTone(1100, 180, 'sine', 0.24), 220);
}

export function playCalibrationBeep() {
  playTone(820, 180, 'sine', 0.28);
}

export function playRisingTone(durationMs = 300) {
  try {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const g   = ctx.createGain();
    osc.type  = 'sine';
    osc.frequency.setValueAtTime(400, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(700, ctx.currentTime + durationMs / 1000);
    g.gain.value = 0.14;
    const end = ctx.currentTime + durationMs / 1000;
    g.gain.setValueAtTime(0.14, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, end);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(end);
  } catch (e) {}
}

export function playCompleteChime() {
  playTone(800, 100, 'sine', 0.28);
  setTimeout(() => playTone(1000, 100, 'sine', 0.28), 120);
  setTimeout(() => playTone(1300, 200, 'sine', 0.28), 250);
}

export function playCountdownTick() {
  playTone(900, 70, 'sine', 0.18);
}

export function playPenaltyBreak() {
  playTone(300, 250, 'sawtooth', 0.15);
  setTimeout(() => playTone(250, 300, 'sawtooth', 0.12), 260);
}

// ── Speech (queue-based) ──────────────────────────────────────
let speechQueue      = [];
let isSpeaking       = false;
let currentUtterance = null;
let safetyTimeout    = null;
const hasSpeech      = ('speechSynthesis' in window);

export function speak(text, priority = 'normal') {
  if (!hasSpeech) return;
  if (priority === 'high') {
    window.speechSynthesis.cancel();
    clearTimeout(safetyTimeout);
    speechQueue      = [];
    isSpeaking       = false;
    currentUtterance = null;
    _speakNow(text);
  } else {
    const alreadyQueued   = speechQueue.includes(text);
    const alreadySpeaking = isSpeaking && currentUtterance && currentUtterance._text === text;
    if (!alreadyQueued && !alreadySpeaking) speechQueue.push(text);
    _processQueue();
  }
}

export function cancelAllSpeech() {
  if (hasSpeech) window.speechSynthesis.cancel();
  clearTimeout(safetyTimeout);
  speechQueue      = [];
  isSpeaking       = false;
  currentUtterance = null;
}

function _processQueue() {
  if (isSpeaking || speechQueue.length === 0) return;
  _speakNow(speechQueue.shift());
}

function _speakNow(text) {
  const u   = new SpeechSynthesisUtterance(text);
  u.rate    = 0.93;
  u.pitch   = 1.0;
  u.volume  = 1.0;
  u._text   = text;
  isSpeaking       = true;
  currentUtterance = u;

  u.onend = () => {
    clearTimeout(safetyTimeout);
    isSpeaking       = false;
    currentUtterance = null;
    _processQueue();
  };
  u.onerror = (e) => {
    clearTimeout(safetyTimeout);
    isSpeaking       = false;
    currentUtterance = null;
    if (e.error !== 'interrupted') console.warn('[Peacock][AUDIO] speech error:', e.error);
    _processQueue();
  };

  safetyTimeout = setTimeout(() => {
    if (isSpeaking && currentUtterance === u) {
      isSpeaking = false; currentUtterance = null; _processQueue();
    }
  }, Math.max(3000, text.length * 120));

  window.speechSynthesis.speak(u);
}
