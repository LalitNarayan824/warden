// src/adapters/scripted-adapter.ts
import { BaseAdapter, CompletionRequest, CompletionResult } from "./base-adapter.js";

export class ScriptedAdapter implements BaseAdapter {
  private queue: string[];

  constructor(responses: string[]) {
    this.queue = [...responses];
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const content = this.queue.length > 1 ? this.queue.shift()! : this.queue[0]!;
    return { id: `scripted-${Math.random().toString(36).slice(2)}`, model: req.model, content };
  }
}
