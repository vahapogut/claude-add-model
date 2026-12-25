<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="Anthropic logo">
</p>

<h1 align="center">Claude Desktop &amp; Claude Code CLI Custom Model Enabler</h1>

<p align="center">
  <strong>Your providers. Your models. In Claude Desktop and Claude Code CLI.</strong><br>
  A local gateway for Windows, macOS, and Linux that connects Claude's model pickers to hosted and local providers.
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#installation"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 or newer"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS, and Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="Apache License 2.0"></a>
  <a href="https://github.com/sponsors/vahapogut"><img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor on GitHub"></a>
</p>

<p align="center"><strong>English</strong> · <a href="README_zh.md">简体中文</a> · <a href="README_es.md">Español</a> · <a href="README_tr.md">Türkçe</a> · <a href="README_ru.md">Русский</a> · <a href="README_hi.md">हिन्दी</a> · <a href="README_ar.md">العربية</a></p>

<p align="center">
  <a href="#installation"><strong>Quick start</strong></a> ·
  <a href="#quick-links">Quick links</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#references">References</a> ·
  <a href="https://github.com/vahapogut/claude-add-model/issues">Report an issue</a>
</p>

---

Use your own providers and models from **Claude Desktop's and Claude Code's model pickers**. Model Bridge runs a gateway on your computer, translates Claude's requests to the API your provider speaks, and configures each client through its supported settings.

It uses Claude Desktop's official third-party inference setting and Claude Code's documented Anthropic-compatible gateway API and model discovery. Neither client is patched, repackaged, or modified.

