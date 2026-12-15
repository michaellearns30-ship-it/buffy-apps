/* Buffy Clipboard service worker.
   Catches shared images, text and files from the Android Share menu,
   saves them in this phone's IndexedDB, then sends the page to the list. */

var CACHE = 'buffy-clipboard-v1';
var SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
var DB_NAME = 'buffy-clipboard';
var STORE = 'items';

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .catch(function () {})
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url = new URL(req.url);
  var scope = new URL(self.registration.scope);
  if (url.origin !== self.location.origin || url.pathname.indexOf(scope.pathname) !== 0) return;

  if (req.method === 'POST') {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./index.html', copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (hit) {
          return hit || caches.match('./').then(function (hit2) { return hit2 || Response.error(); });
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || Response.error(); });
    })
  );
});

function uid() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function openDB() {
  return new Promise(function (resolve, reject) {
    var r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = function () {
      var db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    r.onsuccess = function () { resolve(r.result); };
    r.onerror = function () { reject(r.error || new Error('Cannot open storage')); };
  });
}

function putItem(item) {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(item);
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(tx.error); };
      tx.onabort = function () { db.close(); reject(tx.error); };
    });
  });
}

function isImage(type, name) {
  return (type && type.indexOf('image/') === 0) || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(name || '');
}

function handleShare(request) {
  var base = new URL('./', self.registration.scope).href;
  return readShare(request).then(function (saved) {
    return Response.redirect(base + (saved ? '?shared=ok' : '?shared=empty'), 303);
  }).catch(function () {
    return Response.redirect(base + '?shared=error', 303);
  });
}

async function readShare(request) {
  var form = await request.formData();
  var title = typeof form.get('title') === 'string' ? form.get('title').trim() : '';
  var text = typeof form.get('text') === 'string' ? form.get('text').trim() : '';
  var link = typeof form.get('url') === 'string' ? form.get('url').trim() : '';

  var files = [];
  var seen = new Set();
  var entries = Array.from(form.entries());
  entries.forEach(function (pair) {
    var v = pair[1];
    if (v && typeof v === 'object' && typeof v.size === 'number' && v.size > 0 && !seen.has(v)) {
      seen.add(v);
      files.push(v);
    }
  });

  var body = [text, link].filter(Boolean).join('\n');
  if (!body && title) body = title;

  var now = Date.now();
  var saved = 0;

  for (var j = 0; j < files.length; j++) {
    // Each shared item becomes its own row. A caption rides along as text.
    var f = files[j];
    var type = f.type || '';
    var name = f.name || title || 'Shared file';
    var kind = isImage(type, name) ? 'image' : 'file';
    await putItem({
      id: uid(),
      kind: kind,
      name: name,
      type: type,
      size: f.size,
      blob: f,
      text: body || '',
      created: now - j
    });
    saved++;
  }

  if (!files.length && body) {
    await putItem({ id: uid(), kind: 'text', text: body, created: now });
    saved++;
  }

  return saved;
}
