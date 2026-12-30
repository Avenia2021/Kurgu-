# Bu depoda çalışan ajanlar için

`kurgu`, ajanların komut satırından sürdüğü bir video kurgu aracı; insanlar için de bir penceresi var. Aracı **kullanmak**
için `skill/kurgu/SKILL.md`, **geliştirmek** için bu dosya.

**Kullanıcı bir videoyu kurgulatmak istiyorsa** önce `skill/kurgu/SKILL.md` dosyasını baştan sona oku; gerisi seni ilgilendirmez.
`kurgu` komutu bulunamazsa aynısı şöyle çalışır: `node "<bu klasör>/bin/kurgu.mjs" -C "<videoların klasörü>" <komut>`. Proje,
videoların durduğu klasörde kurulur, burada değil; bu klasörde hiçbir dosyayı değiştirme. Videoların yeri söylenmediyse sor.

Aşağısı `kurgu`nun kendisini geliştirenler için.

- Node 24, ESM, bağımlılık yok. ffmpeg/ffprobe 9.1, her zaman argüman dizisiyle (`src/ff.mjs`), kabuk yok.
- Sınama: `npm test`. Tek dosya: `node --test test/look.test.mjs`. ffmpeg'li sınamalar küçük, kare
  numarası resme gömülü kaynaklar üretir (`test/helpers.mjs`), bunları geçici klasörde saklar.
- Önce başarısız bir sınama, sonra kod.

## Bozulmaması gerekenler

- Bellekte zamanlar tam sayı tuval karesidir, diskte ve çıktıda saniyedir.
- Hızı değişen klibin `in` ve `out` değeri, klibin **oynattığı** karelerle sayılır: kaynak saniyesi = kare × hız / fps.
  Uzunluk her klipte `out - in` kalır. Kaynağa bakan kod `paced(p)` üstünden çalışır; orada her hız ayrı bir
  kaynaktır (`cekim@2`). Kullanıcıya hep kaynağın kendi saniyesi yazılır. İstenen kenarlar bu karelere tam denk
  gelmiyorsa klibin `asked` alanında kaynağın saniyesi olarak durur; hız ya da tuvalin
  kare hızı değişince kenarlar oradan hesaplanır.
- Proxy ve önizleme parçaları `picture.mjs` içindeki `INTRA` ve `TAGS` ile birebir aynı ayarla kodlanır;
  önizlemenin yeniden kodlamadan birleşmesi buna bağlıdır. Ayar değişirse `ingest.mjs` ve `plan.mjs`
  içindeki `VERSION` artırılır.
- Orijinal dosya yalnız `original.mjs` içindeki `readOriginal` ile okunur: kareleri dosyanın başından sayar ve
  zaman damgalarını proxy'ninkilerle (`times.txt`) karşılaştırır. Kendi `-ss` aramanı yazma; bazı dosya
  türlerinde kare kaydırıyor.
- Resmin üstüne çizilen her şey `draw.mjs` içindedir; önizleme ve final aynı süzgeçleri kullanır. `xfade`
  zaman damgalarını ilk girdisinden alır: orijinal okunurken ilk girdi hep resmin kendisi (ya da kopyası) olmalı.
- Duran yazıyı `text.mjs` (`drawtext`), hareket edeni `moving.mjs` çizer: her kare için bir satır olan bir ASS altyazısı yazar, ffmpeg'in `ass`
  süzgeci onu çizer. İkisi aynı yerde durmalıdır; sınama, dinlenen yazıyı duranla karşılaştırır. Satır aralığı `fonts.mjs` içindeki `height`tir,
  `drawtext` de onu kullanır. Bir parça yazının ortasından başlıyorsa süzgeç saati ona göre kaydırır (`played`).
- Karenin bir parçası (`part=2/4`) nerede durur, `over.mjs` içindeki `panel` söyler; bir görüntünün sığacağı yer hep `boxOf`, nasıl sığacağı
  `fitOf` ile sorulur, `canvas`tan doğrudan alınmaz. Kareyi örten görüntü `covers` olandır: parçası, perdesi (`key`) ya da yeri olan örtmez.
- Kendi yolundan giden kadraj (`punch`, `fit follow=`) klibin `path` alanındadır: `[kaynağın saniyesi, x%, y%, yakınlık]`. Hesabı `sweep.mjs`
  yapar; `path` varken `x`, `y`, `zoom` bekler, silinince geri gelir. Karenin neresinin göründüğünü soran kod `viewAt`'i değil `viewOf`'u çağırır.
- Yazının kenarı, gölgesi ve kutusu `inkOf` (`moving.mjs`) içindedir; bunlardan biri verilen yazı dururken de ASS ile çizilir. İsim yazısı
  `bar` alanı olan yazıdır, yeri `layoutName` ile bulunur.
- Üste konan görüntünün gelişi ve gidişi ayrı uzunluktadır: `softEnds`. Küçük olan kısa bir yol gelip belirir, kareyi kaplayan kenarın dışından
  girer ve o sırada `covers` sayılmaz. Köşe, çerçeve ve gölgeyi `rim.mjs` bir kez çizip `.kurgu/over` içinde saklar.
- `speed ... smooth`, hızı değişen (`course`) bir kaynaktır; ara kareleri `made.mjs` içindeki `smoothed` çizdirir.
- Yeşil perdeyi `key.mjs` kaldırır. Projede perdenin ölçülmüş rengi durur (`#2f9a4a:40`), `green` sözü değil: sonradan başka bir şey ölçülmez.
- Geçişlerin listesi `ways.mjs` içindedir. ffmpeg'in bildiklerini `draw.mjs` içindeki `mix` çizer, formülü olanları `crossing.mjs`: bir ffmpeg iki
  resmi verir, `formula.mjs` arasını hesaplar, ikinci ffmpeg yazar (`ff.mjs` içindeki `through`). Formülü kurgu kendisi okur; çizen işleve
  yalnız sayılar ve oradaki hazır parçalar girer, kullanıcının yazdığı metin hiçbir zaman kod olarak çalıştırılmaz. Aynı formül
  başka resim verecekse `VERSION` artırılır. İşlev satır satır çağrılır; bütün kareyi tek döngüde çizen, beş kat yavaştı.
- Üste konan görüntüyü `layers.mjs` hazırlar, `over.mjs` içindeki `paint` çizer. Onu dosyadan ffmpeg'in `movie` süzgeci okur;
  böylece zincirin tek girdisi alttaki resim, zaman damgaları da onunkiler kalır. Kareyi kaplayan görüntü çizilmez,
  planda klibin yerine geçer (`plan.mjs`).
- Altyazılar saklanmaz: `kurgu.json` yalnız isteği (`captions`) tutar, yazılar her çizimde `speech.mjs` içindeki
  `captionsOf` ile kliplerden ve kaynağın yanındaki dosyadan (`transcript.mjs` bulur) türetilir. Orada zamanlar
  kesirli tuval karesidir, kaynaktaki kelimeler saniyedir. Çizime `planTimeline` içinde sıradan yazı olarak girerler.
- Konuşmayı `listen.mjs` yazıya döker: ffmpeg'in `whisper` süzgeci bir seferde 30 saniye dinler ve kelimenin ortasından keser. Bu yüzden
  kayıt duraklardan bölünür (`piecesOf`), parçalar 30 saniyelere sığdığı kadar yan yana konur (`packed`; model boş saniyeye de aynı
  süreyi harcar, o yüzden kısa kayıtlar birlikte dinlenir), satırlar `linesFrom` ile yerine döner. Sonuç
  `src/<ad>/listened.json` içindedir, yöntem değişirse oradaki `VERSION` artırılır. Modeli yalnız kullanıcının "evet"i indirir:
  terminalde `--fetch`, pencerede sayfadaki düğme (`desk.ear`); Claude'a kapalıdır (`permit`). Sınamalar gerçek modeli indirmez.
- Yanlış duyulan kelimenin doğrusu projededir (`state.said`), `wordsOf` içinde `putRight` ile uygulanır; dinlenen metne dokunulmaz.
- HDR kaynak, orijinalin okunduğu her yerde `scaleTo` (ya da `resize`) içinde normal ışığa çevrilir. Rengi `hdr.mjs`
  hesaplar, ffmpeg `.kurgu/lut` içindeki tablodan okur; tabloyu `writeTable` yazar.
- Işık ve rengin hesabı `tone.mjs` içindedir (`recipe`); `grading.mjs` aynı sayılardan ffmpeg süzgeci yazar. Biri değişirse
  öteki de değişir: sınama, çıkan rengi hesapla karşılaştırır. ffmpeg'in hızlı süzgeci olmayan ayarlar (`palette.mjs`: tek
  renk, eğri, hazır görünüm, `.cube`) `.kurgu/tone` içine tablo olarak yazılır (`writeTables`). Hesap değişirse oradaki
  `VERSION` artırılır. Resmin bütününe yapılanlar (keskinlik, gren gibi) `effects.mjs` içindedir, ölçüleri karenin eninin payıdır.
