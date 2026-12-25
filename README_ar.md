<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="شعار Anthropic">
</p>

<h1 align="center">تفعيل النماذج المخصصة في Claude Desktop وClaude Code CLI</h1>

<p align="center">
  <strong>استخدم مزوّديك ونماذجك في Claude Desktop وClaude Code CLI.</strong><br>
  تطبيق متعدد المنصات لـ Windows وmacOS وLinux يربط النماذج المحلية والسحابية عبر بوابة محلية.
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#التثبيت"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 أو أحدث"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS, Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="ترخيص Apache 2.0"></a>
  <a href="https://github.com/sponsors/vahapogut"><img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="ادعم المشروع عبر GitHub"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README_zh.md">简体中文</a> · <a href="README_es.md">Español</a> · <a href="README_tr.md">Türkçe</a> · <a href="README_ru.md">Русский</a> · <a href="README_hi.md">हिन्दी</a> · <strong>العربية</strong></p>

<p align="center">
  <a href="#التثبيت">بدء سريع</a> · <a href="#الميزات">الميزات</a> · <a href="#لقطات-الشاشة">لقطات الشاشة</a> · <a href="#المراجع">المراجع</a> · <a href="https://github.com/vahapogut/claude-add-model/issues">الإبلاغ عن مشكلة</a>
</p>

---

يشغّل Model Bridge بوابة على جهازك، ويحوّل طلبات Claude إلى صيغة API التي يستخدمها المزوّد، ويربط Claude Desktop وClaude Code CLI عبر الإعدادات المدعومة. يستخدم إعداد الاستدلال الرسمي من جهة خارجية في Claude Desktop، وبروتوكول البوابة المتوافق مع Anthropic واكتشاف النماذج الموثق لـ Claude Code. لا يعدّل التطبيقين ولا يعيد تغليفهما.

هذا مشروع مستقل، ولا يتبع Anthropic أو يحظى بتأييدها. Claude علامة تجارية لـ Anthropic.

## الميزات

