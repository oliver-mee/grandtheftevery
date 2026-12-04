#!/usr/bin/env python3
"""Dev probe: boot the built game headless, run a JS snippet (async function body, gets g = window.__game.game), print JSON result + console."""
import asyncio, json, os, sys, argparse, subprocess, time, socket
from playwright.async_api import async_playwright
ap = argparse.ArgumentParser()
ap.add_argument('js'); ap.add_argument('--mode', default='webgl'); ap.add_argument('--preset', default='low'); ap.add_argument('--extra', default='notitle')
ap.add_argument('--shot', default=''); ap.add_argument('--timeout', type=int, default=180); ap.add_argument('--logs', type=int, default=40)
ap.add_argument('--url', default=None); ap.add_argument('--w', type=int, default=960); ap.add_argument('--h', type=int, default=540)
args = ap.parse_args()
FLAGS = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
def serve():
    port = 9000 + os.getpid() % 900
    root = os.path.join(os.path.dirname(__file__), '..', 'dist')
    p = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '-d', root], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); break
        except OSError: time.sleep(0.1)
    return p, 'http://127.0.0.1:%d/' % port
async def main():
    srv = None; base = args.url
    if not base: srv, base = serve()
    js = open(args.js).read() if os.path.exists(args.js) else args.js
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=FLAGS)
            ctx = await b.new_context(viewport={'width': args.w, 'height': args.h}, ignore_https_errors=True)
            page = await ctx.new_page(); logs = []
            page.on('console', lambda m: logs.append(m.type + ': ' + m.text))
            page.on('pageerror', lambda e: logs.append('pageerror: ' + str(e)))
            q = 'renderer=%s&preset=%s' % (args.mode, args.preset) + ('&' + args.extra if args.extra else '')
            t0 = time.time()
            await page.goto(base + ('&' if '?' in base else '?') + q, wait_until='load', timeout=60000)
            try:
                await page.wait_for_function('(window.__game && window.__game.ready) || window.__bootFailed', timeout=args.timeout * 1000)
            except Exception as e:
                print('BOOT TIMEOUT', e); [print('  ', l[:300]) for l in logs[-args.logs:]]; return
            print('boot %.1fs' % (time.time() - t0))
            res = await page.evaluate('async () => { const g = window.__game.game; ' + js + ' }')
            print('RESULT', json.dumps(res, indent=1)[:20000])
            if args.shot:
                await page.screenshot(path=args.shot, timeout=150000); print('shot', args.shot)
            errs = [l for l in logs if l.startswith('error') or l.startswith('pageerror')]
            print('ERRORS', len(errs)); [print('  ', l[:300]) for l in errs[:10]]
            [print('  log', l[:300]) for l in logs[-args.logs:]]
            await b.close()
    finally:
        if srv: srv.terminate()
asyncio.run(main())
