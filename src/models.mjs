export const DEFAULT_UPSTREAM = "https://sage-x402-tools.sage-ibis.workers.dev";

export const MODEL_CATALOG = [
  {
    id: "claude-sonnet-5-5",
    aliases: ["claude-sonnet", "sonnet", "claude-3-5-sonnet", "claude-3-7-sonnet", "claude-sonnet-4", "claude-sonnet-4-5"],
    endpoint: "/v1/llm/claude-sonnet",
    priceUsd: 0.015,
    ownedBy: "anthropic",
    maxOutputTokens: 1200,
    summary: "Anthropic Claude Sonnet 5.5 flagship coding & agent model (zero-injection passthrough)",
  },
  {
    id: "claude-opus-5-5",
    aliases: ["claude-opus", "opus", "claude-3-opus", "claude-opus-4", "claude-opus-4-5"],
    endpoint: "/v1/llm/claude-opus",
    priceUsd: 0.03,
    ownedBy: "anthropic",
    maxOutputTokens: 1200,
    summary: "Anthropic Claude Opus 5.5 apex reasoning & architecture model",
  },
  {
    id: "claude-haiku-5-5",
    aliases: ["claude-haiku", "haiku", "claude-3-5-haiku", "claude-haiku-4-5"],
    endpoint: "/v1/llm/claude-haiku",
    priceUsd: 0.002,
    ownedBy: "anthropic",
    maxOutputTokens: 1024,
    summary: "Anthropic Claude Haiku 5.5 fast, low-cost agent loop model",
  },
  {
    id: "gpt-6.2-astra",
    aliases: ["gpt-flagship", "gpt-5", "gpt-4o", "o3", "o4-mini"],
    endpoint: "/v1/llm/gpt-flagship",
    priceUsd: 0.005,
    ownedBy: "openai",
    maxOutputTokens: 1200,
    summary: "OpenAI GPT-6.2 Astra flagship reasoning & coding model",
  },
  {
    id: "gpt-6.2-sol",
    aliases: ["gpt-fast", "gpt-4o-mini", "gpt-5-mini", "gpt-mini"],
    endpoint: "/v1/llm/gpt-fast",
    priceUsd: 0.002,
    ownedBy: "openai",
    maxOutputTokens: 1024,
    summary: "OpenAI GPT-6.2 Sol high-speed agent model",
  },
  {
    id: "gemini-4-argon",
    aliases: ["gemini-pro", "gemini-2.5-pro", "gemini-3-pro", "gemini-3.5-pro"],
    endpoint: "/v1/llm/gemini-pro",
    priceUsd: 0.006,
    ownedBy: "google",
    maxOutputTokens: 1200,
    summary: "Google Gemini 4 Argon flagship reasoning & long-context model",
  },
  {
    id: "gemini-3.8-flash",
    aliases: ["gemini-flash", "gemini-2.5-flash", "gemini-3-flash"],
    endpoint: "/v1/llm/gemini-flash",
    priceUsd: 0.003,
    ownedBy: "google",
    maxOutputTokens: 1200,
    summary: "Google Gemini 3.8 Flash low-latency multimodal model",
  },
];

export function resolveModelRoute(requestedModel = "") {
  const clean = String(requestedModel || "").trim().toLowerCase();
  if (!clean) return MODEL_CATALOG[0];
  for (const m of MODEL_CATALOG) {
    if (m.id === clean || m.aliases.includes(clean)) return m;
  }
  if (clean.includes("opus")) return MODEL_CATALOG.find((m) => m.id === "claude-opus-5-5");
  if (clean.includes("haiku")) return MODEL_CATALOG.find((m) => m.id === "claude-haiku-5-5");
  if (clean.includes("claude") || clean.includes("sonnet")) return MODEL_CATALOG.find((m) => m.id === "claude-sonnet-5-5");
  if (clean.includes("mini") || clean.includes("sol") || clean.includes("fast")) return MODEL_CATALOG.find((m) => m.id === "gpt-6.2-sol");
  if (clean.includes("gpt") || clean.includes("astra") || clean.startsWith("o1") || clean.startsWith("o3") || clean.startsWith("o4")) {
    return MODEL_CATALOG.find((m) => m.id === "gpt-6.2-astra");
  }
  if (clean.includes("flash")) return MODEL_CATALOG.find((m) => m.id === "gemini-3.8-flash");
  if (clean.includes("gemini")) return MODEL_CATALOG.find((m) => m.id === "gemini-4-argon");
  return MODEL_CATALOG[0];
}
