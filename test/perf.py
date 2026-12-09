import asyncio, sys, json
sys.path.insert(0, '/home/claude/mathpad/test')
from browser import *
ST = json.load(open('/tmp/strokes.json'))
async def run():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=ROOT + '/app', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width':1180,'height':820})).new_page(); await page.route('**/*', route)
        await page.goto('http://localhost:8765/index.html'); await page.wait_for_timeout(1200)
        r = await page.evaluate("""(st) => { const out = {}; for (const k of ['quad','sqrt']) { const t0 = performance.now(); const r = MathInk.recognize(st[k]); out[k] = [Math.round(performance.now()-t0) + 'ms', r.latex]; } 
           const t1 = performance.now(); MathInk.recognize(st.quad.concat([st.quad[0].map(p=>[p[0]+500,p[1]])])); out.incremental = Math.round(performance.now()-t1)+'ms'; return out; }""", ST)
        print(json.dumps(r))
        await b.close()
    srv.terminate()
asyncio.run(run())
