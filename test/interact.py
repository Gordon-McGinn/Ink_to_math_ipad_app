import asyncio, sys, json, math
sys.path.insert(0, '/home/claude/mathpad/test')
from browser import *
ST = json.load(open('/tmp/strokes.json'))

async def pen_stroke(cdp, pts):
    x, y = pts[0]
    await cdp.send('Input.dispatchMouseEvent', {'type': 'mousePressed', 'x': x, 'y': y, 'button': 'left', 'buttons': 1, 'clickCount': 1, 'pointerType': 'pen', 'force': 0.5})
    for (x, y) in pts[1:]:
        await cdp.send('Input.dispatchMouseEvent', {'type': 'mouseMoved', 'x': x, 'y': y, 'button': 'left', 'buttons': 1, 'pointerType': 'pen', 'force': 0.5})
    await cdp.send('Input.dispatchMouseEvent', {'type': 'mouseReleased', 'x': x, 'y': y, 'button': 'left', 'buttons': 0, 'clickCount': 1, 'pointerType': 'pen'})

async def run():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=ROOT + '/app', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1180, 'height': 820}, device_scale_factor=2, has_touch=True)
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)))
        await page.route('**/*', route)
        await page.goto('http://localhost:8765/index.html'); await page.wait_for_timeout(1200)
        cdp = await ctx.new_cdp_session(page)
        n0 = await page.evaluate("MathInk._debug().S.nb.strokes.length")
        # pen draws the quad line
        for s in ST['quad']:
            await pen_stroke(cdp, [(q[0], q[1] + 56) for q in s])
        await page.wait_for_timeout(500)
        st = await page.evaluate("({n: MathInk._debug().S.nb.strokes.length, pencilOnly: MathInk._debug().S.settings.pencilOnly, prev: document.querySelector('#preview annotation')?.textContent.replace(/\\\\htmlClass\\{[^}]*\\}/g,'')})")
        print('pen:', n0, '->', json.dumps(st))
        # scribble over the second sample line (fraction) to erase
        zz = [(90 + (i % 2) * 120 + i * 2, 56 + 300 + i * 4) for i in range(14)]
        await pen_stroke(cdp, zz)
        await page.wait_for_timeout(400)
        n2 = await page.evaluate("MathInk._debug().S.nb.strokes.length")
        print('after scribble:', n2, 'toast:', await page.evaluate("document.getElementById('toast').textContent"))
        # undo restores
        await page.click('#tUndo'); await page.wait_for_timeout(300)
        print('after undo:', await page.evaluate("MathInk._debug().S.nb.strokes.length"))
        # lasso the '5' of line 1 -> Fix symbol
        await page.click('#tLasso')
        loop = [(150 + 40 * math.cos(a / 8), 56 + 120 + 45 * math.sin(a / 8)) for a in range(0, 52)]
        await pen_stroke(cdp, loop); await page.wait_for_timeout(300)
        print('selected:', await page.evaluate("MathInk._debug().S.sel && MathInk._debug().S.sel.ids.size"), 'bar:', await page.evaluate("!document.getElementById('selbar').hidden"))
        await page.screenshot(path='/tmp/i1.png')
        await page.click('[data-sel=fix]'); await page.wait_for_timeout(300)
        print('fix pop:', (await page.evaluate("document.getElementById('pop').innerText"))[:60].replace('\n', ' '))
        await page.click('#pop .cands button:nth-child(2)'); await page.wait_for_timeout(500)
        print('after fix:', await page.evaluate("document.querySelector('#preview annotation')?.textContent.replace(/\\\\htmlClass\\{[^}]*\\}/g,'')"), 'samples:', await page.evaluate("MathInk.getSamples().length"))
        await page.screenshot(path='/tmp/i2.png')
        # finger tap in pencil-only mode selects line 2
        await page.click('#tPen')
        await page.touchscreen.tap(200, 56 + 300)
        await page.wait_for_timeout(400)
        print('tap ->', await page.evaluate("document.getElementById('paneWhere').textContent"), await page.evaluate("MathInk._debug().S.nb.strokes.length"))
        # reload: persistence
        await page.reload(); await page.wait_for_timeout(1200)
        print('after reload strokes:', await page.evaluate("MathInk._debug().S.nb.strokes.length"), 'pencilOnly:', await page.evaluate("MathInk._debug().S.settings.pencilOnly"))
        print('\n'.join(errs) or 'no errors')
        await b.close()
    srv.terminate()
asyncio.run(run())