It is the sister project of [antigravity-add-model](https://github.com/vahapogut/antigravity-add-model), which does the same job for Google Antigravity.

## Quick links

| Get started | Configure and connect | Help and project |
| --- | --- | --- |
| [Installation](#installation) | [Add a provider](#1-add-a-provider) | [Translation limits](#translation-limits) |
| [Screenshots](#screenshots) | [Connect Claude Desktop](#2-connect-claude-desktop) | [Security](#security) |
| [What you can do](#what-you-can-do) | [Connect Claude Code](#3-connect-claude-code) | [References](#references) |
| [Provider presets](#provider-presets) | [Desktop Code picker](#code-tab-in-claude-desktop) | [Report an issue](https://github.com/vahapogut/claude-add-model/issues) |

![Model manager with each provider's models and a passed connection test](assets/models.png)

## What you can do

| | |
|---|---|
| **One gateway, every provider** | A single gateway serves all enabled providers. Models from Ollama, OpenRouter, Gemini, and the rest can appear in both Claude Desktop and Claude Code. |
| **Model management** | Add models by hand, or fetch the provider's list and tick the ones you want. Each one's [context window](#context-windows) is filled in when the list gives it. Search, edit, duplicate, switch a model or a whole provider on and off, and set the name shown in the picker. |
| **Connection test** | **Test** sends one short request to the model and shows the answer or the provider's error. |
| **Per-model limits** | The Claude model it behaves like, the highest effort level, and whether a 1M-context variant is offered. An output token limit and a context window keep each request within what a smaller model accepts, and Claude Code is [told the context window](#context-windows), so it summarizes a long conversation in time. |
| **Images for models that cannot read them** | Switch off **Reads images** for a model that cannot read images, and choose one of your models under **Describe images with**. Each image sent to it is then described by that model, and the description goes in its place. With no model chosen, a note says the image was left out, so the provider does not answer with an error. |
| **Web search for your models** | Claude Code's web search runs only on Anthropic's API. Choose one of your models whose provider can search (OpenAI with the Responses format, Anthropic, Google Gemini, or OpenRouter) under **Search the web with**, and Claude Code's searches run on it, with the pages it found as links. A model whose own provider can search does its own searches. Any other model answers that no search was done, instead of answering from memory. |
| **Retries and fallbacks** | Network errors, rate limits, and server errors are retried. If a model keeps failing before it starts answering, up to three fallback models are tried in order, across providers. A model that still fails is [set aside](#when-a-model-fails) for a minute, longer if it fails again, so its fallbacks answer without waiting for it. |
| **Models for each Claude Code job** | Choose which of your models Claude Code uses for new sessions, subagents, background tasks, and when something asks for `sonnet`, `opus`, or `fable`. Requests for a model that no route answers are listed as **Not routed**. |
| **Status line for Claude Code** | A [line under Claude Code's prompt](#status-line) in the terminal says which of your models answers, how full its context window is, and what the session has cost at your prices. When a fallback answered instead, it names that model and the one that failed. Off until you switch it on. |
| **Request settings** | Extra request headers, response timeout, and retry count for each provider. |
| **Gateway port** | The gateway listens on port 4317 unless you choose another in **Settings**, for example when another program uses 4317. Claude Code's settings follow the new port at once; Claude Desktop needs its configuration exported and imported again. When the port is taken as the gateway starts, Model Bridge says so and names a free port. |
| **Provider list export and import** | **Export list** saves your providers and models to a file without any API key. **Import list** adds what is missing from such a file, on this or another computer, after showing you the addresses it would add. Nothing you already have is changed. |
| **Dashboard and requests** | Totals for requests, tokens, median duration, and errors, plus the latest 300 requests with result, duration, token counts, retries, and fallbacks. Kept in memory only. |
| **Request inspector** | Switch on **Keep contents** on the **Requests** page to read what a request contained: the client's request, the request sent to each model tried after translation, the provider's answer, and the answer the client got, with a stream put together into one message. Off by default and kept in memory only. Keys are hidden and base64 data is left out. |
| **Setup check** | One page says whether Model Bridge is **Ready**, **Partly ready**, or **Not ready**, from the gateway, key storage, each provider's key, fallback models, Claude Code's settings file, and the latest requests. Each problem has a button that opens the page where it is fixed. **Copy report** copies the result without any key, and **Test every model** sends one short request to each model. |
| **Usage and estimated cost** | Requests, errors, and input, cached, and output tokens for each day and model, kept on your computer for 365 days. Set a model's prices to see an estimated cost. Prompts and answers are never stored. |
| **Provider balance** | On the **Providers** page, **Check balance** shows the money left with OpenRouter, DeepSeek, or Moonshot (Kimi), and says when the provider will refuse requests until money is added. Nothing is asked until you press it. OpenRouter shows the account's credits only to a management key, so with an ordinary key you see what the key may still spend under its limit, or what it has spent. |
| **Runs in the background** | The gateway can start with the app, keep running in the tray, and open when you sign in. |
| **Update notice** | Checks GitHub for a newer release when the app opens and once a day, and shows a notice in **Settings** with a link to the release page. It never downloads or installs anything, and the check can be turned off. |
| **36 presets** | Hosted and local providers with the URL, format, and authentication filled in. All three stay editable. |
| **Four API formats** | Anthropic Messages, OpenAI Chat Completions, OpenAI Responses, and Google Gemini `generateContent`. |

## Screenshots

The app screenshots show demo data and are produced by `npm run e2e`, which drives the real app against simulated providers. The Claude Desktop Code picker below is a live screenshot.

| Dashboard | Provider connections |
|---|---|
| ![Request and token totals, gateway state, and the models listed in Claude Desktop](assets/dashboard.png) | ![Provider cards with API key state, base URL, and the balance checked for DeepSeek](assets/providers.png) |

| Add models from a provider | Edit a model |
|---|---|
| ![A provider's model list with each model's context window, two models selected](assets/discover-models.png) | ![Model window with alias, behavior, effort level, fallback models, and prices](assets/model-editor.png) |

| Requests | Claude Desktop setup |
|---|---|
| ![Requests with results, durations, and token counts](assets/requests.png) | ![Three setup steps and export options](assets/claude-desktop.png) |

**Describe images with**

![Models page with llava chosen under Describe images with, and DeepSeek R1 marked No images](assets/describe-images.png)

**Search the web with**

![Models page with Kimi K2 chosen under Search the web with](assets/web-search.png)

**Usage and estimated cost**

![Usage totals for each model and day, with an estimated cost for models that have prices](assets/usage.png)

**What a request contained**

![Request contents window on its Sent to provider part: the request sent to LM Studio, which answered HTTP 503 twice, then the one sent to Ollama, which answered](assets/request-inspector.png)

**A model set aside after failing**

![Models page with Llama 3.3 70B on a vLLM workstation marked Set aside until 14:44, with a Use again button, and falling back to qwen3-coder](assets/set-aside.png)

**Setup check**

![Setup check marked Partly ready: the gateway runs and 7 models can be used, OpenRouter has no API key, and the models chosen for two Claude Code jobs cannot be used](assets/setup-check.png)

**Claude Code terminal and IDE setup**

![Model Bridge's Claude Code page with separate Desktop and CLI/IDE setup instructions](assets/claude-code-cli.png)

**A model for each Claude Code job**

![Lists for new sessions, subagents, background tasks, and the sonnet, opus, and fable names, each set to one of your models or Not set](assets/claude-code-models.png)

**Each model's context window in Claude Code**

![Context windows section: three models whose size is in Claude Code's settings, five with no context window set beside a button that fills them in from the providers, and one under 100,000 tokens](assets/claude-code-context-windows.png)

**Status line for Claude Code**

![Status line section with its switch on and an example line for GLM 4.6 on OpenRouter: 38% of its 200K context in use and a cost of $0.42](assets/claude-code-status-line.png)

**Claude Desktop Code model picker**

![Claude Desktop Code tab with the DeepSeek V4.1 Flash gateway model selected](assets/claude-desktop-code-model-picker.png)

### Claude Code CLI verification

Verified on Windows with Claude Code **v2.1.216**: the gateway model appeared in `/model` and completed a terminal request.

| Gateway model in the picker | Successful terminal response |
|---|---|
| ![DeepSeek V4.1 Flash listed in Claude Code's model picker](assets/claude-code-cli-model-picker.png) | ![Claude Code sends a prompt to DeepSeek V4.1 Flash through Model Bridge and receives a response](assets/claude-code-cli-response.png) |

## How it works

![Claude Desktop and Claude Code send Anthropic Messages requests to Model Bridge, a local gateway that translates them to the format each provider speaks, such as OpenAI, DeepSeek, OpenRouter, Google Gemini, Z.AI, and Ollama](assets/how-it-works.png)

1. You add providers and models in Model Bridge. Each model gets an internal route alias, such as `qwen3-coder`.
2. Model Bridge exports a configuration file that tells Claude Desktop to use a gateway on this computer. Because Desktop validates gateway IDs, it publishes a stable opaque `claude-…` compatibility ID and maps it to your internal route.
3. Claude Desktop imports the file and shows those models in its picker. Each request goes to the gateway, which sends it to the right provider in the right format and streams the answer back.

The Code tab in Claude Desktop uses the same third-party provider configuration as Desktop Chat: import the exported file, and its `inferenceModels` list supplies the available picker entries. Desktop rejects model IDs that do not look Anthropic-related, so Model Bridge exports stable opaque `claude-…` compatibility IDs and maps them to your real provider routes. For the separate Claude Code CLI and IDE, the app writes supported gateway settings to your user `settings.json`; the CLI/IDE uses a separate Claude Code-compatible ID and maps requests back to your configured routes.

## Installation

Download the package for your system from the [latest release](https://github.com/vahapogut/claude-add-model/releases/latest). Model Bridge builds packages for Windows x64, macOS (universal for Intel and Apple Silicon), and Linux x64. The macOS build is unsigned and not notarized, so Gatekeeper may ask you to approve it on first launch; automatic launch may not work reliably until the app is signed and notarized. Linux needs a working Secret Service keyring such as GNOME Keyring or KWallet to save provider keys securely; Model Bridge refuses to save keys when Electron reports its insecure `basic_text` fallback. The `.deb` includes `libsecret-1-0`; AppImage users must install it and a keyring themselves.

Model Bridge tells you in **Settings** when a newer release is out. To update, download the new package from the release page.

To run from source, install Git and Node.js 22 or newer, then run:

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

Build packages on the matching operating system:

| Operating system | Command | Output |
|---|---|---|
| Windows x64 | `npm run package:win` | NSIS installer in `release/` |
| Windows x64 | `npm run package:portable` | Portable `.exe` in `release/` |
| macOS Intel + Apple Silicon | `npm run package:mac` | Universal `.dmg` and `.zip` in `release/` |
| Linux x64 | `npm run package:linux` | `.AppImage` and Debian/Ubuntu `.deb` in `release/` |

The [CI workflow](https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml) builds these packages on every push to `main`; versioned downloads are published on the [Releases page](https://github.com/vahapogut/claude-add-model/releases). Claude Desktop and Claude Code were manually verified on Windows; the macOS and Linux builds still need client-session verification on those systems.

## Set up

### 1. Add a provider

1. Open **Providers** and select **Add provider**. Pick a preset, or keep **Custom endpoint**.
2. Check the API format and URL, then paste the provider's API key.
3. Select **Save and fetch models**. Tick the models you want, then select **Add selected**. The context window shown beside a model is saved with it. To add a model by hand, select **Add model** on the **Models** page.
4. On the **Models** page, select **Test** on a model to confirm that the provider answers.
5. Select **Start gateway**.

Aliases must be unique across all providers, because Claude Desktop identifies a model by its alias.

To keep a copy of your providers and models, or to move them to another computer, select **Export list** on the **Providers** page. The file holds no API keys. **Import list** adds the providers and models that are missing and leaves the ones you have as they are; a model whose alias is already in use is left out. An imported provider that needs an API key is marked **API key missing**, and its models are not listed until you enter the key on its card.

To see an estimated cost on the **Usage** page, open a model with **Edit** and enter its input and output prices in USD per million tokens, as your provider lists them. The cached input price is optional; without it, cached input is counted at the input price. Model Bridge has no built-in price list.

Claude Desktop and Claude Code size their requests for the Claude model a route behaves like. For a model that accepts less, open it with **Edit** and enter its **Output token limit** and **Context window**, in tokens, as your provider lists them. The context window can also be [filled in from the provider's list](#context-windows). A request that asks for more output is lowered to the limit, and to the room the prompt leaves in the window. A prompt that leaves no room for an answer is not sent: the gateway answers with the Anthropic API's "prompt is too long" error, which Claude Code responds to by compacting the conversation. If the model has fallback models, they are tried first. The size of a prompt is estimated from its length, not counted by the provider. Claude Code is also [told the window of each model](#context-windows), from 100,000 tokens up; Claude Desktop cannot be told. A window too small for the client's own instructions and tool list cannot be used.

### 2. Connect Claude Desktop

1. In Model Bridge, open **Claude Desktop** and select **Export configuration file**.
2. In Claude Desktop, open **Help**, then **Troubleshooting**, then **Enable Developer Mode**.
3. Open **Developer**, then **Configure Third-Party Inference…**. Choose **Import configuration…**, pick the exported file, then **Apply Changes** and **Relaunch now**.

Repeat these steps only after you add, remove, or rename a model. Changes to keys, URLs, retries, and fallbacks apply at once, without a new export or a gateway restart.

The exported file looks like this:

```json
{
  "inferenceProvider": "gateway",
  "inferenceCredentialKind": "static",
  "inferenceGatewayBaseUrl": "http://127.0.0.1:4317",
  "inferenceGatewayApiKey": "<generated on your computer>",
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

`inferenceGatewayBaseUrl` holds the gateway port. After you change the port in **Settings**, export the configuration and import it again.

### 3. Connect Claude Code

#### Code tab in Claude Desktop

The Claude Desktop setup above also configures Code sessions started in Desktop. Desktop passes its third-party inference provider settings to those sessions. Open the Code tab's model picker and choose **More models**. If **Let Claude Desktop read the model list from the gateway** is off, export and import again after model changes. If it is on, restart Desktop to refresh the list.

#### Claude Code terminal and IDE

1. Start the gateway, then open **Claude Code** in Model Bridge and select **Configure CLI and IDE**. The app merges the gateway URL, local access token, model discovery settings, and your models' [context windows](#context-windows) into `~/.claude/settings.json` (or the directory in `CLAUDE_CONFIG_DIR`, when set). Before connecting, it saves a copy of the file as it was, in the same folder, named `settings.model-bridge-backup-<date>-<time>.json`.
2. Restart the terminal or IDE session. In a terminal, start Claude Code with `claude`, enter `/model`, and choose **More models**. Enabled gateway routes appear there; restart after adding, removing, or renaming a model to refresh the list.
3. To go back, select **Disconnect** on the same page and restart the session. It removes the settings Model Bridge added and leaves the rest of the file as it is.

This is Claude Code's documented gateway integration, not reverse engineering. It applies to CLI and IDE sessions, not Claude Desktop's Code tab. The gateway token is stored as plain text in Claude Code's `settings.json` and should be kept private. An existing managed model allowlist or a `modelPicker` setting that replaces built-in options can affect which models appear.

#### Which of your models does each job

On the same page, choose a model for each job Claude Code has. While Claude Code is connected, a change is written to its settings file right away; otherwise **Configure CLI and IDE** writes it. **Not set** leaves the choice to Claude Code. **Disconnect** removes the values Model Bridge wrote and keeps any you set yourself.

| Job | Claude Code setting | What it covers |
|---|---|---|
| New sessions | `ANTHROPIC_DEFAULT_MODEL` | The model a session starts on. A model you pick with `/model` is kept instead. |
| Subagents | `CLAUDE_CODE_SUBAGENT_MODEL` | Subagents Claude starts without asking for a particular model. The built-in Explore and Plan agents stay on the session's model. |
| Every subagent (the box under it) | `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` | The subagent model for every subagent, Explore, Plan, and those that ask for a model included. |
| Background tasks | `ANTHROPIC_DEFAULT_HAIKU_MODEL` | Claude Code's small background requests, and anything that asks for `haiku`. |
| `sonnet`, `opus`, `fable` | `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_FABLE_MODEL` | A subagent, an agent file, or `/model` asking for that name. |

With no model for new sessions and none picked with `/model`, Claude Code asks for a Claude model that no route answers, and the request fails. Model Bridge lists every such request in **Requests** as **Not routed**, under the ID the client asked for, so a job that still needs a model shows up there. Claude Code itself shows its own message for it, not the gateway's.

#### Context windows

Claude Code summarizes a long conversation before it no longer fits the model. For a model it does not know, it assumes a context window of 1 million tokens and warns about that when it starts. A smaller model is then sent more than it can read, and the conversation is summarized only after a request was refused.

Model Bridge writes the **Context window** you set for each model to Claude Code's settings file, where Claude Code's own [`/autocompact`](https://code.claude.com/docs/en/model-config#set-the-auto-compact-window) command keeps the size for one model. Claude Code then summarizes in time, about 33,000 tokens before the window is full, and `/context` shows the model's real size. While Claude Code is connected, a change to a model is written right away, and sessions you start afterwards use it.

The **Claude Code** page lists your models by the size Claude Code goes by:

| Listed under | What it means |
|---|---|
| In Claude Code's settings | The model's context window is written. A model with a 1M-context variant and no window of its own counts as 1 million tokens. |
| Not in Claude Code's settings yet | **Configure CLI and IDE** writes it. |
| No context window set | Claude Code assumes 1 million tokens. Select **Fill in from providers**, or select the model to enter its context window as your provider lists it. |
| Under 100,000 tokens | Claude Code takes no size this small. It summarizes when Model Bridge answers that the prompt is too long. |
| Size set by you | Claude Code's settings hold a size of your own for the model, or one for all models that is not larger, and Model Bridge leaves it. |
| Left to Claude Code | A Claude model that Claude Code knows by name, such as `claude-sonnet-5-5`, and has a size of its own for. |

**Fill in from providers** looks up the missing sizes in your providers' model lists and leaves a size you entered as it is. A model you add from a list gets its size right away. OpenRouter, Hugging Face, Google Gemini, Anthropic, Groq, Mistral, DeepSeek, Moonshot (Kimi), xAI, SambaNova, Novita AI, OpenCode, Together AI, vLLM, and llama.cpp give it in their lists. OpenAI and Ollama do not, so enter it yourself for their models. If a list gives several sizes for one model, the smallest is used. Hugging Face gives one for each provider that serves a model, and the largest size that more than half of them accept is used.

**Disconnect** removes the sizes Model Bridge wrote and keeps yours.

#### Status line

On the same page, switch on **Show Model Bridge's status line in Claude Code** to get a line like this under the prompt in the terminal:

```text
GLM 4.6 on Z.ai | 38% of 200K context | $0.42
```

| Part | What it shows |
|---|---|
| Model | The model your session runs on and its provider. When a fallback answered instead, the line names both models: `GLM 4.6 on Z.ai (GLM Air failed)`. |
| Context | How much of the model's **Context window** the latest request filled, in yellow from 70% and in red from 90%. A model with a 1M-context variant and no window of its own is measured against 1M. For any other model without a window, the line shows the tokens in use. |
| Cost | What the session's requests have cost at the prices you set, with those of its subagents, image descriptions, and web searches. `at least` before the amount means that some requests went to a model without prices. With no prices at all, the cost is left out. |

While Claude Code is connected, the switch changes its settings file right away and sessions open in a terminal show the line at once. Otherwise **Configure CLI and IDE** writes it. A status line of your own that is already in the file is kept aside, and comes back when you switch this one off or select **Disconnect**.

While the gateway is stopped, the line reads `Model Bridge does not answer. Is its gateway running?` If no line shows at all, you may not have trusted the folder yet, `disableAllHooks` may be on in Claude Code's settings, or the project may set a status line of its own. On Linux the line needs `curl`, which some distributions do not install by default.

To add something to the line, write a [status line script](https://code.claude.com/docs/en/statusline) of your own. Send the JSON Claude Code gives it to `http://127.0.0.1:4317/claude-code/status-line` and print the answer along with your part. No key is needed.

## Images for models that cannot read them

Many local and low-cost models cannot read images, and their provider answers a request with an image with an error. For such a model, open its **Edit** window and switch off **Reads images**. Then, on the **Models** page, choose one of your models that can read images under **Describe images with**.

When a request for that model holds images, Model Bridge first sends each image to the chosen model and asks it to describe the image, copying out any text such as code, error messages, and numbers. The description takes the image's place, marked as written by the chosen model. A fallback model that reads images gets the images themselves.

- The same image is described once. Descriptions of the latest 200 images are kept in memory and deleted when Model Bridge quits.
- Each description is a request of its own on the **Requests** page, marked **Describes an image for** the model, and its tokens count in **Usage**. Providers may charge for it.
- With no model chosen, or when the chosen model fails, each image is replaced by a note that says why, and the request still goes ahead. **Setup check** says when images are left out.
- A description is text. Fine detail, layout, and small print can be lost.

## Web search for your models

When the model in Claude Code uses the **WebSearch** tool, Claude Code sends the search as a separate request to the same model, with Anthropic's web search tool. Only Anthropic's API runs that tool, and it cannot be translated to other formats, so a model on another provider would answer as if it had searched without searching.

Model Bridge runs each such search with a provider's own search instead:

| Provider | Search used |
|---|---|
| OpenRouter | The `openrouter:web_search` tool |
| Google Gemini | Grounding with Google Search |
| OpenAI, with the Responses format | The `web_search` tool |
| Anthropic API | Anthropic's own web search tool |

On the **Models** page, choose which of your models searches under **Search the web with**. With a model chosen, every search runs on it. With none chosen, a model from one of these providers runs its own searches.

- The pages the provider names as its sources go back to Claude Code as search results, so Claude Code lists them as links.
- Each search is a request of its own on the **Requests** page, marked **Searches the web for** the model that asked, and its tokens count in **Usage**. Providers charge for searches on top of tokens.
- With no model chosen, a model that cannot search answers that no search was done and why, so the model in Claude Code does not answer from memory. **Setup check** names those models. A chosen model that fails, or cannot be used, gets the same kind of answer.
- While no model is chosen, searches for other Anthropic-format endpoints, such as Z.AI or MiniMax, are sent as they are. Whether they search depends on the endpoint.
- Domain limits that Claude Code sets for a search are not passed on.
- Checked with Claude Code v2.1.345 on Windows, through the gateway against simulated providers: the search reached the chosen model, Claude Code passed the pages it named to its model as links, and with no model chosen its model was told that no search was done. No real provider's search was tried.

## When a model fails

Each provider's window sets how long to wait for a response and how many times to retry. When a model still fails after its retries, its fallbacks are tried, and Model Bridge sets the model aside so the next requests do not wait for it again:

- For 1 minute, its fallbacks are tried before it. Each time it fails again after that, the time doubles, up to 15 minutes.
- Until it answers again, it gets one attempt instead of its retries. When it answers, it is tried first with its retries again.
- A model with no fallback is still tried, with one attempt, so a request is never left without a model.
- Only trouble at the provider counts: no answer, a timeout, a rate limit, or a server error. A wrong key, a refused request, or a request the client closed does not.

The **Models** page marks the model **Set aside until** the time it ends, with the error in the tag's tooltip, and **Use again** ends the time early. **Requests** notes each model that was passed over, and **Setup check** lists the models set aside. Saving, switching, or deleting a provider ends the time for its models. Times are kept in memory only, so they end when Model Bridge quits.

To always try each model in its order, switch off **Set aside a model that keeps failing** in **Settings**.

## See what a request contained

When a model answers badly or fails, switch on **Keep contents** on the **Requests** page. Each request made while it is on gets a **View** button with four parts:

| Part | What it shows |
|---|---|
| Client request | The request as Claude Desktop or Claude Code sent it. |
| Sent to provider | The request sent to each model tried, in order, after translation into the provider's format and the model's limits. A model the gateway did not send it to says why. |
| Provider answer | What each provider answered, as it came, streams included. |
| Client answer | What Model Bridge answered the client. A stream is shown as the one message it adds up to. |

Comparing them shows whether a problem comes from the client, the translation, or the provider. **Copy** copies the part on screen.

The contents of the latest 50 requests are kept, fewer when requests are large. They stay in memory and are deleted when you switch **Keep contents** off, clear the list, or quit Model Bridge. Header values that carry keys, such as `Authorization` and `X-Api-Key`, show as `[hidden]`, the provider's key is replaced wherever it appears, and base64 data such as images is left out. Prompts, files, and answers are shown as they are.

## Check your setup

When something does not answer, open **Setup check**. It runs each time the page opens and says **Ready**, **Partly ready**, or **Not ready**.

| Part | What it checks |
|---|---|
| Gateway | Whether the gateway runs and answers on `127.0.0.1` at its port, 4317 unless you changed it, and whether the system keychain can protect keys. When another program holds the port, its button opens **Settings**. |
| Providers and models | How many models clients can use, a provider that has no API key or whose saved key cannot be read on this computer, a fallback model that cannot be used, models that cannot read images while no usable model describes them, and models that cannot search the web while no model searches for them, or a chosen one that cannot search, and models [set aside](#when-a-model-fails) after failing. |
| Claude Code | Whether its settings file can be read and points at Model Bridge with the current gateway key, whether the model chosen for each job can be used, and whether the file holds the models chosen here. |
| Claude Desktop | Model Bridge cannot read Claude Desktop's settings, so it shows when the latest request from a client other than Claude Code CLI or IDE arrived. |
| Recent requests | Requests for a model no route answers, and a provider whose latest request failed. |

A problem has a button that opens the page where it is fixed, or starts the gateway. **Copy report** copies the result as text, for an issue report. **Test every model** sends one short request to each model clients can use, one after another. Providers may charge for these requests.

## Before you rely on it

- **Your Claude subscription models are not listed alongside.** In third-party mode, Claude Desktop runs on the gateway's models only. To go back, choose the Claude.ai sign-in on Claude Desktop's login screen.
- **Claude Desktop import was verified on a real Windows installation.** The exported configuration was imported successfully, and DeepSeek V4.1 Flash appeared in the Code tab's model picker.
- **Claude Code CLI was verified on Windows with v2.1.216.** The gateway model appeared in `/model` and successfully answered a terminal prompt. The IDE extension setup has not been tested separately.
- **The model choices for each Claude Code job were checked with v2.1.345 on Windows**, in `claude -p` runs through the gateway against a simulated provider: new sessions, subagents, the every-subagent box, and the `haiku`, `sonnet`, `opus`, and `fable` names each reached the chosen model. No background task ran in those runs, so that use of the background model was not seen. They were not tried with real providers.
- **The context windows were checked with v2.1.345 on Windows** through the gateway against a simulated provider. A conversation with a 128,000-token model was summarized at about 94,000 tokens and no request was refused; without the setting, one was refused first. In terminal sessions, `/context` showed each model's own window and the warning about an unknown model was gone.
- **The status line was checked with v2.1.345 on Windows**, in a terminal session through the gateway against a simulated provider: the model, its context, and the cost showed after the first answer, a fallback was named, and switching the line off and on showed in the open session.
- **macOS and Linux packages build in CI, but their Claude Desktop and Claude Code sessions have not yet been manually verified on those operating systems.**
- **Context windows from model lists were checked against the public lists of OpenRouter, Hugging Face, Novita AI, SambaNova, and OpenCode.** The other lists need a key, so those follow the provider's documentation or source code and were tested with simulated lists only.
- **The balance check follows each provider's documentation and was tested against simulated providers only.** SiliconFlow is not offered, because it retired the endpoint that reported its balance on 2026-08-14.
- **The gateway must be running** for Claude Desktop to answer. Turn on **Start the gateway when Model Bridge opens** and **Keep running in the tray** if you use it daily.
- **A model is only as capable as its provider.** Listing a model does not give it tool use, image input, reasoning, or a long context window. If it accepts fewer output tokens or a shorter prompt than the Claude model it behaves like, set its output token limit and context window. For a model that cannot read images, see [Images for models that cannot read them](#images-for-models-that-cannot-read-them).

## Translation limits

- Anthropic-only features have no equivalent in other formats: prompt-cache markers, server-side tools, and some media blocks are dropped. Use the Anthropic Messages format when they must pass through unchanged. Claude Code's web search is handled on its own: see [Web search for your models](#web-search-for-your-models).
- Loading tool definitions on demand works only with Anthropic's endpoints, so the export turns it off and every tool definition is sent up front.
- Reasoning output from OpenAI-format and Gemini providers is shown as thinking only when Claude Desktop asks for thinking.
- Token counts before a request are exact for the Anthropic format and estimated for the others. Counts after a request come from the provider when it reports them.
- Gemini thought signatures are kept in memory. A tool call that started before a gateway restart loses its signature.
- A fallback model takes over only before the first model starts answering. A stream that breaks midway is not restarted.
- Cost on the **Usage** page and in the status line is an estimate. It uses the prices you entered and the token counts the provider reported, prices cache writes as normal input, and covers only requests made after the prices were set. Your provider's invoice is the reference.

## Provider presets

OpenAI, Anthropic, Google Gemini, OpenRouter, Cloudflare Workers AI, Together AI, Hugging Face Inference Providers, SambaNova, SiliconFlow, Novita AI, Alibaba Cloud Model Studio, DeepSeek, Moonshot / Kimi, Fireworks AI, Groq, Mistral, Codestral, Cerebras, NVIDIA NIM, MiniMax, OpenCode, OpenCode Zen, OpenCode Go, Z.AI, xAI, Ollama, LM Studio, llama.cpp, vLLM, LocalAI, TabbyAPI, Text Generation WebUI, LiteLLM, Aphrodite, any Anthropic-compatible endpoint, and any custom endpoint.

A preset is a starting point, not an allowlist. Any server that speaks one of the four formats works.

## Security

- The gateway listens on `127.0.0.1` only, on port 4317 unless you change it in **Settings**, and rejects requests without the key generated on your computer.
- The status line's address is an exception and answers without the key, because other users of the computer could read a key in the command Claude Code runs. A program on your computer can learn from it whether you have a model with a given ID, that model's name, provider, and context window, and what a session has cost if it knows the session's ID. The address changes nothing and keeps nothing it is sent.
- Provider API keys and the gateway key are encrypted at rest with the operating system's secure keychain through Electron `safeStorage`. On Linux, a GNOME Keyring, KWallet, or compatible Secret Service must be available; insecure fallback storage is rejected. Provider keys are sent only to their configured provider: when its models are used, when you fetch its model list or fill in context windows from it, and when you press **Check balance**. The window never receives saved keys.
- Remote providers must use HTTPS. Plain HTTP is accepted only for servers on your computer, such as Ollama.
- Extra request headers are saved unencrypted, so keep keys in the API key field.
- The exported Claude Desktop configuration file contains the gateway key. Keep it private.
- An exported provider list holds provider names, API URLs, models, and settings, but no API keys. Extra request headers whose names suggest a credential, such as `Authorization` or `X-Api-Key`, are left out as well. Before a list is imported, Model Bridge shows the API URLs it would add. Requests for those models, and any key you enter for them, go to those addresses, so import only a file you trust.
- The Claude Code CLI/IDE user settings file contains the gateway key in plain text while connected. Keep it private. **Disconnect** removes the key from that file.
- With **Keep contents** on (it is off by default), the **Requests** page keeps the latest requests' prompts, files, and answers in memory until you switch it off, clear the list, or quit Model Bridge. They are never written to disk, and header values that carry keys are hidden.
- With a model chosen under **Describe images with**, images sent to a model that cannot read them also go to the chosen model's provider. Descriptions are kept in memory only.
- The words Claude Code searches for go to the provider of the model that runs the search, which searches with its own search service.
- **Copy report** on the **Setup check** page replaces provider keys and the gateway key with `[redacted]`, and your home folder with `~`. The report still names your providers and models and quotes the latest error messages, so read it before you post it.
- Usage totals are saved unencrypted in `usage.json` in the app's data folder. They hold dates, provider and model names, counts, and estimated cost, never prompts or answers. The IDs of the 200 latest Claude Code sessions are kept there with the cost of each, for the status line. **Clear history** on the **Usage** page empties the file.
- With **Check for a new version automatically** on (the default), Model Bridge asks GitHub's API for the latest release when it opens and once a day. The request carries no version, identifier, or data about your providers and usage; GitHub sees your IP address, as with any request. Nothing is downloaded or installed, and the link in the notice only ever opens this project's release pages. Turn the check off in **Settings**.
- The window loads no remote content and has no network access of its own.

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Builds and opens the app. |
| `npm run smoke` | Runs the gateway checks against simulated providers: routing, translation, streaming, retries, fallbacks, errors, and more. |
| `npm run e2e` | Opens the real app with a throwaway data folder, runs its checks through the window, and regenerates the screenshots in `assets/`. Your saved providers and keys are not read. |
| `npm run icon` | Regenerates `build/icon.png`. |

```
src/config.ts      shared types and defaults
src/providers.ts   provider presets
src/translate.ts   Anthropic Messages to and from the other formats
src/gateway.ts     the local gateway: routing, retries, fallbacks, activity
src/main/          Electron main process: storage, tray, export
src/renderer/      the window
```

## References

- [Claude Desktop gateway setup](https://claude.com/docs/third-party/claude-desktop/gateway)
- [Claude Desktop configuration reference](https://claude.com/docs/third-party/claude-desktop/configuration)
- [Claude Desktop provider settings for Code sessions](https://support.claude.com/en/articles/18466061-move-claude-code-cli-users)
- [Claude Desktop model picker configuration](https://support.claude.com/en/articles/18466097-plan-for-restricted-models-and-access-programs)
- [Claude Code gateway compatibility guide](https://code.claude.com/docs/en/llm-gateway-protocol)
- [Claude Code model configuration](https://code.claude.com/docs/en/model-config)
- [Claude Code status line](https://code.claude.com/docs/en/statusline)
- [OpenAI Chat Completions API](https://platform.openai.com/docs/api-reference/chat/create)
- [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)
- [Gemini content generation API](https://ai.google.dev/api/generate-content)

## Support the project

Model Bridge is free and open source. If it saves you time or money, you can support its development on [GitHub Sponsors](https://github.com/sponsors/vahapogut), monthly or once, with any amount you choose. A star on the repository helps too.

## License

Apache-2.0. See [LICENSE](LICENSE).

This is an independent project. It is not affiliated with or endorsed by Anthropic. Claude is a trademark of Anthropic.

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
