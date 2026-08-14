import OpenAI from "openai";

const client = new OpenAI({
  apiKey: "sk-tenant-demo-123",
  baseURL: "http://localhost:3000/v1",
});

async function testRateLimit() {
  console.log("Sending 12 rapid requests with 1000 max_tokens each...");
  
  // Launch 5 requests simultaneously in parallel
  const requests = Array.from({ length: 12 }, (_, i) =>
    client.chat.completions.create({
      model: "llama-3.1-8b-instant",
      // @ts-expect-error
      provider: "groq",
      max_tokens: 500, // Reserves ~600 tokens per request! 5 x 600 = 3000 tokens (exceeds 1000 TPM)
      messages: [{ role: "user", content: `Request #${i + 1}: Tell me a short joke` }],
    })
    .then((res) => {
      // @ts-expect-error
      console.log(`✅ Req #${i + 1} Succeeded | Remaining TPM: ${res.guardrails_meta?.rate_limit?.remaining}`);
    })
    .catch((err) => {
      console.log(`❌ Req #${i + 1} Blocked (${err.status}): ${err.message}`);
      if (err.headers) {
        console.log(`   Retry-After: ${err.headers['retry-after']} seconds`);
      }
    })
  );

  await Promise.all(requests);
}

testRateLimit().catch(console.error);
