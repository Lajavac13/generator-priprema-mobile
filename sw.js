/* Generator Priprema Mobile — Service Worker
 * Strategija: cache-first za lokalne resurse (100% offline u učionici),
 * runtime keširanje CDN skripti (QRCode, html5-qrcode) prvom prilikom.
 */
const VERZ_IJA = 'gp-mobile-v1.7.0-r2';
const LOKALNI = [
  './',
  './index.html',
  './ucenik.html',
  './teme.js',
  './nastava.js',
  './manifest.json',
  './raspored_podsjetnik.json',
  './icon-192.png',
  './icon-512.png'
];
const CDN = [
  'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERZ_IJA).then((kes) =>
      // Lokalni resursi su obavezni; CDN se kešira best-effort.
      kes.addAll(LOKALNI).then(() =>
        Promise.allSettled(CDN.map((u) => kes.add(u)))
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERZ_IJA).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const zahtjev = e.request;
  if (zahtjev.method !== 'GET') return; // POST ka Google Disku ide mrežom, bez keširanja

  const url = new URL(zahtjev.url);

  // API prometa (Google Apps Script) nikad ne diramo — uvijek mreža.
  if (url.origin !== self.location.origin && !CDN.includes(zahtjev.url)) return;

  e.respondWith(
    caches.match(zahtjev).then((pogodak) => {
      if (pogodak) return pogodak;
      return fetch(zahtjev)
        .then((odg) => {
          // Runtime keš: uspješni odgovori (uklj. CDN) idu u cache.
          if (odg && (odg.status === 200 || odg.type === 'opaque')) {
            const kopija = odg.clone();
            caches.open(VERZ_IJA).then((kes) => kes.put(zahtjev, kopija));
          }
          return odg;
        })
        .catch(() => {
          // Offline fallback za navigacije — vratite stranicu ako je keširana.
          if (zahtjev.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        });
    })
  );
});