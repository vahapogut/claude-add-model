<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="Anthropic लोगो">
</p>

<h1 align="center">Claude Desktop और Claude Code CLI के लिए कस्टम मॉडल सक्षमकर्ता</h1>

<p align="center">
  <strong>Claude Desktop और Claude Code CLI में अपने प्रदाता और मॉडल इस्तेमाल करें।</strong><br>
  Windows, macOS और Linux के लिए क्रॉस-प्लेटफ़ॉर्म ऐप, जो स्थानीय गेटवे से स्थानीय और क्लाउड AI मॉडल जोड़ता है।
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#इंस्टॉल"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 या नया"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS, Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="Apache 2.0 लाइसेंस"></a>
  <a href="https://github.com/sponsors/vahapogut"><img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="GitHub पर स्पॉन्सर करें"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README_zh.md">简体中文</a> · <a href="README_es.md">Español</a> · <a href="README_tr.md">Türkçe</a> · <a href="README_ru.md">Русский</a> · <strong>हिन्दी</strong> · <a href="README_ar.md">العربية</a></p>

<p align="center">
  <a href="#इंस्टॉल">जल्दी शुरू करें</a> · <a href="#सुविधाएँ">सुविधाएँ</a> · <a href="#स्क्रीनशॉट">स्क्रीनशॉट</a> · <a href="#संदर्भ">संदर्भ</a> · <a href="https://github.com/vahapogut/claude-add-model/issues">समस्या बताएँ</a>
</p>

---

Model Bridge आपके कंप्यूटर पर गेटवे चलाता है, Claude के अनुरोधों को प्रदाता के API प्रारूप में बदलता है और समर्थित सेटिंग्स से Claude Desktop तथा Claude Code CLI को जोड़ता है। यह Claude Desktop की आधिकारिक third-party inference सेटिंग और Claude Code के दस्तावेज़ित Anthropic-संगत गेटवे तथा model discovery प्रोटोकॉल का उपयोग करता है। क्लाइंट ऐप में बदलाव या repackaging नहीं होती।

यह स्वतंत्र परियोजना है; इसका Anthropic से संबंध नहीं है और Anthropic ने इसका समर्थन नहीं किया है। Claude, Anthropic का ट्रेडमार्क है।

## सुविधाएँ

