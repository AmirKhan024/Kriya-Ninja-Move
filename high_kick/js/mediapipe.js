// mediapipe.js — MediaPipe PoseLandmarker for FA7 High Front Kick
// Policy: Canvas CSS transform scaleX(-1); landmark.x * w = canvas coords (no JS flip).
// Pointer-mode fallback: when getUserMedia fails, mouse/touch drives fake landmarks.

let poseLandmarker    = null;
let video             = null;
let canvas            = null;
let ctx               = null;
let stream            = null;
let animFrameId       = null;
let detecting         = false;
let lastDetectionTime = 0;
let frameCallback     = null;
let lastLandmarks     = null;
let fpsBuffer         = [];
let adaptiveSkip      = 1;
let frameCount        = 0;
let lastFpsLogTime    = 0;

export let cameraFacing  = 'unknown';
export let pointerMode   = false;

// Pointer-mode state
let _ptrY    = 0.8;    // normalized 0=top, 1=bottom; foot height
let _ptrLean = false;  // mouse held = lean active

export async function initMediaPipe() {
  console.log('[HighKick][INIT] MediaPipe loading...');

  video  = document.getElementById('video');
  canvas = document.getElementById('canvas');
  ctx    = canvas.getContext('2d');

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    cameraFacing = 'user';
    console.log('[HighKick][CAMERA] Front camera acquired');
  } catch (e) {
    console.log('[HighKick][CAMERA] Front camera unavailable, trying any');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      cameraFacing = 'unknown';
    } catch (e2) {
      console.warn('[HighKick][CAMERA] Camera denied — activating pointer mode');
      pointerMode = true;
      _initPointerMode();
      canvas.width  = 960;
      canvas.height = 540;
      return; // no MediaPipe needed
    }
  }

  video.srcObject = stream;
  await new Promise(resolve => {
    video.onloadedmetadata = () => { video.play(); resolve(); };
  });

  console.log('[HighKick][CAMERA] Stream ' + video.videoWidth + 'x' + video.videoHeight);
  canvas.width  = video.videoWidth;
  canvas.height = video.videoHeight;

  if (!poseLandmarker) {
    console.log('[HighKick][INIT] Loading PoseLandmarker model...');
    const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
    const { PoseLandmarker, FilesetResolver } = vision;

    const filesetResolver = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
    );

    poseLandmarker = await PoseLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
        delegate: 'GPU'
      },
      runningMode:                'VIDEO',
      numPoses:                   1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence:  0.5,
      minTrackingConfidence:      0.5
    });
    console.log('[HighKick][INIT] MediaPipe loaded');
  } else {
    console.log('[HighKick][INIT] Reusing existing model');
  }
}

export function startDetectionLoop(callback) {
  frameCallback = callback;
  detecting     = true;
  frameCount    = 0;
  fpsBuffer     = [];
  adaptiveSkip  = 1;
  lastFpsLogTime = 0;
  detectFrame();
}

export function stopDetectionLoop() {
  detecting = false;
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
}

export function stopCamera() {
  stopDetectionLoop();
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  if (video) video.srcObject = null;
}

function detectFrame() {
  if (!detecting) return;
  animFrameId = requestAnimationFrame(detectFrame);

  if (pointerMode) {
    frameCount++;
    if (frameCount % 2 !== 0) return; // ~30fps in pointer mode
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (frameCallback) {
      frameCallback(_buildFakeLandmarks(), ctx, canvas.width, canvas.height);
    }
    return;
  }

  frameCount++;
  if (frameCount % adaptiveSkip !== 0) return;

  const now = performance.now();

  if (lastDetectionTime > 0) {
    const dt = now - lastDetectionTime;
    fpsBuffer.push(dt);
    if (fpsBuffer.length > 30) fpsBuffer.shift();
    if (fpsBuffer.length >= 10) {
      const avgDt = fpsBuffer.reduce((a, b) => a + b, 0) / fpsBuffer.length;
      const fps   = 1000 / avgDt;
      if (fps < 12 && adaptiveSkip < 3) adaptiveSkip++;
      else if (fps > 20 && adaptiveSkip > 1) adaptiveSkip--;
      if (now - lastFpsLogTime > 5000) {
        console.log('[HighKick][POSE] FPS: ' + fps.toFixed(1) + ' (skip: ' + adaptiveSkip + ')');
        lastFpsLogTime = now;
      }
    }
  }

  if (!poseLandmarker || !video || video.readyState < 2) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  try {
    const result = poseLandmarker.detectForVideo(video, now);
    let fresh = false;
    if (result && result.landmarks && result.landmarks.length > 0) {
      lastLandmarks = result.landmarks[0];
      fresh         = true;
    }
    if (frameCallback) {
      frameCallback(fresh ? lastLandmarks : null, ctx, canvas.width, canvas.height);
    }
  } catch (e) {
    if (frameCallback) frameCallback(null, ctx, canvas.width, canvas.height);
  }

  lastDetectionTime = now;
}

