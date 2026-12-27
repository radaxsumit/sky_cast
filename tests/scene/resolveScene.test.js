import { describe, expect, test } from 'vitest';
import { resolveScene } from '../../src/scene/resolveScene.js';

// Sunrise 06:51 (411), sunset 17:58 (1078)
const base = { sunriseMin: 411, sunsetMin: 1078, isDay: true, code: 1000 };
const at = (minutesNow, extra = {}) => resolveScene({ ...base, minutesNow, ...extra });

describe('phase', () => {
  test('dawn window is sunrise ±45 inclusive', () => {
    expect(at(411).phase).toBe('dawn');
    expect(at(366, { isDay: false }).phase).toBe('dawn');
    expect(at(456).phase).toBe('dawn');
    expect(at(457).phase).toBe('day');
  });
  test('golden hour then dusk (dusk wins overlap)', () => {
    expect(at(1017).phase).toBe('day');
    expect(at(1018).phase).toBe('golden');
    expect(at(1032).phase).toBe('golden');
    expect(at(1033).phase).toBe('dusk');
    expect(at(1123, { isDay: false }).phase).toBe('dusk');
  });
  test('night outside the windows', () => {
    expect(at(1124, { isDay: false }).phase).toBe('night');
    expect(at(120, { isDay: false }).phase).toBe('night');
  });
});

describe('celestial body', () => {
  test('sun at solar noon is halfway along the arc', () => {
    const s = at(744.5);
    expect(s.body.kind).toBe('sun');
    expect(s.body.progress).toBeCloseTo(0.5, 2);
  });
  test('moon at night', () => {
    const s = at(120, { isDay: false });
    expect(s.body.kind).toBe('moon');
    expect(s.body.progress).toBeGreaterThan(0);
    expect(s.body.progress).toBeLessThan(1);
  });
  test('moon progress is continuous across midnight', () => {
    const before = at(1439, { isDay: false }).body.progress;
    const after = at(0, { isDay: false }).body.progress;
    expect(after).toBeGreaterThan(before);
    expect(after - before).toBeLessThan(0.01);
  });
});

describe('polar days', () => {
  test('no sunrise/sunset falls back to isDay without NaN', () => {
    const night = at(600, { sunriseMin: null, sunsetMin: null, isDay: false });
    expect(night.phase).toBe('night');
    expect(night.body.kind).toBe('moon');
    expect(Number.isFinite(night.body.progress)).toBe(true);
    const day = at(600, { sunriseMin: null, sunsetMin: null, isDay: true });
    expect(day.phase).toBe('day');
    expect(day.body.progress).toBe(0.5);
  });
});

test('weather group is passed through', () => {
  expect(at(700, { code: 1195 }).group).toBe('rain');
  expect(at(700, { code: 1036, text: 'Smoky haze' }).group).toBe('haze');
});

describe('sunset after midnight (high-latitude summer)', () => {
  test('noon is day, not night', () => {
    const s = resolveScene({ minutesNow: 720, sunriseMin: 175, sunsetMin: 3, isDay: true, code: 1000 });
    expect(s.phase).toBe('day');
    expect(s.body.kind).toBe('sun');
    expect(Number.isFinite(s.body.progress)).toBe(true);
  });
  test('equal sunrise and sunset never yields NaN', () => {
    const s = resolveScene({ minutesNow: 300, sunriseMin: 300, sunsetMin: 300, isDay: true, code: 1000 });
    expect(Number.isFinite(s.body.progress)).toBe(true);
  });
});
