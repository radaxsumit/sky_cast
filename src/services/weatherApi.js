import { createCache } from '../lib/cache.js';

// All calls go through our own /api proxy. The WeatherAPI key lives only on the server, which also
// trims responses down to the app's model, so nothing secret or unused reaches the browser.
const forecastCache = createCache(600_000);
const inFlight = new Map();

const BAD_RESPONSE = 'The weather service sent an unexpected response. Please try again.';

async function getJson(url) {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? 'Something went wrong fetching the weather.');
  // A host without the /api routes answers with its home page (HTML, status 200): not JSON, so not usable.
  if (body === null) throw new Error(BAD_RESPONSE);
  return body;
}

// Never trust the network: a body that isn't the shape the screens read would crash them.
const isForecast = (m) => Boolean(m?.location?.tzId && m.current && Array.isArray(m.days) && m.days.length > 0);

export function fetchForecast(query, { fresh = false } = {}) {
  const q = query.trim();
  const key = q.toLowerCase();
  const hit = fresh ? undefined : forecastCache.get(key);
  if (hit) return Promise.resolve(hit);
  // Share an identical request that's already on its way instead of firing a duplicate.
  if (!fresh && inFlight.has(key)) return inFlight.get(key);

  const request = getJson(`/api/weather?${new URLSearchParams({ q })}`)
    .then((model) => {
      if (!isForecast(model)) throw new Error(BAD_RESPONSE);
      forecastCache.set(key, model);
      return model;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

export async function searchPlaces(q) {
  const text = q.trim();
  if (text.length < 2) return [];
  const places = await getJson(`/api/search?${new URLSearchParams({ q: text })}`);
  if (!Array.isArray(places)) throw new Error(BAD_RESPONSE);
  return places;
}
