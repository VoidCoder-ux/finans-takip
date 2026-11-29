// Usage: node tests/email-extract.test.js
// Sunucu: banka e-postasından işlem satırının ayıklanması (worker/src/sms.js extractEmail). Sunucu ve ağ gerekmez.
// Banka işlem cümlesiyle kampanya cümlesini ("… chip-para kazandınız", "son ödeme tarihine kadar", "%2 puan") aynı paragrafa
// yazabilir: kampanya cümlesi atılır, işlem cümlesi kalır (eskiden bütün e-posta atılıyor, harcama hiç gelmiyordu).
const path = require('path'), { pathToFileURL } = require('url');
let pass = 0, fail = 0;
function eq(label, a, e) { const ok = JSON.stringify(a) === JSON.stringify(e); ok ? pass++ : fail++; console.log((ok ? '✓' : '✗') + ' ' + label + ' => ' + JSON.stringify(a) + (ok ? '' : ' (expected ' + JSON.stringify(e) + ')')); }
(async () => {
  const { extractEmail } = await import(pathToFileURL(path.join(__dirname, '..', 'worker', 'src', 'sms.js')).href);
  const at = Date.parse('2026-11-18T09:30:00Z');
  const mail = (from, subj, body) => from + '\n' + subj + '\n<html><body><table><tr><td>' + body + '</td></tr></table><p>Bu e-posta otomatik olarak gönderilmiştir, lütfen yanıtlamayınız.</p></body></html>';
  const X = (from, subj, body) => extractEmail(mail(from, subj, body), at).split('\n');
  const chip = X('Akbank <bilgi@akbank.com>', 'Axess Harcama Bildirimi', "<p>Sayın AYŞE YILMAZ,</p><p>1234 ile biten Axess kartınızla MIGROS'tan 245,90 TL harcama yapılmıştır. Bu harcamanızdan 2,46 TL chip-para kazandınız.</p>");
  eq('chip-para cümlesi aynı paragrafta: işlem kalır, kampanya atılır', [chip.some(l => l === "1234 ile biten Axess kartınızla MIGROS'tan 245,90 TL harcama yapılmıştır."), chip.some(l => /kazand/.test(l))], [true, false]);
  const kadar = X('Garanti BBVA <bilgi@garantibbva.com.tr>', 'Harcama', "<p>Bonus kartınızla TEKNOSA'dan 12.000,00 TL tutarında 6 taksitli harcama yapılmıştır. Taksitleriniz son ödeme tarihine kadar ekstrenize yansıyacaktır.</p>");
  eq('"kadar" geçen ikinci cümle: taksitli harcama kalır', [kadar.some(l => /TEKNOSA'dan 12\.000,00 TL tutarında 6 taksitli harcama yapılmıştır\.$/.test(l)), kadar.some(l => /kadar/.test(l))], [true, false]);
  const yuzde = X('Yapı Kredi <bilgi@yapikredi.com.tr>', 'Harcama', "<p>World kartınızla SHELL'den 1.250,00 TL harcama yapılmıştır; %2 worldpuan kazandınız.</p>");
  eq('noktalı virgülle eklenen "%2 puan": harcama kalır', [yuzde.some(l => /SHELL'den 1\.250,00 TL harcama yapılmıştır;?$/.test(l)), yuzde.some(l => /worldpuan/.test(l))], [true, false]);
  const unvan = X('Akbank <bilgi@akbank.com>', 'Harcama', '<p>Axess kartınızla MIGROS TICARET A.Ş. isyerinde 245,90 TL harcama yapılmıştır. 2,46 TL chip-para kazandınız.</p>');
  eq('unvandaki nokta cümle sanılmaz ("A.Ş. isyerinde")', unvan.some(l => l === 'Axess kartınızla MIGROS TICARET A.Ş. isyerinde 245,90 TL harcama yapılmıştır.'), true);
  // Yalnız kampanya olan e-posta yine hiç alınmaz
  eq('yalnız kampanya: alınmaz', extractEmail(mail('Akbank <kampanya@akbank.com>', 'Size özel fırsat!', "<p>Axess kartınızla market alışverişlerinizde 250 TL'ye varan chip-para kazanın!</p>"), at), '');
  // Düz işlem e-postası değişmez
  eq('düz işlem e-postası', X('Akbank <bilgi@akbank.com>', 'Harcama', "<p>1234 ile biten Axess kartınızla MIGROS'tan 245,90 TL harcama yapılmıştır.</p>"), ['Akbank', 'Harcama', "1234 ile biten Axess kartınızla MIGROS'tan 245,90 TL harcama yapılmıştır.", 'E-posta tarihi: 18.11.2026 12:30']);
  // Harcama bildirimi yalnız gerçekleşmiş harekete (isMovement): gerçek örnekler ve kullanıcının yok sayılan reklam SMS'leri
  const { isMovement } = await import(pathToFileURL(path.join(__dirname, '..', 'worker', 'src', 'sms.js')).href);
  const real = ['3141 ile biten kartinizla BIM BIM-T101-MERKEZ firmasindan 1.228,45 TL islem yapilmistir. Kullanilabilir limit : 2.857,69 TL Tarih:28.11.2026 Saat:17:44 B016',
    'AKBANK HABERCİ\nKredi kartı harcamanız\n5358 ile biten Axess Asıl, 967.88 TL tutarında BENZIN ISTASYONU harcaması temassız olarak yapılmıştır. 5,930.56 TL limitiniz kalmıştır.',
    'Hesabiniza 18.11.2026 tarihinde 45.000,00 TL MAAS ODEMESI yatirilmistir.', 'Hesabinizdan MEHMET KAYA adina 3.000 TL EFT gonderilmistir.'];
  const ads = ['5550000000 nolu hattiniza ait 20.11.2026 tarihli faturaniz 297 TL olup son odeme tarihi 01.12.2026 dir. Odeme yaptiysaniz dikkate almayiniz. B002',
    "Degerli Akbankli, emekli yakinlariniza hediyenizi hazirladik ve maas promosyonlarini 35.000 TL'ye cikardik. 20.000 TL chip-para kazansinlar. Ucretsiz SMS almak istemiyorsaniz 'smsistemiyorum' yazip 8885'e gonderebilirsiniz.",
    'Degerli Akbankli, bireysel kredi kartiniz ile yapacaginiz toplam 5.000 TL ve uzeri akaryakit harcamaniza 250 TL chip-para sizi bekliyor. Son gun: 30 Kasim.',
    "KOD: SUPER250! Trendyol'da 2000 TL ve üzeri alışverişine 250 TL indirim! SMS iptal için TYR yazıp 6235'e gönder. B002",
    "11.11'e Özel 1 ALANA 1 BEDAVA fırsatı, her 2.500 TL'lik alışverişine çekiliş hakkı kazanabilirsin! Ret: FLO>3525"];
  eq('gerçekleşmiş hareket: bildirim', real.map(isMovement), [true, true, true, true]);
  eq('reklam ve fatura hatırlatması: bildirim yok', ads.map(isMovement), [false, false, false, false, false]);
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
