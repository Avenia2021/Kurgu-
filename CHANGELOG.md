# Değişiklikler

En yeni sürüm üsttedir. Sende kurulu olanı `kurgu --version` yazar. Sürüm değişince
`kurgu install-skill --claude --antigravity` komutunu yeniden çalıştır ki ajanlar yeni özellikleri öğrensin.

## 2.51.0 (2026-12-30)

- **Çizilen el yazı yazabiliyor:** Kalem, fırça ya da bıçak parmakların arasında gerçek gibi duruyor, ucu tam yazılan yere geliyor. Eskiden kalem elin altında kayboluyordu.
- **El, hazır bir çizimi tutabiliyor:** Ayrı çizilmiş bir telefon ya da kart avuca konuyor, parmaklar üstüne geliyor. Eldeki poşet sallanabiliyor.

## 2.50.0 (2026-12-30)

- **Çizilen el artık telefon tutabiliyor:** Telefon, fotoğraf ya da kart avuçta duruyor; başparmak ve dört parmak kenarlarından sarıyor, ekran okunuyor. Eskiden parmaklar kenarda kopuk kopuk duruyordu.
- **Sahneler birbirini tutuyor:** Büyüyen bir şey (mesaj yığını, fiş, duvardaki notlar) tek parça olarak çiziliyor ve her sahne onu kullanıyor; sonraki sahnede azalmış olarak dönmüyor.
- **Süre tutuyor:** 15 saniye istenen film en çok 0,75 saniye sapabiliyor, daha fazlası düzelttiriliyor. Eskiden pay iki saniyeyi geçiyordu.

## 2.49.0 (2026-12-30)

- **Yalnız sesi değişen sahne birkaç saniyede hazır:** Eskiden bir sesi yarım saniye kaydırmak bile sahnenin bütün karelerini yeniden çizdiriyordu. Artık resimler olduğu gibi kalıyor, yalnız ses yenileniyor.
- **Metal daha hızlı çiziliyor:** Saat kasası, çark, kadran gibi yuvarlak metal şeyler üç kat hızlı.
- **Unutulan çizimi Kurgu tamamlıyor:** Yapay zekâ bir sahnenin kodunu değiştirip çizdirmeyi unutursa Kurgu bunu ona sormadan kendisi yapıyor. Yalnız çizilemeyen sahne ona dönüyor.

## 2.48.0 (2026-12-30)

- **Çizimler artık yalnız kâğıttan değil:** Yapay zekânın elinde pirinç, altın, bakır, çelik, demir, tahta, deri, taş, kumaş, emaye, plastik, lastik ve cam var; hepsi ışığı kendine göre alıyor (`k.stuff`). Dönen dişli çarklar (`k.gear`) ve yerin ışığı (`k.lamp`) da hazır.
- **Film neyi anlattığını gösteriyor:** Yapılan, satılan ya da onarılan şey en geç filmin ortasına kadar bütün halde görünüyor. İlk izleyen, konsepti okumadan önce filmin ne hakkında olduğunu yalnız resimlerden söylemeye çalışıyor; söyleyemezse ilk kusur bu oluyor. Baştan sona tek renk film de kusur sayılıyor.
- **İstenen süre tutuluyor:** "15 saniye olsun" denince fikirlerin hepsi 15 saniyelik geliyor. Eskiden çeşit olsun diye 18, 22, 28 saniyelikler de çıkıyordu.
- **Yarıda kalan fikir işi sürüyor:** Kurgu ya da bilgisayar kapanınca, ya da iş durdurulunca Stüdyo'da "Sürdür" düğmesi çıkıyor. Çekimlere bakıldıkça notlar hemen yazılıyor, bu yüzden bakılanlara bir daha bakılmıyor.

## 2.47.0 (2026-12-28)

- **Hesaplar doğrudan bağlanıyor:** Takvim'deki "Hesap bağla" ile Instagram, Facebook, YouTube, LinkedIn ve TikTok hesapları panele uğramadan bağlanıyor. Platformun sayfasından alınan iki kod bir kez yazılıyor, giriş kullanıcının kendi tarayıcısında yapılıyor, gerisi kendiliğinden geliyor. Gelmezse adres çubuğundaki adresi yapıştırmak yetiyor. Meta ve LinkedIn'de hazır anahtar da yapıştırılabiliyor.
- **Süresi dolan giriş** aynı yerden, "Yeniden bağla" ile yenileniyor. Hesap aynı hesap kalıyor, takvimde bekleyen filmler yerinde duruyor. İsteyen için "Panelden al" da duruyor.
- **Stüdyo'nun çekim yazısı anlaşılır oldu:** "72 çekimin 0 tanesini tanıyorum" yerine çekimlerin orada olduğunu, yapay zekânın kaçını izlediğini ayrı ayrı söylüyor.

## 2.46.0 (2026-12-27)

- **Baştan dizilen film c1'den başlıyor:** `clear` ile boşaltılan çizelgede kliplerin, yazıların ve müziğin numaraları artık baştan veriliyor. Eskiden kaldığı yerden sürüyordu: filmi baştan dizen yapay zekâ "c1" deyince ya hata alıyor ya da başka bir klibi değiştiriyordu. Eski film yazışmalarında hata veren komutların dörtte biri bundandı.

## 2.45.0 (2026-12-27)

- **Fikirler aynı yerden başlamasın:** Yeni fikirler için çekilen kura artık klasörde hatırlanıyor. Filmin biçimi, kimin anlattığı ve uyulacak kural, listenin hepsi çıkmadan bir daha gelmiyor; eskiden beşinci turda çekilen biçimlerin yarısı daha önce çıkmış oluyordu.
- **Başka başka görünüşler:** Kuraya, çizilen filmin nasıl görüneceği de eklendi: kara tahtada tebeşir, iki renk baskı, kumaşta dikiş, vitray, mürekkep, ışıklı pano gibi 18 görünüş. Kendi hallerine kalınca çoğu kâğıt kesiyordu.

## 2.44.0 (2026-12-27)

- **Çizimin kendi sesi gürültü sayılmıyor:** `review`, `k.bed` ile konan rüzgârı, sokağı ya da ateşi "gürültü" sanıp `denoise` öneriyordu; izleyenler de bunu kusur diye yazıyordu. Çizilen filmde artık gürültü ve uğultu notu çıkmıyor, çekilen videoda aynen duruyor.
- **Meşgul bilgisayarda yazma hatası:** Proje dosyası sürekli okunurken üstüne yazılamayıp "başka bir programda açık" denebiliyordu. Kurgu artık 5 saniye boyunca sık sık deniyor.

## 2.43.0 (2026-12-27)

- **Çizimde okunmayan yazı kalmasın:** Kurgu, `k.say` ile yazılan her yazının ekranda en büyük halini ölçüyor. Telefonda okunmayacak kadar küçük kalanları ve hiçbir an kareye bütünüyle girmeyenleri adıyla söylüyor.

## 2.42.0 (2026-12-27)

- **Ortada da donmayan, susmayan filmler:** `review` çizilen filmde bir saniyeden uzun kıpırtısız kalan her yeri ve 0,6 saniyeden uzun her sessizliği saniyesiyle söylüyor. Eski deneme filmlerini izleyenlerin en sık bulduğu iki kusur bunlardı.

## 2.41.0 (2026-12-27)

- **Sonu donmayan filmler:** Çizimle biten bir filmde son görüntü bir saniyeden uzun kıpırtısız kalıyorsa `review` bunu, ne kadarının sessiz geçtiğiyle birlikte söylüyor. Eski deneme filmlerinin üçte biri böyle bitiyordu.
- **Asıl an gözden kaçmasın:** Yapay zekâ artık filmin vardığı anı büyük, ortada, en az yarım saniye ve kendi sesiyle göstermesi gerektiğini baştan biliyor.

## 2.40.0 (2026-12-27)

- **Değiştir ve bak, tek seferde:** Yapay zekâ bir çizimi değiştirip hemen ardından belli saniyelerine baktığında ikisi birlikte yapılıyor. Ölçümde 8,6 saniye yerine 5 saniye sürdü; okuyacağı resim de bir tane azaldı.

## 2.39.0 (2026-12-26)

- **Daha dikkatli karşılaştırma:** Süre verdiğin filmde her turda eski ve yeni hali karşılaştıran yapay zekâ, artık önce ikisinde de gördüğünü sahne sahne sayıyor. Kopup geri gelen bir şeyi ya da kaybolan bir yazıyı kaçırması zorlaşıyor.

## 2.38.0 (2026-12-26)

- **Çizim düzeltmeleri daha hızlı:** Yapay zekâ bir çizimin birkaç yerini art arda değiştirdiğinde hepsi tek seferde yapılıp bir kez gösteriliyor. Ölçümde dört değişiklik 18 saniye yerine 5 saniye sürdü.

## 2.37.0 (2026-12-26)

- **Daha özenli çizim:** Stüdyoda en az bir saat verdiğin, en az dört çizim sahnesi olan filmi artık birkaç yapay zekâ birlikte çiziyor: biri ilk sahneyi ve ortak parçaları çizip ötekilere anlatıyor, kalan sahneler aynı anda çiziliyor, sonra birleştiriliyor. Aboneliğinin sınırından daha çok yer.
- Kullanım sınırı uzun süre açılmayacaksa stüdyo açılacağı günü ve saati de yazıyor.

## 2.36.0 (2026-12-26)

- **Sahne sahne çizim:** Çizilen bir filmin ilk hali taslak gibi kalırsa stüdyo sahneleri tek tek, baştan çizdirir. En çok ChatGPT'nin filmlerine yarar; o filmler daha uzun sürer. Özenle çizilmiş film bu adımı atlar.

## 2.35.0 (2026-12-26)

- **Yerin sesi:** Çizimlere altta sürüp giden hazır ortam sesi geldi (`k.bed`): rüzgâr, sokak, gece, oda, yağmur, ateş.
- **Kesik kesik ses söylenir:** `review`, tek tek kısa ama toplamı filmin üçte birini bulan sessizlikleri saniyeleriyle söyler.
- **Çizime kamera öğüdü yok:** `review` elle çizilmiş sahneye artık "titriyor, sabitle" ya da "rengi kaymış" demez.

