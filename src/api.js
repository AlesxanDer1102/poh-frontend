const API_URL = import.meta.env?.VITE_API_URL ?? 'http://localhost:4000';

/** Fetch JSON; on a non-2xx response throw an Error carrying `data`, `status` and Retry-After. */
async function request(path, options, fallbackError) {
  const res = await fetch(`${API_URL}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const retryAfter = Number(res.headers.get('Retry-After'));
    throw Object.assign(new Error(data.error ?? fallbackError), {
      status: res.status,
      data: { ...data, ...(retryAfter > 0 && data.retryAfterSec == null ? { retryAfterSec: retryAfter } : {}) },
    });
  }
  return data;
}

const postJson = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/**
 * POST /api/auth/challenge — get a single-use SIWE message plus the liveness challenge
 * parameters. Client mode: { requiredBlinks, minSamples, maxSamples, minDurationMs, maxDurationMs }.
 * Server mode: { mode: 'server', cues[], windowMs, fps, frameWidth, frameHeight, jpegQuality, maxFrames, ... }.
 */
export function requestChallenge(address) {
  return request('/api/auth/challenge', postJson({ address }), 'challenge_failed');
}

/**
 * POST /api/validate — send the signed SIWE message and the liveness evidence; the server
 * registers the proof on-chain. Exactly one evidence kind, matching the challenge's mode:
 *  - `samples` (backend LIVENESS_MODE=client, config C2): descriptors computed in the browser;
 *  - `frames` + `device` (LIVENESS_MODE=server, config C3): [{ t, jpeg(base64) }] and weak device
 *    signals; the server derives blinks and the descriptor. A server in this mode rejects `samples`.
 * In semaphore issuance mode `identityCommitment` (decimal string) is required: the validators
 * admit it to the HumanityIssuer group. Omit it in legacy mode.
 */
export function validate({ address, message, signature, nonce, samples, frames, device, identityCommitment }) {
  const body = { address, message, signature, nonce };
  if (samples !== undefined) body.samples = samples;
  if (frames !== undefined) body.frames = frames;
  if (device !== undefined) body.device = device;
  if (identityCommitment !== undefined) body.identityCommitment = identityCommitment;
  return request('/api/validate', postJson(body), 'validate_failed');
}

/** GET /health — backend status; `issuanceMode` is 'semaphore' | 'legacy'. */
export function getHealth() {
  return request('/health', undefined, 'health_failed');
}

/** GET /api/verify/:address — read verification status. */
export function verify(address) {
  return request(`/api/verify/${address}`, undefined, 'verify_failed');
}
