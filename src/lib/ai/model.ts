import { createOpenAI } from "@ai-sdk/openai";

/**
 * Any OpenAI-compatible endpoint. Defaults to Groq; swap LLM_BASE_URL / LLM_MODEL for
 * another provider (e.g. Nebius: https://api.tokenfactory.nebius.com/v1).
 */
const provider = createOpenAI({
  baseURL: process.env.LLM_BASE_URL ?? "https://api.groq.com/openai/v1",
  apiKey: process.env.LLM_API_KEY,
});

export function paperModel() {
  return provider.chat(process.env.LLM_MODEL ?? "openai/gpt-oss-120b");
}
