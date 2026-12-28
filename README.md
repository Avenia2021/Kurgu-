# kurgu

Yazarak video kurguladığın bir program. Ne istediğini yazarsın; Claude (istersen ChatGPT ya da Gemini) videoya resim olarak bakar, keser, her
kesimi denetler. Masaüstündeki penceresinde sonucu hemen görür, istersen kesimleri fareyle de düzeltirsin.
Aynı işi Claude Code'dan ve Antigravity'den de yaptırabilirsin. Kaynak videolarına hiç dokunulmaz.

Yapay zekâna kurdurmak için ona bu reponun adresini ver ve "INSTALL.md'yi izleyerek kur" de. Katkı vermek için: `CONTRIBUTING.md`.

## Uygulama

Masaüstündeki **Kurgu** simgesine çift tıkla ve videolarının olduğu klasörü seç.

- **Solda** dosyaların durur. Birini aşağıdaki çizelgeye sürükleyince videoya girer, üstüne tıklayınca ortada izlersin. Sağ
  tıklayınca onu klasörde gösterebilir ya da silebilirsin. Silinen dosya Geri Dönüşüm Kutusu'na gider; önce sorulur ve videodan
  kaç parçanın çıkacağı söylenir. Bunu yalnız sen yapabilirsin, Claude dosya silemez.
- **Ortada** önizleme var. Her değişiklikten sonra kendiliğinden yenilenir.
- **Altta** çizelge var. Bir klibin kenarını çekince kısalır ya da uzar; çekerken kesimin denk geldiği kareyi ortada
  görürsün. Klipler, yazılar ve müzik tutulup başka yere taşınır. Yazıya resmin üstünde tıklayınca sağda bütün ayarları
  açılır: kelimeleri, fontu, kalın ya da eğik oluşu, boyu, rengi, gelişi, gidişi; tutup istediğin yere çekersin. Çizelgede çift tıklayınca kelimeleri değişir; seçiliyken yerini,
  nasıl geleceğini ve nasıl gideceğini seçersin. "Yazı tipi" düğmesi fontları senin yazınla gösterir; boy, renk ve arkadaki koyu
  kutu da oradadır. İnternetten indirdiğin bir fontu çift tıklayıp yüklersen o da listede çıkar.
- **Sağda** Claude'a ne istediğini yazarsın: "sessizlikleri at", "başına 'Göl gezisi' yaz", "bunu biraz kısalt". "Bunu"
  dediğin, tıklayıp seçtiğin parça ya da dosyadır; adı yazdığın kutunun üstünde durur. Ctrl ile tıklarsan birden
  fazla şey seçilir. Mesajını gönderince neleri seçtiğin sohbette de yazar, üstüne tıklayınca o video açılır. Beğenmezsen cevabın altındaki "Bunu geri al" yeter.
- **Sağdaki Görüntü sekmesi** ışık, renk, hazır görünümler, döndürme ve kırpma içindir. Çizelgede bir parça seçiliyse onu,
  değilse çizginin üstünde durduğu klibi ayarlar. Kaydırıcıyı çekerken sonucu ortada görürsün.
- **Üstte** Geri al, Yinele ve "Son halini ver" düğmeleri durur. Sonuncusu tam kalitede videoyu klasörüne koyar. "Stüdyo" ve "Takvim" öteki ekranları açar.

| Tuş | İşi |
|---|---|
| Boşluk | Oynatır, durdurur |
| S | Çizginin olduğu yerden böler |
| Yukarı ok, aşağı ok | Çizelgedeki parçaları sırayla seçer |
| Ctrl ile tıklama | Dosyalardan ve çizelgeden birden fazlasını seçer |
| Delete | Çizelgede seçili olanları siler |
| Ctrl+Z, Ctrl+Y | Geri alır, yineler |
| Sol ok, sağ ok | Bir kare gider; Shift ile bir saniye |
| Ctrl ve fare tekeri | Çizelgeyi yakınlaştırır |
| Alt, çekerken | Kesimlere yapışmadan çeker |

### Stüdyo

Çekimlerinden kendi kendine film yapan ekran. Oradaki filmlerin her birinin kendi çizelgesi vardır; senin videon değişmez.