## 2.34.0 (2026-12-26)

- **Geri gelen şeyler görülür:** Bir sahnede koparılan, yenen ya da silinen şey sonraki sahnede yerine gelmişse filmi izleyen bunu artık söyler. İzleyen, kusurlardan önce her sahnede ne gördüğünü sayarak yazar.

## 2.33.0 (2026-12-26)

- **Taşan yazı söylenir:** Çizimde bir kâğıdın ya da tabelanın kenarından taşan yazıyı Kurgu ölçer ve çizene adıyla söyler (`k.say`, `k.cut`). Gözle yazınca yapay zekâlar bunu fark etmiyordu.

## 2.32.0 (2026-12-26)

- **Çizimlerde hazır el:** Uzanır, gösterir, iki parmağıyla tutar, kavrar; açılıp kapanır, tuttuğu şey onunla gider, kolu hep karenin dışından gelir (`k.hand`). Yapay zekâ onu yalnız yerine koyar; her filmde sıfırdan çizince oyuncak ya da tahta gibi duruyordu.

## 2.31.0 (2026-12-25)

- **Süre verilen film yamanmaz, yeniden çizilir:** Turlarda zayıf bulunan sahnenin yalnız yeri ya da rengi değişmesin diye, yapandan onu kendi çizimi olarak baştan yazması istenir.
- Film hâlâ tek yerden bakıyorsa bu, düzelene kadar her turda söylenir.

## 2.30.0 (2026-12-25)

- **Tek yerde kalan film geri döner:** Fikir en az dört çizilen sahne istiyor ama film onları hep aynı yerden gösteriyorsa, Kurgu bunu kendisi ölçer ve filmi yapana düzelttirir. En çok ChatGPT'nin filmlerinde işe yarar.

## 2.29.0 (2026-12-25)

- **Fikirler izleyecek kişiden başlar:** Yapay zekâ önce bunu kimin, nerede, ne yaparken göreceğini yazar; listesinin en az üçte biri o andan yola çıkar. Post fikirleri de öyle.
- Çizimler telefonda gündüz de seçilecek kadar aydınlık: gece sahnesinde de büyük ve parlak bir şey olur. Kodla kaba çıkan büyük eller ve bedenler yerine eşyalar, hayvanlar ve gölgeler oynar.
- Tabelanın, kâğıdın, ekranın üstündeki yazı kenarından taşmaz: `k.say(..., { box })` sığana kadar böler ve küçültür. Filmi ilk izleyen de taşan yazıyı arar.

## 2.28.0 (2026-12-25)

- **Çizimlerde kamera:** `k.camera` ile çizilen bir yer uzaktan, yakından ve yanından kayarak görünür; kenarı hiç açılmaz, yazılar yerinde kalır. Fikirler artık her
  sahnede nereden bakıldığını da söyler, filmi ilk kez izleyen de aynı yerden uzun süre bakan sahneyi zayıf sayar.

## 2.27.0 (2026-12-25)

- **Sıfırdan post:** Stüdyo'da "Post fikri üret". Tek görsel ya da kaydırmalı en çok 10 görsel; kare, 4:5 ya da 9:16. Klasörde hiç çekim olmasa da olur: görselleri yapay zekâ
  kendisi çizer, postu ilk kez gören biri telefondaki boyunda bakar, bulduğu düzeltilir. Tam boy PNG olarak `Bitenler` klasörüne gider, eskisinin üstüne yazılmaz.
- Biten postun görselleri yan yana durur. "Düzenle" ile rengini ve yazısını kendin değiştirirsin, "Bu postta ne değişsin?" kutusuna yazarak değiştirtirsin.
- Postu takvimden paylaşmak daha yok; görselleri klasöründen alırsın.

## 2.26.0 (2026-12-25)

- **Saatlerce uğraşma:** Stüdyo'da filmin yanında süre seçersin: bir kez, 1 saat, 3 saat ya da sabaha kadar. Süre boyunca yeniden dener, filmi ilk kez gören biri eski ve yeni
  hali karşılaştırır, yalnız daha iyisi kalır. "Bu yeter, bitir" ile erken bitirirsin. Biten bir filme de "Daha iyisini ara" diyebilirsin. Üst üste üç deneme daha iyi olmazsa erken biter.
- **Ses üret:** Solda, dosyaların altında. Yazdığın sözü okutur, efekt ve müzik yapar. ElevenLabs hesabının anahtarını kendin girersin, şifreli durur. Yapay zekâ ses
  önerebilir, ama her yeni ses için senin onayın gerekir. Aynı ses ikinci kez kredi yemez.
- **Düzenlenebilir çizimler:** Soldaki bir çizime sağ tıklayıp "Düzenle" deyince renkleri, boyu ve öteki ayarları değişir; onu kullanan sahneler de yenilenir. "Canlandır"
  onu sohbete koyar. Çizilen bir kişi ya da eşya başka sahnelerde yeniden kullanılabilir.
- Yapay zekâların tek başına izleyebileceği kurulum anlatımı: `INSTALL.md`.

## 2.25.0 (2026-12-25)

- **Soldaki dosyalara filtre:** Hepsi, Video, Foto, Ses, Çizim. Yalnız klasörde bulunan türler görünür.
- **Çizilen sahneler daha çabuk hazır:** 12 saniyelik bir sahnenin kaydı 69 yerine 37 saniye sürdü, görüntü gözle ayırt edilmez.
- **Stüdyo'da Claude daha hızlı:** önce taslağı çizip bakar, istenmeyen biçimi yapmaz. Denemedeki 12 saniyelik film 50 dakikada bitmezken yarım saatte bitti.
- Çizimlerde arka plan tek renk bırakılmaz, sahnenin geçtiği yer çizilir.

## 2.24.0 (2026-12-25)

**Sohbette hazır komutlar.** Kutuya `/` yazınca liste açılır; Claude, ChatGPT ve Gemini'de aynıdır.

- `/izle`: filmi ilk kez gören biri gibi izler, sıkıcı ve bozuk yerleri söyler.
- `/düzelt`: bütün kusurları bulup onarır.
- `/kısalt 15`: filmi kısaltır, en iyi yerleri kalır, eskisini saklar.
- `/farklı`: aynı malzemeden bambaşka bir film yapar, eskisini saklar.
- `/fikir`: bu film için şaşırtıcı üç fikir verir, hiçbir şeyi değiştirmez.
- Döngünün içinde de olurlar: `/döngü 1 saat /düzelt`. `/yardım` hepsini sayar.

**Yapılmayan iş "yaptım" diye geçmez.** Yapay zekânın değişikliği olmamış ve film aynı kalmışsa, Kurgu ona nedenini söyleyip bir kez daha yaptırır.

## 2.23.0 (2026-12-25)

- **Çizilen filmlerde hazır oyuncu:** yüzü, kolları, bacakları ve gölgesi olan, yürüyen, zıplayan, şaşıran, kızan bir karakter (`k.figure`). Gövdesini yapay
  zekâ kendi de çizebilir; kılavuz onu her filmde başka biri yapmasını ister.
- **Sahnelerin bir yeri olur:** kılavuz en az üç katman ister, boş duvarın önünde tek çizgi olmaz.

## 2.22.0 (2026-12-25)

**Stüdyo aynı işi daha az dönüp dolaşarak yapar.**

- **Düzeltilen filme aynı izleyen kaldığı yerden bakar.** Filmi baştan tanımaz, bulduklarının düzelip düzelmediğine ve değişen yerlere bakar. İkinci izleme
  denemelerde neredeyse yarı yarıya kısaldı.
- **Sık çıkan kusurlar baştan önlenir:** kesimde zıplayan arka plan, okunmadan geçen son yazı, film bitmeden susan ses, efektlerin altında kaybolan müzik.
- **Sarsıntı (`k.shake`) hazır parça oldu:** resim sallanırken kenarında siyah şerit açılmaz. Hazır gıcırtı sesi de öbürleri kadar duyulur.

## 2.21.0 (2026-12-25)

**Stüdyo'nun filmleri daha güzel.**

- **Kusursuz ama sıkıcı film geçmez.** Filmi ilk kez izleyen artık yalnız hata aramaz: insanın hangi saniyede başka videoya geçeceğini, hangi sahnenin
  konseptteki şakayı ya da sürprizi anlatamadığını söyler. O sahne kısaltılmaz, yeniden yapılır.
- **Düzeltilen film bir kez daha izlenir.** Başka bir göz, bulunanların gerçekten düzelip düzelmediğine ve düzeltirken bir şeyin bozulup bozulmadığına bakar.

- **Çizilen sahneler elde yapılmış gibi durur.** Yapay zekânın elinde hazır parçalar var: dokulu kâğıt, gölgeli kesim, her zeminde okunan yazı, göz kırpan
  karakter, ağırlığı olan zıplama, küçük sesler ve melodi.
- **Bozuk ya da eski çizimle film bitmez.** Çizimi bozan değişiklik saklanmaz. Kodu değişip yeniden yapılmamış çizim ve konseptte ses varken sessiz kalan film
  düzeltmeye geri gider.
- **ChatGPT, Stüdyo'nun filmlerinde daha uzun düşünür.** Sohbetteki hızı aynıdır.

## 2.20.0 (2026-12-24)

**Sohbette döngü.** Bir iş verirsin, sen yokken tur tur sürer. Claude, ChatGPT ve Gemini'de aynı çalışır.

- **`/döngü 2 saat videoyu iyileştir`**, `/döngü 5 tur ...` ya da `/döngü 23:30 ...`. Her turda videonun o anki haline bakar, en çok fark edecek şeyi yapar, sonucu
  denetler. Yapacak bir şey kalmayınca kendisi biter. Süre ya da tur yazmazsan en çok 10 tur ya da 2 saat sürer.
