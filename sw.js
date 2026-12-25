const CACHE = 'finanstakip-v95';
const HTML_WAIT = 2500;   // ms: zayıf internette bu süre dolunca telefondaki kopya açılır; yenisi arkada iner, sonraki açılışa hazır olur
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './vendor/chart.umd.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', function(e) {
  e.waitUntil(
    caches.open(CACHE).then(function(c) {
      return Promise.all(ASSETS.map(function(asset) {
        return c.add(asset).catch(function() { return null; });
      }));
    }).then(function() { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e) {
  e.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(keys.filter(function(k) { return k !== CACHE; }).map(function(k) { return caches.delete(k); }));
    }).then(function() { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function(e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  // Dış servisler (kur, AI, eşitleme sunucusu) ve eşitleme API'si hiç önbelleğe alınmaz: eski veri görülmesin
  if (url.origin !== self.location.origin || url.pathname.indexOf('/v1/') !== -1) return;
  var isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') !== -1;
  if (isHTML) {
    var scope = new URL(self.registration.scope).pathname, isApp = url.pathname === scope || url.pathname === scope + 'index.html';
    var local = function() { return caches.match('./index.html').then(function(cached) { return cached || caches.match('./'); }); };
    var net = fetch(req).then(function(resp) {
      // Çevrimdışı kopya yalnız uygulama sayfasından alınır: kapsamdaki başka bir adresin (manifest.json, bir görsel) yanıtı onun yerine yazılmasın
      if (resp && resp.ok && isApp && (resp.headers.get('content-type') || '').indexOf('text/html') !== -1) {
        var copy = resp.clone();
        return caches.open(CACHE).then(function(c) { return c.put('./index.html', copy); }).catch(function() {}).then(function() { return resp; });
      }
      return resp;
    });
    // Uygulama sayfası dışındaki adreste beklenir (kopyası yok); uygulama sayfasında internet HTML_WAIT içinde yanıt vermezse kopya açılır
    var late = !isApp ? net : Promise.race([net, new Promise(function(res) { setTimeout(res, HTML_WAIT); })]).then(function(resp) {
      return resp || local().then(function(cached) { return cached || net; });
    });
    e.waitUntil(net.catch(function() {}));
    e.respondWith(late.catch(local));
    return;
  }
  e.respondWith(
    caches.match(req).then(function(cached) {
      return cached || fetch(req).then(function(resp) {
        if (resp && resp.status === 200 && resp.type !== 'opaque') {
          var copy = resp.clone();
          caches.open(CACHE).then(function(c) { c.put(req, copy); });
        }
        return resp;
      }).catch(function() { return new Response('', { status: 504, statusText: 'Offline' }); });
    })
  );
});

// ---- Uygulama kapalıyken bildirim ----
// Sunucu içeriksiz push atar; metin, uygulamanın IndexedDB'ye yazdığı hatırlatma listesinden burada oluşturulur.
function readRecord() {
  return new Promise(function(res) {
    try {
      var r = indexedDB.open('finanstakip', 1);
      r.onupgradeneeded = function() { r.result.createObjectStore('kv'); };
      r.onerror = function() { res([]); };
      r.onsuccess = function() {
        try {
          var q = r.result.transaction('kv', 'readonly').objectStore('kv').get('reminders');
          q.onsuccess = function() { res(q.result || null); };
          q.onerror = function() { res(null); };
        } catch (err) { res(null); }
      };
    } catch (err) { res(null); }
  });
}

// Push neden geldi: harcama bildirimi açıksa sunucuya yalnız bu cihazın push adresi sorulur (içerik yok).
// Son 10 dakikada banka mesajı için atılmışsa harcama bildirimidir; değilse (ya da sorulamazsa) ödeme hatırlatması
function pushKind(rec) {
  if (!rec || !rec.api || !rec.spend) return Promise.resolve('');
  return self.registration.pushManager.getSubscription().then(function(sub) {
    if (!sub) return '';
    return fetch(rec.api + '/v1/push-kind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }), cache: 'no-store' })
      .then(function(r) { return r.ok ? r.json() : {}; })
      .then(function(j) { return j && j.kind === 'spend' && Date.now() - (+j.at || 0) < 10 * 60000 ? 'spend' : ''; });
  }).catch(function() { return ''; });
}

// Harcama bildirimi: metin cihazdaki özetten (uygulamanın son hesabı); harcamanın kendisi uygulama açılınca kaydedilir
function showSpend(rec) {
  var sp = rec.spend || {}, lines = [];
  if (sp.safe) lines.push(sp.safe);
  if (sp.lines && sp.lines.length) lines.push('Bütçe: ' + sp.lines.join(' · '));
  return self.registration.showNotification('🏦 Yeni banka hareketi', {
    body: (lines.length ? lines.join('\n') + '\n' : '') + 'Açınca kaydedilir ve bütçeye işlenir (rakamlar bu hareketten önceki durum).',
    icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'ft-spend', renotify: true, data: { url: './index.html#ozet' }
  });
}

function localDay(offset) {
  var d = new Date(); d.setDate(d.getDate() + (offset || 0));
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// ---- Hareket bildirimi (şifreli içerik): sunucu banka mesajından tutar, yön ve işyerini çıkarır, yalnız bu cihazın çözebileceği şekilde
// gönderir. Kategori ve bütçe bu cihazdaki özetten (uygulamanın kuralları, işyeri geçmişi, kalan bütçeler) bulunur
function fold(s) { return String(s || '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c'); }
function money(v, c) { try { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: c || 'TRY' }).format(v); } catch (e) { return v + ' ' + (c || 'TL'); } }
// Banka adı büyük harf ve çoğu zaman Türkçe harfsiz yazar ("KUZEY KIRTASIYE"): Türkçe harf yoksa I → i ("Kirtasiye", "Kırtasıye" değil)
function title(s) { s = String(s || ''); var tr = /[ıİşŞğĞüÜöÖçÇ]/.test(s); return s.split(/\s+/).slice(0, 3).map(function(w) { var r = w.slice(1); return w.charAt(0) + (tr ? r.toLocaleLowerCase('tr-TR') : r.toLowerCase()); }).join(' '); }
function guess(sp, shop) {
  if (!sp || !shop) return null;
  var f = fold(shop), rules = sp.rules || [], shops = sp.shops || {};
  for (var i = 0; i < rules.length; i++) if (rules[i][0] && f.indexOf(rules[i][0]) >= 0) return { cat: rules[i][1], name: '' };
  var ws = f.split(/[^a-z0-9]+/);
  for (var j = 0; j < ws.length; j++) if (ws[j].length >= 3 && shops[ws[j]]) return { cat: shops[ws[j]][0], name: shops[ws[j]][1] };
  return null;
}
function showMove(rec, p) {
  var sp = (rec && rec.spend) || {}, g = p.d === 'out' ? guess(sp, p.s) : null, lines = [];
  var name = (g && g.name) || title(p.s), head = (p.d === 'in' ? '💰 ' : '💳 ') + money(p.a, p.c) + (name ? ' · ' + name : '') + (p.d === 'in' ? ' geldi' : '');
  if (g && g.cat) {
    var left = sp.left && Object.prototype.hasOwnProperty.call(sp.left, g.cat) ? sp.left[g.cat] - (p.c === 'TRY' || !p.c ? p.a : 0) : null;
    lines.push(g.cat + (left == null ? '' : left < 0 ? ' · bütçe ' + money(-left) + ' aşıldı' : ' · bütçede ' + money(left) + ' kaldı'));
  }
  lines.push('Uygulamayı açınca kaydedilir.');
  return self.registration.showNotification(head, {
    body: lines.join('\n'), icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'ft-mv-' + (p.t || Date.now()), data: { url: './index.html#ozet' }
  });
}
function payload(e) { try { var j = e.data && e.data.json(); return j && j.k === 'mv' && j.a > 0 ? j : null; } catch (err) { return null; } }

self.addEventListener('push', function(e) {
  var p = payload(e);
  e.waitUntil(readRecord().then(function(rec) {
    if (p) return showMove(rec, p);
    return pushKind(rec).then(function(kind) { return kind === 'spend' ? showSpend(rec) : showDue((rec && rec.items) || []); });
  }));
});

function showDue(items) {
  return Promise.resolve(items).then(function(items) {
    var today = localDay(0), limit = localDay(2), when = {}, shows = [];
    when[today] = 'bugün'; when[localDay(1)] = 'yarın'; when[limit] = '2 gün sonra';
    // Ay başı özeti (kind: 'summary') yalnız kendi gününde ve ayrı bildirim olarak gösterilir
    var sums = items.filter(function(x) { return x.kind === 'summary' && x.date === today; });
    var due = items.filter(function(x) { return x.kind !== 'summary' && x.date >= today && x.date <= limit; }).sort(function(a, b) { return a.date < b.date ? -1 : 1; });
    sums.forEach(function(x) {
      shows.push(self.registration.showNotification(x.title || '📊 Aylık özet', {
        body: x.text, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'ft-month', data: { url: './index.html#ozet' }
      }));
    });
    if (due.length || !sums.length) {
      var body = due.length
        ? due.slice(0, 4).map(function(x) { return (when[x.date] || x.date) + ': ' + x.text; }).join('\n') + (due.length > 4 ? '\n+' + (due.length - 4) + ' ödeme daha' : '')
        : 'Yaklaşan ödemelerinizi kontrol edin.';
      shows.push(self.registration.showNotification(due.length > 1 ? '💰 ' + due.length + ' yaklaşan ödeme' : '💰 Yaklaşan ödeme', {
        body: body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'ft-due', renotify: true, data: { url: './index.html#dashboard' }
      }));
    }
    return Promise.all(shows);
  });
}

self.addEventListener('notificationclick', function(e) {
  e.notification.close();
  var target = new URL((e.notification.data && e.notification.data.url) || './index.html', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list) {
    for (var i = 0; i < list.length; i++) { if (list[i].url.indexOf(self.registration.scope) === 0 && 'focus' in list[i]) return list[i].focus(); }
    return self.clients.openWindow(target);
  }));
});