- Fotoğraf dosyasındaki renk bilgisini (ICC, telefonlarda Display P3) `icc.mjs` okur; `probe.icc` içinde durur ve HDR gibi
  `resize`, `resizeClear`, `scaleTo` içinde normal ekranın renklerine çevrilir (`hdr.mjs` içindeki `isOther`, `lighten`). Klasöre
  ya da Claude'a giden resim dosyası `NO_PROFILE` süzgecinden geçer, yoksa eski bilgi renkleri bir kez daha çevirir.
- `probe.alpha`, resimde gerçekten saydam yer var demektir; biçimin buna izin vermesi yetmez. Saydam resme efekt konmaz.
- Düzlemlerine ayrılıp birleştirilen resim (`mergeplanes`, `extractplanes`) hangi kareden geldiğini unutur; sonuna `AS_IT_CAME` konur, yoksa orijinali
  okuyan taraf kareleri yanlış sanır. Gri resim `lutyuv` ile değil `lut` ile değiştirilir: ötekinin önüne ffmpeg ışığı geren bir çevirici koyar.
- Işığın titremesi (`flicker.mjs`) küçük kopyadan bir kez ölçülür (`light.json`); her karenin ne kadar parlatılacağı yalnız yakınındaki
  karelerden hesaplanır. ffmpeg'in `eq` süzgeci `gamma` verilmeden bir basamak karartır. Hesap değişirse `plan.mjs` içindeki `EVENED` artırılır.
- Döndürme, aynalama, mercek (`lens`), karşıdan görme (`upright`), eğri düzeltme ve kırpma `geometry.mjs` içindedir ve hep bu sırayla, kareye
  yerleştirmeden önce yapılır. Merceğin ve `upright`ın büyütmesi her yerde başkadır (`growth`); yer hesabı ffmpeg'in çizdiğiyle
  sınanır (`lens.test.mjs`).
- Fotoğrafın kendi ayarları `state.photos` içinde adıyla durur. `develop.mjs` onları küçük kopyaya (`src/<ad>/edited`) ve tam
  boya (`.kurgu/photo`) uygular; öteki kod düzenlenmiş dosyayı `editedFile` ile bulur, fotoğrafı yeniden ayarlamaz.
- Resmin bir yerine yapılan ayar (`area`) çekilen şeye bağlıdır: yeri, kaynağın kendi resminin yüzdesi olarak saklanır, kareye
  göre değil. Takibi `follow.mjs` hesaplar, `mask.mjs` çizer. Boyu kare kare değişen resimden sonra (`scale` `eval=frame`) renk
  biçimi değiştirilmez: ffmpeg'in araya koyduğu çevirici her kareyi ilk karenin boyuna döndürür.
- Leke silme (`heal`) de bir `area`dır: örten parçayı `heal.mjs` bir kez arar, yeri ve ışık farkı ayarın içinde saklanır, her çizimde aynı
  yer çıkar. Yer ya da boy değişince yeniden aranır; fotoğrafın ayarı değişince kliplerdekiler `carryAreas` içinde yeniden ölçülür.
- Gizlenen şey sonraki bir düzeltmeyle ortaya çıkmamalıdır: takip edilen yer, klip uzayınca `followOn` ile sürdürülür, fotoğraf
  kırpılınca ya da döndürülünce kliplerdeki yerler `carryAreas` ile taşınır. Üst üste binen yerler `rowsOf` ile sıraya dizilir,
  en çok 12 sıra çizilir (`ROWS`).
- Yazılan proje geri okunabilmelidir: `commit` önce `unreadable` ile dener, okunamıyorsa hiçbir şey yazmaz.
- Uzun süzgeçler komut satırına sığmaz (Windows'ta 32 bin harf); `ff.mjs` onları dosyaya yazıp oradan okutur.
- Son hal de parçalardan birleşir: `render.mjs` içindeki `cover` önce hazır parçaları kullanır (bir parça ilk karesinden başlayıp istenen
  karede bırakılabilir, çünkü sonraki kareye bakan kare yoktur: `-bf 0`), kalan boşlukları `inParts` ile en çok `FILM` karelik böler. Kodlama
  ayarına `-bf` eklenirse bu bozulur.
- Bitmiş film `Bitenler` klasörüne gider (`project.mjs` içindeki `DONE`). Pencereden yalnız yazışmada adı geçen dosya açılır (`desk.madeFile`).
- Uzun parçaların önizlemesi `inParts` ile bölünür; kesilince biten bölümler durur, sonraki çizim oradan sürer. Önizlemeyi çizen
  süreç düşük öncelikle çalıştırılmaz: meşgul bilgisayarda hiç ilerlemiyor.
- Kaydedilen fotoğraf `photo:<ad>` diye kayda geçer; aynı adlı iki fotoğraf birbirinin üstüne yazılmasın diye her birinin dosyası ayrıdır.
- Yalnız ses içeren kaynağın karesi yoktur (`meta.frames` 0) ve tuvalin kare hızı değişince yeniden okunmaz. Uzunluğu
  `stretch.mjs` içindeki `timed` ile sesten sayılır.
- Klasörün dışına çıkan yol `inside.mjs` içindeki `inside` ile anlaşılır. Windows'ta 235 harften uzun yolda ffmpeg çalışmaz;
  `checkLength` bunu baştan söyler.
- Yarıda kesilen işin dosyalarını `cache.mjs` içindeki `tidy` toplar; geçici dosyanın adında onu yazan sürecin numarası bulunur.
  `look` ve `clip` klasörlerine bakmaz: oradaki adlarda saniyeler var, numarayla karışır.
- Bir komut kaynakların notlarına klip başına bakacaksa `ingest.mjs` içindeki `metas` ile bakar: yüzlerce klip aynı birkaç dosyayı sorar.
- Araya yazılan bir dosyadan okunan resim `TAGS` ile yeniden etiketlenir (`crossing.mjs` içindeki `between`): etiketsiz resmin üstüne
  çizilen yazı başka renk çıkar.
- Bir işlemde `all` yanında başka adlar da yazılabilir; hepsini `timeline.mjs` içindeki `named` bulur, tanımadığı ada hata verir.
- Bir çekimin nasıl olduğunu `sight.mjs` bir kez ölçer ve kaynağın klasöründe saklar; ölçüler değişirse oradaki `VERSION` artırılır.
  Sayıların ne demek olduğu (net, titrek, karanlık, güzel) yalnız `judge.mjs` içindedir. `shots.mjs` ve `best.mjs` ikisini kullanır.
  Eşikler iki yoldan denenir: `test/camera.mjs` her hareketi bilinen bir kamerayla film üretir, sonra gerçek videoya bakılır.
- `measure` komutunu `exposure.mjs` yapar (`measure.mjs` piksel toplar). Önerdiği sayılar `color auto` ile aynı yerden,
  `tone.mjs` içindeki `balance`'tan gelir; ikisi ayrı şey söylememelidir. Karede görünmeyen yer ölçülmez (`asShown`,
  `inFrame`). İki klip, birinin yerini öteki aldığı anda ölçülen kareyle karşılaştırılır (`meetings`).
- İki görüntünün aynı yeri gösterip göstermediğini `views.mjs` söyler: önce saklanan küçük kopyalarla (`likeness`), sonra kareyi
  okuyarak (`closely`). `find.mjs` bütün boylara bakar, `repeats.mjs` yalnız aynı uzaklıktan çekilmişlere. Aynı yer 0.95 ve üstü,
  başka yer en çok 0.61 çıkar; sınır (`SAME`) arada durur ve değişirse ikisi de yeniden ölçülür.
- `review` hiçbir şeyi kendi hesaplamaz, ötekilerin bulduğunu toplar: kesimleri `check.mjs` içindeki `examine`, ışığı `lightsOf`,
  tekrarları `twice`, bozuk sesi `faultNotes` söyler. Yeni bir kusur ait olduğu yerde aranır, `review.mjs` onu sıraya koyar. Önerdiği
  işlem `; ` işaretinden sonra gelir, olduğu gibi çalışır, notu ortadan kaldırır ve başka bir not doğurmaz (yaklaştıran öneri
  resmi yumuşatmaz, kısaltan öneri üstteki yazıyı götürmez); sınaması bunu dener.
- Duran resmi `review.mjs` içindeki `frozen`, kısa sessizliği `silences` söyler, yalnız çizimde: çekilmiş görüntü hiçbir zaman o kadar durmaz, çizimde de yazılmamış ses yoktur. Eşikler 44 deneme filminden
  ölçüldü: resim ya hemen kıpırdıyor ya da bir saniyeden uzun, nokta nokta aynı duruyor, arası az.
- Kareyi neyin doldurduğunu, hangi klibin ne zaman göründüğünü `timeline.mjs` içindeki `seenParts` söyler: örtülen ve sondan
  sonrasına kalan yer onda yoktur. İzleyenin gördüğüyle ilgili her şey ona bakar.
- Bir kaydın devamı olan iki klibin sesi farklı değiştiriliyorsa (`denoise`, `voice`, `level`) kesimde bir kare boyunca ikisi birden duyulur
  (`soundItems` içindeki `melts`); yoksa kesim tıklar. Bir notun önerdiği işlem notu ortadan kaldırmalıdır: `unevenNotes` önerisini
  önce hesapta dener, `level`in yetişemediği kadar uzaktaki sesi ikinci kez söylemez.