| सुविधा | विवरण |
|---|---|
| एक स्थानीय गेटवे | सभी सक्षम प्रदाताओं और मॉडलों को जोड़ता है। |
| मॉडल प्रबंधन | मॉडल हाथ से जोड़ें या खोजें; खोजें, संपादित करें, प्रतिलिपि बनाएँ और मॉडल/प्रदाता चालू या बंद करें। प्रदाता की सूची में context window हो तो वह अपने आप भर जाती है; पहले से जोड़े गए मॉडलों में उसे **Claude Code** पेज का **Fill in from providers** भरता है। |
| कनेक्शन जाँच | मॉडल को छोटा अनुरोध भेजकर उत्तर या प्रदाता की त्रुटि दिखाता है। |
| मॉडल विकल्प | alias, Claude जैसा व्यवहार, अधिकतम effort और 1M context विकल्प सेट करें। आउटपुट टोकन सीमा और context window हर अनुरोध को छोटे मॉडल की स्वीकार्य सीमा के भीतर रखते हैं। हर मॉडल की context window, 100,000 टोकन या उससे अधिक होने पर, Claude Code को भी बताई जाती है, ताकि वह लंबी बातचीत का सारांश समय पर बना ले। |
| जो मॉडल image नहीं पढ़ सकते, उनके लिए images | ऐसे मॉडल के लिए **Reads images** बंद करें और **Describe images with** में अपना कोई मॉडल चुनें। उसे भेजी गई हर image का विवरण वह मॉडल लिखता है, और image की जगह वही विवरण भेजा जाता है। कोई मॉडल न चुना हो तो provider की error के बजाय एक नोट जाता है कि image छोड़ दी गई। |
| आपके मॉडलों के लिए वेब सर्च | Claude Code का वेब सर्च केवल Anthropic के API पर चलता है। **Search the web with** में अपना ऐसा मॉडल चुनें जिसका प्रदाता सर्च कर सकता है (Responses फ़ॉर्मेट के साथ OpenAI, Anthropic, Google Gemini या OpenRouter), तो Claude Code के सर्च उसी पर चलेंगे और मिले हुए पेज लिंक के रूप में लौटेंगे। जिस मॉडल का अपना प्रदाता सर्च कर सकता है, वह खुद सर्च करता है। बाकी मॉडल याद से जवाब देने के बजाय बताते हैं कि कोई सर्च नहीं हुआ। |
| retry और fallback | नेटवर्क, rate-limit और server त्रुटियों पर retry; उत्तर शुरू होने से पहले अधिकतम तीन fallback मॉडल आज़माए जा सकते हैं। retry के बाद भी विफल होने वाला मॉडल एक मिनट के लिए अलग रखा जाता है, फिर विफल होने पर अधिक समय के लिए, ताकि उसके fallback उसका इंतज़ार किए बिना उत्तर दें। **Use again** यह समय पहले खत्म करता है, और इसे **Settings** में बंद किया जा सकता है। |
| Claude Code के हर काम के लिए मॉडल | चुनें कि Claude Code नए sessions, subagents, background कामों और `sonnet`, `opus` या `fable` माँगे जाने पर आपके किस मॉडल का उपयोग करे। जिस मॉडल को कोई route नहीं संभालता, उसके अनुरोध **Requests** में **Not routed** के रूप में दिखते हैं। |
| Claude Code के लिए status line | Terminal में Claude Code के input के नीचे एक पंक्ति बताती है कि आपका कौन सा मॉडल उत्तर दे रहा है, उसकी context window कितनी भरी है और आपकी कीमतों पर session की लागत कितनी हुई। अगर किसी fallback मॉडल ने उत्तर दिया हो, तो उसका और विफल हुए मॉडल का नाम दिखता है। यह तब तक बंद रहती है जब तक आप इसे **Claude Code** पेज पर चालू न करें। |
| गेटवे पोर्ट | गेटवे पोर्ट 4317 पर सुनता है, जब तक आप **Settings** में कोई दूसरा पोर्ट न चुनें, जैसे जब 4317 कोई दूसरा प्रोग्राम इस्तेमाल कर रहा हो। Claude Code की settings तुरंत नए पोर्ट पर चली जाती हैं; Claude Desktop के लिए configuration फिर से export और import करनी होती है। गेटवे शुरू होते समय पोर्ट व्यस्त हो तो Model Bridge यह बताता है और एक खाली पोर्ट सुझाता है। |
| अनुरोध डैशबोर्ड | अनुरोध, token, अवधि और त्रुटियाँ दिखाता है; हाल के 300 अनुरोध केवल memory में रहते हैं। |
| अनुरोध inspector | **Requests** पेज पर **Keep contents** चालू करके देखें कि किसी अनुरोध में क्या था: client का अनुरोध, अनुवाद के बाद हर आज़माए गए मॉडल को भेजा गया अनुरोध, provider का उत्तर और client को मिला उत्तर (stream एक संदेश के रूप में)। यह default रूप से बंद है और केवल memory में रहता है। keys छिपाई जाती हैं और base64 data हटा दिया जाता है। |
| सेटअप जाँच | एक पेज बताता है कि Model Bridge **Ready**, **Partly ready** या **Not ready** है। यह gateway, key storage, हर provider की key, fallback मॉडल, Claude Code की settings file और हाल के अनुरोध जाँचता है। हर समस्या के साथ एक बटन है जो उसे ठीक करने वाला पेज खोलता है। **Copy report** बिना किसी key के परिणाम कॉपी करता है, और **Test every model** हर मॉडल को एक छोटा अनुरोध भेजता है। |
| उपयोग और अनुमानित लागत | हर दिन और मॉडल के अनुरोध, त्रुटियाँ और token आपके कंप्यूटर पर 365 दिन तक सहेजे जाते हैं। मॉडल की कीमतें भरने पर अनुमानित लागत दिखती है। Prompts और उत्तर कभी सहेजे नहीं जाते। |
| प्रदाता बैलेंस | **Providers** पेज पर **Check balance** दिखाता है कि OpenRouter, DeepSeek या Moonshot (Kimi) में कितना पैसा बचा है, और बताता है जब प्रदाता पैसे जोड़े जाने तक अनुरोध अस्वीकार करेगा। बटन दबाने तक कुछ नहीं पूछा जाता। OpenRouter खाते का क्रेडिट केवल management key को दिखाता है, इसलिए सामान्य key से आप देखते हैं कि key अपनी सीमा में और कितना खर्च कर सकती है, या कितना खर्च कर चुकी है। |
| अपडेट सूचना | ऐप खुलने पर और दिन में एक बार GitHub पर नया संस्करण जाँचता है और **Settings** में release page का लिंक दिखाता है। कुछ भी अपने-आप डाउनलोड या इंस्टॉल नहीं करता; यह जाँच बंद की जा सकती है। |
| प्रदाता सूची का export और import | **Export list** आपके प्रदाता और मॉडल बिना किसी API key के एक फ़ाइल में सहेजता है। **Import list** पहले जोड़े जाने वाले पते दिखाता है, फिर इस या किसी दूसरे कंप्यूटर पर उस फ़ाइल से वही जोड़ता है जो आपकी सूची में नहीं है। जो पहले से मौजूद है, वह नहीं बदलता। |
| प्रदाता presets | 36 cloud और local विकल्प। Anthropic Messages, OpenAI Chat Completions, OpenAI Responses और Gemini `generateContent` समर्थित हैं। |
| background में चलना | गेटवे ऐप के साथ शुरू हो सकता है, system tray में चल सकता है और sign-in पर खुल सकता है। |

