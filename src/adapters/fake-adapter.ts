// src/adapters/fake-adapter.ts
import { BaseAdapter, CompletionRequest, CompletionResult } from "./base-adapter.js";

export class FakeAdapter implements BaseAdapter {
  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return {
      id: "fake-completion-1",
      model: req.model,
      content: `Echo: ${req.messages[req.messages.length - 1]?.content}`,
    };
  }
}