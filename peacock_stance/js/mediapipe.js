// mediapipe.js — Camera init, MediaPipe Pose, pointer-mode fallback for BB6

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
let lastFpsLog        = 0;

export let isPointerMode = false;

// Pointer mode state
let pointerY         = 0.5; // normalized 0–1
let pointerDown      = false;
let pointerX         = 0.5;

export async function initMediaPipe() {
  video  = document.getElementById('video');
  canvas = document.getElementById('canvas');
  ctx    = canvas.getContext('2d');

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
    });
  } catch (e) {
    console.warn('[Peacock][CAMERA] Front camera failed, trying any:', e.message);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true });
    } catch (e2) {
      throw e2;
    }
  }

  video.srcObject = stream;
  await new Promise(resolve => { video.onloadedmetadata = () => { video.play(); resolve(); }; });
  canvas.width  = video.videoWidth  || 640;
  canvas.height = video.videoHeight || 480;

  if (!poseLandmarker) {
    const vision = await import(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs'
    );
    const { PoseLandmarker, FilesetResolver } = vision;
    const fs = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
    );
    poseLandmarker = await PoseLandmarker.createFromOptions(fs, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
        delegate: 'GPU'
      },
      runningMode:               'VIDEO',
      numPoses:                  1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence:  0.5,
      minTrackingConfidence:      0.5
    });
  }
}

export async function initPointerMode() {
  isPointerMode = true;
  video  = document.getElementById('video');
  canvas = document.getElementById('canvas');
  ctx    = canvas.getContext('2d');

  // Hide video, show dark bg
  if (video) video.style.display = 'none';
  canvas.width  = 640;
  canvas.height = 480;

  // Show pointer hint
  const hint = document.getElementById('pointer-hint');
  if (hint) hint.classList.remove('hidden');

  canvas.addEventListener('mousemove', e => {
    const r   = canvas.getBoundingClientRect();
    pointerX  = (e.clientX - r.left) / r.width;
    pointerY  = (e.clientY - r.top)  / r.height;
  });
  canvas.addEventListener('mousedown', () => { pointerDown = true; });
  canvas.addEventListener('mouseup',   () => { pointerDown = false; });
  canvas.addEventListener('touchmove', e => {
    const r = canvas.getBoundingClientRect();
    const t = e.touches[0];
    pointerX = (t.clientX - r.left) / r.width;
    pointerY = (t.clientY - r.top)  / r.height;
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchstart', () => { pointerDown = true;  });
  canvas.addEventListener('touchend',   () => { pointerDown = false; });
}

// Generate synthetic landmarks from pointer state
function syntheticLandmarks() {
  // wristY: pointer at top(0)→0.12, bottom(1)→0.55
  const wristY  = 0.12 + pointerY * 0.43;
  const footDrop = pointerDown;

  const lm = Array(33).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  // nose
  lm[0]  = { x: 0.50, y: 0.08, z: 0, visibility: 0.95 };
  // shoulders
  lm[11] = { x: 0.57, y: 0.26, z: 0, visibility: 0.95 }; // L shoulder (image-right)
  lm[12] = { x: 0.43, y: 0.26, z: 0, visibility: 0.95 }; // R shoulder (image-left)
  // elbows
  lm[13] = { x: 0.75, y: (0.26 + wristY) / 2, z: 0, visibility: 0.95 };
  lm[14] = { x: 0.25, y: (0.26 + wristY) / 2, z: 0, visibility: 0.95 };
  // wrists — spread wide, Y controlled by pointer
  lm[15] = { x: 0.88, y: wristY, z: 0, visibility: 0.95 }; // L wrist
  lm[16] = { x: 0.12, y: wristY, z: 0, visibility: 0.95 }; // R wrist
  // hips
  lm[23] = { x: 0.54, y: 0.56, z: 0, visibility: 0.95 };
  lm[24] = { x: 0.46, y: 0.56, z: 0, visibility: 0.95 };
  // knees
  lm[25] = { x: 0.54, y: 0.73, z: 0, visibility: 0.95 };
  lm[26] = { x: 0.46, y: 0.73, z: 0, visibility: 0.95 };
  // ankles: L = standing, R = lifted (or dropped when pointerDown)
  lm[27] = { x: 0.54, y: 0.90, z: 0, visibility: 0.95 };
  lm[28] = footDrop
    ? { x: 0.46, y: 0.90, z: 0, visibility: 0.95 }
    : { x: 0.46, y: 0.64, z: 0, visibility: 0.95 };
  // foot index
  lm[31] = { x: 0.54, y: 0.93, z: 0, visibility: 0.95 };
  lm[32] = footDrop
    ? { x: 0.46, y: 0.93, z: 0, visibility: 0.95 }
    : { x: 0.46, y: 0.67, z: 0, visibility: 0.95 };

  return lm;
}

export function startDetectionLoop(callback) {
  frameCallback = callback;
  detecting     = true;
  frameCount    = 0;
  fpsBuffer     = [];
  adaptiveSkip  = 1;
  detectFrame();
}

export function stopDetectionLoop() {
  detecting = false;
  if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; }
}

export function stopCamera() {
  stopDetectionLoop();
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  if (video)  { video.srcObject = null; }
}

function detectFrame() {
  if (!detecting) return;
  animFrameId = requestAnimationFrame(detectFrame);
  frameCount++;
  if (frameCount % adaptiveSkip !== 0) return;

  const now = performance.now();

  if (isPointerMode) {
    if (canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    const lm = syntheticLandmarks();
    if (frameCallback) frameCallback(lm, ctx, canvas.width, canvas.height);
    return;
  }

  if (lastDetectionTime > 0) {
    const dt = now - lastDetectionTime;
    fpsBuffer.push(dt);
    if (fpsBuffer.length > 30) fpsBuffer.shift();
    if (fpsBuffer.length >= 10) {
      const avg = fpsBuffer.reduce((a, b) => a + b, 0) / fpsBuffer.length;
      const fps = 1000 / avg;
      if (fps < 12 && adaptiveSkip < 3) adaptiveSkip++;
      else if (fps > 20 && adaptiveSkip > 1) adaptiveSkip--;
      if (now - lastFpsLog > 5000) {
        console.log('[Peacock][POSE] FPS:', fps.toFixed(1), 'skip:', adaptiveSkip);
        lastFpsLog = now;
      }
    }
  }

  if (!poseLandmarker || !video || video.readyState < 2) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  try {
    const result = poseLandmarker.detectForVideo(video, now);
    let fresh = false;
    if (result?.landmarks?.length > 0) {
      lastLandmarks = result.landmarks[0];
      fresh = true;
    }
    if (frameCallback) frameCallback(fresh ? lastLandmarks : null, ctx, canvas.width, canvas.height);
  } catch (e) {
    if (frameCallback) frameCallback(null, ctx, canvas.width, canvas.height);
  }

  lastDetectionTime = now;
}

export function getLastLandmarks() { return lastLandmarks; }
export function getCanvasCtx() {
  return { ctx, width: canvas?.width || 0, height: canvas?.height || 0 };
}
