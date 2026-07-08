// audio.ts — Web Audio + SpeechSynthesis for KS5 Meipayattu
// Cloned from high_kick/js/audio.js. State-change / event-edge audio only.
// sfxGreen uses ascending pitch per zone index (body wave arpeggio).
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
    console.warn('[KS5][AUDIO] tone failed:', (e as Error).message);
  }
}

// Zone activated — ascending arpeggio: zone 0 (KNEE) = low, zone 4 (OVERHEAD) = high
// Tones: 330, 440, 550, 660, 880 Hz (pentatonic-ish ascending wave)
const ZONE_FREQS = [330, 440, 550, 660, 880];
export function playGreen(zoneIdx: number): void {
  const freq = ZONE_FREQS[Math.min(zoneIdx, 4)];
  playTone(freq, 100, 'sine', 0.28);
  setTimeout(() => playTone(freq * 1.5, 120, 'sine', 0.18), 90);
}

// Sequence break — descending dissonant tone
export function playRed(): void {
  playTone(400, 150, 'sine', 0.3);
  setTimeout(() => playTone(280, 200, 'sine', 0.25), 160);
}

// Wave complete (reached overhead) — ascending chime flourish
export function playChime(): void {
  playTone(660, 80, 'sine', 0.22);
  setTimeout(() => playTone(880, 80, 'sine', 0.22), 90);
  setTimeout(() => playTone(1100, 80, 'sine', 0.22), 180);
  setTimeout(() => playTone(1320, 180, 'sine', 0.22), 270);
}

// Go — each new wave start / countdown→playing
export function playGo(): void {
  playTone(700, 100, 'sine', 0.25);
  setTimeout(() => playTone(900, 100, 'sine', 0.25), 110);
  setTimeout(() => playTone(1100, 180, 'sine', 0.25), 220);
}

// Calibration confirm
export function playCalibrationBeep(): void {
  playTone(800, 200, 'sine', 0.3);
}

// Rising tone during calibration hold
export function playRisingTone(durationMs = 500): void {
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
  } catch { }
}

// Game complete
export function playCompleteChime(): void {
  playTone(800, 100, 'sine', 0.3);
  setTimeout(() => playTone(1000, 100, 'sine', 0.3), 120);
  setTimeout(() => playTone(1300, 200, 'sine', 0.3), 250);
}

// Countdown tick
export function playCountdownTick(): void {
  playTone(900, 70, 'sine', 0.2);
}

// ── Speech ────────────────────────────────────────────────────
// Use WeakMap to track the text associated with each utterance
// (avoids mutating SpeechSynthesisUtterance with a custom _text property)
const utteranceTextMap = new WeakMap<SpeechSynthesisUtterance, string>();

let speechQueue: string[]                       = [];
let isSpeaking                                  = false;
let currentUtterance: SpeechSynthesisUtterance | null = null;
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
    const alreadySpeaking = isSpeaking && currentUtterance !== null &&
                            utteranceTextMap.get(currentUtterance) === text;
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
  const utterance  = new SpeechSynthesisUtterance(text);
  utterance.rate   = 0.95;
  utterance.pitch  = 1.0;
  utterance.volume = 1.0;
  utteranceTextMap.set(utterance, text);
  isSpeaking       = true;
  currentUtterance = utterance;

  utterance.onend = () => {
    if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
    isSpeaking       = false;
    currentUtterance = null;
    _processQueue();
  };
  utterance.onerror = (e) => {
    if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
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
