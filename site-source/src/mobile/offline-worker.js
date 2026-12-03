// تُحفظ بيانات الأجوبة المضمّنة في الصفحة الرئيسية مرة واحدة.
const ARCHIVE_CACHE = 'ataqa-offline-v1';
const archivePath = '/';
const offlineAssets = ['/mobile/answer-actions.js', '/mobile/install.js', '/mobile/install.css', '/mobile/tajawal-regular.ttf',
  '/mobile/tajawal-bold.ttf', '/mobile/button-hints.js', '/mobile/amiri-regular.woff2',
  '/mobile/amiri-bold.woff2', '/favicon.png'];
const isAnswer = /^\/answer\/(\d+)\/?$/u;

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function saveArchive() {
  const cache = await caches.open(ARCHIVE_CACHE);
  const pages = await Promise.all([archivePath, ...offlineAssets].map(async path => {
    const response = await fetch(path, { cache: 'reload' });
    if (!response.ok) throw new Error('Archive asset unavailable');
    return [path, response];
  }));
  for (const [path, response] of pages.slice(1)) await cache.put(path, response);
  // Commit the main page last so a failed initial save does not look complete.
  await cache.put(...pages[0]);
}

self.addEventListener('message', event => {
  if (event.data?.action === 'refresh-saved-archive') {
    event.waitUntil(caches.open(ARCHIVE_CACHE)
      .then(cache => cache.match(archivePath))
      .then(saved => saved ? saveArchive() : undefined)
      .catch(() => {}));
    return;
  }
  if (event.data?.action !== 'save-archive' || !event.ports[0]) return;
  event.waitUntil(saveArchive().then(
    () => event.ports[0].postMessage({ ok: true }),
    () => event.ports[0].postMessage({ ok: false }),
  ));
});

async function openArchive(request, url) {
  const cache = await caches.open(ARCHIVE_CACHE);
  const saved = await cache.match(archivePath);
  try {
    const response = await fetch(request);
    if (!response.ok && saved) throw new Error('Site unavailable');
    if (response.ok && saved && url.pathname === '/' && !url.search) {
      try { await cache.put(archivePath, response.clone()); } catch { /* القراءة تبقى متاحة عند امتلاء التخزين. */ }
    }
    return response;
  } catch (error) {
    if (!saved) throw error;
    if (url.pathname === '/') {
      if (url.searchParams.has('offline')) return saved;
      url.searchParams.set('offline', '1');
      return Response.redirect(url.href);
    }
    const answer = url.pathname.match(isAnswer);
    if (answer) {
      const destination = new URL('/', url.origin);
      destination.searchParams.set('answer', answer[1]);
      destination.searchParams.set('offline', '1');
      return Response.redirect(destination.href);
    }
    return Response.redirect(new URL('/?offline=1', url.origin).href);
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && (url.pathname === '/' || isAnswer.test(url.pathname))) {
    event.respondWith(openArchive(request, url));
    return;
  }
  if (offlineAssets.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname)) || Response.error()));
  }
});
