/** Weapons (PRD §5.6). */
export interface WeaponDef { id: string; name: string; slot: number; damage: number; pellets?: number; rate: number; mag: number; range: number; price: number; ammoPrice: number; ammoPack: number; spread: number; melee?: boolean; thrown?: boolean; radius?: number; reload: number; auto: boolean }
export const WEAPONS: Record<string, WeaponDef> = {
  bat:     { id: 'bat', name: 'Bat', slot: 1, damage: 35, rate: 1.5, mag: 0, range: 2, price: 100, ammoPrice: 0, ammoPack: 0, spread: 0, melee: true, reload: 0, auto: false },
  pistol:  { id: 'pistol', name: 'Pistol', slot: 2, damage: 25, rate: 4, mag: 12, range: 50, price: 500, ammoPrice: 60, ammoPack: 24, spread: 0.012, reload: 1.2, auto: false },
  smg:     { id: 'smg', name: 'SMG', slot: 3, damage: 15, rate: 12, mag: 30, range: 40, price: 2500, ammoPrice: 120, ammoPack: 60, spread: 0.03, reload: 1.6, auto: true },
  shotgun: { id: 'shotgun', name: 'Shotgun', slot: 4, damage: 8, pellets: 10, rate: 1, mag: 6, range: 20, price: 3500, ammoPrice: 150, ammoPack: 12, spread: 0.07, reload: 2.2, auto: false },
  rifle:   { id: 'rifle', name: 'Rifle', slot: 5, damage: 30, rate: 8, mag: 30, range: 120, price: 6000, ammoPrice: 200, ammoPack: 60, spread: 0.01, reload: 2.0, auto: true },
  grenade: { id: 'grenade', name: 'Grenade', slot: 6, damage: 150, rate: 1, mag: 5, range: 30, price: 300, ammoPrice: 300, ammoPack: 1, spread: 0, thrown: true, radius: 5, reload: 0, auto: false },
};
export const WEAPON_ORDER = ['bat', 'pistol', 'smg', 'shotgun', 'rifle', 'grenade'];
export const HEADSHOT_MULT = 2;
export const HEAD_HEIGHT = 1.5;          // hits above this height on a 1.8 m body are headshots
export const GRENADE_FUSE = 2.5;
export const WHEEL_TIMESCALE = 0.3;
export const SLOWMO = { timeScale: 0.4, duration: 4, perKill: 0.34 }; // meter 0..1, full after 3 kills
export const LOCK_ON_DEG = 9;             // gamepad soft lock-on cone
export const ARMOUR_PRICE = 250;          // full armour at the gun store (PRD gives no price; starting value)
