# Graph Report - finans-takip  (2026-12-25)

## Corpus Check
- 91 files · ~204,912 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 4, .example 1, .toml 1)

## Summary
- 1195 nodes · 1562 edges · 74 communities (70 shown, 4 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `05add593`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- index.js
- bank-sms.test.js
- gmail-script.test.js
- ref_path
- statement-import.test.js
- qc-rapor-ekim.test.js
- qc-budget-period.test.js
- text-overlap.test.js
- browser-behavior.test.js
- cards.test.js
- market-e2e.test.js
- insights.test.js
- qc-audit.test.js
- qc-dupes.test.js
- receipt.js
- qc-calendar.test.js
- qc-health.test.js
- qc-kids.test.js
- qc-moves.test.js
- qc-hayat.test.js
- qc-visual.js
- qc-bank.test.js
- qc-bills.test.js
- qc-flow.test.js
- qc-reconcile.test.js
- qc-report.test.js
- qc-payday.test.js
- qc-stmt-akbank.test.js
- qc-kural-ogren.test.js
- qc-transfers.test.js
- readability.test.js
- qc-split.test.js
- ozet-summary.test.js
- qc-cardpay.test.js
- qc-finance.test.js
- qc-goals.test.js
- Finans Takip — Cloudflare kurulumu
- qc-owner.test.js
- manifest.json
- scripts
- qc-audit7.test.js
- receipt-pdf.test.js
- qc-owner.test.js
- ref_path
- Aile Kasası — Yayın Öncesi Kalite Denetimi (#5)
- qc-finance2.test.js
- Aile Kasası — Yayın Öncesi Kalite Denetimi (#4)
- xss-scan.js
- Finans Takip — Denetim Raporu #3
- gen-vapid.mjs
- sw.js
- CLAUDE.md
- run-all.sh
- qc-push.test.js
- qc-gelisim.test.js
- qc-guven.test.js
- qc-kart-butce.test.js
- date-math.test.js
- qc-ios.test.js
- quality-regression.test.js
- Finans Takip — Çok Ajanlı Denetim Raporu #2
- Diğer Bulgular
- qc-sms-raw.test.js
- qc-cards.test.js
- 1. Uygulama Envanteri
- ui-scan.js
- qc-files.test.js
- qc-stmt-format.test.js
- Kritik Finans Hataları
- ref_fs
- qc-notify.test.js
- ref_http
- receipt-e2e.test.js
- ref_crypto

## God Nodes (most connected - your core abstractions)
1. `route()` - 27 edges
2. `openApp()` - 11 edges
3. `postSms()` - 10 edges
4. `eq()` - 10 edges
5. `ensureSchema()` - 9 edges
6. `acc()` - 9 edges
7. `reload()` - 9 edges
8. `readReceipt()` - 8 edges
9. `writeReview()` - 8 edges
10. `runAudit3b()` - 8 edges

## Surprising Connections (you probably didn't know these)
- `Ayıklanan Yanlış Pozitifler (ajan hataları)` --references--> `esc()`  [INFERRED]
  docs/denetim-raporu-2.md → tests/statement-import.test.js
- `Hesaplama / Render / Entegrasyon Fonksiyonları` --references--> `addMonths()`  [INFERRED]
  docs/qa-denetim-raporu.md → tests/date-math.test.js
- `Hesaplama / Render / Entegrasyon Fonksiyonları` --references--> `td()`  [INFERRED]
  docs/qa-denetim-raporu.md → tests/date-math.test.js
- `Hesaplama / Render / Entegrasyon Fonksiyonları` --references--> `reconcileInstallments()`  [INFERRED]
  docs/qa-denetim-raporu.md → tests/quality-regression.test.js
- `Hesaplama / Render / Entegrasyon Fonksiyonları` --references--> `validDate()`  [INFERRED]
  docs/qa-denetim-raporu.md → tests/quality-regression.test.js

## Import Cycles
- None detected.

## Communities (74 total, 4 thin omitted)

### Community 0 - "index.js"
Cohesion: 0.06
Nodes (70): RFC-8030, RFC-8292, b64d(), b64url(), bearer(), cat(), cors(), encryptPush() (+62 more)

### Community 1 - "bank-sms.test.js"
Cohesion: 0.12
Nodes (10): fs, http, now, path, pw, R, srv, today (+2 more)

### Community 2 - "gmail-script.test.js"
Cohesion: 0.05
Nodes (27): crypto, { execFileSync }, fs, google(), http, MSGS, path, pw (+19 more)

### Community 3 - "ref_path"
Cohesion: 0.04
Nodes (24): path, { pathToFileURL }, crypto, RFC-8291, path, { pathToFileURL }, path, TODAY (+16 more)

### Community 4 - "statement-import.test.js"
Cohesion: 0.12
Nodes (13): Sayfa Bazlı Kapsama Notları, crc32(), esc(), fs, http, path, pw, R (+5 more)

### Community 5 - "qc-rapor-ekim.test.js"
Cohesion: 0.12
Nodes (14): ACCS, at(), fs, http, path, pay(), PLANNED, pw (+6 more)

### Community 6 - "qc-budget-period.test.js"
Cohesion: 0.14
Nodes (10): fs, http, path, pw, R, SEED, srv, T (+2 more)

### Community 7 - "text-overlap.test.js"
Cohesion: 0.10
Nodes (17): commonModals, configs, datasets, denseModals, denseSeed, firstModals, firstMonthSeed(), fs (+9 more)

### Community 8 - "browser-behavior.test.js"
Cohesion: 0.36
Nodes (17): acc(), balances(), eq(), iso(), monthShift(), openApp(), reload(), run() (+9 more)

### Community 9 - "cards.test.js"
Cohesion: 0.13
Nodes (15): cut1, cut2, day(), dayD(), fs, futMonth, http, iso() (+7 more)

### Community 10 - "market-e2e.test.js"
Cohesion: 0.16
Nodes (10): TEFAS, TEFAS_LEGACY, TRUNCGIL, hits, http, mock, path, { TCMB, TRUNCGIL, TEFAS, CPI } (+2 more)

### Community 11 - "insights.test.js"
Cohesion: 0.13
Nodes (13): d(), fs, http, iso(), M, now, path, pw (+5 more)

### Community 12 - "qc-audit.test.js"
Cohesion: 0.14
Nodes (13): at(), bank(), card(), fs, http, path, pay(), pw (+5 more)

### Community 13 - "qc-dupes.test.js"
Cohesion: 0.12
Nodes (11): ACC(), fs, http, path, pw, R, RECV, seed() (+3 more)

### Community 14 - "receipt.js"
Cohesion: 0.25
Nodes (15): bump(), cleanCategories(), cleanResult(), dec(), DEFAULT_BASE, MAX_TEXT, pickModel(), PREFERRED (+7 more)

### Community 15 - "qc-calendar.test.js"
Cohesion: 0.12
Nodes (12): A, fs, http, path, pw, R, REC, SEED (+4 more)

### Community 16 - "qc-health.test.js"
Cohesion: 0.12
Nodes (12): bal, fs, http, ME, path, pw, R, SEED (+4 more)

### Community 17 - "qc-kids.test.js"
Cohesion: 0.12
Nodes (13): AL, bal, fs, http, NTS, path, pw, R (+5 more)

### Community 18 - "qc-moves.test.js"
Cohesion: 0.12
Nodes (12): ACC(), fs, http, LOAN, path, pw, R, RECV (+4 more)

### Community 19 - "qc-hayat.test.js"
Cohesion: 0.07
Nodes (22): fs, http, os, path, pw, R, srv, TMP (+14 more)

### Community 20 - "qc-visual.js"
Cohesion: 0.12
Nodes (13): auditSrc, configs, fs, http, pages, path, pre, pw (+5 more)

### Community 21 - "qc-bank.test.js"
Cohesion: 0.12
Nodes (9): fs, http, now, path, pw, R, srv, today (+1 more)

### Community 22 - "qc-bills.test.js"
Cohesion: 0.13
Nodes (13): CPI, F(), fs, http, path, pw, R, SEED (+5 more)

### Community 23 - "qc-flow.test.js"
Cohesion: 0.13
Nodes (13): A, at(), fs, http, path, pw, R, SEED (+5 more)

### Community 24 - "qc-reconcile.test.js"
Cohesion: 0.13
Nodes (11): ACC(), fs, http, path, pw, R, seed(), srv (+3 more)

### Community 25 - "qc-report.test.js"
Cohesion: 0.05
Nodes (32): loadPlaywright(), loadPlaywright(), loadPlaywright(), fs, http, L, loadPlaywright(), path (+24 more)

### Community 26 - "qc-payday.test.js"
Cohesion: 0.12
Nodes (12): bal, fs, http, ME, path, pw, R, SEED (+4 more)

### Community 27 - "qc-stmt-akbank.test.js"
Cohesion: 0.14
Nodes (13): amt(), CP, ebc(), fs, http, PAGE, path, pw (+5 more)

### Community 28 - "qc-kural-ogren.test.js"
Cohesion: 0.12
Nodes (11): ACC, fs, http, MANUAL_OLD, OLD, path, pw, R (+3 more)

### Community 29 - "qc-transfers.test.js"
Cohesion: 0.13
Nodes (11): ACC(), fs, http, path, pw, R, RECV, seed() (+3 more)

### Community 30 - "readability.test.js"
Cohesion: 0.14
Nodes (12): cutDay, day(), fs, http, iso(), now, path, pw (+4 more)

### Community 31 - "qc-split.test.js"
Cohesion: 0.17
Nodes (12): at(), bank(), fs, http, open(), path, pw, R (+4 more)

### Community 32 - "ozet-summary.test.js"
Cohesion: 0.14
Nodes (12): fs, http, iso(), now, path, pw, R, srv (+4 more)

### Community 33 - "qc-cardpay.test.js"
Cohesion: 0.15
Nodes (11): at(), fs, http, path, pay(), pw, R, srv (+3 more)

### Community 34 - "qc-finance.test.js"
Cohesion: 0.14
Nodes (11): day(), fs, http, iso(), now, path, pw, R (+3 more)

### Community 35 - "qc-goals.test.js"
Cohesion: 0.14
Nodes (10): fs, G, http, path, pw, R, SEED, srv (+2 more)

### Community 36 - "Finans Takip — Cloudflare kurulumu"
Cohesion: 0.13
Nodes (14): API özeti, Banka e-postalarıyla otomatik kayıt (Gmail), Banka SMS'leriyle otomatik kayıt (iPhone Kestirmeler), Banka uygulaması bildirimleriyle otomatik kayıt (iPhone, iOS 27+), Ekstre içe aktarma, Finans Takip — Cloudflare kurulumu, Fiş okutma, Geliştirme ve test (+6 more)

### Community 37 - "qc-owner.test.js"
Cohesion: 0.13
Nodes (10): ACC, fs, http, path, pw, R, srv, TX (+2 more)

### Community 38 - "manifest.json"
Cohesion: 0.14
Nodes (13): background_color, categories, description, display, icons, id, lang, name (+5 more)

### Community 39 - "scripts"
Cohesion: 0.14
Nodes (13): wrangler, devDependencies, wrangler, name, private, scripts, db:init, db:local (+5 more)

### Community 40 - "qc-audit7.test.js"
Cohesion: 0.14
Nodes (9): ACC, fs, http, path, pw, R, srv, TYPES (+1 more)

### Community 41 - "receipt-pdf.test.js"
Cohesion: 0.19
Nodes (11): fs, http, imagePdf(), path, pdf(), pw, R, srv (+3 more)

### Community 42 - "qc-owner.test.js"
Cohesion: 0.12
Nodes (11): A, fs, http, path, pw, R, SEED, srv (+3 more)

### Community 43 - "ref_path"
Cohesion: 0.12
Nodes (12): bal, fs, G, http, path, pw, R, SEED (+4 more)

### Community 44 - "Aile Kasası — Yayın Öncesi Kalite Denetimi (#5)"
Cohesion: 0.17
Nodes (11): 10. Karar: **Şu koşullarla hazır**, 1. Kapsam ve doğrulama tablosu, 2. Bulunan ve düzeltilen sorunlar, 3. Karar gerektiren konular, 4. Çalıştırılan testler, 5. Gerçek cihaz / dış hizmet olmadan doğrulanamayanlar, 6. Kayıp ya da çalınan telefon (yeni), 7. Aile kabul testi (~20 dakika) (+3 more)

### Community 45 - "qc-finance2.test.js"
Cohesion: 0.15
Nodes (9): ACCS, fs, http, path, pw, R, srv, TYPES (+1 more)

### Community 46 - "Aile Kasası — Yayın Öncesi Kalite Denetimi (#4)"
Cohesion: 0.18
Nodes (10): 1. Kapsam ve doğrulama tablosu, 2. Bulunan ve düzeltilen sorunlar, 3. Karar gerektiren konular, 4. Çalıştırılan testler, 5. Gerçek cihaz / dış hizmet olmadan doğrulanamayanlar, 6. Aile kabul testi (ilk kurulumdan, ~20 dakika), 7. Yedek, geçiş ve geri dönüş planı, 8. Değişiklik özeti (+2 more)

### Community 47 - "xss-scan.js"
Cohesion: 0.20
Nodes (9): fs, http, iso(), path, pw, R, seed(), srv (+1 more)

### Community 48 - "Finans Takip — Denetim Raporu #3"
Cohesion: 0.33
Nodes (5): 1. Hesaplama ve veri hataları (düzeltildi), 2. Eklenen özellikler, 3. Arayüz / erişilebilirlik taraması, 4. Bilinen sınırlar (açık), Finans Takip — Denetim Raporu #3

### Community 50 - "sw.js"
Cohesion: 0.22
Nodes (8): ASSETS, fold(), guess(), localDay(), money(), showDue(), showMove(), title()

### Community 53 - "qc-push.test.js"
Cohesion: 0.15
Nodes (9): ACCS, fs, http, path, pw, R, srv, TYPES (+1 more)

### Community 54 - "qc-gelisim.test.js"
Cohesion: 0.16
Nodes (14): at(), bank(), card(), fs, http, open(), path, pw (+6 more)

### Community 55 - "qc-guven.test.js"
Cohesion: 0.17
Nodes (10): fs, http, path, pw, R, S0(), srv, T0 (+2 more)

### Community 56 - "qc-kart-butce.test.js"
Cohesion: 0.13
Nodes (10): ACC, fs, http, path, pw, R, S0, srv (+2 more)

### Community 57 - "date-math.test.js"
Cohesion: 0.16
Nodes (6): Hesaplama / Render / Entegrasyon Fonksiyonları, addMonths(), routeTxn(), sharedAccount(), td(), reconcileInstallments()

### Community 58 - "qc-ios.test.js"
Cohesion: 0.17
Nodes (9): FIRST(), fs, http, open(), path, pw, R, srv (+1 more)

### Community 59 - "quality-regression.test.js"
Cohesion: 0.22
Nodes (4): escAttrT(), escT(), jsAttrT(), ok()

### Community 60 - "Finans Takip — Çok Ajanlı Denetim Raporu #2"
Cohesion: 0.22
Nodes (9): Ayıklanan Yanlış Pozitifler (ajan hataları), Bu Turda Uygulanan Düzeltmeler (1–5), Finans Takip — Çok Ajanlı Denetim Raporu #2, Kritik / Yüksek — Doğrulanmış Gerçek Bulgular, Orta / Düşük — Doğrulanmış (Açık), Skor Tablosu (doğrulanmış), Sonraki Öneriler (açık), parseMoney() (+1 more)

### Community 61 - "Diğer Bulgular"
Cohesion: 0.17
Nodes (12): Diğer Bulgular, FT-006, FT-007, FT-008, FT-009, FT-010, FT-011, FT-012 (+4 more)

### Community 62 - "qc-sms-raw.test.js"
Cohesion: 0.14
Nodes (9): ACC, fs, http, path, pw, R, RECV, srv (+1 more)

### Community 63 - "qc-cards.test.js"
Cohesion: 0.17
Nodes (8): fs, http, path, pw, R, srv, TYPES, USERS

### Community 64 - "1. Uygulama Envanteri"
Cohesion: 0.25
Nodes (7): 1. Uygulama Envanteri, Butonlar, Düzeltme Sonrası Regresyon Listesi, Finans Takip QA / PWA / Finansal Hesaplama Denetimi, Formlar ve Alanlar, localStorage Anahtarları, Sayfalar

### Community 65 - "ui-scan.js"
Cohesion: 0.18
Nodes (9): fs, http, iso(), path, pw, R, seed(), srv (+1 more)

### Community 66 - "qc-files.test.js"
Cohesion: 0.17
Nodes (8): fs, http, path, pw, R, srv, today, TYPES

### Community 67 - "qc-stmt-format.test.js"
Cohesion: 0.17
Nodes (9): fs, http, LINES, path, pw, R, SEED, srv (+1 more)

### Community 68 - "Kritik Finans Hataları"
Cohesion: 0.33
Nodes (6): FT-001, FT-002, FT-003, FT-004, FT-005, Kritik Finans Hataları

### Community 69 - "ref_fs"
Cohesion: 0.20
Nodes (6): fs, http, path, pw, R, srv

### Community 70 - "qc-notify.test.js"
Cohesion: 0.20
Nodes (6): fs, http, path, pw, R, srv

### Community 71 - "ref_http"
Cohesion: 0.25
Nodes (3): crypto, http, RFC-8291

### Community 72 - "receipt-e2e.test.js"
Cohesion: 0.25
Nodes (4): crypto, http, mock, reply

## Knowledge Gaps
- **6 isolated node(s):** `RFC-8291`, `RFC-8030`, `RFC-8292`, `RFC-8291`, `RFC-8291` (+1 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 888 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Hesaplama / Render / Entegrasyon Fonksiyonları` connect `date-math.test.js` to `Diğer Bulgular`, `1. Uygulama Envanteri`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **What connects `RFC-8291`, `RFC-8030`, `RFC-8292` to the rest of the system?**
  _6 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `index.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05842259006815969 - nodes in this community are weakly interconnected._
- **Why does `validDate()` connect `Diğer Bulgular` to `date-math.test.js`, `quality-regression.test.js`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._
- **Should `bank-sms.test.js` be split into smaller, more focused modules?**
  _Cohesion score 0.11764705882352941 - nodes in this community are weakly interconnected._
- **Why does `reconcileInstallments()` connect `date-math.test.js` to `quality-regression.test.js`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `gmail-script.test.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05365853658536585 - nodes in this community are weakly interconnected._