import OpenAI from "openai";

const client = new OpenAI({
    apiKey: "sk-tenant-demo-123",
    baseURL: "http://localhost:3000/v1",
});

async function main() {
    const res = await client.chat.completions.create({
        model: "gpt-4o-mini",
        // @ts-expect-error - gateway-specific extension
        provider: "openai",
        messages: [{ role: "user", content: "Give me a structured answer." }],
        guardrails: {
            output_schema: {
                type: "object",
                properties: {
                    answer: { type: "string" },
                    confidence: { type: "number" },
                },
                required: ["answer", "confidence"],
            },
        },
    });
    console.log(JSON.stringify(res, null, 2));
}

main().catch((err) => console.error(JSON.stringify(err, null, 2)));