1. **Çekimleri tanı, fikir üret.** Claude dosyalarına bakar, not alır ve yapılabilecek filmleri yazar.
2. Bir fikre tıkla, sağda **Fikirci** ile konuşarak konsepti istediğin hale getir.
3. **Onayla ve yap.** İlkinde filmlerin nasıl yapılacağını sorar:
   - **Kapalı alan:** Claude çizilmiş sahneleri, oyunu, masalı ve müziği kodla yazar; kod dosyalarına ve internete ulaşamayan kapalı bir yerde çalışır.
   - **Serbest kod:** ayrıca bu bilgisayarda kendi programlarını yazıp çalıştırır.
   - **Çizimsiz:** yalnız çekimlerin, yazılar ve Kurgu'nun kendi araçları.
4. Biten filmler **Çıktılar**'da durur: izle, "Değiştir" ile ne istediğini yaz, "Paylaşılacaklara ayır", ya da çizelgede açıp kendin düzelt.

**Döngüyü başlat** dersen seçtiğin saate kadar kendi fikirleriyle film yapmayı sürdürür. Bilgisayarın açık kalması yeter. Filmler `Bitenler`
klasörüne konur, hiçbir yere gönderilmez.

Serbest kodda seçtiğin yapay zekâ bu bilgisayarda kendi yazdığı programları çalıştırır. Her adıma önce onun kendi güvenlik denetimi bakar ve ona yalnız
kendi klasöründe çalışması söylenir; yine de o programlar bilgisayarındaki dosyaları okuyabilir. Seçimin "Çizelge" ekranındaki sohbette de
geçerlidir; orada yaptıkları `Cizimler` klasöründe durur. İstediğin an alttaki "Yol" ya da sohbetin üstündeki "Serbest kod" düğmesinden kapatırsın.

Çizim yalnız Stüdyo'da değil, "Çizelge" ekranında da var: Claude'a "buraya kâğıttan bir harita çiz", "kısa bir melodi yaz" diyebilirsin. Bunun için
bu bilgisayarda Edge ya da Chrome olması yeter.

### Takvim

Bitmiş filmleri paylaşan ekran.

1. **Hesap bağla.** Platformun geliştirici sayfasından aldığın iki kodu yazarsın, sonra kendi tarayıcında giriş yaparsın. Kodu nasıl alacağın pencerede adım adım yazar. Şifreni Kurgu görmez.
2. Bir filmin yanındaki **Paylaş**'a bas: hesapları seç, metni yaz ya da Claude'a yazdır, "Şimdi" ya da ileri bir gün de.
3. İstersen **Kural koy**: hangi günler, saat kaçta, nasıl bir film. Kurgu filmi birkaç gün önceden yapar ve onayını bekler. Onaylamadığın
   film paylaşılmaz. "Kendiliğinden paylaş" dediğin kuralın filmleri sorulmadan gider.

Pencereyi kapatınca Kurgu, bekleyen bir şey varsa arkada kalır ve saatinde paylaşır. YouTube'a önceden yüklenen bir filmden vazgeçersen onu
YouTube Studio'dan silip Kurgu'da "Orada sildim"e basman gerekir. Bilgisayarın açık olmalı; iki saatten çok gecikeni
kendiliğinden göndermez, sana bırakır. TikTok filmi taslak olarak alır, yayınlamayı telefonunda bitirirsin.

### Kim çalışsın: Claude, ChatGPT, Gemini

Sohbetin ve Stüdyo'nun üstündeki kutudan seçersin; ikisi ayrı ayrı seçilir. Her biri senin aboneliğinle çalışır ve onun sınırından düşer; ayrıca para istemez.

| | Ne kurulu olmalı | Girişi nerede |
|---|---|---|
| Claude | Claude Code | penceredeki "Girişi yenile" düğmesi |
| ChatGPT | ChatGPT'nin Windows uygulaması | uygulamanın kendisinde |
| Gemini | Google'ın `agy` programı | bir terminalde `agy login` |

