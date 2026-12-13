<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="Логотип Anthropic">
</p>

<h1 align="center">Пользовательские модели для Claude Desktop и Claude Code CLI</h1>

<p align="center">
  <strong>Используйте собственных провайдеров и модели в Claude Desktop и Claude Code CLI.</strong><br>
  Кроссплатформенное приложение для Windows, macOS и Linux, подключающее локальные и облачные модели через локальный шлюз.
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#установка"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 или новее"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS, Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="Лицензия Apache 2.0"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README_zh.md">简体中文</a> · <a href="README_es.md">Español</a> · <a href="README_tr.md">Türkçe</a> · <strong>Русский</strong> · <a href="README_hi.md">हिन्दी</a> · <a href="README_ar.md">العربية</a></p>

<p align="center">
  <a href="#установка">Быстрый старт</a> · <a href="#возможности">Возможности</a> · <a href="#скриншоты">Скриншоты</a> · <a href="#ссылки">Ссылки</a> · <a href="https://github.com/vahapogut/claude-add-model/issues">Сообщить о проблеме</a>
</p>

---

Model Bridge запускает шлюз на вашем компьютере, преобразует запросы Claude в формат API провайдера и подключает Claude Desktop и Claude Code CLI через поддерживаемые ими настройки. Приложение использует официальную настройку стороннего inference в Claude Desktop и документированный протокол Anthropic-совместимого шлюза и обнаружения моделей в Claude Code. Клиенты не патчатся и не перепаковываются.

Это независимый проект, не связанный с Anthropic и не одобренный компанией. Claude — товарный знак Anthropic.

## Возможности

| Возможность | Описание |
|---|---|
| Единый локальный шлюз | Подключает все включённые модели и провайдеры. |
| Управление моделями | Добавляйте модели вручную или находите их через провайдера; ищите, редактируйте, копируйте и включайте или отключайте модели и провайдеры. |
| Проверка соединения | Отправляет короткий запрос и показывает ответ или ошибку провайдера. |
| Параметры модели | Настройте псевдоним, поведение Claude, максимальный уровень усилий и вариант контекста 1 млн токенов. Лимит выходных токенов и размер контекстного окна удерживают каждый запрос в пределах того, что принимает модель поменьше. |
| Повторные попытки и резервные модели | Повторяет сетевые ошибки, ограничения частоты и ошибки сервера; до начала ответа может последовательно попробовать до трёх резервных моделей. |
| Модели для задач Claude Code | Выберите, какую из ваших моделей Claude Code использует для новых сессий, субагентов, фоновых задач и запросов `sonnet`, `opus` или `fable`. Запросы к модели, которую не обслуживает ни один маршрут, отмечаются в **Requests** как **Not routed**. |
| Панель запросов | Показывает запросы, токены, длительность и ошибки; последние 300 запросов хранятся только в памяти. |
| Просмотр запросов | Включите **Keep contents** на странице **Requests**, чтобы увидеть содержимое запроса: запрос клиента, запрос к каждой опробованной модели после перевода, ответ провайдера и ответ, полученный клиентом (поток собирается в одно сообщение). По умолчанию выключено, хранится только в памяти. Ключи скрываются, данные base64 опускаются. |
| Использование и оценка стоимости | Итоги по дням и моделям (запросы, ошибки, токены) хранятся на вашем компьютере 365 дней. Если указать цены модели, показывается оценка стоимости. Запросы и ответы не сохраняются. |
| Уведомление об обновлении | При запуске и раз в день проверяет на GitHub, вышла ли новая версия, и показывает в **Settings** ссылку на страницу релиза. Ничего не скачивает и не устанавливает; проверку можно отключить. |
| Экспорт и импорт списка провайдеров | **Export list** сохраняет провайдеров и модели в файл без API-ключей. **Import list** добавляет из такого файла то, чего не хватает, на этом или другом компьютере, сначала показав адреса, которые будут добавлены. Уже имеющееся не изменяется. |
| Предустановки провайдеров | 36 локальных и облачных вариантов. Поддерживаются Anthropic Messages, OpenAI Chat Completions, OpenAI Responses и Gemini `generateContent`. |
| Работа в фоне | Шлюз запускается вместе с приложением, может оставаться в системном трее и стартовать при входе в систему. |

## Скриншоты

