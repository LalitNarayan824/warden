// src/adapters/openai-adapter.ts
import OpenAI from "openai";
import { BaseAdapter, CompletionRequest, CompletionResult } from "./base-adapter.js";

export class OpenAIAdapter implements BaseAdapter {
  private client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const res = await this.client.chat.completions.create({
      model: req.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
    });

    return {
      id: res.id,
      model: res.model,
      content: res.choices[0]?.message?.content ?? "",
      usage: res.usage
        ? {
          promptTokens: res.usage.prompt_tokens ?? 0,
          completionTokens: res.usage.completion_tokens ?? 0,
          totalTokens: res.usage.total_tokens ?? 0,
        }
        : undefined,
    };

  }
}