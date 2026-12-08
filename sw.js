/* 하루 서비스 워커: 인터넷이 없어도 앱이 열리게 앱 파일을 기기에 담아 둬요.
   기록(일정, 할 일)은 여기서 다루지 않아요. 기록은 앱이 기기 저장소에 따로 저장해요. */
const VER = '0.3.1-b50b765f';
const APP = 'haru-app-' + VER;
const FONTS = 'haru-fonts-1';
const SHELL = ['./', './index.html', './manifest.webmanifest'].concat(["./icons/apple-touch-icon.png","./icons/favicon-32.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png"]);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('haru-app-') && k !== APP).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

/* 사파리는 주소가 한 번 바뀐(redirect) 응답을 화면으로 못 쓰니 깨끗하게 다시 만들어요 */
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

/* 화면(index.html): 인터넷이 되면 늘 새 버전, 안 되면 담아 둔 버전 */
async function page(req) {
  const c = await caches.open(APP);
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
    const raw = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', signal: ctl.signal });
    clearTimeout(t);
    const res = await clean(raw);
    /* 하루 자기 화면일 때만 담아 둬요 (다른 앱 화면으로 덮어쓰지 않게) */
    if (res.ok) { if (mine(new URL(raw.url || req.url))) c.put('./index.html', res.clone()); return res; }
    throw new Error('bad status ' + res.status);
  } catch (err) {
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  }
}

/* 아이콘, manifest: 담아 둔 것 먼저 */
async function asset(req) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) (await caches.open(APP)).put(req, res.clone());
  return res;
}

/* 글꼴: 담아 둔 것을 바로 쓰고 뒤에서 새로 받아 둬요 */
async function font(req) {
  const c = await caches.open(FONTS);
  const hit = await c.match(req);
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

/* 같은 주소 아래에 다른 앱(예: study/ 폴더의 공부 앱)이 있어도 건드리지 않아요.
   하루가 다루는 건 맨 위 파일(index.html, manifest 등)과 icons/ 폴더뿐이에요. */
const BASE = new URL('./', self.location.href).pathname;
function mine(url) {
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return false;
  const rest = url.pathname.slice(BASE.length);
  return rest === '' || /^[^/]+\.[a-z0-9]+$/i.test(rest) || rest.startsWith('icons/');
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (!mine(url)) return;
    e.respondWith(req.mode === 'navigate' ? page(req) : asset(req));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') e.respondWith(font(req));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow ? self.clients.openWindow('./') : null;
  }));
});