ChatGPT'yi ya da Gemini'yi ilk seçişinde Kurgu sorar: bundan sonra yazdıkların, çekimlerinden küçük resimler, yazıya dökülmüş konuşmalar ve çizelgenin hali
OpenAI'a ya da Google'a gider. Videoların kendisi verilmez. Kurgu'daki tek araçları kurgu'dur; serbest kodu sen açmadıkça ne
program çalıştırabilir ne de bilgisayarındaki dosyalara dokunabilirler. Seçtiğin, o klasörde kalır; başka bir klasörde başkasını seçebilirsin.
Aşağıda "Claude" denen yerlerde seçtiğin yapay zekâ çalışır.

Fareyle düzeltmek ve son halini almak hiçbiri olmadan da çalışır.

Simge masaüstünde yoksa ya da bu klasörün yeri değiştiyse, bu klasörde bir terminalde:

```powershell
node bin/kurgu.mjs app --icon
```

## Claude Code'dan ve Antigravity'den kullanmak

Gerekenler Node 22 ya da üstü ve ffmpeg. Bu klasörde, bir terminalde sırayla:

```powershell
npm link
```

```powershell
kurgu install-skill --claude --antigravity
```

```powershell
kurgu doctor
```

İlki `kurgu` komutunu her yerden çalışır yapar. İkincisi ajanlara aracı öğreten tek dosyayı ayar
klasörlerine kopyalar (`~/.claude/skills/kurgu` ve `~/.gemini/config/skills/kurgu`). Üçüncüsü her şeyin
hazır olup olmadığını söyler.

Ajan ilk kez bir `kurgu` komutu çalıştırırken izin sorar. Her seferinde beklemek istemezsen o pencerede
"bir daha sorma" anlamına gelen seçeneği seç.

Sonra videonun bulunduğu klasörde Claude Code'u ya da Antigravity'yi aç ve düz cümleyle yaz.

## Neler isteyebilirsin

- "cekim.mp4'teki sessizlikleri at, önizleme ver"
- "Bundan 30 saniyelik dikey bir video çıkar, başına 'Ankara'da bir gün' yaz"
- "Bütün videoların en güzel yerlerinden 40 saniyelik bir özet yap"
- "Hangi çekimler bulanık ya da titrek? Onları koyma"
- "Aynı şeyi üç kez çekmişim, en iyisini koy"
- "Şu ekran görüntüsündeki yer hangi videoda, onu bul"
- "Videoyu baştan sona izle, neyi düzeltmeliyim?"
- "Son yaptığında ne değişti? Eskisiyle yan yana göster"
- "Dikey yap ama hiçbir yeri kesilmesin, kenarları bulanık olsun"
- "İkinci kesim çok erken, yarım saniye geç başlasın"
- "Müziği kıs, sonunda yavaşça bitsin"
- "Ses kaydımı görüntülerin üstüne koy, ben konuşurken müzik kısılsın"
- "Fotoğraflar birbirine yumuşak geçsin, video siyahtan açılıp siyaha kapansın"
- "Fotoğraflara yavaşça yaklaş, başlık yumuşakça belirip kaybolsun"
- "Görüntüler müziğin ritmine göre değişsin"
- "Yürüdüğüm bölümü hızlandır, atladığım anı ağır çekim yap"
- "Ben konuşurken araya drone görüntüsü koy, logom hep sağ üstte dursun"
- "Firmamın logosunu internetten bul, sona koy"
- "Fiyatlardan bahsettiğim bölümü çıkar, kalanına altyazı koy" (konuşmayı kendisi yazıya döker, aşağıya bak)
- "Arkadaki fan sesini azalt, iki kişinin sesi eşit olsun"
- "Bu bölüm karanlık, biraz aydınlat; ikinci kameranın rengi birincisi gibi olsun"
- "Gökyüzü daha koyu mavi olsun, videonun tamamına eski film havası ver"
- "Arkadaki adamın yüzünü bulanıklaştır, yürüdükçe takip etsin"
- "Fotoğrafta alnımdaki lekeyi sil, gökteki kuşu da kaldır"
- "Şu fotoğraf karanlık ve yamuk çıkmış; düzelt, kenarını kırp, JPG olarak ver"
- "Bütün fotoğraflara aynı tonu ver"
- "Tamam, son halini ver"
- "WhatsApp'tan göndereceğim, 16 MB'ı geçmesin"

Önizleme her zaman `.kurgu/preview.mp4`, son hali `Bitenler` klasöründeki
`<klasör adı>_final.mp4`. Beğenmediğin adım için
"geri al" demen yeterli. Aynı klasör uygulamada da açıksa yapılanlar pencerede hemen görünür.

