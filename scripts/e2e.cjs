// End-to-end run of the real app: its own data directory, demo providers, fake model servers on loopback.
// Checks the window -> preload -> main -> gateway wiring and saves the README screenshots to assets/.
// Usage: npm run e2e   (your saved providers and keys are never read or shown)
const { app, BrowserWindow, dialog, safeStorage, shell } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

// Number fields follow the system language; the README pictures use English.
app.commandLine.appendSwitch("lang", "en-US");
// Windows stops drawing a window it thinks is hidden, as when the screen sleeps or another window covers it, and a page loaded then cannot be captured.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
const root = path.join(__dirname, "..");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "model-bridge-e2e-"));
process.env.MODEL_BRIDGE_USER_DATA = dataDir;
// The app writes Claude Code's settings here, never to the real file of whoever runs this.
const claudeCodeSettings = path.join(dataDir, "claude-code", "settings.json");
process.env.CLAUDE_CONFIG_DIR = path.dirname(claudeCodeSettings);
const codeSettings = () => JSON.parse(fs.readFileSync(claudeCodeSettings, "utf8"));
const appSettings = () => JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8"));
// As an earlier run would have left it: Claude Code is connected, with the context window of a model that is gone since.
const connectedBefore = { theme: "dark", env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:4317" } };
fs.mkdirSync(path.dirname(claudeCodeSettings), { recursive: true });
fs.writeFileSync(claudeCodeSettings, JSON.stringify({ ...connectedBefore, modelSettings: { "old-model": { autoCompactWindow: 200000 }, "claude-code/old-model": { autoCompactWindow: 200000 } } }));
fs.writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ claudeCodeWindows: { "old-model": 200000, "claude-code/old-model": 200000 } }));
// Usage totals from six earlier days, as an earlier run of the app would have saved them.
const usageFile = path.join(dataDir, "usage.json");
const dayKey = (daysAgo) => { const date = new Date(); date.setDate(date.getDate() - daysAgo); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
const earlierUsage = [6, 5, 4, 3, 2, 1].flatMap((ago) => [
  { day: dayKey(ago), provider: "OpenRouter", model: "kimi-k2", requests: 30 + ago * 9, errors: ago % 3, inputTokens: 410000 + ago * 52000, cacheReadTokens: 1900000 + ago * 240000, cacheWriteTokens: 0, outputTokens: 61000 + ago * 7000, cost: 0.9 + ago * 0.14 },
  { day: dayKey(ago), provider: "Google Gemini", model: "gemini-pro", requests: 12 + ago * 4, errors: 0, inputTokens: 220000 + ago * 31000, cacheReadTokens: 640000 + ago * 90000, cacheWriteTokens: 0, outputTokens: 38000 + ago * 5000, cost: 1.1 + ago * 0.21 }
]);
fs.writeFileSync(usageFile, JSON.stringify({ version: 1, rows: earlierUsage }));
// Windows keeps the profile directory locked until the process is gone, so removal is best effort:
// whatever a run leaves behind is removed at the start of the next one.
const removeQuietly = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }); } catch { /* still locked */ } };
for (const name of fs.readdirSync(os.tmpdir())) if (name.startsWith("model-bridge-e2e-") && path.join(os.tmpdir(), name) !== dataDir) removeQuietly(path.join(os.tmpdir(), name));
process.on("exit", () => removeQuietly(dataDir));

const UP = 43995, GATEWAY = 4317;
// The app asks the fake server below for the latest release, and no link opens in a real browser.
const appVersion = require(path.join(root, "package.json")).version;
const release = { status: 200, tag: `v${appVersion}`, hits: 0 };
// The fake server answers like DeepSeek's balance API for the DeepSeek provider added in the balance checks.
const bankAnswer = { status: 200, body: {} };
const balanceRequests = [];
process.env.MODEL_BRIDGE_UPDATE_URL = `http://127.0.0.1:${UP}/releases/latest`;
const opened = [];
const openLink = async (url) => { opened.push(url); };
shell.openExternal = openLink;
const failures = [];
const check = async (name, fn) => { try { await fn(); console.log(`  ok  ${name}`); } catch (error) { failures.push(name); console.error(`FAIL  ${name}\n      ${error.message}`); } };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- fake model servers ----------
const received = [];
/** Requests for a provider's model list. */
const listRequests = [];
/** Part of OpenRouter's list: a model's name, its context window, and the smaller one of the provider that serves most of its requests, if it differs. */
const openRouterList = [
  ["deepseek/deepseek-v4.1-flash", 1048576], ["google/gemma-4-31b-it", 262144], ["meta-llama/llama-3.3-70b-instruct", 131072], ["minimax/minimax-m3", 1048576, 524288],
  ["moonshotai/kimi-k2", 262144], ["openai/gpt-oss-120b", 131072], ["qwen/qwen3.8-27b", 1024000, 262144], ["z-ai/glm-4.6", 202752], ["z-ai/glm-5.3", 1048576]
];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", async () => {
    const body = raw ? JSON.parse(raw) : {};
    const json = (status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
    if (req.url === "/releases/latest") { release.hits++; return release.status === 200 ? json(200, { tag_name: release.tag, html_url: `https://github.com/vahapogut/claude-add-model/releases/tag/${release.tag}` }) : json(release.status, { message: "Server Error" }); }
    if (req.url === "/user/balance") { balanceRequests.push({ method: req.method, url: req.url, authorization: req.headers.authorization }); return json(bankAnswer.status, bankAnswer.body); }
    // Like OpenRouter for an ordinary key: the account's credits are refused, the key's own spending is not.
    if (req.url === "/api/v1/credits") { balanceRequests.push({ method: req.method, url: req.url, authorization: req.headers.authorization }); return json(403, { error: { code: 403, message: "Management key required" } }); }
    if (req.url === "/api/v1/key") { balanceRequests.push({ method: req.method, url: req.url, authorization: req.headers.authorization }); return json(200, { data: { label: "sk-or-v1-dem...key", limit: null, limit_remaining: null, usage: 25.5 } }); }
    if (req.method === "POST") received.push(body);
    if (req.method === "GET") listRequests.push({ url: req.url, authorization: req.headers.authorization });
    if (req.url === "/openrouter/v1/models") return json(200, { data: openRouterList.map(([id, size, served = size]) => ({ id, context_length: size, top_provider: { context_length: served } })) });
    // Like a server that is not running: the connection closes without an answer.
    if (req.url === "/lm/v1/models") return req.socket.destroy();
    if (req.method === "GET") return json(200, { data: ["qwen3-coder:30b", "deepseek-r1:32b", "llava:13b", "gemma3:27b", "codestral:22b", "llama3.3:70b", "mistral-small3.2:24b", "phi4:14b"].map((id) => ({ id })) });
    await wait(180 + Math.floor(Math.random() * 520));
    if (body.model === "phi4-mini") return json(404, { error: { message: "model 'phi4-mini' not found, try pulling it first" } });
    if (req.url.startsWith("/lm/")) return json(503, { error: { message: "Model is still loading." } });
    // An overloaded server on the local network.
    if (req.url.startsWith("/vllm/") && body.model === "llama-3.3-70b") return json(503, { error: { message: "Overloaded right now." } });
    // Searches like OpenRouter does when its search tool is sent.
    if (req.url.startsWith("/search/")) return json(200, { choices: [{ message: { content: "Model Bridge 0.3 came out this week.", annotations: [{ type: "url_citation", url_citation: { url: "https://example.com/model-bridge", title: "Model Bridge" } }] }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 40 } });
    if (!body.stream) return json(200, { choices: [{ message: { content: "ready" }, finish_reason: "stop" }], usage: { prompt_tokens: 18, completion_tokens: 2 } });
    res.writeHead(200, { "content-type": "text/event-stream" });
    const words = "The gateway translated this request and streamed the answer back.".split(" ");
    for (const word of words) { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `${word} ` } }] })}\n\n`); await wait(25); }
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 9000 + Math.floor(Math.random() * 30000), completion_tokens: 200 + Math.floor(Math.random() * 1800) } })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
});

// ---------- demo providers (keys are placeholders; only the loopback servers are ever called) ----------
const model = (alias, upstream, extra = {}) => ({ desktopModelId: alias, upstreamModelId: upstream, behavesAs: "claude-sonnet-5", enabled: true, ...extra });
const demo = [
  { label: "Ollama", providerPreset: "ollama", apiFormat: "openai", auth: "none", upstreamBaseUrl: `http://127.0.0.1:${UP}/v1`,
    models: [model("qwen3-coder", "qwen3-coder:30b", { displayName: "Qwen3 Coder 30B (local)", maxOutputTokens: 8192, contextWindow: 32768 }), model("deepseek-r1", "deepseek-r1:32b", { displayName: "DeepSeek R1 32B (local)", maxEffort: "high" }), model("phi-mini", "phi4-mini", { displayName: "Phi-4 Mini" }), model("llava", "llava:13b", { enabled: false })] },
  { label: "LM Studio", providerPreset: "lmstudio", apiFormat: "openai", auth: "none", upstreamBaseUrl: `http://localhost:${UP}/lm/v1`, maxRetries: 1,
    models: [model("devstral", "mistralai/devstral-small-2", { displayName: "Devstral Small", fallbacks: ["qwen3-coder"] })] },
  { label: "OpenRouter", providerPreset: "openrouter", apiFormat: "openai", auth: "bearer", secret: "demo-key-not-real", upstreamBaseUrl: "https://openrouter.ai/api/v1", headers: { "X-Title": "Model Bridge" },
    models: [model("kimi-k2", "moonshotai/kimi-k2", { displayName: "Kimi K2" }), model("glm-4.6", "z-ai/glm-4.6", { displayName: "GLM 4.6", fallbacks: ["kimi-k2"] })] },
  { label: "Google Gemini", providerPreset: "google", apiFormat: "google", auth: "google-api-key", secret: "demo-key-not-real", upstreamBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: [model("gemini-pro", "gemini-3-pro-preview", { displayName: "Gemini 3 Pro", supports1m: true, behavesAs: "claude-opus-5-5" })] },
  { label: "Anthropic API", providerPreset: "anthropic", apiFormat: "anthropic", auth: "x-api-key", secret: "demo-key-not-real", upstreamBaseUrl: "https://api.anthropic.com", enabled: false,
    models: [model("claude-sonnet-api", "claude-sonnet-5-5", { displayName: "Claude Sonnet (API key)", behavesAs: "claude-sonnet-5-5" })] }
];