## स्क्रीनशॉट

ऐप UI के बाकी स्क्रीनशॉट demo data दिखाते हैं। नीचे Claude Desktop और Claude Code CLI के वास्तविक रन के स्क्रीनशॉट हैं।

**Claude Code CLI: `/model` सूची और सफल उत्तर**

| Picker में gateway मॉडल | Terminal का उत्तर |
|---|---|
| ![Claude Code model picker में DeepSeek V4.1 Flash](assets/claude-code-cli-model-picker.png) | ![Model Bridge के ज़रिए DeepSeek V4.1 Flash का terminal अनुरोध पर उत्तर](assets/claude-code-cli-response.png) |

**Model Bridge का Claude Code सेटअप पेज**

![Claude Desktop Code और CLI/IDE के अलग सेटअप निर्देश](assets/claude-code-cli.png)

**Claude Desktop Code model picker**

![Claude Desktop Code में चुना गया DeepSeek V4.1 Flash gateway मॉडल](assets/claude-desktop-code-model-picker.png)

## यह कैसे काम करता है

![Claude Desktop और Claude Code अपने Anthropic Messages अनुरोध लोकल गेटवे Model Bridge को भेजते हैं, जो उन्हें OpenAI, DeepSeek, OpenRouter, Google Gemini, Z.AI और Ollama जैसे प्रदाताओं के फ़ॉर्मेट में बदलता है](assets/how-it-works.png)

1. Model Bridge में प्रदाता जोड़ें और मॉडल सक्षम करें।
2. Claude Desktop imported third-party inference config इस्तेमाल करता है। Claude Code CLI को user `settings.json` में gateway URL, local token और model discovery settings मिलती हैं।
3. गेटवे अनुरोध को सही प्रदाता तक भेजता है और उत्तर Claude को लौटाता है।

### Claude Desktop जोड़ें

Model Bridge के **Claude Desktop** पेज से configuration export करें। Claude Desktop में Developer Mode चालू करें, फिर **Developer → Configure Third-Party Inference…** खोलें, फ़ाइल import करें, बदलाव लागू करें और ऐप relaunch करें।

### Claude Code CLI जोड़ें

गेटवे शुरू करें। Model Bridge के **Claude Code** पेज में **Configure CLI and IDE** चुनें। Terminal बंद करके फिर खोलें, `claude` चलाएँ, `/model` लिखें और gateway मॉडल चुनें। मॉडल जोड़ने, हटाने या नाम बदलने के बाद CLI session restart करें।

## सत्यापन

