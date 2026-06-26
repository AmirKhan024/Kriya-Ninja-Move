// audio.ts — Web Audio API + SpeechSynthesis for NN6 Fish Tap
// Direct port of audio.js — DOM-free.

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    audioCtx.onstatechange = () => {
      if (audioCtx!.state === 'interrupted' || audioCtx!.state === 'suspended') {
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
    const endTime = ctx.currentTime + durationMs / 1000;
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, endTime);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(endTime);
  } catch (e) {
    console.warn('[FishTap][AUDIO] tone failed:', (e as Error).message);
  }
}

export function playFishPop(): void {
  playTone(1100, 80, 'sine', 0.28);
}

export function playWindowChime(): void {
  playTone(600, 120, 'sine', 0.25);
  setTimeout(() => playTone(900, 180, 'sine', 0.25), 130);
}

export function playCalibrationBeep(): void {
  playTone(800, 200, 'sine', 0.3);
}

export function playRisingTone(durationMs = 300): void {
  try {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const g   = ctx.createGain();
    osc.type  = 'sine';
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
  } catch { }
}

export function playCompleteChime(): void {
  playTone(800, 100, 'sine', 0.3);
  setTimeout(() => playTone(1000, 100, 'sine', 0.3), 120);
  setTimeout(() => playTone(1300, 200, 'sine', 0.3), 250);
}

export function playCountdownTick(): void {
  playTone(900, 70, 'sine', 0.2);
}

// ── Speech ────────────────────────────────────────────────────
let speechQueue: string[]             = [];
let isSpeaking                        = false;
let currentUtterance: (SpeechSynthesisUtterance & { _text?: string }) | null = null;
let safetyTimeoutId: ReturnType<typeof setTimeout> | null = null;
const hasSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text: string, priority: 'normal' | 'high' = 'normal'): void {
  if (!hasSpeech) return;
  if (priority === 'high') {
    window.speechSynthesis.cancel();
    if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
    speechQueue      = [];
    isSpeaking       = false;
    currentUtterance = null;
    _speakNext(text);
  } else {
    const alreadyQueued   = speechQueue.includes(text);
    const alreadySpeaking = isSpeaking && currentUtterance?._text === text;
    if (!alreadyQueued && !alreadySpeaking) speechQueue.push(text);
    _processQueue();
  }
}

export function cancelAllSpeech(): void {
  if (hasSpeech) window.speechSynthesis.cancel();
  if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
  speechQueue      = [];
  isSpeaking       = false;
  currentUtterance = null;
}

function _processQueue(): void {
  if (isSpeaking || speechQueue.length === 0) return;
  _speakNext(speechQueue.shift()!);
}

function _speakNext(text: string): void {
  const u = new SpeechSynthesisUtterance(text) as SpeechSynthesisUtterance & { _text?: string };
  u.rate    = 0.95;
  u.pitch   = 1.0;
  u.volume  = 1.0;
  u._text   = text;
  isSpeaking       = true;
  currentUtterance = u;
  u.onend = () => {
    if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
    isSpeaking = false; currentUtterance = null; _processQueue();
  };
  u.onerror = (e) => {
    if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
    isSpeaking = false; currentUtterance = null;
    if (e.error !== 'interrupted') console.warn('[FishTap][AUDIO] speech error:', e.error);
    _processQueue();
  };
  safetyTimeoutId = setTimeout(() => {
    if (isSpeaking && currentUtterance === u) {
      isSpeaking = false; currentUtterance = null; _processQueue();
    }
  }, Math.max(3000, text.length * 120));
  window.speechSynthesis.speak(u);
}
