/** Heat (PRD §5.8). */
export const CRIME_HEAT: Record<string, number> = { assault: 5, carTheftSeen: 10, shooting: 15, killPed: 20, hitCop: 30, killCop: 60, robbery: 40, carjack: 10, carBreakIn: 0 };
export const STAR_THRESHOLDS = [20, 50, 90, 140, 200];
export const LOS_GRACE = 4;                // heat drains only after this long unseen
export const LOSE_TIME = (stars: number) => 20 + (stars - 1) * 5; // seconds out of sight to lose all stars (20..40)
export const RESPONSE = [
  { cruisers: 0, foot: 0, ram: false, roadblocks: false, swat: 0, heli: false },
  { cruisers: 1, foot: 2, ram: false, roadblocks: false, swat: 0, heli: false },
  { cruisers: 3, foot: 3, ram: false, roadblocks: false, swat: 0, heli: false },
  { cruisers: 4, foot: 4, ram: true, roadblocks: true, swat: 0, heli: false },
  { cruisers: 5, foot: 4, ram: true, roadblocks: true, swat: 1, heli: false },
  { cruisers: 6, foot: 5, ram: true, roadblocks: true, swat: 2, heli: true },
];
export const COP = { health: 100, sight: 90, fireRange: 35, damage: 8, fireRate: 1.4, bustRange: 2.2, bustTime: 2.5, footSpeed: 5.2 };
export const RESPRAY = { price: 500, clearsMin: 1, clearsMax: 3 };
export const ROBBERY = { seconds: 10, min: 300, max: 1500 };
export const DEATH = { cashLoss: 0.1, cashLossMax: 5000 };
export const HEALTH = { max: 100, regenTo: 50, regenDelay: 6, regenRate: 5 };

/** Police armed response per star level (0.6.1): cops always carry a firearm, never a melee weapon. SWAT carry rifles. */
export const COP_WEAPON: Record<number, string> = { 1: 'pistol', 2: 'pistol', 3: 'smg', 4: 'smg', 5: 'rifle' };
export const copWeapon = (stars: number, swat: boolean) => swat ? 'rifle' : COP_WEAPON[Math.max(1, Math.min(5, stars | 0))];