Claude Desktop configuration को वास्तविक Windows installation पर जाँचा गया। Claude Code CLI को Windows पर **v2.1.216** में जाँचा गया: gateway मॉडल `/model` में दिखा और terminal अनुरोध का सफल उत्तर मिला। IDE extension को अलग से नहीं जाँचा गया।

## इस्तेमाल से पहले

- Third-party mode में Claude Desktop gateway के मॉडल इस्तेमाल करता है; Claude.ai subscription वाले मॉडल साथ में नहीं दिखते।
- जवाब पाने के लिए Model Bridge gateway चालू रहना चाहिए।
- Claude Code का user `settings.json` gateway token को plain text में रखता है। इस फ़ाइल को निजी रखें। Claude Code पेज का **Disconnect** बटन ये settings हटा देता है; जोड़ने से पहले फ़ाइल की एक कॉपी उसी फ़ोल्डर में सहेजी जाती है।
- मॉडल की सुविधाएँ प्रदाता पर निर्भर हैं; मॉडल जोड़ने से tools, image input या long context अपने आप नहीं मिलता।
- Anthropic-only सुविधाएँ दूसरे API प्रारूपों में उपलब्ध न हों।

## इंस्टॉल

Installer [नवीनतम release](https://github.com/vahapogut/claude-add-model/releases/latest) से डाउनलोड करें। Source से चलाने के लिए Git और Node.js 22 या नया चाहिए:

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

**प्लेटफ़ॉर्म:** Windows x64, macOS Universal और Linux x64। CI पैकेज बनाता है और उन्हें 14 दिनों तक रखता है; macOS बिल्ड unsigned और notarized नहीं है। Linux में keys सुरक्षित रखने के लिए GNOME Keyring, KWallet या compatible Secret Service चाहिए। macOS/Linux पर Claude sessions अभी manually verify नहीं हुए हैं। [अंग्रेज़ी में इंस्टॉल विवरण](README.md#installation) देखें।

## सुरक्षा

- गेटवे केवल `127.0.0.1` पर सुनता है, पोर्ट 4317 पर जब तक आप इसे **Settings** में न बदलें, और local token माँगता है।
- Status line का पता इस token के बिना उत्तर देता है, क्योंकि कंप्यूटर के दूसरे उपयोगकर्ता Claude Code के चलाए command में token पढ़ सकते थे। वह केवल मॉडल का नाम, प्रदाता और context window बताता है, और session की लागत उसे जो उसका ID जानता हो।
- प्रदाता और गेटवे keys Electron `safeStorage` से operating system के सुरक्षित keychain में encrypt होती हैं। Linux में GNOME Keyring, KWallet या compatible Secret Service ज़रूरी है; असुरक्षित fallback स्वीकार नहीं होता।
- प्रदाता की key केवल उसी प्रदाता को भेजी जाती है: जब उसके मॉडल उपयोग होते हैं, जब आप उसकी मॉडल सूची लाते हैं या उससे context window भरते हैं, और जब आप **Check balance** दबाते हैं।
- Remote providers को HTTPS चाहिए; HTTP केवल Ollama जैसी local सेवाओं के लिए है।
- Export की गई फ़ाइल में gateway token होता है। इसे सार्वजनिक न करें।

## संदर्भ

- [Claude Desktop gateway setup](https://claude.com/docs/third-party/claude-desktop/gateway)
- [Claude Code gateway compatibility guide](https://code.claude.com/docs/en/llm-gateway-protocol)
- [Claude Code model configuration](https://code.claude.com/docs/en/model-config)

## प्रोजेक्ट का समर्थन करें

Model Bridge मुफ़्त और ओपन सोर्स है। अगर इससे आपका समय या पैसा बचता है, तो आप [GitHub Sponsors](https://github.com/sponsors/vahapogut) पर इसके विकास का समर्थन कर सकते हैं, हर महीने या एक बार, अपनी चुनी हुई राशि से। रिपॉज़िटरी को स्टार देना भी मदद करता है।

## लाइसेंस

Apache-2.0; [LICENSE](LICENSE) देखें। यह स्वतंत्र परियोजना है और Anthropic से संबद्ध या समर्थित नहीं है।

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
