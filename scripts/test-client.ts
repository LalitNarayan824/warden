// scripts/test-client.ts
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: "sk-tenant-demo-123",          // this is your gateway's tenant key, not a real OpenAI key
  baseURL: "http://localhost:3000/v1",   // pointed at YOUR gateway, not api.openai.com
});

async function main() {
  const res = await client.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "say hi" }],
  });
  console.log(JSON.stringify(res, null, 2));
}

main().catch(console.error);