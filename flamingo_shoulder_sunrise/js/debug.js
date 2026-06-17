// debug.js — Structured logging for FA6 Flamingo Shoulder Sunrise
//
// LOG FORMAT: [Flamingo][CATEGORY] message | {data}
// URL params: ?debug=true

const params = new URLSearchParams(window.location.search);

export const DEBUG_CONFIG = {
  enabled:     params.get('debug') === 'true' || true,
  logPerFrame: params.get('logPerFrame') === 'true',
  logCalib:    true,
  logRep:      true,
  logPenalty:  true,
  logScoring:  true,
};

export function debugLog(category, message, data) {
  if (!DEBUG_CONFIG.enabled) return;
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.log('[Flamingo][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][Flamingo][' + category + '] ' + message + dataStr);
}

export function debugWarn(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.warn('[WARN][Flamingo][' + category + '] ' + message + dataStr);
}

export function guardNaN(value, fallback, label, context) {
  if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) {
    debugError('MATH', 'NaN/Infinity in ' + label, {
      value: String(value), fallback, context: context || 'none'
    });
    return fallback;
  }
  return value;
}
