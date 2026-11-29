import assert from "node:assert/strict";
import { generatePrivateKey } from "viem/accounts";
import { resolveModelRoute, MODEL_CATALOG, DEFAULT_UPSTREAM } from "../src/models.mjs";
import { createX402Signer } from "../src/x402-signer.mjs";
import { createProxyServer } from "../src/proxy.mjs";

// 1. Model routing checks
assert.equal(MODEL_CATALOG.length, 7);
assert.equal(resolveModelRoute("claude-sonnet-5-5").endpoint, "/v1/llm/claude-sonnet");
assert.equal(resolveModelRoute("claude-opus-5-5").endpoint, "/v1/llm/claude-opus");
assert.equal(resolveModelRoute("claude-3-5-sonnet").endpoint, "/v1/llm/claude-sonnet");
assert.equal(resolveModelRoute("gpt-6.2-astra").endpoint, "/v1/llm/gpt-flagship");
assert.equal(resolveModelRoute("gpt-4o-mini").endpoint, "/v1/llm/gpt-fast");
assert.equal(resolveModelRoute("gemini-4-argon").endpoint, "/v1/llm/gemini-pro");
assert.equal(resolveModelRoute("gemini-3.8-flash").endpoint, "/v1/llm/gemini-flash");

// 2. EIP-3009 v2 signer + safety cap test (ephemeral key, zero funds)
const ephemeralKey = generatePrivateKey();
const signer = createX402Signer({ privateKey: ephemeralKey, maxCallUsd: 0.02, maxSessionUsd: 0.1 });
const mockPaymentReq = {
  x402Version: 2,
  resource: { url: `${DEFAULT_UPSTREAM}/v1/llm/claude-sonnet` },
  accepts: [
    {
      scheme: "exact",
      network: "eip155:8453",
      amount: "15000",
      asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      payTo: "0x9552e7d327499a5cfcf3b250bab908da447a2666",
      maxTimeoutSeconds: 60,
      extra: { name: "USD Coin", version: "2" },
    },
  ],
};
const signed = await signer.signBaseV2Payment(mockPaymentReq);
const decoded = JSON.parse(Buffer.from(signed.headerValue, "base64").toString("utf8"));
assert.equal(decoded.x402Version, 2);
assert.equal(decoded.accepted.network, "eip155:8453");
assert.equal(decoded.payload.authorization.value, "15000");
assert.match(decoded.payload.signature, /^0x[a-fA-F0-9]{130}$/);

// Verify over-cap quote is strictly rejected
await assert.rejects(
  () =>
    signer.signBaseV2Payment({
      ...mockPaymentReq,
      accepts: [{ ...mockPaymentReq.accepts[0], amount: "30000" }],
    }),
  /Safety cap blocked payment/
);

// 3. Local HTTP proxy server check (/health & /v1/models)
const { server } = createProxyServer({ privateKey: ephemeralKey, logger: { log() {}, error() {} } });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
try {
  const health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
  assert.equal(health.ok, true);
  assert.equal(health.mode, "x402-base-usdc");

  const models = await fetch(`http://127.0.0.1:${port}/v1/models`).then((r) => r.json());
  assert.equal(models.object, "list");
  assert.equal(models.data.length, 7);
} finally {
  server.close();
}

// 4. Live free HTTP 402 quote check against Sage Frontier gateway ($0 spent)
const liveProbe = await fetch(`${DEFAULT_UPSTREAM}/v1/llm/claude-sonnet`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "User-Agent": "x402-llm-proxy-selftest/1.0" },
  body: JSON.stringify({ prompt: "Reply OK", max_tokens: 16 }),
});
assert.equal(liveProbe.status, 402);
assert.ok(liveProbe.headers.get("payment-required"), "Expected PAYMENT-REQUIRED v2 header");

console.log("ALL_TESTS_PASSED", { models: MODEL_CATALOG.length, wallet: signer.address, liveProbeStatus: liveProbe.status });