| الميزة | الوصف |
|---|---|
| بوابة محلية واحدة | تربط جميع المزوّدين والنماذج المفعّلة. |
| إدارة النماذج | أضف النماذج يدويًا أو اكتشفها؛ ابحث وعدّل وانسخ وفعّل أو عطّل النماذج والمزوّدين. تُملأ نافذة السياق تلقائيًا عندما تذكرها قائمة المزوّد، أما النماذج المضافة من قبل فيملؤها زر **Fill in from providers** في صفحة **Claude Code**. |
| اختبار الاتصال | يرسل طلبًا قصيرًا إلى النموذج ويعرض الرد أو خطأ المزوّد. |
| إعدادات لكل نموذج | اضبط الاسم المستعار وسلوك Claude وأعلى مستوى effort وخيار سياق 1M. حدّ رموز الإخراج ونافذة السياق يُبقيان كل طلب ضمن ما يقبله النموذج الأصغر. كما يُبلَّغ Claude Code بنافذة سياق كل نموذج، بدءًا من 100,000 رمز، ليلخّص المحادثة الطويلة في الوقت المناسب. |
| الصور للنماذج التي لا تقرأها | أوقف **Reads images** للنموذج الذي لا يقرأ الصور، واختر أحد نماذجك في **Describe images with**. يصف ذلك النموذج كل صورة تُرسل إليه، ويُرسل الوصف مكانها. وإن لم يُختر نموذج، تُرسل ملاحظة بأن الصورة حُذفت بدلًا من خطأ من المزوّد. |
| البحث في الويب لنماذجك | يعمل بحث الويب في Claude Code على واجهة Anthropic فقط. اختر في **Search the web with** أحد نماذجك الذي يستطيع مزوّده البحث (OpenAI بصيغة Responses، أو Anthropic، أو Google Gemini، أو OpenRouter)، فتُجرى عليه عمليات بحث Claude Code، وتعود الصفحات التي وجدها روابطَ. والنموذج الذي يستطيع مزوّده البحث يبحث بنفسه. أما غيره فيجيب بأن البحث لم يُجرَ، بدل أن يجيب من ذاكرته. |
| إعادة المحاولة والبدائل | يعيد المحاولة عند أخطاء الشبكة وتحديد المعدل والخادم؛ ويمكن تجربة ما يصل إلى ثلاثة نماذج بديلة قبل بدء الرد. والنموذج الذي يستمر في الفشل بعد إعادة المحاولة يُنحّى جانبًا لمدة دقيقة، وأطول إذا فشل مجددًا، لتجيب بدائله دون انتظاره. ينهي **Use again** هذه المدة مبكرًا، ويمكن إيقاف ذلك من **Settings**. |
| نموذج لكل مهمة في Claude Code | اختر أيّ نماذجك يستخدمه Claude Code للجلسات الجديدة والوكلاء الفرعيين ومهام الخلفية وعند طلب `sonnet` أو `opus` أو `fable`. تظهر الطلبات الموجّهة إلى نموذج لا يخدمه أي مسار في **Requests** بعلامة **Not routed**. |
| سطر الحالة في Claude Code | سطر أسفل خانة الكتابة في Claude Code داخل الطرفية يبيّن أيّ نماذجك يجيب، ومقدار امتلاء نافذة سياقه، وتكلفة الجلسة وفق أسعارك. وإذا أجاب نموذج بديل، يذكر السطر اسمه واسم النموذج الذي فشل. وهو متوقف إلى أن تشغّله من صفحة **Claude Code**. |
| منفذ البوابة | تستمع البوابة على المنفذ 4317 ما لم تختر منفذًا آخر في **Settings**، مثلًا عندما يستخدم برنامج آخر المنفذ 4317. تنتقل إعدادات Claude Code إلى المنفذ الجديد فورًا، أما Claude Desktop فيحتاج إلى تصدير الإعداد واستيراده من جديد. إذا كان المنفذ مشغولًا عند بدء البوابة، يخبرك Model Bridge بذلك ويقترح منفذًا متاحًا. |
| لوحة الطلبات | تعرض الطلبات والرموز والمدة والأخطاء؛ وتُحفظ آخر 300 طلب في الذاكرة فقط. |
| فاحص الطلبات | فعّل **Keep contents** في صفحة **Requests** لقراءة محتوى الطلب: طلب العميل، والطلب المُرسل إلى كل نموذج جُرّب بعد الترجمة، ورد المزوّد، والرد الذي تلقاه العميل (يُجمع البث في رسالة واحدة). معطّل افتراضيًا ويُحفظ في الذاكرة فقط. تُخفى المفاتيح وتُحذف بيانات base64. |
| فحص الإعداد | صفحة واحدة تبيّن ما إذا كان Model Bridge في حالة **Ready** أو **Partly ready** أو **Not ready**، بفحص البوابة وتخزين المفاتيح ومفتاح كل مزوّد والنماذج البديلة وملف إعدادات Claude Code وآخر الطلبات. بجانب كل مشكلة زر يفتح الصفحة التي تُصلَح فيها. ينسخ **Copy report** النتيجة دون أي مفتاح، ويرسل **Test every model** طلبًا قصيرًا إلى كل نموذج. |
| الاستخدام والتكلفة التقديرية | مجاميع الطلبات والأخطاء والرموز لكل يوم ونموذج، تُحفظ على حاسوبك لمدة 365 يومًا. عند إدخال أسعار النموذج تظهر تكلفة تقديرية. لا تُحفظ الرسائل ولا الردود أبدًا. |
| رصيد المزوّد | في صفحة **Providers** يعرض زر **Check balance** المبلغ المتبقي لدى OpenRouter أو DeepSeek أو Moonshot (Kimi)، وينبّهك عندما سيرفض المزوّد الطلبات إلى أن تشحن رصيدك. لا يُرسل أي طلب قبل أن تضغط الزر. يعرض OpenRouter رصيد الحساب لمفتاح الإدارة (management key) فقط، لذا ترى مع المفتاح العادي ما يمكن للمفتاح إنفاقه ضمن حدّه أو ما أنفقه. |
| إشعار التحديث | يتحقق من GitHub عند فتح التطبيق ومرة كل يوم من وجود إصدار أحدث، ويعرض في **Settings** رابطًا لصفحة الإصدار. لا ينزّل ولا يثبّت أي شيء، ويمكن إيقاف هذا التحقق. |
| تصدير قائمة المزوّدين واستيرادها | يحفظ **Export list** المزوّدين والنماذج في ملف بلا أي مفتاح API. ويضيف **Import list** ما ينقصك من هذا الملف، على هذا الحاسوب أو على حاسوب آخر، بعد أن يعرض العناوين التي سيضيفها. لا يتغير أي شيء موجود لديك. |
| إعدادات مزوّد جاهزة | 36 خيارًا محليًا ومستضافًا. تدعم Anthropic Messages وOpenAI Chat Completions وOpenAI Responses وGemini `generateContent`. |
| العمل في الخلفية | يمكن تشغيل البوابة مع التطبيق وإبقاؤها في شريط النظام وتشغيلها عند تسجيل الدخول. |

