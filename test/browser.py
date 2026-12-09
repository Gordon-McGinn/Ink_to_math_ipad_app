import asyncio, subprocess, sys, os, json, time
from playwright.async_api import async_playwright
ROOT = '/home/claude/mathpad'
NM = ROOT + '/node_modules'
MAP = {
 'https://cdn.jsdelivr.net/npm/katex@0.19.1/': NM + '/katex/',
 'https://cdn.jsdelivr.net/npm/mathjs@15.2.0/': NM + '/mathjs/',
 'https://cdn.jsdelivr.net/npm/nerdamer@2.1.0/': NM + '/nerdamer/',
}
def ctype(p):
    return {'js':'application/javascript','css':'text/css','woff2':'font/woff2','woff':'font/woff','ttf':'font/ttf'}.get(p.rsplit('.',1)[-1],'application/octet-stream')
async def route(r):
    u = r.request.url
    for pre, loc in MAP.items():
        if u.startswith(pre):
            path = loc + u[len(pre):].split('?')[0]
            if os.path.exists(path):
                return await r.fulfill(path=path, content_type=ctype(path))
            return await r.fulfill(status=404)
    if 'fonts.g' in u: return await r.abort()
    return await r.continue_()

async def main(mode):
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=ROOT + '/app', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width':1180,'height':820}, device_scale_factor=2, has_touch=True, color_scheme=os.environ.get('SCHEME','light'))
            page = await ctx.new_page()
            errs = []
            page.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type in ('error','warning') else None)
            page.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)))
            await page.route('**/*', route)
            await page.goto('http://localhost:8765/index.html')
            await page.wait_for_timeout(1500)
            await page.screenshot(path='/tmp/s1.png')
            info = await page.evaluate("() => ({preview: document.getElementById('preview').innerText.slice(0,80), result: document.getElementById('result').innerText.slice(0,300), acts: document.getElementById('acts').innerText, inline: Array.from(document.querySelectorAll('.iresult')).map(e=>e.innerText).join('|'), feat: document.getElementById('feat').innerText})")
            print(json.dumps(info, indent=1))
            if mode == 'more':
                # tap second line with touch -> needs pencil mode? use JS to set active via tap simulation
                await page.touchscreen.tap(150, 56 + 330 - 20)
                await page.wait_for_timeout(500)
                await page.screenshot(path='/tmp/s2.png')
                info = await page.evaluate("() => ({preview: document.getElementById('preview').innerText.slice(0,80), result: document.getElementById('result').innerText.slice(0,200)})")
                print('after tap:', json.dumps(info))
            print('\n'.join(errs[:20]))
            await b.close()
    finally:
        srv.terminate()
if __name__ == "__main__": asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else 'basic'))
