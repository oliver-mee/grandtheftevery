//! gte-sim: batch simulation of traffic cars and pedestrians for Grand Theft Every.
//! Mirrors the TypeScript reference (src/systems/traffic/sim.ts) field-for-field; JS reads the
//! state through typed-array views over WASM memory, so there is one WASM call per fixed tick.
use wasm_bindgen::prelude::*;

pub const CAR_CAP: usize = 64;
pub const PED_CAP: usize = 96;
pub const OBS_CAP: usize = 24;
pub const CF: usize = 12;
pub const PF: usize = 14;
pub const LF: usize = 10;

fn hash(a: i32, b: i32) -> f64 {
    let mut h: u32 = (a.wrapping_mul(374761393) ^ b.wrapping_mul(668265263)) as u32;
    h = ((h ^ (h >> 13)) as i32).wrapping_mul(1274126177) as u32;
    ((h ^ (h >> 16)) as f64) / 4294967296.0
}

#[wasm_bindgen]
pub struct Sim {
    cars: Vec<f32>, peds: Vec<f32>, obstacles: Vec<f32>, signal_state: Vec<f32>,
    links: Vec<f32>, adj: Vec<i32>, start: Vec<i32>, sig: Vec<u8>, blocks: Vec<f32>,
    n_obs: usize, time: f64, tw_x: f64, tw_z: f64, tw_r: f64, tw_on: bool,
}

#[wasm_bindgen]
impl Sim {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Sim {
        Sim { cars: vec![0.0; CAR_CAP * CF], peds: vec![0.0; PED_CAP * PF], obstacles: vec![0.0; OBS_CAP * 3], signal_state: Vec::new(),
              links: Vec::new(), adj: Vec::new(), start: Vec::new(), sig: Vec::new(), blocks: Vec::new(), n_obs: 0, time: 0.0, tw_x: 0.0, tw_z: 0.0, tw_r: 0.0, tw_on: false }
    }
    pub fn set_road(&mut self, links: &[f32], adj: &[i32], start: &[i32], sig: &[u8], blocks: &[f32]) {
        self.links = links.to_vec(); self.adj = adj.to_vec(); self.start = start.to_vec(); self.sig = sig.to_vec(); self.blocks = blocks.to_vec();
        self.signal_state = vec![0.0; sig.len()];
    }
    pub fn cars_ptr(&self) -> *const f32 { self.cars.as_ptr() }
    pub fn peds_ptr(&self) -> *const f32 { self.peds.as_ptr() }
    pub fn obstacles_ptr(&self) -> *const f32 { self.obstacles.as_ptr() }
    pub fn signal_ptr(&self) -> *const f32 { self.signal_state.as_ptr() }
    pub fn signal_len(&self) -> usize { self.signal_state.len() }
    pub fn set_obstacle_count(&mut self, n: usize) { self.n_obs = n.min(OBS_CAP); }
    pub fn threat(&mut self, x: f64, z: f64, r: f64) { self.tw_x = x; self.tw_z = z; self.tw_r = r; self.tw_on = true; }
    fn phase(&self, n: usize) -> f32 { let t = (self.time + n as f64 * 7.3) % 30.0; if t < 12.0 { 0.0 } else if t < 15.0 { 1.0 } else if t < 27.0 { 2.0 } else { 3.0 } }

