// 자동 생성(vite.config.js) — 직접 고치지 마세요
const CACHE = 'onesim-d8831a7477d0';
const FILES = ["./","./assets/arabian-2026-DEWVNuMP.jpg","./assets/arko-main-DAYkOag-.jpg","./assets/arko-small-DUwoJeyQ.jpg","./assets/bogwang-theater-gpbmnPtA.jpg","./assets/daehakro-main-j2FPTV4T.jpg","./assets/daehakro-small-BCtI0rQC.jpg","./assets/index-BYwlTTvZ.css","./assets/index-DdXrWMIF.js","./assets/seoul-theater-101-DiVjAXMN.jpg","./assets/seoul-theater-202-DovhY8JH.jpg","./assets/unrealExport-D1TPavL9.js","./assets/yeonhee-art-theater-UzoGBtYU.jpg","./favicon.svg","./icons/apple-touch-icon.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png","./manifest.webmanifest"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // 새 버전 캐시와 바로 이전 버전 하나만 남긴다(이미 열린 화면이 예전 파일을 마저 읽을 수 있게)
  e.waitUntil(caches.keys().then(async (keys) => {
    const mine = keys.filter((k) => k.startsWith('onesim-') && k !== CACHE);
    const keep = mine.slice(-1);
    await Promise.all(mine.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
  }).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // 화면(HTML)은 네트워크 우선, 3초 안에 안 오거나 오프라인이면 저장해 둔 화면
    e.respondWith((async () => {
      const cached = () => caches.match('./', { ignoreSearch: true });
      try {
        const net = fetch(req);
        const res = await Promise.race([net, new Promise((r) => setTimeout(() => r(null), 3000))]);
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); return res; }
        return (await cached()) || (await net);
      } catch { return (await cached()) || Response.error(); }
    })());
    return;
  }
  // 배우 모델(actors/)은 용량이 커서 미리 받지 않고, 처음 쓸 때 받아서 넣어 둔다
  if (/\/actors\//.test(new URL(req.url).pathname)) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
