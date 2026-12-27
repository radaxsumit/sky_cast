import { conditionInfo } from '../lib/conditions.js';

const DAY = 1440;
const TWILIGHT = 45; // dawn/dusk half-window, minutes
const GOLDEN = 60; // golden hour starts this long before sunset

const clamp01 = (n) => Math.min(1, Math.max(0, n));

function phaseAt(now, sunrise, sunset, isDay) {
  if (sunrise == null || sunset == null) return isDay ? 'day' : 'night';
  if (Math.abs(now - sunset) <= TWILIGHT) return 'dusk';
  if (Math.abs(now - sunrise) <= TWILIGHT) return 'dawn';
  if (now >= sunset - GOLDEN && now < sunset - TWILIGHT) return 'golden';
  if (now > sunrise + TWILIGHT && now < sunset - GOLDEN) return 'day';
  return 'night';
}

function bodyAt(now, sunrise, sunset, isDay) {
  if (sunrise == null || sunset == null) return { kind: isDay ? 'sun' : 'moon', progress: 0.5 };
  if (now >= sunrise && now <= sunset) {
    return { kind: 'sun', progress: clamp01((now - sunrise) / (sunset - sunrise)) };
  }
  const nightLength = DAY - (sunset - sunrise);
  return { kind: 'moon', progress: clamp01(((now - sunset + DAY) % DAY) / nightLength) };
}

/**
 * Local time + current weather → what the photo card needs.
 * @returns {{ phase: 'night'|'dawn'|'day'|'golden'|'dusk', group: string, body: { kind: 'sun'|'moon', progress: number } }}
 */
export function resolveScene({ minutesNow, sunriseMin: rise, sunsetMin: set, isDay, code, text = '' }) {
  // Near the poles the sun can set after midnight (sunset < sunrise) or the times can coincide.
  // Those days have no usable arc, so treat them like polar day/night and trust the API's isDay.
  const usable = rise != null && set != null && set > rise;
  const sunriseMin = usable ? rise : null;
  const sunsetMin = usable ? set : null;

  return {
    phase: phaseAt(minutesNow, sunriseMin, sunsetMin, isDay),
    group: conditionInfo(code, text).group,
    body: bodyAt(minutesNow, sunriseMin, sunsetMin, isDay),
  };
}
