export const BUDGET = { listOnlyAt: 4000, stopAt: 4750, idleReadIntervalMs: 30 * 60_000 };

export interface PollerState {
  month: string;
  apiCalls: number;
  lastDataReadAt: number | null;
}

export function monthKey(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

export function rollMonth(s: PollerState, now: number): PollerState {
  const m = monthKey(now);
  return m === s.month ? s : { ...s, month: m, apiCalls: 0 };
}

export function mayCallList(s: PollerState): boolean {
  return s.apiCalls < BUDGET.stopAt;
}

export function shouldReadData(s: PollerState, vehicleState: string, hasOpenSession: boolean, now: number): boolean {
  if (vehicleState !== "online" || s.apiCalls >= BUDGET.listOnlyAt) return false;
  if (hasOpenSession) return true;
  return s.lastDataReadAt === null || now - s.lastDataReadAt >= BUDGET.idleReadIntervalMs;
}
