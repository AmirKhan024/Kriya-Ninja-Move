// audio.ts — Web Audio + SpeechSynthesis for FA9 Cross-Body Reach
// Cloned from standing-hip-opener/audio.ts — DOM-free.
// State-change audio only — never inside raw frame loop.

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
    console.warn('[FA9][AUDIO] tone failed:', (e as Error).message);
  }
}

// Rep complete — ascending chime
export function sfxRepComplete(): void {
  playTone(660, 80, 'sine', 0.25);
  setTimeout(() => playTone(880, 100, 'sine', 0.22), 90);
}

// Changeover transition
export function sfxChangeover(): void {
  playTone(500, 120, 'sine', 0.25);
  setTimeout(() => playTone(650, 140, 'sine', 0.22), 130);
}

// Penalty — descending
export function sfxPenalty(): void {
  playTone(400, 150, 'sine', 0.3);
  setTimeout(() => playTone(300, 200, 'sine', 0.25), 160);
}

// Hold countdown tick (3-2-1)
export function playCountdownTick(): void {
  playTone(900, 70, 'sine', 0.2);
}

// Calibration confirm
export function playCalibrationBeep(): void {
  playTone(800, 200, 'sine', 0.3);
}

// Rising tone during calibration hold
export function playRisingTone(durationMs = 300): void {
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

// ── Speech — queue-based with priority ──────────────────────────────────────
const utteranceTextMap = new WeakMap<SpeechSynthesisUtterance, string>();

let speechQueue: string[]                              = [];
let isSpeaking                                         = false;
let currentUtterance: SpeechSynthesisUtterance | null  = null;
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
    if (e.error !== 'interrupted') console.warn('[FA9][AUDIO] speech error:', e.error);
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
