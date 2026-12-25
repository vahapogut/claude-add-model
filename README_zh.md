<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="Anthropic 标志">
</p>

<h1 align="center">Claude Desktop 与 Claude Code CLI 自定义模型启用器</h1>

<p align="center">
  <strong>使用你自己的服务商和模型，在 Claude Desktop 与 Claude Code CLI 中工作。</strong><br>
  适用于 Windows、macOS 和 Linux 的跨平台应用，通过本地网关连接云端和本地 AI 模型。
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#安装"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 或更高版本"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS, Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="Apache 2.0 许可证"></a>
  <a href="https://github.com/sponsors/vahapogut"><img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="在 GitHub 上赞助"></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong> · <a href="README_es.md">Español</a> · <a href="README_tr.md">Türkçe</a> · <a href="README_ru.md">Русский</a> · <a href="README_hi.md">हिन्दी</a> · <a href="README_ar.md">العربية</a></p>

<p align="center">
  <a href="#安装">快速开始</a> · <a href="#功能">功能</a> · <a href="#截图">截图</a> · <a href="#参考资料">参考资料</a> · <a href="https://github.com/vahapogut/claude-add-model/issues">反馈问题</a>
</p>

---

Model Bridge 在本机运行网关，将 Claude 请求转换为服务商使用的 API 格式，并通过客户端支持的配置连接 Claude Desktop 和 Claude Code CLI。它使用 Claude Desktop 的第三方推理配置，以及 Claude Code 文档化的 Anthropic 兼容网关和模型发现协议。客户端程序不会被修改或重新打包。

这是一个独立项目，与 Anthropic 无隶属关系，也未获其认可。Claude 是 Anthropic 的商标。

## 功能

