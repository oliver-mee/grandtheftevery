export type Handler = (payload?: any) => void;
/** Typed-by-convention event bus. Event names: crime, vehicleStolen, playerDied, jobComplete, deviceChanged, settingsChanged, rendererChanged, ... */
export class EventBus {
  private map = new Map<string, Set<Handler>>();
  on(name: string, fn: Handler) { let s = this.map.get(name); if (!s) this.map.set(name, (s = new Set())); s.add(fn); return () => s!.delete(fn); }
  off(name: string, fn: Handler) { this.map.get(name)?.delete(fn); }
  emit(name: string, payload?: any) {
    const s = this.map.get(name); if (!s) return;
    for (const fn of [...s]) { try { fn(payload); } catch (e) { console.warn('[events:' + name + ']', e); } }
  }
}
