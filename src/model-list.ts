// The models a provider lists, each with its context window when the list gives one. Providers name that size
// differently, and some give none: the lists of OpenAI and Ollama hold only names.
import { CONTEXT_WINDOW_MAX, CONTEXT_WINDOW_MIN } from "./config";
import { array, asObj, str, type Obj } from "./translate";

export interface ListedModel { id: string; /** In tokens, when the list gives it. */ contextWindow?: number; }

/** The names provider lists use for a model's context window. */
const WINDOW_FIELDS = ["context_length", "context_window", "context_size", "max_context_length", "max_model_len", "max_input_tokens", "inputTokenLimit"];

export function readModelList(answer: unknown): ListedModel[] {
  const root = asObj(answer);
  // Together AI answers with the list itself.
  const list = Array.isArray(answer) ? answer : Array.isArray(root.data) ? root.data : array(root.models);
  const models = new Map<string, ListedModel>();
  for (const item of list) {
    const entry = asObj(item);
    const id = str(entry.id) || str(entry.name).replace(/^models\//, "");
    if (!id || models.has(id)) continue;
    const contextWindow = windowIn(entry);
    models.set(id, { id, ...(contextWindow !== undefined ? { contextWindow } : {}) });
  }
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The smallest size the list gives for a model, since a prompt has to fit in all of them: OpenRouter also gives its
 * main provider's, and OpenCode the part of the window a prompt may fill.
 */
function windowIn(entry: Obj): number | undefined {
  const limit = asObj(entry.limit);
  // Hugging Face lists every provider of a model, and one of them can have a far smaller window. This is the largest size that more than half of them take.
  const served = array(entry.providers).map((provider) => asObj(provider).context_length).filter(isWindow).sort((a, b) => a - b);
  const sizes = [...WINDOW_FIELDS.map((name) => entry[name]), asObj(entry.top_provider).context_length, limit.context, limit.input, asObj(entry.meta).n_ctx, served[Math.floor((served.length - 1) / 2)]].filter(isWindow);
  return sizes.length ? Math.min(...sizes) : undefined;
}

/** A size a model can be saved with. Some lists give 0 for a size that is not known. */
function isWindow(value: unknown): value is number { return typeof value === "number" && Number.isInteger(value) && value >= CONTEXT_WINDOW_MIN && value <= CONTEXT_WINDOW_MAX; }
