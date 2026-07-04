// mediapipe.js — MediaPipe PoseLandmarker for BB7 Cat Stance
// Policy: Canvas CSS transform scaleX(-1); draw raw lm.x * w (no JS flip).
// landmark.z is forwarded in full landmark objects for corroboration.
// z is NEVER mirrored. Only x is CSS-flipped for display.
// Throw on camera failure — no pointer-mode fallback.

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

export let cameraFacing = 'unknown';

export async function initMediaPipe() {
  console.log('[CatStance][INIT] MediaPipe loading...');

  video  = document.getElementById('video');
  canvas = document.getElementById('canvas');
  ctx    = canvas.getContext('2d');

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    cameraFacing = 'user';
    console.log('[CatStance][CAMERA] Front camera acquired');
  } catch (e) {
    console.log('[CatStance][CAMERA] Front camera unavailable, trying any');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      cameraFacing = 'unknown';
    } catch (e2) {
      console.error('[CatStance][ERROR] Camera denied:', e2);
      throw e2;
    }
  }

  video.srcObject = stream;
  await new Promise(resolve => {
    video.onloadedmetadata = () => { video.play(); resolve(); };
  });

  console.log('[CatStance][CAMERA] Stream ' + video.videoWidth + 'x' + video.videoHeight);
  canvas.width  = video.videoWidth;
  canvas.height = video.videoHeight;

  if (!poseLandmarker) {
    console.log('[CatStance][INIT] Loading PoseLandmarker model...');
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
    console.log('[CatStance][INIT] MediaPipe loaded');
  } else {
    console.log('[CatStance][INIT] Reusing existing model');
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
        console.log('[CatStance][POSE] FPS: ' + fps.toFixed(1) + ' (skip: ' + adaptiveSkip + ')');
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
      // Forward full landmark objects including .z — required for depth corroboration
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

export function getLastLandmarks() { return lastLandmarks; }
export function getCanvasCtx() {
  return { ctx, width: canvas?.width || 0, height: canvas?.height || 0 };
}