- **`/dur`** eldeki turu bitirip durur; gönder düğmesinin yerindeki Durdur hemen keser. Döngü sürerken yazdığın mesaj sıradaki turdan önce cevaplanır.
- **Sen yokken takılmaz.** Kullanım sınırı dolunca açılmasını bekler. Cevapsız kalan soru beş dakika sonra "hayır" sayılır. Bilgisayar o sırada uyumaz.
- **Stüdyo'da da var:** `/döngü 3 film hepsi kısa ve komik olsun`. Yazdığın istek döngünün bütün fikirlerine geçer.

**Fikirler daha özgün.**

- **Önce çok, sonra az.** Fikirci ilk adımda yalnız uzun bir liste yazar, ikinci adımda kendi listesini eler ve en iyilerini saklar. Herkesin yapacağı filmler baştan yasaktır.
- **Her seferinde başka yerden başlar.** Kurgu ona kurayla biçim, anlatan ve kural verir ("bir mahkeme / eşyanın kendisi anlatıyor / her kesim bir sesin üstünde").
- **Seni öğrenir.** Hangi fikri seçtiğini, hangisini sildiğini, bitmiş filmde neyi değiştirttiğini görür.

## 2.19.0 (2026-12-24)

**Yapay zekâlar daha az bekletiyor.** 5 saniyelik uydurma bir deneme filminde, filmi yapma kısmı Gemini'de 26 dakikadan 14,5 dakikaya, ChatGPT'de 1,5 dakikadan
1-1,5 dakikaya indi. Bunlar birer ikişer denemedir; her filmde süre değişir.

- **Bir seferde birkaç komut.** Claude, ChatGPT ve Gemini artık on ayrı bakış için on kez gidip gelmiyor, hepsini birden istiyor.
- **Hazır bilgiyle başlar.** Filmi yapan, çekim notlarını; filmi ilk kez izleyen göz de filmin karelerini ve kusur listesini baştan görür.
- **Küçük çekimden küçük film çıkmaz.** Stüdyo'nun filmleri çekim küçük olsa da Full HD başlar; yazılar ve çizimler net kalır.
- **Uzunluk ölçülür.** Film, konsepttekinden belirgin uzun ya da kısaysa Kurgu bunu kendisi görür ve düzelttirir.
- ChatGPT ile yapılan film bazen "çizelge boş kaldı" diye bitiyordu ya da fikir saklanmıyordu. Düzeltildi.

## 2.18.0 (2026-12-24)

**ChatGPT ve Gemini de çalışabiliyor.** Sohbetin ve Stüdyo'nun üstündeki kutudan kimin çalışacağını seçersin: Claude, ChatGPT ya da Gemini. Sohbet, fikirler,
filmler, filmi ilk kez izleyen göz ve paylaşım metni seçtiğine geçer.

- **Kendi aboneliğinle.** ChatGPT bilgisayarındaki ChatGPT uygulamasının, Gemini Google'ın `agy` programının hesabını kullanır. Anahtar girmezsin, ayrıca para istenmez.
- **Önce sorar.** ChatGPT'yi ya da Gemini'yi ilk seçişinde neyin nereye gideceği yazar; "çalışsın" demeden hiçbir şey gitmez. Videoların kendisi verilmez.
- **Serbest kod üçünde de var.** Açıksa üçü de kendi programlarını yazıp çalıştırabilir, her birinin kendi denetimiyle.
- **Serbest kod kapalıyken kapalı.** Google'ın programı dosyaya yazarken izin sormuyor. Bu yüzden her adımından önce Kurgu bakar ve "hayır" der. Aynı
  kapı artık videolarını izleyen Neon'un önünde de duruyor.
- **Uzun işler yarıda kalmaz.** ChatGPT ve Gemini uzun süren bir komutta iki üç dakika sonra vazgeçiyordu. Artık sonunu bekliyorlar.
- **Seçimin klasörde kalır.** Bir klasörde ChatGPT'yi seçmen ötekini değiştirmez.
- **Konuşma yarıda kalmaz.** Birinden ötekine geçince önceki konuşma yenisine anlatılır; cevabın üstünde kimden geldiği yazar.
- Birinin sınırı dolunca iş kendiliğinden ötekine geçmez: kimin göreceğine sen karar verirsin.
- Başka görüntünün üstüne konan çizimler diskte çok daha az yer tutar: 5 saniyelik grenli bir çizim 1 GB'tı, şimdi 100 MB kadar.

## 2.17.0 (2026-12-24)

**Paylaşma ve takvim Kurgu'nun içinde.** Üstteki "Takvim" düğmesinden açılır. Instagram, Facebook, YouTube, LinkedIn ve TikTok.

- **Hesapları panelden al.** Sosyal medya panelinde bağlı hesaplar bir düğmeyle buraya gelir. Panele dokunulmaz; hesaplara giriş ve yenileme orada
  yapılır. Anahtarlar bu bilgisayarda, senin Windows kullanıcına kilitli durur.
- **Paylaş.** Her bitmiş filmin yanında bir "Paylaş" düğmesi var: hesapları seç, metni sen yaz ya da Claude yazsın, "şimdi" de ya da bir gün seç.
  Dikey film Instagram, Facebook ve TikTok'a, yatay film YouTube ve LinkedIn'e gider; istersen değiştirirsin.
- **Kurallar.** "Her salı 19:00, eğlenceli bir ürün filmi" gibi. Kurgu filmi birkaç gün önceden yapar, aynı fikri tekrarlamaz, metnini yazar ve onayını
  bekler. Güvendiğin kuralı "Kendiliğinden paylaş" diye değiştirebilirsin. "Başka film yap" ve "Bu seferi geç" de var.
- **Sen onaylamadan hiçbir şey paylaşılmaz**, aynı film iki kez gitmez. İnternet koparsa Kurgu önce sayfaya sorar, belli değilse sana söyler.
- **Pencere kapalıyken de.** Bekleyen paylaşım ya da açık kural varken Kurgu arkada kalır. İstersen bilgisayar açılınca kendiliğinden başlar;
  bunu yalnız sen açarsın.
- TikTok videoyu taslak olarak alır, yayınlamayı telefonunda sen bitirirsin.
- **Serbest kod artık sohbette de.** "Çizelge" ekranındaki Claude da kendi programlarını yazıp çalıştırabilir. Sohbetin üstündeki "Serbest kodu aç" düğmesinden
  açılır; istersen bundan sonraki bütün klasörlerde açık gelir. Yaptıkları klasöründeki `Cizimler` klasöründe durur.

## 2.16.0 (2026-12-24)

**Claude artık çizebiliyor ve müzik yazabiliyor, her yerde.** Kameranın çekmediği bir sahneyi, hareketli bir haritayı, küçük bir oyunu, kâğıttan bir masalı ya
da kısa bir melodiyi kod olarak yazar; Kurgu onu kare kare çizip videona koyar.

- **Kapalı alan.** Yazdığı kod hiçbir dosyana, başka programa ve internete ulaşamayan bir yerde çalışır. Bu yüzden izin sormaz. Edge ya da Chrome
  olması yeter.
- **Stüdyo'nun üçüncü yolu.** "Filmler nasıl yapılsın?" sorusunda artık üç seçenek var: kapalı alan, serbest kod, çizimsiz. Alttaki "Yol"
  düğmesinden istediğin an değiştirirsin; daha önce seçtiğin yol olduğu gibi durur.
- **"Çizelge" ekranında da.** Sağdaki Claude'a "şuraya tarlanın kuş bakışı bir haritasını çiz, drone üstünden geçsin" diyebilirsin. Çizim, klibin
  üstüne saydam da konabilir.
- **Fotoğrafların, tek karelerin ve seslerin çizimin içinde.** Drone'un gerçek fotoğrafı oyunun içinde uçar, pervanenin gerçek sesi müziğe girer.
- **Yatay ve dikey.** Aynı çizim öteki biçim için ayrıca yapılır, ilki değişmez.
- Çizim sonradan değişince videodaki yerinde yenilenir. Komutu: `kurgu draw`
- Düzeltme: not kutusu kapanınca tuşlar hemen yeniden çalışır; hızlı yazınca bir tuş boşa gitmez.

## 2.15.0 (2026-12-24)

**Stüdyo.** Aynı çekimlerden, başında durmadan birçok film. Pencerenin üstündeki "Çizelge | Stüdyo" düğmesinden açılır; kendi kurguladığın
video olduğu gibi kalır.

- **Fikirler.** "Çekimleri tanı, fikir üret" deyince Claude her dosyaya bir kez bakar, dinler, not alır; sonra bunlardan yapılabilecek
  filmleri sahne sahne yazar. Notlar kalır, aynı dosyaya bir daha bakmaz.
- **Konsept.** Bir fikre tıklayıp sağdaki Fikirci'yle konuş: "daha kısa olsun", "sonu komik bitsin". Konsept yanında değişir.
- **Üretim.** "Onayla ve yap" deyince film baştan sona yapılır. Sonra filmi hiç bilmeyen başka bir Claude onu ilk kez izler, bulduğu
  kusurlar giderilir, dosyalar istenen her biçimde (yatay, dikey, kare) hazırlanır. Sıraya istediğin kadar film koyabilirsin.
- **Üç yoldan ikisi.** Serbest kod: Claude kendi programlarını yazar, sahne çizer, müzik yapar; oyun, masal gibi filmler böyle çıkar. Yalnız sen
  "evet" dersen açılır. Çizimsiz: yalnız çekimlerin, yazılar ve Kurgu'nun kendi araçları. Üçüncü yol, Kurgu'nun kendi çizim ve müzik
  araçları, bir sonraki sürümde.
- **Döngü.** Bitiş saatini seç, "Başlat" de, git. Önce sıradaki filmleri yapar, sonra kendi bulduğu yeni fikirlerle sürer. Claude'un kullanım
  sınırı dolunca bekler, açılınca kaldığı yerden devam eder. Bilgisayar o sürede uykuya geçmez, pencere kapansa da sürer. Bir şey
  yüzünden durursa sabah nedenini ve saatini okursun.
- **Çıktılar.** Biten bütün filmler kapak resimleriyle tek yerde: izle, klasöründe göster, "Paylaşılacaklara ayır". "Değiştir" ile bitmiş bir
  filmde ne istediğini yaz, yeni hali eskisinin yanına konur. "Çizelgede aç" ile filmi kendin de düzeltebilirsin.
