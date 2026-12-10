import type { ApiFormat, UpstreamAuth } from "./config";

export interface ProviderPreset {
  id: string;
  label: string;
  defaultUrl: string;
  apiFormat: ApiFormat;
  auth: UpstreamAuth;
}

const p = (id: string, label: string, defaultUrl: string, apiFormat: ApiFormat = "openai", auth: UpstreamAuth = "bearer"): ProviderPreset => ({ id, label, defaultUrl, apiFormat, auth });

// Mirrors the major provider families in Antigravity Add Model. OpenAI-compatible
// services share the Chat Completions adapter; users can edit every preset URL.
export const PROVIDERS: readonly ProviderPreset[] = [
  p("openai", "OpenAI", "https://api.openai.com/v1/chat/completions"),
  p("anthropic", "Anthropic", "https://api.anthropic.com/v1/messages", "anthropic", "x-api-key"),
  p("google", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta", "google", "google-api-key"),
  p("openrouter", "OpenRouter", "https://openrouter.ai/api/v1/chat/completions"),
  p("workers-ai", "Cloudflare Workers AI", "https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1/chat/completions"),
  p("together", "Together AI", "https://api.together.ai/v1/chat/completions"),
  p("huggingface", "Hugging Face Inference Providers", "https://router.huggingface.co/v1/chat/completions"),
  p("sambanova", "SambaNova", "https://api.sambanova.ai/v1/chat/completions"),
  p("siliconflow", "SiliconFlow", "https://api.siliconflow.com/v1/chat/completions"),
  p("novita", "Novita AI", "https://api.novita.ai/openai/v1/chat/completions"),
  p("dashscope", "Alibaba Cloud Model Studio", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions"),
  p("deepseek", "DeepSeek", "https://api.deepseek.com/v1/chat/completions"),
  p("kimi", "Moonshot / Kimi", "https://api.moonshot.ai/v1/chat/completions"),
  p("fireworks", "Fireworks AI", "https://api.fireworks.ai/inference/v1/chat/completions"),
  p("groq", "Groq", "https://api.groq.com/openai/v1/chat/completions"),
  p("mistral", "Mistral", "https://api.mistral.ai/v1/chat/completions"),
  p("codestral", "Codestral", "https://codestral.mistral.ai/v1/chat/completions"),
  p("cerebras", "Cerebras", "https://api.cerebras.ai/v1/chat/completions"),
  p("nvidia", "NVIDIA NIM", "https://integrate.api.nvidia.com/v1/chat/completions"),
  p("minimax", "MiniMax", "https://api.minimax.io/anthropic/v1/messages", "anthropic", "x-api-key"),
  p("opencode", "OpenCode", "https://opencode.ai/inference/openai/v1/chat/completions", "openai", "none"),
  p("zen", "OpenCode Zen", "https://opencode.ai/zen/v1/chat/completions", "openai", "none"),
  p("opencode-go", "OpenCode Go", "https://opencode.ai/inference/go/openai/v1/chat/completions"),
  p("wafer", "Anthropic-compatible endpoint", "", "anthropic"),
  p("zai", "Z.AI", "https://api.z.ai/api/anthropic/v1/messages", "anthropic", "x-api-key"),
  p("xai", "xAI", "https://api.x.ai/v1/chat/completions"),
  p("ollama", "Ollama", "http://localhost:11434/v1/chat/completions", "openai", "none"),
  p("lmstudio", "LM Studio", "http://localhost:1234/v1/chat/completions", "openai", "none"),
  p("llamacpp", "llama.cpp", "http://localhost:8080/v1/chat/completions", "openai", "none"),
  p("vllm", "vLLM", "http://localhost:8000/v1/chat/completions", "openai", "none"),
  p("localai", "LocalAI", "http://localhost:8080/v1/chat/completions", "openai", "none"),
  p("tabby", "TabbyAPI", "http://localhost:5000/v1/chat/completions", "openai", "none"),
  p("textgen", "Text Generation WebUI", "http://localhost:5000/v1/chat/completions", "openai", "none"),
  p("litellm", "LiteLLM", "http://localhost:4000/v1/chat/completions", "openai", "none"),
  p("aphrodite", "Aphrodite", "http://localhost:2242/v1/chat/completions", "openai", "none"),
  p("custom", "Custom endpoint", "", "openai", "bearer")
];