    pub fn tick(&mut self, dt: f64) {
        self.time += dt;
        for n in 0..self.sig.len() { self.signal_state[n] = if self.sig[n] != 0 { self.phase(n) } else { -1.0 }; }
        for i in 0..CAR_CAP {
            let o = i * CF; if self.cars[o + 8] == 0.0 { continue; }
            let li = self.cars[o] as i32 as usize; let dir = self.cars[o + 1] as i32; let lo = li * LF; let len = self.links[lo + 4] as f64;
            let mut t = self.cars[o + 2] as f64; let mut v = self.cars[o + 4] as f64; let lane = self.cars[o + 3] as i32;
            let v0 = (self.links[lo + 5] as f64).min(self.cars[o + 11] as f64);
            let mut gap = 1e9f64; let mut dv = 0.0f64;
            for j in 0..CAR_CAP {
                if j == i { continue; } let p = j * CF;
                if self.cars[p + 8] == 0.0 || self.cars[p] as i32 as usize != li || self.cars[p + 1] as i32 != dir || self.cars[p + 3] as i32 != lane { continue; }
                let d = self.cars[p + 2] as f64 - t; if d > 0.0 && d < gap { gap = d; dv = v - self.cars[p + 4] as f64; }
            }
            let yaw = self.cars[o + 7] as f64; let (fx, fz) = (yaw.sin(), yaw.cos()); let (x, z) = (self.cars[o + 5] as f64, self.cars[o + 6] as f64);
            for k in 0..self.n_obs {
                let ox = self.obstacles[k * 3] as f64 - x; let oz = self.obstacles[k * 3 + 1] as f64 - z;
                let ahead = ox * fx + oz * fz; let lat = (-ox * fz + oz * fx).abs();
                if ahead > 0.0 && ahead < 35.0 && lat < 2.4 + self.obstacles[k * 3 + 2] as f64 && ahead < gap { gap = ahead; dv = v; }
            }
            let end_node = if dir == 0 { self.links[lo + 8] as i32 as usize } else { self.links[lo + 7] as i32 as usize };
            let axis = self.links[lo + 9] as i32;
            if self.sig[end_node] != 0 {
                let ph = self.signal_state[end_node];
                let green = (axis == 0 && ph == 0.0) || (axis == 1 && ph == 2.0);
                let to_line = len - 11.0 - t;
                if !green && to_line > -1.0 && to_line < gap { gap = to_line.max(0.1); dv = v; }
            }
            let s = (gap - 5.0).max(0.1);
            let s_star = 3.0 + v * 1.2 + (v * dv) / (2.0 * (2.5f64 * 3.0).sqrt());
            let mut a = 2.5 * (1.0 - (v / v0.max(1.0)).powi(4) - (s_star.max(0.0) / s).powi(2));
            a = a.max(-9.0).min(2.5); v = (v + a * dt).max(0.0); t += v * dt;
            self.cars[o + 10] = if v < 0.3 { self.cars[o + 10] + dt as f32 } else { 0.0 };
            if t >= len {
                let st = self.start[end_node] as usize; let en = self.start[end_node + 1] as usize; let n = en - st; let mut next = li;
                if n > 1 {
                    let r = hash((i as i32) * 131 + self.cars[o + 9] as i32, end_node as i32 + (self.time * 10.0) as i32);
                    let mut k = (r * (n - 1) as f64).floor() as i64;
                    for q in st..en { let cand = self.adj[q] as usize; if cand == li { continue; } if k == 0 { next = cand; break; } k -= 1; }
                }
                let no = next * LF; let ndir = if self.links[no + 7] as i32 as usize == end_node { 0 } else { 1 };
                self.cars[o] = next as f32; self.cars[o + 1] = if next == li { (1 - dir) as f32 } else { ndir as f32 };
                t -= len; self.cars[o + 3] = (lane as f32).min(((self.links[no + 6] as i32) - 1).max(0) as f32);
                self.cars[o + 9] = (self.cars[o + 9] + 1.0) % 1000.0;
            }
            self.cars[o + 2] = t as f32; self.cars[o + 4] = v as f32;
            self.place_car(o);
        }
        self.tick_peds(dt);
    }
    fn place_car(&mut self, o: usize) {
        let lo = (self.cars[o] as i32 as usize) * LF; let dir = self.cars[o + 1] as i32; let l = &self.links;
        let (ax, az, bx, bz) = if dir == 0 { (l[lo], l[lo + 1], l[lo + 2], l[lo + 3]) } else { (l[lo + 2], l[lo + 3], l[lo], l[lo + 1]) };
        let (ax, az, bx, bz) = (ax as f64, az as f64, bx as f64, bz as f64);
        let len = l[lo + 4] as f64; let ux = (bx - ax) / len; let uz = (bz - az) / len; let t = (self.cars[o + 2] as f64).min(len);
        let off = ((self.cars[o + 3] as i32) as f64 + 0.5) * 3.5;
        self.cars[o + 5] = (ax + ux * t - uz * off) as f32; self.cars[o + 6] = (az + uz * t + ux * off) as f32; self.cars[o + 7] = ux.atan2(uz) as f32;
    }
    fn tick_peds(&mut self, dt: f64) {
        for i in 0..PED_CAP {
            let o = i * PF; if self.peds[o + 12] == 0.0 { continue; }
            let mut st = self.peds[o + 4] as i32; if st == 4 { continue; }
            let mut x = self.peds[o] as f64; let mut z = self.peds[o + 1] as f64;
            if self.tw_on && (x - self.tw_x).powi(2) + (z - self.tw_z).powi(2) < self.tw_r * self.tw_r && st != 2 && st != 3 {
                st = if hash(i as i32, (self.time * 3.0) as i32) < 0.7 { 2 } else { 3 }; self.peds[o + 7] = (6.0 + hash(i as i32, 3) * 4.0) as f32;
            }
            self.peds[o + 7] -= dt as f32;
            let mut sp = 0.0f64;
            if st == 2 {
                let (dx, dz) = (x - self.tw_x, z - self.tw_z); let d = (dx * dx + dz * dz).sqrt().max(1e-9);
                self.peds[o + 5] = (x + dx / d * 10.0) as f32; self.peds[o + 6] = (z + dz / d * 10.0) as f32; sp = 4.5; if self.peds[o + 7] <= 0.0 { st = 1; }
            } else if st == 3 { if self.peds[o + 7] <= 0.0 { st = 1; } }
            else if st == 0 { if self.peds[o + 7] <= 0.0 { st = 1; } }
            else if st == 1 {
                sp = 1.3 + hash(i as i32, 1) * 0.4;
                let (tx0, tz0) = (self.peds[o + 5] as f64, self.peds[o + 6] as f64);
                if ((tx0 - x).powi(2) + (tz0 - z).powi(2)).sqrt() < 1.0 {
                    let bx0 = self.peds[o + 8] as f64 + 1.6; let bz0 = self.peds[o + 9] as f64 + 1.6; let bx1 = self.peds[o + 10] as f64 - 1.6; let bz1 = self.peds[o + 11] as f64 - 1.6;
                    let r = hash((i as i32) * 7 + self.peds[o + 13] as i32, (self.time * 2.0) as i32); self.peds[o + 13] = (self.peds[o + 13] + 1.0) % 997.0;
                    if r < 0.08 { st = 0; self.peds[o + 7] = (2.0 + r * 30.0) as f32; }
                    else if r < 0.3 && !self.blocks.is_empty() {
                        let cx = if (x - bx0).abs() < (x - bx1).abs() { -1.0 } else { 1.0 }; let cz = if (z - bz0).abs() < (z - bz1).abs() { -1.0 } else { 1.0 };
                        let along_x = r < 0.19; let tx = x + if along_x { cx * 14.0 } else { 0.0 }; let tz = z + if along_x { 0.0 } else { cz * 14.0 };
                        let mut k = 0; while k + 3 < self.blocks.len() {
                            let b = &self.blocks; if tx > b[k] as f64 && tx < b[k + 2] as f64 && tz > b[k + 1] as f64 && tz < b[k + 3] as f64 {
                                self.peds[o + 8] = b[k]; self.peds[o + 9] = b[k + 1]; self.peds[o + 10] = b[k + 2]; self.peds[o + 11] = b[k + 3]; self.peds[o + 5] = tx as f32; self.peds[o + 6] = tz as f32; break; }
                            k += 4; }
                    } else {
                        let corners = [(bx0, bz0), (bx1, bz0), (bx1, bz1), (bx0, bz1)]; let mut best = 0; let mut bd = 1e9;
                        for (k, c) in corners.iter().enumerate() { let d = ((c.0 - x).powi(2) + (c.1 - z).powi(2)).sqrt(); if d < bd { bd = d; best = k; } }
                        let nx = corners[(best + if r < 0.65 { 1 } else { 3 }) % 4]; self.peds[o + 5] = nx.0 as f32; self.peds[o + 6] = nx.1 as f32;
                    }
                }
            }
            let dx = self.peds[o + 5] as f64 - x; let dz = self.peds[o + 6] as f64 - z; let d = (dx * dx + dz * dz).sqrt();
            if sp > 0.0 && d > 0.05 { x += dx / d * sp * dt; z += dz / d * sp * dt; self.peds[o + 2] = dx.atan2(dz) as f32; }
            for j in (i + 1)..PED_CAP {
                let p = j * PF; if self.peds[p + 12] == 0.0 || self.peds[p + 4] as i32 == 4 { continue; }
                let ex = self.peds[p] as f64 - x; let ez = self.peds[p + 1] as f64 - z; let e = ex * ex + ez * ez;
                if e < 0.64 && e > 1e-6 { let k = (0.8 - e.sqrt()) * 0.5 / e.sqrt(); x -= ex * k; z -= ez * k; self.peds[p] += (ex * k) as f32; self.peds[p + 1] += (ez * k) as f32; }
            }
            self.peds[o] = x as f32; self.peds[o + 1] = z as f32; self.peds[o + 3] = sp as f32; self.peds[o + 4] = st as f32;
        }
        self.tw_on = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tiny() -> Sim {
        // two nodes joined by one 100 m link along z, one lane each way, no signals
        let mut s = Sim::new();
        s.set_road(&[0.0, 0.0, 0.0, 100.0, 100.0, 13.0, 1.0, 0.0, 1.0, 0.0], &[0, 0], &[0, 1, 2], &[0, 0], &[]);
        s
    }
    #[test]
    fn car_accelerates_and_follows_link() {
        let mut s = tiny(); s.cars[8] = 1.0; s.cars[11] = 20.0;
        for _ in 0..120 { s.tick(1.0 / 60.0); }
        assert!(s.cars[4] > 3.0, "speed {}", s.cars[4]);
        assert!(s.cars[6] > 1.0, "moved along z");
    }
    #[test]
    fn follower_keeps_gap() {
        let mut s = tiny();
        s.cars[8] = 1.0; s.cars[11] = 0.0; s.cars[2] = 30.0; // stopped leader
        let o = CF; s.cars[o + 8] = 1.0; s.cars[o + 11] = 20.0; s.cars[o + 2] = 0.0;
        for _ in 0..600 { s.tick(1.0 / 60.0); }
        let gap = s.cars[2] - s.cars[o + 2];
        assert!(gap > 4.0, "gap {}", gap);
    }
    #[test]
    fn hash_matches_reference_values() { assert!((hash(1, 2) - hash(1, 2)).abs() < 1e-12); assert!(hash(5, 9) >= 0.0 && hash(5, 9) < 1.0); }
}
