// Images for models that cannot read them: each image becomes a text block, a description written by the model the user chose,
// or a note saying why there is none. Imports nothing from Electron, so the smoke check can run it.
import { createHash } from "node:crypto";
import type { ModelRoute } from "./config";
import { array, asObj, isObj, type Obj } from "./translate";

export const DESCRIBE_PROMPT = "Describe this image for an assistant that cannot see it. First copy out every piece of text in it exactly, such as code, error messages, file names and numbers. Then describe what else matters: layout, controls, charts, diagrams, people and objects. Answer with the description only.";
export const DESCRIBE_MAX_TOKENS = 2048;

/** Why an image was left out, finishing the sentence `leftOutText` starts. */
export const LEFT_OUT = {
  none: "no model is chosen to describe images on Model Bridge's Models page.",
  unusable: (by: string) => `${by}, the model chosen to describe images, cannot be used.`,
  failed: (by: string, status: number) => `${by} could not describe it (HTTP ${status}).`,
  empty: (by: string) => `${by} answered without a description.`
};

export function describedText(by: string, model: string, description: string): string { return `[Image described by ${by}, because ${model} cannot read images: ${description}]`; }
export function leftOutText(model: string, reason: string): string { return `[Image left out: ${model} cannot read images, and ${reason}]`; }

/** True when a user message, or a tool result in one, holds an image. */
export function hasImages(body: Obj): boolean {
  return array(body.messages).some((message) => asObj(message).role === "user" && array(asObj(message).content).some((block) => isImage(block) || (asObj(block).type === "tool_result" && array(asObj(block).content).some(isImage))));
}

/** A copy of the request in which each image of a user message or a tool result is the text `replace` gives for it, asked in order. */
export async function replaceImages(body: Obj, replace: (source: Obj) => Promise<string>): Promise<Obj> {
  if (!Array.isArray(body.messages)) return body;
  const swap = async (blocks: unknown[]): Promise<unknown[]> => {
    const result: unknown[] = [];
    for (const block of blocks) {
      if (isImage(block)) result.push({ type: "text", text: await replace(asObj(block.source)), ...(block.cache_control ? { cache_control: block.cache_control } : {}) });
      else if (isObj(block) && block.type === "tool_result" && Array.isArray(block.content)) result.push({ ...block, content: await swap(block.content) });
      else result.push(block);
    }
    return result;
  };
  const messages: unknown[] = [];
  for (const message of body.messages) messages.push(isObj(message) && message.role === "user" && Array.isArray(message.content) ? { ...message, content: await swap(message.content) } : message);
  return { ...body, messages };
}

/** Checks the model chosen to describe images: one of the user's models, and one that reads images. An empty choice clears it. */
export function chooseImageModel(value: unknown, routes: readonly Pick<ModelRoute, "desktopModelId" | "readsImages">[]): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error("The model that describes images is invalid.");
  const alias = value.trim();
  if (!alias) return undefined;
  const route = routes.find((item) => item.desktopModelId === alias);
  if (!route) throw new Error(`"${alias}" is not one of your models.`);
  if (route.readsImages === false) throw new Error(`${alias} cannot read images, so it cannot describe them.`);
  return alias;
}

/** Descriptions kept in memory, so an image a client sends again with each message of a conversation is described once. */
export class DescriptionCache {
  private readonly entries = new Map<string, string>();
  constructor(private readonly limit = 200) {}
  get(key: string): string | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) { this.entries.delete(key); this.entries.set(key, value); }
    return value;
  }
  set(key: string, value: string): void {
    this.entries.delete(key); this.entries.set(key, value);
    for (const oldest of this.entries.keys()) { if (this.entries.size <= this.limit) break; this.entries.delete(oldest); }
  }
}

/** A description belongs to the image and to the model that wrote it. */
export function imageKey(by: string, source: Obj): string { return createHash("sha256").update(by).update("\0").update(JSON.stringify(source)).digest("hex"); }

function isImage(block: unknown): block is Obj { return isObj(block) && block.type === "image"; }
