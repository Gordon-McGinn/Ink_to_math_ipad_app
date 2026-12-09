import asyncio, sys, json
sys.path.insert(0, '/home/claude/mathpad/test')
from browser import *
async def run():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=ROOT + '/app', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width':1180,'height':820}, device_scale_factor=2)).new_page(); await page.route('**/*', route)
        errs=[]; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto('http://localhost:8765/index.html'); await page.wait_for_timeout(1200)
        await page.click('#acts button:nth-child(2)'); await page.wait_for_timeout(500)
        await page.evaluate("document.getElementById('pane').scrollTop = 0")
        await page.screenshot(path='/tmp/g1.png')
        print('feat:', await page.evaluate("document.getElementById('feat').innerText"))
        await page.click('#bSimilar'); await page.wait_for_timeout(500)
        print('similar:', await page.evaluate("document.querySelector('#pQ annotation')?.textContent"), '|', await page.evaluate("document.getElementById('pTopics').innerText.replace(/\\n/g,' / ')"))
        await page.click('#tab-nb'); await page.click('#tSettings'); await page.wait_for_timeout(300)
        await page.screenshot(path='/tmp/g2.png')
        print(errs or 'no errors')
        await b.close()
    srv.terminate()
asyncio.run(run())
