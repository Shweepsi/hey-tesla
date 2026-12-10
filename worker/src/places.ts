export interface Place {
  id: number;
  name: string;
  lat: number;
  lon: number;
  radius_m: number;
}

export interface PlacePrice {
  id: number;
  place_id: number;
  valid_from: number;
  price_per_kwh: number;
}

/** Dernier prix commencé au plus tard à `at` ; `prices` triés par date de début décroissante. */
export function priceAt(prices: PlacePrice[], at: number): number | null {
  return prices.find((p) => p.valid_from <= at)?.price_per_kwh ?? null;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function matchPlace(lat: number | null, lon: number | null, places: Place[]): Place | null {
  if (lat === null || lon === null) return null;
  let best: Place | null = null;
  let bestD = Infinity;
  for (const p of places) {
    const dist = distanceM(lat, lon, p.lat, p.lon);
    if (dist <= p.radius_m && dist < bestD) {
      best = p;
      bestD = dist;
    }
  }
  return best;
}

export function amount(kwh: number, price: number | null): number | null {
  return price === null ? null : Math.round(kwh * price * 100) / 100;
}
