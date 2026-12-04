/** All localStorage keys are namespaced gte:<spaceSlug>: because every Commons space shares one origin. */
export function spaceSlug(): string {
  const seg = location.pathname.split('/').filter(Boolean)[0] || '';
  return /^[0-9a-f]{16}$/.test(seg) ? seg : 'local';
}
const PREFIX = () => 'gte:' + spaceSlug() + ':';
export const store = {
  key: (k: string) => PREFIX() + k,
  get(k: string): string | null { try { return localStorage.getItem(PREFIX() + k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(PREFIX() + k, v); return true; } catch { return false; } },
  del(k: string) { try { localStorage.removeItem(PREFIX() + k); } catch {} },
  getJSON<T>(k: string, def: T): T { const s = this.get(k); if (!s) return def; try { return JSON.parse(s); } catch { return def; } },
  setJSON(k: string, v: any) { return this.set(k, JSON.stringify(v)); },
  clearAll() { try { const p = PREFIX(); for (const k of Object.keys(localStorage)) if (k.startsWith(p)) localStorage.removeItem(k); } catch {} },
};
