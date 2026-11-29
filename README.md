# x402-llm-proxy

Local **OpenAI** and **Anthropic** compatible API proxy that lets **Claude Code**, **Cursor**, **Cline**, **Continue**, **OpenClaw**, and any OpenAI/Anthropic SDK call full-strength **Claude 5.5**, **GPT-6.2**, and **Gemini 4** with **Base or Solana USDC** — no credit card, no monthly subscription, and no region lock.

Private keys stay strictly on `127.0.0.1` and sign EIP-3009 gasless USDC authorizations locally per call with hard spend caps.

## Supported Frontier Models

| Model ID | Upstream Endpoint | Price (USDC) |
| --- | --- | ---: |
| `claude-sonnet-5-5` | `/v1/llm/claude-sonnet` | 0.015 |
| `claude-opus-5-5` | `/v1/llm/claude-opus` | 0.030 |
| `claude-haiku-5-5` | `/v1/llm/claude-haiku` | 0.002 |
| `gpt-6.2-astra` | `/v1/llm/gpt-flagship` | 0.005 |
| `gpt-6.2-sol` | `/v1/llm/gpt-fast` | 0.002 |
| `gemini-4-argon` | `/v1/llm/gemini-pro` | 0.006 |
| `gemini-3.8-flash` | `/v1/llm/gemini-flash` | 0.003 |

Full gateway specification & prepaid top-up: https://sage-x402-tools.sage-ibis.workers.dev

## Quickstart

### 1. Free Connectivity & Quote Test (0 USDC)

```bash
npx x402-llm-proxy --test
npx x402-llm-proxy --models
```

### 2. Mode A — Pay Per Call with Base USDC (HTTP x402, Zero API Key)

```bash
BASE_PRIVATE_KEY=0xYOUR_HOT_WALLET_KEY npx x402-llm-proxy --max-call-usd 0.05 --max-session-usd 2.00
```

### 3. Mode B — Prepaid API Key (Base or Solana USDC, True Native Streaming + Tool Use)

Generate a key and credit it with Base or Solana USDC at https://sage-x402-tools.sage-ibis.workers.dev/topup, then run:

```bash
SAGE_API_KEY=sk-sage-... npx x402-llm-proxy
```

## Connect Your Tools

### Claude Code

```bash
ANTHROPIC_BASE_URL=http://127.0.0.1:4020 ANTHROPIC_API_KEY=x402 claude
```

### Cursor / Cline / Continue / Open WebUI

- **Base URL**: `http://127.0.0.1:4020/v1`
- **API Key**: `x402` (or your `sk-sage-...` prepaid key)
- **Model**: `claude-sonnet-5-5`, `gpt-6.2-astra`, `gemini-4-argon`, etc.

### Python OpenAI SDK

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:4020/v1", api_key="x402")
resp = client.chat.completions.create(
    model="claude-sonnet-5-5",
    messages=[{"role": "user", "content": "Write a minimal Rust HTTP health check."}],
)
print(resp.choices[0].message.content)
```

## Security Model

- Binds to `127.0.0.1` by default (never exposed to LAN unless explicitly passed `--host`).
- `BASE_PRIVATE_KEY` never leaves your machine; only signed EIP-3009 authorizations for the exact quoted amount are sent in the `PAYMENT-SIGNATURE` header.
- Built-in `--max-call-usd` (default `0.05`) and `--max-session-usd` (default `2.00`) prevent unexpected spend.

## License

MIT
