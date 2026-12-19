import type { Route } from "../ipc.ts";
import type { ProviderId } from "./errors.ts";

export type AuthMethod = "api-key" | "official-account" | "local-endpoint";

export type ProviderInfo = {
  id: ProviderId;
  label: string;
  auth: readonly AuthMethod[];
  key: boolean;
  examples: readonly string[];
  hint: string;
};

export const providerList: readonly ProviderInfo[] = [
  {
    id: "openai",
    label: "OpenAI",
    auth: ["api-key", "official-account"],
    key: true,
    examples: ["gpt-4.1-mini", "gpt-4.1"],
    hint: "Chat completions at api.openai.com. The desktop app allows 2048 completion tokens for this route.",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    auth: ["api-key"],
    key: true,
    examples: ["claude-sonnet-4-5", "claude-haiku-4-5"],
    hint: "Messages API at api.anthropic.com. The key is sent as x-api-key, not as a bearer token.",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    auth: ["api-key"],
    key: true,
    examples: ["gemini-2.5-flash"],
    hint: "OpenAI-compatible Gemini endpoint. A request never falls back to another provider.",
  },
  {
    id: "xai",
    label: "xAI",
    auth: ["api-key"],
    key: true,
    examples: ["grok-3"],
    hint: "Chat completions at api.x.ai.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    auth: ["api-key"],
    key: true,
    examples: ["openai/gpt-4.1-mini"],
    hint: "Chat completions at openrouter.ai.",
  },
  {
    id: "ollama",
    label: "Ollama",
    auth: ["local-endpoint"],
    key: false,
    examples: ["llama3.2"],
    hint: "Loopback only: 127.0.0.1 port 11434. There is no API key, and a zero token rate is allowed.",
  },
  {
    id: "custom",
    label: "Custom endpoint",
    auth: ["api-key", "local-endpoint"],
    key: true,
    examples: [],
    hint: "Full HTTPS chat-completions URL. Redirects are off. Never put a key in the URL.",
  },
];

export function providerInfo(id: ProviderId) {
  return providerList.find((item) => item.id === id) ?? providerList[0];
}

export function endpointProblem(provider: ProviderId, endpoint: string) {
  if (provider !== "custom") {
    return endpoint ? "Only a custom route accepts an endpoint." : null;
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return "Enter a full HTTPS URL.";
  }
  if (url.protocol !== "https:") return "The custom endpoint must use HTTPS.";
  if (url.username || url.password)
    return "Remove the user name and password from the URL.";
  if (url.search || url.hash)
    return "Remove the query and fragment from the URL.";
  return null;
}

export function buildRoute(
  provider: ProviderId,
  endpoint: string,
):
  | { ok: true; route: Route }
  | { ok: false; code: "INVALID_PROVIDER"; detail: string } {
  if (provider === "custom") {
    const detail = endpointProblem(provider, endpoint);
    if (detail) return { ok: false, code: "INVALID_PROVIDER", detail };
    return { ok: true, route: { provider: "custom", endpoint } };
  }
  if (endpointProblem(provider, endpoint)) {
    return {
      ok: false,
      code: "INVALID_PROVIDER",
      detail: "Only a custom route accepts an endpoint.",
    };
  }
  return { ok: true, route: { provider } };
}

export function dollarsToMicros(input: string) {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const micros = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
  if (!Number.isSafeInteger(micros)) return null;
  return micros;
}

export function microsToDollarInput(micros: number) {
  const whole = Math.trunc(micros / 1_000_000);
  const fraction = String(Math.abs(micros % 1_000_000))
    .padStart(6, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function ratePerThousand(micros: number) {
  return (micros * 1000) / 1_000_000;
}

export function validateSettings(input: {
  provider: ProviderId;
  model: string;
  rate: number | null;
  limit: number | null;
}) {
  const model = input.model.trim();
  if (!model || model.length > 128)
    return "Enter a model name of 1 to 128 characters.";
  if (input.rate === null || input.limit === null)
    return "Enter whole microdollar amounts.";
  if (input.rate < 0 || input.rate > 1_000_000 || input.limit < 0) {
    return "Rates stop at 1000000 microdollars per token. The ceiling cannot be negative.";
  }
  if (!Number.isSafeInteger(input.rate) || !Number.isSafeInteger(input.limit)) {
    return "Use whole microdollar amounts.";
  }
  if (input.rate === 0 && input.provider !== "ollama") {
    return "Paid providers need a token rate above zero. Ollama may stay at zero.";
  }
  return null;
}

/**
 * The key as LockIn stores it: pasted surrounding whitespace removed. Returns null
 * for a key that still holds spaces, control or non-ASCII characters, which no
 * provider key contains and which cannot be sent in a request header.
 */
export function cleanKey(key: string): string | null {
  const trimmed = key.trim();
  return /^[\x21-\x7e]+$/.test(trimmed) ? trimmed : null;
}
