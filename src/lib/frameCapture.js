/**
 * Frame capture for the server-side liveness challenge (backend LIVENESS_MODE=server, config C3).
 *
 * The browser only produces raw evidence: low-resolution JPEG frames with timestamps and weak
 * device signals. Blink detection and the face descriptor are computed by the server; nothing
 * computed here (including MediaPipe feedback) is trusted.
 *
 * Pure helpers live here (no React) so they can be unit-tested.
 */

/** Source rectangle that centre-crops a (vw x vh) video to the (tw x th) aspect ratio. */
export function coverRect(vw, vh, tw, th) {
  const target = tw / th;
  if (vw / vh > target) {
    const sw = vh * target;
    return { sx: (vw - sw) / 2, sy: 0, sw, sh: vh };
  }
  const sh = vw / target;
  return { sx: 0, sy: (vh - sh) / 2, sw: vw, sh };
}

/**
 * Which cue (if any) is currently displayed. A cue is shown from its offset until the server's
 * tolerance elapses; the user is asked to blink once per cue.
 * @param {number[]} cues     offsets (ms since capture start) from the server challenge
 * @param {number} elapsedMs
 * @param {number} [showMs]   how long a cue prompt stays on screen
 * @returns {{ active: boolean, index: number, done: number }} `done` = cues already past
 */
export function cueState(cues, elapsedMs, showMs = 1200) {
  let done = 0;
  for (let i = 0; i < cues.length; i++) {
    if (elapsedMs >= cues[i] + showMs) done = i + 1;
    if (elapsedMs >= cues[i] && elapsedMs < cues[i] + showMs) return { active: true, index: i, done };
  }
  return { active: false, index: -1, done };
}

/** `data:image/jpeg;base64,...` -> raw base64 (the server wants no prefix). */
export const stripDataUrl = (dataUrl) => dataUrl.slice(dataUrl.indexOf(',') + 1);

/** Hex SHA-256 of a string (used to send a stable, non-reversible camera id hash). */
export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Weak virtual-camera signals: the device label from enumerateDevices and the track settings.
 * The server only LOGS them; they never decide acceptance (a client controls all of them).
 * @param {MediaStream} stream
 * @param {MediaDevices} [mediaDevices]
 */
export async function collectDeviceSignals(stream, mediaDevices = globalThis.navigator?.mediaDevices) {
  const track = stream?.getVideoTracks?.()[0];
  const settings = track?.getSettings?.() ?? {};
  let label = track?.label ?? '';
  try {
    // Labels are only populated after camera permission was granted (it was: we hold a stream).
    const devices = await mediaDevices?.enumerateDevices?.();
    const match = devices?.find((d) => d.kind === 'videoinput' && d.deviceId && d.deviceId === settings.deviceId);
    if (match?.label) label = match.label;
  } catch {
    /* enumerateDevices unavailable: keep the track label */
  }
  return {
    label,
    width: settings.width ?? null,
    height: settings.height ?? null,
    frameRate: settings.frameRate ?? null,
    deviceIdHash: settings.deviceId ? (await sha256Hex(settings.deviceId)).slice(0, 32) : null,
  };
}

/**
 * Capture frames from a playing <video> at `fps` for `windowMs` and return them.
 *
 * Timestamps are `performance.now()` at capture, relative to the capture start, so they are real
 * and strictly increasing even if the tab stutters (a frame is skipped, not back-dated).
 *
 * @param {object} o
 * @param {HTMLVideoElement} o.video
 * @param {{ fps:number, windowMs:number, frameWidth:number, frameHeight:number, jpegQuality:number, maxFrames:number }} o.params
 * @param {() => boolean} o.active              false cancels the capture
 * @param {(elapsedMs:number) => void} [o.onTick]  called every animation frame (cue display)
 * @param {() => number} [o.now]
 * @param {(cb:FrameRequestCallback)=>number} [o.raf]
 * @param {() => HTMLCanvasElement} [o.makeCanvas]
 * @returns {Promise<Array<{ t:number, jpeg:string }> | null>} null when cancelled
 */
export function captureFrames({
  video,
  params,
  active,
  onTick,
  now = () => performance.now(),
  raf = (cb) => requestAnimationFrame(cb),
  makeCanvas = () => document.createElement('canvas'),
}) {
  const { fps, windowMs, frameWidth, frameHeight, jpegQuality, maxFrames } = params;
  const canvas = makeCanvas();
  canvas.width = frameWidth;
  canvas.height = frameHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  const interval = 1000 / fps;
  const frames = [];
  const start = now();
  let next = 0; // elapsed time at which the next frame is due
  let lastT = -1;

  return new Promise((resolve) => {
    const step = () => {
      if (!active()) return resolve(null);
      const elapsed = now() - start;
      onTick?.(elapsed);
      if (elapsed >= next && video.readyState >= 2 && frames.length < maxFrames) {
        const { sx, sy, sw, sh } = coverRect(video.videoWidth || frameWidth, video.videoHeight || frameHeight, frameWidth, frameHeight);
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, frameWidth, frameHeight);
        const t = Math.max(Math.round(elapsed), lastT + 1);
        frames.push({ t, jpeg: stripDataUrl(canvas.toDataURL('image/jpeg', jpegQuality)) });
        lastT = t;
        // Skip missed slots instead of bursting: the server rejects gaps, never duplicates.
        next = Math.max(next + interval, elapsed + interval / 2);
      }
      if (elapsed >= windowMs) return resolve(frames);
      raf(step);
    };
    raf(step);
  });
}