- Sesin resmini, uğultuyu ve çok yüksek kaydedilmiş yerleri `spectrum.mjs` bulur; çizim `look.mjs` içindeki `drawStrip`'tedir.
  Hangi klipte olduklarını `faults.mjs` söyler: karışıma değil her kaydın kendi sesine bakar, müzik ve `vol` onları gizlemesin.
  Karışımda tepesi kesilen yeri `mixToWav` bildirir. Uğultu, tam 50 ya da 60 Hz ve katlarında, vurmadan sürüp giden çizgidir;
  eşikler değişirse müzik, davul ve uğultulu konuşma birlikte denenir.
- Müziğin vuruşlarını `beat.mjs` bulur. `timeline.mjs` ona bağlı olduğu için o da projeden hiçbir şey almaz (yoksa modüller
  birbirini bekler). Bulunanı `hearing.mjs` içindeki `beatsOf` saklar; yöntem değişirse oradaki `BEATS` artırılır.
- Gürültü temizleme `denoise.mjs` (hesap) ve `clean.mjs` (gürültüyü öğrenme, çekirdeklere bölme) içindedir. İş, kaynağın
  başından sayılan sabit adımlarla yürür; böylece hangi parça istenirse istensin aynı ses çıkar. Temizlenen ve hızı değişen
  sesler `stretch.mjs` içinde yapılır; öteki kod onları yalnız `tapes` üstünden görür.
- Net konuşma (`voice`) aynı pencerelerin içinde yapılır: `voice.mjs` içindeki `profileOf` kayıttaki sesi bir kez ölçer (`hearing.mjs`
  içindeki `voiceOf` saklar; ölçü değişirse oradaki `VOICE` artırılır), `speaker` her pencerede hangi frekanstan ne kadar
  kalacağını söyler. Yaptığı iş değişirse `stretch.mjs` içindeki `VERSION` artırılır. Kısık söz, sesi en çok olan adımlardan
  ölçülür; yoksa kelimenin arkasından gelen yankı kısık söz sanılıp yükseltilir.
- Sesleri eşitleme (`level`): `level.mjs` içindeki `phrasesOf` kaydın tamamında kimin ne zaman, ne kadar yüksek konuştuğunu bir kez bulur
  (`hearing.mjs` içindeki `phrasesIn` saklar; bulma değişirse oradaki `PHRASES` artırılır). Birbirine yakın ve aynı yükseklikteki sözler tek kişi
  sayılır, birlikte oynatılır. `voice` ile birlikteyse o, sözü kişinin kendi yüksekliğine getirir (`aimsOf`), eşitlemeyi bu yapar.
- Bas, tiz, yer ve kalınlık (`eq`, `air`, `pitch`) `sounding.mjs` içindedir; ffmpeg süzgeci olarak `stretch.mjs`te, hız ve temizlikten
  sonra uygulanır. Oda ve salon öncekini de duyurduğu için parça 2 saniye önceden okunur ve başı atılır; bölünen klip bu yüzden aynı duyulur.
- Bir klibin sesi resminden ayrılabilir: `lead` onu kesimin önüne ya da arkasına taşır, `hear` başka bir kayıttan alır. Nerede neyin
  duyulduğunu yalnız `timeline.mjs` içindeki `soundSpans` söyler (`c` duyulan klip, `clip` çizelgedeki); sese bakan kod
  `state.clips`e değil ona bakar. Müziğin ve üsttekilerin bir aralıktaki seviyesi `quiet` içindedir, yazılar gibi kesimlerle kayar.
- İki kaydın aynı an olduğunu `sync.mjs` bulur: önce sesin ne zaman yükseldiğiyle kabaca, sonra sesin kendisiyle binde bir saniyeye
  kadar. Hiç ilgisi olmayan iki kayıtta bir yer 15'e kadar "net" çıkabiliyor, aynı odadaki iki mikrofonda 25 ve üstü; sınır (`SURE`)
  arada durur. Yanlış eşlemektense eşleşmiyor demelidir.
- Videoya uydurulan şarkının (`fitsong.mjs`) devamı ayrı bir müzik parçasıdır, `rest` alanı başını söyler; başı nereye giderse o da gider.
  Vuruş kareye denk gelmez, artanı `nudge` tutar (saniye): yüzde bir saniyelik bir kayma bile tökezleme gibi duyulur.
- Titremeyi giderme (`steady`): `shake.mjs` kameranın kareden kareye ne yaptığını ölçer ve saklar, `steady.mjs` her karenin nereye
  ait olduğunu yalnız yakınındaki karelerden hesaplar; klip bölününce resim bu yüzden kımıldamaz. Ölçülmemiş kaynak için `Unmeasured`
  hatası gelir; ölçüyü komutun kendisi yapar, okuyan kod değil. Aynı ayar başka resim verecekse `plan.mjs` içindeki `HELD` artırılır.
- Geriye oynayan, hızı yolda değişen ve duran görüntü (`reverse`, `ramp`, `freeze`) projede sıradan bir kaynaktır; neden ve nasıl
  yapıldığını `made` alanı söyler. Zamanın hesabı `course.mjs`, dosyanın yapılması `made.mjs` içindedir. Dosya `.kurgu/made` içinde
  durur, silinirse yeniden yapılır; adı neye bağlı olduğunun özetidir (`project.mjs`, yapılışı değişirse oradaki `MADE` artırılır).
  İşaretler (`marks.mjs` çizer) ve küçük sesler (`foley.mjs` hesaplar) de böyledir, ama hiçbir dosyadan yapılmaz: `made.of` yoktur.
  Küçük ses müzik listesindedir; `hit` alanı en yüksek yerinin başından kaç kare sonra geldiğini söyler ve onu müzikten ayırır: vuruş,
  konuşma ve müziğin seviyesi hesaplanırken sayılmaz, kesimlerle birlikte kayan yeri `momentOf`'tur, `at` değil.
  Bütün dosyaların kastedildiği yerde (`find`, `shots`, `repeats`, dosya listesi) `filmed` kullanılır, bunlar orada görünmez.
- Kayan ve yaklaşan görüntü yalnız `picture.mjs` içindeki `glide` ile (ffmpeg `perspective`) çizilir. `zoompan` ve
  `crop` tam piksele yuvarlar, yavaş hareket titrer. Kareyi bekleten süzgeç (`hold`) hareketten önce gelir.
- İnternete yalnız `web.mjs` gider: yalnız https, yalnız dışarıdaki adresler (isim bir kez çözülür, bağlantı bakılan yere yapılır; her
  yönlendirme yeniden denenir). Dosyanın ne olduğu içinden okunur, adından ya da sunucunun sözünden değil. SVG'yi tarayıcı resim olarak
  çizer, içindeki hiçbir şey çalışmaz. Pencerede Claude ancak `addressBook`'un bildiği adrese gidebilir: kendi uyduracağı adres, gördüğünü
  dışarı taşıyabilirdi. Sınamalarda internetin yerinde `KURGU_NET` ile verilen sunucu durur.
- `ops.mjs` ile `timeline.mjs` birbirini yükler: modül açılırken ötekinden bir şey okunmaz, gerekiyorsa bir işlevin içinde okunur (`likes`).
- Söylenen sözün yerini `words.mjs` içindeki `passages` bulur. Notlar (`state.notes`) çizilmez ama öteki şeyler gibi kesimlerle kayar;
  önizlemenin izine girmezler (`filmMark`; `markOf` onları da sayar, "Bunu geri al" ona bakar). Pencerede cetvelin üstündeki bayraklardır (`app/notes.js`); çizelgenin fare olayları onlara dokunmaz.
- Saklanan kurgular `.kurgu/kept.json` içindedir (`kept.mjs`); açmak geçmişe bir adım ekler, hiçbir şeyi silmez.
- `Bitenler` içindeki dosyanın boş adını `project.mjs` içindeki `doneName` verir. Bitmiş videodan tek kareyi `drawFrame`, sesi `soundFile`
  çıkarır (`render.mjs`); `frame.mjs` ve `export.mjs` kendi süzgecini yazmaz.
- Aynı videonun başka biçimi (`shapes.mjs`) projenin bellekteki kopyasından çıkar, projeye yazılmaz. Kopyanın `shape` alanı resim
  dosyalarının adına girer, yoksa asıl biçimin resmi verilirdi. Boyu kareye bağlı olan zemin ve işaretler orada başka ad alır
  (`apart`): küçük kopyaları, aynı anda çizilen önizlemeninkilerin yerine geçmesin.
- Uygulamaların sınırları ve kapattığı yerler `platform.mjs` içindedir, 2026-12'de bakıldı. kurgu'nun kendi yerleri (`pos=top`, `bottom`)
  orada hiç uyarı almamalıdır; sınaması bunu dener.
- Neon'la yalnız `neon.mjs` konuşur: Google'ın `agy` programını olduğu gibi başlatır, onun anahtarlarına dokunmaz, her izin isteğini
  geri çevirir. Ne sorulacağı ve cevabın nasıl okunacağı `watch.mjs` içindedir. Gönderen her yol önce `consent.mjs` içindeki
  `isAllowed`'a bakar; izin klasöre, bilgisayara ve kullanıcıya bağlıdır. Pencerede izni yalnız sayfadaki düğme verir (`desk.neon`),
  Claude veremez; soru açık değilken gelen "evet" sayılmaz. İzin her bölümden önce yeniden sorulur, cevabı gelen bölüm hemen yazılır:
  yarıda kalan iş, planından yediğini boşa harcamasın. Sınamalar `KURGU_AGY` ile `test/stand-in-agy.mjs` kullanır; gerçek Neon'a hiçbir sınama gitmez.
