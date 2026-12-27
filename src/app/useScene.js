import { useMemo } from 'react';
import { applyScenePreview } from '../scene/preview.js';
import { resolveScene } from '../scene/resolveScene.js';

// Neutral scene used before the first forecast arrives.
const NEUTRAL = {
  minutesNow: 1100,
  sunriseMin: 400,
  sunsetMin: 1080,
  isDay: false,
  code: 1003,
  text: '',
};

export function sceneInputFrom(data, minutesNow) {
  if (!data) return NEUTRAL;
  const today = data.days[0];
  return {
    minutesNow,
    sunriseMin: today.astro.sunriseMin,
    sunsetMin: today.astro.sunsetMin,
    isDay: data.current.isDay,
    code: data.current.code,
    text: data.current.text,
  };
}

export function useScene(data, minutesNow) {
  const search = typeof window === 'undefined' ? '' : window.location.search;
  return useMemo(
    () => resolveScene(applyScenePreview(sceneInputFrom(data, minutesNow), search)),
    [data, minutesNow, search],
  );
}
