import { BaseAdapter, ChatMessage, CompletionRequest, CompletionResult } from "./base-adapter.js";

const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

export class AnthropicAdapter implements BaseAdapter {
  private apiKey: string;
  private baseUrl: string;

  constructor(apiKey: string, baseUrl: string = ANTHROPIC_BASE_URL) {
    if (!apiKey) throw new Error("AnthropicAdapter: apiKey is required");
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    // Anthropic requires max_tokens (OpenAI doesn't) — default it.
    const maxTokens = 1024;

    // Anthropic has no "system" role in messages[] — it's a top-level `system` field.
    const system = req.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n");

    const messages = req.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      }));

    const response = await fetch(this.baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: req.model,
        max_tokens: maxTokens,
        ...(system ? { system } : {}),
        messages,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(
        `AnthropicAdapter: request failed (${response.status} ${response.statusText}): ${errBody}`
      );
    }

    const data: any = await response.json();

    // Anthropic returns content as an array of blocks; join the text blocks.
    const content = (data.content ?? [])
      .filter((block: any) => block.type === "text")
      .map((block: any) => block.text)
      .join("");

    if (!content) {
      throw new Error("AnthropicAdapter: response missing expected content");
    }

    const usage = data.usage;
    return {
      id: data.id,
      model: data.model,
      content,
      usage: usage
        ? {
          promptTokens: usage.input_tokens ?? 0,
          completionTokens: usage.output_tokens ?? 0,
          totalTokens: (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0),
        }
        : undefined,
    };

  }
}
