// src/adapters/base-adapter.ts
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
}

export interface CompletionResult {
  id: string;
  model: string;
  content: string;
}

export interface BaseAdapter {
  complete(req: CompletionRequest): Promise<CompletionResult>;
}