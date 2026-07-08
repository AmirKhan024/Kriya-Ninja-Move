// audio.ts — Web Audio + SpeechSynthesis for BB6 Peacock Stance
// Policy B: audio state-change only; never per-frame.
// Direct port of audio.js — DOM-free (no window checks beyond typeof guards).

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    audioCtx.onstatechange = () => {
      if (audioCtx!.state === 'suspended') {
        audioCtx!.resume().catch(() => {});
      }
    };
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playTone(freq: number, durationMs: number, type: OscillatorType = 'sine', gain = 0.3): void {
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
    console.warn('[Peacock][AUDIO] tone failed:', (e as Error).message);
  }
}

export function playGreenPop(): void {
  playTone(880, 70, 'sine', 0.22);
  setTimeout(() => playTone(1100, 110, 'sine', 0.18), 80);
}

export function playHeadHold(): void {
  playTone(660, 80, 'sine', 0.20);
  setTimeout(() => playTone(880, 80, 'sine', 0.20), 90);
  setTimeout(() => playTone(1100, 160, 'sine', 0.20), 180);
}

export function playRedPenalty(): void {
  playTone(380, 160, 'sine', 0.28);
  setTimeout(() => playTone(280, 220, 'sine', 0.22), 170);
}

export function playRepComplete(): void {
  playTone(660, 70, 'sine', 0.20);
  setTimeout(() => playTone(880, 70, 'sine', 0.20), 80);
  setTimeout(() => playTone(1200, 160, 'sine', 0.22), 160);
}

export function playLegSwitch(): void {
  playTone(700, 100, 'sine', 0.24);
  setTimeout(() => playTone(900, 100, 'sine', 0.24), 110);
  setTimeout(() => playTone(1100, 180, 'sine', 0.24), 220);
}

export function playCalibrationBeep(): void {
  playTone(820, 180, 'sine', 0.28);
}

export function playRisingTone(durationMs = 300): void {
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
  } catch { }
}

export function playCompleteChime(): void {
  playTone(800, 100, 'sine', 0.28);
  setTimeout(() => playTone(1000, 100, 'sine', 0.28), 120);
  setTimeout(() => playTone(1300, 200, 'sine', 0.28), 250);
}

export function playCountdownTick(): void {
  playTone(900, 70, 'sine', 0.18);
}

export function playPenaltyBreak(): void {
  playTone(300, 250, 'sawtooth', 0.15);
  setTimeout(() => playTone(250, 300, 'sawtooth', 0.12), 260);
}

// ── Speech (queue-based) ──────────────────────────────────────
let speechQueue: string[]             = [];
let isSpeaking                        = false;
let currentUtterance: (SpeechSynthesisUtterance & { _text?: string }) | null = null;
let safetyTimeout: ReturnType<typeof setTimeout> | null = null;
const hasSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text: string, priority: 'normal' | 'high' = 'normal'): void {
  if (!hasSpeech) return;
  if (priority === 'high') {
    window.speechSynthesis.cancel();
    if (safetyTimeout) clearTimeout(safetyTimeout);
    speechQueue      = [];
    isSpeaking       = false;
    currentUtterance = null;
    _speakNow(text);
  } else {
    const alreadyQueued   = speechQueue.includes(text);
    const alreadySpeaking = isSpeaking && currentUtterance?._text === text;
    if (!alreadyQueued && !alreadySpeaking) speechQueue.push(text);
    _processQueue();
  }
}

export function cancelAllSpeech(): void {
  if (hasSpeech) window.speechSynthesis.cancel();
  if (safetyTimeout) clearTimeout(safetyTimeout);
  speechQueue      = [];
  isSpeaking       = false;
  currentUtterance = null;
}

function _processQueue(): void {
  if (isSpeaking || speechQueue.length === 0) return;
  _speakNow(speechQueue.shift()!);
}

function _speakNow(text: string): void {
  const u = new SpeechSynthesisUtterance(text) as SpeechSynthesisUtterance & { _text?: string };
  u.rate    = 0.93;
  u.pitch   = 1.0;
  u.volume  = 1.0;
  u._text   = text;
  isSpeaking       = true;
  currentUtterance = u;

  u.onend = () => {
    if (safetyTimeout) clearTimeout(safetyTimeout);
    isSpeaking       = false;
    currentUtterance = null;
    _processQueue();
  };
  u.onerror = (e) => {
    if (safetyTimeout) clearTimeout(safetyTimeout);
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