## Renk, ışık ve fotoğraf

Claude resme bakar, ayarlar, bir daha bakar. Videoda da fotoğrafta da şunları yapabilir:

- Işık, karşıtlık, sıcaklık, doygunluk; parlak ve koyu yerler ayrı ayrı. "Kendin ayarla" dersen ölçüp ayarlar.
- Tek bir rengi değiştirmek: yalnız gökyüzünün mavisi, yalnız çimenin yeşili.
- Hazır görünümler: film, sinema, altın saat, gece, soluk, siyah beyaz ve başkaları. Başka programlardan aldığın renk
  dosyaları da olur (`.cube`); dosyayı videoların yanına koyup adını söyle.
- Keskinlik, bulanıklık, parıltı, köşelerin kararması, film greni.
- Döndürmek, aynalamak, eğri ufku düzeltmek, kırpmak, fotoğrafa çerçeve koymak.
- Resmin yalnız bir yeri: yüzü ya da plakayı gizlemek, arkayı bulanıklaştırmak, gökyüzünü koyulaştırmak. Gizlenen şey
  hareket ediyorsa bulanıklık onunla gider, yaklaşınca büyür.

Düzenlenen fotoğraf videoda da öyle görünür. Ayrı bir dosya olarak da alabilirsin: tam boyda, JPG ya da PNG, videoların
olduğu klasöre. Kendi fotoğrafın olduğu gibi kalır.

Bunların çoğunu pencerede kendin de yaparsın: sağdaki **Görüntü** sekmesi. Fotoğraf için soldan fotoğrafı seç, "Düzenle"ye bas;
bitince "Fotoğrafı kaydet" onu klasörüne koyar. Yalnız bir yeri ayarlamak (yüz gizlemek gibi) ve ışık eğrisi şimdilik Claude'a
yazarak olur.

Birinin yüzünü gizlettiysen videoyu paylaşmadan önce o bölümü baştan sona izle. Yüz bir şeyin arkasına girip çıkarsa takip
onu kısa süre kaçırabilir; Claude bunu sana söyler, ama son kararı gözünle ver.

## Çekimlere bakmak

"En güzel yerlerini seç" deyince Claude bütün dosyaları baştan sona ölçer: hangi an net, hangisi titrek, nerede bir şey
oluyor, nerede konuşuluyor. Bir dakikalık videoya ilk bakış yaklaşık bir saniye sürer. Bulanık, karanlık ve titrek yerleri
almaz, aynı şeyi iki kez koymaz, sözü ortasından kesmez.

Ölçü, neyin önemli olduğunu bilmez: bebeğin ilk adımı biraz titrek çekilmiş olabilir. Mutlaka girmesini istediğin bir an varsa
söyle. Seçilenleri Claude sana gösterir, beğenmediğini çıkarırsın.

Aynı şeyi birkaç kez çektiysen onları bulur, yan yana koyar ve en iyisini söyler. Altyazı dosyası varsa baştan başladığın
cümleleri de bulur. Bir ekran görüntüsü verirsen onun hangi videoda, kaçıncı saniyede olduğunu arar. Görüntüyü bütün olarak
karşılaştırır: köprüye öbür yandan bakan çekimi tanımaz.

Video bitince Claude'dan baştan sona bakmasını isteyebilirsin. Hiçbir şey olmayan bir başlangıcı, okunmaya yetişmeyen yazıyı, iki
kez geçen görüntüyü, sesin birden kesildiği yeri böyle bulur. Bunları bilerek yaptıysan öyle kalsın de; o yalnız ölçer.

## Videoyu Neon'a izletmek

Claude videoya resim resim bakar ve sesi duymaz. Google'ın modeli Gemini Neon ise videoyu sesiyle izler: kim ne diyor, nasıl
söylüyor, arkada ne duyuluyor, ne oluyor. "En içten söylediğim yeri bul" ya da "hangi çekimde daha iyi anlatmışım" dersen Claude
ona sorar, cevabına göre keser.

