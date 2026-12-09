import asyncio, sys, json, math
sys.path.insert(0, '/home/claude/mathpad/test')
from browser import *
ST = json.load(open('/tmp/strokes.json'))

async def draw(page, strokes, ox=0, oy=0):
    for s in strokes:
        await page.mouse.move(s[0][0] + ox, s[0][1] + oy); await page.mouse.down()
        for p in s[1:]: await page.mouse.move(p[0] + ox, p[1] + oy, steps=1)
        await page.mouse.up()

async def state(page):
    return await page.evaluate("""() => ({preview: document.getElementById('preview').querySelector('annotation')?.textContent,
      err: document.getElementById('perr').hidden ? '' : document.getElementById('perr').textContent,
      answer: document.querySelector('#result:not([hidden]) .answer annotation')?.textContent,
      acts: document.getElementById('acts').innerText.replace(/\\n/g,' | '),
      inline: Array.from(document.querySelectorAll('.iresult annotation')).map(e=>e.textContent)})""")

async def run():
    W, H = int(os.environ.get('W', 1180)), int(os.environ.get('H', 820))
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=ROOT + '/app', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, has_touch=True, color_scheme=os.environ.get('SCHEME', 'light'))
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)))
        page.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        await page.route('**/*', route)
        await page.goto('http://localhost:8765/index.html'); await page.wait_for_timeout(1200)
        t0 = time.time(); await draw(page, ST['quad'], 0, 56); await page.wait_for_timeout(600)
        print('quad', round(time.time() - t0, 1), 's', json.dumps(await state(page)))
        await draw(page, ST['sqrt'], 0, 56); await page.wait_for_timeout(600)
        print('sqrt', json.dumps(await state(page)))
        await page.screenshot(path='/tmp/f1.png')
        await page.click('#bInk2Math'); await page.wait_for_timeout(400)
        print('typed items:', await page.evaluate("document.querySelectorAll('.tmath').length"))
        await page.screenshot(path='/tmp/f1b.png')
        await page.click('#tUndo'); await page.wait_for_timeout(400)
        print('after undo typed:', await page.evaluate("document.querySelectorAll('.tmath').length"))
        el = await page.query_selector('#preview [class*="sid-"]')
        if el: await el.click(); await page.wait_for_timeout(300)
        print('popover:', await page.evaluate("!document.getElementById('pop').hidden"), (await page.evaluate("document.getElementById('pop').innerText"))[:70].replace('\n', ' '))
        await page.screenshot(path='/tmp/f2.png')
        await page.keyboard.press('Escape')
        await page.click('#tab-pr'); await page.wait_for_timeout(600)
        print('practice problem:', await page.evaluate("document.querySelector('#pQ annotation')?.textContent"))
        box = await page.query_selector('#cvPadLive'); bb = await box.bounding_box()
        await draw(page, ST['ans'], bb['x'], bb['y']); await page.wait_for_timeout(400)
        print('reads as:', await page.evaluate("document.querySelector('#pRead annotation')?.textContent"))
        await page.click('#pCheck'); await page.wait_for_timeout(300)
        print('feedback:', (await page.evaluate("document.getElementById('pFb').innerText"))[:140].replace('\n', ' '))
        await page.screenshot(path='/tmp/f4.png')
        await page.click('#tab-tr'); await page.wait_for_timeout(500)
        await page.click('#trQuick'); await page.wait_for_timeout(300)
        tb = await (await page.query_selector('#cvTrLive')).bounding_box()
        cx, cy = tb['x'] + tb['width'] / 2, tb['y'] + tb['height'] / 2
        zero = [[cx + 50 * math.cos(a / 10 - 1.57), cy + 80 * math.sin(a / 10 - 1.57)] for a in range(0, 66)]
        await draw(page, [zero]); await page.wait_for_timeout(1400)
        print('train:', await page.evaluate("document.getElementById('trTitle').textContent + ' / ' + document.getElementById('trRead').textContent + ' / samples ' + MathInk.getSamples().length"))
        await page.screenshot(path='/tmp/f5.png')
        await page.click('#tab-nb'); await page.wait_for_timeout(300)
        await page.click('#tSettings'); await page.wait_for_timeout(300)
        await page.screenshot(path='/tmp/f6.png')
        print('\n'.join(errs[:10]) or 'no errors')
        await b.close()
    srv.terminate()

asyncio.run(run())