// Build 33-landmark fake pose for pointer mode
function _buildFakeLandmarks() {
  const lx  = _ptrLean ? 0.18 : 0;   // shoulder lean offset when held
  const noseX = 0.5 + lx;
  // Right ankle = kicking leg, Y controlled by pointer
  const kickY   = Math.max(0.08, Math.min(0.90, _ptrY));
  const kickKnY = Math.max(0.20, (kickY + 0.55) / 2);  // knee interpolates

  const lm = Array(33).fill(null).map((_, i) => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  const v = 1;

  // Head
  lm[0]  = { x: noseX, y: 0.10, z: 0, visibility: v };    // NOSE
  // Shoulders
  lm[11] = { x: 0.44 + lx, y: 0.28, z: 0, visibility: v }; // L_SH
  lm[12] = { x: 0.56 + lx, y: 0.28, z: 0, visibility: v }; // R_SH
  // Elbows
  lm[13] = { x: 0.35, y: 0.43, z: 0, visibility: 0.6 };   // L_EL
  lm[14] = { x: 0.65, y: 0.43, z: 0, visibility: 0.6 };   // R_EL
  // Wrists
  lm[15] = { x: 0.33, y: 0.55, z: 0, visibility: 0.6 };   // L_WR
  lm[16] = { x: 0.67, y: 0.55, z: 0, visibility: 0.6 };   // R_WR
  // Hips
  lm[23] = { x: 0.46, y: 0.55, z: 0, visibility: v };     // L_HIP
  lm[24] = { x: 0.54, y: 0.55, z: 0, visibility: v };     // R_HIP
  // Knees
  lm[25] = { x: 0.46, y: 0.73, z: 0, visibility: 0.9 };   // L_KN (standing)
  lm[26] = { x: 0.54, y: kickKnY, z: 0, visibility: 0.9 }; // R_KN (kicking)
  // Ankles
  lm[27] = { x: 0.46, y: 0.91, z: 0, visibility: v };     // L_ANK (standing)
  lm[28] = { x: 0.54, y: kickY,  z: 0, visibility: v };   // R_ANK (kicking)
  // Feet
  lm[31] = { x: 0.45, y: 0.93, z: 0, visibility: 0.9 };   // L_FOOT
  lm[32] = { x: 0.55, y: Math.min(0.93, kickY + 0.02), z: 0, visibility: 0.9 }; // R_FOOT

  return lm;
}

function _initPointerMode() {
  // Show a "pointer mode" notice over the video element
  const notice = document.createElement('div');
  notice.style.cssText = `
    position:absolute;top:8px;left:50%;transform:translateX(-50%);
    background:rgba(0,229,204,0.15);border:1px solid #00E5CC;
    color:#00E5CC;font-size:13px;padding:6px 16px;border-radius:8px;
    z-index:20;pointer-events:none;font-family:'Space Grotesk',sans-serif;
  `;
  notice.textContent = 'Pointer mode — move mouse up/down to kick; hold to lean';

  // Attach to body after DOM ready
  document.addEventListener('DOMContentLoaded', () => {
    const wrapper = document.querySelector('.video-wrapper');
    if (wrapper) wrapper.appendChild(notice);
  });

  document.addEventListener('mousemove', e => {
    const rect = canvas.getBoundingClientRect();
    _ptrY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  });
  document.addEventListener('mousedown',  () => { _ptrLean = true; });
  document.addEventListener('mouseup',    () => { _ptrLean = false; });
  document.addEventListener('touchmove',  e => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const t = e.touches[0];
    _ptrY = Math.max(0, Math.min(1, (t.clientY - rect.top) / rect.height));
  }, { passive: false });
  document.addEventListener('touchstart', () => { _ptrLean = true; });
  document.addEventListener('touchend',   () => { _ptrLean = false; });
}

export function getLastLandmarks() { return lastLandmarks; }
export function getCanvasCtx() {
  return { ctx, width: canvas?.width || 0, height: canvas?.height || 0 };
}
