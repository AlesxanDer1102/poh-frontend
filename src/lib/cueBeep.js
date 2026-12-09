/**
 * Short audible cue (Web Audio API) played when a blink cue appears, so the prompt cannot be missed
 * by a user looking at the face rather than the text. Everything fails silently: sound is a UX aid,
 * never a requirement of the liveness check.
 */

export const BEEP_FREQUENCY_HZ = 880;
export const BEEP_DURATION_S = 0.12;
export const BEEP_GAIN = 0.15;

/**
 * Create (or reuse) an AudioContext and resume it. Call it synchronously inside the user gesture that
 * starts the validation: browsers keep a context created outside a gesture suspended (autoplay policy).
 * @param {AudioContext|null} [existing]
 * @param {typeof AudioContext} [Ctor]
 * @returns {AudioContext|null} null when Web Audio is unavailable
 */
export function prepareAudio(existing = null, Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext) {
  try {
    const ctx = existing ?? (Ctor ? new Ctor() : null);
    if (ctx && ctx.state === 'suspended') ctx.resume?.()?.catch?.(() => {});
    return ctx;
  } catch {
    return null;
  }
}

/** Play one ~120 ms, 880 Hz beep with a short fade-out (no click). Returns true if it was scheduled. */
export function playCueBeep(ctx) {
  if (!ctx) return false;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = ctx.currentTime;
    osc.type = 'sine';
    osc.frequency.value = BEEP_FREQUENCY_HZ;
    gain.gain.setValueAtTime(BEEP_GAIN, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + BEEP_DURATION_S);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + BEEP_DURATION_S);
    return true;
  } catch {
    return false;
  }
}
