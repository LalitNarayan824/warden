import OpenAI from "openai";

const client = new OpenAI({
  apiKey: "sk-tenant-demo-123",          // your gateway's tenant key
  baseURL: "http://localhost:3000/v1",   // pointed at YOUR gateway
});

async function main() {
  const res = await client.chat.completions.create({
    model: "llama-3.1-8b-instant",       // a real Groq model, not an OpenAI one
    // @ts-expect-error - provider is a gateway-specific extension, not in the OpenAI SDK's types
    provider: "groq",
    messages: [{ role: "user", content: "email: lalit@gmail.com" }],
  });
  console.log(JSON.stringify(res, null, 2));
}

main().catch(console.error);