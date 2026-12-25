// A model's output-token limit and context window, applied to a request before it goes to the provider.
// Claude Desktop and Claude Code size their requests for the Claude model a route behaves like. Only Claude Code can be
// told a smaller window, and only from 100,000 tokens up, so the gateway keeps the request within what the model takes.
import type { ModelRoute } from "./config";
import { asObj, estimateInputTokens, num, type Obj } from "./translate";

/** Tokens left free for the answer when the context window is known. A request that asks for less needs only that. */
const ANSWER_ROOM = 1024;
/** The Anthropic API accepts a thinking budget from 1,024 tokens up to just under max_tokens. */
const MIN_THINKING_BUDGET = 1024;

type Limits = Pick<ModelRoute, "desktopModelId" | "maxOutputTokens" | "contextWindow">;

/**
 * The request as this model should get it, or the reason it cannot be sent.
 * The body given is never changed: a fallback model has limits of its own.
 */
export function applyLimits(body: Obj, route: Limits): { body: Obj } | { tooLong: string } {
  const asked = num(body.max_tokens);
  let allowed = asked;
  if (allowed !== undefined && route.maxOutputTokens !== undefined) allowed = Math.min(allowed, route.maxOutputTokens);
  if (route.contextWindow !== undefined) {
    const prompt = estimateInputTokens(body);
    const needed = Math.min(allowed ?? ANSWER_ROOM, ANSWER_ROOM);
    const room = route.contextWindow - prompt;
    // The wording the Anthropic API uses, which clients shorten the conversation on.
    if (room < needed) return { tooLong: `prompt is too long: ${prompt} tokens > ${route.contextWindow - needed} maximum. Model Bridge estimated the prompt: "${route.desktopModelId}" is set to a context window of ${route.contextWindow} tokens, with ${needed} kept for the answer.` };
    // Some servers refuse a request whose prompt and max_tokens together exceed the window.
    if (allowed !== undefined) allowed = Math.min(allowed, room);
  }
  if (allowed === undefined || allowed === asked) return { body };
  const thinking = asObj(body.thinking);
  const budget = num(thinking.budget_tokens);
  if (thinking.type !== "enabled" || budget === undefined || budget < allowed) return { body: { ...body, max_tokens: allowed } };
  // A fixed budget has to stay below max_tokens. When no valid budget is left, the request goes without thinking.
  return { body: { ...body, max_tokens: allowed, thinking: allowed > MIN_THINKING_BUDGET ? { ...thinking, budget_tokens: Math.max(MIN_THINKING_BUDGET, Math.floor(allowed / 2)) } : { type: "disabled" } } };
}
