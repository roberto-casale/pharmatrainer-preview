/* PharmaTrainer (static) — service worker.
   Every file of the app is cached at the first opening, so the app works without a connection afterwards.
   A new build has a new version: the new worker installs, takes over and drops the old cache. */
const CACHE = "pharmatrainer-static-8b71a4d9a1";
const FILES = ["./", "./alpine.min.js", "./app.css", "./apple-touch-icon.png", "./atkinson-next-latin.woff2", "./bank-adrenergic-agents.json", "./bank-antianginals.json", "./bank-antiarrhythmics.json", "./bank-autonomic-basics.json", "./bank-cardiotonics.json", "./bank-cholinergic-agents.json", "./bank-hypolipidemics.json", "./favicon-32.png", "./figure-action-potential-purkinje.jpg", "./figure-adrenergic-agonists-blank.jpg", "./figure-adrenergic-agonists.jpg", "./figure-adrenoceptor-antagonists-blank.jpg", "./figure-adrenoceptor-antagonists.jpg", "./figure-adrenoreceptors-blank.jpg", "./figure-adrenoreceptors.jpg", "./figure-angina.jpg", "./figure-antianginals-blank.jpg", "./figure-antianginals.jpg", "./figure-antiarrhythmics-blank.jpg", "./figure-antiarrhythmics.jpg", "./figure-anticholinesterases-blank.jpg", "./figure-anticholinesterases.jpg", "./figure-autonomic-organs.jpg", "./figure-cardiac-glycosides-blank.jpg", "./figure-cardiac-glycosides.jpg", "./figure-cardiotonics-blank.jpg", "./figure-cardiotonics-mechanism.jpg", "./figure-cardiotonics.jpg", "./figure-cholinergic-receptors-blank.jpg", "./figure-cholinergic-receptors.jpg", "./figure-cholinoblockers-blank.jpg", "./figure-cholinoblockers.jpg", "./figure-cholinomimetics-blank.jpg", "./figure-cholinomimetics.jpg", "./figure-class-iii-mechanism.jpg", "./figure-class-iv-mechanism.jpg", "./figure-coronary-steal.jpg", "./figure-hypolipidemics-blank.jpg", "./figure-hypolipidemics.jpg", "./figure-lipoprotein-metabolism.jpg", "./figure-nervous-system.jpg", "./figure-neurotransmitters-blank.jpg", "./figure-neurotransmitters.jpg", "./figure-niacin-mechanism.jpg", "./figure-norepinephrine-vs-epinephrine-blank.jpg", "./figure-norepinephrine-vs-epinephrine.jpg", "./figure-pcsk9-inhibitors.jpg", "./figure-reentry.jpg", "./figure-statins-mechanism.jpg", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./index.html", "./manifest.webmanifest", "./practice.html", "./static.js", "./terms.html", "./topic-adrenergic-agents.html", "./topic-antianginals.html", "./topic-antiarrhythmics.html", "./topic-autonomic-basics.html", "./topic-cardiotonics.html", "./topic-cholinergic-agents.html", "./topic-hypolipidemics.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      const fresh = await fetch(request);
      if (fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    })
  );
});
