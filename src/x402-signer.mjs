import { randomBytes } from "node:crypto";
import { privateKeyToAccount } from "viem/accounts";

const BASE_CHAIN_ID = 8453;
const TRANSFER_WITH_AUTH_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
};

function decodeBase64Json(b64) {
  return JSON.parse(Buffer.from(String(b64 || "").trim(), "base64").toString("utf8"));
}

function encodeBase64Json(obj) {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}

export function createX402Signer({ privateKey, maxCallUsd = 0.05, maxSessionUsd = 2.0 }) {
  const normalized = String(privateKey || "").trim();
  if (!/^0x[a-fA-F0-9]{64}$/.test(normalized)) {
    throw new Error("Invalid EVM private key: expected 66-character 0x-prefixed hex string");
  }
  const account = privateKeyToAccount(normalized);
  let sessionSpentAtomic = 0n;
  let paidCalls = 0;

  async function signBaseV2Payment(paymentRequired) {
    const accepts = Array.isArray(paymentRequired?.accepts) ? paymentRequired.accepts : [];
    const req = accepts.find((a) => a.network === "eip155:8453" && a.scheme === "exact");
    if (!req) {
      throw new Error("Upstream HTTP 402 does not offer an eip155:8453 exact USDC payment option");
    }

    const amountAtomic = BigInt(req.amount);
    const amountUsd = Number(amountAtomic) / 1e6;
    const projectedSessionUsd = Number(sessionSpentAtomic + amountAtomic) / 1e6;

    if (amountUsd > maxCallUsd) {
      throw new Error(`Safety cap blocked payment: quote $${amountUsd.toFixed(6)} exceeds --max-call-usd $${maxCallUsd.toFixed(4)}`);
    }
    if (projectedSessionUsd > maxSessionUsd) {
      throw new Error(`Session cap reached: projected $${projectedSessionUsd.toFixed(6)} exceeds --max-session-usd $${maxSessionUsd.toFixed(4)}`);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const validAfter = BigInt(Math.max(0, nowSec - 600));
    const validBefore = BigInt(nowSec + Number(req.maxTimeoutSeconds || 60));
    const nonce = "0x" + randomBytes(32).toString("hex");

    const signature = await account.signTypedData({
      domain: {
        name: req.extra?.name || "USD Coin",
        version: req.extra?.version || "2",
        chainId: BASE_CHAIN_ID,
        verifyingContract: req.asset,
      },
      types: TRANSFER_WITH_AUTH_TYPES,
      primaryType: "TransferWithAuthorization",
      message: {
        from: account.address,
        to: req.payTo,
        value: amountAtomic,
        validAfter,
        validBefore,
        nonce,
      },
    });

    const payload = {
      x402Version: 2,
      resource: paymentRequired.resource,
      accepted: req,
      payload: {
        signature,
        authorization: {
          from: account.address,
          to: req.payTo,
          value: String(amountAtomic),
          validAfter: String(validAfter),
          validBefore: String(validBefore),
          nonce,
        },
      },
    };

    return { headerValue: encodeBase64Json(payload), amountAtomic, amountUsd, payTo: req.payTo };
  }

  async function fetchPaid(url, init = {}) {
    const baseHeaders = {
      "User-Agent": "x402-llm-proxy/1.0.0 (+https://github.com/mazhic87/x402-llm-proxy)",
      ...(init.headers || {}),
    };
    const first = await fetch(url, { ...init, headers: baseHeaders });
    if (first.status !== 402) {
      return { response: first, paid: false, amountUsd: 0 };
    }

    const payReqHdr = first.headers.get("payment-required");
    if (!payReqHdr) {
      throw new Error("Upstream returned HTTP 402 without a v2 PAYMENT-REQUIRED header");
    }
    const paymentRequired = decodeBase64Json(payReqHdr);
    const signed = await signBaseV2Payment(paymentRequired);

    const second = await fetch(url, {
      ...init,
      headers: {
        ...baseHeaders,
        "PAYMENT-SIGNATURE": signed.headerValue,
      },
    });

    if (second.ok) {
      sessionSpentAtomic += signed.amountAtomic;
      paidCalls += 1;
    }

    return {
      response: second,
      paid: second.ok,
      amountUsd: second.ok ? signed.amountUsd : 0,
      payTo: signed.payTo,
    };
  }

  return {
    address: account.address,
    signBaseV2Payment,
    fetchPaid,
    getStats() {
      return {
        wallet: account.address,
        paidCalls,
        sessionSpentUsd: Number((Number(sessionSpentAtomic) / 1e6).toFixed(6)),
        maxCallUsd,
        maxSessionUsd,
      };
    },
  };
}
