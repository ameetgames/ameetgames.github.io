/* Decrypts this site's files in the browser after the password has been entered. */
const STATIC = new Set(['/sw.js', '/robots.txt']);
let keyP = null, manP = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'reset') { keyP = null; manP = null; } });

function loadKey() {
  return new Promise(res => {
    const r = indexedDB.open('vault-key', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onerror = () => res(null);
    r.onsuccess = () => {
      try { const q = r.result.transaction('k', 'readonly').objectStore('k').get('key'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }
      catch (e) { res(null); }
    };
  });
}
async function getKey() {
  if (!keyP) keyP = loadKey();
  const k = await keyP;
  if (!k) keyP = null;
  return k;
}
async function openBlob(key, buf) {
  const b = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12));
}
function getManifest(key) {
  if (!manP) {
    manP = (async () => {
      const r = await fetch('/vault/0.bin', { cache: 'no-cache' });
      if (!r.ok) throw new Error('manifest');
      return JSON.parse(new TextDecoder().decode(await openBlob(key, await r.arrayBuffer())));
    })().catch(e => { manP = null; throw e; });
  }
  return manP;
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  if (u.pathname.startsWith('/vault/') || STATIC.has(u.pathname)) return;
  e.respondWith(serve(e.request, u));
});

async function serve(req, u) {
  const key = await getKey();
  if (!key) return fetch(req);
  let man;
  try { man = await getManifest(key); } catch (e) { return fetch(req); }
  let p = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  let f = man.files[p];
  if (!f && man.files[p + '/index.html']) return Response.redirect(u.origin + u.pathname + '/' + u.search, 301);
  if (!f) return fetch(req);
  const r = await fetch('/vault/' + f.id + '.bin');
  if (!r.ok) return fetch(req);
  let body;
  try { body = await openBlob(key, await r.arrayBuffer()); }
  catch (e) { manP = null; return fetch(req); }
  return new Response(body, { headers: { 'Content-Type': f.type, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
