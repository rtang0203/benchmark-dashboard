import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import {
  RECOMMENDATION_OUTPUT_SCHEMA,
  RECOMMENDATION_SYSTEM_PROMPT,
  type RecommendationContextV1,
} from "@/lib/recommendationGeneration";

export async function callAnthropicRecommendationModel(
  context: RecommendationContextV1,
  fetchImplementation: typeof globalThis.fetch = globalThis.fetch,
): Promise<unknown> {
  const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    maxRetries: 0,
    fetch: fetchImplementation,
  });
  const response = await client.messages.create({
    model: process.env.ANTHROPIC_RECOMMENDATION_MODEL ?? "claude-sonnet-5",
    max_tokens: 2500,
    system: RECOMMENDATION_SYSTEM_PROMPT,
    messages: [{ role: "user", content: JSON.stringify(context) }],
    output_config: {
      format: {
        type: "json_schema",
        schema: RECOMMENDATION_OUTPUT_SCHEMA,
      },
    },
  });

  if (response.stop_reason !== "end_turn") {
    throw new Error(`Anthropic recommendation generation stopped with ${response.stop_reason ?? "no stop reason"}.`);
  }
  const text = response.content.find((block) => block.type === "text");
  if (!text) {
    throw new Error("Anthropic recommendation generation returned no text.");
  }

  return JSON.parse(text.text) as unknown;
}