- Hiçbir şey kendiliğinden paylaşılmaz. Komutları: `kurgu know`, `kurgu idea`, `kurgu film`

## 2.14.0 (2026-12-23)

Claude'un videoyu daha iyi anlaması, işi bitirmesi ve paylaşılacak yere hazırlaması için on yeni araç.

- **Söylenen sözle seçme.** Saniye aramadan: "gönderiyoruz dediği yeri koy", "tekrar alalım dediği yeri çıkar". Konuşma yazıya
  dökülmüş olmalı. Komutu: `add cekim saying='ilk parça ... gönderiyoruz'`, `cut saying='tekrar alalım'`
- **Klibin yerine başka görüntü.** Süresi, ses yüksekliği ve üstündeki yazılar olduğu gibi kalır. Komutu: `replace c3 drone 4`
- **Aynı ayarlar.** Bir klibin, yazının ya da küçük görüntünün bütün ayarları ötekilere geçer. Komutu: `same c4 c5 as=c1`
- **İlk taslak.** En iyi anlar, müzik, başlık tek adımda dizilir; üstünden devam edilir, tek geri almayla gider. Komutu:
  `kurgu draft 45 --music muzik`
- **Kurgunun ayrı halleri.** Kısa hali, uzun hali ayrı durur, istenince geri açılır. Komutu: `kurgu keep kisa`, `kurgu open kisa`
- **Not.** Çizgiyi bir yere getirip "Not" düğmesine (ya da N tuşuna) bas, aklındakini yaz: "burası uzun", "müzik burada girsin". Çizelgede
  turuncu bir bayrak olur, videoda görünmez, kesim kayınca birlikte kayar. Sonra Claude'a "notlarıma bak" demen yeter. Komutu:
  `note 12.5 'burası uzun'`
- **Paylaşılacak yere uygun mu?** Instagram, TikTok, Shorts, YouTube, WhatsApp, X ve LinkedIn için boyuna, süresine ve yazıların
  uygulamanın düğmeleri altında kalıp kalmadığına bakar. Komutu: `kurgu check --for instagram`
- **Birkaç biçimde birden.** Aynı video dikey ve kare olarak da çıkar, çizelge değişmez. Komutu: `kurgu render --final --as 9:16,1:1`
- **Kapak fotoğrafı.** Kapak olabilecek anları gösterir, seçileni tam boy kaydeder. Komutu: `kurgu frame best`, `kurgu frame 12.5`
- **Yanında gidecek dosyalar.** Altyazı dosyası, YouTube bölümleri, yalnız ses, gif. Komutu: `kurgu export srt`
- Geçişin tam ortasındaki tek kareyi almak hata veriyordu; düzeldi.

## 2.13.0 (2026-12-23)

Görüntü ve hareket için on yeni araç, bir de yazı bölmesine yeni ayarlar.

- **Kadraj birini izlesin.** Yatay çekimden dikey video yaparken yürüyen kişi hep karenin içinde kalır. Komutu: `fit c1 follow=60%,40% at=2`
- **Bir anda yaklaşma.** Önemli sözde yüze yaklaşır, sonra geri döner. Komutu: `punch 4-6 60%,30% 1.4`
- **İsim yazısı.** Kişi ilk göründüğünde adı ve işi, renkli bir çizginin arkasından çıkan kutuda. Komutu:
  `name 'Ayşe Yılmaz' 'Üretim müdürü' 3-7`
- **Sayan sayı.** "0'dan 1.200 parçaya" hızla sayar, sonunda yavaşlar. Komutu: `text '# parça' 3-6 count=0..1200`
- **Düz ya da renk geçişli zemin**, başlık için. Komutu: `card #102030 3 to=#305070 before c1`
- **Üste konan görüntü kayarak gelir, gider.** Kareyi kaplayan görüntü kenardan iterek girer. Komutu: `over ... in=left out=pop`
- **Yuvarlak köşe, çerçeve, gölge.** Köşedeki küçük görüntü yuvarlak bile olur. Komutu: `over ... round=50 border=1:white shadow=40`
- **Karıştırma.** Siyah önünde çekilmiş ışık, kıvılcım, toz videonun üstüne düşer. Komutu: `over isik ... blend=screen`
- **Yazının kenarı, gölgesi, kutusunun rengi.** Yazıya tıklayınca açılan bölmede de sürgüsü var. Komutu:
  `text ... outline=4:#202020 shadow=50 box=#e06030:80`