Neon Google'da çalışır. Videonun küçük bir kopyası sesiyle oraya gönderilir ve Google aboneliğinin sınırından harcar; bir dakikalık
video yaklaşık bir dakika sürer. Pencerede önce sana sorulur, "İzin ver" demezsen hiçbir şey gitmez. İzin yalnız o klasör içindir;
yazışmanın üstündeki "Neon'u kapat" onu geri alır. Terminalde aynısı: `kurgu watch --allow` ve `kurgu watch --forbid`.

Bunun için Google'ın `agy` programı kurulu ve hesabına girilmiş (`agy login`), aboneliğin de Neon'u içeriyor olmalı (AI Pro ya da
Ultra). Neon yanılabilir: söylediği saniyeler konuşmada yarım, görüntüde bir saniye kadar oynar.

## Konuşmanın metni ve altyazı

"Altyazı koy", "şu cümleyi çıkar", "en iyi 30 saniyeyi seç" demen yeter: Claude konuşmayı yazıya döker, her kelimenin zamanını
bilir. İlk seferinde bir dosya indirmek için sana sorulur (574 MB, yalnız bir kez; herkese açık Whisper modeli, huggingface.co
sitesinden). Sonrası bu bilgisayarda, internetsiz yapılır; videoların hiçbir yere gitmez.

Özel adlar yanlış duyulabilir. "Norvan değil Morvan" demen yeter; altyazının her yerinde düzelir.
Hazır altyazı dosyan varsa aynı adla videonun yanına koy (`cekim.mp4` için `cekim.srt` ya da `cekim.vtt`); dosya varsa hep o geçerlidir.
"Altyazıyı kelime kelime koy, söylenen kelime sarı olsun" dersen telefon videolarındaki gibi görünür.
Altyazı her kesimden sonra kendiliğinden doğru yerinde kalır.

## Elle kullanmak

Ajanın kullandığı komutların hepsi sana da açık:

| Komut | İşi |
|---|---|
| `kurgu ingest cekim.mp4` | Videoyu içe alır (küçük bir çalışma kopyası üretir) |
| `kurgu get https://ornek.com` | İnternetteki bir sayfada hangi logo ve resimlerin olduğunu söyler; bir dosyanın adresi verilirse onu indirip içe alır |
| `kurgu look cekim --strip` | Kareleri ses dalgasıyla birlikte resim olarak çıkarır |
| `kurgu shots` | Her çekimi bir resim ve bir satırla anlatır: netlik, titreme, ışık, ses, kusurlar |
| `kurgu best 30` | En iyi 30 saniyeyi seçer, gösterir, ekleyen komutu yazar |
| `kurgu measure` | Kliplerin ışığını ve rengini sayıyla söyler, göze batan geçişleri bulur |
| `kurgu find ekran` | Bir fotoğraftaki görüntünün hangi videoda, kaçıncı saniyede geçtiğini bulur |
| `kurgu repeats` | Birden çok çekilmiş aynı şeyleri yan yana koyar, en iyisi başta; yeniden söylenen cümleleri de bulur |
| `kurgu compare` | Son adımın neyi değiştirdiğini satır satır söyler, eskisini ve yenisini yan yana gösterir |
| `kurgu review` | Bitmiş videoya baştan sona bakar: neyi onarmalı, neyi bir daha düşünmeli |
| `kurgu look cekim --sound` | Sesin resmi: konuşma, müzik, uğultu, çok yüksek kaydedilmiş yerler |
| `kurgu look tl 8.5 --grid` | Karenin üstüne yüzdeli çizgiler koyar |
| `kurgu listen all` | Konuşmaları bilgisayarında yazıya döker, altyazı bundan yapılır |
| `kurgu do "captions; say 'norvan' 'Morvan'"` | Altyazı koyar, yanlış duyulan adı düzeltir |
| `kurgu watch cekim` | Neon videoyu sesiyle izler: kim ne diyor, nasıl söylüyor, ne oluyor (izin ister) |
| `kurgu words cekim` | Altyazı dosyası varsa ya da Neon dinlediyse ne zaman ne söylendiğini yazar |
| `kurgu fonts` | Yazılara yakışan fontları yan yana, örnekleriyle gösterir |
| `kurgu transitions` | Geçiş efektlerini senin videondaki bir kesimin üstünde gösterir |
| `kurgu do "add cekim nonsilent; canvas 9:16"` | Kurguyu değiştirir |
| `kurgu do "color c2 auto; photo img_0412 straighten=2"` | Rengi, ışığı ve fotoğrafları ayarlar |
| `kurgu do "steady c1 c4"` | Elde çekilip titreyen görüntüyü sakinleştirir |
| `kurgu do "ramp c2 1 0.3 1; reverse c4; freeze end"` | Hızı yumuşakça değiştirir, geriye oynatır, kareyi dondurur |
| `kurgu do "mark circle 62%,40% 12%,20% 8-10; sound pop 8"` | Bir yeri daire, ok ya da kutuyla gösterir, küçük bir ses koyar |
| `kurgu do "fit c1 part=1/2; over konuk 3-9 part=2/2"` | Ekranı böler, iki görüntüyü yan yana gösterir |
| `kurgu do "over sunucu 0-9 key=green"` | Yeşil perdeyi kaldırır, arkasına alttaki görüntü gelir |
| `kurgu do "level all"` | Yakındaki de uzaktaki de aynı yükseklikte duyulur |
| `kurgu do "voice all"` | Konuşmayı netleştirir: boğuk ses açılır, kısık sözler yükselir, oda yankısı azalır |
| `kurgu look photos` | Bütün fotoğrafları yan yana gösterir |
| `kurgu photo img_0412` | Düzenlenen fotoğrafı tam boyda kaydeder |
| `kurgu collage all` | Fotoğrafları tek resimde yan yana koyar |
| `kurgu check` | Her kesimin iki yanını gösterir, kelime ortasından kesileni söyler |
| `kurgu render` | Önizleme |
| `kurgu render --final` | Tam kalite, ses düzeyi yayına uygun. `--max 16` eklersen en çok 16 MB |
| `kurgu undo` | Son adımı geri alır |
| `kurgu app .` | Bu klasörü uygulamanın penceresinde açar |

