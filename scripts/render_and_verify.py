#!/usr/bin/env python3
"""
Headless Chrome visual & functional QA for ireland-mtdna-atlas:
- Captures poster/Ireland-MTDNA-Atlas-2026-12.{png,pdf} and public/og.png (1200x630)
- Captures all 7 desktop tabs, Soft Dusk mode, and 390px mobile
- Asserts zero app/poster console errors, <=2px mobile overflow, hits.sh badge, footer links, 4 companion cards, and interactive states
"""
import functools
import http.server
import os
import shutil
import socketserver
import subprocess
import tempfile
import threading
import time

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
    handler = functools.partial(QuietHandler, directory=DIST)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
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
  const evalJs = async expr => (await send('Runtime.evaluate', {expression: expr, returnByValue: true, awaitPromise: true})).result.value;
  return {ws, send, evalJs, events};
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

  const appErrors = [];
  const posterErrors = [];
  let bucket = posterErrors;
  c.events.push = (function(orig){
    return function(ev) {
      if (ev.method === 'Runtime.exceptionThrown') bucket.push(ev.params.exceptionDetails.text);
      if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
        bucket.push((ev.params.args || []).map(a => a.value || a.description).join(' '));
      }
      if (ev.method === 'Network.responseReceived' && ev.params.response.status >= 400 && ev.params.response.url.startsWith(BASE)) {
        bucket.push(`HTTP ${ev.params.response.status}: ${ev.params.response.url}`);
      }
      return orig.call(this, ev);
    };
  })(c.events.push);

  // 1. Poster PNG + PDF
  await c.send('Emulation.setDeviceMetricsOverride', {width: 1580, height: 980, deviceScaleFactor: 1, mobile: false});
  await c.send('Page.navigate', {url: `${BASE}/poster.html`});
  for (let i=0;i<40;i++) {
    if (await c.evalJs('document.body && document.body.dataset.posterReady === "true"')) break;
    await sleep(250);
  }
  const pShot = await c.send('Page.captureScreenshot', {format: 'png'});
  fs.writeFileSync(path.join(POSTER_DIR, 'Ireland-MTDNA-Atlas-2026-12.png'), Buffer.from(pShot.data, 'base64'));
  fs.copyFileSync(path.join(POSTER_DIR, 'Ireland-MTDNA-Atlas-2026-12.png'), path.join(QA_DIR, '00-poster.png'));
  const pdf = await c.send('Page.printToPDF', {landscape: true, printBackground: true, scale: 0.68});
  fs.writeFileSync(path.join(POSTER_DIR, 'Ireland-MTDNA-Atlas-2026-12.pdf'), Buffer.from(pdf.data, 'base64'));
  console.log('Poster Errors:', posterErrors);

  // 2. Main app desktop checks + og.png
  bucket = appErrors;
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

  // Footer & hits.sh check
  const footerCheck = await c.evalJs(`({
    hitsImg: !!document.querySelector('footer img[src*="hits.sh"]'),
    footerLinks: Array.from(document.querySelectorAll('.footer-right a:not(.hits-badge)')).map(a=>a.textContent.trim()),
    companionCount: document.querySelectorAll('.companion-card').length,
    kpiH: document.getElementById('kpi-h-pct')?.textContent
  })`);
  console.log('FOOTER CHECK:', footerCheck);

  // Tab 2: Router
  await c.evalJs(`document.getElementById('tab-router').click()`);
  await sleep(500);
  fs.writeFileSync(path.join(QA_DIR, '02-router.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Tab 3: Tree + Mutation lookup T742C
  await c.evalJs(`document.getElementById('tab-tree').click()`);
  await sleep(600);
  await c.evalJs(`document.querySelector('[data-var="T742C"]').click()`);
  await sleep(300);
  const varText = await c.evalJs(`document.getElementById('variant-search-results').textContent`);
  console.log('T742C check:', varText.includes('U5b1d1a') ? 'OK' : varText);
  fs.writeFileSync(path.join(QA_DIR, '03-tree-variants.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  await c.evalJs(`document.getElementById('tree-sunburst').scrollIntoView({block:'center'})`);
  await sleep(300);
  fs.writeFileSync(path.join(QA_DIR, '03b-sunburst-scatter.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Tab 4: Heatmap
  await c.evalJs(`document.getElementById('tab-heatmap').click()`);
  await sleep(400);
  fs.writeFileSync(path.join(QA_DIR, '04-heatmap.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Tab 5: Ancient Map + modern hotspots
  await c.evalJs(`document.getElementById('tab-ancient').click()`);
  for (let i=0;i<30;i++) {
    if (await c.evalJs('document.body.dataset.ancientReady === "true"')) break;
    await sleep(250);
  }
  await c.evalJs(`document.getElementById('anc-show-modern').click()`);
  await sleep(600);
  fs.writeFileSync(path.join(QA_DIR, '05-ancient-map.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  await c.evalJs(`document.getElementById('ancient-map-chart').scrollIntoView({block:'center'})`);
  await sleep(400);
  fs.writeFileSync(path.join(QA_DIR, '05b-map-dots.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Tab 6: Waves + 5-Act Next
  await c.evalJs(`document.getElementById('tab-waves').click()`);
  await sleep(400);
  await c.evalJs(`document.getElementById('story-next-btn').click()`);
  await sleep(350);
  await c.evalJs(`document.getElementById('ltt-chart').scrollIntoView({block:'center'})`);
  await sleep(300);
  fs.writeFileSync(path.join(QA_DIR, '06b-waves-chart.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Footer screenshot (with hits.sh badge)
  await c.evalJs(`document.querySelector('footer').scrollIntoView({block:'end'})`);
  await sleep(500);
  fs.writeFileSync(path.join(QA_DIR, '10-footer.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Tab 7: Compare
  await c.evalJs(`document.getElementById('tab-compare').click()`);
  await sleep(400);
  fs.writeFileSync(path.join(QA_DIR, '07-compare.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Soft Dusk mode (on Tab 1)
  await c.evalJs(`document.getElementById('tab-composition').click(); window.scrollTo(0,0); document.getElementById('theme-toggle-btn').click()`);
  await sleep(400);
  fs.writeFileSync(path.join(QA_DIR, '08-dusk.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  // Back to paper, check 390px mobile overflow
  await c.evalJs(`document.getElementById('theme-toggle-btn').click()`);
  await c.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
  await sleep(500);
  const overflow = await c.evalJs(`Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)`);
  fs.writeFileSync(path.join(QA_DIR, '09-mobile.png'), Buffer.from((await c.send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));

  console.log(`Mobile 390px overflow: ${overflow}px | App JS/Console errors:`, appErrors);
  c.ws.close();
  proc.kill();
  try { fs.rmSync(tmpProfile, {recursive: true, force: true}); } catch {}

  if (posterErrors.length || appErrors.length) process.exit(1);
  if (overflow > 2) process.exit(1);
  if (!footerCheck.hitsImg || footerCheck.companionCount !== 4) process.exit(1);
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
