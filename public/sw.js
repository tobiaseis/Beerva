// Beerva Service Worker (Push + Offline Caching)
//
// Every build is cached as one complete version: the app page (index.html)
// together with every script and font it loads, in a cache named after the
// build. The page is stored last, after everything it needs, so a cached page
// can never point at JavaScript that is missing. (When it could, opening the
// app after a deploy showed a blank screen until the app was closed.)
//
// A new version downloads in the background and then waits. It takes over when
// the user taps Refresh on the "Update available" banner, or on the next launch
// after the app has been closed; never in the middle of a launch.

// Filled in by scripts/versionServiceWorker.js at build time. Unbuilt
// (expo start) the list stays empty and the page is never cached.
const CACHE_NAME = 'beerva-shell-dev';
const VERSION_ASSETS = [];

// Caches made before versions were cached whole.
const LEGACY_CACHE_PREFIX = 'beerva-cache-';
const SHELL_URL = '/';
const OPTIONAL_URLS = [
  '/manifest.webmanifest',
  '/favicon-32.png',
  '/beerva-icon-192.png',
  '/beerva-notification-badge.png',
];

const isHtmlResponse = (response) => {
  return (response.headers.get('Content-Type') || '').toLowerCase().includes('text/html');
};

// MediaPipe's code and models for chug timing (about 19 MB) come from CDNs.
// src/lib/chugMediaPipe.ts pins every URL to an exact version, so the files
// are kept for good, in their own cache that survives app updates.
const MEDIAPIPE_CACHE = 'beerva-mediapipe-v1';
const MEDIAPIPE_URL_PREFIXES = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@',
  'https://storage.googleapis.com/mediapipe-models/',
  'https://storage.googleapis.com/mediapipe-tasks/',
];
const isMediaPipeAsset = (url) => MEDIAPIPE_URL_PREFIXES.some((prefix) => url.startsWith(prefix));

const serveMediaPipeAsset = async (event) => {
  const cache = await caches.open(MEDIAPIPE_CACHE);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) {
    event.waitUntil(cache.put(event.request, response.clone()).catch(() => null));
  }
  return response;
};

// Same-origin scripts the page loads at startup.
const startupScriptsOf = (html) => [...html.matchAll(/<script[^>]*\ssrc="(\/[^"]+)"/g)].map((match) => match[1]);

// Build files carry their content hash in the name, so a copy cached by an
// earlier version is the same file and need not be downloaded again.
const hasContentHash = (url) => /[0-9a-f]{32}\.[a-z0-9]+$/i.test(url);

const fetchVersionAsset = async (url) => {
  if (hasContentHash(url)) {
    const cached = await caches.match(url);
    if (cached && !isHtmlResponse(cached)) return cached;
  }
  const response = await fetch(url);
  // A file that is no longer deployed is answered with index.html.
  if (!response.ok || isHtmlResponse(response)) {
    throw new Error(`${url} is not part of the deployed build`);
  }
  return response;
};

// Downloads this build's page and files and caches them as one version.
// Throws, caching nothing, when the server no longer has this exact build.
const cacheVersion = async () => {
  if (!VERSION_ASSETS.length) return;

  const shell = await fetch(SHELL_URL, { cache: 'no-cache' });
  if (!shell.ok || !isHtmlResponse(shell)) {
    throw new Error('The app page could not be downloaded');
  }
  const scripts = startupScriptsOf(await shell.clone().text());
  if (!scripts.length || scripts.some((script) => !VERSION_ASSETS.includes(script))) {
    throw new Error('The deployed app page belongs to a different build');
  }

  const responses = await Promise.all(VERSION_ASSETS.map(fetchVersionAsset));
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(VERSION_ASSETS.map((url, index) => cache.put(url, responses[index])));
  await cache.put(SHELL_URL, shell);
};

const cacheOptionalFiles = async () => {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(OPTIONAL_URLS.map(async (url) => {
    try {
      const response = await fetch(url);
      if (response.ok && !isHtmlResponse(response)) await cache.put(url, response);
    } catch {
      // Icons and the manifest are nice to have offline, not required.
    }
  }));
};