Tüm liste `kurgu help`, kurgu işlemleri `kurgu help do`, tek bir işlem mesela `kurgu help color`.

## Ne kadar sürüyor

52 saniyelik Full HD bir videoyla 1.0.0'da, bu dizüstünde ölçüldü. Kurgu 26 saniyelik dikey bir video: sessizlikler atılmış,
18 klip, başlık, müzik ve altyazı.

| İşlem | Süre |
|---|---|
| Videoyu içe almak (bir kez) | 8 sn |
| Kareleri ses dalgasıyla resim yapmak | 0,5 sn |
| Kurguyu değiştirmek, kaç işlem olursa olsun tek komutta | 0,3 sn |
| Bütün kesimlerin denetim resmi | 3 sn |
| Önizleme, her değişiklikten sonra | 1 sn |
| Final | 21 sn |
| Tek kesim değişince yeniden final | 4 sn |

## Bilmen gerekenler

- Claude bugün sesi duyamıyor ve videoyu izleyemiyor; yalnızca resim okuyor. Araç bu yüzden kare
  sayfaları, ses dalgası ve sessizlik ölçümleri üretir. Konuşmada **ne dendiğini** bilgisayarında
  çalışan modelden, yanına koyduğun altyazı dosyasından ya da, izin verdiysen, Neon'dan bilir.
- Ajan video izleyebildiğinde `kurgu clip` ona küçük, sesli bir video verir; başka değişiklik gerekmez.
- Gürültü temizleme fan, uğultu, hışırtı gibi **sabit** sesler içindir. Yankıyı, köpek sesini ya da arkada konuşanları
  gideremez. Sonucu ajan duyamaz, kulağınla sen dinle.
- `.kurgu` klasörü önbellektir. Silersen yalnızca geri al geçmişi gider, gerisi yeniden üretilir.
- Telefonun HDR çektiği videolar kendiliğinden normal renklere çevrilir; sonuç her ekranda aynı görünür.
- Henüz olmayan: konuşmayı internetsiz, kendi başına yazıya dökmek.
- Yalnızca Windows 11'de denendi. Uygulamanın penceresi yalnız Windows'ta çalışır ve Edge ya da Chrome ister.
- Her sürümde ne değiştiği `CHANGELOG.md` içinde.

## Geliştirme

`npm test` tüm sınamaları çalıştırır. Yapı ve kurallar `AGENTS.md`.