## لقطات الشاشة

تستخدم لقطات واجهة التطبيق بيانات تجريبية. لقطات Claude Desktop وClaude Code CLI أدناه من تشغيل فعلي.

**Claude Code CLI: ظهور النموذج والرد بنجاح**

| نموذج البوابة في `/model` | رد ناجح في الطرفية |
|---|---|
| ![ظهور DeepSeek V4.1 Flash في قائمة نماذج Claude Code](assets/claude-code-cli-model-picker.png) | ![رد DeepSeek V4.1 Flash على طلب طرفية عبر Model Bridge](assets/claude-code-cli-response.png) |

**إعداد Claude Code داخل Model Bridge**

![صفحة Model Bridge بإعدادات منفصلة لـ Claude Desktop Code وCLI/IDE](assets/claude-code-cli.png)

**قائمة نماذج Claude Desktop Code**

![اختيار نموذج DeepSeek V4.1 Flash للبوابة في تبويب Code في Claude Desktop](assets/claude-desktop-code-model-picker.png)

## طريقة العمل

![يرسل Claude Desktop وClaude Code طلبات Anthropic Messages إلى البوابة المحلية Model Bridge، فتحوّلها إلى صيغة كل مزوّد مثل OpenAI وDeepSeek وOpenRouter وGoogle Gemini وZ.AI وOllama](assets/how-it-works.png)

1. أضف المزوّدين وفعّل النماذج في Model Bridge.
2. يستخدم Claude Desktop ملف إعداد الاستدلال من جهة خارجية. ويستخدم Claude Code CLI عنوان البوابة والرمز المحلي وإعدادات اكتشاف النماذج المحفوظة في `settings.json` للمستخدم.
3. توجّه البوابة كل طلب إلى المزوّد المناسب وتعيد الرد إلى Claude.

### ربط Claude Desktop

من صفحة **Claude Desktop** في Model Bridge، صدّر ملف الإعداد. فعّل Developer Mode في Claude Desktop، ثم افتح **Developer → Configure Third-Party Inference…**، واستورد الملف، وطبّق التغييرات ثم أعد التشغيل.

### ربط Claude Code CLI

شغّل البوابة، ثم افتح صفحة **Claude Code** في Model Bridge واختر **Configure CLI and IDE**. أغلق الطرفية وافتحها مجددًا، وشغّل `claude`، واكتب `/model`، ثم اختر نموذج البوابة. أعد تشغيل جلسة CLI بعد إضافة نموذج أو حذفه أو تغيير اسمه.

## التحقق

تم التحقق من إعداد Claude Desktop على تثبيت حقيقي في Windows. وتم اختبار Claude Code CLI على Windows بالإصدار **v2.1.216**: ظهر نموذج البوابة في `/model` وردّ بنجاح على طلب من الطرفية. لم يتم اختبار إضافة IDE بشكل منفصل.

