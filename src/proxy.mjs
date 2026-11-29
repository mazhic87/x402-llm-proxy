import http from "node:http";
import { randomUUID } from "node:crypto";
import { DEFAULT_UPSTREAM, MODEL_CATALOG, resolveModelRoute } from "./models.mjs";
import { createX402Signer } from "./x402-signer.mjs";

function readBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > limitBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function writeJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function extractTextFromContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => {
        if (typeof p === "string") return p;
        if (p?.type === "text") return p.text || "";
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function writeOpenAiSse(res, completion) {
  const id = completion.id || `chatcmpl-${randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const created = completion.created || Math.floor(Date.now() / 1000);
  const model = completion.model || "claude-sonnet-5-5";
  const choice = completion.choices?.[0];
  const content = choice?.message?.content ?? "";
  const finishReason = choice?.finish_reason || "stop";

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });
  res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta: {}, finish_reason: finishReason }], usage: completion.usage })}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

function writeAnthropicSse(res, msg) {
  const text = msg.content?.[0]?.text ?? "";
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });
  const send = (evt, data) => res.write(`event: ${evt}\ndata: ${JSON.stringify(data)}\n\n`);
  send("message_start", {
    type: "message_start",
    message: { ...msg, content: [], stop_reason: null, stop_sequence: null },
  });
  send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", {
    type: "message_delta",
    delta: { stop_reason: msg.stop_reason || "end_turn", stop_sequence: null },
    usage: { output_tokens: msg.usage?.output_tokens ?? 0 },
  });
  send("message_stop", { type: "message_stop" });
  res.end();
}

function extractIncomingSageKey(req, defaultApiKey) {
  const auth = String(req.headers.authorization || "").trim();
  if (auth.toLowerCase().startsWith("bearer sk-sage-")) return auth.slice(7).trim();
  const xApiKey = String(req.headers["x-api-key"] || "").trim();
  if (xApiKey.startsWith("sk-sage-")) return xApiKey;
  if (defaultApiKey && defaultApiKey.startsWith("sk-sage-")) return defaultApiKey;
  return null;
}

export function createProxyServer({
  upstream = DEFAULT_UPSTREAM,
  privateKey = "",
  apiKey = "",
  maxCallUsd = 0.05,
  maxSessionUsd = 2.0,
  logger = console,
} = {}) {
  const cleanUpstream = upstream.replace(/\/+$/, "");
  const signer = privateKey ? createX402Signer({ privateKey, maxCallUsd, maxSessionUsd }) : null;
  const mode = signer ? "x402-base-usdc" : apiKey ? "prepaid-api-key" : "passthrough-only";

  async function forwardPrepaid(targetUrl, rawBody, req, res, bearerKey) {
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearerKey}`,
      "User-Agent": "x402-llm-proxy/1.0.0 (+https://github.com/mazhic87/x402-llm-proxy)",
    };
    if (req.headers["anthropic-version"]) headers["anthropic-version"] = String(req.headers["anthropic-version"]);
    if (req.headers["anthropic-beta"]) headers["anthropic-beta"] = String(req.headers["anthropic-beta"]);

    const up = await fetch(targetUrl, { method: "POST", headers, body: rawBody });
    const respHeaders = {
      "Content-Type": up.headers.get("content-type") || "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    };
    const costHdr = up.headers.get("x-sage-cost-usd");
    const balHdr = up.headers.get("x-sage-balance-usd");
    if (costHdr) respHeaders["X-Sage-Cost-USD"] = costHdr;
    if (balHdr) respHeaders["X-Sage-Balance-USD"] = balHdr;

    res.writeHead(up.status, respHeaders);
    if (!up.body) {
      res.end();
      return;
    }
    const reader = up.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
    res.end();
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, anthropic-version, anthropic-beta",
        });
        res.end();
        return;
      }

      const url = new URL(req.url || "/", "http://127.0.0.1");
      const path = url.pathname.replace(/\/+$/, "") || "/";

      if (path === "/health" && req.method === "GET") {
        writeJson(res, 200, {
          ok: true,
          service: "x402-llm-proxy",
          mode,
          upstream: cleanUpstream,
          x402: signer ? signer.getStats() : null,
          models: MODEL_CATALOG.map((m) => ({ id: m.id, price_usdc: m.priceUsd, endpoint: m.endpoint })),
        });
        return;
      }

      if (path === "/v1/models" && req.method === "GET") {
        writeJson(res, 200, {
          object: "list",
          data: MODEL_CATALOG.map((m) => ({
            id: m.id,
            object: "model",
            created: 1764000000,
            owned_by: m.ownedBy,
            x402_price_usdc: m.priceUsd,
            x402_endpoint: `${cleanUpstream}${m.endpoint}`,
          })),
        });
        return;
      }

      if (path === "/v1/chat/completions" && req.method === "POST") {
        const rawBody = await readBody(req);
        const sageKey = extractIncomingSageKey(req, apiKey);
        if (sageKey) {
          await forwardPrepaid(`${cleanUpstream}/v1/chat/completions`, rawBody, req, res, sageKey);
          return;
        }
        if (!signer) {
          writeJson(res, 401, {
            error: {
              message: "No payment credential configured. Start x402-llm-proxy with --key (Base USDC private key) or --api-key (sk-sage-... prepaid key from " + cleanUpstream + "/topup).",
              type: "authentication_error",
            },
          });
          return;
        }

        const body = JSON.parse(rawBody || "{}");
        const route = resolveModelRoute(body.model);
        const payload = {
          messages: body.messages,
          prompt: body.prompt,
          max_tokens: Math.min(Number(body.max_tokens || route.maxOutputTokens), route.maxOutputTokens),
          temperature: body.temperature,
        };

        const { response, paid, amountUsd } = await signer.fetchPaid(`${cleanUpstream}${route.endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await response.json().catch(() => ({ error: "Invalid upstream JSON" }));
        if (!response.ok) {
          writeJson(res, response.status, data);
          return;
        }

        if (paid) {
          const st = signer.getStats();
          logger.log(`[x402 PAID] ${route.id} | $${amountUsd.toFixed(4)} Base USDC | session total: $${st.sessionSpentUsd.toFixed(4)}`);
        }

        const completion = data?.choices ? data : data?.data?.choices ? data.data : data;
        if (body.stream) {
          writeOpenAiSse(res, completion);
        } else {
          writeJson(res, 200, completion);
        }
        return;
      }

      if (path === "/v1/messages" && req.method === "POST") {
        const rawBody = await readBody(req);
        const sageKey = extractIncomingSageKey(req, apiKey);
        if (sageKey) {
          await forwardPrepaid(`${cleanUpstream}/v1/messages`, rawBody, req, res, sageKey);
          return;
        }
        if (!signer) {
          writeJson(res, 401, {
            type: "error",
            error: {
              type: "authentication_error",
              message: "No payment credential configured. Start x402-llm-proxy with --key (Base USDC private key) or --api-key (sk-sage-... prepaid key from " + cleanUpstream + "/topup).",
            },
          });
          return;
        }

        const body = JSON.parse(rawBody || "{}");
        const route = resolveModelRoute(body.model || "claude-sonnet-5-5");
        const messages = Array.isArray(body.messages)
          ? body.messages.map((m) => ({ role: m.role, content: extractTextFromContent(m.content) }))
          : [];
        const payload = {
          system: extractTextFromContent(body.system),
          messages,
          max_tokens: Math.min(Number(body.max_tokens || route.maxOutputTokens), route.maxOutputTokens),
          temperature: body.temperature,
        };

        const { response, paid, amountUsd } = await signer.fetchPaid(`${cleanUpstream}${route.endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await response.json().catch(() => ({ error: "Invalid upstream JSON" }));
        if (!response.ok) {
          writeJson(res, response.status, {
            type: "error",
            error: { type: "api_error", message: data?.error?.message || data?.error || `Upstream HTTP ${response.status}` },
          });
          return;
        }

        if (paid) {
          const st = signer.getStats();
          logger.log(`[x402 PAID] ${route.id} (Anthropic) | $${amountUsd.toFixed(4)} Base USDC | session total: $${st.sessionSpentUsd.toFixed(4)}`);
        }

        const completion = data?.choices ? data : data?.data?.choices ? data.data : data;
        const text = completion?.choices?.[0]?.message?.content ?? "";
        const anthropicMsg = {
          id: `msg_${randomUUID().replace(/-/g, "").slice(0, 24)}`,
          type: "message",
          role: "assistant",
          model: completion?.model || route.id,
          content: [{ type: "text", text }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: {
            input_tokens: completion?.usage?.prompt_tokens ?? 0,
            output_tokens: completion?.usage?.completion_tokens ?? 0,
          },
        };

        if (body.stream) {
          writeAnthropicSse(res, anthropicMsg);
        } else {
          writeJson(res, 200, anthropicMsg);
        }
        return;
      }

      writeJson(res, 404, { error: { message: `Unsupported route: ${req.method} ${path}`, type: "not_found" } });
    } catch (e) {
      logger.error(`[proxy error] ${e.message}`);
      writeJson(res, 502, { error: { message: e.message || "Proxy error", type: "proxy_error" } });
    }
  });

  return { server, mode, signer };
}