| 功能 | 说明 |
|---|---|
| 统一本地网关 | 一个网关连接所有已启用的服务商和模型。 |
| 模型管理 | 手动添加或发现模型；搜索、编辑、复制，并启用或停用模型和服务商。如果服务商的模型列表提供上下文窗口大小，会自动填入；对于已添加的模型，可在 **Claude Code** 页面点击 **Fill in from providers** 填入。 |
| 连接测试 | 向模型发送简短请求，查看回答或服务商错误。 |
| 模型选项 | 设置模型别名、Claude 行为、最高 effort 以及是否提供 1M 上下文选项。还可设置输出 token 上限和上下文窗口，使每个请求不超过较小模型的承受范围。每个模型的上下文窗口（100,000 token 及以上）也会告知 Claude Code，使其及时总结较长的对话。 |
| 为不能读图的模型处理图片 | 对不能读图的模型关闭 **Reads images**，并在 **Describe images with** 中选择你的一个模型。发给它的每张图片都会先由该模型描述，描述代替图片发送。未选择模型时，会用一条说明图片已省略的提示代替图片，而不是让提供商报错。 |
| 为你的模型提供网页搜索 | Claude Code 的网页搜索只能在 Anthropic 的 API 上运行。在 **Search the web with** 中选择一个提供商能搜索的模型（使用 Responses 格式的 OpenAI、Anthropic、Google Gemini 或 OpenRouter），Claude Code 的搜索就会由它完成，找到的页面以链接形式返回。提供商本身能搜索的模型会自己搜索。其他模型会说明没有进行搜索，而不是凭记忆回答。 |
| 重试与备用模型 | 网络、限流和服务器错误可重试；主模型开始回答前失败时，可按顺序尝试最多三个备用模型。重试后仍失败的模型会被搁置一分钟，再次失败则时间更长，期间备用模型直接回答，不再等它。**Use again** 可提前结束，也可在 **Settings** 中关闭。 |
| Claude Code 各项任务的模型 | 选择 Claude Code 在新会话、子代理、后台任务以及请求 `sonnet`、`opus` 或 `fable` 时使用你的哪个模型。没有任何路由能处理的模型请求会在 **Requests** 中显示为 **Not routed**。 |
| Claude Code 状态行 | 在终端中，Claude Code 输入框下方的一行会显示：由你的哪个模型回答、其上下文窗口已用多少，以及按你填写的价格计算的会话费用。如果由备用模型回答，会同时显示该模型和失败的模型。默认关闭，可在 **Claude Code** 页面开启。 |
| 网关端口 | 网关默认监听 4317 端口，可在 **Settings** 中改为其他端口，例如 4317 已被其他程序占用时。Claude Code 的设置会立即改用新端口；Claude Desktop 需要重新导出并导入配置。网关启动时若端口被占用，Model Bridge 会说明并给出一个空闲端口。 |
| 仪表板 | 查看请求、token、耗时和错误；最近 300 条请求仅保存在内存中。 |
| 请求查看器 | 在 **Requests** 页面打开 **Keep contents**，即可查看请求的内容：客户端发出的请求、翻译后发给每个尝试过的模型的请求、提供商的回答，以及客户端收到的回答（流式回答合并为一条消息）。默认关闭，仅保存在内存中。密钥会被隐藏，base64 数据会被省略。 |
| 设置检查 | 一个页面显示 Model Bridge 是 **Ready**、**Partly ready** 还是 **Not ready**，检查网关、密钥存储、每个提供商的密钥、备用模型、Claude Code 设置文件和最近的请求。每个问题旁都有按钮，可打开修复它的页面。**Copy report** 复制不含任何密钥的结果，**Test every model** 向每个模型发送一条简短请求。 |
| 用量与预估费用 | 按天和模型统计请求、错误和 token，在本机保存 365 天。为模型填写价格后会显示预估费用。不会保存提示词或回复内容。 |
| 服务商余额 | 在 **Providers** 页面点击 **Check balance**，可查看 OpenRouter、DeepSeek 或 Moonshot（Kimi）账户的剩余金额；如果余额不足、服务商在充值前会拒绝请求，也会提示。只有点击按钮时才会查询。OpenRouter 只向管理密钥（management key）显示账户额度，因此使用普通密钥时，显示的是该密钥在限额内还能花费的金额，或已花费的金额。 |
| 更新提醒 | 应用启动时以及此后每天一次向 GitHub 查询是否有新版本，并在 **Settings** 中显示指向发布页面的链接。不会自动下载或安装任何内容，可以关闭此检查。 |
| 导出和导入服务商列表 | **Export list** 将服务商和模型保存到文件中，不包含任何 API 密钥。**Import list** 会先显示将要添加的地址，然后在本机或另一台电脑上添加该文件中你还没有的内容。已有的内容不会被更改。 |
| 提供商预设 | 36 个云端和本地预设，支持 Anthropic Messages、OpenAI Chat Completions、OpenAI Responses 和 Gemini `generateContent`。 |
| 后台运行 | 网关可随应用启动、留在系统托盘中，并在用户登录时启动。 |

## 截图

应用界面截图使用模拟数据。下面的 Claude Desktop 与 Claude Code CLI 截图来自实际运行。

**Claude Code CLI：模型选择器和成功回复**

| `/model` 中的网关模型 | 终端中的成功回复 |
|---|---|
| ![Claude Code 选择器中显示 DeepSeek V4.1 Flash](assets/claude-code-cli-model-picker.png) | ![DeepSeek V4.1 Flash 通过 Model Bridge 回复终端请求](assets/claude-code-cli-response.png) |

**Model Bridge 中的 Claude Code 设置**

![分别配置 Claude Desktop Code 与 CLI/IDE 的 Model Bridge 页面](assets/claude-code-cli.png)

**Claude Desktop Code 模型选择器**

![Claude Desktop Code 中选中的 DeepSeek V4.1 Flash 网关模型](assets/claude-desktop-code-model-picker.png)

## 工作原理

![Claude Desktop 和 Claude Code 将 Anthropic Messages 请求发送到本地网关 Model Bridge，由它转换为各服务商的格式，例如 OpenAI、DeepSeek、OpenRouter、Google Gemini、Z.AI 和 Ollama](assets/how-it-works.png)

