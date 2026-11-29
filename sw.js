// Service worker : permet l'installation et garde l'interface disponible hors connexion.
// Les données (sujets, membres) viennent toujours de Firebase, jamais du cache.
// Notifications (Firebase Cloud Messaging) : affiche les notifications reçues quand l'appli est fermée.
importScripts(
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js'
);
firebase.initializeApp({
  apiKey: "AIzaSyBrkhIGnRw6trzcO1vAQcma50gDDpcVyWU",
  authDomain: "ose-prier.firebaseapp.com",
  projectId: "ose-prier",
  storageBucket: "ose-prier.firebasestorage.app",
  messagingSenderId: "432738210321",
  appId: "1:432738210321:web:4fc117c8e67e77dd2157b0"
});
firebase.messaging();

const CACHE = 'ose-v2';
const SHELL = [
  './', './index.html', './style.css', './app.js', './firebase-config.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/logo.jpg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Réseau d'abord (pour recevoir les mises à jour), cache en secours.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
