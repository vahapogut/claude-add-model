// The line Claude Code shows under its prompt, and the command in Claude Code's settings that asks the gateway for it.
// Imports nothing from Electron, so the smoke check can run it.
import type { Candidate } from "./gateway";
import { asObj, isObj, num, str, type Obj } from "./translate";
import type { SessionUsage } from "./usage";

export const STATUS_LINE_PATH = "/claude-code/status-line";
const NO_ANSWER = "Model Bridge does not answer. Is its gateway running?";
/** Any port and any system, so a command written by an earlier version or before the port changed is known too. */
const OUR_COMMAND = /^curl(?:\.exe)? .*http:\/\/127\.0\.0\.1:\d+\/claude-code\/status-line(?:; exit 0| \|\| echo "[^"]*")$/;
/** Claude's own models. Any other ID is one of the user's, also when it is switched off or deleted. */
const CLAUDE_MODEL = /^claude-(?!code\/)/i;
const YELLOW = "\u001b[33m";
const RED = "\u001b[31m";
const RESET = "\u001b[0m";

/** What the gateway knows about the model and the session a line is for. */
export interface StatusLineFacts {
  /** The alias the session's model ID stands for. */
  alias: string;
  /** The enabled model with that alias. */
  asked: Candidate | undefined;
  /** The model that answered the latest request instead, because `asked` failed. */
  answering: Candidate | undefined;
  session: SessionUsage | undefined;
}

/**
 * Sends the session data Claude Code writes to its standard input to the gateway and prints the answer.
 * Claude Code runs it in Git Bash on Windows, or in Windows PowerShell, where `curl` is another command and `||` is an error.
 * It holds no key, because other users of the computer can read the command lines of running programs.
 */
export function statusLineCommand(baseUrl: string, platform: NodeJS.Platform = process.platform): string {
  const options = '-q -sf -m 2 --noproxy "*" --data-binary "@-"';
  const url = `${baseUrl}${STATUS_LINE_PATH}`;
  // Claude Code shows nothing when the command fails, so both forms end without an error.
  return platform === "win32" ? `curl.exe ${options} -w "%{onerror}${NO_ANSWER}" ${url}; exit 0` : `curl ${options} ${url} || echo "${NO_ANSWER}"`;
}

/** Whether a `statusLine` value in Claude Code's settings is the one Model Bridge writes. */
export function isModelBridgeStatusLine(value: unknown): boolean {
  return isObj(value) && OUR_COMMAND.test(str(value.command));
}

/** `state` is what Claude Code gives its status line command. */
export function statusLineText(state: Obj, { alias, asked, answering, session }: StatusLineFacts): string {
  const model = asObj(state.model);
  const id = str(model.id);
  if (!asked && !CLAUDE_MODEL.test(id)) return paint(YELLOW, `${clean(alias)} is not enabled in Model Bridge`);
  const named = answering ?? asked;
  const name = named ? `${nameOf(named)} on ${clean(named.resolved.profile.label)}` : clean(str(model.display_name) || id);
  const context = asObj(state.context_window);
  // Claude Code assumes a window of 1M tokens for a model it does not know, so its own number counts only for Claude models.
  const window = named ? windowOf(named) : num(context.context_window_size);
  return [asked && answering ? paint(YELLOW, `${name} (${nameOf(asked)} failed)`) : name, contextText(usedTokens(context), window), costText(session)].filter(Boolean).join(" | ");
}

/** The line for a model partway through a session, to show what its context window and prices add to it. */
export function exampleStatusLine(candidate: Candidate): string {
  const { route } = candidate;
  const used = Math.round((windowOf(candidate) ?? 200_000) * 0.38);
  const priced = route.inputPrice !== undefined || route.outputPrice !== undefined;
  return statusLineText({ model: { id: route.desktopModelId }, context_window: { current_usage: { input_tokens: used } } },
    { alias: route.desktopModelId, asked: candidate, answering: undefined, session: { ...(priced ? { cost: 0.42 } : {}), unpriced: false, answeredBy: new Map() } });
}

function nameOf({ route }: Candidate): string { return clean(route.displayName || route.desktopModelId); }
/** The model's context window in tokens, when it is known. */
export function windowOf({ route }: Candidate): number | undefined { return route.contextWindow ?? (route.supports1m ? 1_000_000 : undefined); }

/** Tokens of the latest request. Claude Code gives none before the first answer and after /compact. */
function usedTokens(context: Obj): number {
  const usage = asObj(context.current_usage);
  return (num(usage.input_tokens) ?? 0) + (num(usage.cache_creation_input_tokens) ?? 0) + (num(usage.cache_read_input_tokens) ?? 0);
}

function contextText(used: number, window: number | undefined): string {
  if (used <= 0) return "";
  if (!window) return `${shortTokens(used)} tokens in context`;
  const percent = Math.round((used / window) * 100);
  const text = `${percent}% of ${shortTokens(window)} context`;
  return percent >= 90 ? paint(RED, text) : percent >= 70 ? paint(YELLOW, text) : text;
}

function costText(session: SessionUsage | undefined): string {
  if (session?.cost === undefined || (session.unpriced && session.cost === 0)) return "";
  return `${session.unpriced ? "at least " : ""}${shortCost(session.cost)}`;
}

function shortTokens(tokens: number): string {
  if (tokens >= 999_500) return `${Number((tokens / 1_000_000).toFixed(1))}M`;
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}K` : String(tokens);
}

/** Small amounts keep four decimals, as on the Usage page. */
function shortCost(cost: number): string {
  if (cost > 0 && cost < 0.00005) return "<$0.0001";
  return `$${cost.toFixed(cost > 0 && cost < 0.01 ? 4 : 2)}`;
}

function paint(color: string, text: string): string { return `${color}${text}${RESET}`; }
/** A name can come from an imported provider list, and a control character in it would be a command to the terminal. */
function clean(text: string): string { return text.replace(/\p{Cc}/gu, ""); }