## قبل الاستخدام

- في وضع مزوّد الطرف الثالث، يستخدم Claude Desktop نماذج البوابة ولا يعرض نماذج اشتراك Claude.ai معها.
- يجب أن تبقى بوابة Model Bridge قيد التشغيل كي يجيب Claude Desktop وCLI.
- يحفظ `settings.json` الخاص بـ Claude Code رمز البوابة كنص عادي. أبقِ هذا الملف خاصًا. زر **Disconnect** في صفحة Claude Code يزيل هذه الإعدادات، وقبل الاتصال تُحفظ نسخة من الملف في المجلد نفسه.
- تعتمد قدرات النموذج على المزوّد؛ إضافة نموذج لا تمنحه تلقائيًا استخدام الأدوات أو إدخال الصور أو سياقًا طويلًا.
- قد لا تتوفر بعض ميزات Anthropic الخاصة في تنسيقات API الأخرى.

## التثبيت

نزّل المُثبّت من [أحدث إصدار](https://github.com/vahapogut/claude-add-model/releases/latest). للتشغيل من الشيفرة المصدرية تحتاج إلى Git وNode.js 22 أو أحدث:

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

**المنصات:** Windows x64 وmacOS Universal وLinux x64. تُبنى الحزم في CI وتظل متاحة 14 يومًا؛ حزمة macOS غير موقعة وغير موثقة من Apple. يتطلب Linux وجود GNOME Keyring أو KWallet أو Secret Service متوافقًا لحفظ المفاتيح بأمان. لم يتم التحقق يدويًا من جلسات Claude على macOS/Linux بعد. راجع [تفاصيل التثبيت بالإنجليزية](README.md#installation).

## الأمان

- تستمع البوابة على `127.0.0.1` فقط، على المنفذ 4317 ما لم تغيّره في **Settings**، وتتطلب رمزًا محليًا.
- يجيب عنوان سطر الحالة دون هذا الرمز، لأن مستخدمين آخرين للحاسوب قد يقرؤون الرمز في الأمر الذي يشغّله Claude Code. ولا يعطي سوى اسم النموذج ومزوّده ونافذة سياقه، وتكلفة الجلسة لمن يعرف معرّفها.
- تُشفّر مفاتيح المزوّد والبوابة عبر Electron `safeStorage` باستخدام مخزن النظام الآمن. يتطلب Linux وجود GNOME Keyring أو KWallet أو Secret Service متوافق؛ ويُرفض التخزين الاحتياطي غير الآمن.
- يُرسل مفتاح المزوّد إلى ذلك المزوّد فقط: عند استخدام نماذجه، وعند جلب قائمة نماذجه أو ملء نوافذ السياق منها، وعند الضغط على **Check balance**.
- يجب أن تستخدم المزوّدات البعيدة HTTPS؛ ويُقبل HTTP للخدمات المحلية مثل Ollama فقط.
- يحتوي الملف المُصدّر على رمز البوابة. لا تنشره.

## المراجع

- [إعداد بوابة Claude Desktop](https://claude.com/docs/third-party/claude-desktop/gateway)
- [دليل توافق بوابة Claude Code](https://code.claude.com/docs/en/llm-gateway-protocol)
- [إعداد نماذج Claude Code](https://code.claude.com/docs/en/model-config)

## ادعم المشروع

Model Bridge مجاني ومفتوح المصدر. إذا وفّر عليك الوقت أو المال، يمكنك دعم تطويره عبر [GitHub Sponsors](https://github.com/sponsors/vahapogut)، شهريًا أو مرة واحدة، بالمبلغ الذي تختاره. منح المستودع نجمة يساعد أيضًا.

## الترخيص

Apache-2.0، راجع [LICENSE](LICENSE). هذا مشروع مستقل ولا يتبع Anthropic أو يحظى بتأييدها.

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
