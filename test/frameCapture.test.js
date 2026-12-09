import { describe, expect, it } from 'vitest';
import { captureFrames, coverRect, cueState, sha256Hex, stripDataUrl, collectDeviceSignals } from '../src/lib/frameCapture.js';

describe('coverRect', () => {
  it('centre-crops wider video to 4:3', () => {
    const r = coverRect(1280, 720, 320, 240);
    expect(r.sh).toBe(720);
    expect(r.sw).toBeCloseTo(960);
    expect(r.sx).toBeCloseTo(160);
  });
  it('centre-crops taller video and keeps 4:3 untouched', () => {
    const r = coverRect(480, 640, 320, 240);
    expect(r.sw).toBe(480);
    expect(r.sh).toBeCloseTo(360);
    expect(coverRect(640, 480, 320, 240)).toEqual({ sx: 0, sy: 0, sw: 640, sh: 480 });
  });
});

describe('cueState', () => {
  const cues = [2000, 5200];
  it('is inactive before the first cue, active inside each cue, counts finished cues', () => {
    expect(cueState(cues, 1500)).toEqual({ active: false, index: -1, done: 0 });
    expect(cueState(cues, 2000)).toEqual({ active: true, index: 0, done: 0 });
    expect(cueState(cues, 3300)).toEqual({ active: false, index: -1, done: 1 });
    expect(cueState(cues, 5300)).toEqual({ active: true, index: 1, done: 1 });
    expect(cueState(cues, 9000).done).toBe(2);
  });
});

describe('helpers', () => {
  it('stripDataUrl drops the prefix', () => expect(stripDataUrl('data:image/jpeg;base64,QUJD')).toBe('QUJD'));
  it('sha256Hex matches the known vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('collectDeviceSignals reads track settings, prefers the enumerateDevices label and hashes the id', async () => {
    const stream = { getVideoTracks: () => [{ label: 'track label', getSettings: () => ({ width: 640, height: 480, frameRate: 30, deviceId: 'dev-1' }) }] };
    const md = { enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'dev-1', label: 'OBS Virtual Camera' }] };
    const s = await collectDeviceSignals(stream, md);
    expect(s).toMatchObject({ label: 'OBS Virtual Camera', width: 640, height: 480, frameRate: 30 });
    expect(s.deviceIdHash).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(s)).not.toContain('dev-1');
    // no mediaDevices: falls back to the track label without throwing
    expect((await collectDeviceSignals(stream, undefined)).label).toBe('track label');
  });
});

describe('captureFrames', () => {
  function harness({ stallAt } = {}) {
    let clock = 0;
    const ctx = { drawImage: () => {} };
    const canvas = { getContext: () => ctx, toDataURL: () => 'data:image/jpeg;base64,/9j/AAAA' };
    const video = { readyState: 4, videoWidth: 640, videoHeight: 480 };
    // Each animation frame advances 16 ms (60 Hz); `stallAt` makes one frame take 700 ms.
    const raf = (cb) => {
      clock += stallAt && clock >= stallAt && clock < stallAt + 20 ? 700 : 16;
      setImmediate(() => cb());
      return 0;
    };
    return { video, canvas, raf, now: () => clock };
  }
  const params = { fps: 10, windowMs: 10_000, frameWidth: 320, frameHeight: 240, jpegQuality: 0.7, maxFrames: 130 };

  it('captures ~10 fps over the window with strictly increasing timestamps and no data: prefix', async () => {
    const h = harness();
    const ticks = [];
    const frames = await captureFrames({ video: h.video, params, active: () => true, onTick: (e) => ticks.push(e), now: h.now, raf: h.raf, makeCanvas: () => h.canvas });
    expect(frames.length).toBeGreaterThan(85);
    expect(frames.length).toBeLessThanOrEqual(110);
    expect(frames[0].t).toBeLessThan(100);
    expect(frames.at(-1).t).toBeGreaterThanOrEqual(9800);
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i].t).toBeGreaterThan(frames[i - 1].t);
      expect(frames[i].t - frames[i - 1].t).toBeLessThan(250);
    }
    expect(frames[0].jpeg.startsWith('/9j/')).toBe(true);
    expect(ticks.length).toBeGreaterThan(frames.length);
  });

  it('never exceeds maxFrames and stops when cancelled', async () => {
    const h = harness();
    const capped = await captureFrames({ video: h.video, params: { ...params, maxFrames: 20 }, active: () => true, now: h.now, raf: h.raf, makeCanvas: () => h.canvas });
    expect(capped.length).toBe(20);
    const h2 = harness();
    let n = 0;
    expect(await captureFrames({ video: h2.video, params, active: () => ++n < 50, now: h2.now, raf: h2.raf, makeCanvas: () => h2.canvas })).toBeNull();
  });

  it('a stalled tab skips frames instead of back-dating or bursting', async () => {
    const h = harness({ stallAt: 4000 });
    const frames = await captureFrames({ video: h.video, params, active: () => true, now: h.now, raf: h.raf, makeCanvas: () => h.canvas });
    const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t);
    expect(Math.max(...gaps)).toBeGreaterThan(600); // the stall is visible (server will judge the gap)
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1);
    expect(frames.at(-1).t).toBeGreaterThanOrEqual(9800);
  });
});
