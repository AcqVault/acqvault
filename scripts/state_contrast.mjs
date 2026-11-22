#!/usr/bin/env node
/* Interaction-state contrast check. Static screenshots never caught the hero's selected
   "Search" button going white-on-white, because that only happened while the mouse was
   over a neighbouring button. This drives real Chrome (no dependencies: Node's built-in
   WebSocket + the DevTools protocol) and, on each page at desktop and phone width:
     1. at rest: scrolls the page and checks every visible piece of text;
     2. hover:   moves the mouse onto every link/button/control and re-checks that control's group;
     3. focus:   presses Tab through the page and re-checks the focused control's group.
   Text is checked against what is actually painted under it (elementsFromPoint), so
   sliding pills, overlays and semi-transparent layers count.
   FAIL < 3:1 (unreadable/invisible). WARN < 4.5:1 for text under 18px (24px bold-ish).
   Needs the local server:  node --max-old-space-size=8192 .local/serve.js
   Run:  node scripts/state_contrast.mjs [--base http://localhost:4321] [--pages /,/library]
   Exit 1 on any FAIL. */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://localhost:4321');
const PAGES = arg('--pages', '/,/?q=sole%20source,/library,/study,/source-selection,/changes,/deviations,/rfo/part-15,/404.html').split(',');
const WIDTHS = arg('--widths', '1440,390').split(',').map(Number);
const DEBUG = arg('--debug', '');
const MAX_HOVER = Number(arg('--max-hover', 90)), MAX_TABS = Number(arg('--max-tabs', 45));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9300 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── in-page checker (stringified and injected) ──
function installAudit() {
  const parse = (s) => {
    const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const over = (top, bot) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + bot[i] * (1 - a)).concat(1); };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const path = (el) => { const out = []; for (let e = el, i = 0; e && e.nodeType === 1 && i < 3; e = e.parentElement, i++) out.unshift(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].slice(0, 2).map((c) => '.' + c).join('')); return out.join(' > '); };
  function bgAt(x, y, textEl) {
    const layers = [];
    for (const el of document.elementsFromPoint(x, y)) {
      if (el !== textEl && textEl.contains(el)) continue;           // icons/children above the text
      const s = getComputedStyle(el);
      if (s.visibility !== 'visible') continue;
      let op = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      if (op < 0.02) continue;                                          // invisible layers paint nothing
      let c = parse(s.backgroundColor);
      if ((!c || c[3] === 0) && /gradient/.test(s.backgroundImage)) {   // painted with a gradient: average its stops
        const stops = (s.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse).filter(Boolean);
        if (stops.length) c = [0, 1, 2, 3].map((i) => stops.reduce((a, q) => a + q[i], 0) / stops.length);
      }
      if (c && c[3] > 0) { c = [c[0], c[1], c[2], c[3] * op]; layers.push(c); if (c[3] >= 0.99) break; }
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return bg;
  }
  window.__audit = function (scope) {
    const root = scope || document.body, out = [];
    const pe = document.createElement('style'); pe.textContent = '*,*::before,*::after{pointer-events:auto!important}'; document.head.appendChild(pe);
    try {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.nodeValue.trim(); if (!t || t.length < 2) continue;
      const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible' || el.closest('[hidden],[aria-hidden="true"] svg,script,style,noscript,option')) continue;
      const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;
      const x = b.left + Math.min(b.width / 2, 12), y = b.top + b.height / 2;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const stack = document.elementsFromPoint(x, y), at = stack.indexOf(el);
      if (at < 0 || stack.slice(0, at).some((h) => !el.contains(h) && !h.contains(el) && parse(getComputedStyle(h).backgroundColor)?.[3] > 0.5)) continue; // covered by something opaque
      let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      if (op < 0.05) continue;
      const fill = cs.webkitTextFillColor && cs.webkitTextFillColor !== cs.color ? cs.webkitTextFillColor : cs.color;
      const fg0 = parse(fill); if (!fg0) continue;
      const bg = bgAt(x, y, el), fg = over([fg0[0], fg0[1], fg0[2], fg0[3] * op], bg);
      const cr = ratio(fg, bg), size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 600;
      const large = size >= 24 || (bold && size >= 18.66);
      if (cr < 3 || (!large && cr < 4.5)) out.push({ level: cr < 3 ? 'FAIL' : 'WARN', ratio: Math.round(cr * 100) / 100, text: t.slice(0, 48), where: path(el), size, fg: fill, bg: 'rgb(' + bg.slice(0, 3).map(Math.round).join(',') + ')' });
    }
    } finally { pe.remove(); }
    return out;
  };
  window.__probe = function (sel) {
    const el = document.querySelector(sel); if (!el) return 'no ' + sel;
    const n = [...el.childNodes].find((c) => c.nodeType === 3 && c.nodeValue.trim()); if (!n) return 'no text';
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
    const pe = document.createElement('style'); pe.textContent = '*,*::before,*::after{pointer-events:auto!important}'; document.head.appendChild(pe);
    const st = document.elementsFromPoint(b.left + Math.min(b.width / 2, 12), b.top + b.height / 2).slice(0, 5).map((e) => e.tagName + '.' + [...e.classList].slice(0, 2).join('.') + ' ' + getComputedStyle(e).backgroundColor);
    pe.remove();
    return getComputedStyle(el).color + ' over ' + st.join(' | ');
  };
  window.__targets = function (max) {
    const els = [...document.querySelectorAll('a[href],button,[role="button"],summary,input:not([type=hidden]),select,[role="tab"],label')]
      .filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && s.visibility === 'visible' && !e.closest('[hidden],[inert]'); });
    // one per distinct look: same class signature in the same group counts once
    const keyed = new Map();
    for (const e of els) { const k = (e.parentElement ? e.parentElement.className : '') + '|' + e.className + '|' + e.tagName; if (!keyed.has(k)) keyed.set(k, e); }
    const pick = [...keyed.values()].slice(0, max);
    pick.forEach((e, i) => e.setAttribute('data-sc-i', i));
    return pick.length;
  };
  window.__aim = function (i) {
    const e = document.querySelector('[data-sc-i="' + i + '"]'); if (!e) return null;
    e.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  window.__group = function (el) { return (el && (el.closest('[role="group"],.seg,nav,.mode-toggle,.filter-pill-row,.market-pill-row,form,fieldset,ul,ol,.bento-tile,section,footer') || el.parentElement)) || document.body; };
}

