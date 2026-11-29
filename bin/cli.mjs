#!/usr/bin/env node
import { DEFAULT_UPSTREAM, MODEL_CATALOG } from "../src/models.mjs";
import { createProxyServer } from "../src/proxy.mjs";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out[k] = next;
      i++;
    } else {
      out[k] = true;
    }
  }
  return out;
}

function printHelp() {
  console.log(`x402-llm-proxy — Local OpenAI & Anthropic proxy backed by HTTP x402 USDC

Usage:
  npx x402-llm-proxy [options]

Options:
  --port <num>             Local port (default: 4020)
  --host <addr>            Bind host (default: 127.0.0.1)
  --upstream <url>         x402 gateway URL (default: ${DEFAULT_UPSTREAM})
  --key <0x...>            Base Mainnet EVM private key for x402 auto-pay (or env BASE_PRIVATE_KEY)
  --api-key <sk-sage-...>  Prepaid Base/Solana USDC API key (or env SAGE_API_KEY)
  --max-call-usd <num>     Max USDC allowed per single request (default: 0.05)
  --max-session-usd <num>  Max USDC allowed per session (default: 2.00)
  --models                 Print available frontier models & prices and exit
  --test                   Run a free live 402 quote check against the upstream gateway
  --help                   Show this help

Examples:
  # Pay per call with Base USDC (no credit card, no API key):
  BASE_PRIVATE_KEY=0x... npx x402-llm-proxy

  # Use a prepaid Base/Solana USDC key (true streaming + Claude Code tool use):
  SAGE_API_KEY=sk-sage-... npx x402-llm-proxy

  # Connect Claude Code:
  ANTHROPIC_BASE_URL=http://127.0.0.1:4020 ANTHROPIC_API_KEY=x402 claude

  # Connect Cursor / Cline / OpenAI SDK:
  OPENAI_BASE_URL=http://127.0.0.1:4020/v1 OPENAI_API_KEY=x402
`);
}

function printModels() {
  console.log("\nFrontier Models (Full-Strength Passthrough — Base & Solana USDC)\n");
  for (const m of MODEL_CATALOG) {
    console.log(`  ${m.id.padEnd(20)} $${m.priceUsd.toFixed(3)} USDC   ${m.endpoint.padEnd(24)} ${m.summary}`);
  }
  console.log(`\nPrepaid API Key Top-Up (Base & Solana USDC): ${DEFAULT_UPSTREAM}/topup\n`);
}

async function runDryTest(upstream) {
  const base = upstream.replace(/\/+$/, "");
  const health = await fetch(`${base}/health`, {
    headers: { "User-Agent": "x402-llm-proxy/1.0.0" },
  }).then((r) => r.json());
  const probe = await fetch(`${base}/v1/llm/claude-sonnet`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "x402-llm-proxy/1.0.0" },
    body: JSON.stringify({ prompt: "Reply OK", max_tokens: 16 }),
  });
  const payHdr = probe.headers.get("payment-required");
  const decoded = payHdr ? JSON.parse(Buffer.from(payHdr, "base64").toString("utf8")) : null;
  console.log(
    JSON.stringify(
      {
        ok: probe.status === 402 && Boolean(decoded?.accepts?.length),
        upstream: base,
        service: health.service,
        version: health.version,
        probeStatus: probe.status,
        acceptedNetworks: (decoded?.accepts || []).map((a) => ({
          network: a.network,
          amountUsdc: Number(a.amount) / 1e6,
          payTo: a.payTo,
        })),
      },
      null,
      2
    )
  );
  if (probe.status !== 402) process.exit(1);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printHelp();
  process.exit(0);
}
if (args.models) {
  printModels();
  process.exit(0);
}

const upstream = String(args.upstream || process.env.X402_UPSTREAM || DEFAULT_UPSTREAM);
if (args.test) {
  await runDryTest(upstream);
  process.exit(0);
}

const port = Number(args.port || process.env.PORT || 4020);
const host = String(args.host || "127.0.0.1");
const privateKey = String(args.key || process.env.BASE_PRIVATE_KEY || process.env.EVM_PRIVATE_KEY || "");
const apiKey = String(args["api-key"] || process.env.SAGE_API_KEY || "");
const maxCallUsd = Number(args["max-call-usd"] || 0.05);
const maxSessionUsd = Number(args["max-session-usd"] || 2.0);

const { server, mode, signer } = createProxyServer({
  upstream,
  privateKey,
  apiKey,
  maxCallUsd,
  maxSessionUsd,
});

server.listen(port, host, () => {
  console.log(`x402-llm-proxy listening on http://${host}:${port}`);
  console.log(`  Mode:      ${mode}${signer ? ` (${signer.address})` : ""}`);
  console.log(`  Upstream:  ${upstream}`);
  if (signer) console.log(`  Caps:      $${maxCallUsd.toFixed(3)}/call, $${maxSessionUsd.toFixed(2)}/session`);
  console.log(`  OpenAI:    http://${host}:${port}/v1`);
  console.log(`  Anthropic: http://${host}:${port}`);
  console.log(`  Health:    http://${host}:${port}/health`);
});
