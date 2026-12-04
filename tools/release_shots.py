#!/usr/bin/env python3
"""Release screenshots in a real (headless) Chromium: loading screen mid-boot, car close-up, plaza by the spawn, controls settings.
Usage: python3 tools/release_shots.py OUTDIR [--mode webgl]"""
import asyncio, os, sys, time, subprocess, socket, argparse
from playwright.async_api import async_playwright
ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--mode', default='webgl'); ap.add_argument('--preset', default='medium'); args = ap.parse_args()
FLAGS = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist']
def serve():
    port = 9500 + os.getpid() % 400; root = os.path.join(os.path.dirname(__file__), '..', 'dist')
    p = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '-d', root], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); break
        except OSError: time.sleep(0.1)
    return p, 'http://127.0.0.1:%d/' % port
HIDE = "document.querySelectorAll('.hint,.toast,#whatsnew,#tutorial,.lockhint').forEach(e=>e.style.display='none')"
async def main():
    os.makedirs(args.out, exist_ok=True); srv, base = serve()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=FLAGS)
            page = await (await b.new_context(viewport={'width': 1280, 'height': 720})).new_page()
            errs = []; page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            # 1) loading screen mid-boot
            await page.goto(base + '?renderer=%s&preset=%s' % (args.mode, args.preset), wait_until='commit')
            for _ in range(80):
                await page.wait_for_timeout(100)
                txt = await page.evaluate("(document.getElementById('boot-eta')||{}).textContent || ''")
                step = await page.evaluate("(document.getElementById('boot-step')||{}).textContent || ''")
                if 'left' in txt and step and 'Starting' not in step: break
            await page.screenshot(path=os.path.join(args.out, '1-loading.png'), timeout=120000); print('loading:', step, '|', txt)
            await page.wait_for_function('window.__game && window.__game.ready', timeout=180000)
            # start a new game (no tutorial overlay in shots)
            await page.evaluate("async () => { const g = window.__game.game; g.settings.tutorial = { touchpad: true, kbm: true, pad: true }; await g.startGame('new'); }")
            await page.wait_for_timeout(3000)
            # 2) car close-up at dusk (lamps + clear-coat)
            await page.evaluate("() => { const g = window.__game.game; g.state.world.time = 18.6; const v = g.registry.get('vehicles').list[1] || g.registry.get('vehicles').list[0]; const p = v.curPos; g.debug.run('camera.pose', p.x + 3.1, p.y + 1.25, p.z + 1.7, p.x, p.y + 0.55, p.z); }")
            await page.evaluate(HIDE); await page.wait_for_timeout(14000); await page.evaluate(HIDE)
            await page.screenshot(path=os.path.join(args.out, '2-car-closeup.png'), timeout=150000); print('car close-up')
            # 3) plaza by the spawn: street level and from above
            await page.evaluate("() => { const g = window.__game.game; g.state.world.time = 16; g.debug.run('camera.pose', 228, 2.2, -212, 258, 3, -132); }")
            await page.evaluate(HIDE); await page.wait_for_timeout(14000); await page.evaluate(HIDE)
            await page.screenshot(path=os.path.join(args.out, '3-plaza-street.png'), timeout=150000)
            await page.evaluate("() => { window.__game.game.debug.run('camera.pose', 240, 110, -185, 257, 0, -120); }")
            await page.evaluate(HIDE); await page.wait_for_timeout(12000); await page.evaluate(HIDE)
            await page.screenshot(path=os.path.join(args.out, '4-plaza-above.png'), timeout=150000); print('plaza')
            # 5) controls settings
            await page.evaluate("() => { const g = window.__game.game; g.debug.run('camera.pose'); g.mode = 'play'; g.pause(); g.ui.showSettings('controls'); }")
            await page.wait_for_timeout(2500)
            await page.screenshot(path=os.path.join(args.out, '5-controls.png'), timeout=150000); print('controls')
            print('console errors', len(errs)); [print('  ', e[:200]) for e in errs[:5]]
            await b.close()
    finally:
        srv.terminate()
asyncio.run(main())
