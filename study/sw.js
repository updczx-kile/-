/* 완주 서비스 워커
   1) 인터넷이 없어도 앱이 열리게 앱 파일을 기기에 담아 둬요.
   2) 아침, 저녁 푸시가 오면 앱이 미리 적어 둔 '오늘의 공부' 메모(__feed.json)를 읽어 알림을 띄워요.
   공부 기록 자체는 여기서 다루지 않아요. 기록은 앱이 기기 저장소에 따로 저장해요. */
const VER = '0.1.0-b3767fac';
const APP = 'wanju-app-' + VER;
const DATA = 'wanju-data';
const SCOPE = self.registration.scope;
const FEED = new URL('__feed.json', SCOPE).href;
const SHELL = ['./', './index.html', './manifest.webmanifest'].concat(["./icons/apple-touch-icon.png","./icons/favicon-32.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png"]);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('wanju-app-') && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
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
    const res = await clean(await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', signal: ctl.signal }));
    clearTimeout(t);
    if (res.ok) { c.put('./index.html', res.clone()); return res; }
    throw new Error('bad status ' + res.status);
  } catch (err) {
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  }
}

/* 아이콘, manifest: 담아 둔 것 먼저 */
async function asset(req) {
  const c = await caches.open(APP);
  const hit = await c.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) c.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = req.url.split('#')[0];
  if (!url.startsWith(SCOPE)) return;            /* 이 앱 밖의 요청은 건드리지 않아요 */
  if (url.split('?')[0] === FEED) return;         /* 알림 메모는 기기 안에만 있어요 */
  if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
  e.respondWith(asset(req));
});

/* ---------- 알림 ---------- */
const p2 = n => String(n).padStart(2, '0');
function studyDay(ts, startHour) {
  const d = new Date(ts - startHour * 3600e3);
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}
async function readFeed() {
  try {
    const c = await caches.open(DATA), r = await c.match(FEED);
    return r ? await r.json() : null;
  } catch (e) { return null; }
}
async function notify(kind) {
  const feed = await readFeed();
  const ds = feed && typeof feed.dayStart === 'number' ? feed.dayStart : 4;
  const day = studyDay(Date.now(), ds);
  let n = feed && feed.days && feed.days[day] && feed.days[day][kind];
  if (!n) {
    n = kind === 'pm'
      ? { title: '오늘 공부, 어땠나요?', body: '앱을 열어 오늘 기록을 확인해 보세요.', badge: null }
      : { title: '오늘의 공부', body: '앱을 열어 오늘 할 공부를 확인해 보세요.', badge: null };
  }
  try {
    const nav = self.navigator;
    if (n.badge != null && nav && nav.setAppBadge) await (n.badge > 0 ? nav.setAppBadge(n.badge) : nav.clearAppBadge());
  } catch (e) { /* 배지는 못 달아도 알림은 띄워요 */ }
  return self.registration.showNotification(n.title, {
    body: n.body, tag: 'wanju-' + kind, icon: './icons/icon-192.png', data: { url: SCOPE, kind }
  });
}

/* 아이폰은 푸시를 받으면 꼭 알림을 보여 줘야 해요. 그래서 메모가 없어도 기본 알림을 띄워요 */
self.addEventListener('push', e => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch (err) { msg = {}; }
  const kind = msg.kind === 'am' || msg.kind === 'pm' ? msg.kind : (new Date().getHours() < 15 ? 'am' : 'pm');
  e.waitUntil(notify(kind));
});

/* 앱의 '알림 미리보기' 버튼 */
self.addEventListener('message', e => {
  const m = e.data || {};
  if (m.type === 'preview') e.waitUntil(notify(m.kind === 'pm' ? 'pm' : 'am'));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(SCOPE) && 'focus' in c) return c.focus();
    return self.clients.openWindow ? self.clients.openWindow(SCOPE) : null;
  }));
});
