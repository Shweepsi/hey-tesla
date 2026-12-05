import { describe, expect, it } from "vitest";
import { mayCallList, monthKey, rollMonth, shouldReadData, type PollerState } from "../src/collector/scheduler";

const now = Date.UTC(2026, 11, 5, 12, 0);
const st = (o: Partial<PollerState>): PollerState => ({ month: "2026-12", apiCalls: 0, lastDataReadAt: null, ...o });

describe("ordonnanceur", () => {
  it("monthKey en UTC", () => {
    expect(monthKey(Date.UTC(2026, 11, 31, 23, 59))).toBe("2026-12");
    expect(monthKey(Date.UTC(2027, 0, 1, 0, 0))).toBe("2027-01");
  });

  it("remet le compteur à zéro au changement de mois", () => {
    expect(rollMonth(st({ month: "2026-11", apiCalls: 4800, lastDataReadAt: 1 }), Date.UTC(2026, 11, 1))).toEqual({
      month: "2026-12", apiCalls: 0, lastDataReadAt: 1,
    });
    expect(rollMonth(st({ apiCalls: 12 }), now).apiCalls).toBe(12);
  });

  it("coupe tout à 4750 appels", () => {
    expect(mayCallList(st({ apiCalls: 4749 }))).toBe(true);
    expect(mayCallList(st({ apiCalls: 4750 }))).toBe(false);
  });

  it("ne lit jamais une voiture endormie", () => {
    expect(shouldReadData(st({}), "asleep", true, now)).toBe(false);
    expect(shouldReadData(st({}), "offline", true, now)).toBe(false);
  });

  it("lit à chaque tick pendant une session", () => {
    expect(shouldReadData(st({ lastDataReadAt: now - 60_000 }), "online", true, now)).toBe(true);
  });

  it("hors session, lit au plus toutes les 30 min", () => {
    expect(shouldReadData(st({ lastDataReadAt: now - 29 * 60_000 }), "online", false, now)).toBe(false);
    expect(shouldReadData(st({ lastDataReadAt: now - 30 * 60_000 }), "online", false, now)).toBe(true);
    expect(shouldReadData(st({ lastDataReadAt: null }), "online", false, now)).toBe(true);
  });

  it("à partir de 4000 appels, liste seule", () => {
    expect(shouldReadData(st({ apiCalls: 4000 }), "online", true, now)).toBe(false);
  });
});
