#!/usr/bin/env python3
"""Visual check: open the game, run debug actions per shot, save PNGs. Usage: shots.py URL OUTDIR 'name=act:args|act:args;name2=...'"""
import asyncio, sys, os
from playwright.async_api import async_playwright
async def main(url, out, spec):
    os.makedirs(out, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 1280, 'height': 720}, ignore_https_errors=True)
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(url); await pg.wait_for_function('window.__game && window.__game.ready', timeout=90000)
        await pg.wait_for_timeout(1500)
        for part in [s for s in spec.split(';') if s]:
            name, acts = part.split('=', 1)
            for a in [x for x in acts.split('|') if x]:
                if a.startswith('wait:'): await pg.wait_for_timeout(int(a[5:])); continue
                if a.startswith('js:'): await pg.evaluate(a[3:]); continue
                nm, _, args = a.partition(':')
                await pg.evaluate('([n,a]) => window.__game.debug.run(n, ...a)', [nm, [x for x in args.split(',') if x]])
            await pg.evaluate("document.querySelectorAll('.toast,#whatsnew').forEach(e=>e.remove())")
            await pg.wait_for_timeout(2500)
            await pg.screenshot(path=os.path.join(out, name + '.png'), timeout=120000); print('shot', name)
        print('errors', errs[:5])
        await b.close()
asyncio.run(main(sys.argv[1], sys.argv[2], sys.argv[3]))
