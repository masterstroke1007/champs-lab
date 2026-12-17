/* Champs Lab service worker.
   Upload this file once. After that only index.html needs to change: the new one is found, checked and offered by itself.
   Change SW only when this file itself changes. Children's progress is never stored or touched here. */
const SW = 1, NAME = 'champs-lab-app-v' + SW, PRE = 'champs-lab-app-v', SCOPE = self.registration.scope;
const APP = SCOPE + 'index.html', NEXT = SCOPE + '_next', PREV = SCOPE + '_prev', PEND = SCOPE + '_pending', BADV = SCOPE + '_bad', ROLL = SCOPE + '_rolled';
const FILES = ['manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'].map(f => SCOPE + f);
const html = t => new Response(t, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const ver = t => (/<meta name="app-version" content="([\w.-]{1,20})"/.exec(t) || [])[1] || '';
const sha = async t => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))));
/* a complete, unchanged Champs Lab page: right name, right end, and its script matches its own seal */
async function good(t) { const m = /<script>([\s\S]*?)<\/script>/.exec(t), s = /script-src 'self' 'sha256-([^']+)'/.exec(t); return !!(m && s && ver(t) && t.includes('<title>Champs Lab</title>') && /<\/html>\s*$/.test(t) && await sha(m[1].replace(/\r\n?/g, '\n')) === s[1]); }
async function fresh() { const r = await fetch(APP + '?v=' + Date.now(), { cache: 'no-store' }); if (!r.ok || r.redirected) throw Error('fetch'); return r.text(); }
const text = async (c, k) => { const r = await c.match(k); return r ? r.text() : null; };
const extras = c => Promise.allSettled(FILES.map(async f => { const r = await fetch(f, { cache: 'reload' }); if (r.ok && !r.redirected) await c.put(f, r); }));

self.addEventListener('install', e => e.waitUntil((async () => {
  const first = !(await caches.keys()).some(k => k.startsWith(PRE)), t = await fresh();
  if (!await good(t)) throw Error('index.html is incomplete or was edited');
  const c = await caches.open(NAME); await c.put(APP, html(t)); await extras(c);
  if (first) await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) { if (k === NAME) continue; if (k.startsWith(PRE)) { await caches.delete(k); continue; }
    /* caches of the older Champs Lab worker: only if every file in them is ours. Other apps on this site are left alone. */
    const q = await (await caches.open(k)).keys(); if (q.length && q.every(r => r.url.startsWith(SCOPE) || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(r.url)) && q.some(r => r.url.startsWith(SCOPE))) await caches.delete(k); }
  await self.clients.claim();
})()));

/* a new version must report that it opened; after two silent tries the last good one comes back */
async function app() {
  const c = await caches.open(NAME), p = await text(c, PEND);
  if (p !== null) { if (+p >= 2) { const old = await text(c, PREV), cur = await text(c, APP); if (old) { await c.put(BADV, new Response(await sha(cur || ''))); await c.put(APP, html(old)); await c.put(ROLL, new Response('1')); } await c.delete(PEND); } else await c.put(PEND, new Response(String(+p + 1))); }
  const r = await c.match(APP); if (r) return r;
  try { const t = await fresh(); if (await good(t)) await c.put(APP, html(t)); return html(t); }
  catch { return html('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Champs Lab</title><p style="font:18px system-ui;padding:24px">Internet नहीं है और app की files फ़ोन में नहीं मिलीं। Internet चालू करके दोबारा खोलें। बच्चों का progress सुरक्षित है।</p>'); }
}
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || !r.url.startsWith(SCOPE) || u.searchParams.has('ping')) return;
  const path = u.origin + u.pathname;
  if (r.mode === 'navigate') { if (path === SCOPE || path === APP) e.respondWith(app()); return; }
  if (FILES.includes(path)) e.respondWith((async () => { const c = await caches.open(NAME), h = await c.match(path); if (h) return h; const n = await fetch(r); if (n.ok) await c.put(path, n.clone()); return n; })());
});

const JOB = {
  async CHECK(c) { const t = await fresh(); if (!await good(t)) return { type: 'BAD' }; if (t === await text(c, APP)) { await c.delete(NEXT); return { type: 'SAME' }; } if (await sha(t) === await text(c, BADV)) return { type: 'BAD' }; await c.put(NEXT, html(t)); return { type: 'UPDATE', version: ver(t) }; },
  async APPLY(c) { const n = await text(c, NEXT); if (!n || !await good(n)) return { type: 'FAIL' }; const cur = await text(c, APP); if (cur) await c.put(PREV, html(cur)); await c.put(PEND, new Response('0')); await c.put(APP, html(n)); await c.delete(NEXT); await extras(c); return { type: 'APPLIED', version: ver(n) }; },
  async BOOTOK(c) { const rolled = !!await c.match(ROLL); await c.delete(PEND); await c.delete(ROLL); return { type: 'OK', rolled }; },
  async STATUS(c) { const t = await text(c, APP), missing = []; if (!t || !await good(t)) missing.push('index.html'); for (const f of FILES) if (!await c.match(f)) missing.push(f.slice(SCOPE.length)); return { type: 'STATUS', sw: SW, version: t ? ver(t) : '', ready: !missing.length, missing }; },
  async REPAIR(c) { const t = await fresh(); if (!await good(t)) return { type: 'FAIL' }; await c.put(APP, html(t)); for (const k of [NEXT, PEND, BADV, ROLL]) await c.delete(k); await extras(c); return { type: 'REPAIRED', version: ver(t) }; }
};
self.addEventListener('message', e => {
  const k = e.data && e.data.type, port = e.ports && e.ports[0]; if (k === 'SKIP') return void self.skipWaiting(); if (!port || !Object.hasOwn(JOB, k)) return;
  e.waitUntil(caches.open(NAME).then(JOB[k]).catch(() => ({ type: 'FAIL' })).then(r => port.postMessage(r)));
});