async function run() {
  await new Promise((resolve) => fake.listen(UP, "127.0.0.1", resolve));
  require(path.join(root, "dist", "main", "main.js"));
  let win;
  for (let i = 0; i < 100 && !(win = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
  assert.ok(win, "The app window did not open.");
  if (win.webContents.isLoading()) await new Promise((resolve) => win.webContents.once("did-finish-load", resolve));
  await wait(400);
  const page = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
  // A message from an earlier step would cover part of the picture, so it is dismissed first.
  const shot = async (name) => { await page("document.getElementById('toast').classList.remove('show'); document.activeElement?.blur();"); await wait(450); fs.mkdirSync(path.join(root, "assets"), { recursive: true }); fs.writeFileSync(path.join(root, "assets", `${name}.png`), (await win.webContents.capturePage()).toPNG()); console.log(`  saved assets/${name}.png`); };
  const tab = async (name) => { await page(`document.querySelector('.nav-item[data-tab=${name}]').click();`); await wait(250); };
  const count = (selector) => page(`return document.querySelectorAll(${JSON.stringify(selector)}).length;`);
  const text = (selector) => page(`return document.querySelector(${JSON.stringify(selector)}).textContent;`);
  const click = (selector) => page(`document.querySelector(${JSON.stringify(selector)}).click();`);
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await page(`return Boolean(${code});`)) return; await wait(100); } throw new Error(`Timed out waiting for ${what}.`); };
  const toastIs = (message) => until(`document.getElementById('toast').textContent === ${JSON.stringify(message)}`, `the message "${message}"`);
  // Claude Desktop only accepts Claude-shaped IDs, so the gateway and the export name each route by a hash of its provider and alias.
  const { desktopGatewayModelId } = require(path.join(root, "dist", "gateway.js"));
  const desktopIds = async () => new Map((await page("return window.modelBridge.getState();")).profiles.flatMap((profile) => profile.models.map((item) => [item.desktopModelId, desktopGatewayModelId(profile.id, item)])));
  const listedAliases = async (token) => {
    const ids = (await (await fetch(`http://127.0.0.1:${GATEWAY}/v1/models`, { headers: { authorization: `Bearer ${token}` } })).json()).data.map((item) => item.id);
    const aliases = new Map([...(await desktopIds())].map(([alias, id]) => [id, alias]));
    return ids.map((id) => aliases.get(id) ?? id);
  };
  const messages = async (alias, token) => {
    const response = await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model: alias, stream: true, max_tokens: 1024, messages: [{ role: "user", content: "Say hello." }] }) });
    return { status: response.status, text: await response.text() };
  };
  const group = (label) => `[...document.querySelectorAll('.mm-group')].find((item) => item.querySelector('.mm-group-title').textContent.startsWith(${JSON.stringify(label)}))`;

  await check("starts empty with protected key storage and no gateway", async () => {
    const state = await page("return window.modelBridge.getState();");
    assert.deepEqual([state.profiles.length, state.isRunning, state.keyStorageAvailable, state.version], [0, false, true, require(path.join(root, "package.json")).version]);
    assert.equal(await text("#page-title"), "Dashboard");
    assert.equal(await text("#status-text"), "Stopped");
    assert.equal(await page("return document.getElementById('picker-empty').classList.contains('hidden');"), false);
  });
  await check("when the app opens with Claude Code connected, the context window of a model that is gone is taken out of its settings", async () => {
    for (let i = 0; i < 50 && "claudeCodeWindows" in appSettings(); i++) await wait(100);
    assert.deepEqual([codeSettings(), "claudeCodeWindows" in appSettings()], [connectedBefore, false]);
  });
  // The steps before "the Configure button" expect Claude Code not to be connected.
  fs.rmSync(claudeCodeSettings);
  const hiddenParts = (...ids) => page(`return ${JSON.stringify(ids)}.map((id) => document.getElementById(id).classList.contains("hidden"));`);
  await check("a model that keeps failing is set aside by default", async () => {
    assert.equal((await page("return window.modelBridge.getState();")).settings.setAsideFailingModels, true);
  });
  // The steps before the set-aside ones expect each model to be tried in order every time, so the setting is off until then.
  await page("await window.modelBridge.updateSettings({ setAsideFailingModels: false });");
  await check("the app looks for a new version when it opens and finds none", async () => {
    await until("document.getElementById('update-state').textContent.startsWith('Up to date')", "the first update check");
    assert.equal(release.hits, 1);
    assert.deepEqual(await hiddenParts("update-badge", "open-release"), [true, true]);
  });
  await check("a provider can be added from its window before it has any model", async () => {
    await tab("providers"); await click("#add-provider");
    await page("const preset = document.getElementById('p-preset'); preset.value = 'ollama'; preset.dispatchEvent(new Event('change'));");
    assert.equal(await page("return document.getElementById('p-label').value;"), "Ollama");
    assert.equal(await page("return document.getElementById('p-auth').value;"), "none");
    await page("document.getElementById('p-label').value = 'Scratch'; document.getElementById('p-save').click();");
    await until("document.getElementById('provider-modal').classList.contains('hidden')", "the provider window to close");
    const state = await page("return window.modelBridge.getState();");
    assert.deepEqual([state.profiles.length, state.profiles[0].label, state.profiles[0].models.length], [1, "Scratch", 0]);
    await page(`await window.modelBridge.deleteProfile(${JSON.stringify(state.profiles[0].id)});`);
  });
  await check("saves providers through the real IPC and never returns a key", async () => {
    for (const profile of demo) await page(`await window.modelBridge.saveProfile(${JSON.stringify(profile)});`);
    const state = await page("return window.modelBridge.getState();");
    assert.equal(state.profiles.length, 5);
    assert.equal(JSON.stringify(state).includes("demo-key-not-real"), false);
    assert.equal(fs.readFileSync(path.join(dataDir, "profiles.json"), "utf8").includes("demo-key-not-real"), false);
    assert.equal(state.profiles.find((profile) => profile.label === "OpenRouter").hasKey, true);
  });
  await check("refuses an alias that another provider already uses", async () => {
    const message = await page(`try { await window.modelBridge.saveProfile(${JSON.stringify({ ...demo[1], label: "Clash", models: [model("qwen3-coder", "x")] })}); return ""; } catch (error) { return error.message; }`);
    assert.match(message, /^The alias "qwen3-coder" is already used by Ollama/);
  });
  await page("location.reload();"); await wait(900);
  await check("the window lists every provider and model after a reload", async () => {
    assert.equal(await count(".provider-config-card"), 5);
    assert.equal(await count(".mm-row"), 9);
    assert.equal(await count("#picker-body tr"), 7);
    assert.equal(await text("#models-badge"), "7");
    assert.match(await text(".mm-group-title"), /^Ollama · 3\/4 enabled$/);
  });
  await check("the Start gateway button starts one gateway for all providers", async () => {
    await click("#toggle-gateway");
    await until("document.getElementById('status-text').textContent === 'Running'", "the gateway to start");
    assert.match(await text("#status-sub"), /^7 models on 127\.0\.0\.1:4317$/);
  });
  const token = safeStorage.decryptString(Buffer.from(JSON.parse(fs.readFileSync(path.join(dataDir, "gateway-state.json"), "utf8")).encryptedToken, "base64"));
  await check("the gateway lists models from several providers and hides disabled ones", async () => {
    assert.deepEqual(await listedAliases(token), ["qwen3-coder", "deepseek-r1", "phi-mini", "devstral", "kimi-k2", "glm-4.6", "gemini-pro"]);
  });
  await check("requests stream through, fall back across providers, and report failures", async () => {
    for (const alias of ["qwen3-coder", "deepseek-r1", "qwen3-coder"]) assert.equal((await messages(alias, token)).status, 200);
    const fallback = await messages("devstral", token);
    assert.equal(fallback.status, 200); assert.match(fallback.text, /"model":"qwen3-coder"/);
    assert.equal((await messages("phi-mini", token)).status, 404);
    assert.equal((await messages("qwen3-coder", token)).status, 200);
    assert.equal((await messages("qwen3-coder", "wrong-key")).status, 401);
  });
  await check("the dashboard counts the requests the gateway served", async () => {
    await tab("dashboard");
    assert.deepEqual([await text("#stat-requests"), await text("#stat-errors"), await count("#recent-body tr")], ["6", "1", 6]);
  });
  await shot("dashboard");
  await check("the Test button shows the model's answer", async () => {
    await tab("models");
    await click('.mm-row[data-alias="qwen3-coder"] [data-action=test]');
    await until(`document.querySelector('.mm-row[data-alias="qwen3-coder"] .mm-result')`, "the test result");
    assert.match(await text('.mm-row[data-alias="qwen3-coder"] .mm-result'), /^Answered in .+: ready$/);
  });
  await shot("models");
  await check("a model can be edited in its window", async () => {
    await click('.mm-row[data-alias="glm-4.6"] [data-action=edit]');
    assert.deepEqual(await page("return ['model-modal-title', 'm-alias', 'm-fallbacks'].map((id) => { const el = document.getElementById(id); return el.value ?? el.textContent; });"), ["Edit model", "glm-4.6", "kimi-k2"]);
    await page("document.getElementById('m-name').value = 'GLM 4.6 (Z.AI)'; document.getElementById('m-price-in').value = '0.6'; document.getElementById('m-price-out').value = '2.2'; document.getElementById('m-price-cached').value = '0.11'; document.getElementById('m-max-output').value = '16384'; document.getElementById('m-context').value = '200000';");
    await shot("model-editor");
    await click("#m-save");
    await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
    const state = await page("return window.modelBridge.getState();");
    const saved = state.profiles.find((profile) => profile.label === "OpenRouter").models[1];
    assert.deepEqual([saved.displayName, saved.inputPrice, saved.outputPrice, saved.cachedInputPrice, saved.maxOutputTokens, saved.contextWindow], ["GLM 4.6 (Z.AI)", 0.6, 2.2, 0.11, 16384, 200000]);
    assert.equal(state.profiles.find((profile) => profile.label === "OpenRouter").hasKey, true);
  });
  await check("Discover models lists the provider's models and adds the selected ones", async () => {
    await page(`${group("Ollama")}.querySelector('[data-action=discover]').click();`);
    await until("document.querySelectorAll('.pick-row').length === 8", "the provider's model list");
    assert.equal(await count(".pick-row.added"), 3);
    await page("for (const row of document.querySelectorAll('.pick-row')) if (['gemma3:27b', 'codestral:22b'].includes(row.querySelector('span').textContent)) row.querySelector('input').click();");
    assert.equal(await text("#m-pick-count"), "8 of 8 models · 2 selected");
    assert.equal(await text("#m-result"), "Select models below, then choose Add selected.", "Ollama's list gives no sizes, so none are promised");
    await click("#m-pick-add");
    await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
    assert.equal(await count(".mm-row"), 11);
    assert.deepEqual((await listedAliases(token)).filter((alias) => /gemma|codestral/.test(alias)).sort(), ["codestral:22b", "gemma3:27b"]);
  });
  /** OpenRouter's requests go to the fake server while `work` runs. Afterwards its address and models are put back, also when a check failed. */
  const withOpenRouterHere = async (view, work) => {
    const before = (await page("return window.modelBridge.getState();")).profiles.find((profile) => profile.label === "OpenRouter");
    const save = async (changes) => {
      await page(`await window.modelBridge.saveProfile(${JSON.stringify({ ...before, providerPreset: before.providerId, ...changes })});`);
      await page("location.reload();"); await wait(900); await tab(view);
    };
    await save({ upstreamBaseUrl: `http://127.0.0.1:${UP}/openrouter/v1` });
    try { await work(); } finally { await save({}); }
  };
  await check("the provider's list shows each model's context window, and a model added from it is saved with it", async () => {
    await withOpenRouterHere("models", async () => {
      await page(`${group("OpenRouter")}.querySelector('[data-action=discover]').click();`);
      await until(`document.querySelectorAll('.pick-row').length === ${openRouterList.length}`, "OpenRouter's model list");
      const rows = Object.fromEntries(await page("return [...document.querySelectorAll('.pick-row')].map((row) => [row.querySelector('span').textContent, row.querySelector('small')?.textContent]);"));
      assert.deepEqual([rows["openai/gpt-oss-120b"], rows["qwen/qwen3.8-27b"], rows["z-ai/glm-4.6"]], ["131,072-token window", "262,144-token window", "already added"]);
      assert.equal(await text("#m-result"), "Select models below, then choose Add selected. The context window shown is saved with the model.");
      await page("for (const row of document.querySelectorAll('.pick-row')) if (['minimax/minimax-m3', 'openai/gpt-oss-120b'].includes(row.querySelector('span').textContent)) row.querySelector('input').click();");
      await shot("discover-models");
      await click("#m-pick-add");
      await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
      const { models } = (await page("return window.modelBridge.getState();")).profiles.find((profile) => profile.label === "OpenRouter");
      assert.deepEqual(models.slice(2).map((item) => [item.desktopModelId, item.contextWindow]), [["minimax-m3", 524288], ["gpt-oss-120b", 131072]]);
    });
  });
  await check("a disabled provider can be switched on without restarting the gateway", async () => {
    await page(`${group("Anthropic API")}.querySelector('[data-action=toggle-group]').click();`);
    await until(`${group("Anthropic API")}.querySelector('[data-action=toggle-group]').textContent === 'Disable group'`, "the provider to switch on");
    assert.equal((await listedAliases(token)).includes("claude-sonnet-api"), true);
    await page(`${group("Anthropic API")}.querySelector('[data-action=toggle-group]').click();`);
    await until(`${group("Anthropic API")}.querySelector('[data-action=toggle-group]').textContent === 'Enable group'`, "the provider to switch off");
  });
  await check("the search box filters the model list", async () => {
    await page("const box = document.getElementById('global-search'); box.value = 'gemini'; box.dispatchEvent(new Event('input'));");
    assert.equal(await count(".mm-row"), 1);
    await page("const box = document.getElementById('global-search'); box.value = ''; box.dispatchEvent(new Event('input'));");
    assert.equal(await count(".mm-row"), 11);
  });
  await tab("providers");
  await check("a provider card saves a new base URL and keeps the stored key", async () => {
    const card = "[...document.querySelectorAll('.provider-config-card')].find((item) => item.querySelector('.pc-name').textContent === 'OpenRouter')";
    await page(`const card = ${card}; card.querySelector('input[type=url]').value = 'https://openrouter.ai/api/v1/chat/completions'; card.querySelector('[data-action=save]').click();`);
    await until("document.getElementById('toast').textContent === 'Saved OpenRouter.'", "the provider to be saved");
    const saved = (await page("return window.modelBridge.getState();")).profiles.find((profile) => profile.label === "OpenRouter");
    assert.deepEqual([saved.upstreamBaseUrl, saved.hasKey, saved.models.length], ["https://openrouter.ai/api/v1/chat/completions", true, 2]);
  });
  // DeepSeek reports its balance. This DeepSeek's address is the fake server, which answers like DeepSeek's balance API.
  // OpenRouter's card has the button too, but its address is the real OpenRouter, so it is never pressed.
  const deepseekCard = "[...document.querySelectorAll('.provider-config-card')].find((item) => item.querySelector('.pc-name').textContent === 'DeepSeek')";
  const balanceText = () => page(`return ${deepseekCard}.querySelector('.pc-balance-value').textContent;`);
  const checkDeepSeek = async (what) => {
    const before = balanceRequests.length;
    await page(`${deepseekCard}.querySelector('[data-action=balance]').click();`);
    await until(`!${deepseekCard}.querySelector('[data-action=balance]').disabled`, what);
    return balanceRequests.length - before;
  };
  await check("a provider whose API reports its balance gets a balance row, and nothing is asked until its button is pressed", async () => {
    await page(`await window.modelBridge.saveProfile(${JSON.stringify({ label: "DeepSeek", providerPreset: "deepseek", apiFormat: "openai", auth: "bearer", secret: "demo-deepseek-key", upstreamBaseUrl: `http://127.0.0.1:${UP}/v1/chat/completions`, models: [model("deepseek-v4", "deepseek-chat", { displayName: "DeepSeek V4" })] })});`);
    await page("location.reload();"); await wait(900); await tab("providers");
    const rows = await page("return [...document.querySelectorAll('.provider-config-card')].map((card) => [card.querySelector('.pc-name').textContent, card.querySelector('.pc-balance')?.textContent ?? null]);");
    assert.deepEqual(rows, [["Ollama", null], ["LM Studio", null], ["OpenRouter", "BalanceNot checkedCheck balance"], ["Google Gemini", null], ["Anthropic API", null], ["DeepSeek", "BalanceNot checkedCheck balance"]]);
    assert.equal(balanceRequests.length, 0);
  });
  await check("checking a balance shows the money left, and sends the provider's key to the provider only", async () => {
    Object.assign(bankAnswer, { status: 200, body: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }] } });
    assert.equal(await checkDeepSeek("the balance"), 1);
    assert.match(await balanceText(), /^CN¥110\.00 · \d\d:\d\d$/);
    assert.deepEqual(balanceRequests.at(-1), { method: "GET", url: "/user/balance", authorization: "Bearer demo-deepseek-key" });
    assert.deepEqual(await page(`const card = ${deepseekCard}; return [card.querySelector('.pc-balance-label').textContent, card.querySelector('[data-action=balance]').textContent, card.querySelector('.pc-balance-value').className];`), ["Balance", "Check again", "pc-balance-value"]);
    assert.equal(await page(`return ${deepseekCard}.querySelector('.pc-hint');`), null, "an account balance needs no note");
    await tab("models"); await tab("providers");
    assert.match(await balanceText(), /^CN¥110\.00/, "the balance is still shown after the page is drawn again");
  });
  await shot("providers");
  await check("a balance too low for requests says so", async () => {
    Object.assign(bankAnswer, { status: 200, body: { is_available: false, balance_infos: [{ currency: "USD", total_balance: "0.00", granted_balance: "0.00", topped_up_balance: "0.00" }] } });
    await checkDeepSeek("the empty balance");
    assert.match(await balanceText(), /^\$0\.00, not enough for requests · \d\d:\d\d$/);
    assert.equal(await page(`return ${deepseekCard}.querySelector('.pc-balance-value').classList.contains('warn');`), true);
  });
  await check("a balance under one keeps four decimals, so a little credit does not read as nothing", async () => {
    Object.assign(bankAnswer, { status: 200, body: { is_available: true, balance_infos: [{ currency: "USD", total_balance: "0.4567", granted_balance: "0.00", topped_up_balance: "0.4567" }] } });
    await checkDeepSeek("the small balance");
    assert.match(await balanceText(), /^\$0\.4567 · \d\d:\d\d$/);
  });
  await check("a failed balance check says why, without the provider's own words", async () => {
    Object.assign(bankAnswer, { status: 401, body: { error: { message: "Authentication Fails, your api key: demo-deepseek-key is invalid" } } });
    await checkDeepSeek("the failed check");
    assert.equal(await balanceText(), "The provider refused the API key (HTTP 401).");
    assert.equal(await page(`return ${deepseekCard}.querySelector('.pc-balance-value').classList.contains('bad');`), true);
  });
  await check("a balance stays when the provider is saved unchanged, and is dropped when a new key is saved", async () => {
    Object.assign(bankAnswer, { status: 200, body: { is_available: true, balance_infos: [{ currency: "USD", total_balance: "5.00", granted_balance: "0.00", topped_up_balance: "5.00" }] } });
    await checkDeepSeek("the balance");
    await page(`${deepseekCard}.querySelector('[data-action=save]').click();`);
    await until("document.getElementById('toast').textContent === 'Saved DeepSeek.'", "the provider to be saved");
    assert.match(await balanceText(), /^\$5\.00 · /);
    await page("document.getElementById('toast').textContent = '';");
    await page(`const card = ${deepseekCard}; card.querySelector('input[type=password]').value = 'demo-deepseek-key-2'; card.querySelector('[data-action=save]').click();`);
    await until("document.getElementById('toast').textContent === 'Saved DeepSeek.'", "the new key to be saved");
    assert.equal(await balanceText(), "Not checked");
    await checkDeepSeek("the balance with the new key");
    assert.equal(balanceRequests.at(-1).authorization, "Bearer demo-deepseek-key-2");
  });
  await check("a balance is dropped when the provider is saved from its window, where its address or key may change", async () => {
    assert.match(await balanceText(), /^\$5\.00 · /);
    await page(`${deepseekCard}.querySelector('[data-action=edit]').click();`);
    await until("!document.getElementById('provider-modal').classList.contains('hidden')", "the provider window to open");
    await click("#p-save");
    await until("document.getElementById('provider-modal').classList.contains('hidden')", "the provider window to close");
    assert.equal(await balanceText(), "Not checked");
  });
  await check("an OpenRouter key that may not read the account's credits shows what the key spent, and says why", async () => {
    const card = "[...document.querySelectorAll('.provider-config-card')].find((item) => item.querySelector('.pc-name').textContent === 'OpenRouter key')";
    await page(`await window.modelBridge.saveProfile(${JSON.stringify({ label: "OpenRouter key", providerPreset: "openrouter", apiFormat: "openai", auth: "bearer", secret: "demo-openrouter-key", upstreamBaseUrl: `http://127.0.0.1:${UP}/api/v1/chat/completions`, models: [model("or-key-model", "openai/gpt-5", { displayName: "OpenRouter key model" })] })});`);
    await page("location.reload();"); await wait(900); await tab("providers");
    try {
      const before = balanceRequests.length;
      await page(`${card}.querySelector('[data-action=balance]').click();`);
      await until(`!${card}.querySelector('[data-action=balance]').disabled`, "the key's spending");
      assert.deepEqual(balanceRequests.slice(before), ["/api/v1/credits", "/api/v1/key"].map((url) => ({ method: "GET", url, authorization: "Bearer demo-openrouter-key" })));
      assert.deepEqual(await page(`const item = ${card}; return [item.querySelector('.pc-balance-label').textContent, item.querySelector('.pc-hint')?.textContent ?? null];`), ["Spent by this key", "OpenRouter shows the account's credits only to a management key, so this is what the key itself may still spend or has spent."]);
      assert.match(await page(`return ${card}.querySelector('.pc-balance-value').textContent;`), /^\$25\.50 · \d\d:\d\d$/);
    } finally {
      // Deleted even when a check above failed, so the later steps see the providers they expect.
      await page(`window.confirm = () => true; ${card}?.querySelector('[data-action=delete]').click();`);
      await until(`!${card}`, "the OpenRouter key provider to be deleted");
    }
  });
  await check("the provider added for the balance checks is deleted again", async () => {
    await page(`window.confirm = () => true; ${deepseekCard}.querySelector('[data-action=delete]').click();`);
    await until(`!${deepseekCard}`, "DeepSeek to be deleted");
    assert.equal((await page("return window.modelBridge.getState();")).profiles.some((profile) => profile.label === "DeepSeek"), false);
  });
  await check("the Requests view shows the requests the gateway served", async () => {
    await tab("requests");
    assert.equal(await count("#log-body tr"), 6);
    assert.match(await text("#log-body"), /Answered in place of devstral/);
    assert.equal(await text("#request-count"), "6 requests");
  });
  await shot("requests");
  const usageRow = (alias) => `[...document.querySelectorAll('#usage-model-body tr')].find((item) => item.cells[0].textContent === ${JSON.stringify(alias)})`;
  await check("the Usage view lists the totals saved by earlier runs, per day", async () => {
    await tab("usage");
    assert.equal(await text("#page-title"), "Usage");
    await click("#usage-range [data-range=all]");
    await until("document.querySelectorAll('#usage-day-body tr').length === 7", "six earlier days and today");
    assert.equal(await page(`return ${usageRow("kimi-k2")}.cells[2].textContent;`), String(earlierUsage.filter((row) => row.model === "kimi-k2").reduce((sum, row) => sum + row.requests, 0)));
    await click("#usage-range [data-range=today]");
    await until("document.querySelectorAll('#usage-day-body tr').length === 1", "only today");
    assert.deepEqual([await text("#usage-requests"), await text("#usage-errors"), await text("#usage-cost")], ["6", "1", "–"]);
  });
  await check("a price that is not a number is refused", async () => {
    const profile = (await page("return window.modelBridge.getState();")).profiles.find((item) => item.label === "Ollama");
    const broken = { ...profile, models: profile.models.map((item) => item.desktopModelId === "codestral:22b" ? { ...item, inputPrice: "cheap" } : item) };
    assert.equal(await page(`try { await window.modelBridge.saveProfile(${JSON.stringify(broken)}); return ""; } catch (error) { return error.message; }`), "Input price must be a number from 0 to 100000.");
  });
  await check("requests to a model with prices add tokens and an estimated cost to Usage", async () => {
    await tab("models");
    await click('.mm-row[data-alias="codestral:22b"] [data-action=edit]');
    await page("document.getElementById('m-price-in').value = '0.3'; document.getElementById('m-price-out').value = '0.9';");
    await click("#m-save");
    await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
    await tab("usage");
    for (let i = 0; i < 2; i++) assert.equal((await messages("codestral:22b", token)).status, 200);
    await until(`${usageRow("codestral:22b")}?.cells[2].textContent === '2'`, "the two requests to be counted while the view is open");
    const saved = (await page("return window.modelBridge.listUsage();")).find((row) => row.model === "codestral:22b");
    assert.deepEqual([saved.day, saved.provider, saved.requests, saved.errors], [dayKey(0), "Ollama", 2, 0]);
    assert.equal(saved.cost.toFixed(9), ((saved.inputTokens * 0.3 + saved.outputTokens * 0.9) / 1e6).toFixed(9));
    assert.equal(await page(`return ${usageRow("codestral:22b")}.cells[7].textContent;`), `$${saved.cost.toFixed(4)}`);
    assert.deepEqual([await text("#usage-requests"), await text("#usage-cost")], ["8", `$${saved.cost.toFixed(4)}`]);
  });
  await check("usage totals are saved in the app's data folder", async () => {
    const savedRow = () => { try { return JSON.parse(fs.readFileSync(usageFile, "utf8")).rows.find((row) => row.model === "codestral:22b"); } catch { return undefined; } };
    for (let i = 0; i < 60 && savedRow()?.requests !== 2; i++) await wait(100);
    assert.equal(savedRow()?.requests, 2);
    assert.equal(JSON.parse(fs.readFileSync(usageFile, "utf8")).rows.length, earlierUsage.length + 4);
  });
  await click("#usage-range [data-range=week]");
  await shot("usage");
  await check("Clear history empties the Usage view and the saved file", async () => {
    await page("window.confirm = () => true;");
    await click("#clear-usage");
    await until("document.querySelectorAll('#usage-model-body tr').length === 0", "the usage tables to empty");
    assert.equal(await page("return document.getElementById('usage-empty').classList.contains('hidden');"), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(usageFile, "utf8")).rows, []);
  });
  await check("the export holds every listed model and the gateway key", async () => {
    const target = path.join(dataDir, "export.json");
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    await tab("desktop");
    await click("#export-config"); await wait(700);
    const config = JSON.parse(fs.readFileSync(target, "utf8"));
    assert.deepEqual([config.inferenceProvider, config.inferenceCredentialKind, config.inferenceGatewayBaseUrl, config.inferenceGatewayAuthScheme], ["gateway", "static", "http://127.0.0.1:4317", "bearer"]);
    assert.equal(config.inferenceGatewayApiKey, token);
    assert.deepEqual([config.modelDiscoveryEnabled, config.toolSearchEnabled, config.inferenceGatewayAutoModeServerChecks], [false, false, false]);
    assert.equal(config.inferenceModels.length, 9);
    assert.ok(config.inferenceModels.every((item) => /^claude-[0-9a-f]{16}$/.test(item.name)), "Every exported name must look like a Claude model ID.");
    const ids = await desktopIds();
    const exported = (alias) => config.inferenceModels.find((item) => item.name === ids.get(alias));
    assert.deepEqual(config.inferenceModels[0], { name: ids.get("qwen3-coder"), labelOverride: "Qwen3 Coder 30B (local)", behavesAs: "claude-sonnet-5" });
    assert.deepEqual(exported("gemini-pro"), { name: ids.get("gemini-pro"), labelOverride: "Gemini 3 Pro", behavesAs: "claude-opus-5-5", supports1m: true });
    assert.equal(exported("deepseek-r1").maxEffort, "high");
    assert.equal(exported("glm-4.6").labelOverride, "GLM 4.6 (Z.AI)");
  });
  await shot("claude-desktop");
  await check("the Configure button connects Claude Code through its settings file", async () => {
    await tab("code");
    assert.equal((await page("return window.modelBridge.getClaudeCodeStatus();")).settingsPath, claudeCodeSettings);
    assert.equal(await text("#claude-code-state"), "Not connected");
    assert.equal(await page("return document.getElementById('disconnect-claude-code').disabled;"), true);
    await click("#configure-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Connected'", "Claude Code to show as connected");
    const env = JSON.parse(fs.readFileSync(claudeCodeSettings, "utf8")).env;
    assert.deepEqual([env.ANTHROPIC_BASE_URL, env.ANTHROPIC_AUTH_TOKEN, env.CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY], ["http://127.0.0.1:4317", token, "1"]);
  });
  /** A picture of the Claude Code page, with `part` of it in the middle. This run's temporary folder would be in it, so the usual location is shown instead. */
  const codeShot = async (name, part) => {
    await page("document.getElementById('claude-code-path').textContent = 'Settings file: ~/.claude/settings.json.';");
    if (part) await page(`document.getElementById('${part}').scrollIntoView({ block: 'center' });`);
    await shot(name);
  };
  await codeShot("claude-code-cli");
  // ---------- which model does each Claude Code job ----------
  const codeEnv = () => JSON.parse(fs.readFileSync(claudeCodeSettings, "utf8")).env ?? {};
  const untilEnv = async (name, value) => {
    for (let i = 0; i < 80; i++) { if (codeEnv()[name] === value) return; await wait(100); }
    throw new Error(`Timed out waiting for ${name} to be ${value} in Claude Code's settings; it is ${codeEnv()[name]}.`);
  };
  const choose = (id, value) => page(`const select = document.getElementById(${JSON.stringify(id)}); select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change'));`);
  const chosen = async () => (await page("return window.modelBridge.getState();")).settings.claudeCodeModels;
  await check("the model for each Claude Code job is chosen from your models and written to its settings while connected", async () => {
    const offered = await page("return [...document.getElementById('cc-subagents').options].map((option) => option.value);");
    assert.equal(offered[0], "");
    assert.ok(["qwen3-coder", "kimi-k2", "glm-4.6", "gemini-pro"].every((alias) => offered.includes(alias)), offered.join(", "));
    assert.ok(!offered.includes("llava") && !offered.includes("claude-sonnet-api"), "Models clients cannot use are not offered.");
    assert.equal(await page("return document.getElementById('cc-all-subagents').disabled;"), true);
    await choose("cc-main", "glm-4.6"); await untilEnv("ANTHROPIC_DEFAULT_MODEL", "glm-4.6");
    await choose("cc-subagents", "kimi-k2"); await untilEnv("CLAUDE_CODE_SUBAGENT_MODEL", "kimi-k2");
    await until("!document.getElementById('cc-all-subagents').disabled", "the every-subagent box to be offered");
    await click("#cc-all-subagents"); await untilEnv("CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "1");
    await choose("cc-haiku", "qwen3-coder"); await untilEnv("ANTHROPIC_DEFAULT_HAIKU_MODEL", "qwen3-coder");
    await choose("cc-opus", "gemini-pro"); await untilEnv("ANTHROPIC_DEFAULT_OPUS_MODEL", "gemini-pro");
    assert.deepEqual(await chosen(), { main: "glm-4.6", subagents: "kimi-k2", allSubagents: true, haiku: "qwen3-coder", opus: "gemini-pro" });
    assert.match(await text("#toast"), /written to Claude Code's settings/);
    await choose("cc-subagents", ""); await untilEnv("CLAUDE_CODE_SUBAGENT_MODEL", undefined);
    assert.equal("CLAUDE_CODE_SUBAGENT_MODEL_FORCE" in codeEnv(), false);
    assert.deepEqual(await page("return [document.getElementById('cc-all-subagents').checked, document.getElementById('cc-all-subagents').disabled];"), [false, true]);
    await choose("cc-subagents", "kimi-k2"); await untilEnv("CLAUDE_CODE_SUBAGENT_MODEL", "kimi-k2");
  });
  await check("a model that is not one of yours cannot be chosen for a job, and one that is switched off is flagged", async () => {
    await assert.rejects(page("return window.modelBridge.setClaudeCodeModels({ opus: 'claude-opus-5-5' });"), /"claude-opus-5-5" is not one of your models\./);
    assert.equal((await chosen()).opus, "gemini-pro");
    // A chosen model that is switched off later stays chosen, and the page says Claude Code's requests for it fail.
    await choose("cc-fable", "deepseek-r1"); await untilEnv("ANTHROPIC_DEFAULT_FABLE_MODEL", "deepseek-r1");
    const setEnabled = async (on) => {
      await tab("models"); await click('.mm-row[data-alias="deepseek-r1"] [data-action=edit]');
      await page(`document.getElementById('m-enabled').checked = ${on};`); await click("#m-save");
      await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
      await tab("code");
    };
    await setEnabled(false);
    assert.equal(await page("return document.getElementById('cc-fable').selectedOptions[0].textContent;"), "deepseek-r1 (not enabled)");
    assert.match(await text("#cc-jobs-warning"), /^deepseek-r1 \(fable\) is not an enabled model\./);
    assert.equal(await page("return document.getElementById('cc-jobs-warning').classList.contains('hidden');"), false);
    await setEnabled(true);
    assert.equal(await page("return document.getElementById('cc-jobs-warning').classList.contains('hidden');"), true);
    await choose("cc-fable", ""); await untilEnv("ANTHROPIC_DEFAULT_FABLE_MODEL", undefined);
  });
  await codeShot("claude-code-models", "cc-jobs");
  // ---------- context windows ----------
  /** The sizes in Claude Code's settings for both of a model's IDs: its alias, and the one in Claude Code's picker. */
  const sizesOf = (alias) => [alias, `claude-code/${alias}`].map((id) => codeSettings().modelSettings?.[id]?.autoCompactWindow ?? null);
  const untilSizes = async (alias, ...sizes) => {
    for (let i = 0; i < 80; i++) { if (String(sizesOf(alias)) === String(sizes)) return; await wait(100); }
    throw new Error(`Timed out waiting for ${alias} to have the sizes ${sizes} in Claude Code's settings; it has ${sizesOf(alias)}.`);
  };
  /** What the page says about each model, by the state its row stands for. */
  const windowRows = () => page("return Object.fromEntries([...document.querySelectorAll('#cc-windows-rows .sc-row')].map((row) => [row.dataset.state, [...row.querySelectorAll('.window-list > *')].map((item) => item.textContent)]));");
  const untilListed = (state, label) => until(`[...document.querySelectorAll('#cc-windows-rows [data-state=${state}] .window-list > *')].some((item) => item.textContent === ${JSON.stringify(label)})`, `"${label}" to be listed as ${state}`);
  /** Leaves the page and comes back, which reads Claude Code's settings file again. */
  const reopenCode = async () => { await tab("models"); await tab("code"); };
  const setWindow = async (alias, size) => {
    await tab("models"); await click(`.mm-row[data-alias="${alias}"] [data-action=edit]`);
    await page(`document.getElementById('m-context').value = '${size}';`); await click("#m-save");
    await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
    await tab("code");
  };
  await check("connected, Claude Code's settings hold each model's context window, and the page lists the models without one", async () => {
    assert.deepEqual(["glm-4.6", "gemini-pro", "qwen3-coder", "kimi-k2"].map(sizesOf), [[200000, 200000], [1000000, 1000000], [null, null], [null, null]]);
    const { written, small, unknown, ...others } = await windowRows();
    assert.deepEqual([written, small, others], [["glm-4.6 200,000", "gemini-pro 1,000,000"], ["qwen3-coder 32,768"], {}]);
    assert.deepEqual(unknown.sort(), ["codestral:22b", "deepseek-r1", "devstral", "gemma3:27b", "kimi-k2", "phi-mini"]);
  });
  await check("a model without a context window opens from the page, and the one it is given is written right away", async () => {
    await page("[...document.querySelectorAll('#cc-windows-rows [data-state=unknown] .window-list .btn')].find((item) => item.textContent === 'devstral').click();");
    assert.deepEqual(await page("return [document.getElementById('m-alias').value, document.activeElement.id];"), ["devstral", "m-context"]);
    await page("document.getElementById('m-context').value = '262144';"); await click("#m-save");
    await untilSizes("devstral", 262144, 262144);
    await untilListed("written", "devstral 262,144");
    assert.equal(appSettings().claudeCodeWindows.devstral, 262144);
  });
  await codeShot("claude-code-context-windows", "cc-windows");
  const fillIn = "document.querySelector('#cc-windows-rows [data-action=fill-windows]')";
  await check("missing context windows are filled in from the providers' lists, and one that is set stays", async () => {
    await withOpenRouterHere("code", async () => {
      const before = listRequests.length;
      assert.deepEqual(await page(`${fillIn}.click(); return [${fillIn}.textContent, ${fillIn}.disabled];`), ["Fetching…", true]);
      await toastIs("Filled in the context window of 1 model. The providers' lists give no size for 4 models.");
      assert.deepEqual([sizesOf("kimi-k2"), sizesOf("glm-4.6")], [[262144, 262144], [200000, 200000]]);
      const { written, unknown } = await windowRows();
      assert.deepEqual([written.includes("kimi-k2 262,144"), unknown.sort()], [true, ["codestral:22b", "deepseek-r1", "gemma3:27b", "phi-mini"]]);
      assert.deepEqual(await page(`return [${fillIn}.textContent, ${fillIn}.disabled];`), ["Fill in from providers", false]);
      // Only the providers of the models without a size are asked, each once and with its own key.
      assert.deepEqual(listRequests.slice(before).map(({ url, authorization }) => `${url} ${authorization}`).sort(), ["/openrouter/v1/models Bearer demo-key-not-real", "/v1/models undefined"]);
    });
  });
  await check("a provider whose list cannot be fetched is named with the reason, and the others are still used", async () => {
    await setWindow("devstral", "");
    try {
      await withOpenRouterHere("code", async () => {
        await page(`${fillIn}.click();`);
        await toastIs("Filled in the context window of 1 model. The providers' lists give no size for 4 models. LM Studio: The provider could not be reached.");
        assert.equal(await page("return document.getElementById('toast').classList.contains('error');"), true);
        assert.deepEqual([sizesOf("kimi-k2"), sizesOf("devstral")], [[262144, 262144], [null, null]]);
      });
    } finally { await setWindow("devstral", 262144); }
    await untilSizes("devstral", 262144, 262144);
  });
  await check("a size you set in Claude Code stays when the model's context window changes", async () => {
    const theirs = codeSettings(); theirs.modelSettings["claude-code/devstral"].autoCompactWindow = 150000;
    fs.writeFileSync(claudeCodeSettings, JSON.stringify(theirs));
    await reopenCode(); await untilListed("own", "devstral 150,000");
    await setWindow("devstral", 128000); await untilSizes("devstral", 128000, 150000);
  });
  await check("a model that is switched off, or whose provider is, loses its size until it is on again", async () => {
    await tab("models");
    for (const [alias, size, toggle, off, on] of [["glm-4.6", 200000, `document.querySelector('.mm-row[data-alias="glm-4.6"] [data-action=toggle]')`, "Enable", "Disable"], ["gemini-pro", 1000000, `${group("Google Gemini")}.querySelector('[data-action=toggle-group]')`, "Enable group", "Disable group"]]) {
      await page(`${toggle}.click();`); await until(`${toggle}.textContent === '${off}'`, `${alias} to be off`);
      assert.deepEqual(sizesOf(alias), [null, null]);
      await page(`${toggle}.click();`); await until(`${toggle}.textContent === '${on}'`, `${alias} to be on`);
      assert.deepEqual(sizesOf(alias), [size, size]);
    }
  });
  await check("a model that comes with an imported list gets its size, and loses it when its provider is deleted", async () => {
    const file = path.join(dataDir, "lab.json");
    fs.writeFileSync(file, JSON.stringify({ format: "model-bridge-providers", version: 1, exportedAt: "2026-12-01T00:00:00.000Z", providers: [{ ...demo[1], label: "Lab", upstreamBaseUrl: `http://127.0.0.1:${UP}/lab/v1`, models: [model("lab-model", "lab-model", { contextWindow: 131072 })] }] }));
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showMessageBox = async () => ({ response: 0 });
    const { profiles } = await page("return window.modelBridge.importProviders();");
    assert.deepEqual(sizesOf("lab-model"), [131072, 131072]);
    await page(`await window.modelBridge.deleteProfile(${JSON.stringify(profiles.find((profile) => profile.label === "Lab").id)});`);
    assert.deepEqual(sizesOf("lab-model"), [null, null]);
  });
  await check("a model and settings saved at the same moment are all kept", async () => {
    const lmStudio = (await page("return window.modelBridge.getState();")).profiles.find((profile) => profile.label === "LM Studio");
    const changed = { ...lmStudio, providerPreset: lmStudio.providerId, models: lmStudio.models.map((item) => ({ ...item, contextWindow: 262144 })) };
    const names = ["minimizeToTray", "liveDiscovery", "disableToolSearch"];
    const before = appSettings();
    await page(`const { saveProfile, updateSettings } = window.modelBridge; await Promise.all([saveProfile(${JSON.stringify(changed)}), ...${JSON.stringify(names.map((name) => ({ [name]: !before[name] })))}.map((patch) => updateSettings(patch))]);`);
    const after = appSettings();
    assert.deepEqual([names.map((name) => after[name]), after.claudeCodeWindows.devstral, sizesOf("devstral")], [names.map((name) => !before[name]), 262144, [262144, 150000]]);
    await page(`await window.modelBridge.updateSettings(${JSON.stringify(Object.fromEntries(names.map((name) => [name, before[name]])))});`);
  });
  await check("disconnecting takes out every context window except one you set, and connecting writes them again", async () => {
    await tab("code"); await click("#disconnect-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Not connected'", "Claude Code to show as not connected");
    assert.deepEqual([codeSettings(), "claudeCodeWindows" in appSettings()], [{ modelSettings: { "claude-code/devstral": { autoCompactWindow: 150000 } } }, false]);
    assert.deepEqual((await windowRows()).ready, ["glm-4.6 200,000", "gemini-pro 1,000,000"]);
    fs.writeFileSync(claudeCodeSettings, "{}");
    await click("#configure-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Connected'", "Claude Code to show as connected");
    assert.deepEqual([sizesOf("glm-4.6"), sizesOf("devstral")], [[200000, 200000], [262144, 262144]]);
    await page("location.reload();"); await wait(900);
    await setWindow("devstral", ""); await untilSizes("devstral", null, null);
  });
  // ---------- status line ----------
  const { statusLineCommand } = require(path.join(root, "dist", "status-line.js"));
  const ourLine = (port = GATEWAY) => ({ type: "command", command: statusLineCommand(`http://127.0.0.1:${port}`) });
  const ownLine = { type: "command", command: "~/.claude/statusline.sh", padding: 1 };
  const lineSwitch = () => page("return document.getElementById('cc-status-line-on').checked;");
  /** The switch is locked while a change is being saved. */
  const untilLine = async (on, own = false) => { await until(`!document.getElementById('cc-status-line-on').disabled && document.getElementById('cc-status-line-on').checked === ${on} && document.getElementById('cc-status-line-note').textContent.includes('of your own') === ${own}`, `the status line switch to be ${on ? "on" : "off"}${own ? ", with a note about your own" : ""}`); };
  /** Runs the command in Claude Code's settings the way Claude Code does, with the session's data on its standard input. */
  const runStatusLine = (state) => new Promise((resolve, reject) => {
    const gitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
    const { command } = codeSettings().statusLine;
    const [file, args] = process.platform !== "win32" ? ["/bin/sh", ["-c", command]] : fs.existsSync(gitBash) ? [gitBash, ["-c", command]] : ["powershell.exe", ["-NoProfile", "-Command", command]];
    const child = require("node:child_process").spawn(file, args, { windowsHide: true });
    let printed = ""; child.stdout.setEncoding("utf8"); child.stdout.on("data", (chunk) => (printed += chunk));
    child.on("error", reject); child.on("close", () => resolve(printed.trim()));
    child.stdin.on("error", () => undefined); child.stdin.end(JSON.stringify(state));
  });
  await check("the status line is off at first, and the page shows what it looks like with your model", async () => {
    await until("document.getElementById('cc-status-line-example')?.textContent", "the example line");
    assert.deepEqual([await lineSwitch(), "statusLine" in codeSettings(), await text("#cc-status-line-example")], [false, false, "GLM 4.6 (Z.AI) on OpenRouter | 38% of 200K context | $0.42"]);
    await choose("cc-main", "qwen3-coder"); await untilEnv("ANTHROPIC_DEFAULT_MODEL", "qwen3-coder");
    await until("document.getElementById('cc-status-line-example').textContent === 'Qwen3 Coder 30B (local) on Ollama | 38% of 33K context'", "the example for the model new sessions start on");
    await choose("cc-main", "glm-4.6"); await untilEnv("ANTHROPIC_DEFAULT_MODEL", "glm-4.6");
  });
  await check("switched on, the status line is written while connected, and its command prints the model, its context and the session's cost", async () => {
    const before = codeSettings();
    await click("#cc-status-line-on");
    await untilLine(true);
    assert.equal(await text("#toast"), "Added to Claude Code's settings. Open terminal sessions show it right away.");
    assert.deepEqual([codeSettings(), appSettings().claudeCodeStatusLine], [{ ...before, statusLine: ourLine() }, true]);
    const session = "3f0e9a52-7d1c-4c7e-9a55-0c3f2f1b7a01";
    const state = (model) => ({ session_id: session, model: { id: `claude-code/${model}`, display_name: model }, context_window: { context_window_size: 1000000, current_usage: { input_tokens: 4000, cache_creation_input_tokens: 0, cache_read_input_tokens: 12384, output_tokens: 90 } } });
    assert.equal(await runStatusLine(state("qwen3-coder")), "Qwen3 Coder 30B (local) on Ollama | 50% of 33K context");
    const response = await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "x-model-bridge-client": "claude-code", "x-claude-code-session-id": session }, body: JSON.stringify({ model: "claude-code/codestral:22b", stream: true, max_tokens: 256, messages: [{ role: "user", content: "Say hello." }] }) });
    assert.equal(response.status, 200); await response.text();
    assert.match(await runStatusLine(state("codestral:22b")), /^codestral:22b on Ollama \| 16K tokens in context \| \$0\.0\d+$/);
  });
  await codeShot("claude-code-status-line", "cc-status-line");
  await check("switched off, the status line is taken out, and one of your own is kept aside and put back", async () => {
    await click("#cc-status-line-on"); await untilLine(false);
    assert.equal(await text("#toast"), "Taken out of Claude Code's settings.");
    assert.deepEqual(["statusLine" in codeSettings(), appSettings().claudeCodeStatusLine], [false, false]);
    fs.writeFileSync(claudeCodeSettings, JSON.stringify({ ...codeSettings(), statusLine: ownLine }));
    await reopenCode(); await untilLine(false, true);
    await click("#cc-status-line-on"); await untilLine(true, true);
    assert.deepEqual([codeSettings().statusLine, appSettings().ownStatusLine], [ourLine(), ownLine]);
    await click("#cc-status-line-on"); await untilLine(false, true);
    assert.equal(await text("#toast"), "Taken out of Claude Code's settings. Your own status line is back.");
    assert.deepEqual([codeSettings().statusLine, "ownStatusLine" in appSettings()], [ownLine, false]);
  });
  await check("disconnecting puts your own status line back, and connecting puts Model Bridge's in its place again", async () => {
    await click("#cc-status-line-on"); await untilLine(true, true);
    await click("#disconnect-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Not connected'", "Claude Code to show as not connected");
    assert.deepEqual([codeSettings(), "ownStatusLine" in appSettings(), await lineSwitch()], [{ statusLine: ownLine }, false, true]);
    assert.match(await text("#cc-status-line-note"), /Configure CLI and IDE writes it/);
    await click("#configure-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Connected'", "Claude Code to show as connected");
    assert.deepEqual([codeSettings().statusLine, appSettings().ownStatusLine], [ourLine(), ownLine]);
  });
  await check("a status line you set in Claude Code later is left alone", async () => {
    const later = { type: "command", command: "npx ccstatusline" };
    fs.writeFileSync(claudeCodeSettings, JSON.stringify({ ...codeSettings(), statusLine: later }));
    await reopenCode(); await untilLine(false, true);
    await choose("cc-main", "kimi-k2"); await untilEnv("ANTHROPIC_DEFAULT_MODEL", "kimi-k2");
    await choose("cc-main", "glm-4.6"); await untilEnv("ANTHROPIC_DEFAULT_MODEL", "glm-4.6");
    await page("await window.modelBridge.configureClaudeCode();");
    assert.deepEqual(codeSettings().statusLine, later);
    await click("#disconnect-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Not connected'", "Claude Code to show as not connected");
    assert.deepEqual([codeSettings(), "ownStatusLine" in appSettings()], [{ statusLine: later }, false]);
    // Off while not connected is saved only, and the checks below start from a connected file without a status line.
    await untilLine(true, true);
    await click("#cc-status-line-on"); await untilLine(false, true);
    assert.deepEqual([codeSettings(), appSettings().claudeCodeStatusLine], [{ statusLine: later }, false]);
    fs.writeFileSync(claudeCodeSettings, "{}");
    await click("#configure-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Connected'", "Claude Code to show as connected");
    assert.equal("statusLine" in codeSettings(), false);
  });
  await check("the Disconnect button removes those settings again", async () => {
    await click("#disconnect-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Not connected'", "Claude Code to show as not connected");
    assert.deepEqual(JSON.parse(fs.readFileSync(claudeCodeSettings, "utf8")), {});
    assert.equal(await page("return document.getElementById('disconnect-claude-code').disabled;"), true);
  });
  await check("a model chosen while Claude Code is not connected is written when it is configured", async () => {
    await choose("cc-sonnet", "deepseek-r1");
    await until("document.getElementById('toast').textContent.startsWith('Saved. Configure')", "the choice to be saved");
    assert.deepEqual(JSON.parse(fs.readFileSync(claudeCodeSettings, "utf8")), {});
    await click("#configure-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Connected'", "Claude Code to show as connected");
    const env = codeEnv();
    assert.deepEqual([env.ANTHROPIC_DEFAULT_SONNET_MODEL, env.ANTHROPIC_DEFAULT_MODEL, env.CLAUDE_CODE_SUBAGENT_MODEL, env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE], ["deepseek-r1", "glm-4.6", "kimi-k2", undefined]);
    await click("#disconnect-claude-code");
    await until("document.getElementById('claude-code-state').textContent === 'Not connected'", "Claude Code to show as not connected");
    assert.deepEqual(JSON.parse(fs.readFileSync(claudeCodeSettings, "utf8")), {});
  });
  await check("a request for a model that is not set up is listed in Requests as not routed, and not counted in Usage", async () => {
    const response = await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "x-model-bridge-client": "claude-code" }, body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 64, messages: [{ role: "user", content: "Title this chat." }] }) });
    assert.equal(response.status, 404);
    assert.match((await response.json()).error.message, /no enabled model called "claude-haiku-5-5"\. .*Claude Code page/);
    await tab("requests");
    const row = "[...document.querySelectorAll('#log-body tr')].find((item) => item.cells[1].textContent === 'claude-haiku-5-5')";
    await until(`${row}?.cells[2].textContent === 'Not routed'`, "the request to be listed as not routed");
    assert.match(await page(`return ${row}.cells[8].textContent;`), /no enabled model called/);
    assert.equal((await page("return window.modelBridge.listUsage();")).some((item) => item.model === "claude-haiku-5-5"), false);
  });
  // ---------- a model's output limit and context window ----------
  const gemma = async () => (await page("return window.modelBridge.getState();")).profiles.find((profile) => profile.label === "Ollama").models.find((item) => item.desktopModelId === "gemma3:27b");
  const ask = async (body) => {
    const response = await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model: "gemma3:27b", stream: false, ...body }) });
    return { status: response.status, json: await response.json() };
  };
  await check("a model's output limit and context window are set in its window and shown on its row", async () => {
    await tab("models");
    assert.match(await text('.mm-row[data-alias="qwen3-coder"] .mm-name'), /output up to 8,192.*32,768-token window/);
    await click('.mm-row[data-alias="gemma3:27b"] [data-action=edit]');
    assert.deepEqual(await page("return ['m-max-output', 'm-context'].map((id) => document.getElementById(id).value);"), ["", ""]);
    // "8" typed for 8K is not a context window.
    await page("document.getElementById('m-max-output').value = '2048'; document.getElementById('m-context').value = '8';");
    await click("#m-save"); await wait(400);
    assert.equal(await page("return document.getElementById('model-modal').classList.contains('hidden');"), false, "the window stays open on a value that is out of range");
    assert.equal((await gemma()).contextWindow, undefined);
    // The rule does not depend on the form: the app refuses the value however it arrives.
    const ollama = (await page("return window.modelBridge.getState();")).profiles.find((item) => item.label === "Ollama");
    const broken = { ...ollama, models: ollama.models.map((item) => item.desktopModelId === "gemma3:27b" ? { ...item, contextWindow: 8 } : item) };
    assert.equal(await page(`try { await window.modelBridge.saveProfile(${JSON.stringify(broken)}); return ""; } catch (error) { return error.message; }`), "Context window must be a whole number between 1024 and 10000000.");
    await page("document.getElementById('m-context').value = '8192';");
    await click("#m-save");
    await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
    assert.deepEqual([(await gemma()).maxOutputTokens, (await gemma()).contextWindow], [2048, 8192]);
    assert.match(await text('.mm-row[data-alias="gemma3:27b"] .mm-name'), /output up to 2,048.*8,192-token window/);
    await click('.mm-row[data-alias="gemma3:27b"] [data-action=edit]');
    assert.deepEqual(await page("return ['m-max-output', 'm-context'].map((id) => document.getElementById(id).value);"), ["2048", "8192"]);
    await click("#model-modal [data-close]");
  });
  await check("a request for more output than the limit reaches the provider lowered, and a prompt too long for the window never reaches it", async () => {
    const short = await ask({ max_tokens: 32000, messages: [{ role: "user", content: "Say hello." }] });
    assert.equal(short.status, 200);
    assert.deepEqual([received[received.length - 1].model, received[received.length - 1].max_tokens], ["gemma3:27b", 2048]);
    const calls = received.length;
    const long = await ask({ max_tokens: 32000, messages: [{ role: "user", content: "word ".repeat(8000) }] });
    assert.equal(long.status, 400);
    assert.match(long.json.error.message, /^prompt is too long: \d+ tokens > 7168 maximum/);
    assert.equal(received.length, calls, "the provider must not be called");
    await tab("requests");
    await until("document.getElementById('log-body').textContent.includes('prompt is too long')", "the refused request to be listed");
  });
  // ---------- request inspector ----------
  const inspectSwitch = "[data-setting=inspectRequests]";
  const savedSetting = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8"))[name];
  const viewButtons = () => count("#log-body [data-action=inspect]");
  const part = async (name) => { await click(`#inspect-tabs [data-part=${name}]`); return text("#inspect-text"); };
  await check("the inspector is off at first, and no request has contents to view", async () => {
    await tab("requests");
    assert.equal(await page(`return document.querySelector(${JSON.stringify(inspectSwitch)}).checked;`), false);
    assert.deepEqual([(await page("return window.modelBridge.getState();")).settings.inspectRequests, await viewButtons()], [false, 0]);
    assert.deepEqual(await hiddenParts("inspect-note"), [true]);
  });
  await check("with the inspector on, a request's contents can be read in four parts, and the gateway key is hidden", async () => {
    await click(inspectSwitch); await wait(300);
    assert.equal(savedSetting("inspectRequests"), true);
    assert.deepEqual(await hiddenParts("inspect-note"), [false]);
    const rows = await count("#log-body tr");
    assert.equal((await messages("devstral", token)).status, 200);
    await until(`document.querySelectorAll('#log-body tr').length === ${rows + 1} && document.querySelector('#log-body tr [data-action=inspect]')`, "the new request with its View button");
    assert.equal(await viewButtons(), 1, "only requests made while the inspector is on have contents");
    await click("#log-body tr [data-action=inspect]");
    assert.deepEqual(await hiddenParts("inspect-modal"), [false]);
    assert.match(await text("#inspect-sub"), /^qwen3-coder · in place of devstral · 200 · /);
    const client = await text("#inspect-text");
    assert.match(client, /^POST \/v1\/messages\n/);
    assert.match(client, /\nauthorization: \[hidden\]\n/);
    assert.equal(client.includes(token), false, "the gateway key must not be shown");
    assert.match(client, /"model": "devstral"/);
    const sent = await part("sent");
    assert.match(sent, /^── devstral \(mistralai\/devstral-small-2\) on LM Studio · HTTP 503 · 2 attempts ──\nPOST http:\/\/localhost:43995\/lm\/v1\/chat\/completions\n/);
    assert.match(sent, /\n── qwen3-coder \(qwen3-coder:30b\) on Ollama · HTTP 200 ──\n/);
    const answered = await part("received");
    assert.match(answered, /Model is still loading\./);
    assert.match(answered, /data: \[DONE\]/);
    assert.match(await part("answer"), /"text": "The gateway translated this request and streamed the answer back\. "/);
    await page("navigator.clipboard.writeText = async (copied) => { window.copiedText = copied; };");
    await click("#inspect-copy");
    await until("window.copiedText", "the shown part to be copied");
    assert.equal(await page("return window.copiedText;"), await text("#inspect-text"));
    await part("sent");
    await shot("request-inspector");
    await click("#inspect-modal [data-close]");
  });
  await check("a request whose contents are no longer kept says so", async () => {
    assert.equal((await messages("qwen3-coder", token)).status, 200);
    await until("document.querySelectorAll('#log-body [data-action=inspect]').length === 2", "a second request with contents");
    // Clearing the list in the app drops every kept content, as newer requests eventually do.
    await page("await window.modelBridge.clearLog();");
    await click("#log-body tr [data-action=inspect]");
    await until("document.getElementById('toast').textContent.startsWith('The contents of this request are no longer kept')", "the message that the contents are gone");
    assert.deepEqual([await hiddenParts("inspect-modal"), await viewButtons()], [[true], 1]);
  });
  await check("switching the inspector off deletes every kept content, and later requests keep none", async () => {
    assert.equal((await messages("qwen3-coder", token)).status, 200);
    await until("document.querySelectorAll('#log-body [data-action=inspect]').length === 2", "a request with contents");
    const id = (await page("return window.modelBridge.listLog();"))[0].id;
    assert.notEqual(await page(`return window.modelBridge.getLogDetail(${JSON.stringify(id)});`), null);
    await click(inspectSwitch); await wait(300);
    assert.deepEqual([savedSetting("inspectRequests"), await viewButtons()], [false, 0]);
    assert.equal(await page(`return window.modelBridge.getLogDetail(${JSON.stringify(id)});`), null);
    assert.deepEqual(await hiddenParts("inspect-note"), [true]);
    const rows = await count("#log-body tr");
    assert.equal((await messages("qwen3-coder", token)).status, 200);
    await until(`document.querySelectorAll('#log-body tr').length === ${rows + 1}`, "the request to be listed");
    assert.equal(await viewButtons(), 0);
  });
  // ---------- provider list file ----------
  const listFile = path.join(dataDir, "providers.json");
  const asked = { questions: [], answer: 1, file: listFile };
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [asked.file] });
  dialog.showMessageBox = async (_owner, options) => { asked.questions.push(options); return { response: asked.answer }; };
  const savedProfiles = async () => (await page("return window.modelBridge.getState();")).profiles;
  const provider = async (label) => (await savedProfiles()).find((profile) => profile.label === label);
  const cardOf = (label) => `[...document.querySelectorAll('.provider-config-card')].find((item) => item.querySelector('.pc-name').textContent === ${JSON.stringify(label)})`;
  const toastStarts = (start) => until(`document.getElementById('toast').textContent.startsWith(${JSON.stringify(start)})`, `the message "${start}…"`);
  let openRouter;
  await check("Export list saves every provider and model to a file that holds no key", async () => {
    let options;
    dialog.showSaveDialog = async (_owner, given) => { options = given; return { canceled: false, filePath: listFile }; };
    await tab("providers"); await click("#export-providers");
    await toastStarts("Exported 5 providers");
    assert.match(await text("#toast"), /^Exported 5 providers and 11 models to .+providers\.json\. API keys are not in the file\.$/);
    assert.match(options.defaultPath, /^model-bridge-providers-\d{4}-\d{2}-\d{2}\.json$/);
    const raw = fs.readFileSync(listFile, "utf8"); const list = JSON.parse(raw);
    assert.deepEqual([list.format, list.version, list.providers.map((item) => item.models.length)], ["model-bridge-providers", 1, [6, 1, 2, 1, 1]]);
    const ciphertexts = JSON.parse(fs.readFileSync(path.join(dataDir, "profiles.json"), "utf8")).profiles.map((profile) => profile.secretCiphertext).filter(Boolean);
    assert.equal(ciphertexts.length, 3);
    assert.equal([...ciphertexts, "demo-key-not-real", "secretCiphertext", "hasKey", token].some((value) => raw.includes(value)), false);
  });
  await check("Import list asks before it adds anything, and adds nothing when the answer is no", async () => {
    openRouter = await provider("OpenRouter");
    await page(`window.confirm = () => true; ${cardOf("OpenRouter")}.querySelector('[data-action=delete]').click();`);
    await until("document.querySelectorAll('.provider-config-card').length === 4", "the provider to be deleted");
    await click("#import-providers");
    for (let i = 0; i < 50 && !asked.questions.length; i++) await wait(100);
    await wait(300);
    const [question] = asked.questions;
    assert.deepEqual([asked.questions.length, question.buttons, question.cancelId], [1, ["Import", "Cancel"], 1]);
    assert.equal(question.message, "Add 1 provider and 2 models to Model Bridge?");
    assert.match(question.detail, /OpenRouter — https:\/\/openrouter\.ai\/api\/v1\/chat\/completions \(2 models, needs an API key\)/);
    assert.equal((await savedProfiles()).length, 4);
  });
  await check("Import list adds the missing provider with its id and without a key, and its models are not listed yet", async () => {
    asked.answer = 0;
    await click("#import-providers");
    await toastStarts("Imported 1 provider");
    assert.equal(await text("#toast"), "Imported 1 provider and 2 models. 1 provider needs an API key: enter it on its card in Providers.");
    const added = await provider("OpenRouter");
    assert.deepEqual([added.id, added.hasKey, added.enabled, added.models.map((item) => item.desktopModelId), added.headers], [openRouter.id, false, true, ["kimi-k2", "glm-4.6"], { "X-Title": "Model Bridge" }]);
    assert.equal(await count(".provider-config-card"), 5);
    assert.match(await page(`return ${cardOf("OpenRouter")}.textContent;`), /API key missing/);
    assert.equal(await text("#models-badge"), "7");
    assert.equal((await listedAliases(token)).some((alias) => /kimi|glm/.test(alias)), false);
    const target = path.join(dataDir, "export-without-keyless.json");
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    assert.equal((await page("return window.modelBridge.exportConfig();")).models, 7);
    assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).inferenceModels.length, 7);
  });
  // ---------- setup check ----------
  const checkRows = () => page("return [...document.querySelectorAll('#check-groups .sc-row')].map((row) => `${row.dataset.level} ${row.dataset.check}`);");
  const checkRow = (id) => `document.querySelector('#check-groups .sc-row[data-check=${JSON.stringify(id)}]')`;
  const rowText = (id, part) => page(`return ${checkRow(id)}.querySelector('.sc-${part}').textContent;`);
  const recheck = async () => { await page("document.getElementById('check-groups').dataset.checked = '';"); await click("#check-refresh"); await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run"); };
  await check("the setup check says what is not ready, and why", async () => {
    // The request list was cleared by an earlier step, so a background request for a model that is not set up is sent again.
    const unrouted = await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "x-model-bridge-client": "claude-code" }, body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 64, messages: [{ role: "user", content: "Title this chat." }] }) });
    assert.equal(unrouted.status, 404);
    await tab("check");
    await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run");
    assert.equal(await text("#page-title"), "Setup check");
    assert.equal(await text("#check-overall"), "Partly ready");
    const rows = await checkRows();
    for (const expected of ["ok gateway", "ok key-storage", "ok models", "warn provider-key:OpenRouter", "info claude-code", "warn job:main", "warn job:subagents", "info desktop", "warn not-routed"]) assert.ok(rows.includes(expected), `${expected} in ${rows.join(", ")}`);
    assert.equal(rows.some((row) => row.startsWith("fail")), false, rows.join(", "));
    assert.equal(await rowText("models", "title"), "7 models can be used");
    assert.equal(await rowText("provider-key:OpenRouter", "detail"), "Its 2 models are not offered to Claude Desktop or Claude Code until you enter the key on its card.");
    assert.match(await rowText("not-routed", "detail"), /^Asked for: claude-haiku-5-5 \(1\)\./);
    assert.equal(await page(`return ${checkRow("gateway")}.querySelector('[data-action=fix]');`), null, "a check that is fine has no button");
    await shot("setup-check");
  });
  await check("a check's button opens the page where it is fixed", async () => {
    assert.equal(await page(`return ${checkRow("provider-key:OpenRouter")}.querySelector('[data-action=fix]').textContent;`), "Open Providers");
    await page(`${checkRow("provider-key:OpenRouter")}.querySelector('[data-action=fix]').click();`);
    await until("document.getElementById('page-title').textContent === 'Providers'", "the Providers page to open");
    await tab("check");
    await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run again");
  });
  await check("Copy report copies every check without any key", async () => {
    await page("window.__copied = []; navigator.clipboard.writeText = async (value) => { window.__copied.push(value); };");
    await click("#check-copy");
    await until("window.__copied.length === 1", "the report to be copied");
    const report = (await page("return window.__copied[0];"));
    assert.deepEqual(report.split("\n").slice(0, 5), ["Model Bridge setup check", `Version: ${appVersion}`, `System: ${process.platform} ${process.arch}`, report.split("\n")[3], "Result: Partly ready"]);
    assert.ok(report.includes("\n- Problem: OpenRouter has no API key. Its 2 models"), report);
    assert.ok(report.includes("\n- OK: The gateway is running. http://127.0.0.1:4317 answers, with 7 models."), report);
    assert.equal([token, "demo-key-not-real"].some((value) => report.includes(value)), false);
    assert.equal(await text("#toast"), "Copied the setup check. It holds no API key.");
  });
  await check("Claude Code with an old gateway key makes the check Not ready, and a settings file that cannot be read is named", async () => {
    const before = fs.readFileSync(claudeCodeSettings, "utf8");
    try {
      fs.writeFileSync(claudeCodeSettings, JSON.stringify({ env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${GATEWAY}`, ANTHROPIC_AUTH_TOKEN: "an-old-key", ANTHROPIC_DEFAULT_HAIKU_MODEL: "their-model" } }));
      await recheck();
      assert.equal(await text("#check-overall"), "Not ready");
      const rows = await checkRows();
      assert.ok(rows.includes("fail claude-code") && rows.includes("warn job-file:haiku"), rows.join(", "));
      assert.equal(await rowText("claude-code", "title"), "Claude Code has an old gateway key");
      assert.equal(await rowText("job-file:haiku", "detail"), "Model Bridge has qwen3-coder; the file has their-model. Choose Configure CLI and IDE on the Claude Code page to write it again.");
      assert.equal(await page(`return ${checkRow("claude-code")}.querySelector('[data-action=fix]').textContent;`), "Open Claude Code");
      fs.writeFileSync(claudeCodeSettings, '{ "env": { "MY_KEY": "sk-mine" } oops');
      await recheck();
      assert.equal(await page(`return ${checkRow("claude-code")}.dataset.level;`), "warn");
      const detail = await rowText("claude-code", "detail");
      assert.ok(detail.endsWith(`settings.json: It is not valid JSON. Model Bridge does not change the file until it is fixed.`), detail);
      assert.equal([os.homedir(), "sk-mine"].some((value) => detail.includes(value)), false, detail);
    } finally { fs.writeFileSync(claudeCodeSettings, before); }
    await recheck();
    assert.equal(await text("#check-overall"), "Partly ready");
  });
  await check("Test every model sends one short request to each model you can use, and shows each answer", async () => {
    // Gemini's address is a real one, so it is switched off: only the loopback servers may be called.
    await tab("providers");
    await page(`${cardOf("Google Gemini")}.querySelector('[data-action=toggle]').click();`);
    await until(`${cardOf("Google Gemini")}.querySelector('[data-action=toggle]').textContent === 'Enable'`, "Gemini to be switched off");
    try {
      const usable = (await savedProfiles()).filter((profile) => profile.enabled && (profile.auth === "none" || profile.hasKey)).flatMap((profile) => profile.models.filter((item) => item.enabled).map((item) => ({ alias: item.desktopModelId, url: profile.upstreamBaseUrl })));
      assert.ok(usable.length > 0 && usable.every((item) => /^http:\/\/(127\.0\.0\.1|localhost):43995\//.test(item.url)), `only loopback models may be tested: ${JSON.stringify(usable)}`);
      await tab("check");
      const calls = received.length;
      await click("#check-test-all");
      await until(`document.querySelectorAll('#check-test-body tr[data-result]').length === ${usable.length}`, "every model to be tested");
      await until("!document.getElementById('check-test-all').disabled", "the test to finish");
      assert.equal(received.length - calls, usable.length);
      assert.equal(await page("return document.getElementById('check-test-wrap').offsetParent !== null;"), true, "the results table is shown");
      const results = await page("return Object.fromEntries([...document.querySelectorAll('#check-test-body tr')].map((row) => [row.dataset.alias, `${row.dataset.result} ${row.cells[2].textContent}`]));");
      assert.deepEqual(Object.keys(results).sort(), usable.map((item) => item.alias).sort());
      assert.match(results["qwen3-coder"], /^ok Answered in .+: ready$/);
      assert.match(results["phi-mini"], /^failed HTTP 404: /);
      assert.match(results.devstral, /^failed HTTP 503: /);
    } finally {
      await tab("providers");
      await page(`${cardOf("Google Gemini")}.querySelector('[data-action=toggle]').click();`);
      await until(`${cardOf("Google Gemini")}.querySelector('[data-action=toggle]').textContent === 'Disable'`, "Gemini to be switched on again");
    }
  });
  await check("with the gateway stopped the check is Not ready, and its button starts the gateway", async () => {
    await click("#toggle-gateway");
    await until("document.getElementById('status-text').textContent === 'Stopped'", "the gateway to stop");
    try {
      await tab("check");
      await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run");
      assert.equal(await text("#check-overall"), "Not ready");
      assert.deepEqual([await page(`return ${checkRow("gateway")}.dataset.level;`), await rowText("gateway", "title")], ["fail", "The gateway is stopped"]);
      assert.equal(await page(`return ${checkRow("gateway")}.querySelector('[data-action=fix]').textContent;`), "Start gateway");
      await page("document.getElementById('check-groups').dataset.checked = '';");
      await page(`${checkRow("gateway")}.querySelector('[data-action=fix]').click();`);
      await until("document.getElementById('status-text').textContent === 'Running'", "the gateway to start");
      await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run again");
      assert.equal(await page(`return ${checkRow("gateway")}.dataset.level;`), "ok");
    } finally {
      if (await text("#status-text") !== "Running") { await click("#toggle-gateway"); await until("document.getElementById('status-text').textContent === 'Running'", "the gateway to start again"); }
    }
  });

  // ---------- images for models that cannot read them ----------
  const imageRequest = async (alias) => (await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: alias, max_tokens: 512, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } }, { type: "text", text: "What does this screenshot say?" }] }] }) })).status;
  const savedModel = async (alias) => (await savedProfiles()).flatMap((profile) => profile.models).find((item) => item.desktopModelId === alias);
  const imageModel = async () => (await page("return window.modelBridge.getState();")).settings.imageModel;
  const describeWith = async (alias) => { await page(`const select = document.getElementById('image-model'); select.value = ${JSON.stringify(alias)}; select.dispatchEvent(new Event('change'));`); for (let i = 0; i < 40 && (await imageModel() ?? "") !== alias; i++) await wait(100); };
  const setReadsImages = async (alias, on) => {
    await tab("models"); await click(`.mm-row[data-alias="${alias}"] [data-action=edit]`);
    await page(`document.getElementById('m-images').checked = ${on};`); await click("#m-save");
    await until("document.getElementById('model-modal').classList.contains('hidden')", "the model window to close");
  };
  await check("a model can be marked as one that cannot read images", async () => {
    await tab("models"); await click('.mm-row[data-alias="deepseek-r1"] [data-action=edit]');
    assert.equal(await page("return document.getElementById('m-images').checked;"), true, "a model reads images unless it is switched off");
    await click("[data-close]");
    await setReadsImages("deepseek-r1", false);
    assert.equal((await savedModel("deepseek-r1")).readsImages, false);
    assert.match(await text('.mm-row[data-alias="deepseek-r1"] .mm-name'), /No images/);
    assert.doesNotMatch(await text('.mm-row[data-alias="qwen3-coder"] .mm-name'), /No images/);
  });
  await check("Describe images with offers only your models that read images, and saves the choice", async () => {
    await click('.mm-row[data-alias="llava"] [data-action=toggle]');
    await until(`document.querySelector('.mm-row[data-alias="llava"] [data-action=toggle]').textContent === 'Disable'`, "llava to be switched on");
    const options = await page("return [...document.getElementById('image-model').options].map((option) => [option.value, option.textContent]);");
    assert.deepEqual(options[0], ["", "Not set"]);
    const offered = options.map(([value]) => value);
    assert.ok(offered.includes("llava") && offered.includes("qwen3-coder"), offered.join(", "));
    assert.equal(offered.includes("deepseek-r1"), false, "a model that cannot read images cannot describe them");
    assert.equal(offered.includes("kimi-k2"), false, "a model of a provider without its key is not offered");
    await describeWith("llava");
    assert.equal(await imageModel(), "llava");
    await assert.rejects(page("return window.modelBridge.setImageModel('deepseek-r1');"), /deepseek-r1 cannot read images, so it cannot describe them\./);
    await assert.rejects(page("return window.modelBridge.setImageModel('claude-opus-5-5');"), /"claude-opus-5-5" is not one of your models\./);
    assert.equal(await imageModel(), "llava");
    await shot("describe-images");
  });
  await check("an image sent to a model that cannot read images is described by the chosen model, and both requests are listed", async () => {
    const from = received.length;
    assert.equal(await imageRequest("deepseek-r1"), 200);
    const calls = received.slice(from);
    assert.deepEqual(calls.map((body) => body.model), ["llava:13b", "deepseek-r1:32b"]);
    assert.equal(calls[0].messages[0].content[0].image_url.url, "data:image/png;base64,iVBORw0KGgo=");
    const sent = JSON.stringify(calls[1].messages);
    assert.ok(sent.includes("[Image described by llava, because deepseek-r1 cannot read images: ready]") && !sent.includes("image_url"), sent);
    await tab("requests");
    const rows = await page("return [...document.querySelectorAll('#log-body tr')].slice(0, 2).map((row) => row.textContent);");
    assert.match(rows[0], /deepseek-r1.*1 image described/);
    assert.match(rows[1], /llava.*Describes an image for deepseek-r1/);
    // The same image is described once.
    const again = received.length;
    assert.equal(await imageRequest("deepseek-r1"), 200);
    assert.deepEqual(received.slice(again).map((body) => body.model), ["deepseek-r1:32b"]);
    // With a model that describes images, the setup check has nothing to say about them.
    await tab("check");
    await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run");
    assert.equal(await page(`return Boolean(${checkRow("image-model")});`), false);
  });
  await check("with no model chosen, the image is replaced by a note, and the setup check says so", async () => {
    await tab("models");
    await describeWith("");
    assert.equal(await imageModel(), undefined);
    const from = received.length;
    assert.equal(await imageRequest("deepseek-r1"), 200);
    assert.deepEqual(received.slice(from).map((body) => body.model), ["deepseek-r1:32b"]);
    assert.ok(JSON.stringify(received[received.length - 1].messages).includes("[Image left out: deepseek-r1 cannot read images, and no model is chosen to describe images on Model Bridge's Models page.]"));
    await tab("requests");
    assert.match(await page("return document.querySelector('#log-body tr').textContent;"), /1 image left out/);
    await tab("check");
    await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run");
    assert.deepEqual([await page(`return ${checkRow("image-model")}.dataset.level;`), await rowText("image-model", "title")], ["info", "Images sent to deepseek-r1 are left out"]);
  });
  await check("Reads images switched back on is saved as the default", async () => {
    try {
      // Each window shows its model's own choice, not the last one the box held.
      await tab("models");
      for (const [alias, reads] of [["qwen3-coder", true], ["deepseek-r1", false], ["qwen3-coder", true]]) {
        await click(`.mm-row[data-alias="${alias}"] [data-action=edit]`);
        assert.equal(await page("return document.getElementById('m-images').checked;"), reads, `the window for ${alias}`);
        await click("[data-close]");
      }
      await setReadsImages("deepseek-r1", true);
      assert.equal("readsImages" in await savedModel("deepseek-r1"), false);
      assert.doesNotMatch(await text('.mm-row[data-alias="deepseek-r1"] .mm-name'), /No images/);
    } finally {
      // Later steps count the models clients can use, so llava is switched off again.
      await tab("models");
      if ((await savedModel("llava")).enabled) {
        await click('.mm-row[data-alias="llava"] [data-action=toggle]');
        await until(`document.querySelector('.mm-row[data-alias="llava"] [data-action=toggle]').textContent === 'Enable'`, "llava to be switched off");
      }
    }
  });
  await check("an imported provider can be changed before it has a key, and its models are listed once the key is saved", async () => {
    await tab("models");
    assert.match(await page(`return ${group("OpenRouter")}.querySelector('.mm-group-title').textContent;`), /API key missing$/);
    await click('.mm-row[data-alias="glm-4.6"] [data-action=toggle]');
    await until(`document.querySelector('.mm-row[data-alias="glm-4.6"]').classList.contains('off')`, "the model to be switched off");
    assert.equal((await provider("OpenRouter")).hasKey, false);
    await tab("providers");
    await page(`const card = ${cardOf("OpenRouter")}; card.querySelector('input[type=password]').value = 'demo-key-not-real'; card.querySelector('[data-action=save]').click();`);
    await toastStarts("Saved OpenRouter.");
    assert.equal((await provider("OpenRouter")).hasKey, true);
    assert.equal(await text("#models-badge"), "8");
    assert.deepEqual((await listedAliases(token)).filter((alias) => /kimi|glm/.test(alias)), ["kimi-k2"]);
  });
  await check("importing the same list again adds nothing and asks nothing", async () => {
    const questions = asked.questions.length;
    await click("#import-providers");
    await toastStarts("Everything in this file is already in your list.");
    assert.deepEqual([asked.questions.length, (await savedProfiles()).length], [questions, 5]);
  });
  await check("a file that is not a provider list is refused, and the message says what it is", async () => {
    asked.file = path.join(dataDir, "export.json"); // the Claude Desktop configuration saved by an earlier check
    await click("#import-providers");
    await until("document.getElementById('toast').classList.contains('error')", "the refusal");
    assert.equal(await text("#toast"), "This is a Claude Desktop configuration file. Import it in Claude Desktop, not here.");
    assert.equal((await savedProfiles()).length, 5);
  });
  await check("a file far larger than any provider list is refused without being read", async () => {
    const list = JSON.parse(fs.readFileSync(listFile, "utf8"));
    asked.file = path.join(dataDir, "large.json");
    fs.writeFileSync(asked.file, JSON.stringify({ ...list, providers: [{ ...list.providers[0], id: "", label: "Large", upstreamBaseUrl: "http://127.0.0.1:9/v1", models: [] }], padding: "x".repeat(2 * 1024 * 1024) }));
    const questions = asked.questions.length;
    await click("#import-providers");
    await toastStarts("This file is too large");
    assert.equal(await text("#toast"), "This file is too large to be a provider list.");
    assert.deepEqual([asked.questions.length, (await savedProfiles()).length], [questions, 5]);
  });
  // ---------- web search for your models ----------
  const searchModel = async () => (await page("return window.modelBridge.getState();")).settings.searchModel;
  const searchWith = async (alias) => { await page(`const select = document.getElementById('search-model'); select.value = ${JSON.stringify(alias)}; select.dispatchEvent(new Event('change'));`); for (let i = 0; i < 40 && (await searchModel() ?? "") !== alias; i++) await wait(100); };
  // What Claude Code sends when its main model calls WebSearch.
  const searchRequest = async (alias) => (await fetch(`http://127.0.0.1:${GATEWAY}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: alias, max_tokens: 128000, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }], messages: [{ role: "user", content: [{ type: "text", text: "Perform a web search for the query: model bridge release" }] }] }) })).json();
  await check("Search the web with offers only your models whose provider can search, and saves the choice", async () => {
    await tab("models");
    const options = await page("return [...document.getElementById('search-model').options].map((option) => [option.value, option.textContent]);");
    assert.deepEqual(options, [["", "Not set"], ["gemini-pro", "Gemini 3 Pro (gemini-pro)"], ["kimi-k2", "Kimi K2 (kimi-k2)"]]);
    await searchWith("kimi-k2");
    assert.equal(await searchModel(), "kimi-k2");
    await assert.rejects(page("return window.modelBridge.setSearchModel('qwen3-coder');"), /qwen3-coder cannot search the web\. Models from OpenAI \(Responses format\), Anthropic, Google Gemini and OpenRouter can\./);
    await assert.rejects(page("return window.modelBridge.setSearchModel('claude-opus-5-5');"), /"claude-opus-5-5" is not one of your models\./);
    assert.equal(await searchModel(), "kimi-k2");
    await shot("web-search");
  });
  await check("a search asked of a model that cannot search is run by the chosen model, and listed for the model that asked", async () => {
    // A search model on loopback, so no real provider is asked.
    const scout = { label: "Search (local)", providerPreset: "openrouter", apiFormat: "openai", auth: "none", upstreamBaseUrl: `http://127.0.0.1:${UP}/search/v1`, models: [model("web-scout", "scout", { displayName: "Web Scout" })] };
    await page(`await window.modelBridge.saveProfile(${JSON.stringify(scout)});`);
    // The page reads the providers again, as it does after a restart.
    await page("location.reload();"); await wait(900);
    try {
      await tab("models");
      await searchWith("web-scout");
      assert.equal(await searchModel(), "web-scout");
      const from = received.length;
      const answer = await searchRequest("qwen3-coder");
      assert.deepEqual(received.slice(from).map((body) => [body.model, body.tools]), [["scout", [{ type: "openrouter:web_search" }]]]);
      assert.deepEqual(answer.content.map((block) => block.type), ["server_tool_use", "web_search_tool_result", "text"]);
      assert.deepEqual([answer.content[1].content[0].url, answer.content[2].text], ["https://example.com/model-bridge", "Model Bridge 0.3 came out this week."]);
      await tab("requests");
      assert.match(await page("return document.querySelector('#log-body tr').textContent;"), /web-scout.*Searches the web for qwen3-coder/);
      // A search the chosen model is asked for itself is listed as its own.
      await searchRequest("web-scout");
      await tab("requests");
      const own = await page("return document.querySelector('#log-body tr').textContent;");
      assert.match(own, /web-scout.*Searches the web/);
      assert.doesNotMatch(own, /Searches the web for/);
    } finally {
      const id = (await savedProfiles()).find((profile) => profile.label === scout.label)?.id;
      if (id) await page(`await window.modelBridge.deleteProfile(${JSON.stringify(id)});`);
      await page("location.reload();"); await wait(900);
    }
  });
  await check("with no model chosen, a search asked of a model that cannot search is answered with a note, and the setup check says so", async () => {
    await tab("models");
    await searchWith("");
    assert.equal(await searchModel(), undefined);
    const from = received.length;
    const answer = await searchRequest("qwen3-coder");
    assert.equal(received.length, from, "no provider is asked");
    assert.deepEqual(answer.content, [{ type: "text", text: "No web search was done: qwen3-coder cannot search the web, and no model is chosen to search the web on Model Bridge's Models page." }]);
    await tab("requests");
    const row = await page("return document.querySelector('#log-body tr').textContent;");
    assert.match(row, /qwen3-coder.*No web search was done/);
    assert.doesNotMatch(row, /Searches the web/);
    await tab("check");
    await until("document.getElementById('check-groups').dataset.checked === 'yes'", "the setup check to run");
    assert.equal(await page(`return ${checkRow("web-search")}.dataset.level;`), "info");
    assert.match(await rowText("web-search", "title"), /^Web searches asked of .+ are not done$/);
    assert.match(await rowText("web-search", "detail"), /qwen3-coder.* cannot search the web, and no model is chosen to search for them\./);
    // With a model chosen that can search, the setup check has nothing to say about searches.
    await tab("models");
    await searchWith("kimi-k2");
    await tab("check");
    await recheck();
    assert.equal(await page(`return Boolean(${checkRow("web-search")});`), false);
    await tab("models");
    await searchWith("");
  });

  // ---------- a model that keeps failing is set aside ----------
  // A server on the local network that is overloaded, with the Ollama model as its fallback; both are on loopback here.
  const shakyProvider = { label: "Workstation (vLLM)", providerPreset: "vllm", apiFormat: "openai", auth: "none", upstreamBaseUrl: `http://127.0.0.1:${UP}/vllm/v1`, maxRetries: 0,
    models: [model("llama-70b", "llama-3.3-70b", { displayName: "Llama 3.3 70B", fallbacks: ["qwen3-coder"] })] };
  const shakyRow = "document.querySelector('.mm-row[data-alias=\"llama-70b\"]')";
  const setAside = async () => (await page("return window.modelBridge.getState();")).setAside.map((item) => item.alias);
  const modelsAsked = async (alias) => { const from = received.length; const answer = await messages(alias, token); return { status: answer.status, models: received.slice(from).map((body) => body.model) }; };
  await check("Settings has a switch that sets aside a model that keeps failing, and it is saved", async () => {
    await tab("settings");
    assert.equal(await page("return document.querySelector('[data-setting=setAsideFailingModels]').checked;"), false);
    await click("[data-setting=setAsideFailingModels]"); await wait(300);
    assert.equal(savedSetting("setAsideFailingModels"), true);
  });
  await check("a model that fails is set aside: its fallback answers at once, Models says until when, Requests notes it, and the setup check warns", async () => {
    await page(`await window.modelBridge.saveProfile(${JSON.stringify(shakyProvider)});`);
    await page("location.reload();"); await wait(900);
    assert.deepEqual(await modelsAsked("llama-70b"), { status: 200, models: ["llama-3.3-70b", "qwen3-coder:30b"] });
    assert.deepEqual(await setAside(), ["llama-70b"]);
    await tab("models");
    await until(`${shakyRow}?.querySelector('[data-action=use-again]')`, "the Use again button");
    assert.match(await page(`return ${shakyRow}.querySelector('.mm-name').textContent;`), /Set aside until \d\d:\d\d/);
    assert.match(await page(`return ${shakyRow}.querySelector('.mm-name .tag:last-child').title;`), /^Workstation \(vLLM\): Overloaded right now\.?$/);
    await page(`${shakyRow}.scrollIntoView({ block: "center" });`);
    await shot("set-aside");
    assert.deepEqual(await modelsAsked("llama-70b"), { status: 200, models: ["qwen3-coder:30b"] }, "the model set aside is not waited on");
    await tab("requests");
    assert.match(await page("return document.querySelector('#log-body tr').textContent;"), /qwen3-coder.*Answered in place of llama-70b.*llama-70b set aside/);
    await tab("check");
    await recheck();
    const row = "document.querySelector('#check-groups .sc-row[data-check^=\"set-aside:\"][data-check$=\":llama-70b\"]')";
    assert.deepEqual(await page(`return [${row}.dataset.level, ${row}.querySelector('.sc-title').textContent];`), ["warn", "llama-70b is set aside"]);
    assert.match(await page(`return ${row}.querySelector('.sc-detail').textContent;`), /^It failed: Workstation \(vLLM\): Overloaded right now\. Until \d{4}-\d\d-\d\d \d\d:\d\d, its fallbacks are tried before it\. Choose Use again on the Models page to try it first now\.$/);
    // The window shows it again after it is opened again.
    await page("location.reload();"); await wait(900);
    await tab("models");
    assert.equal(await page(`return Boolean(${shakyRow}.querySelector('[data-action=use-again]'));`), true);
    // A time that is already over when the page draws again, as after the computer slept, is not shown.
    await page("state.setAside = state.setAside.map((item) => ({ ...item, until: Date.now() - 1000 })); renderModels();");
    assert.equal(await page(`return Boolean(${shakyRow}.querySelector('[data-action=use-again]'));`), false, "a time already over is not shown");
    await page("location.reload();"); await wait(900);
    await tab("models");
    assert.equal(await page(`return Boolean(${shakyRow}.querySelector('[data-action=use-again]'));`), true);
    // The time is shortened in the page, to see the tag go when it runs out without waiting a minute; a reload reads the real time again.
    await page("state.setAside = state.setAside.map((item) => ({ ...item, until: Date.now() + 600 })); renderModels();");
    await until(`!${shakyRow}.querySelector('[data-action=use-again]')`, "the tag to go when its time runs out");
    await page("location.reload();"); await wait(900);
  });
  await check("Use again tries the model first at once; changing, switching or deleting its provider, or the setting off, ends the time too", async () => {
    try {
      await tab("models");
      await click(`.mm-row[data-alias="llama-70b"] [data-action=use-again]`);
      await until(`!${shakyRow}.querySelector('[data-action=use-again]')`, "Use again to go away");
      assert.match(await page(`return ${shakyRow}.querySelector('.mm-name').textContent;`), /^(?!.*Set aside)/);
      assert.deepEqual(await modelsAsked("llama-70b"), { status: 200, models: ["llama-3.3-70b", "qwen3-coder:30b"] });
      assert.deepEqual(await setAside(), ["llama-70b"], "it failed again");
      const id = (await savedProfiles()).find((profile) => profile.label === shakyProvider.label).id;
      await page(`await window.modelBridge.toggleProfile(${JSON.stringify(id)}, false); await window.modelBridge.toggleProfile(${JSON.stringify(id)}, true);`);
      assert.deepEqual(await setAside(), []);
      await modelsAsked("llama-70b");
      assert.deepEqual(await setAside(), ["llama-70b"]);
      await page(`await window.modelBridge.saveProfile({ ...${JSON.stringify(shakyProvider)}, id: ${JSON.stringify(id)} });`);
      assert.deepEqual(await setAside(), [], "a provider that was changed is tried first again");
      await modelsAsked("llama-70b");
      assert.deepEqual(await setAside(), ["llama-70b"]);
      await tab("settings");
      await click("[data-setting=setAsideFailingModels]");
      for (let i = 0; i < 40 && (await setAside()).length; i++) await wait(100);
      assert.deepEqual(await setAside(), []);
      assert.deepEqual(await modelsAsked("llama-70b"), { status: 200, models: ["llama-3.3-70b", "qwen3-coder:30b"] });
      assert.deepEqual(await setAside(), [], "with the setting off nothing is set aside");
      await tab("models");
      assert.equal(await page(`return Boolean(${shakyRow}.querySelector('[data-action=use-again]'));`), false);
      await tab("settings");
      await click("[data-setting=setAsideFailingModels]"); await wait(300);
      assert.equal(savedSetting("setAsideFailingModels"), true);
      await modelsAsked("llama-70b");
      assert.deepEqual(await setAside(), ["llama-70b"]);
      await page(`await window.modelBridge.deleteProfile(${JSON.stringify(id)});`);
      assert.deepEqual(await setAside(), [], "a deleted provider's models are not left set aside");
    } finally {
      if (!(await page("return window.modelBridge.getState();")).settings.setAsideFailingModels) { await tab("settings"); await click("[data-setting=setAsideFailingModels]"); await wait(300); }
      const id = (await savedProfiles()).find((profile) => profile.label === shakyProvider.label)?.id;
      if (id) await page(`await window.modelBridge.deleteProfile(${JSON.stringify(id)});`);
      await page("location.reload();"); await wait(900);
    }
  });
  // ---------- gateway port ----------
  const MOVED = 43996, BUSY = 43997;
  const healthOn = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; } };
  // Another program on the port: it takes connections and closes them at once, so nothing waits on it.
  const occupy = (port) => new Promise((resolve, reject) => { const server = require("node:net").createServer((socket) => socket.destroy()); server.once("error", reject); server.listen(port, "127.0.0.1", () => resolve(server)); });
  const release_ = (server) => new Promise((resolve) => server.close(() => resolve()));
  const setPort = async (value, { enter = false } = {}) => {
    await page(`const input = document.getElementById('gateway-port'); input.value = ${JSON.stringify(String(value))};`);
    if (enter) await page("document.getElementById('gateway-port').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));");
    else await click("#gateway-port-save");
  };
  const codeFile = () => fs.existsSync(claudeCodeSettings) ? fs.readFileSync(claudeCodeSettings, "utf8") : undefined;
  const backups = () => fs.readdirSync(path.dirname(claudeCodeSettings)).filter((name) => name.startsWith("settings.model-bridge-backup-")).length;
  const blockers = [];
  await check("Settings shows the gateway port, a port outside 1024 to 65535 is refused, and the same port changes nothing", async () => {
    await tab("settings");
    assert.equal(await page("return document.getElementById('gateway-port').value;"), "4317");
    await setPort(80);
    await toastStarts("Choose a port from 1024 to 65535.");
    assert.equal(savedSetting("gatewayPort"), 4317);
    await setPort(GATEWAY);
    await toastIs(`The gateway already uses port ${GATEWAY}.`);
    assert.deepEqual([await healthOn(GATEWAY), await text("#status-text")], [true, "Running"]);
  });
  await check("changing the port moves the gateway, Claude Code's settings and the next Claude Desktop export to it", async () => {
    await page("await window.modelBridge.setClaudeCodeStatusLine(true); await window.modelBridge.configureClaudeCode();");
    const before = backups();
    await tab("settings");
    await setPort(MOVED);
    await toastStarts(`The gateway now listens on port ${MOVED}.`);
    assert.equal(await text("#toast"), `The gateway now listens on port ${MOVED}. Claude Code's settings point at it now. Export the Claude Desktop configuration and import it again, so Claude Desktop uses the new port.`);
    assert.deepEqual([await healthOn(MOVED), await healthOn(GATEWAY)], [true, false]);
    assert.equal(savedSetting("gatewayPort"), MOVED);
    assert.equal(codeEnv().ANTHROPIC_BASE_URL, `http://127.0.0.1:${MOVED}`);
    assert.equal(codeEnv().ANTHROPIC_AUTH_TOKEN, token);
    assert.deepEqual(codeSettings().statusLine, ourLine(MOVED));
    assert.equal(backups(), before, "no copy of a file that holds the gateway key");
    assert.match(await text("#status-sub"), new RegExp(`on 127\\.0\\.0\\.1:${MOVED}$`));
    assert.equal(await text("#dash-gateway-sub"), `http://127.0.0.1:${MOVED}`);
    const models = await fetch(`http://127.0.0.1:${MOVED}/v1/models`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(models.status, 200);
    const target = path.join(dataDir, "export-moved.json");
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    await tab("desktop");
    await click("#export-config"); await wait(700);
    assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).inferenceGatewayBaseUrl, `http://127.0.0.1:${MOVED}`);
    await tab("check");
    await recheck();
    assert.match(await page("return document.querySelector('#check-groups [data-check=gateway] .sc-detail').textContent;"), new RegExp(`^http://127\\.0\\.0\\.1:${MOVED} answers, with \\d+ models\\.$`));
    assert.equal(await page("return document.querySelector('#check-groups [data-check=claude-code] .sc-title').textContent;"), "Claude Code is connected");
  });
  await check("a port another program listens on is refused, and the gateway stays where it was", async () => {
    blockers.push(await occupy(BUSY));
    await tab("settings");
    await setPort(BUSY);
    await toastStarts(`Port ${BUSY} is already in use`);
    assert.match(await text("#toast"), new RegExp(`^Port ${BUSY} is already in use by another program\\. Choose another port, such as \\d+\\.$`));
    assert.equal(savedSetting("gatewayPort"), MOVED);
    assert.equal(await healthOn(MOVED), true);
    assert.equal(codeEnv().ANTHROPIC_BASE_URL, `http://127.0.0.1:${MOVED}`);
    assert.equal(await page("return document.getElementById('gateway-port').value;"), String(MOVED), "the field shows the port in use again");
  });
  await check("a port taken when the gateway starts is named with a free one, the setup check opens Settings, and changing the port starts it", async () => {
    try {
      await click("#toggle-gateway");
      await until("document.getElementById('status-text').textContent === 'Stopped'", "the gateway to stop");
      blockers.push(await occupy(MOVED));
      await click("#toggle-gateway");
      await until("document.getElementById('status-text').textContent === 'Could not start'", "the gateway to fail to start");
      const error = await text("#dash-gateway-sub");
      const match = error.match(new RegExp(`^Port ${MOVED} is already in use by another program\\. Choose another port in Settings, such as (\\d+)\\.$`));
      assert.ok(match, error);
      const free = Number(match[1]);
      assert.notEqual(free, BUSY);
      await tab("check");
      await recheck();
      const fix = "#check-groups [data-check=gateway] [data-action=fix]";
      assert.equal(await text(fix), "Open Settings");
      await click(fix);
      assert.equal(await page("return document.querySelector('.nav-item.active').dataset.tab;"), "settings");
      await setPort(BUSY);
      await toastStarts(`Port ${BUSY} is already in use`);
      assert.deepEqual([await text("#status-text"), savedSetting("gatewayPort")], ["Could not start", MOVED], "a taken port is refused while the gateway is stopped too");
      await setPort(free);
      await until("document.getElementById('status-text').textContent === 'Running'", "the gateway to start on the new port");
      assert.equal(await healthOn(free), true);
      assert.equal(codeEnv().ANTHROPIC_BASE_URL, `http://127.0.0.1:${free}`);
      await toastStarts(`The gateway now listens on port ${free}.`);
    } finally {
      for (const server of blockers.splice(0)) await release_(server);
    }
  });
  await check("a gateway you stopped stays stopped when its port changes, and starts on the new port", async () => {
    const appState = () => page("return window.modelBridge.getState();");
    try {
      if (!(await appState()).isRunning) { await click("#toggle-gateway"); await until("document.getElementById('status-text').textContent === 'Running'", "the gateway to start"); }
      await click("#toggle-gateway");
      await until("document.getElementById('status-text').textContent === 'Stopped'", "the gateway to stop");
      await tab("check");
      await recheck();
      assert.equal(await text("#check-groups [data-check=gateway] [data-action=fix]"), "Start gateway", "a gateway you stopped is started from the setup check, even after its port was taken once");
      await tab("settings");
      await setPort(GATEWAY, { enter: true });
      await toastStarts(`The gateway will listen on port ${GATEWAY} when it starts.`);
      assert.deepEqual([await text("#status-text"), await healthOn(GATEWAY), savedSetting("gatewayPort")], ["Stopped", false, GATEWAY]);
      assert.equal(codeEnv().ANTHROPIC_BASE_URL, `http://127.0.0.1:${GATEWAY}`, "Claude Code follows while the gateway is stopped too");
      await click("#toggle-gateway");
      await until("document.getElementById('status-text').textContent === 'Running'", "the gateway to start");
      assert.equal(await healthOn(GATEWAY), true);
    } finally {
      if ((await appState()).port !== GATEWAY) { await tab("settings"); await setPort(GATEWAY); await wait(500); }
      if (!(await appState()).isRunning) { await click("#toggle-gateway"); await wait(500); }
      await page("await window.modelBridge.disconnectClaudeCode(); await window.modelBridge.setClaudeCodeStatusLine(false);");
    }
    assert.deepEqual([await healthOn(GATEWAY), savedSetting("gatewayPort")], [true, GATEWAY]);
  });
  await check("with Claude Code not connected, changing the port leaves its settings file alone", async () => {
    const before = codeFile();
    const moved = (port) => `The gateway now listens on port ${port}. Export the Claude Desktop configuration and import it again, so Claude Desktop uses the new port.`;
    try {
      await tab("settings");
      await setPort(MOVED);
      await toastIs(moved(MOVED));
      assert.deepEqual([await healthOn(MOVED), codeFile() === before], [true, true]);
    } finally {
      if ((await page("return window.modelBridge.getState();")).port !== GATEWAY) { await setPort(GATEWAY); await toastIs(moved(GATEWAY)); }
    }
    assert.deepEqual([await healthOn(GATEWAY), savedSetting("gatewayPort"), codeFile() === before], [true, GATEWAY, true]);
  });
  await check("a newer release shows a notice with a link to its page", async () => {
    release.tag = "v99.1.0";
    await tab("settings"); await click("#check-update");
    await until("document.getElementById('update-state').textContent.includes('99.1.0')", "the newer version to be shown");
    assert.deepEqual(await hiddenParts("update-badge", "open-release"), [false, false]);
    assert.equal(shell.openExternal, openLink, "links must not open in a real browser during this run");
    await click("#open-release");
    for (let i = 0; i < 40 && !opened.length; i++) await wait(50);
    assert.deepEqual(opened, ["https://github.com/vahapogut/claude-add-model/releases/tag/v99.1.0"]);
  });
  await check("a check that fails says why and keeps the notice", async () => {
    release.status = 500;
    await click("#check-update");
    await until("document.getElementById('update-state').textContent.includes('status 500')", "the failed check to be shown");
    assert.match(await text("#update-state"), /99\.1\.0/);
    assert.deepEqual(await hiddenParts("update-badge"), [false]);
  });
  await check("with automatic checks off a manual check still works, and turning them on checks at once", async () => {
    const saved = () => JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8")).checkForUpdates;
    Object.assign(release, { status: 200, tag: `v${appVersion}` });
    await click("[data-setting=checkForUpdates]"); await wait(300);
    assert.equal(saved(), false);
    await click("#check-update");
    await until("document.getElementById('update-state').textContent.startsWith('Up to date')", "the check to find no newer version");
    assert.deepEqual(await hiddenParts("update-badge", "open-release"), [true, true]);
    const hits = release.hits;
    await click("[data-setting=checkForUpdates]");
    for (let i = 0; i < 40 && release.hits === hits; i++) await wait(100);
    assert.deepEqual([release.hits, saved()], [hits + 1, true]);
  });
  await check("settings are saved and survive a reload", async () => {
    await click("[data-setting=liveDiscovery]"); await wait(300);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8")).liveDiscovery, true);
    await click("[data-setting=liveDiscovery]"); await wait(300);
  });
  await check("the Stop gateway button closes the port", async () => {
    await click("#toggle-gateway");
    await until("document.getElementById('status-text').textContent === 'Stopped'", "the gateway to stop");
    await assert.rejects(fetch(`http://127.0.0.1:${GATEWAY}/health`));
  });
}

app.whenReady().then(run).catch((error) => { failures.push("run"); console.error("E2E run crashed:", error); }).finally(() => {
  fake.close();
  console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll end-to-end checks passed.");
  app.exit(failures.length ? 1 : 0);
});
