---
name: x402-llm-proxy
description: Run a local OpenAI & Anthropic API proxy backed by HTTP x402 Base/Solana USDC micropayments for Claude Code, Cursor, Cline, and OpenClaw to access full-strength Claude 5.5, GPT-6.2, and Gemini 4 without a credit card.
---

# x402-llm-proxy Skill

Start a local OpenAI (`http://127.0.0.1:4020/v1`) and Anthropic (`http://127.0.0.1:4020`) proxy backed by full-strength Claude 5.5, GPT-6.2, and Gemini 4 via HTTP x402 USDC:

```bash
# Free quote & health verification
npx x402-llm-proxy --test

# Pay-per-call Base USDC mode
BASE_PRIVATE_KEY=0x... npx x402-llm-proxy --max-call-usd 0.05 --max-session-usd 2.00

# Prepaid Base/Solana USDC key mode (https://sage-x402-tools.sage-ibis.workers.dev/topup)
SAGE_API_KEY=sk-sage-... npx x402-llm-proxy
```

Direct gateway endpoints (no proxy needed for x402-native agents):
- `POST https://sage-x402-tools.sage-ibis.workers.dev/v1/llm/claude-sonnet` (0.015 USDC)
- `POST https://sage-x402-tools.sage-ibis.workers.dev/v1/llm/claude-opus` (0.030 USDC)
- `POST https://sage-x402-tools.sage-ibis.workers.dev/v1/llm/gpt-flagship` (0.005 USDC)
- `POST https://sage-x402-tools.sage-ibis.workers.dev/v1/llm/gemini-pro` (0.006 USDC)
- Remote MCP: `https://sage-x402-tools.sage-ibis.workers.dev/mcp`
