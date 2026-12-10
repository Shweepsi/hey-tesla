import { describe, expect, it } from "vitest";
import { amount, distanceM, matchPlace, priceAt, type Place } from "../src/places";

const place = (id: number, lat: number, lon: number, radius_m = 150): Place => ({ id, name: `P${id}`, lat, lon, radius_m });

describe("lieux", () => {
  it("distance haversine", () => {
    expect(Math.abs(distanceM(48.8566, 2.3522, 48.8606, 2.3376) - 1150)).toBeLessThanOrEqual(20);
  });

  it("rattache au lieu le plus proche quand les rayons se chevauchent", () => {
    // ~40 m et ~120 m au nord du point
    const near = place(1, 48.85036, 2.35);
    const far = place(2, 48.85108, 2.35);
    expect(matchPlace(48.85, 2.35, [far, near])?.id).toBe(1);
  });

  it("hors rayon → null", () => {
    expect(matchPlace(48.85, 2.35, [place(1, 48.8518, 2.35)])).toBeNull();
  });

  it("sans position → null", () => {
    expect(matchPlace(null, null, [place(1, 48.85, 2.35)])).toBeNull();
  });

  it("montant arrondi au centime, null sans prix", () => {
    expect(amount(22, null)).toBeNull();
    expect(amount(58.2, 0.2302)).toBe(13.4);
    expect(amount(10, 0.25)).toBe(2.5);
  });

  it("prix à la date de la recharge", () => {
    const prices = [
      { id: 2, place_id: 1, valid_from: 1000, price_per_kwh: 0.3 },
      { id: 1, place_id: 1, valid_from: 0, price_per_kwh: 0.2 },
    ];
    expect(priceAt(prices, 999)).toBe(0.2);
    expect(priceAt(prices, 1000)).toBe(0.3);
    expect(priceAt(prices.slice(0, 1), 999)).toBeNull();
  });
});
