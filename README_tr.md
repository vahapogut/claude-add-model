<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="Anthropic logosu">
</p>

<h1 align="center">Claude Desktop &amp; Claude Code CLI Custom Model Enabler</h1>

<p align="center">
  <strong>Kendi sağlayıcıların. Kendi modellerin. Claude Desktop ve Claude Code terminalinde.</strong><br>
  Claude'un model seçicilerini yerel ve barındırılan sağlayıcılara bağlayan çok platformlu gateway uygulaması.
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#kurulum"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 veya üzeri"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS ve Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="Apache License 2.0"></a>
  <a href="https://github.com/sponsors/vahapogut"><img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="GitHub'da sponsor ol"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README_zh.md">简体中文</a> · <a href="README_es.md">Español</a> · <strong>Türkçe</strong> · <a href="README_ru.md">Русский</a> · <a href="README_hi.md">हिन्दी</a> · <a href="README_ar.md">العربية</a></p>

<p align="center">
  <a href="#kurulum"><strong>Hızlı başlangıç</strong></a> ·
  <a href="#hızlı-bağlantılar">Hızlı bağlantılar</a> ·
  <a href="#ekran-görüntüleri">Ekran görüntüleri</a> ·
  <a href="#kaynaklar">Kaynaklar</a> ·
  <a href="https://github.com/vahapogut/claude-add-model/issues">Sorun bildir</a>
</p>

---

Kendi sağlayıcılarını ve modellerini **Claude Desktop ve Claude Code model seçicilerinden** kullan. Model Bridge bilgisayarında bir gateway çalıştırır, Claude isteklerini sağlayıcının konuştuğu API biçimine çevirir ve her istemciyi desteklenen ayarlarıyla bağlar.

Claude Desktop'ın resmi üçüncü taraf çıkarım ayarını ve Claude Code'un belgelenmiş Anthropic uyumlu gateway API'si ile model keşfini kullanır. İki istemci de yamalanmaz, yeniden paketlenmez veya değiştirilmez.

