import { describe, expect, it, vi } from 'vitest';
import { BEEP_DURATION_S, BEEP_FREQUENCY_HZ, playCueBeep, prepareAudio } from '../src/lib/cueBeep.js';

const fakeCtx = (state = 'running') => {
  const osc = { frequency: {}, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  return { osc, gain, state, currentTime: 1, destination: {}, resume: vi.fn(() => Promise.resolve()), createOscillator: () => osc, createGain: () => gain };
};

describe('cueBeep', () => {
  it('plays a ~120 ms 880 Hz beep', () => {
    const ctx = fakeCtx();
    expect(playCueBeep(ctx)).toBe(true);
    expect(ctx.osc.frequency.value).toBe(BEEP_FREQUENCY_HZ);
    expect(ctx.osc.start).toHaveBeenCalledWith(1);
    expect(ctx.osc.stop).toHaveBeenCalledWith(1 + BEEP_DURATION_S);
  });

  it('fails silently without a context or when Web Audio throws', () => {
    expect(playCueBeep(null)).toBe(false);
    expect(playCueBeep({ createOscillator: () => { throw new Error('nope'); } })).toBe(false);
    expect(prepareAudio(null, null)).toBe(null);
    expect(prepareAudio(null, function Boom() { throw new Error('nope'); })).toBe(null);
  });

  it('prepareAudio resumes a suspended context and reuses an existing one', () => {
    const ctx = fakeCtx('suspended');
    expect(prepareAudio(ctx)).toBe(ctx);
    expect(ctx.resume).toHaveBeenCalledOnce();
  });
});
