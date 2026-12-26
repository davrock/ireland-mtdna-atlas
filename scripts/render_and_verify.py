#!/usr/bin/env python3
"""
Headless Chrome visual & functional QA for ireland-mtdna-atlas:
- Captures poster/Ireland-MTDNA-Atlas-2026-12.{png,pdf} (2x crisp PNG) and public/og.png (1200x630)
- Captures all 7 desktop tabs, Soft Dusk mode, static /clade/ pages, and 390px mobile
- Asserts zero app/poster/static console/JS/HTTP errors, <=2px mobile overflow across all 7 tabs & clade pages,
  hits.sh badge, 4 companion cards, universal search keyboard/mutation nav, ?clade=&via= propagation,
  Router 1.0x carriers + View in Tree, Ancient co-burials, MRCA timeline, and static clade pages.
"""
import functools
import http.server
import os
import shutil
import socketserver
import subprocess
import tempfile
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
POSTER_DIR = os.path.join(ROOT, "poster")
QA_DIR = "/tmp/ireland-mtdna-verify"
os.makedirs(POSTER_DIR, exist_ok=True)
os.makedirs(QA_DIR, exist_ok=True)


def find_chrome() -> str:
    for cand in ("google-chrome", "chromium", "chromium-browser"):
        p = shutil.which(cand)
        if p:
            return p
    raise RuntimeError("No Chromium/Chrome binary found on PATH")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    class ReusableTCPServer(socketserver.TCPServer):
        allow_reuse_address = True

    handler = functools.partial(QuietHandler, directory=DIST)
    httpd = ReusableTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def run_node_cdp(port: int, chrome: str):
    js = r"""
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME_BIN;
const PORT = process.env.SITE_PORT;
const QA_DIR = process.env.QA_DIR;
const POSTER_DIR = process.env.POSTER_DIR;
const PUBLIC_DIR = process.env.PUBLIC_DIR;
const BASE = `http://127.0.0.1:${PORT}`;
const CDP_PORT = 19229;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const fetchJson = url => new Promise((res, rej) => {
  http.get(url, r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>res(JSON.parse(d))); }).on('error', rej);
});

async function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const {res, rej} = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) events.push(msg);
  };
  const send = (method, params={}) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, {res, rej});
    ws.send(JSON.stringify({id: mid, method, params}));
  });
  const evalJs = async expr => {
    const r = await send('Runtime.evaluate', {expression: expr, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'Eval exception');
    return r.result ? r.result.value : undefined;
  };
  const key = async (keyName, code, vk) => {
    await send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: keyName, code: code || keyName, windowsVirtualKeyCode: vk || 0});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: keyName, code: code || keyName, windowsVirtualKeyCode: vk || 0});
  };
  return {ws, send, evalJs, key, events};
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const tmpProfile = fs.mkdtempSync('/tmp/ie-mt-chrome-');
  const proc = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${tmpProfile}`,
    '--window-size=1440,900', 'about:blank'
  ], { stdio: 'ignore' });

  let ok = false;
  for (let i=0;i<30;i++) {
    try { await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/version`); ok = true; break; } catch { await sleep(200); }
  }
  if (!ok) throw new Error('Chrome failed to start');

  const targets = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const page = targets.find(t => t.type === 'page');
  const c = await cdpClient(page.webSocketDebuggerUrl);
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');

  let currentErrors = [];
  c.events.push = (function(orig){
    return function(ev) {
      if (ev.method === 'Runtime.exceptionThrown') currentErrors.push(ev.params.exceptionDetails.text);
      if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
        currentErrors.push((ev.params.args || []).map(a => a.value || a.description).join(' '));
      }
      if (ev.method === 'Network.responseReceived' && ev.params.response.status >= 400 && ev.params.response.url.startsWith(BASE)) {
        currentErrors.push(`HTTP ${ev.params.response.status}: ${ev.params.response.url}`);
      }
      return orig.call(this, ev);
    };
  })(c.events.push);

  try {
    // 1. Poster PNG (2x) + PDF
    const posterErrors = currentErrors = [];
    await c.send('Emulation.setDeviceMetricsOverride', {width: 1580, height: 1020, deviceScaleFactor: 2, mobile: false});
    await c.send('Page.navigate', {url: `${BASE}/poster.html`});
    for (let i=0;i<40;i++) {
      if (await c.evalJs('document.body && document.body.dataset.posterReady === "true"')) break;
      await sleep(250);
    }
    await sleep(300);
    const pShot = await c.send('Page.captureScreenshot', {format: 'png'});
    fs.writeFileSync(path.join(POSTER_DIR, 'Ireland-MTDNA-Atlas-2026-12.png'), Buffer.from(pShot.data, 'base64'));
    fs.copyFileSync(path.join(POSTER_DIR, 'Ireland-MTDNA-Atlas-2026-12.png'), path.join(QA_DIR, '00-poster.png'));
    const pdf = await c.send('Page.printToPDF', {landscape: true, printBackground: true, scale: 0.68});
    fs.writeFileSync(path.join(POSTER_DIR, 'Ireland-MTDNA-Atlas-2026-12.pdf'), Buffer.from(pdf.data, 'base64'));
    console.log('Poster Errors:', posterErrors);
    assert(posterErrors.length === 0, `Poster errors: ${posterErrors.join('; ')}`);

    // 2. Main app desktop checks + og.png
    const appErrors = currentErrors = [];
    await c.send('Emulation.setDeviceMetricsOverride', {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
    await c.send('Page.navigate', {url: `${BASE}/`});
    for (let i=0;i<40;i++) {
      if (await c.evalJs('document.body && document.body.dataset.atlasReady === "true"')) break;
      await sleep(250);
    }
    await sleep(600);
    const ogShot = await c.send('Page.captureScreenshot', {format: 'png', clip: {x: 0, y: 0, width: 1200, height: 630, scale: 1}});
    fs.writeFileSync(path.join(PUBLIC_DIR, 'og.png'), Buffer.from(ogShot.data, 'base64'));
    fs.writeFileSync(path.join(QA_DIR, '01-composition.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    const structureCheck = await c.evalJs(`({
      hitsImg: !!document.querySelector('footer img[src*="hits.sh/davrock.github.io/ireland-mtdna-atlas.svg"]'),
      footerLinks: Array.from(document.querySelectorAll('.footer-right a:not(.hits-badge)')).map(a=>a.textContent.trim()),
      companionCount: document.querySelectorAll('.companion-card').length,
      kpiH: document.getElementById('kpi-h-pct')?.textContent,
      hasKbdHint: !!document.querySelector('.search-input-wrap > .search-kbd-hint kbd'),
    })`);
    console.log('STRUCTURE CHECK:', structureCheck);
    assert(structureCheck.hitsImg, 'Missing hits.sh badge');
    assert(structureCheck.companionCount === 4, `Expected 4 companion cards, got ${structureCheck.companionCount}`);
    assert(structureCheck.hasKbdHint, 'Missing .search-input-wrap > .search-kbd-hint');

    // Universal Search 2.0: mutation hit + ArrowDown + Enter + ?clade=&via= propagation
    await c.evalJs(`(() => {
      const i = document.getElementById('atlas-lookup-input');
      i.focus();
      i.value = 'T742C';
      i.dispatchEvent(new Event('input', {bubbles: true}));
    })()`);
    await sleep(250);
    const dropdownChk = await c.evalJs(`({
      visible: !document.getElementById('usearch-listbox').hidden,
      hasGroupCat: document.querySelectorAll('.usearch-cat').length > 0,
      hasVarHit: !!document.querySelector('.usearch-opt[data-kind="variant"][data-val="U5b1d1a"]'),
      hasFoot: !!document.querySelector('.usearch-foot'),
    })`);
    assert(dropdownChk.visible && dropdownChk.hasGroupCat && dropdownChk.hasVarHit && dropdownChk.hasFoot, `Universal search dropdown failed: ${JSON.stringify(dropdownChk)}`);
    await c.key('ArrowDown', 'ArrowDown', 40);
    await sleep(150);
    const selectedId = await c.evalJs(`document.getElementById('atlas-lookup-input').getAttribute('aria-activedescendant')`);
    assert(selectedId && await c.evalJs(`document.getElementById('${selectedId}')?.getAttribute('aria-selected') === 'true'`), 'ArrowDown aria-selected failed');
    await c.key('Enter', 'Enter', 13);
    await sleep(350);
    const cardChk = await c.evalJs(`({
      cardOpen: !document.getElementById('atlas-lookup-results').hidden,
      title: document.getElementById('cc-title')?.textContent || '',
      hasBurials: (document.querySelector('#atlas-lookup-results')?.innerText || '').includes('Closest ancient burials'),
      tierHref: document.querySelector('.tier-crumbs a.tier-link')?.getAttribute('href') || '',
    })`);
    assert(cardChk.cardOpen && cardChk.title.includes('U5b1d1a'), `Enter on mutation hit failed: ${JSON.stringify(cardChk)}`);
    assert(cardChk.tierHref.includes('clade=U5b1d1a') && cardChk.tierHref.includes('via='), `Sibling tier-link missing ?clade=&via=: ${JSON.stringify(cardChk)}`);
    await c.evalJs(`document.querySelector('[data-cc="close"]')?.click()`);
    await sleep(150);

    // Check nearest-ancestor-first via order for U5b1d1a5
    await c.evalJs(`document.querySelector('.example-chip[data-try="U5b1d1a5"]')?.click()`);
    await sleep(250);
    const u5Href = await c.evalJs(`document.querySelector('.tier-crumbs a.tier-link')?.getAttribute('href') || ''`);
    assert(u5Href.includes('clade=U5b1d1a5') && u5Href.includes('via=U5b1d1a%2CU5b1d1'), `via not nearest-ancestor-first: ${u5Href}`);
    await c.evalJs(`document.querySelector('[data-cc="close"]')?.click()`);

    // Tab 2: Router (1.0x carriers + Reliability + Enrichment + View in Tree)
    await c.evalJs(`document.getElementById('tab-router').click()`);
    await sleep(450);
    const routerText = await c.evalJs(`document.getElementById('router-result')?.innerText || ''`);
    assert(routerText.includes('Est. Living in IE (1.0×)') && routerText.includes('Coding vs. HVR Reliability') && routerText.includes('IE vs. Global Enrichment'), `Router missing 1.0x/reliability/enrichment: ${routerText.slice(0, 300)}`);
    assert(await c.evalJs(`!!document.getElementById('rt-tree-btn')`), 'Router missing View in Tree button');
    fs.writeFileSync(path.join(QA_DIR, '02-router.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    // Tab 3: Tree + Mutation lookup T742C & A263G!
    await c.evalJs(`document.getElementById('tab-tree').click()`);
    await sleep(550);
    await c.evalJs(`document.querySelector('[data-var="T742C"]').click()`);
    await sleep(250);
    const varText = await c.evalJs(`document.getElementById('variant-search-results').innerText`);
    assert(varText.includes('U5b1d1a') && varText.includes('Clade page') && varText.includes('Compare MRCA'), `T742C lookup failed: ${varText}`);
    await c.evalJs(`(() => { const i = document.getElementById('variant-search-input'); i.value = 'T152C!'; i.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await sleep(200);
    const bangText = await c.evalJs(`document.getElementById('variant-search-results').innerText`);
    assert(bangText.includes('Back-mutation'), `T152C! back-mutation badge missing: ${bangText}`);
    fs.writeFileSync(path.join(QA_DIR, '03-tree-variants.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    await c.evalJs(`document.getElementById('tree-sunburst').scrollIntoView({block:'center'})`);
    await sleep(250);
    fs.writeFileSync(path.join(QA_DIR, '03b-sunburst-scatter.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    // Tab 4: Heatmap + active row highlight
    await c.evalJs(`document.getElementById('tab-heatmap').click()`);
    await sleep(350);
    assert(await c.evalJs(`document.querySelectorAll('#heatmap-chart .heatmap-table tr').length >= 10`), 'Heatmap rows missing');
    fs.writeFileSync(path.join(QA_DIR, '04-heatmap.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    // Tab 5: Ancient Map + modern hotspots + co-burial chip + deep links + filters
    await c.evalJs(`document.getElementById('tab-ancient').click()`);
    for (let i=0;i<30;i++) {
      if (await c.evalJs('document.body.dataset.ancientReady === "true"')) break;
      await sleep(250);
    }
    await sleep(300);
    const ancChk = await c.evalJs(`({
      hasDeepLinks: !!document.querySelector('#anc-detail .anc-deep-links'),
      hasCopyLink: !!document.getElementById('anc-copy-btn'),
      coburialCount: document.querySelectorAll('#anc-detail .anc-coburial-chip').length,
    })`);
    assert(ancChk.hasDeepLinks && ancChk.hasCopyLink, `Ancient detail deep-links/copy missing: ${JSON.stringify(ancChk)}`);
    if (ancChk.coburialCount > 0) {
      const beforeH = await c.evalJs(`document.querySelector('#anc-detail h3')?.textContent || ''`);
      await c.evalJs(`document.querySelector('#anc-detail .anc-coburial-chip')?.click()`);
      await sleep(250);
      const afterH = await c.evalJs(`document.querySelector('#anc-detail h3')?.textContent || ''`);
      assert(afterH !== beforeH, 'Co-burial chip click did not update #anc-detail');
    }
    await c.evalJs(`document.getElementById('anc-show-modern').click()`);
    await sleep(450);
    fs.writeFileSync(path.join(QA_DIR, '05-ancient-map.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    await c.evalJs(`document.getElementById('ancient-map-chart').scrollIntoView({block:'center'})`);
    await sleep(350);
    fs.writeFileSync(path.join(QA_DIR, '05b-map-dots.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    // Tab 6: Waves + 5-Act Next
    await c.evalJs(`document.getElementById('tab-waves').click()`);
    await sleep(350);
    await c.evalJs(`document.getElementById('story-next-btn').click()`);
    await sleep(300);
    assert(await c.evalJs(`!document.getElementById('story-spotlight').hidden`), '5-Act spotlight did not open');
    await c.evalJs(`document.getElementById('ltt-chart').scrollIntoView({block:'center'})`);
    await sleep(250);
    fs.writeFileSync(path.join(QA_DIR, '06b-waves-chart.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    // Tab 7: Compare (MRCA timeline, step buttons, clade page link) + Footer
    await c.evalJs(`document.getElementById('tab-compare').click(); window.scrollTo(0, 0);`);
    await sleep(350);
    const mrcaChk = await c.evalJs(`({
      hasTimeline: !!document.querySelector('.mrca-timeline'),
      stepBtns: document.querySelectorAll('.mrca-step-btn').length,
      hasCladePageLink: !!document.querySelector('.mrca-links a[href*="./clade/"]'),
    })`);
    assert(mrcaChk.hasTimeline && mrcaChk.stepBtns > 0 && mrcaChk.hasCladePageLink, `MRCA upgrades missing: ${JSON.stringify(mrcaChk)}`);
    fs.writeFileSync(path.join(QA_DIR, '07-compare.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    await c.evalJs(`document.querySelector('footer').scrollIntoView({block:'end'})`);
    await sleep(300);
    fs.writeFileSync(path.join(QA_DIR, '10-footer.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

    // Soft Dusk mode across views
    await c.evalJs(`window.scrollTo(0,0); document.getElementById('theme-toggle-btn').click()`);
    for (const [tid, shotName] of [['tab-composition', '08-dusk.png'], ['tab-router', '08b-router-dusk.png'], ['tab-ancient', '08c-ancient-dusk.png'], ['tab-compare', '08d-compare-dusk.png']]) {
      await c.evalJs(`document.getElementById('${tid}').click()`);
      await sleep(350);
      fs.writeFileSync(path.join(QA_DIR, shotName), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    }

    // Back to paper, check 390px mobile overflow across ALL 7 tabs
    await c.evalJs(`document.getElementById('theme-toggle-btn').click()`);
    await c.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    await sleep(400);
    const allTabs = ['tab-composition', 'tab-router', 'tab-tree', 'tab-heatmap', 'tab-ancient', 'tab-waves', 'tab-compare'];
    for (const tid of allTabs) {
      await c.evalJs(`document.getElementById('${tid}').click()`);
      await sleep(400);
      const ov = await c.evalJs(`Math.max(0, document.documentElement.scrollWidth - window.innerWidth)`);
      console.log(`Mobile 390px ${tid} overflow: ${ov}px`);
      assert(ov <= 2, `Mobile 390px overflow too large on ${tid}: ${ov}px`);
      if (tid === 'tab-composition') fs.writeFileSync(path.join(QA_DIR, '09-mobile.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
      if (tid === 'tab-router') fs.writeFileSync(path.join(QA_DIR, '09b-mobile-router.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
      if (tid === 'tab-compare') fs.writeFileSync(path.join(QA_DIR, '09c-mobile-compare.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    }

    console.log('App JS/Console/HTTP errors:', appErrors);
    assert(appErrors.length === 0, `App errors: ${appErrors.join('; ')}`);

    // 3. Static /clade/ A-Z Directory & /clade/H/ & /clade/U5b1d1a5/ page checks
    for (const [route, label] of [['/clade/', 'clade-dir'], ['/clade/H/', 'clade-H'], ['/clade/U5b1d1a5/', 'clade-U5b1d1a5']]) {
      const staticErrors = currentErrors = [];
      await c.send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
      await c.send('Page.navigate', {url: `${BASE}${route}`});
      for (let i=0;i<30;i++) {
        if (await c.evalJs(`document.readyState === 'complete'`)) break;
        await sleep(150);
      }
      await sleep(250);
      if (route === '/clade/') {
        assert(await c.evalJs(`document.querySelectorAll('#tb tr').length >= 300`), 'Directory table rows missing');
      } else {
        const pageChk = await c.evalJs(`({
          hasJsonLd: !!document.querySelector('script[type="application/ld+json"]'),
          text: document.body.innerText,
          hasChipWarn: document.querySelectorAll('.chip-warn').length > 0,
        })`);
        assert(pageChk.hasJsonLd, `Missing DefinedTerm JSON-LD on ${route}`);
        assert(pageChk.text.includes('Est. Living IE (1.0× pop.)') || pageChk.text.includes('1.0×'), `Missing 1.0x KPI on ${route}`);
        assert(pageChk.text.includes('Closest Ancient Burials'), `Missing Closest Ancient Burials on ${route}`);
        if (route === '/clade/H/') assert(pageChk.hasChipWarn, 'Expected .chip-warn on /clade/H/');
      }
      // Dusk toggle check
      await c.evalJs(`document.getElementById('theme-btn')?.click()`);
      await sleep(150);
      assert(await c.evalJs(`document.documentElement.getAttribute('data-theme') === 'dusk'`), `Dusk toggle failed on ${route}`);
      if (route !== '/clade/U5b1d1a5/') {
        fs.writeFileSync(path.join(QA_DIR, `11-${label}-dusk.png`), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
      }
      await c.evalJs(`document.getElementById('theme-btn')?.click()`);
      // Mobile 390px check
      await c.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
      await sleep(250);
      const cov = await c.evalJs(`Math.max(0, document.documentElement.scrollWidth - window.innerWidth)`);
      console.log(`Static ${route} mobile 390px overflow: ${cov}px | Errors:`, staticErrors);
      assert(cov <= 2, `Static ${route} mobile 390px overflow: ${cov}px`);
      assert(staticErrors.length === 0, `Static ${route} errors: ${staticErrors.join('; ')}`);
    }
  } finally {
    try { c.ws.close(); } catch {}
    try { proc.kill(); } catch {}
    try { fs.rmSync(tmpProfile, {recursive: true, force: true}); } catch {}
  }
}
main().catch(e => { console.error(e); process.exit(1); });
"""
    env = os.environ.copy()
    env.update({
        "CHROME_BIN": chrome,
        "SITE_PORT": str(port),
        "QA_DIR": QA_DIR,
        "POSTER_DIR": POSTER_DIR,
        "PUBLIC_DIR": os.path.join(ROOT, "public"),
    })
    with tempfile.NamedTemporaryFile("w", suffix=".cjs", delete=False) as tf:
        tf.write(js)
        script_path = tf.name
    try:
        res = subprocess.run(["node", script_path], env=env, text=True)
        if res.returncode != 0:
            raise SystemExit(res.returncode)
    finally:
        os.unlink(script_path)


def main():
    chrome = find_chrome()
    httpd, port = start_server()
    try:
        run_node_cdp(port, chrome)
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