- **Akıcı ağır çekim.** Kameranın çekmediği ara kareler çizilir, görüntü takılmaz. Uzun sürer (tam HD'de kare başına bir saniye kadar);
  çapraz hareketlerde bulanıklık olabilir. Komutu: `speed c2 0.3 smooth`

## 2.12.0 (2026-12-23)

Renk ve fotoğraf için on yeni araç. İlk altısının sürgüsü sağdaki "Görüntü" bölmesinde de var.

- **Pusu açma.** Sisli, dumanlı, kirli camın arkasından çekilmiş görüntü netleşir; cisimlerin çevresinde hale kalmaz. Komutu: `color c1 dehaze=40`
- **Karıncalanmayı giderme.** Karanlıkta telefonla çekilen görüntünün kumlanması gider, çizgiler kalır. Son hali hazırlamak uzar, onun için
  yalnız gereken parçaya. Komutu: `color c1 smooth=40`
- **Teni yumuşatma.** Göz, kaş ve saç net kalır, ten olmayan yere dokunulmaz. Komutu: `color c1 skin=30`
- **Yalnız bir renk kalsın**, gerisi gri. Komutu: `color c1 only=red`
- **Mercek eğriliği.** Drone ve aksiyon kamerasının büktüğü ufuk ve duvarlar düzelir. Komutu: `fit c1 lens=30`
- **Yatan bina, eğik çekilmiş kağıt.** Bina dik durur; köşeleri söylenen bir kağıt, ekran ya da tabela tam karşıdan görünür.
  Komutu: `photo belge upright=...`
- **Lamba titremesi.** Işığı hızla açılıp kısılan görüntü düzgün yanar; önünden geçen biri ya da açılan bir lamba titreme sayılmaz.
  Komutu: `flicker all`
- **Kendi renk görünümün.** Bir parçayı istediğin gibi renklendir, adıyla sakla; öteki parçalarda, başka videolarda ve başka
  programlarda kullan. "Hazır görünüm" listesinde de çıkar. Komutu: `kurgu cube c1 morvan`
- **Bir resmin renkleri.** Logodaki renkleri ve bir görüntünün üstünde hangi renkte yazının okunacağını söyler. Komutu: `kurgu palette logo`
- **Fotoğrafı istenen boyda ve türde alma.** Komutu: `kurgu photo all --size 1080x1080 --as webp`

## 2.11.0 (2026-12-23)

Ses ve konuşma için on yeni araç. Hepsini sohbette söylemen yeter, komutunu Claude bilir.

- **Duraklamaları kısaltma.** "Boşlukları kısalt": konuşmanın arasındaki uzun sessizlikler 0,3 saniyeye iner, yazılar birlikte kayar.
  Sessiz çekilmiş görüntülere dokunulmaz. Komutu: `pauses all`
- **"Iıı, eee" ayıklama.** Yazıya dökülmüş konuşmadan bu sesleri ve üst üste söylenen küçük sözleri ("ve ve") çıkarır; yazılmamış ama
  bir şey duyulan yerleri de söyler. Komutu: `fillers all`
- **İki kamera ya da kamera ile telefon.** Aynı anı çeken kayıtları seslerinden bulur, el çırpmak gerekmez. Öteki kamerayı tam o anda
  gösterir, konuşanın yanındaki telefonun temiz sesini görüntünün altına koyar. Emin olamazsa eşleşmiyor der. Komutları: `kurgu sync`,
  `angle kamera2 12-16`, `hear all telefon`
- **Müziği videonun boyuna oturtma.** Şarkının ortasından, vuruşta ve aynı duyulan bir yerden kısaltır ya da uzatır; şarkı kısılarak değil
  kendi bitişiyle, videoyla birlikte biter. Komutu: `fitmusic m1`
- **Bir aralıkta kısma.** "Şurada müziği kıs": yalnız o aralıkta kısılır, sonra geri gelir. Komutu: `vol m1 -20 8-12`
- **Sesi görüntüden önce başlatma** ya da sonraki görüntünün altında sürdürme; kesim hissedilmez olur. Komutu: `lead c3 0.5`
- **Bas ve tiz.** Uğuldayan müziği ya da boğuk sesi düzeltir. Komutu: `eq m1 bass=-6 treble=3`
- **Telefondan, radyodan, duvar arkasından, salondan geliyormuş gibi ses.** Komutu: `air c2 phone`
- **Kalın ya da ince ses**, süresi değişmeden. Komutu: `pitch c2 -3`
- **Bip.** Bir söz nerede söylenirse söylensin üstü kapanır, altyazıda yıldızla yazılır. Komutu: `bleep 'söz'`

## 2.10.0 (2026-12-23)

- **Otomatik altyazı.** Claude'a "altyazı koy" demen yeter: konuşmaları bilgisayarında dinler, yazıya döker, altyazıyı koyar; ses hiçbir
  yere gönderilmez. Bunun için bir konuşma modeli gerekir (574 MB, bir kez iner); bilgisayarda yoksa indirmeden önce pencere sana sorar.
  Her yarım dakikalık konuşma bir iki dakika sürer, kısa videolar birlikte dinlenir; bir kez dinlenen bir daha dinlenmez
- Yanlış duyulan bir adı söylemen yeter ("norvan değil Morvan"), her yerde düzelir. Komutları: `kurgu listen all`, `captions`,
  `say "norvan" "Morvan"`
- Claude'un kendi yazdığı bir geçiş süresinin yarısında bitiyorsa ya da geç başlıyorsa kurgu bunu ona söyler

## 2.9.0 (2026-12-23)

Yazıya tıklayıp değiştirme, sesleri eşitleme, ekran görüntüsü yapıştırma, internetten dosya bulma, yeni geçiş efektleri, titreyen
çekimleri kendiliğinden sabitleme ve ufak değişiklikten sonra hızlı tam kalite.

Pencerede:

- **Yazıya tıkla, değiştir.** Videonun üstünde yazıya tıklayınca sağda "Yazı" bölmesi açılır: kelimeleri, fontu, kalın ve eğik oluşu,
  boyu, rengi, arkasındaki koyu kutu, gelişi ve gidişi. Yazıyı tutup resmin istediğin yerine çekebilirsin. Altyazıya tıklayınca da
  aynı bölme açılır; onda yalnız görünüşü değişir, sözleri konuşmadan gelir. Komutu: `settext t1 bold=1 italic=1 pos=30%,70%`
- **Sesleri eşitle.** Mikrofona yakın olanla uzakta duran, ya da iki ayrı kayıtta konuşanlar aynı yükseklikte duyulur. Kısık konuşan yalnız
  konuştuğu sürece yükselir; vurgulanan söz vurgulu kalır, müziğe dokunulmaz. Bir parçayı seçince sesinin yanında düğmesi çıkar.
  Claude kimin nerede kısık kaldığını kendisi görür (`kurgu check`) ve sen söylemeden düzeltir. Komutu: `level all`
- **Ekran görüntüsü yapıştırma.** Ctrl+V ile bir resmi sohbete yapıştır, yanına ne istediğini yaz: Claude resme bakar, filmde neresi
  olduğunu bulur. Bir mesajla beş resme kadar gider, sohbette tıklayınca büyür
- **Shift ile seçme.** Bir parçaya tıkla, sonra Shift'e basılı tutup başka birine tıkla: aradakilerin hepsi seçilir. Dosya listesinde de
  olur. Ctrl eskisi gibi tek tek ekler
- **Ctrl+Z sohbetteyken de.** Claude'a yazdıktan sonra kutu boşsa Ctrl+Z son değişikliği geri alır; önceden önce başka yere tıklamak
  gerekiyordu
- **Biten dosya elinin altında.** Bitmiş videolar proje klasöründeki "Bitenler" klasörüne kaydedilir ve klasör kendiliğinden açılır
  (istemezsen "Son halini ver" penceresindeki işareti kaldır). Claude bir dosya hazırlayınca cevabının altında "Oynat" ve "Klasörde
  göster" düğmeleri çıkar.
- **Ufak değişiklikten sonra hızlı tam kalite.** Son hali bir kez alındıktan sonra bir yer değişirse yalnız o yerin çevresi yeniden
  hazırlanır. Uzun tek bir klibe yazı eklemek artık bütün klibi baştan hazırlatmaz.

Claude:

- **İnternetten dosya.** "Firmamın logosunu bul, sağ üste koy" de: Claude internette arar, siteye bakar, logoyu proje klasöründeki
  "İnternetten" klasörüne indirir, doğru mu diye bakar ve filme koyar. Yalnız resim, ses ve video indirebilir; yalnız senin yazdığın,
  aramada çıkan ya da bir sayfada gördüğü adreslere gidebilir. Hangi dosya nereden geldi, aynı klasördeki `nereden.txt` söyler
- **Geçiş efektleri.** 19 yeni geçiş: savrulma, içine dalma, dönme, flaş, bozuk sinyal, mürekkep, yanma, ışık sızması ve ötekiler.
  `kurgu transitions` hepsini senin videondaki bir kesimin üstünde yan yana gösterir. Aralarında istediğin yoksa Claude yeni bir
  geçişi kendisi yazar: `transition erime '…'`. Yazdığı şey yalnız resim hesaplar, bilgisayarında başka hiçbir şeye dokunamaz
- **Sallantı kendiliğinden gider.** Elde çekilip titreyen yerleri Claude sen söylemeden sabitler: görüntüyü biraz dardan alır, kareyi
  yerinde tutar. `kurgu review` hafif titremeyi de söyler, hangi komutla gideceğini yanına yazar.

## 2.8.0 (2026-12-23)

Pencerede dosya silme, font seçme ve birden fazlasını seçme; Claude'a da yeni işler: zamanla oynama, işaretler, küçük sesler, kolaj,
bölünmüş ekran, yeşil perde ve leke silme.

Pencerede:

- **Dosya silme.** Soldaki listede bir dosyaya sağ tıkla: klasörde göster ya da sil. Silmeden önce sorulur ve videodan kaç parçanın
  çıkacağı söylenir. Dosya Geri Dönüşüm Kutusu'na gider; kutusu olmayan yerde (bellek kartı, ağ klasörü) hiç dokunulmaz. Bunu
  yalnız sen yapabilirsin, Claude yapamaz.
- **Fontlar.** Yazıya tıklayınca çıkan "Yazı tipi" düğmesi bilgisayarındaki fontları senin yazınla gösterir; boy, renk ve arkadaki
  koyu kutu da orada. Bir düğmeyle bütün yazılar aynı fonta geçer. Font seçilmemiş yazıların fontu da değişti: Arial yerine
  Segoe UI. Komutu: `kurgu fonts`
- **Birden fazla seçme.** Ctrl ile tıklayınca dosyalar ve parçalar birlikte seçilir. Mesaj atınca hangilerinin seçili olduğu sohbette
  yazar; üstüne tıklayınca o video açılır. Seçili dosyalar birlikte silinebilir.
- **Claude işi yarım bırakmaz.** Penceredeki Claude artık her dosyaya bakmadan, konuşmaları dinlemeden ve bitince bütün videoyu
  yeniden gözden geçirmeden "bitti" demez. Bu yüzden ilk hâli biraz daha geç gelir.

Claude'dan isteyebileceklerin:

- **Hız geçişi.** Görüntü yolun ortasında yumuşakça yavaşlar, sonra yine normale döner; ya da gittikçe hızlanır. Ses incelmez.
  Komutu: `ramp c2 1 0.3 1`. Kameranın çektiği bütün kareler kullanılır; yetmiyorsa söylenir.
- **Geriye oynatma.** Klip sondan başa doğru oynar, sesiyle birlikte. Bir daha istenirse yine ileri oynar. Komutu: `reverse c4`
- **Kareyi dondurma.** Seçilen an birkaç saniye öylece durur, sonra film kaldığı yerden sürer. Sonda da olur: `freeze end`. Duran
  kare ayrı bir parçadır, uzatılıp kısaltılabilir, yavaşça yaklaştırılabilir. Komutu: `freeze 8.5 for=2`
- **Ok, daire, kutu, çizgi.** Videoda bir yeri gösterir; rengi, kalınlığı ve ne kadar duracağı seçilir. Komutu:
  `mark arrow 10%,85% 35%,45% 8-10 color=yellow`
- **Küçük sesler.** Vınlama, pıt, tık, çın, güm, yükselen ses, deklanşör, saat tıkı. kurgu bunları kendi üretir, telif derdi yoktur.
  Sesin en yüksek yeri istenen ana ya da kesime denk gelir, önündeki parçalar değişince de orada kalır. Komutu: `sound whoosh c3`
- **Kolaj.** Fotoğraflar tek resimde yan yana gelir, düzeni kurgu bulur. Boyu, aradaki boşluk ve rengi seçilir. Komutu:
  `kurgu collage all --size 4:5`
- **Bölünmüş ekran.** İki, üç, dört, altı ya da dokuz görüntü aynı anda görünür; öncesi ve sonrası, iki kişi yan yana gibi. Komutu:
  `fit c1 part=1/2; over konuk 3-9 at=0 part=2/2`
- **Yeşil perde.** Yeşil ya da mavi perdenin önünde çekilen kişi başka bir görüntünün üstüne gelir. Perdenin tam rengi görüntüden
  ölçülür, saçtaki ve omuzdaki yeşil yansıma da gider. Komutu: `over sunucu 0-9 at=4 key=green`
- **Leke silme.** Fotoğraftaki ya da videodaki küçük bir şey (ciltte leke, gökte kuş, mercekte toz) yanındaki temiz yerle örtülür.
  Videoda onunla birlikte gider. Komutu: `area foto 62%,30% 4%,6% heal`

Geriye oynatma, dondurma ve hız geçişi tam çözünürlükte hazırlanır, videoların kendisine dokunulmaz. Uzun bir parçada ilk seferi biraz sürer.

Onarılanlar:

- Çok kısa bir yere film şeridi olarak bakmak bazen hata veriyordu.
- Başka bir programın o an bırakmadığı dosya için daha uzun beklenir, olmazsa neden olmadığı söylenir.

## 2.6.0 (2026-12-23)

Görüntü ve ses daha derli toplu, yazılar hareketli.

- **Hareketli yazılar.** Yazı aşağıdan kayarak, yandan süzülerek, hafifçe büyüyerek, harf harf ya da kelime kelime gelir, istersen
  aynı yollarla gider. Komutu: `text 'Merhaba' 0-2 in=pop out=drop`. Pencerede, seçili yazının yanındaki "Gelişi" ve "Gidişi".
- **Kelime kelime altyazı.** Telefon videolarındaki gibi: ekranda birkaç kelime, o an söylenen kelime başka renkte.
  Komutu: `captions words=3 word=yellow in=pop`
- **Titremeyi giderme.** Elde çekilen görüntü sabit durur gibi olur; kamera bilerek çevrildiyse o hareket kalır, yalnız sakinleşir.
  Bunun için kenarlardan biraz kesilir, en çok yüzde 10; ne kadar kesildiği ve ne kadar sakinleştiği söylenir. Komutu: `steady c1`.
  Pencerede "Görüntü" bölmesindeki "Titremeyi gider" düğmesi.
- **Net konuşma.** Boğuk ya da cılız ses açılır, kısık söylenen sözler yükselir, çok yüksekler iner, keskin "s" yumuşar, odanın
  yankısı azalır. Neye ne kadar gerektiği kaydın kendisinden ölçülür. Arkada gürültü varsa önce onu azaltmak gerektiği söylenir.
  Komutu: `voice c1`. Pencerede, seçili parçanın ses ayarının yanındaki "Konuşmayı netleştir" düğmesi.
- **Yalnız fikri söylemen yeter.** "Atölyemizi anlatan sakin bir film, bir dakika kadar" dersen Claude bütün dosyalara kendisi bakar,
  bir akış kurar, parçaları seçip dizer ve önce bir ilk hâlini gösterir. Videoları tek tek anlatman gerekmez.

Onarılanlar:

- Uzun bir işte (uzun filmi Neon'a izletmek, bitmiş videoyu yazmak) penceredeki Claude beş dakika sonra beklemekten vazgeçebiliyordu.

## 2.5.0 (2026-12-23)

Claude'un yanına videoyu gerçekten izleyen ve duyan biri geldi: Google'ın modeli Gemini Neon, senin kendi Google aboneliğinle.

- **Neon izler, Claude keser.** Neon videoyu tek tek karelerden değil, baştan sona sesiyle izler. Kim ne diyor, nasıl söylüyor
  (neşeli, tereddütlü, bıkkın), arkada ne duyuluyor, resimde ne oluyor, neresi saklanmaya değer, nerede dil sürçmüş: hepsini
  saniyeleriyle yazar. Tek bir şey de sorulabilir: "Hangi cümleyi en içten söylüyor?" Komutu: `kurgu watch cekim`
- **Altyazı dosyası gerekmeden altyazı.** Neon bir videoyu baştan sona dinlediyse onun yazdığı sözler kullanılır: "altyazı koy", "şu
  cümleyi çıkar" ve yeniden söylenen cümleleri bulmak böyle de çalışır. Yanına koyduğun altyazı dosyası varsa hep o geçerlidir.
- **Önce sana sorulur.** Neon Google'da çalışır, yani videonun küçük bir kopyası sesiyle oraya gider. Penceredeki Claude bunu isteyince
  bir kutu çıkar, sen "İzin ver" demeden hiçbir şey gönderilmez. İzin yalnız o klasör içindir, "Neon'u kapat" ile geri alınır.

Neon için Google'ın `agy` programı, ona giriş yapılmış olması ve Neon'u içeren bir abonelik (AI Pro ya da Ultra) gerekir. Söylediği
saniyeler konuşmada yarım, görüntüde bir saniye kadar oynayabilir; Claude kesmeden önce karelere kendisi bakar.

## 2.4.0 (2026-12-23)

Claude artık yaptığı işe dönüp bakıyor: neyi değiştirdiğini, neyi iki kez koyduğunu, bitmiş videoda neyin göze battığını görüyor.

- **Bitmiş videoya izleyici gözüyle bakma.** Hiçbir şey olmayan başlangıç, okunmaya yetişmeyen ya da telefonda küçük kalan
  yazı, uzun süre kıpırdamayan görüntü, aynı çekimin içinde sıçrayan kesim, iki kez geçen görüntü ya da cümle, bulanık klip,
  ışığı tutmayan komşular, sesin kesildiği yer. Her birinin yanında saniyesi ve hazır düzeltmesi. Yanındaki resimde bütün
  video tek sayfada durur, her karenin üstünde ona ait notun numarası yazar. Komutu: `kurgu review`
- **Önce ve sonra.** Son adımda ne değiştiyse satır satır, eskisi ve yenisi yan yana. Claude istediğinin hepsini yapıp
  yapmadığını böyle denetler. Komutu: `kurgu compare`
- **Aynı şeyin birkaç çekimi.** Hangi videolarda ve fotoğraflarda aynı görüntü var, en iyisi hangisi; altyazı varsa hangi cümleye
  baştan başlanmış. Komutu: `kurgu repeats`
- **Bu görüntü nerede?** Ekran görüntüsünü ver, hangi videoda kaçıncı saniyede geçtiğini bulsun. Komutu: `kurgu find ekran`

Penceredeki Claude da bunların hepsini kullanır. Hepsi ölçer, anlatılanı anlamaz: söylediği şey bilerek öyle yapılmış olabilir.

Onarılanlar:

- "Kendiliğinden düzelt", neredeyse kapkara bir videoyu aydınlatacağına daha da karartıyordu.
- Yarı saydam bir görüntü bir kesimin yakınında başlayınca alttaki klip için "çok kısa görünüyor" diye boşuna uyarı çıkıyordu.
- Rengi değiştirilmiş ya da üstüne yazı konmuş 15 saniyeden uzun bir klip varsa, çizelgeye bakan ve ondan parça çıkaran komutlar
  hata veriyordu. Claude o yüzden videonun o yerini göremiyordu.

## 2.3.0 (2026-12-23)

Claude çektiklerini artık ölçerek de görüyor: hangi an net, hangisi titrek, nerede bir şey oluyor, nerede uğultu var.

- **En iyi anlar.** "Bunlardan 30 saniyelik bir özet yap" deyince bütün dosyalara bakar; net, sakin, aydınlık ve bir şeyin olduğu
  yerleri seçer. Aynı şeyi iki kez almaz, sözü ortasından kesmez. Komutu: `kurgu best 30`
- **Çekim tablosu.** Her çekime bir resim, bir satır: ne kadar net, sakin ve aydınlık, kamera ne yapıyor, ne duyuluyor,
  nesi bozuk. Bozukluk çekimin bir yerindeyse saniyesi de yazar. Komutu: `kurgu shots`
- **Işık ve renk sayıyla.** Hangi klip karanlık, soluk ya da sarıya kaçmış, hangi kesimde ışık birden değişiyor; yanında hazır
  düzeltmesi. Komutu: `kurgu measure`
- **Sesin resmi.** Konuşma, müzik, rüzgar, uğultu birbirinden ayrı görünür. Hangi klipte elektrik uğultusu olduğunu, hangisinin
  çok yüksek kaydedildiği için bozulduğunu, neresinin kurguda fazla açıldığını saniyesiyle söyler. Komutu:
  `kurgu look tl --sound`
- **Izgaralı bakış.** Karenin üstüne yüzdeli çizgiler koyar. Claude gizlenecek yüzün ya da kırpılacak kenarın yerini tahmin
  etmez, okur. Komutu: `kurgu look tl 8.5 --grid`

Penceredeki Claude da bunların hepsini kullanır. Ölçü, neyin önemli olduğunu bilmez: mutlaka girmesini istediğin bir an varsa söyle.

Onarılanlar:

- Kontrast artırılmışken ışık kaydırıcısının yaklaşık her on yerinden birinde (örneğin ışık 40, kontrast 10) görüntü
  çizilemiyor, hata çıkıyordu.
- "Kendiliğinden düzelt" ve bir klibi ötekine benzetmek, karenin dışında kalan yerleri de ölçüyordu. Yatay çekilmiş bir
  videodan dik video yaparken ışığı yanlış ayarlayabiliyordu; artık yalnız görünen yere bakar.
- Çok sayıda kareyi çok küçük bir sayfaya sığdırması istenince anlaşılmaz bir hata çıkıyordu.

Ajanlara verilen kılavuzun tanıtım satırı kısaldı; uzun olunca bazı programlar sonunu kesiyordu.

## 2.2.0 (2026-12-23)

Işık, renk, kırpma ve fotoğraf ayarları artık pencerede, kendi düğmeleriyle. Claude'a yazmadan da yapılır.

Sağdaki **Görüntü** sekmesi (çizelgenin üstündeki "Renk ve kırpma" da onu açar):

- Işık ve renk kaydırıcıları. Çekerken sonucu ortada hemen görürsün, bırakınca kurguya girer. "Geri al" ile döner.
- 13 hazır görünüm, her biri kendi görüntünün küçük bir örneğiyle. Klasördeki `.cube` dosyaları da orada çıkar.
- "Kendiliğinden düzelt" ışığı ve rengi ölçüp ayarlar. "Öncesi"ne basılı tutunca ilk halini gösterir.
- Ayar, aynı videodan kesilmiş parçaların hepsine birden yapılır. İstersen yalnız seçtiğine ya da bütün parçalara.
- Döndürme, aynalama, eğriyi düzeltme. Kırpmak için resmin üstünde fareyle çekilen bir çerçeve.
- Tek bir renk (yalnız gökyüzünün mavisi gibi), keskinlik, bulanıklık, parıltı, köşe karartma, kumlanma.
- Fotoğraf: soldan seç, "Düzenle"ye bas. Çerçeve de konur; "Fotoğrafı kaydet" onu tam boyda klasörüne koyar.

Önizleme:

- Uzun videoda önizleme bölüm bölüm hazırlanır, ne kadarının bittiği yazar. Beklemen gerekmez: durduğun yer hemen yeni
  haliyle görünür. Yeni bir değişiklik eskisinin bitmesini beklemez, biten bölümler boşa gitmez.
- Claude'un yaptığı değişiklik de önizlemeyi beklemeden görünür.

Onarılanlar:

- Telefon fotoğrafları (iPhone) düzenlenince renkleri soluyordu. Dosyadaki renk bilgisi artık okunuyor.
- `area` ile gizlenen bir yüz ya da plaka, klip sonradan uzatılınca ya da fotoğraf sonradan kırpılınca yeniden
  görünebiliyordu. Artık takip kendiliğinden sürüyor, işaretlenen yer fotoğrafla birlikte taşınıyor. 2.1.0 ile birini
  gizlediysen videonun o bölümünü bir kez daha izle.
- Uzun süren bir takipte ya da çok sayıda işaretli yerde önizleme hiç çıkmıyordu.
- Bazı `area` ayarları projeyi bir daha açılamaz hale getirebiliyordu. kurgu artık okuyamayacağı bir dosyayı hiç yazmaz.
- Adı aynı, türü farklı iki fotoğraf birbirinin üstüne kaydedilebiliyordu.
- Penceredeki Claude'a, videoların klasörünün dışındaki bir resim gösterilebiliyordu. Bu açık kapandı.
- Videonun üstüne konan küçük resimlere de keskinlik, bulanıklık gibi ayarlar yapılır.
- `.kurgu` klasörü pencere açıkken silinirse kendiliğinden yeniden yapılır.

## 2.1.0 (2026-12-23)

Renk, ışık ve fotoğraf düzenleme. Hepsi Claude'a yazarak kullanılır; pencerede kendi düğmeleri sonraki sürümde.

Renk ve ışık (`color`):

- Parlak ve koyu yerler ayrı ayarlanır (`highlights`, `shadows`, `whites`, `blacks`); `tint` yeşil ile pembe arasında,
  `vibrance` soluk renkleri canlandırırken teni korur.
- Tek bir renk: `blue.light=-30`, `green.hue=20`, `orange.saturation=10`.
- `color c1 auto` ışığı ve karşıtlığı ölçerek ayarlar. `grey=40%,30%` gerçekte gri ya da beyaz olan yeri gösterir, resme
  vuran sarı ya da mavi ışığı giderir.
- 13 hazır görünüm (`look=film`, `look=noir:60`), `.cube` renk dosyaları, eğri (`curve`), koyu ve parlak yerlere ayrı renk.
- Keskinlik, netlik, bulanıklık, parıltı, köşe karartma, gren.

Fotoğraf:

- `photo` bir fotoğrafın kendisini düzenler: renk ayarlarının hepsi, döndürme, aynalama, eğri düzeltme, kırpma, çerçeve. Sonuç
  onun göründüğü her yerde geçerlidir. `photo all same=img_1` hepsine aynı ayarı verir.
- `kurgu photo` düzenlenen fotoğrafı tam boyda kaydeder (JPG, PNG ya da WebP). Kendi dosyan değişmez.
- `kurgu look photos` bütün fotoğrafları yan yana gösterir; tek fotoğraf artık bir kez ve büyük gösterilir.

Resmin bir yeri (`area`):

- Yüzü ya da plakayı bulanıklaştırır ya da karelere böler, arkayı bulanıklaştırır, bir yeri açar ya da koyulaştırır.
- `follow` ile gizlenen şeyi izler, yaklaşınca büyür. Kaybettiği anları söyler.

Kliplerde: `fit` klibi de döndürür, aynalar, düzeltir ve kırpar. `kurgu help color` gibi, tek bir işlemin yardımı okunabilir.

Pencere: yalnız renk, yakınlaştırma ya da yazının görünüşü değişince de önizleme yenilenir. 2.0.0'da eski haliyle kalıyordu.

## 2.0.0 (2026-12-23)

Masaüstü uygulaması.

- `kurgu app --icon` masaüstüne **Kurgu** simgesini koyar. Çift tıklayınca kendi penceresi açılır: solda dosyalar, ortada
  video, altta çizelge, sağda Claude, üstte Geri al, Yinele ve "Son halini ver".
- Claude'a pencereden yazılır; yaptığı her değişiklik ortadaki videoda ve çizelgede hemen görünür, cevabın altındaki düğmeyle
  geri alınır. Penceredeki Claude yalnız kurgu komutlarını kullanabilir, bilgisayarda başka bir şeye dokunamaz.
- Fareyle düzeltme: kliplerin, yazıların, müziğin ve üstteki görüntülerin kenarı çekilir, yeri değiştirilir; dosyalar çizelgeye
  sürüklenir; bölme, silme, ses düzeyi ve yazıların kelimeleri düğmelerden ve tuşlardan değişir. Claude olmadan da çalışır.
- Aynı klasörde Claude Code'dan ya da Antigravity'den yapılanlar açık pencerede de görünür.
- Pencere kapanınca program da kapanır; süren bir okuma ya da son hal varsa önce onu bitirir. İş sürerken başka bir klasör
  açılmak istenirse önce sorar.

Komutlarda:

- `trim`: fotoğraf başından da uzar (`trim c2 in-=1`); üstündeki yazılar yerinde kalır. Çok hızlı oynayan klip kısaltılınca
  hiçe inmez, en az bir kare kalır.
- Yüzlerce klipli ve müzikli kurguda `do` bekletmez: 300 klipte bir değişiklik 0,8 saniye yerine 0,03 saniye sürer.
- `ingest`: okunamayan dosya kaynaklar arasında kalmaz. Yeniden okunan dosyayı o an başka bir iş kullanıyorsa kısa süre beklenir.
- Yolu çok uzun (235 harften uzun) klasörde çalışılamayacağı baştan söylenir; eskiden "ffmpeg bulunamadı" gibi yanlış bir hata
  çıkıyordu.

## 1.1.1 (2026-12-22)

- Tuvalin kare hızı değiştirilip geri alınınca kesimler artık tam eski yerine döner. Eskiden bir kare kayabiliyordu.

## 1.1.0 (2026-12-22)

Dış ses.

- Ayrı kaydedilmiş bir ses (dış ses) müzik gibi konur: `music anlatim at=2`. `duck=12` ile konan müzik artık onun konuştuğu
  yerlerde de kısılır, duraklarda geri gelir. Eskiden yalnız kliplerdeki konuşmayı dinliyordu.
- `check` müziğin dış sesin ne kadar altında kaldığını da söyler.
- Yanlış yazılan `beat all 4` için hata iletisi daha açık.

## 1.0.0 (2026-12-22)

İkinci bağımsız incelemenin bulduğu hatalar düzeltildi.

- `denoise` yalnız ses içeren bir dosyada (dış ses, şarkı) sesi tamamen susturuyordu. Artık gürültüyü azaltır, ses kalır.
- `beat`: ortasında temposu değişen şarkıda her bölümün kendi temposuna göre keser. Yalnız ikiye bölünmüş bir çekimde aynı anı iki
  kez göstermez. Müzik bir kesimde başlıyorsa klibi her çalıştırmada uzatmaz.
- `all` yanına yazılan başka adlar yok sayılmaz: `vol all m1 -6` müziği de kısar, tanınmayan ad hata verir.
- `check` gürültüyü bütün kayıtta değil, klibin kullandığı yerde arar. Sesleri eşitleme önerisinde her klipte birinin konuşup
  konuşmadığına bakılmasını ister; sokak sesini konuşma sanıp konuşanı kıstırmaz.
- Bir çıkartma (GIF ya da saydam video) artık videonun boyutunu belirlemez.
- Kaynak dosya daha kısasıyla değişmişse `check` hata verip durmaz, sorunlu kliplerin ve müziklerin hepsini sayar.
- Video ikinci kez taşınınca da altyazı dosyası bulunur. `info m1 --beats` videonun bittiği yerde durur.
- `README.md` işlemlerin ölçülen sürelerini içerir.

## 0.14.0 (2026-12-22)

Boyutu sınırlı final.

- `kurgu render --final --max 16`: son hali en çok 16 MB olur; e-posta ve WhatsApp gibi yerlere göndermek için. Final zaten
  küçükse dokunulmaz. Büyükse daha az veriyle yeniden kaydedilir; veri yetmeyecekse görüntü de küçültülür (1080p'den 720p'ye gibi).
- İstenen boyuta hiç sığmayacak uzunluktaki videoda bunu işe başlamadan söyler ve en az kaç MB gerektiğini yazar.

## 0.13.0 (2026-12-22)

Müziğin vuruşlarına göre kesme.

- `beat all`: her klibin sonunu alttaki müziğin en yakın vuruşuna taşır; görüntü müzikle birlikte değişir. `beat all every=4`
  yalnız ölçü başlarını kullanır, daha sakin durur.
- Klip yalnız kendi sahnesi kadar uzar, sonraki sahneden kare göstermez. Altta kalan yazı ve görüntüler yerleriyle kayar.
- `kurgu info muzik` şarkının temposunu ve belirgin bir vuruşu olup olmadığını yazar. `kurgu info m1 --beats` vuruşları videonun
  saniyeleriyle listeler; bir yazıyı tam vuruşta çıkarmak için.

## 0.12.0 (2026-12-22)

Bağımsız bir incelemenin bulduğu hatalar düzeltildi.

- Hızı değişmiş klipte `color ... like=` yanlış kareleri ölçüyor, bazen ters yönde renk veriyordu. Artık klibin gerçekten
  gösterdiği kareleri ölçer.
- Videonun adı ya da yeri değişince altyazıları kaybolmaz: `kurgu ingest "<yeni yer>" --id <ad>` altyazı dosyasını da bulur.
  Altyazısı eksik kalan konuşmayı final de söyler.
- Çok kısa bir ses ve ardından sessizlik olan videoda final fazla yüksek çıkabiliyordu (-14 yerine -10 LUFS). Düzeldi.
- Hız değiştirilip geri alınınca klibin başı ve sonu eski yerine tam oturur.
- Yeni: `speed all *1.1` her klibi şimdiki hızından 1,1 kat hızlı oynatır. `speed all 1.1` ise hepsine aynı hızı verir, ağır
  çekimi de bozar.
- Dosyası kısalan klip yüzünden `check` hata verip durmaz; hangi klip olduğunu ve ne yapılacağını yazar.
- `show`, görünmeyen geçişi ve neden görünmediğini yazar. Sesi görüntüsünden uzun olan video içe alınırken bu söylenir.

## 0.11.0 (2026-12-22)

Ses temizleme.

- `denoise all`: konuşmanın arkasındaki sabit gürültüyü (fan, uğultu, hışırtı, uzaktaki trafik) kısar. Gürültünün nasıl
  bir şey olduğunu kaydın kendi duraklarından öğrenir, konuşmaya dokunmaz. Normali 12 dB; `denoise c2 18` daha çok,
  `denoise c2 6` daha az kısar, `denoise all off` geri alır.
- Kliplerde, üste konan görüntülerin sesinde, sonradan eklenen seslendirmede ve hızı değişen kliplerde çalışır.
- `check` iki şeyi daha söyler: hangi kayıtta gürültünün duyulacağını ve hangi konuşmaların ötekilerden kısık ya da yüksek
  kaldığını. İkisinin de yanında düzelten komut yazar.
- Uzun ve hızı değişmiş videolarda önizlemenin ara sıra "No such file" hatasıyla durması düzeldi.

## 0.10.0 (2026-12-22)

HDR çekimler.

- iPhone'ların ve yeni telefonların HDR videoları artık soluk çıkmaz. Araç onları içe alırken, önizlerken ve final alırken
  normal ekran renklerine çevirir; yapman gereken bir şey yok.
- Orta tonlar ve ten rengi olduğu gibi kalır; yalnız çok parlak yerler (gökyüzü, lamba, gün batımı) yumuşakça sığdırılır.
- Hem HLG (iPhone) hem PQ (bazı kameralar ve oyun kayıtları) tanınır.
- Bu sürüm küçük çalışma kopyalarını bir kez yeniden üretir; ilk komut bu yüzden uzun sürebilir.

## 0.9.0 (2026-12-22)

Işık ve renk.

- `color c2 light=20`: karanlık görüntüyü aydınlatır. `contrast`, `saturation` ve `warmth` da aynı ölçekte: -100 ile 100 arası,
  0 çekildiği gibi. `saturation=-100` siyah beyaz yapar, `warmth` maviden turuncuya gider.
- Aydınlatınca beyazlar patlamaz, siyahlar grileşmez; yalnız arası oynar.
- `color c4..c6 like=c1`: ikinci kameranın ya da başka ışıkta çekilmiş aynı sahnenin rengini ötekine benzetir. Araç iki
  görüntüyü ölçer, bulduğu değerleri yazar; istersen sonra elle değiştirirsin.
- Üste konan görüntü ve logolarda da çalışır. `color all off` hepsini çekildiği hale döndürür.
- Finaldeki renk önizlemedekiyle aynıdır.

## 0.8.0 (2026-12-22)

Konuşmanın metni ve altyazı.

- Videonun yanına aynı adla koyduğun altyazı dosyası (`cekim.srt`, `cekim.vtt`, whisper'ın `cekim.json` dosyası)
  kendiliğinden bulunur. Adı farklıysa `kurgu ingest metin.srt --id cekim`.
- `kurgu words cekim` ne zaman ne söylendiğini, `kurgu words` bitmiş videoda ne duyulacağını yazar. Ajan artık cümleye göre
  seçip kesebilir. `--each` her kelimenin zamanını verir.
- `captions`: altyazıyı videoya yazar. Yeri, boyu, rengi, kutusu ve satır sayısı değişir. Altyazı her kesim, taşıma ve hız
  değişikliğinden sonra yeniden hesaplanır; dosyada düzelttiğin kelime de hemen geçer.
- Altyazı cümle ve virgüllerde bölünür, tek kelime yalnız kalmaz, okunacak kadar ekranda durur.
- `kurgu words --out altyazi.srt`: bitmiş videonun zamanlarıyla altyazı dosyası (YouTube için).
- `check`, kelimelerin zamanı biliniyorsa kesimin hangi kelimeyi böldüğünü yazar; altyazının üstüne binen yazıları da bulur.

## 0.7.0 (2026-12-22)

Videonun üstüne başka görüntü koyma.

- `over drone 3-7 at=12`: konuşma sürerken ekranda başka görüntü görünür. Altına denk gelen kesim de gizlenir.
- `over logo pos=topright size=12% opacity=80%`: logo videonun sonuna kadar köşede durur. Resmin saydam yerleri saydam
  kalır; hareketli saydam grafikler (GIF, MOV) de olur.
- `over kamera 10-25 at=4 pos=bottomright size=30%`: ikinci video küçük pencerede oynar. Sesi kapalı gelir, `unmute o1` açar.
- Yer olarak dokuz ad ya da `pos=70%,20%`. `fade=0.4` ile yumuşakça gelir ve gider. Kareyi kaplayan görüntüde kadraj ve
  yavaş yaklaşma kliplerdeki gibi çalışır.
- Tam ekran dikey videoda üst ve alt köşeler telefon uygulamalarının düğmelerine yer bırakır.
- Alttaki görüntü kayınca üstündeki de birlikte kayar.
- `check` artık bir klibin başında ya da sonunda bir an görünen başka sahneyi de bulur ve düzelten işlemi yazar. Üste
  konan görüntü ile kesim arasında bir an görünen klibi de söyler.

## 0.6.0 (2026-12-22)

Klipleri hızlandırma ve yavaşlatma.

- `speed c2 2` iki kat hızlı, `speed c2 0.5` yarı hızda oynatır; 0.1 ile 100 arası her değer olur. `speed all 1.15` bütün
  videoya uygular, `add cekim 40-70 speed=6` baştan hızlı ekler.
- Konuşmanın tonu değişmez. 2'nin üstünde ve 0.5'in altında ses anlaşılmaz; `do` bunu söyler ve susturmayı önerir.
- Saniyede 60 ya da 120 kare çeken kamerada ağır çekim gerçekten akıcıdır: kameranın çektiği bütün kareler
  kullanılır. Yeterli kare yoksa `do` her karenin kaç kez göründüğünü yazar.
- Klibin üstündeki yazılar ve müzik, üstünde durdukları görüntüyle birlikte kayar.
- Geçiş, kadraj, hareket, bölme ve denetim hızı değişen klipte de aynı çalışır.

## 0.5.0 (2026-12-22)

Hareket eden fotoğraflar ve yumuşak yazılar.

- `fit c2 zoom=1..1.2`: görüntü klip boyunca yavaşça yaklaşır. `zoom=1.2..1` uzaklaşır, `zoom=1.3 x=35%..65%` soldan
  sağa kayar. Fotoğrafta da videoda da, bulanık kenarla da çalışır.
- Hareket titremez ve finalde önizlemedekiyle aynı yolu izler.
- Hareket geçişlerde durmaz. Klip bölünürse parçalar kaldığı yerden sürer.
- `text 'Tatil' 0.5-3 fade=0.4`: yazı yumuşakça belirir ve kaybolur.
- Resim o yönde kenardan kenara görünüyorsa, yani hareket edecek yer yoksa `do` bunu söyler.

## 0.4.0 (2026-12-22)

Klipler arası geçişler.

- `fade c2 0.5`: klip öncekinin üstüne yumuşakça gelir. `fade all 0.4` bütün kesimlere uygular.
- Siyahtan ya da beyazdan geçiş (`fade c4 1 black`) ve kayma, silme, daire, bulanıklık biçimleri.
- Videonun açılışı ve kapanışı (`fade start end 1`): resim, yazılar ve bütün ses birlikte.
- Videonun uzunluğu değişmez. Geçişte görünen fazladan kareler kendi sahnesinin sonunda durur, kesilip
  atılan sahne bir an bile görünmez.
- Ses de geçer, ama atılmış bir kelime hiçbir zaman duyulmaz.
- `check` her geçişten dört an gösterir ve resmin geçişte donduğu yerleri yazar.

## 0.3.0 (2026-12-22)

Bağımsız bir incelemede çıkan hatalar ve iki yeni kadraj özelliği.

Yeni

- Bulanık kenarlar (`fit all blur`, `canvas 9:16 fit=blur`): resmin tamamı görünür, boş kalan yer aynı
  resmin bulanık kopyasıyla dolar.
- Yakınlaştırma (`fit c2 zoom=1.4 x=60% y=30%`): bir yüze ya da ayrıntıya yaklaşır.
- Taşınan ya da adı değişen kaynak dosya, eski adıyla yeniden bağlanır.
- Yatay ve dikey final yan yana durur; biri diğerinin üstüne yazmaz.

Düzelen

- Final her dosya türünde önizlemenin gösterdiği karelerin aynısını gösterir. Kamera dosyalarında (.mts) ve
  uzun duraklı videolarda kesimlerde donuk ya da geç kareler çıkabiliyordu.
- Aynı anda çalışan iki komut birbirinin düzenlemesini geri alamaz.
- Denetim daha dürüst: videonun başına ve sonuna da bakar, sesi hiç susmayan kayıtta kesimleri
  yargılayamadığını söyler, kaynağının bitişini aşan klibi ve üst üste binen yazıları bildirir.
- Ajanın baktığı resimler videonun gerçek renklerini gösterir.
- Kare hızı değişince yazılar ve müzik kliplerinin üstünde kalır.
- Alt klasörde içe alma, üstteki projeye katıldığını söyler; kurgu'nun kendi finalleri kaynak sayılmaz.
- Final, ulaştığı gerçek ses düzeyini yazar.
- Uzun, kesintisiz bir klibe ilk bakış belirgin biçimde hızlandı.

İlk açılışta kaynaklar bir kez yeniden okunur.

## 0.2.0 (2026-12-22)

Ajana baştan sona bir tatil videosu yaptırınca takıldığı yerler.

- Kadraj: bir klip resminin %80'inden azını gösteriyorsa ajan bunu görür. Yer artık yüzdeyle söylenir
  (`fit c4 cover y=35%`).
- Müzik sonradan değiştirilebilir (`setmusic`) ve yavaş girebilir (`fadein`). Düzeyi yalnızca konuşulan
  yerlerde ölçülür; durakla karşılaştırıp müziği boşuna kıstıran öneri kalktı.
- Ses dalgalı şeritte kareler tam kesim ve sahne değişimi yerinde değişir, hiçbir klip atlanmaz. Müzik
  ayrı renktedir.
- Karanlık bölümler (kapalı mercek, cepte kalan telefon) içe alırken ve denetimde söylenir.
- Telefon dosyalarının adı kısalır: `VID_20260714_183012.mp4` artık `vid_183012`.
- Beceri dosyası fotoğraflardan video yapmayı anlatır; iletiler daha açık.

İlk açılışta kaynaklar bir kez yeniden okunur.

## 0.1.0 (2026-12-22)

İlk sürüm.

- Video, fotoğraf ve müzik içe alma. Dik çekilmiş telefon videosu ve fotoğrafı doğru yönde gelir.
- Ajanın görmesi için kare sayfaları, ses dalgalı şeritler, art arda kareler; izleyebilen ajan için küçük sesli video.
- Kesme, kısaltma, bölme, taşıma, birleştirme; sessizlikleri tek komutla atma.
- Dikey, kare ve yatay kadraj; kadrajı sağa sola kaydırma.
- Yazı ve müzik. Müzik konuşma başlayınca kısılır, bitince geri açılır.
- Her kesimin denetimi: iki yanındaki kareler ve kelime ortasından kesilen yerler için uyarı.
- Saniyeler içinde önizleme; tam kalite çıktı, sesi yayın düzeyine getirilmiş olarak.
- Her adım geri alınabilir. Kaynak dosyalara hiç dokunulmaz.
