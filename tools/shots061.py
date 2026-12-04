#!/usr/bin/env python3
"""0.6.1 release screenshots (headless Chromium, WebGL): driving with the heading-up minimap, the map overlay,
a cop holding a pistol, a marker ring seen from inside, a narrow street with one-side parking.
Usage: python3 tools/shots061.py OUTDIR [--preset medium]"""
import asyncio, os, sys, time, subprocess, socket, argparse
from playwright.async_api import async_playwright
ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--mode', default='webgl'); ap.add_argument('--preset', default='medium'); args = ap.parse_args()
FLAGS = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist']
def serve():
    port = 9100 + os.getpid() % 400; root = os.path.join(os.path.dirname(__file__), '..', 'dist')
    p = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '-d', root], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); break
        except OSError: time.sleep(0.1)
    return p, 'http://127.0.0.1:%d/' % port
HIDE = "document.querySelectorAll('.hint,.toast,#whatsnew,#tutorial,.lockhint').forEach(e=>e.style.display='none')"
async def shot(page, name, js, wait=12000):
    await page.evaluate(js); await page.evaluate(HIDE); await page.wait_for_timeout(wait); await page.evaluate(HIDE)
    await page.screenshot(path=os.path.join(args.out, name), timeout=180000); print('shot', name, flush=True)
async def main():
    os.makedirs(args.out, exist_ok=True); srv, base = serve()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=FLAGS)
            page = await (await b.new_context(viewport={'width': 1280, 'height': 720})).new_page()
            errs = []; page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            await page.goto(base + '?renderer=%s&preset=%s' % (args.mode, args.preset), wait_until='load')
            await page.wait_for_function('window.__game && window.__game.ready', timeout=180000)
            await page.evaluate("async () => { const g = window.__game.game; g.settings.tutorial = { touchpad: true, kbm: true, pad: true }; await g.startGame('new'); g.registry.get('wanted').spawnT = 999; }")
            await page.wait_for_timeout(3000)
            # 1) driving, heading-up minimap (car turned 40 degrees off north)
            await shot(page, '1-driving-minimap.png', """() => { const g = window.__game.game; g.state.world.time = 17.2; const vs = g.registry.get('vehicles'), pl = g.registry.get('player');
              const v = vs.spawn('riptide', pl.cur.clone().set(pl.cur.x + 4, 0.3, pl.cur.z), 0.7); v.locked = false; g.loop.step(0.5); pl.seat(v); pl.vehicle = v; pl.state = 'driving'; window.__v = v; }""", 14000)
            # 2) map overlay
            await shot(page, '2-map.png', "() => { const g = window.__game.game; g.registry.get('map').open('map'); }", 5000)
            await page.evaluate("() => window.__game.game.registry.get('map').close()")
            # 3) a cop with a pistol (2 stars), close up
            await shot(page, '3-cop-pistol.png', """() => { const g = window.__game.game; const pl = g.registry.get('player'); pl.exitVehicleNow(true); const w = g.registry.get('wanted'); g.state.world.time = 15;
              w.heat = 60; w.updateStars(); w.spawnT = 999; const c = w.spawnCop(pl.cur.x + 6, pl.cur.z + 6); c.anim = 'aim';
              g.debug.run('camera.pose', c.pos.x + 2.2, 1.6, c.pos.z + 2.6, c.pos.x, 1.2, c.pos.z); }""", 12000)
            await page.evaluate("() => { const g = window.__game.game; const w = g.registry.get('wanted'); w.heat = 0; w.updateStars(); w.clearCops(); }")
            # 4) marker ring seen from inside (first job marker)
            await shot(page, '4-marker-inside.png', """() => { const g = window.__game.game; g.state.world.time = 20.5; let m = null; g.world.traverse(o => { if (!m && o.isMesh && /^marker/.test(o.name)) m = o; });
              const p = m.position; g.debug.run('camera.pose', p.x + 0.6, 0.9, p.z + 0.4, p.x + 6, 0.5, p.z + 3); }""", 12000)
            # 5) narrow street: parked cars on one side, traffic clear of them
            await shot(page, '5-narrow-street.png', """() => { const g = window.__game.game; g.state.world.time = 13; const w = g.registry.get('world'); const tr = g.registry.get('traffic');
              const p = w.parked.find(q => !q.taken && Math.abs(q.x) < 600 && Math.abs(q.z + 200) < 500) || w.parked[0]; for (let k = 0; k < 30; k++) tr.spawnCar(true);
              const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw); g.debug.run('camera.pose', p.x - fx * 16 - fz * 3, 7, p.z - fz * 16 + fx * 3, p.x + fx * 20, 0, p.z + fz * 20); }""", 14000)
            print('console errors', len(errs)); [print('  ', e[:200]) for e in errs[:5]]
            await b.close()
    finally:
        srv.terminate()
asyncio.run(main())
