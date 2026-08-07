// src/adapters/index.ts
import { BaseAdapter } from "./base-adapter.js";
import { OpenAIAdapter } from "./openai-adapter.js";
import { env } from "../config/env.js";
import { FakeAdapter } from "./fake-adapter.js";
import { GroqAdapter } from "./groq-adapter.js";

export function getAdapter(provider: string): BaseAdapter {
  switch (provider) {
    case "openai":
    //   return new OpenAIAdapter(env.OPENAI_API_KEY || "some-fall-back-key");
    return new FakeAdapter();
    case "groq":
      return new GroqAdapter(env.GROQ_API_KEY || "some-fall-back-key");
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}