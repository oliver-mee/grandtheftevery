/** Economy (PRD §5.9). */
export const CHOP = { near: [300, -1150] as [number, number], minPct: 0.05, maxPct: 0.25 };
/** Chop-shop payout for a stolen car: 5-25% of value, scaled by remaining health. */
export function chopPayout(value: number, health: number, r: number) { const pct = CHOP.minPct + r * (CHOP.maxPct - CHOP.minPct); return Math.round(value * pct * Math.max(0, health) / 1000 / 10) * 10; }
