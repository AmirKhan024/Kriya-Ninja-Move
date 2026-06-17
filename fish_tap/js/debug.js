// debug.js — Structured logging for NN6 Fish Tap
//
// HOW TO USE:
// 1. Open browser DevTools → Console tab
// 2. Reproduce the issue physically
// 3. Copy all console output and paste to Claude Code for analysis
//
// LOG FORMAT: [FishTap][CATEGORY] message | {data}
// URL params: ?debug=true&logPerFrame=true

const params = new URLSearchParams(window.location.search);

export const DEBUG_CONFIG = {
  enabled:             params.get('debug') === 'true' || true,
  logPerFrame:         params.get('logPerFrame') === 'true',
  logSpawn:            true,
  logTap:              true,
  logWindow:           true,
  logScoring:          true,
  logCalib:            true,
};

export function debugLog(category, message, data) {
  if (!DEBUG_CONFIG.enabled) return;
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.log('[FishTap][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][FishTap][' + category + '] ' + message + dataStr);
}

export function debugWarn(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.warn('[WARN][FishTap][' + category + '] ' + message + dataStr);
}

export function guardNaN(value, fallback, label, context) {
  if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) {
    debugError('MATH', 'NaN/Infinity detected in ' + label, {
      value: String(value), fallback, context: context || 'none'
    });
    return fallback;
  }
  return value;
}
