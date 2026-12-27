# python3 tools/shot-landing.py bake            saves src/hero/*.webp and og.jpg (run tools/hero.mjs --stills first)
# python3 tools/shot-landing.py shots [w h ...] screenshots of every scene and section into /tmp/land
# Needs the site served on port 5181 (npx vite --port 5181, or any static server: the page has no bare imports)
import sys, json, base64, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; OUT = pathlib.Path('/tmp/land'); OUT.mkdir(exist_ok=True)
URL = 'http://localhost:5181/'
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
SCENES = [0, .75, 1.4, 2.25, 3.2, 4.7, 5.75, 6.4, 7.5]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    if sys.argv[1] == 'bake':
        pg = b.new_page(viewport={'width': 1200, 'height': 1200}); pg.on('console', lambda m: print(m.text)); pg.on('pageerror', lambda e: print('ERR', e))
        pg.goto(URL + 'src/hero/bake.html'); pg.wait_for_function('window.ready'); pg.evaluate('ready')
        D = json.loads((OUT / 'starters.json').read_text())
        save = lambda f, u: (f.write_bytes(base64.b64decode(u.split(',')[1])), print(f.name, f.stat().st_size))
        for n in pg.evaluate('names'): save(ROOT / 'src/hero' / f'{n}.webp', pg.evaluate('([n,D])=>bake(n,D)', [n, D]))
        save(ROOT / 'src/hero/og.jpg', pg.evaluate('([n,D])=>bake(n,D,1)', ['rover-solid', D]))
    else:
        a = [int(x) for x in sys.argv[2:]] or [1280, 800, 390, 844]
        for w, h in zip(a[::2], a[1::2]):
            pg = b.new_page(viewport={'width': w, 'height': h}, device_scale_factor=1 if w > 700 else 2, has_touch=w < 700)
            pg.on('console', lambda m: print(w, m.type, m.text) if m.type in ('error', 'warning') else None); pg.on('pageerror', lambda e: print('ERR', e))
            pg.goto(URL); pg.add_style_tag(content='html{scroll-behavior:auto!important}'); pg.wait_for_timeout(4500)
            def shot(y, n): pg.evaluate(f'scrollTo(0,{y})'); pg.wait_for_timeout(2600); pg.screenshot(path=str(OUT / f'{w}-{n}.png'))
            for i, s in enumerate(SCENES): shot(s * h, f'film{i}')
            shot(3.2 * h, 'back4')
            for q in ['how', 'build', 'start', 'meet', 'files', 'limits']:
                pg.evaluate(f"document.querySelector('#{q}').scrollIntoView()"); pg.wait_for_timeout(3200); pg.screenshot(path=str(OUT / f'{w}-{q}.png'))
            pg.evaluate("document.querySelectorAll('img').forEach(i=>i.loading='eager')"); pg.wait_for_timeout(1200)
            print(w, 'scrollWidth', pg.evaluate('document.documentElement.scrollWidth')); pg.close()
    b.close()