- `openProject` yalnız `{ locked: true }` ile, kilit tutulurken yazar. Okuyan komut `readProject` kullanır.
- Süzgeç grafiğindeki yollar `.kurgu` klasörüne göreli ve ASCII'dir; ffmpeg orada çalıştırılır.
- `drawtext` her zaman `fontfile` ile çağrılır, yoksa ffmpeg bu bilgisayarda çöküyor.
- Claude'un gidebileceği adresler `web.mjs` içindeki `addressBook`'tadır. Oraya yalnız kullanıcının yazdığı, aramanın bulduğu
  (`linksOf`) ve bir sayfanın gösterdiği adres girer; Claude'un kendi yazdığı hiçbir şey (dosya adı, hata iletisi, arama sözü)
  girmez, yoksa gördüğünü adresin içine yazıp dışarı taşıyabilir. Sayfayı tarayan her arama metinden bir kez geçer: iç içe
  tekrarlı bir düzenli ifade, kötü niyetli bir sayfada saatlerce sürer.
- Formülde her ara değer bir kez hesaplanır; yerini `formula.mjs` içindeki `homesOf` söyler. Bir şeyin neyden yapıldığı
  `wants`'ta, hangi tarafın yalnız gerekince hesaplandığı `isSide`'dadır; yeni bir işlev eklenince ikisi de gözden geçirilir.
- Kaynak dosyaya hiç yazılmaz. kurgu'nun üretmediği dosyaya `--force` olmadan yazılmaz.
- Kaynak dosyayı yalnız kullanıcı siler, penceredeki listeden (`desk.remove`); komutu ve işlemi yoktur, Claude'a açılmaz. Önce dosya
  Geri Dönüşüm Kutusu'na gider (`windows.recycle`), sonra kaynak projeden çıkar (`remove.mjs`). Çıkan kaynaklar `.kurgu/removed.json`
  içinde durur; eski bir sürümü okuyan her kod onu `stateFrom` ile okur, yoksa geri alınan klibin kaynağı bulunamaz. Çıkan adlar
  başka dosyaya verilmez (`namesOf`): geri alınca klip başka bir filmi gösterirdi.
- Kutuya gidemeyen dosya silinmez. Windows'un eski yolu (`SHFileOperation`) 260 harften uzun yoldaki dosyayı sormadan yok ediyordu;
  `windows.ps1` her dosyada gitmeden önce sorulan soruya bakar (`PreDeleteItem`) ve kutu demiyorsa durdurur.
- Fontları `fonts.mjs` bulur; önerilenler `KINDS` içindedir. Yeni biri eklenince duran ve hareketli yazıda aynı göründüğüne bakılır
  (`moving.test.mjs`) ve Türkçe harflerin hepsi olmalıdır.
- Çıktı ajan içindir: kısa, satır tabanlı, düz ASCII işaretler. Hata tek satır, çıkış kodu 1.

- Tek kareler çok sayıda okunacaksa bir ffmpeg'e toplu okutulur (`ff.mjs` içindeki `bundles`, `AT_ONCE`): Windows'ta süreci
  başlatmak kareyi okumaktan uzun sürer.

## Pencere

- `app/` sayfanın kendisi (derleme yok, bağımlılık yok), `src/app/` onu açan ve besleyen taraf: `app.mjs` açılış ve kapanış,
  `server.mjs` HTTP, `house.mjs` klasörler ve seçimler, `desk.mjs` açık proje, `hands.mjs` işi yapan ayrı süreçler,
  `claude.mjs` arka plandaki Claude Code, `tool.mjs` onun tek aracı.
- Sayfa kurguyu yalnız `kurgu do` diliyle değiştirir (`store.js` içindeki `edit`), zamanları kareyle (`80f`) yazar. Değişiklikler
  sıraya girer; biri görünmeden sonraki gönderilmez. Sayfanın gösterdiği her şey `board.mjs` içindeki `boardOf`'tan gelir.
- Claude'a hangi komutun hangi seçenekle açık olduğunu `tool.mjs` içindeki `permit` söyler. Yola ya da dosyaya dokunan yeni bir
  komut, seçenek ya da işlem eklenince burası da gözden geçirilir: klasörün dışına çıkan ve dosyanın üstüne yazan hiçbir şey açılmaz.
- Claude bir çağrıda birkaç komut verebilir (`["look", "a", "&&", "words", "a"]`): `tool.mjs` içindeki `inTurn` onları sırayla, her birini tek başına gelmiş gibi `permit`ten
  geçirerek çalıştırır, biri olmazsa kalanı bırakır. Zincirin tamamı, verildiği cevaba bağlıdır (`mine`): durdurulan işin kalanı sonraki cevaba sarkmaz.
- Bir zincirde aynı çizimin yan yana duran değişiklikleri (`draw a swap ... && draw a swap ...`) tek komut olarak çalışır (`tool.mjs` içindeki `joined`): her biri için tarayıcı açılıyordu. O komut ya hepsini yapar ya hiçbirini; olmazsa
  zincir eskisi gibi tek tek yürür. Hemen arkasından bakılan anlar (`draw a look 1 2.5`) da onunla birlikte çizilir (`--at`): istenenler gösterilir, kurgu'nun beş anı yine çizilir ama gösterilmez,
  orada bozulan değişiklik de geri alınsın.
- Sohbetteki `/döngü` ve `/dur`u `orders.mjs` okur, işi `desk.mjs` içindeki `nextTurn` ve `turnOver` yapar: her tur sıradan bir cevaptır, bu yüzden üç yapan da aynı çalışır.
  Döngünün hali yalnız `parts.chat.loop` içindedir, diske yazılmaz. Cevabı gelmeyen tur sayılmaz. Kimse yokken açık kalan soru döngüyü bekletmez (`unlessNobody`), sonra
  gelenler hiç sorulmaz (`quiet`). "Bitti" sözü ancak filmi değiştirmeyen iki tur üst üste söylerse sayılır (`done`). Stüdyo'nun yazışması aynı sözleri kendi döngüsüne çevirir.
- Son değişikliği reddedilmiş, filmi hiç değiştirmemiş cevap bir kez geri çevrilir (`desk.mjs` içindeki `undone`): ChatGPT arada bir hatayı geçip "yaptım" diyor. İzin verilmeyen işlem
  (`permit`) sayılmaz: yasağın etrafından dolaşması istenmez. Döngüde sorulmaz,
  orada sonraki tur bakar.
- Hazır komutlar (`/izle`, `/kısalt`...) `tasks.mjs` içindedir, sayfa da onu yükler. Yazışmada kullanıcının yazdığı durur; asıl metni gönderilirken `meant` koyar (`desk.mjs` içindeki
  `ask`, döngüde `turnText`). Yeni komut listeye eklenir, başka yerde bir şey gerekmez.
- `do`, `draft`, `draw`, `idea` ve `audio` için gelen bir sözün bütününü saran tırnağı `permit` atar: kılavuzdaki komutlar kabuk için yazılıdır, ChatGPT tırnağı da gönderiyor.
- Sunucu hiçbir işi kendi yapmaz, `hands.ask(sıra, iş)` ile bir sürece verir; her iş türünün kendi sırası vardır. Süreç işini
  ancak hazır olduğunu söyleyince (`ready`) alır: açılırken vazgeçilen iş hiç başlamaz. Uzun sürebilen
  bir iş kısa olanlarla aynı sıraya konmaz: dosya okunurken düzeltme, küçük resimler ve Durdur beklemez. Durdur, `signal` ile yalnız
  Claude'un işini keser; kullanıcınınkine dokunmaz.
- Claude'un koyduğu ve `review`ın daha bakmadığı klipleri `desk.mjs` içindeki `fresh` bilir; her `do` cevabının sonunda söylenir (`unseen`).
  Yalnız talimatta yazınca kısa filmde gözden geçirmeyi atlıyordu.
  `clear`den sonra adlar baştan verilir: aynı adlı klip orada yenidir.
- Her Claude'un kendi anahtarı vardır (`server.mjs` içindeki `tool`) ve yalnız kendi projesine açılır. Proje kapanınca anahtar da
  kapanır; arkada kalan bir Claude başka projeye yazamaz.
- İş sürerken başka proje açılmaz: `house.mjs` isteği `wish` olarak sayfaya verir, sayfa sorar. İşin ne olduğunu `desk.doing` söyler.
- "Bunu geri al" sürüm numarasına değil çizelgenin izine (`markOf`) bakar, işi `desk.takeBack` yapar: arada başka bir şey değiştiyse
  düğme çıkmaz. Gönderilmeden kalan sözler `chat.draft` içinde durur ve kutuya geri döner.
