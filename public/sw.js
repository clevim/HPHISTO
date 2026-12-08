/* HΦSTO service worker — offline apenas para assets estáticos (nunca cacheia /api/* nem HTML autenticado) */
const CACHE = 'hfsto-v5';
const ASSETS = [
  './styles.css',
  './manifest.webmanifest',
  './assets/favicon.png',
  './assets/logo-mark.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './js/core/data.js',
  './js/core/i18n.js',
  './js/core/calc.js',
  './js/core/gcode.js',
  './js/core/extras.js',
  './js/core/nfc.js',
  './js/core/pix.js',
  './js/store/store.jsx',
  './js/ui/ui.jsx',
  './js/ui/buildviz.jsx',
  './js/ui/spool3d.jsx',
  './js/screens/detailed.jsx',
  './js/screens/calculator.jsx',
  './js/screens/manage.jsx',
  './js/screens/orders.jsx',
  './js/app/nfc-modal.jsx',
  './js/screens/calendar.jsx',
  './js/screens/catalog.jsx',
  './js/screens/clients.jsx',
  './js/screens/compare.jsx',
  './js/screens/dashboard.jsx',
  './js/screens/finance.jsx',
  './js/screens/history.jsx',
  './js/screens/quote.jsx',
  './js/screens/settings.jsx',
  './js/app/app.jsx',
  './js/app/cmdk.jsx',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(c => Promise.allSettled(ASSETS.map(u => c.add(u)))).catch(err => {
      console.warn('[sw] pre-cache parcial:', err);
    })
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'CLEAR_CACHE') {
    e.waitUntil(caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))));
  }
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Nunca intercepta /api/* nem páginas HTML/navegação (evita auth bypass e estado obsoleto)
  if (
    req.mode === 'navigate' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    url.pathname.startsWith('/login') ||
    url.pathname.startsWith('/cadastro') ||
    url.pathname.startsWith('/pedido') ||
    url.pathname.startsWith('/catalogo') ||
    url.pathname.startsWith('/acompanhar') ||
    url.pathname.startsWith('/orcamento')
  ) {
    return;
  }

  e.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => cached || Response.error());
      if (cached) {
        e.waitUntil(network);
        return cached;
      }
      return network;
    })
  );
});
