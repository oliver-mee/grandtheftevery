import asyncio, sys
from playwright.async_api import async_playwright
async def main(url, out):
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720}, ignore_https_errors=True)
        await pg.goto(url); await pg.wait_for_function('window.__game && window.__game.ready', timeout=90000)
        await pg.evaluate("window.__game.game.state.world.time=17.6; document.getElementById('whatsnew') && (document.getElementById('whatsnew').style.opacity=1)")
        await pg.wait_for_timeout(3000); await pg.screenshot(path=out); await b.close()
asyncio.run(main(sys.argv[1], sys.argv[2]))