1. 在 Model Bridge 中添加服务商和启用的模型。
2. Claude Desktop 使用导出的第三方推理配置；Claude Code CLI 使用写入用户 `settings.json` 的网关 URL、访问令牌和模型发现设置。
3. 网关将请求转发到相应服务商，并把响应返回给 Claude。

### 连接 Claude Desktop

在 Model Bridge 的 **Claude Desktop** 页面导出配置。在 Claude Desktop 中启用 Developer Mode，然后打开 **Developer → Configure Third-Party Inference…**，导入文件并应用更改、重新启动。

### 连接 Claude Code CLI

启动网关，在 Model Bridge 的 **Claude Code** 页面点击 **Configure CLI and IDE**。关闭并重新打开终端，运行 `claude`，输入 `/model`，然后选择网关模型。添加、删除或重命名模型后，重新启动 CLI 会话以刷新列表。

## 已验证

Claude Desktop 配置已在真实 Windows 安装中验证。Claude Code CLI 已在 Windows 的 **v2.1.216** 中验证：网关模型出现在 `/model` 中，并成功回答终端请求。IDE 扩展尚未单独验证。

## 使用前须知

- Claude Desktop 的第三方模式使用网关模型，不会同时列出 Claude.ai 订阅模型。
- Claude Desktop 和 CLI 请求都需要 Model Bridge 网关运行。
- Claude Code 的用户 `settings.json` 会以明文保存网关令牌，请妥善保护该文件。Claude Code 页面的 **Disconnect** 按钮会移除这些设置；连接前会在同一文件夹中保存该文件的副本。
- 模型功能取决于服务商；添加模型不会自动提供工具、图像输入或长上下文能力。
- Anthropic 专有功能在其他 API 格式中可能无法传递。

## 安装

可从[最新发布版本](https://github.com/vahapogut/claude-add-model/releases/latest)下载安装程序。如需从源码运行，需要 Git 和 Node.js 22 或更高版本：

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

**支持平台：** Windows x64、macOS Universal 和 Linux x64。CI 会构建安装包并保留 14 天；macOS 安装包尚未签名或公证。Linux 需要 GNOME Keyring、KWallet 或兼容的 Secret Service 才能安全保存密钥。macOS/Linux 上的 Claude 实际会话尚未手动验证。详见[英文安装说明](README.md#installation)。

## 安全

- 网关只监听 `127.0.0.1`（默认端口 4317，可在 **Settings** 中更改），并要求本机生成的访问令牌。
- 状态行的地址无需该令牌即可访问，因为电脑上的其他用户可能会从 Claude Code 运行的命令中读到令牌。它只返回模型的名称、服务商和上下文窗口，以及会话的费用（需要知道会话 ID）。
- 服务商密钥和网关密钥通过 Electron `safeStorage` 使用操作系统的安全密钥库加密。Linux 需要 GNOME Keyring、KWallet 或兼容的 Secret Service；不安全的后备存储会被拒绝。
- 服务商密钥只会发送给对应的服务商：在使用其模型时、获取其模型列表或从中填入上下文窗口时，以及点击 **Check balance** 时。
- 远程服务商必须使用 HTTPS；本机 Ollama 等服务可使用 HTTP。
- 导出的配置包含网关密钥。不要公开分享。

## 参考资料

- [Claude Desktop 网关设置](https://claude.com/docs/third-party/claude-desktop/gateway)
- [Claude Code 网关兼容指南](https://code.claude.com/docs/en/llm-gateway-protocol)
- [Claude Code 模型配置](https://code.claude.com/docs/en/model-config)

## 支持本项目

Model Bridge 免费且开源。如果它为你节省了时间或费用，可以通过 [GitHub Sponsors](https://github.com/sponsors/vahapogut) 支持开发，按月或一次性均可，金额自选。给仓库点个 Star 也是很大的支持。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。本项目与 Anthropic 无隶属关系，也未获其认可。

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
