/* Generator Priprema Mobile — Service Worker v1.7.4
 * Strategija:
 *  - HTML dokumenti (navigacije, index.html, ucenik.html) i sw.js: NETWORK-FIRST
 *    (telefon uvijek dobija najnoviju verziju), s čistim fallbackom na keš kad
 *    nema mreže — bez neuhvaćenih Promise grešaka.
 *  - Ostali lokalni resursi i CDN skripte: CACHE-FIRST (100% offline u učionici).
 * skipWaiting + clients.claim: nova verzija preuzima kontrolu odmah,
 * bez ručnog brisanja keša.
 */
/* v1.7.6: novo ime keša —revizija 31.12.2026: ispravljeni ekavizmi/terminologija u
 * teme.js (a. s., Ka'ba) i regenerisan nastava.js; telefoni moraju odbaciti staru keširanu kopiju. */
const VERZ_IJA = 'gp-mobile-v1.7.6';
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

/* Da li je zahtjev HTML dokument (navigacija) ili sam service worker?
 * Takvi idu network-first da uređaj nikad ne ostane na staroj verziji. */
function daLiHtml(zahtjev, url) {
  if (zahtjev.mode === 'navigate') return true;
  if (url.pathname.endsWith('/sw.js')) return true;
  if (url.pathname.endsWith('.html') || url.pathname.endsWith('/')) return true;
  const accept = zahtjev.headers.get('accept') || '';
  return accept.includes('text/html');
}

function keširaj(zahtjev, odg) {
  try {
    if (odg && (odg.status === 200 || odg.type === 'opaque')) {
      const kopija = odg.clone();
      e_waitUntil(keširaj._p(zahtjev, kopija));
    }
  } catch (_) { /* keširanje nikad ne smije srušiti odgovor */ }
  return odg;
}
keširaj._p = (zahtjev, kopija) =>
  caches.open(VERZ_IJA).then((kes) => kes.put(zahtjev, kopija)).catch(() => {});

/* Privremeni nosač za e.waitUntil unutar fetch handlera (popunjava se odmah). */
let _aktivniDogadjaj = null;
function e_waitUntil(p) {
  if (_aktivniDogadjaj) { try { _aktivniDogadjaj.waitUntil(p); } catch (_) {} }
  else p.catch(() => {});
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERZ_IJA)
      .then((kes) =>
        // Lokalni resursi su obavezni; CDN se kešira best-effort.
        kes.addAll(LOKALNI)
          .catch(() => {})
          .then(() => Promise.allSettled(CDN.map((u) => kes.add(u))))
      )
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== VERZ_IJA).map((k) => caches.delete(k)))
      )
      .catch(() => {})
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const zahtjev = e.request;
  if (zahtjev.method !== 'GET') return; // POST ka Google Disku ide mrežom, bez keširanja

  let url;
  try { url = new URL(zahtjev.url); } catch (_) { return; }

  // API prometa (Google Apps Script, Gemini) nikad ne diramo — uvijek mreža.
  if (url.origin !== self.location.origin && !CDN.includes(zahtjev.url)) return;

  _aktivniDogadjaj = e;
  try {
    if (daLiHtml(zahtjev, url)) {
      /* NETWORK-FIRST za HTML: pokušaj mreže, pa keš, pa offlinestream. */
      e.respondWith(
        fetch(zahtjev)
          .then((odg) => keširaj(zahtjev, odg))
          .catch(() =>
            caches.match(zahtjev)
              .then((pogodak) => pogodak || caches.match('./index.html'))
              .then((pogodak) =>
                pogodak ||
                new Response(
                  '<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;background:#081410;color:#eee;padding:24px;text-align:center"><h2>Nema mreže</h2><p>Sadržaj nije keširan na ovom uređaju. Poveži se na internet i osvježi stranicu.</p></body>',
                  { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
                )
              )
          )
      );
    } else {
      /* CACHE-FIRST za skripte, slike, manifest: keš pa mreža, sve s fallbackom. */
      e.respondWith(
        caches.match(zahtjev)
          .then((pogodak) =>
            pogodak ||
            fetch(zahtjev)
              .then((odg) => keširaj(zahtjev, odg))
              .catch(() =>
                new Response('', { status: 504, statusText: 'Offline (nije keširano)' })
              )
          )
          .catch(() =>
            new Response('', { status: 504, statusText: 'Offline (greska keša)' })
          )
      );
    }
  } finally {
    _aktivniDogadjaj = null;
  }
});