const replacesLegacyWorker = async () => (
  (await caches.keys()).some((name) => name.startsWith(LEGACY_CACHE_PREFIX))
);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      await cacheVersion();
    } catch (error) {
      // Leave nothing half-filled. The browser keeps the current version and
      // tries this update again on a later launch.
      await caches.delete(CACHE_NAME);
      throw error;
    }
    await cacheOptionalFiles();
    // The worker before this one could start the app with a page whose scripts
    // were gone. Replace it straight away, this one time, instead of waiting.
    if (await replacesLegacyWorker()) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.filter((name) => name !== CACHE_NAME && name !== MEDIAPIPE_CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Helper: is this a static asset that should be cached?
const isStaticAsset = (url) => {
  return (
    url.includes('/_expo/static/') ||
    url.includes('/assets/') ||
    url.endsWith('.js') ||
    url.endsWith('.css') ||
    url.endsWith('.woff') ||
    url.endsWith('.woff2') ||
    url.endsWith('.ttf') ||
    url.endsWith('.png') ||
    url.endsWith('.jpg') ||
    url.endsWith('.svg') ||
    url.endsWith('.ico')
  );
};

const missingAssetResponse = () => new Response('Not found', {
  status: 404,
  headers: { 'Content-Type': 'text/plain; charset=utf-8' },
});

const offlineResponse = () => new Response('Beerva is offline. Check your connection and try again.', {
  status: 503,
  headers: { 'Content-Type': 'text/plain; charset=utf-8' },
});

// Opening the app, or an in-app address such as /compete or /?tab=record.
// Real files, such as the email confirmation page /auth-confirmed.html, are not.
const isAppNavigation = (request) => (
  request.mode === 'navigate' && !/\.[a-z0-9]+$/i.test(new URL(request.url).pathname)
);

// The app page of the cached version. It is never replaced here: a newer page
// is only cached by the next version's install, together with its scripts.
const openApp = async (event) => {
  const cache = await caches.open(CACHE_NAME);
  const cachedShell = await cache.match(SHELL_URL);
  if (cachedShell) return cachedShell;

  // Nothing cached (unbuilt, or the cache was cleared): use the network, and
  // cache this version again in the background if the server still has it.
  event.waitUntil(cacheVersion().catch(() => null));
  try {
    return await fetch(event.request);
  } catch {
    return offlineResponse();
  }
};

self.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && isMediaPipeAsset(event.request.url)) {
    event.respondWith(serveMediaPipeAsset(event));
    return;
  }

  // Only handle GET requests for our origin
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) {
    return;
  }

  // API requests should always go to network first
  if (event.request.url.includes('supabase.co')) {
    return;
  }

  if (isAppNavigation(event.request)) {
    event.respondWith(openApp(event));
    return;
  }

  if (event.request.mode === 'navigate') {
    return;
  }

  // Cache-first for static assets (JS bundles, CSS, fonts, images)
  if (isStaticAsset(event.request.url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => (
        cache.match(event.request).then((cachedResponse) => {
          if (cachedResponse && !isHtmlResponse(cachedResponse)) {
            return cachedResponse;
          }

          if (cachedResponse) {
            cache.delete(event.request);
          }

          return fetch(event.request).then((response) => {
            if (isHtmlResponse(response)) {
              cache.delete(event.request);
              return missingAssetResponse();
            }

            if (response.ok) {
              const responseClone = response.clone();
              cache.put(event.request, responseClone);
            }
            return response;
          }).catch(() => missingAssetResponse());
        })
      ))
    );
    return;
  }

  // Stale-while-revalidate for other requests
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const networkFetch = fetch(event.request).then((response) => {
        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseClone);
        });
        return response;
      }).catch(() => {
        // Fallback for failed network if no cache
      });

      return cachedResponse || networkFetch;
    })
  );
});

const notifyClientsToSyncPushSubscription = () => (
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
    clientList.forEach((client) => {
      client.postMessage({ type: 'SYNC_PUSH_SUBSCRIPTION' });
    });
  })
);

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(notifyClientsToSyncPushSubscription());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = {
      title: 'Beerva',
      body: event.data ? event.data.text() : 'You have a new notification',
    };
  }

  const title = payload.title || 'Beerva';
  const options = {
    body: payload.body || 'You have a new notification',
    icon: payload.icon || '/beerva-icon-192.png',
    badge: payload.badge || '/beerva-notification-badge.png',
    tag: payload.tag || 'beerva-notification',
    data: { url: payload.url || '/' },
    vibrate: [120, 60, 120],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL(
    (event.notification.data && event.notification.data.url) || '/',
    self.location.origin
  ).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then((navigatedClient) => {
              return (navigatedClient || client).focus();
            });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
