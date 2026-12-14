// Web search for your models: Claude Code asks for a search with Anthropic's server tool, which only the Anthropic API runs.
// A model whose provider can search runs it with that provider's own search; its sources come back as Anthropic result blocks.
import { randomUUID } from "node:crypto";
import type { ApiFormat, ModelRoute } from "./config";
import { array, asObj, isObj, str, type Obj } from "./translate";

export type SearchKind = "anthropic" | "google" | "responses" | "openrouter";
export interface SearchSource { title: string; url: string; }

/** Plenty for the brief summary Claude Code asks for, and within every search model's output limit. */
export const SEARCH_MAX_TOKENS = 8192;

export const NOT_SEARCHED = {
  none: (model: string) => `${model} cannot search the web, and no model is chosen to search the web on Model Bridge's Models page.`,
  unusable: (by: string) => `${by}, the model chosen to search the web, cannot be used.`,
  failed: (by: string, status: number) => `${by} could not search (HTTP ${status}).`,
  empty: (by: string) => `${by} answered without results.`
};
export function notSearchedText(reason: string): string { return `No web search was done: ${reason}`; }

function hostOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

/** How a provider searches the web, or undefined when Model Bridge cannot have it search. */
export function searchKind(profile: { providerId: string; apiFormat: ApiFormat; upstreamBaseUrl: string }): SearchKind | undefined {
  const host = hostOf(profile.upstreamBaseUrl);
  if (profile.apiFormat === "google") return "google";
  if (profile.apiFormat === "anthropic" && (profile.providerId === "anthropic" || host === "api.anthropic.com")) return "anthropic";
  if (profile.apiFormat === "responses" && (profile.providerId === "openai" || host === "api.openai.com")) return "responses";
  if (profile.apiFormat === "openai" && (profile.providerId === "openrouter" || host === "openrouter.ai")) return "openrouter";
  return undefined;
}

/** A request whose only tools are Anthropic's web search, as Claude Code sends when its main model calls WebSearch. */
export function isSearchRequest(body: Obj): boolean {
  const tools = array(body.tools);
  return tools.length > 0 && tools.every((tool) => str(asObj(tool).type).startsWith("web_search_"));
}

const QUERY_PREFIX = "Perform a web search for the query:";

/** What is searched for: Claude Code's query, or the text of the last user message. */
export function searchQuery(body: Obj): string {
  const users = array(body.messages).map(asObj).filter((message) => message.role === "user");
  const last = users[users.length - 1];
  if (!last) return "";
  const content = last.content;
  const text = typeof content === "string" ? content : array(content).map((part) => str(asObj(part).text)).join("\n");
  const trimmed = text.trim();
  return trimmed.startsWith(QUERY_PREFIX) ? trimmed.slice(QUERY_PREFIX.length).trim() : trimmed;
}

/** The request sent to the search model: no client tools, a brief answer, and one complete answer instead of a stream. */
export function searchBody(body: Obj, alias: string, kind: SearchKind): Obj {
  const max = typeof body.max_tokens === "number" ? Math.min(body.max_tokens, SEARCH_MAX_TOKENS) : SEARCH_MAX_TOKENS;
  const { tools, tool_choice: choice, ...rest } = body;
  // The Anthropic API runs the search tool itself, so it keeps it.
  return { ...rest, ...(kind === "anthropic" ? { tools, ...(choice !== undefined ? { tool_choice: choice } : {}) } : {}), model: alias, stream: false, max_tokens: max };
}

/** Switches the provider's own search on in a translated search request, which carries no other tools. */
export function withSearch(kind: SearchKind, payload: Obj): Obj {
  if (kind === "google") return { ...payload, tools: [{ google_search: {} }] };
  if (kind === "responses") return { ...payload, tools: [{ type: "web_search" }] };
  if (kind === "openrouter") return { ...payload, tools: [{ type: "openrouter:web_search" }] };
  return payload;
}

function citation(value: unknown): SearchSource | undefined {
  const item = asObj(value);
  if (item.type !== "url_citation") return undefined;
  const cited = isObj(item.url_citation) ? item.url_citation : item;
  const url = str(cited.url);
  return url ? { title: str(cited.title) || url, url } : undefined;
}

/** The pages a provider's answer names as its sources, each once. */
export function searchSources(kind: SearchKind, raw: unknown): SearchSource[] {
  const root = asObj(raw);
  let found: (SearchSource | undefined)[] = [];
  if (kind === "openrouter") found = array(root.choices).flatMap((choice) => array(asObj(asObj(choice).message).annotations).map(citation));
  else if (kind === "responses") found = array(root.output).flatMap((item) => array(asObj(item).content).flatMap((part) => array(asObj(part).annotations).map(citation)));
  else if (kind === "google") found = array(root.candidates).flatMap((candidate) => array(asObj(asObj(candidate).groundingMetadata).groundingChunks).map((chunk) => {
    const web = asObj(asObj(chunk).web); const url = str(web.uri);
    return url ? { title: str(web.title) || url, url } : undefined;
  }));
  const seen = new Set<string>();
  return found.filter((source): source is SearchSource => source !== undefined && !seen.has(source.url) && Boolean(seen.add(source.url)));
}

/** The search as Anthropic's API answers it: the search, its results, then the summary. */
export function searchContent(query: string, sources: readonly SearchSource[], text: Obj[]): Obj[] {
  if (!sources.length) return text;
  const id = `srvtoolu_${randomUUID().replace(/-/g, "")}`;
  return [
    { type: "server_tool_use", id, name: "web_search", input: { query } },
    { type: "web_search_tool_result", tool_use_id: id, content: sources.map((source) => ({ type: "web_search_result", title: source.title, url: source.url, encrypted_content: "", page_age: null })) },
    ...text
  ];
}

/** Checks the model chosen to search the web: one of yours, from a provider that can search. */
export function chooseSearchModel(value: unknown, profiles: readonly { providerId: string; apiFormat: ApiFormat; upstreamBaseUrl: string; models: readonly ModelRoute[] }[]): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error("The model that searches the web is invalid.");
  const alias = value.trim();
  if (!alias) return undefined;
  const profile = profiles.find((item) => item.models.some((model) => model.desktopModelId === alias));
  if (!profile) throw new Error(`"${alias}" is not one of your models.`);
  if (!searchKind(profile)) throw new Error(`${alias} cannot search the web. Models from OpenAI (Responses format), Anthropic, Google Gemini and OpenRouter can.`);
  return alias;
}