Снимки интерфейса приложения содержат демонстрационные данные. Снимки Claude Desktop и Claude Code CLI сделаны при реальной работе.

**Claude Code CLI: модель в списке и успешный ответ**

| Модель шлюза в `/model` | Ответ в терминале |
|---|---|
| ![DeepSeek V4.1 Flash отображается в выборе моделей Claude Code](assets/claude-code-cli-model-picker.png) | ![DeepSeek V4.1 Flash отвечает на запрос из терминала через Model Bridge](assets/claude-code-cli-response.png) |

**Настройки Claude Code в Model Bridge**

![Страница Model Bridge с отдельными настройками для Claude Desktop Code и CLI/IDE](assets/claude-code-cli.png)

**Выбор модели в Claude Desktop Code**

![Модель DeepSeek V4.1 Flash выбрана во вкладке Code Claude Desktop](assets/claude-desktop-code-model-picker.png)

## Как это работает

1. Добавьте провайдеров и включённые модели в Model Bridge.
2. Claude Desktop использует импортированный файл стороннего inference. Claude Code CLI использует URL шлюза, локальный токен и настройки обнаружения моделей из пользовательского `settings.json`.
3. Шлюз отправляет запрос нужному провайдеру и возвращает ответ Claude.

### Подключение Claude Desktop

На странице **Claude Desktop** в Model Bridge экспортируйте файл конфигурации. В Claude Desktop включите Developer Mode, откройте **Developer → Configure Third-Party Inference…**, импортируйте файл, примените изменения и перезапустите приложение.

### Подключение Claude Code CLI

Запустите шлюз и на странице **Claude Code** в Model Bridge нажмите **Configure CLI and IDE**. Закройте и заново откройте терминал, запустите `claude`, введите `/model` и выберите модель шлюза. После добавления, удаления или переименования модели перезапустите CLI-сессию.

## Проверка

Настройка Claude Desktop проверена на реальной установке Windows. Claude Code CLI проверен в Windows с версией **v2.1.216**: модель шлюза появилась в `/model` и успешно ответила на запрос из терминала. Поддержка IDE-расширения отдельно не проверялась.

## Перед использованием

- В режиме стороннего провайдера Claude Desktop показывает модели шлюза, а не модели подписки Claude.ai.
- Для ответов Claude Desktop и CLI шлюз Model Bridge должен работать.
- Токен шлюза хранится в пользовательском `settings.json` Claude Code в открытом виде. Не публикуйте этот файл. Кнопка **Disconnect** на странице Claude Code удаляет эти настройки; перед подключением копия файла сохраняется в той же папке.
- Возможности модели зависят от провайдера; добавление модели само по себе не добавляет инструменты, ввод изображений или длинный контекст.
- Некоторые функции только Anthropic не поддерживаются другими форматами API.

## Установка

Установщик можно скачать на странице [последнего релиза](https://github.com/vahapogut/claude-add-model/releases/latest). Для запуска из исходного кода нужны Git и Node.js 22 или новее:

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

**Платформы:** Windows x64, macOS Universal и Linux x64. CI собирает пакеты и хранит их 14 дней; сборка macOS не подписана и не нотариально заверена. Для безопасного хранения ключей в Linux нужен GNOME Keyring, KWallet или совместимый Secret Service. Сеансы Claude в macOS/Linux ещё не проверялись вручную. Подробнее: [инструкция по установке на английском](README.md#installation).

## Безопасность

- Шлюз слушает только `127.0.0.1:4317` и требует локальный токен.
- Ключи провайдеров и шлюза шифруются системным защищённым хранилищем через Electron `safeStorage`. В Linux нужен GNOME Keyring, KWallet или совместимый Secret Service; небезопасный резервный режим отклоняется.
- Удалённые провайдеры должны использовать HTTPS; HTTP разрешён только для локальных сервисов, например Ollama.
- Экспортированный файл содержит токен шлюза. Не публикуйте его.

## Ссылки

- [Настройка шлюза Claude Desktop](https://claude.com/docs/third-party/claude-desktop/gateway)
- [Руководство по совместимости шлюза Claude Code](https://code.claude.com/docs/en/llm-gateway-protocol)
- [Настройка моделей Claude Code](https://code.claude.com/docs/en/model-config)

## Лицензия

Apache-2.0, см. [LICENSE](LICENSE). Проект независимый и не связан с Anthropic и не одобрен компанией.

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
