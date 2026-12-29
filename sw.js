// Keeps the app working without a connection. The network comes first, so a new version shows at once;
// the stored copy is used when there is no connection. test/site.test.mjs checks that the list is complete.

const CACHE = 'relightcam-3';
const FILES = [
  './',
  'index.html',
  'app.js',
  'style.css',
  'manifest.webmanifest',
  'LICENSE',
  'assets/dome-24.lp',
  'assets/dome-60.lp',
  'assets/fonts/OFL.txt',
  'assets/fonts/inter-greek.woff2',
  'assets/fonts/inter-latin.woff2',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'lib/basis.js',
  'lib/builder.js',
  'lib/camera.js',
  'lib/cloth/cutout.js',
  'lib/cloth/form.js',
  'lib/cloth/scene.js',
  'lib/cloth/settings.js',
  'lib/cloth/shaders.js',
  'lib/cloth/sim.js',
  'lib/cloth/sim.worker.js',
  'lib/cloth/usdz.js',
  'lib/cloth/view.js',
  'lib/detect.js',
  'lib/domeplan.js',
  'lib/exchange.js',
  'lib/gestures.js',
  'lib/gl.js',
  'lib/images.js',
  'lib/jobs.js',
  'lib/jobs.worker.js',
  'lib/lp.js',
  'lib/mat4.js',
  'lib/midi.js',
  'lib/pallet.js',
  'lib/photoset.js',
  'lib/project.js',
  'lib/store.js',
  'lib/synthetic.js',
  'lib/tilt.js',
  'lib/viewer.js',
  'lib/zip.js',
  'openlime/index.html',
  'openlime/openlime.min.js',
  'openlime/skin.css',
  'openlime/skin.svg',
  'ui/about.js',
  'ui/capture.js',
  'ui/cloth.js',
  'ui/cutout.js',
  'ui/damask.js',
  'ui/dom.js',
  'ui/dome.js',
  'ui/domestate.js',
  'ui/home.js',
  'ui/importing.js',
  'ui/lightdome.js',
  'ui/marking.js',
  'ui/photos.js',
  'ui/plan.js',
  'ui/project.js',
  'ui/stage.js',
  'ui/view.js',
];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('relightcam-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
