// src/adapters/groq-adapter.ts
import { BaseAdapter, CompletionRequest, CompletionResult } from "./base-adapter.js";

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

export class GroqAdapter implements BaseAdapter {
  private apiKey: string;
  private baseUrl: string;

  constructor(apiKey: string, baseUrl: string = GROQ_BASE_URL) {
    if (!apiKey) {
      throw new Error("GroqAdapter: apiKey is required");
    }
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: req.model,
        messages: req.messages,
        temperature: req.temperature ?? 1,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(
        `GroqAdapter: request failed (${response.status} ${response.statusText}): ${errBody}`
      );
    }

    const data: any = await response.json();

    const choice = data.choices?.[0];
    if (!choice?.message?.content) {
      throw new Error("GroqAdapter: response missing expected content");
    }

    const usage = data.usage;
    return {
      id: data.id,
      model: data.model,
      content: choice.message.content,
      usage: usage
        ? {
          promptTokens: usage.prompt_tokens ?? 0,
          completionTokens: usage.completion_tokens ?? 0,
          totalTokens: usage.total_tokens ?? 0,
        }
        : undefined,
    };

  }
}