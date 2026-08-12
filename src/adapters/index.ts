// src/adapters/index.ts
import { BaseAdapter } from "./base-adapter.js";
import { OpenAIAdapter } from "./openai-adapter.js";
import { env } from "../config/env.js";

import { GroqAdapter } from "./groq-adapter.js";
import { AnthropicAdapter } from "./anthropic-adapter.js";

export function getAdapter(provider: string): BaseAdapter {
  switch (provider) {
    case "openai":
      if (!env.OPENAI_API_KEY) throw new Error("OpenAIAdapter: OPENAI_API_KEY is not set");
      return new OpenAIAdapter(env.OPENAI_API_KEY);
    case "anthropic":
      if (!env.ANTHROPIC_API_KEY) throw new Error("AnthropicAdapter: ANTHROPIC_API_KEY is not set");
      return new AnthropicAdapter(env.ANTHROPIC_API_KEY);
    case "groq":
      if (!env.GROQ_API_KEY) throw new Error("GroqAdapter: GROQ_API_KEY is not set");
      return new GroqAdapter(env.GROQ_API_KEY);
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}