// ── DevTools plumbing ──
async function main() {
  const prof = mkdtempSync(join(tmpdir(), 'sc-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
  let pageWs;
  for (let i = 0; i < 50 && !pageWs; i++) {
    await sleep(200);
    try { const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); const p = list.find((t) => t.type === 'page'); if (p) pageWs = p.webSocketDebuggerUrl; } catch (e) {}
  }
  if (!pageWs) { chrome.kill(); throw new Error('Chrome did not start'); }
  const ws = new WebSocket(pageWs); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = new Map(), waiters = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { r, j } = pend.get(d.id); pend.delete(d.id); d.error ? j(new Error(d.error.message)) : r(d.result); } else if (d.method) waiters.filter((w) => w.m === d.method).forEach((w) => { waiters.splice(waiters.indexOf(w), 1); w.r(d.params); }); };
  const send = (method, params = {}) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params })); });
  const once = (m, ms = 20000) => Promise.race([new Promise((r) => waiters.push({ m, r })), sleep(ms)]);
  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description)); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');

  const findings = new Map();
  const add = (page, width, state, list) => list.forEach((f) => { const k = f.level + '|' + width + '|' + state.split(':')[0] + '|' + f.where + '|' + f.text; if (!findings.has(k)) findings.set(k, { page, width, state, ...f }); });

  for (const width of WIDTHS) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    for (const page of PAGES) {
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url: BASE + page }); await loaded; await sleep(1800);
      await evalJs('(' + installAudit.toString() + ')(); (function(){var s=document.createElement("style");s.textContent="html,body,*{scroll-behavior:auto!important}*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important;animation-duration:0s!important;animation-delay:0s!important}";document.head.appendChild(s);})(); 1');
      // 1. rest: walk the page a screen at a time
      const H = await evalJs('document.documentElement.scrollHeight');
      for (let y = 0; y < Math.min(H, 30000); y += 800) { await evalJs('scrollTo(0,' + y + ')'); await sleep(60); add(page, width, 'rest', await evalJs('__audit()')); }
      // 2. hover every distinct control
      const n = await evalJs('__targets(' + MAX_HOVER + ')');
      for (let i = 0; i < n; i++) {
        const pt = await evalJs('__aim(' + i + ')'); if (!pt) continue;
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y }); await sleep(90);
        add(page, width, 'hover:' + i, await evalJs('__audit(__group(document.querySelector(\'[data-sc-i="' + i + '"]\')))'));
        if (DEBUG) console.error('hover', i, await evalJs('document.querySelector(\'[data-sc-i="' + i + '"]\').textContent.trim().slice(0,20)'), '=>', await evalJs('__probe(' + JSON.stringify(DEBUG) + ')'));
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
      }
      // 3. keyboard focus
      await evalJs('scrollTo(0,0); document.activeElement && document.activeElement.blur(); 1');
      for (let i = 0; i < MAX_TABS; i++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await sleep(50);
        add(page, width, 'focus:' + i, await evalJs('(function(){var a=document.activeElement; if(!a||a===document.body) return []; a.scrollIntoView({block:"center"}); return __audit(__group(a));})()'));
      }
      process.stderr.write('.');
    }
  }
  ws.close(); chrome.kill(); try { rmSync(prof, { recursive: true, force: true }); } catch (e) {}

  const all = [...findings.values()];
  const fails = all.filter((f) => f.level === 'FAIL'), warns = all.filter((f) => f.level === 'WARN');
  const line = (f) => `  ${f.level} ${f.ratio}:1  ${f.width}px ${f.page} [${f.state.split(':')[0]}]  "${f.text}"  ${f.where}  (${f.fg} on ${f.bg}, ${f.size}px)`;
  console.log('\nInteraction-state contrast: ' + fails.length + ' FAIL, ' + warns.length + ' WARN');
  fails.forEach((f) => console.log(line(f)));
  if (process.argv.includes('--warn')) warns.forEach((f) => console.log(line(f)));
  else if (warns.length) console.log('  (' + warns.length + ' warnings: rerun with --warn to list)');
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