- Önizlemenin yenilenip yenilenmeyeceğini `filmMark` söyler: resimde görünen her ayar onun içinde olmalıdır.
- "Görüntü" bölmesi (`look.js`) bir değişikliği önce dener, projeye yazmaz. Renkler sayfada hesaplanır (`shade.mjs`, `tone.mjs`
  ile aynı hesap), gerisini sunucu tek kare olarak çizer (`still.mjs`); `draft.js` hangisinin gerektiğine bakar. Denenen kare,
  değişiklik önizlemeye geçene kadar videonun üstünde kalır (`player.cover`, `release`). `boardOf` içindeki `pale`, çizelgenin
  renksiz izidir; o değişmedikçe renksiz kare yeniden istenmez.
- Oradaki her değişiklik iki şey söyler: `to` parçanın nasıl olacağını, `tell` bunun kurgu dilindeki karşılığını. İkisi birbirini
  tutmalıdır. Yolda olanlar `flying` içindedir, sonraki değişiklik onların üstüne yazılır.
- Sayfanın da yüklediği modüller (`server.mjs` içindeki `SHARED`) node'dan hiçbir şey almaz. Sayfada `style` özelliği yazılmaz,
  güvenlik kuralı engeller; `style.setProperty` kullanılır.
- Kullanıcının sohbete yapıştırdığı resim `pasted.mjs` ile `.kurgu/app/pasted` içine konur (aslı ve Claude'a gidecek küçüğü), adı mesajda
  durur. Sohbette adı geçmeyen resim proje açılırken silinir.
- Aracın Claude'a gösterdiği resim yalnız `.kurgu/look` içinden gider. Küçük kopyalar `.kurgu/app` içindeki bağlantılardan verilir; dosya yeniden
  okunurken izlenen film böylece yerinde kalır.
- Tarayıcı bir filmi adresiyle hatırlar (`no-store` yetmez) ve bir sunucuya aynı anda altı istek açar. Bu yüzden önizlemenin adresi
  her açılışta başkadır, küçük resimler ikişer ikişer istenir (`pictures.js`).
- Sayfada "bu", ortada izlenen dosyadır; yoksa çizelgede seçili parça. Ctrl ile birden fazlası seçilince (`marked`, `toggle`) hepsidir ve tek
  parçaya ait düğmeler kalkar. Mesajla birlikte neyin seçili olduğu, o anki adıyla yazışmada saklanır (`about`). Dosya izlenirken tuşlar çizelgeyi değiştirmez.
- Resimdeki yazıya tıklanınca açılan bölme `title.js`'tir; yazının nerede durduğunu `boardOf` içindeki `area` söyler (`prepareText` ölçer),
  sayfa kendisi hesaplamaz. Altyazılar çizelgede bir parça değildir: seçilince `chosen()` boş kalır, bölme bunu kendisi hatırlar.
- Fareyle çekilen kenar reddedilmemelidir: sayfa sınırları `boardOf` içindeki `cut` (klibin kesildiği yer) ve `film` (kaynağın
  uzunluğu) ile, kaynağın kendi kareleriyle hesaplar. Fotoğrafın kenarı farkla yazılır (`in+=`, `out-=`), üstündekiler kaymasın.
- Kullanıcının göreceği hata `turkish.mjs` içinde çevrilir. kurgu'nun bir hata iletisi değişirse oradaki kalıp da değişir.
- Kapanan projeden, ya da sayfanın gördüğü sürümden (`version`) sonra değişmiş çizelgeden istenen tek kare hata değil, boş cevaptır.
- `windows.ps1` yalnız ASCII harf içerir (PowerShell 5.1 dosyayı bilgisayarın kod sayfasıyla okur); Türkçe metinler argümanla girer,
  cevaplar base64 satırlarla çıkar.
- Simge node'u doğrudan başlatır. `conhost --headless` denendi, simgeden açılınca program başlamadan bitiyor.
- Sınamalar görünmez bir Edge'i gerçek fare olaylarıyla sürer (`test/window.mjs`); Claude'un yerinde aynı dili konuşan
  `test/stand-in-claude.mjs` durur. Uygulamayı kendi klasörlerinden ayrı denemek için `KURGU_HOME`, tarayıcıya ek seçenek vermek
  için `KURGU_BROWSER_ARGS`.

## Stüdyo

Notlar, fikirler ve üretimin nerede kaldığı `Studyo/studyo.json` içindedir;
`studio.mjs` içindeki `changeStudio` ile, kilit tutularak yazılır.

- Her film `Studyo/<id>-<ad>/` içinde ayrı bir projedir (`film.mjs`): küçük kopyalar ana klasörden bağla gelir, `meta.json` en son konur. Filmden
  geri yalnız ölçüler gider (`giveBack`), duyulan sözler gitmez. Ana klasörün hangisi olduğunu `rootOf` söyler; izinler (Neon, serbest kod) hep oradan okunur.
- Rollerin talimatı `guides.mjs`, komutları `tool.mjs` içindeki `OPEN`'dadır. Kimse başında değilken (`alone`) hiçbir soru açılmaz, cevap "hayır"dır.
- Serbest kod filmi yapan ve kullanıcıyla konuşan Claude'a, yalnız `wayOf` "free" iken açılır (`claude.mjs`): `--restricted` ve `auto` kipiyle. Konuşanınki `Cizimler`
  klasöründe çalışır (`OWN_FOLDER`): dosya araçları yalnız orada yazar, çekimler dışarıda kalır. Claude Code bir yazışmayı yalnız başladığı klasörde bulur; klasör değişince konuşulanlar
  yeni sürece anlatılır (`soFar`). "Bütün klasörlerde" seçimi `app.json` içindedir (`way`), klasörün kendi cevabını değiştirmez. O sırada kabuktan
  çağrılan kurgu kendini reddeder (`KURGU_WITHIN`), yoksa `permit` atlanırdı. Kesilince bütün süreç ağacı kapatılır.
- Üç yolu `consent.mjs` içindeki `WAYS` sayar. Kapalı alan (`closed`) kullanıcının iznini istemez, çünkü kod hiçbir şeye ulaşamaz; "çizimsiz"i (`plain`)
  seçene `permit` çizimi de kapatır (`draws`). Editöre çizim hep açıktır.
- Kodla yazılan sahneyi `drawing.mjs` yönetir (`cizim/<ad>.js` ve yanındaki film), kodu `closed.mjs` çalıştırır: kendi profiliyle açılan görünmez bir
  tarayıcı, bütün istekleri o işe özel sunucuya gider (vekili de odur), gerisi reddedilir. Yazılan kod kurgu'nun kendi sayfasında (`page.js`) hiç çalışmaz: kimseye ait olmayan bir çerçevede (`inner.js`) ve işçilerde
  (`worker.js`) çalışır, kapılarla yalnız sayfa konuşur. WebRTC vekile sormaz, onu tek bir anahtar kapatır. Duvarın her deliği `closed.test.mjs`'te tek tek denenir;
  tarayıcının seçeneklerinden ya da `RULES`'tan biri değişirse hepsi yeniden denenir. Kare yalnız zamanından çizilir (`src/closed/`): birkaç işçi
  yan yana, sırasız çizer. Aynı kod başka dosya verecekse `drawing.mjs` içindeki `MAKES` artırılır.
- Çizimin hazır parçaları (`k.paper`, `k.cut`, `k.say`...) `src/closed/craft.js` içindedir, `help.mjs` anlatır, `guides.mjs` içindeki `EXAMPLE` gösterir: ChatGPT kuralı okuyunca
  değil, örneği görünce uyuyor. Birinin çizdiği değişirse `MAKES` artırılır. Çalışan kodu bozan `swap` geri alınır (`swapSeen`).
- Malzemeleri (`k.stuff`), çarkı (`k.gear`) ve ışığı (`k.lamp`) `src/closed/stuff.js` çizer. Malzemenin ışığı şeklin yerine göredir: yeri, şekli çizen işlevden okunur (`drawnBy`), hazır `Path2D` ise ızgarada aranır (`boxOf`). Eskiden yalnız kâğıt
  vardı; aynı konuyu yalın Claude Code'a da yaptırınca Kurgu'nun filmi tek renk çizgilerde kaldı ve anlattığı şey hiç görünmedi. Bu yüzden kılavuz konunun bütün göründüğü bir an ister, ilk izleyen de konsepti okumadan filmin neyi anlattığını söyler.
- Kâğıttan ya da tabeladan taşan yazıyı `craft.js` içindeki `crosses` söyler: `k.cut` ile kesilen şekiller hatırlanır, `k.say` yazdığını altındakiyle karşılaştırır. Söz kapalı alandan yalnız `closed.mjs` içindeki `over` kapısından, kısa ve az sayıda çıkar.
- Okunmayan yazıyı `drawing.mjs` içindeki `unread` söyler: `craft.js` (`measured`) her yazının kameradan sonraki boyunu ölçer, en büyük hali sayılır, 0 hiç bütünüyle görünmedi demektir. Eşik `TINY`; sayan sayı tek yazıdır.
  Boylar da kendi dar kapısından (`words`) çıkar. Yalnız `k.say` ölçülür, `fillText` ölçülmez.
- Yerin sesini `k.bed` verir (`craft.js`, `PLACES`): birden başlar ve birden biter, aynı yerin iki sahnesi arasında ses çukuru kalmasın. Kısa sessizliklerin toplamını `review.mjs` içindeki `silences` sayar (`BROKEN`).
- Çizime kamera öğüdü verilmez: `review` içinde titreme, bulanıklık ve renk notları `wasDrawn` olanı atlar. İki çizim arasındaki renk sıçraması ve karanlık yine söylenir. Gürültü ve uğultu notu da çizime verilmez
  (`wasDrawn`, `project.mjs`): orada duyulan her şeyi biri yazmıştır.
- Eli `k.hand` çizer (`craft.js`): her duruş, parmakların `open` ile arasında yürütülen eğrileridir, bu yüzden el her duruşa açılıp kapanır. Tuttuğu şeyi `held` çizer; duruşa göre parmakların arkasında, avucun önünde kalır.
  `hold` (telefon, kart) ayrıdır: tutulan şey dik kalır, kol bilekten döner (`turned`); parmaklar bütünüyle arkaya, kenardan dönen yarıları bir de öne çizilir. Kenarın yeri `wide`dan gelir (`E`).
  `write` (kalem) tutulanı elin üstünden geriye yatırır (`along`), ucu tam `at`tedir. Hazır çizim avuca `k.piece(x, ad, { x: 0, y: 0, mid: true })` ile konur.
- Aynı yerde geçen sahne tek çizimdir; uzak, yakın ve kayan planı `k.camera` verir (`craft.js`). Kılavuzdaki örnek onu da gösterir: tek yerden bakan film, yalın Claude Code'un yaptığının gerisinde kaldı.
- Çizimin ayarlarını (`export const knobs`) `knobs.mjs` kodu çalıştırmadan okur: yalnız düz değerler anlaşılır. Kapalı alan, kodun gerçekten verdiği adları okunanlarla karşılaştırır;
  uymuyorsa hata verir. Değiştirilen değer koda değil `drawn.json`a yazılır (`setKnobs`), koddaki değer sonradan değişirse düşer (`keptAfter`): son söz, son yazanındır. Yalnız koddan farklı olan saklanır.
- Çizimin içinde çizilen çizim (`uses = { adam: 'adam piece' }`, `k.piece`) `src/closed/pieces.js`tedir. Parça da yabancı koddur: sahnenin yanında, aynı çerçeve ve işçilerde çalışır, sahnede olmayan hiçbir şeyi
  almaz; kurgu'nun kendi sayfası onu görmez. Parçanın kendi `uses`ı da çalıştırılmadan okunur, döngüyü `drawing.mjs` içindeki `pieceOf` baştan reddeder. `k.piece` bekleyemez: hazır olmayan parça istenince kare yarıda
  kesilir, parça okunur, kare baştan çizilir (`settled`). `setup`ı olan parça her ayar takımı için ayrı modül olarak yüklenir, yoksa birinin hazırladığı ötekine karışırdı.
- Parçalar `from.pieces` içindedir, iç içe olanlarla birlikte. Neyden yapıldığı çizmeye başlarken hesaplanır (`begin`): çizerken değişen ayar, biten çizimi eski sayar.
- Pencerede ayarlar `app/drawer.js` ve `src/app/drawer.mjs`tedir. Denenen değer hiçbir yere yazılmaz (`picture`, kendi sırası `trial`); "Uygula" yazar, çizimi ve onu gösteren sahneleri yeniden yapar.
- Yapılmış çizimin eskiyip eskimediğini `madeFrom` söyler: kod, tuval ve kullandığı kaynakların o günkü hali. Yeni bir şey sonucu değiştiriyorsa oraya
  girer. `drawn.json` yalnız `noting` içinde yazılır. Yapılamayacak olan (ad, açık dosya, klibin elinden gidecek resim) çizmeye başlamadan söylenir.
- Süreç, altındakilerle birlikte numarasıyla kapatılır (`endTree`). Bu yüzden önce "bitti" denmez: kendiliğinden kapanan sürecin başlattıkları arkada kalır, numarası da o arada
  başka bir programa geçmiş olabilir.
- Çizimin kaydı `superfast` ile yazılır (`drawing.mjs`): "fast" iken yazmak çizmekten uzun sürüyordu. Filmi yapan Claude kısa düşünür (`brisk`), fikir bulan ve izleyen uzun.
- Yalnız sesi değişen çizimin resimleri eldeki dosyadan alınır (`seenFrom`). Kodun sessiz halini `withoutSound` verir: kod çalıştırılmaz, yalnız işlevin nerede bittiği okunur; emin olunamayan her durumda `null` döner ve hepsi yeniden çizilir.
- Kodu değişip yapılmamış çizimi filmin her adımından sonra `maker.mjs` içindeki `makeOlds` yapar; yalnız yapılamayan, çizene söylenir (`notMade`).
- Saydam çizim `.mov` içinde PNG karelerle saklanır (`SEE_THROUGH`): qtrle oynayan greni sıkıştıramıyordu. İkisi de kayıpsızdır, eski dosyalar geçerli kalır.
- Çizimin boyu tuvalinkidir; başka biçim için `like` ayrı bir çizim yapar, boyu `.kurgu/drawn.json` içinde durur. Çizilenler tanınacak çekim sayılmaz (`recorded`).
- Bir filmin adımları `maker.mjs`, sıra ve döngü `src/app/studio.mjs` içindedir. Adım başlamadan `studyo.json`'a yazılır; yarıda kalan film
  oradan, aynı yazışmayla sürer. Aksilik `TROUBLE` koduyla, kullanıcının durdurması `STOPPED`, üretimi bitiren neden `HALT` ile gelir.
- Süre verilen film (`effort`, dakika) `maker.mjs` içindeki `weigh` ve `raise` adımlarıyla döner: en iyi hali `rewind.mjs` `.kurgu/best` içinde bütünüyle saklar (çizimler ve kodları da), her turda
  yeni biri iki hali hangisinin yeni olduğunu bilmeden, önce ikisinde de gördüğünü sahne sahne sayarak (`COUNT`) karşılaştırır, daha iyi olmayan geri alınır. Süre yalnız çalışılan zamandır (`work.spent`).
- İkinci izlemeyi filmi tanıyan yapar (`maker.mjs` içindeki `viewer`); araya kapanma ya da başka bir yapan girdiyse yenisi açılır ve her şey ona anlatılır.
- Fikir iki cevapta istenir (`ideas.mjs` içindeki `first`): önce uzun liste (`sparks.mjs` içindeki `gather`), sonra eleme (`choose`). Tek mesajda istenince ChatGPT ilk
  aklına geleni saklıyordu. İlk cevap yazışmada görünmez. Kuranın listeleri ve fikirlerin başına ne geldiği (`historyOf`) `sparks.mjs`tedir. Çekilen kura
  `studyo.json` içindeki `lots`ta durur (`lotsFor`): listenin hepsi çıkmadan hiçbiri yeniden çekilmez.
- Cevabı gelmeden kesilen fikir işi açılışta `cut` diye işaretlenir (`ideas.mjs`); ne istendiği kullanıcının sözünün yanındaki `ask`tadır, `goOn` onu yineler. Notlar bakıldıkça yazılır, dinleme sonra gelir: kesilen iş baktığını yitirmesin.
- İstenen süre, biçim ve yer çeşitlilikten önce gelir (`choose`): bütün fikirler ona uyar.
- Filmi yapan notları ve kaynakları, ilk izleyen de çizelgeyi, `review`ı ve filmin karelerini ilk mesajda hazır bulur (`maker.mjs` içindeki `known`). Bakılamayan şey filmi
  durdurmaz, kendileri bakar.
- İlk izleyen önce her sahnede ne gördüğünü sayarak yazar (`SEEN`), sonra kusurları ve zayıf sahneleri ayrı söyler: "kopan geri gelmesin" kuralını okumak ChatGPT'ye yetmedi, saydırınca iki denemede de buldu. Kusur yoksa bunu `isNothing` anlar. Bir şey bulduysa düzeltilen film bir kez daha izlenir (`work.twice`), ondan sonra düzeltilir ama bir daha izlenmez; post üç kez görülür (`thrice`), çünkü son düzeltme de bozabiliyor.
- Filmin tuvali baştan tam boydur (`openFilm`), uzunluğunu konseptle `maker.mjs` içindeki `wrongLength` karşılaştırır: ölçülebilen şey kimsenin gözüne bırakılmaz.
- İlk hali taslak gibi kalan filmin (`maker.mjs` içindeki `sketched`: sahne başına düşen çizim kodu az) sahneleri tek tek, ayrı isteklerle çizdirilir (`scenes` adımı, sırası `work.scene`). ChatGPT'ye söylemek yetmiyordu. İstekte yazan her söz
  olduğu gibi yapılır: "önde koyu bir şey olsun" denince anlamsız koyu şekiller çıktı; hazır el orada anılmayınca el kayboldu.
- En az bir saat verilen ve en az dört çizim sahnesi olan filmde (`isShared`) ilk sahneyi ve ortak parçaları filmi yapan çizer, cevabı ötekilere devir notu olur (`work.sheet`); kalan sahneleri üç çizer aynı anda çizer
  (`draw` adımı, `drawAll`; adları `sahne2`, `sahne3`...), filmi yapan birleştirir (`join`). Çizer zaman çizelgesine dokunamaz (`tool.mjs` içindeki `drawer`). Bu yol hızlı değil, daha özenlidir: denemede 41 yerine 55 dakika sürdü.
- Filmin yanında çalışanların kılavuzları `guides.mjs` içindeki `guidesOf`'tandır; pencere de sınamalar da onu kullanır, yoksa kılavuzsuz açılan biri fark edilmez.
- Tek yerde kalan filmi `maker.mjs` içindeki `oneSpot` söyler, ama yalnız izleyenin bulduklarının yanında: `measured`a girseydi, başka her şeyi daha iyi olan bir tur sırf bu yüzden geri alınırdı.
- Filmin yazışmasında talimatın kendisi değil Türkçe kısası görünür (`show`). `addressBook` yalnız onu öğrenir: konsepti yazan da bir Claude'dur.
- Gece kimse yokken hiçbir bekleyiş sonsuz değildir: sessiz kalan fikirci ve uzayan dosya çıkarma `patience` ile kesilir, açık kalan soru beş dakika
  sonra "hayır" sayılır, ne zaman biteceği bilinmeyen sınır en çok 12 saat beklenir. Üretim neden durduysa `.kurgu/studio/note.json` içinde kalır.
- Serbest kod geri alınınca süren iş hemen kesilir ve kaldığı yerden onsuz sürer; açık projedeki Claude'u da `desk.agreed` durdurur.
- Post da bir fikirdir (`studyo.json`da `kind: "post"`; filmde bu alan hiç yoktur): sahneleri görselleridir, süresi ve sesi yoktur. Her görsel, postun kendi
  projesindeki bir çizimdir (`gorsel1`, `gorsel2`...; `studio.mjs` içindeki `pictureName`). `carousel.mjs` çizimin ortasındaki tek kareyi (`drawing.mjs` içindeki
  `still`) PNG olarak `Bitenler`e yazar; hepsi çizilmeden hiçbiri yazılmaz. Boyunu kod da tuval de değil postun biçimi söyler (`postSize`). Değişen görsel yeni dosya
  alır; fikrin `files` listesinde her `n`nin sonuncusu geçerlidir.
- Postu `maker.mjs` filmle aynı adımlarla yapar, ama çizelge, `review` ve süre (`effort`) yoktur. İlk gören, görselleri telefondaki boyuyla mesajda hazır bulur
  (`phonePictures`). Çizenin ve görenin kılavuzu ayrıdır (`guideText` içindeki `post`); çizen serbest kod yerine yalnız `kurgu draw` kullanır, "çizimsiz" klasörde post
  yapılmaz. Dilek başka sayıda görsel istiyorsa çizen kendi konseptinin yalnız `scenes` alanını değiştirebilir (`permit`, `setIdea` içindeki `from`).
- Postun projesi açık proje değildir: sayfadaki "Düzenle" `studio.mjs` içindeki `workshop` üstünden kendi süreciyle çalışır. Postu takvim, kural ve döngü hiç görmez
  (`ideaFor`, `commission`, `produce`); fikirlere bakan yeni bir kod `isPost`u sormalıdır.
- `outputs.mjs` `Bitenler` içindeki filmleri sayar; bulduklarını dosyanın izine (`mark`) göre `.kurgu/studio` içinde saklar. "Paylaşılacaklara ayır" sabit bağ
  kurar, geri alınca yalnız o bağı kaldırır.
- Sayfada bir bölüm ancak gösterdiği değişince yeniden çizilir (`studio.js` içindeki `redraw`); yoksa yazılmakta olan söz silinir.

## Takvim

- Göndereni platform başına bir dosya yapar (`src/post/`), hepsinin ne aldığını `places.mjs` söyler. Dışarıya yalnız `line.mjs` gider: yalnız https ve yalnız oradaki
  adresler. Sınamalarda `KURGU_POST` ile verilen sunucu durur; o yokken `line.mjs` sınama içinden göndermeyi reddeder. Gerçek hesaba hiçbir sınama gitmez.
- Aynı film iki kez gitmez: geri alınamayan adımdan hemen önce `commit` çağrılır ve `calendar.json` yazılır (`sure`). Ondan sonra kopan hat, platforma sorulur (`settle`);
  o da bilmiyorsa kullanıcıya sorulur. Yeni bir gönderen yazılırken bu sıra bozulmamalıdır. `settle` yalnız gitmediği kesinse `none` der; hâlâ işleniyorsa
  `busy`, bilinmiyorsa `null`. Son bayt gittikten sonra gelen her hata "belki vardı" sayılır (`kind: 'net'`), 401 ve 429 da.
- `ok` olmadan hiçbir şey gitmez: kullanıcının (`user`) ya da kendiliğinden paylaşan kuralın (`rule`). Onaylanan, dosyanın o günkü halidir (`mark`); dosya değişmişse onay düşer,
  yerinde değilse (çıkarılmış disk) beklenir. Sayfa, gösterdiği dosyanın izini de gönderir (`marks`): görülmeyen film onaylanmış olmaz. Onay, saat ve dosya uzun
  beklemelerden sonra bir daha sınanır (`still`), yüklerken de her parçadan önce; yeni bir gönderen onu `call`'a vermelidir. İki adımın arası iki saatten uzunsa bilgisayar uyumuş
  sayılır, yavaş hatta saatlerce süren yükleme sayılmaz. YouTube'da son bayta kadar hiçbir şey yayınlanmış olmaz: orada `commit`ten sonra da sorulur.
- Kural kapanınca, silinince ya da günü değişince onun verdiği onaylar düşer (`unsay`), önceden yüklenenler geri çağrılır (`undo`, `callBack`).
  Gidip gitmediği bilinmeyen (`unclear`) de onayını yitirir: orada olduğu anlaşılırsa geri çağrılır. Kullanıcı bir
  paylaşımı değiştirirken onun hiçbir parçası yola çıkmaz (`holding`). YouTube geri vermez (`gives` yok): oradaki, kullanıcı silip "Orada sildim" diyene kadar durur.
- Kural, filmi yoldayken de değişebilir. Yüklenirken saati değişen film durur ve yeni saatini bekler; geri dönülmez adımı geçmişse eski saatine gider, oraya varınca geri
  çağrılır (`moved`, `otherHour`). Geri silinen filmin cevabı kaybolursa bir sonraki "öyle bir film yok" cevabı silindi demektir, ama yalnız `leaving` yazılıysa; kullanıcı
  o arada vazgeçse bile on dakika sonra sorulur. Kuralın hesapları değişince bitmiş film onayını yitirmez, yalnız listesi değişir; saat geçtiyse yeni hesap ancak
  film hiçbir yere gitmemişse eklenir, o da sorularak. Belirsiz gönderimin saati, paylaşımın saati değişse de kendisininkidir (`at`).
- Kullanıcının "Sayfamda var" sözü (`word`) platformun sustuğu yerde onun yerine geçer: YouTube bir şey söylemiyorsa "Orada sildim" ona dayanır.
- Sırası gelmemiş gönderim yarıda kalıp belirsizleşirse yeniden gönderme de kendi saatine gider, hemen değil. Söyleyecek bir "evet"i kalmayan kayıt
  onay beklemez (`isOver`). Takvim sıfırdan başlarsa numaralar saatten başlar (`next`): stüdyo, eski kuralın filmini aynı adın altında saklıyor.
- `calendar.json` ve `accounts.json` anlaşılmazsa üstüne yazılmaz, yanına ayrılır (`cache.mjs` içindeki `readKept`); başka bir program tutuyorsa
  açılana kadar denenir ve süreç o zamana kadar kapanmaz (`house.mjs` içindeki `bringUp`). Hesabın adı platformundan ve kimliğinden çıkar
  (`idOf`): yeniden alınan hesap aynı adı alır, başka hesap hiç almaz. Windows anahtarı ilk seferde açmazsa birkaç kez denenir; açılmayan hesabın filmi düşmez, bekler (`vault.lost`).
- Ne zaman ne olacağını yalnız `calendar.mjs` bilir; saati, beklemeyi ve stüdyoyu dışarıdan alır, sınaması kendi saatiyle çalışır. Kuralın günlerini `dates.mjs` sayar, sayfa da onu
  yükler. Bir gün, kuralın adı ve tarihiyle tanınır (`slotOf`), saatiyle değil.
- Anahtarlar `accounts.json` içinde şifreli durur, onu açan anahtar Windows'a kilitlidir (`vault.mjs`, `windows.seal`). Anahtar hiçbir yere yazılmaz ve sayfaya gitmez: sayfa yalnız
  `vault.list()`'i görür. Paneli `panel.mjs` okur, veritabanının kopyasından; panele hiç yazılmaz ve yalnız kullanıcı düğmeye basınca okunur.
- Doğrudan giriş (`src/post/doors.mjs` platformların kapıları, `src/app/signin.mjs` gidiş ve dönüş, `app/signin.js` sayfa): giriş kullanıcının tarayıcısında ve onun kendi uygulamasıyla olur, şifre buraya hiç gelmez. Dönüş
  yalnız bu bilgisayarın içinden ve o girişin kendi `state`'iyle kabul edilir; `localhost` olmayan adreste kullanıcı son adresi yapıştırır. Uygulama ancak giriş olunca saklanır, sırrı sayfaya geri gitmez, platformun
  hata metninden silinir (`said`). Anahtar yalnız verildiği uygulamayla yenilenir: uygulama değişince geride kalan hesap eskisini saklar (`vault.put`). Hesabın kimliği (`remote`) panelinkiyle aynı biçimdedir.
- `explorer.exe` 260 harften uzun adresi keser, bu yüzden sayfaları `openPage` içinde `rundll32` açar.
- Metni yazan Claude'un hiç aracı yoktur (`bare`, `wording.mjs`); cevabı iki parçadır, komut sayılmaz.
- Kural, filmini `studio.commission` ile yaptırır. Pencere kapalıyken kuralın klasörünü `house.studioOf` açar; pencere açıkken hangi klasörün açık olduğuna kullanıcı karar verir.
- Bekleyen bir şey varken süreç penceresiz kalır (`house.waiting`, `app.mjs` içindeki `serve`). Diskteki sürüm değişince, işi ve penceresi yoksa kendini yeniden başlatır (`renew`).
  Penceresiz süreç `--serve-quiet`'tir; Windows'un başlattığı `--quiet` yalnız onu başlatıp biter, yoksa konsolu kapatan Kurgu'yu da kapatırdı. Kapanan süreç yerini
  ancak işi bitince bırakır (`over`). Windows'la başlama yalnız sayfadaki kutuyla açılır (`windows.startWithWindows`).
- Sayfada hangi ekranın açık olduğunu `view.js` bilir. `share.js` hem yeni paylaşımın hem takvimdeki kaydın sayfasıdır: parçaları ayrı ayrı yenilenir,
  kullanıcının yazmakta olduğu form (`touched`) yerinde kalır. Düğmenin yazısı seçilen zamana göre değişir (`follow`), hemen paylaşan düğme bunu söyler.

## Ses servisi

- Söz, efekt ve müzik üreten servisle (ElevenLabs) yalnız `src/post/eleven.mjs` konuşur; başka bir servis aynı işlevleri olan başka bir dosyadır ve `src/app/sounds.mjs`in başında seçilir.
  Dışarıya yalnız yazılan metin gider. Sınamalarda `test/stand-in-sounds.mjs` durur; gerçek servise hiçbir sınama gitmez.
- Anahtar `sounds.json` içinde, Windows'a kilitli durur (`windows.seal`); paylaşma hesaplarının yanında değildir, takvim onu bilmez. Sayfa yalnız `sounds.parts`ı görür (`service`).
  Servisin hata metni anahtarı tekrar edebilir, `bare` onu siler: hata `ask` ya da `why`dan geçmeden dışarı çıkmaz.
- Her ses para yer. Üreten tek yer `bring`tir (`desk.mjs`); oraya ya kullanıcının paneldeki düğmesi (`makeSound`) ya da açık sorunun adıyla gelen "evet"i (`sound`, `mayBuy`) götürür. Her ses ayrı
  sorulur, iki soru sıraya girer, eski "evet" yeni soruya geçmez. Kimse yokken (`alone`, döngüde `quiet`) cevap "hayır"dır.
- Gönderilen istek geri alınmaz ve kendiliğinden yinelenmez: durdurulan yapay zekâ beklemez ama ses gelir ve listeye girer; kapanan Kurgu yoldakini bekler (`sounds.close`). Bağlantı koparsa kredi harcanmış
  olabilir, hata bunu söyler. 401 hem yanlış anahtar hem biten kredi olabilir: `why` hesabı sorup ayırır, gövdeye bakmaz.
- Ses, çekimlerin yanındaki `Sesler` klasöründedir (filmde de ana klasörde); neyden yapıldığı `sesler.json`dadır (`src/sounds.mjs`). Aynı metin, ses ve uzunluk oradan bulunur, para ödenmez, soru da
  sorulmaz. Önce yazılabildiği denenir, sonra satın alınır.
- `kurgu audio` bir sürece verilmez, `desk.mjs` yapar: anahtar pencerenin sürecinden çıkmaz. Terminalde yalnız pencereyi gösterir.

## Yapanlar

İşi Claude, ChatGPT ya da Gemini yapar; adları ve modelleri `src/names.mjs` içindedir, sayfa da onu yükler.

- Üçüyle aynı kapıdan konuşulur: `makers.mjs` içindeki `openMaker`. `desk`, `ideas`, `maker` ve `wording` kimin çalıştığını bilmez; programa özgü olan her şey `claude.mjs`,
  `codex.mjs` ve `agy.mjs` içinde kalır. Yeni bir olay ya da seçenek eklenince üçüne de eklenir.
- Claude'dan başkası, kullanıcı o klasör için evet demeden (`consent.mjs` içindeki `mayUse`) çalışmaz: `house.mjs` içindeki `talks` ve `makes` izinsiz klasörde Claude'u verir. İzin yalnız sayfadaki
  sorudan gelir (`choose`, `yes`). Neon'a video izletme izni ayrıdır.
- Birinin yazışmasını öteki sürdüremez. `say`in üçüncü sözü, o ana kadar konuşulanlardır (`soFar`); bunu her mesajda alan `openMaker` ancak yeni başlayan ve henüz hiç cevap gelmemiş
  yazışmanın başına koyar (`told`; cevap gelince aynı adlı olay çıkar, yazışmayla birlikte saklanır). `by` kimin cevabı olduğunu tutar, her `done` olayında da vardır: aksilik onun adıyla
  söylenir, o arada başkası seçildiyse stüdyo beklemeden ona geçer. Birinin sınırı dolunca iş kendiliğinden ötekine geçmez.
- Seçim klasöründür (`consent.mjs` içindeki `choose`, `chosenIn`). `app.json` içindeki, yalnız kendi seçimi olmayan klasör içindir; oraya ancak her yerde çalışabilecek olan yazılır.
  Sayfanın gönderdiği "evet", sorulduğu klasörün adıyla gelir, başka klasörde geçmez.
- Kılavuz uzundur, Windows'un komut satırına sığmaz (32 bin harf). ChatGPT'ye ilk mesajın başında, standart girdiden gider ve uzun konuşmada yeniden söylenir (`MUCH`).
- ChatGPT'nin programı uygulamanın içindedir, her güncellemede yeri değişir (`findCodex`, `windows.codex`). `windows.sandbox` hep `unelevated`dır: `elevated` bilgisayara kullanıcı hesapları ekler.
- Google'ın programı dosyaya yazarken izin sormaz; belgesindeki kuralların (`--settings`, `deny`) `agy acp`de işlemediği denendi. Onu her adımdan önce sorduğu kapı durdurur: `gate.mjs`,
  klasöründeki `.agents/hooks.json` ile çağrılır (`neon.mjs` içindeki `layGate`; Neon'un önünde de durur). Kapının kendisi o klasörde durmaz, `layGate.env` ona yolunu verir
  (`KURGU_GATE`, `KURGU_GATE_FOR`): böylece üstüne yazılamaz ve ağ klasöründe de bulunur. Açılamayan ya da geciken kapı "evet" sayıldığı için yazan ve çalıştıran adımları ayrıca
  kabuğun kendi `echo`su reddeder. Bitmiş bir yazma görülürse, ya da serbest kodda ayar dosyası değişmişse (`holds`), program kapatılır (`loose`). Serbest kod yokken Gemini kılavuzun
  yanındaki kendi klasöründe çalışır (`placeOf`), varken kapı yalnız klasörün dışına yazmayı reddeder ve iş bitince kalkar. Bir yerin birçok adı vardır (`..`, kısa ad, bağ, sondaki
  nokta): kapı yola değil, yolun vardığı yere bakar. Program güncellenince kapının hâlâ tuttuğu gerçek programla denenir.
- Google'ın programı bir aracı en çok 180 saniye bekler, sonra cevap gelmemiş gibi sürdürür; süreyi uzatan ayar `agy acp`de işlemiyor. Bu yüzden isteğe `Kurgu-Most` başlığını koyar, kurgu da o süre
  dolmadan "sürüyor" der, cevabı `["wait"]` ile verir (`tool.mjs` içindeki `inParts`). Komut bu arada kesilmez.
- ChatGPT kurgu'yu kendi betiğinden çağırır; uzun süren komutta betiği "hâlâ çalışıyor" diye döner ve o, iki üç dakika sonra vazgeçer. Beklemesi gerektiği ona `PATIENCE` ile söylenir (`codex.mjs`).
- ChatGPT serbest kod yokken yalnız hazır arama sonuçlarını görür (`web_search="cached"`), sayfa açamaz: uyduracağı adres, gördüğünü dışarı taşıyabilirdi.
- Sınamalarda üçünün de yerinde taklitleri durur (`stand-in-claude`, `-codex`, `-gemini`); gerçek programa hiçbir sınama gitmez.

## Bilinen sınırlar

- Yalnızca Windows 11'de denendi. Pencere yalnız Windows içindir. macOS'ta kilit bir soket dosyasıdır ve çökmeden sonra elle silinmesi gerekir.
- HDR videoda parlak yerler tek ayarla sığdırılır, sahneye göre değişmez. VP9 (WebM) dosyasındaki saydamlık okunmaz, siyah görünür.