Aynı işi Google Antigravity için yapan [antigravity-add-model](https://github.com/vahapogut/antigravity-add-model) projesinin kardeşidir.

## Hızlı bağlantılar

| Başla | Yapılandır ve bağlan | Yardım ve proje |
| --- | --- | --- |
| [Kurulum](#kurulum) | [Sağlayıcı ekle](#1-sağlayıcı-ekle) | [Çeviri sınırları](#çeviri-sınırları) |
| [Ekran görüntüleri](#ekran-görüntüleri) | [Claude Desktop'ı bağla](#2-claude-desktopı-bağla) | [Güvenlik](#güvenlik) |
| [Neler yapabilirsin](#neler-yapabilirsin) | [Claude Code'u bağla](#3-claude-codeu-bağla) | [Kaynaklar](#kaynaklar) |
| [Hazır sağlayıcılar](#hazır-sağlayıcılar) | [Desktop Code seçicisi](#claude-desktoptaki-code-sekmesi) | [Sorun bildir](https://github.com/vahapogut/claude-add-model/issues) |

![Sağlayıcıların modelleriyle model yöneticisi ve başarılı bir bağlantı testi](assets/models.png)

## Neler yapabilirsin

| | |
|---|---|
| **Tek gateway, bütün sağlayıcılar** | Tek bir gateway etkin olan bütün sağlayıcılara hizmet eder. Ollama, OpenRouter, Gemini ve diğerlerinin modelleri Claude Desktop ve Claude Code'da listelenebilir. |
| **Model yönetimi** | Modelleri elle ekle ya da sağlayıcının listesini çekip istediklerini işaretle. Listede varsa her modelin [bağlam penceresi](#bağlam-pencereleri) kendiliğinden dolar. Ara, düzenle, çoğalt, tek bir modeli ya da bütün sağlayıcıyı aç kapat, seçicide görünecek adı belirle. |
| **Bağlantı testi** | **Test** düğmesi modele kısa bir istek gönderir ve yanıtı ya da sağlayıcının hatasını gösterir. |
| **Model başına sınırlar** | Hangi Claude modeli gibi davranacağı, en yüksek efor düzeyi ve 1M bağlam seçeneğinin sunulup sunulmayacağı. Çıktı token sınırı ve bağlam penceresi, her isteği daha küçük bir modelin kabul ettiği boyutta tutar. Claude Code'a da her modelin [bağlam penceresi](#bağlam-pencereleri) bildirilir, böylece uzun bir sohbeti zamanında özetler. |
| **Görsel okuyamayan modeller için görseller** | Görsel okuyamayan bir modelde **Reads images** seçeneğini kapat ve **Describe images with** altında modellerinden birini seç. Ona gönderilen her görseli seçtiğin model anlatır ve anlatım görselin yerine gider. Model seçilmezse sağlayıcı hata vermesin diye görselin çıkarıldığını söyleyen bir not gider. |
| **Modellerin için web araması** | Claude Code'un web araması yalnızca Anthropic'in API'sinde çalışır. **Search the web with** altında, sağlayıcısı arama yapabilen modellerinden birini seç (Responses biçimiyle OpenAI, Anthropic, Google Gemini ya da OpenRouter); Claude Code'un aramaları onunla yapılır ve bulduğu sayfalar bağlantı olarak döner. Sağlayıcısı arama yapabilen bir model kendi aramalarını yapar. Diğer modeller ezberden cevap vermek yerine arama yapılmadığını söyler. |
| **Yeniden deneme ve yedek model** | Ağ hataları, hız sınırları ve sunucu hataları yeniden denenir. Bir model yanıt vermeye başlamadan hata vermeyi sürdürürse, sırayla en çok üç yedek model denenir. Yedekler başka sağlayıcıdan olabilir. Yeniden denemelerden sonra da hata veren bir model bir dakikalığına kenara alınır, yeniden hata verirse daha uzun süre; bu sürede yedekleri onu beklemeden yanıt verir. **Use again** süreyi erken bitirir, **Settings** içinden kapatılabilir. |
| **Claude Code'da hangi işi hangi model yapar** | Claude Code'un yeni oturumlarda, alt ajanlarda, arka plan işlerinde ve `sonnet`, `opus` ya da `fable` istendiğinde kendi modellerinden hangisini kullanacağını seç. Hiçbir modelin karşılamadığı istekler **Requests** sayfasında **Not routed** olarak görünür. |
| **Claude Code için durum satırı** | Terminalde Claude Code'un yazma alanının altındaki [satır](#durum-satırı), hangi modelinin yanıt verdiğini, bağlam penceresinin ne kadar dolduğunu ve oturumun senin girdiğin fiyatlarla ne kadar tuttuğunu gösterir. Yerine bir yedek model yanıt verdiyse onu ve hata veren modeli yazar. Sen açana kadar kapalıdır. |
| **İstek ayarları** | Her sağlayıcı için ek istek başlıkları, yanıt bekleme süresi ve yeniden deneme sayısı. |
| **Gateway portu** | Gateway, **Settings** sayfasında başka bir port seçmediğin sürece 4317 portunu dinler. Örneğin 4317'yi başka bir program kullanıyorsa portu değiştirebilirsin. Claude Code'un ayarları yeni portu hemen izler; Claude Desktop için yapılandırmayı yeniden dışa aktarıp içe aktarman gerekir. Gateway başlarken port doluysa Model Bridge bunu söyler ve boş bir port önerir. |
| **Pano ve istekler** | İstek, token, ortanca süre ve hata toplamları ile son 300 istek: sonuç, süre, token sayıları, yeniden denemeler ve yedek model kullanımı. Yalnızca bellekte tutulur. |
| **İstek denetçisi** | **Requests** sayfasında **Keep contents** anahtarını açınca bir isteğin içeriğini okuyabilirsin: istemcinin isteği, denenen her modele çevrilip gönderilen hâli, sağlayıcının cevabı ve istemciye giden cevap (stream tek mesaj olarak). Varsayılan olarak kapalıdır ve yalnızca bellekte tutulur. Anahtarlar gizlenir, base64 verisi çıkarılır. |
| **Kurulum kontrolü** | Tek bir sayfa Model Bridge'in **Ready**, **Partly ready** ya da **Not ready** olduğunu söyler. Gateway'i, anahtar deposunu, her sağlayıcının anahtarını, yedek modelleri, Claude Code ayar dosyasını ve son istekleri kontrol eder. Her sorunun yanında, düzeltileceği sayfayı açan bir düğme vardır. **Copy report** sonucu anahtarsız kopyalar, **Test every model** her modele kısa bir istek gönderir. |
| **Kullanım ve tahmini maliyet** | Her gün ve model için istek, hata ve girdi, önbellekten okunan girdi ve çıktı token sayıları; bilgisayarında 365 gün saklanır. Modele fiyat girersen tahmini maliyeti de gösterir. İstemler ve yanıtlar hiçbir zaman saklanmaz. |
| **Sağlayıcı bakiyesi** | **Providers** sayfasında **Check balance**, OpenRouter, DeepSeek veya Moonshot (Kimi) hesabında kalan parayı gösterir; sağlayıcı para yüklenene kadar istekleri reddedecekse bunu da söyler. Düğmeye basmadıkça hiçbir şey sorulmaz. OpenRouter hesap kredisini yalnızca yönetim anahtarına (management key) gösterir; normal bir anahtarla, anahtarın limitinde kalan miktarı ya da harcadığı miktarı görürsün. |
| **Arka planda çalışma** | Gateway uygulamayla birlikte başlayabilir, sistem tepsisinde çalışmayı sürdürebilir ve oturum açıldığında açılabilir. |
| **Güncelleme bildirimi** | Uygulama açıldığında ve günde bir kez GitHub'da daha yeni bir sürüm olup olmadığına bakar; varsa **Settings** sayfasında sürüm sayfasının bağlantısıyla haber verir. Hiçbir şeyi kendiliğinden indirmez veya kurmaz; kontrol kapatılabilir. |
| **Sağlayıcı listesini dışa ve içe aktarma** | **Export list**, sağlayıcılarını ve modellerini hiçbir API anahtarı olmadan bir dosyaya kaydeder. **Import list**, ekleyeceği adresleri gösterdikten sonra o dosyada olup sende eksik olanları bu bilgisayarda veya başka birinde ekler. Var olan hiçbir şey değiştirilmez. |
| **36 hazır ayar** | Barındırılan ve yerel sağlayıcılar için URL, biçim ve kimlik doğrulama dolu gelir. Üçü de düzenlenebilir. |
| **Dört API biçimi** | Anthropic Messages, OpenAI Chat Completions, OpenAI Responses ve Google Gemini `generateContent`. |

## Ekran görüntüleri

Uygulama ekran görüntülerindeki veriler demodur. Bunları gerçek uygulamayı sahte sağlayıcılara karşı çalıştıran `npm run e2e` komutu üretir. Aşağıdaki Claude Desktop Code seçicisi gerçek kullanım görüntüsüdür.

| Pano | Sağlayıcı bağlantıları |
|---|---|
| ![İstek ve token toplamları, gateway durumu ve Claude Desktop'ta listelenen modeller](assets/dashboard.png) | ![API anahtarı durumu, temel URL ve DeepSeek için kontrol edilen bakiye ile sağlayıcı kartları](assets/providers.png) |

| Sağlayıcıdan model ekleme | Model düzenleme |
|---|---|
| ![Her modelin bağlam penceresini gösteren, iki modelin seçili olduğu sağlayıcı model listesi](assets/discover-models.png) | ![Takma ad, davranış, efor düzeyi ve yedek modellerle model penceresi](assets/model-editor.png) |

| İstekler | Claude Desktop kurulumu |
|---|---|
| ![Sonuç, süre ve token sayılarıyla istekler](assets/requests.png) | ![Üç kurulum adımı ve dışa aktarma seçenekleri](assets/claude-desktop.png) |

**Claude Code terminali ve IDE kurulumu**

![Model Bridge Claude Code sayfasında Desktop ve CLI/IDE için ayrı kurulum yönergeleri](assets/claude-code-cli.png)

**Claude Code'da her modelin bağlam penceresi**

![Bağlam pencereleri bölümü: boyutu Claude Code'un ayarlarında olan üç model, bağlam penceresi girilmemiş beş model ve 100.000 token'ın altında bir model](assets/claude-code-context-windows.png)

**Claude Code için durum satırı**

![Anahtarı açık durum satırı bölümü ve OpenRouter'daki GLM 4.6 için örnek satır: 200K bağlamın %38'i dolu, maliyet $0.42](assets/claude-code-status-line.png)

**Claude Desktop Code model seçicisi**

![Claude Desktop Code sekmesinde seçili DeepSeek V4.1 Flash gateway modeli](assets/claude-desktop-code-model-picker.png)

### Claude Code CLI doğrulaması

Windows'ta Claude Code **v2.1.216** ile doğrulandı: gateway modeli `/model` listesinde göründü ve terminalden gönderilen isteği yanıtladı.

| Seçicide görünen gateway modeli | Terminalden başarılı yanıt |
|---|---|
| ![Claude Code model seçicisinde listelenen DeepSeek V4.1 Flash](assets/claude-code-cli-model-picker.png) | ![Claude Code'un Model Bridge üzerinden DeepSeek V4.1 Flash'a istek gönderip yanıt alması](assets/claude-code-cli-response.png) |

## Nasıl çalışır

![Claude Desktop ve Claude Code, Anthropic Messages isteklerini yerel gateway olan Model Bridge'e gönderir. Model Bridge bunları OpenAI, DeepSeek, OpenRouter, Google Gemini, Z.AI ve Ollama gibi sağlayıcıların biçimine çevirir](assets/how-it-works.png)

1. Model Bridge'de sağlayıcıları ve modelleri eklersin. Her modele `qwen3-coder` gibi dahili bir rota takma adı verilir.
2. Model Bridge, Claude Desktop'a bu bilgisayardaki gateway'i kullanmasını söyleyen bir yapılandırma dışa aktarır. Desktop rota kimliklerini doğruladığı için kararlı ve opak bir `claude-…` uyumluluk kimliği kullanır, sonra bunu dahili rotaya eşler.
3. Claude Desktop dosyayı içe aktarır ve bu modelleri seçicisinde gösterir. Her istek gateway'e gider. Gateway isteği doğru sağlayıcıya doğru biçimde iletir ve yanıtı akış olarak geri gönderir.

Claude Desktop'taki Code sekmesi, Desktop Sohbet ile aynı üçüncü taraf sağlayıcı yapılandırmasını kullanır. Desktop model kimliklerini doğruladığı için Model Bridge `claude-…` biçiminde kararlı uyumluluk kimlikleri dışa aktarır; seçicide modelin kendi adı görünür, istek gerçek sağlayıcı modeline gider. Ayrı çalışan Claude Code CLI ve IDE için uygulama desteklenen gateway ayarlarını kullanıcı `settings.json` dosyana yazar. CLI/IDE etkin modelleri başlangıçta `/v1/models` adresinden keşfeder ve kendine ait uyumlu model kimliklerini kullanır.

## Kurulum

Sistemine uygun paketi [son sürümden](https://github.com/vahapogut/claude-add-model/releases/latest) indir. Model Bridge; Windows x64, macOS (Intel ve Apple Silicon için evrensel paket) ve Linux x64 için paket üretir. macOS paketi imzalanmamış ve noter onayından geçmemiştir; ilk açılışta Gatekeeper onayı gerekebilir ve uygulama imzalanıp noter onayından geçene kadar otomatik açılış güvenilir çalışmayabilir. Linux'ta API anahtarlarını güvenli kaydetmek için GNOME Keyring, KWallet veya uyumlu bir Secret Service çalışmalıdır. Electron güvensiz `basic_text` yedeklemesini bildirirse Model Bridge anahtar kaydetmeyi reddeder. `.deb`, `libsecret-1-0` bağımlılığını içerir; AppImage için bu kütüphaneyi ve bir keyring'i ayrıca kur.

Kaynak koddan çalıştırmak için Git ve Node.js 22 veya üzeri gerekir:

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

Paketleri hedef işletim sisteminde oluştur:

| İşletim sistemi | Komut | Çıktı |
|---|---|---|
| Windows x64 | `npm run package:win` | `release/` klasöründe NSIS kurulum dosyası |
| Windows x64 | `npm run package:portable` | `release/` klasöründe taşınabilir `.exe` |
| macOS Intel + Apple Silicon | `npm run package:mac` | `release/` klasöründe evrensel `.dmg` ve `.zip` |
| Linux x64 | `npm run package:linux` | `release/` klasöründe `.AppImage` ve Debian/Ubuntu `.deb` |

[CI iş akışı](https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml) bu paketleri `main` dalına yapılan her push'ta üretir; sürümlü indirmeler [Releases sayfasında](https://github.com/vahapogut/claude-add-model/releases) yayınlanır. Claude Desktop ve Claude Code Windows'ta elle doğrulandı; macOS ve Linux'taki Claude oturumlarının bu sistemlerde ayrıca doğrulanması gerekiyor.

## Kullanım

### 1. Sağlayıcı ekle

1. **Providers** sayfasını aç ve **Add provider** düğmesini seç. Bir hazır ayar seç ya da **Custom endpoint** olarak bırak.
2. API biçimini ve URL'yi kontrol et, ardından sağlayıcının API anahtarını yapıştır.
3. **Save and fetch models** düğmesini seç. İstediğin modelleri işaretle, ardından **Add selected** düğmesini seç. Modelin yanında görünen bağlam penceresi onunla birlikte kaydedilir. Bir modeli elle eklemek için **Models** sayfasındaki **Add model** düğmesini seç.
4. Sağlayıcının yanıt verdiğini görmek için **Models** sayfasında bir modelde **Test** düğmesini seç.
5. **Start gateway** düğmesini seç.

Takma adlar bütün sağlayıcılar arasında benzersiz olmalıdır, çünkü Claude Desktop bir modeli takma adıyla tanır.

### 2. Claude Desktop'ı bağla

1. Model Bridge'de **Claude Desktop** sayfasını aç ve **Export configuration file** düğmesini seç.
2. Claude Desktop'ta **Help**, ardından **Troubleshooting**, ardından **Enable Developer Mode** seçeneğini aç.
3. **Developer**, ardından **Configure Third-Party Inference…** seçeneğini aç. **Import configuration…** seçeneğini seç, dışa aktarılan dosyayı göster, ardından **Apply Changes** ve **Relaunch now** seçeneklerini seç.

Bu adımları yalnızca bir model eklediğinde, kaldırdığında ya da yeniden adlandırdığında tekrarla. Anahtar, URL, yeniden deneme ve yedek model değişiklikleri, yeni bir dışa aktarma ya da gateway'i yeniden başlatma gerekmeden hemen geçerli olur.

Dışa aktarılan dosya şöyle görünür:

```json
{
  "inferenceProvider": "gateway",
  "inferenceCredentialKind": "static",
  "inferenceGatewayBaseUrl": "http://127.0.0.1:4317",
  "inferenceGatewayApiKey": "<bilgisayarında üretilir>",
  "inferenceGatewayAuthScheme": "bearer",
  "modelDiscoveryEnabled": false,
  "toolSearchEnabled": false,
  "inferenceGatewayAutoModeServerChecks": false,
  "inferenceModels": [
    { "name": "claude-7d12f58b6e24a193", "labelOverride": "Qwen3 Coder 30B (local)", "behavesAs": "claude-sonnet-5" },
    { "name": "claude-a9c4136f0b1e7d32", "labelOverride": "Gemini 3 Pro", "behavesAs": "claude-opus-5-5", "supports1m": true }
  ]
}
```

`inferenceGatewayBaseUrl` gateway portunu içerir. Portu **Settings** sayfasında değiştirirsen yapılandırmayı yeniden dışa aktarıp içe aktar.

### 3. Claude Code'u bağla

#### Claude Desktop'taki Code sekmesi

Yukarıdaki Claude Desktop kurulumu, Desktop içinden başlatılan Code oturumlarını da yapılandırır. Desktop üçüncü taraf inference sağlayıcı ayarlarını bu oturumlara aktarır. Code sekmesindeki model seçicisini açıp **More models** seçeneğine gir. **Let Claude Desktop read the model list from the gateway** kapalıysa model değişikliklerinden sonra yapılandırmayı yeniden dışa aktarıp içe aktar. Açıksa listeyi yenilemek için Desktop'ı yeniden başlat.

#### Claude Code terminali ve IDE

1. Gateway'i başlat. Model Bridge'de **Claude Code** sayfasını açıp **Configure CLI and IDE** düğmesini seç. Uygulama gateway URL'sini, yerel erişim anahtarını, model keşif ayarlarını ve modellerinin [bağlam pencerelerini](#bağlam-pencereleri) `~/.claude/settings.json` dosyasına yazar; `CLAUDE_CONFIG_DIR` tanımlıysa o klasörü kullanır. Bağlamadan önce dosyanın o anki halinin bir kopyasını aynı klasöre `settings.model-bridge-backup-<tarih>-<saat>.json` adıyla kaydeder.
2. Terminal veya IDE oturumunu yeniden başlat. Terminalde `claude` komutunu çalıştır, ardından `/model` yazıp **More models** seçeneğini seç. Etkin gateway modelleri listelenir; model ekleyince, kaldırınca veya adını değiştirince listeyi yenilemek için oturumu yeniden başlat.
3. Geri dönmek için aynı sayfada **Disconnect** düğmesini seç ve oturumu yeniden başlat. Model Bridge'in eklediği ayarlar silinir, dosyanın geri kalanı olduğu gibi kalır.

CLI/IDE bağlantısı Claude Code'un belgelenmiş gateway entegrasyonunu kullanır, tersine mühendislik yapmaz. Bu ayar Claude Desktop'taki Code sekmesine uygulanmaz. Gateway anahtarı Claude Code'un `settings.json` dosyasına düz metin olarak yazılır; dosyayı gizli tut. Yönetilen model izin listesi veya yerleşik seçenekleri değiştiren bir `modelPicker` ayarı CLI/IDE seçicisindeki modelleri etkileyebilir.

#### Bağlam pencereleri

Claude Code uzun bir sohbeti, modele sığmaz hale gelmeden önce özetler. Tanımadığı bir modelin bağlam penceresini 1 milyon token sayar ve açılışta bunun için uyarır. Daha küçük bir modele bu yüzden okuyabileceğinden fazlası gönderilir ve sohbet ancak bir istek reddedildikten sonra özetlenir.

Model Bridge, her model için girdiğin **Context window** değerini Claude Code'un ayar dosyasına, Claude Code'un kendi [`/autocompact`](https://code.claude.com/docs/en/model-config#set-the-auto-compact-window) komutunun tek bir modelin boyutunu tuttuğu yere yazar. Claude Code böylece pencere dolmadan yaklaşık 33.000 token önce özetler ve `/context` modelin gerçek boyutunu gösterir. Claude Code bağlıyken bir modelde yaptığın değişiklik hemen yazılır ve sonradan açtığın oturumlar onu kullanır.

**Claude Code** sayfası modellerini Claude Code'un kullandığı boyuta göre listeler. **No context window set** altındaki modellerin boyutunu **Fill in from providers** ile doldur ya da bir modeli seçip bağlam penceresini sağlayıcının yazdığı gibi kendin gir. Claude Code 100.000 token'dan küçük bir boyut kabul etmez; böyle bir modelde Model Bridge istemin çok uzun olduğunu bildirince özetler. `claude-sonnet-5-5` gibi adından tanıdığı Claude modellerinde kendi boyutunu kullanır. Dosyada senin belirlediğin bir boyut varsa olduğu gibi kalır. **Disconnect**, Model Bridge'in yazdığı boyutları siler ve seninkileri bırakır.

**Fill in from providers**, eksik boyutları sağlayıcılarının model listelerinde arar ve senin girdiğin boyutu değiştirmez. Listeden eklediğin bir modelin boyutu eklerken dolar. OpenRouter, Hugging Face, Google Gemini, Anthropic, Groq, Mistral, DeepSeek, Moonshot (Kimi), xAI, SambaNova, Novita AI, OpenCode, Together AI, vLLM ve llama.cpp bu boyutu listelerinde verir. OpenAI ve Ollama vermez, onların modellerinde boyutu kendin gir. Liste bir model için birden çok boyut veriyorsa en küçüğü kullanılır. Hugging Face, modeli sunan her sağlayıcı için ayrı bir boyut verir; bunların yarısından fazlasının kabul ettiği en büyük boyut kullanılır.

#### Durum satırı

Aynı sayfada **Show Model Bridge's status line in Claude Code** anahtarını açarsan terminalde yazma alanının altında şöyle bir satır görünür:

```text
GLM 4.6 on Z.ai | 38% of 200K context | $0.42
```

Satırda sırayla oturumun modeli ve sağlayıcısı, son isteğin modelin **Context window** değerinin ne kadarını doldurduğu ve oturumun girdiğin fiyatlarla tahmini maliyeti yazar. Bağlam penceresi bilinmeyen bir modelde kullanılan token sayısı görünür, hiç fiyat yoksa maliyet yazılmaz. Tutarın başındaki `at least`, bazı isteklerin fiyatı girilmemiş bir modele gittiğini söyler.

Claude Code bağlıyken anahtar ayar dosyasını hemen değiştirir ve açık terminal oturumları satırı o anda gösterir. Bağlı değilken **Configure CLI and IDE** yazar. Dosyada zaten kendi durum satırın varsa kenarda tutulur; bunu kapattığında ya da **Disconnect** dediğinde geri gelir.

Gateway kapalıyken satırda `Model Bridge does not answer. Is its gateway running?` yazar. Hiç satır görünmüyorsa klasöre henüz güven onayı vermemiş olabilirsin, Claude Code ayarlarında `disableAllHooks` açık olabilir ya da projenin kendi durum satırı olabilir. Linux'ta satır için `curl` gerekir.

## Güvenmeden önce bilmen gerekenler

- **Claude abonelik modellerin aynı listede görünmez.** Üçüncü taraf modunda Claude Desktop yalnızca gateway'deki modellerle çalışır. Geri dönmek için Claude Desktop'ın giriş ekranında Claude.ai ile oturum açmayı seç.
- **Claude Desktop içe aktarması gerçek bir Windows kurulumunda doğrulandı.** Dışa aktarılan yapılandırma başarıyla içe aktarıldı ve DeepSeek V4.1 Flash Code sekmesinin model seçicisinde göründü.
- **Claude Code CLI, Windows'ta v2.1.216 ile test edildi.** Gateway modeli `/model` listesinde göründü ve terminal isteğine başarıyla yanıt verdi. IDE uzantısı ayrıca test edilmedi.
- **Bağlam pencereleri, Windows'ta Claude Code v2.1.345 ile denendi**, gateway üzerinden sahte bir sağlayıcıyla. 128.000 token'lık bir modelde sohbet yaklaşık 94.000 token'da özetlendi ve hiçbir istek reddedilmedi; ayar yokken önce bir istek reddedildi. Terminal oturumlarında `/context` her modelin kendi penceresini gösterdi ve tanınmayan model uyarısı çıkmadı.
- **Durum satırı, Windows'ta Claude Code v2.1.345 ile denendi.** Terminal oturumunda, gateway üzerinden sahte bir sağlayıcıyla: model, bağlam ve maliyet ilk yanıttan sonra göründü, yedek modelin adı yazıldı, anahtarı kapatıp açmak açık oturuma yansıdı.
- **macOS ve Linux paketleri CI'da oluşturuluyor; ancak Claude Desktop ve Claude Code oturumları bu işletim sistemlerinde henüz elle doğrulanmadı.**
- **Model listelerinden okunan bağlam pencereleri OpenRouter, Hugging Face, Novita AI, SambaNova ve OpenCode'un herkese açık listeleriyle denendi.** Diğer listeler anahtar ister; onlar sağlayıcının belgelerine ya da kaynak koduna göre yazıldı ve yalnızca sahte listelerle test edildi.
- **Bakiye kontrolü her sağlayıcının belgelerine göre yazıldı ve yalnızca sahte sağlayıcılarla test edildi.** SiliconFlow sunulmuyor, çünkü bakiyeyi bildiren adresini 2026-08-14'te kapattı.
- **Claude Desktop'ın yanıt verebilmesi için gateway çalışıyor olmalıdır.** Her gün kullanıyorsan **Start the gateway when Model Bridge opens** ve **Keep running in the tray** seçeneklerini aç.
- **Bir model, sağlayıcısının sunduğu kadar yeteneklidir.** Bir modeli listelemek ona araç kullanımı, görüntü girdisi, akıl yürütme ya da uzun bağlam penceresi kazandırmaz.

## Çeviri sınırları

- Yalnızca Anthropic'e özgü özelliklerin diğer biçimlerde karşılığı yoktur: istem önbelleği işaretleri, web araması gibi sunucu tarafı araçlar ve bazı medya blokları çıkarılır. Bunların değişmeden iletilmesi gerekiyorsa Anthropic Messages biçimini kullan.
- Araç tanımlarını gerektikçe yükleme yalnızca Anthropic'in uç noktalarında çalışır. Bu yüzden dışa aktarma bunu kapatır ve bütün araç tanımları baştan gönderilir.
- OpenAI biçimli ve Gemini sağlayıcılardan gelen akıl yürütme çıktısı, yalnızca Claude Desktop düşünme istediğinde düşünme olarak gösterilir.
- İstek öncesi token sayımı Anthropic biçiminde kesin, diğerlerinde tahminidir. İstek sonrası sayılar, sağlayıcı bildirdiğinde sağlayıcıdan gelir.
- Gemini düşünce imzaları bellekte tutulur. Gateway yeniden başlamadan önce başlamış bir araç çağrısı imzasını kaybeder.
- Yedek model yalnızca ilk model yanıt vermeye başlamadan önce devreye girer. Yarıda kesilen bir akış yeniden başlatılmaz.

## Hazır sağlayıcılar

OpenAI, Anthropic, Google Gemini, OpenRouter, Cloudflare Workers AI, Together AI, Hugging Face Inference Providers, SambaNova, SiliconFlow, Novita AI, Alibaba Cloud Model Studio, DeepSeek, Moonshot / Kimi, Fireworks AI, Groq, Mistral, Codestral, Cerebras, NVIDIA NIM, MiniMax, OpenCode, OpenCode Zen, OpenCode Go, Z.AI, xAI, Ollama, LM Studio, llama.cpp, vLLM, LocalAI, TabbyAPI, Text Generation WebUI, LiteLLM, Aphrodite, Anthropic uyumlu herhangi bir uç nokta ve herhangi bir özel uç nokta.

Hazır ayar bir başlangıç noktasıdır, izin listesi değildir. Dört biçimden birini konuşan her sunucu çalışır.

## Güvenlik

- Gateway yalnızca `127.0.0.1` adresinde, **Settings** sayfasında değiştirmediğin sürece 4317 portunda dinler ve bilgisayarında üretilen anahtarı taşımayan istekleri reddeder.
- Durum satırının adresi bunun dışındadır ve anahtarsız yanıt verir, çünkü bilgisayarın diğer kullanıcıları Claude Code'un çalıştırdığı komuttaki bir anahtarı okuyabilirdi. Bilgisayarındaki bir program bu adresten yalnızca verdiği kimlikte bir modelin olup olmadığını, o modelin adını, sağlayıcısını ve bağlam penceresini, kimliğini bildiği bir oturumun da maliyetini öğrenebilir. Adres hiçbir şeyi değiştirmez ve gönderileni saklamaz.
- Kullanım toplamları uygulamanın veri klasöründeki `usage.json` dosyasında şifrelenmeden saklanır. Dosyada son 200 Claude Code oturumunun kimliği ve maliyeti de bulunur; istemler ve yanıtlar bulunmaz. **Usage** sayfasındaki **Clear history** dosyayı boşaltır.
- Sağlayıcı API anahtarları ve gateway anahtarı, Electron `safeStorage` ile işletim sisteminin güvenli anahtarlığında şifrelenir. Linux'ta GNOME Keyring, KWallet veya uyumlu bir Secret Service gerekir; güvensiz yedek depolama reddedilir. Sağlayıcı anahtarları yalnızca tanımlı sağlayıcıya gönderilir: modelleri kullanıldığında, model listesini çektiğinde ya da bağlam pencerelerini listeden doldurduğunda ve **Check balance** düğmesine bastığında. Kayıtlı anahtarlar pencereye aktarılmaz.
- Uzak sağlayıcılar HTTPS kullanmalıdır. Düz HTTP yalnızca Ollama gibi bilgisayarındaki sunucular için kabul edilir.
- Ek istek başlıkları şifrelenmeden kaydedilir. Anahtarları API anahtarı alanında tut.
- Dışa aktarılan dosya gateway anahtarını içerir. Gizli tut.
- Claude Code CLI/IDE bağlantısı kurulduğunda kullanıcı ayar dosyası gateway anahtarını düz metin olarak içerir. Gizli tut. **Disconnect** anahtarı bu dosyadan siler.
- Pencere uzak içerik yüklemez ve kendi ağ erişimi yoktur.

## Geliştirme

| Komut | Ne yapar |
|---|---|
| `npm run dev` | Derler ve uygulamayı açar. |
| `npm run smoke` | Gateway kontrollerini sahte sağlayıcılara karşı çalıştırır: yönlendirme, çeviri, akış, yeniden deneme, yedek model, hatalar ve diğerleri. |
| `npm run e2e` | Gerçek uygulamayı geçici bir veri klasörüyle açar, kontrollerini pencere üzerinden çalıştırır ve `assets/` klasöründeki ekran görüntülerini yeniden üretir. Kayıtlı sağlayıcıların ve anahtarların okunmaz. |
| `npm run icon` | `build/icon.png` dosyasını yeniden üretir. |

```
src/config.ts      ortak tipler ve varsayılanlar
src/providers.ts   hazır sağlayıcı ayarları
src/translate.ts   Anthropic Messages ile diğer biçimler arasında çeviri
src/gateway.ts     yerel gateway: yönlendirme, yeniden deneme, yedek model, etkinlik
src/main/          Electron ana süreci: depolama, sistem tepsisi, dışa aktarma
src/renderer/      pencere
```

## Kaynaklar

- [Claude Desktop gateway kurulumu](https://claude.com/docs/third-party/claude-desktop/gateway)
- [Claude Desktop yapılandırma başvurusu](https://claude.com/docs/third-party/claude-desktop/configuration)
- [Claude Desktop'ın Code oturumlarına aktardığı sağlayıcı ayarları](https://support.claude.com/en/articles/18466061-move-claude-code-cli-users)
- [Claude Desktop model seçicisinin yapılandırması](https://support.claude.com/en/articles/18466097-plan-for-restricted-models-and-access-programs)
- [Claude Code gateway uyumluluk kılavuzu](https://code.claude.com/docs/en/llm-gateway-protocol)
- [Claude Code model yapılandırması](https://code.claude.com/docs/en/model-config)
- [OpenAI Chat Completions API](https://platform.openai.com/docs/api-reference/chat/create)
- [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)
- [Gemini içerik üretme API'si](https://ai.google.dev/api/generate-content)

## Projeye destek ol

Model Bridge ücretsiz ve açık kaynaktır. İşine yaradıysa geliştirilmesini [GitHub Sponsors](https://github.com/sponsors/vahapogut) üzerinden aylık ya da tek seferlik, istediğin tutarla destekleyebilirsin. Repoya yıldız vermen de yardımcı olur.

## Lisans

Apache-2.0. [LICENSE](LICENSE) dosyasına bak.

Bu bağımsız bir projedir. Anthropic ile bağlantılı değildir ve Anthropic tarafından onaylanmamıştır. Claude, Anthropic'in ticari markasıdır.

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
