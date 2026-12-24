import "server-only";
import OpenAI, { type ClientOptions } from "openai";
import { Agent, fetch } from "undici";
import { wrapOpenAI } from "langsmith/wrappers/openai";

export const explanationModel = "qwen2.5-coder-7b-instruct";
const localModelTimeout = 20 * 60 * 1000;

// Node 20 and Undici 8 ship incompatible Request/Response declarations for a runtime-compatible Fetch API.
const matchingFetch = fetch as unknown as NonNullable<ClientOptions["fetch"]>;

export function isTracingConfigured(): boolean {
  return (
    process.env.LANGSMITH_TRACING === "true" &&
    Boolean(process.env.LANGSMITH_API_KEY)
  );
}

function constructClient() {
  return wrapOpenAI(
    new OpenAI({
      apiKey: process.env.OPENAI_API_KEY ?? "local-model",
      baseURL: process.env.LOCAL_MODEL_BASE_URL ?? "http://127.0.0.1:1234/v1",
      timeout: localModelTimeout,
      maxRetries: 0,
      fetch: matchingFetch,
      fetchOptions: {
        dispatcher: new Agent({
          headersTimeout: localModelTimeout,
          bodyTimeout: localModelTimeout,
        }),
      },
    }),
  );
}

type AiClient = ReturnType<typeof constructClient>;
let aiClient: AiClient | null = null;

export function createAiClient(): AiClient {
  aiClient ??= constructClient();
  return aiClient;
}
