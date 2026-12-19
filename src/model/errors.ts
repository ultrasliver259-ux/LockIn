export type ProviderId =
  | "openai"
  | "anthropic"
  | "gemini"
  | "xai"
  | "openrouter"
  | "ollama"
  | "custom";

const providerNotes: Record<string, Partial<Record<ProviderId, string>>> = {
  PROVIDER_REJECTED: {
    openai:
      "OpenAI refused the chat request. Check the key and model. The reservation was released.",
    anthropic:
      "Anthropic refused the Messages request. The key is sent as x-api-key. The reservation was released.",
    gemini:
      "Gemini’s OpenAI-compatible endpoint refused the request. The reservation was released.",
    xai: "xAI refused the chat request. The reservation was released.",
    openrouter:
      "OpenRouter refused the chat request. The reservation was released.",
    ollama:
      "Ollama refused the local request. Confirm it is listening on 127.0.0.1 port 11434. The reservation was released.",
    custom:
      "The custom endpoint refused the request. Confirm the HTTPS URL and key. The reservation was released.",
  },
  PROVIDER_UNREACHABLE: {
    ollama:
      "Ollama is not answering on 127.0.0.1 port 11434. Start Ollama and try again. The reservation was released.",
    custom:
      "The custom endpoint could not be reached. Check the HTTPS URL and your connection. The reservation was released.",
  },
  CREDENTIAL_UNAVAILABLE: {
    ollama:
      "Ollama does not use an API key. hasKey stays false for this route.",
    custom: "The OS credential store has no key for this exact HTTPS endpoint.",
  },
  INVALID_PROVIDER: {
    custom:
      "Custom routes need a full HTTPS chat-completions URL with no user name, password, query, or fragment.",
    ollama:
      "Ollama only uses its built-in loopback URL. Do not attach another endpoint.",
  },
};

const exportReasons: Record<string, string> = {
  UNSUPPORTED_FORMAT: "This file is not a format LockIn can read.",
  MALFORMED_JSON: "The JSON in this file could not be read.",
  MALFORMED_CSV: "The CSV in this file could not be read.",
  MISSING_COLUMNS: "The file is missing columns LockIn needs.",
  MULTIPLE_STUDENTS:
    "This file looks like it contains more than one student's records.",
  AMBIGUOUS_RECORDS:
    "This file looks like it contains more than one student's records.",
  NO_COURSES: "The file did not contain any courses.",
  TOO_LARGE: "The file is over the 5 MB import limit.",
};

export function explainExport(code: string, reason?: string) {
  const base = explain(code);
  const detail = reason ? exportReasons[reason] : undefined;
  return detail ? { ...base, detail } : base;
}

export function explain(code: string, provider?: ProviderId) {
  const specific = provider ? providerNotes[code]?.[provider] : undefined;
  const messages: Record<string, { title: string; detail: string }> = {
    DATABASE: {
      title: "The local database could not be used",
      detail:
        "LockIn left the course snapshot unchanged. Try the action again after the file is available.",
    },
    INVALID_COURSE: {
      title: "The course format was rejected",
      detail:
        "Credits, category weights, and ordinary point values must be positive. Bonus items use zero possible points. Pending and missing items cannot include an earned score.",
    },
    INVALID_SETTINGS: {
      title: "The rate or lifetime ceiling was rejected",
      detail:
        "Use a whole number of microdollars, at most 1000000 per token. Only Ollama may use a zero rate. The model name must be 1 to 128 characters.",
    },
    BUDGET_EXCEEDED: {
      title: "The lifetime ceiling would be exceeded",
      detail:
        "This request was not sent. The ceiling is a local estimate, not the provider’s invoice. Raise it only if you mean to, or lower the rate.",
    },
    INVALID_PROVIDER: {
      title: "The provider route is not valid",
      detail:
        specific ??
        "Choose one of the seven routes. Only a custom route accepts an endpoint.",
    },
    CREDENTIAL_UNAVAILABLE: {
      title: "No usable credential is stored",
      detail:
        specific ??
        "The operating system credential store had no key, or it could not be opened. LockIn cannot show a stored key.",
    },
    ACTIVE_ASSESSMENT: {
      title: "Active assessments are blocked",
      detail:
        "The desktop app rejects active_assessment when it is true. Nothing was sent.",
    },
    PROVIDER_REJECTED: {
      title: "The provider rejected the request",
      detail:
        specific ??
        "The provider returned a refusal. The local reservation was released.",
    },
    PROVIDER_UNCONFIRMED: {
      title: "The provider outcome is uncertain",
      detail:
        "LockIn kept the reservation. Do not retry automatically. Compare the charge with the provider before releasing it.",
    },
    PROVIDER_UNREACHABLE: {
      title: "The provider could not be reached",
      detail:
        specific ??
        "LockIn could not connect, so the request was not sent and the reservation was released. Check your connection and try again.",
    },
    EMPTY_RESPONSE: {
      title: "The provider returned no text",
      detail:
        "Token usage was still recorded. The reply is not treated as success.",
    },
    INVALID_SOURCE: {
      title: "The export source does not match its course ids",
      detail:
        "Each course id must start with the parser source, a colon, and then a name. JSON imports use json:.",
    },
    ABORTED: {
      title: "The action was cancelled",
      detail: "Nothing was saved. You can try the same file again.",
    },
    CONSENT_REQUIRED: {
      title: "Consent is required before that request",
      detail:
        "LockIn did not send the text. Confirm that you want it sent, then try again.",
    },
    PLAN_LIMIT: {
      title: "The ChatGPT plan allowance is used up",
      detail:
        "The ChatGPT plan allowance is used up, so there is no reply. Reset the allowance or upgrade the plan in ChatGPT Settings → Usage. LockIn will not send this request through a paid API.",
    },
    PLAN_RATE_LIMITED: {
      title: "ChatGPT is limiting requests",
      detail:
        "Wait before trying again. This request stayed on the ChatGPT account.",
    },
    PLAN_USAGE_UNAVAILABLE: {
      title: "ChatGPT could not check plan usage",
      detail: "Try again later. This request stayed on the ChatGPT account.",
    },
    PLAN_INELIGIBLE: {
      title: "This ChatGPT account cannot use plan tutoring",
      detail:
        "The account or workspace is ineligible for plan usage. This request stayed on the ChatGPT account.",
    },
    CHATGPT_REAUTH_REQUIRED: {
      title: "ChatGPT needs you to sign in again",
      detail:
        "The saved connection is no longer valid. Reconnect on the Providers screen. This request stayed on the ChatGPT account.",
    },
    CHATGPT_AUTH_FAILED: {
      title: "ChatGPT did not accept the connection",
      detail:
        "LockIn could not reach ChatGPT's sign-in service or read its answer. Check your connection and try again. If it keeps failing, reconnect on the Providers screen.",
    },
    CHATGPT_SESSION_BUSY: {
      title: "Another LockIn window is using ChatGPT",
      detail:
        "Another running copy of LockIn holds this ChatGPT connection. Close it, then try again.",
    },
    CHATGPT_AUTH_TIMEOUT: {
      title: "ChatGPT sign-in timed out",
      detail: "Start again on the Providers screen when you are ready.",
    },
    CHATGPT_AUTH_CANCELLED: {
      title: "ChatGPT sign-in was cancelled",
      detail: "Nothing was connected. Start again on the Providers screen.",
    },
    CHATGPT_BROWSER_FAILED: {
      title: "The system browser did not open",
      detail:
        "LockIn could not open your browser for ChatGPT sign-in. Try again on the Providers screen.",
    },
    CHATGPT_CONSENT_DECLINED: {
      title: "ChatGPT plan access was declined",
      detail:
        "LockIn did not get permission to use your ChatGPT plan. You can connect again on the Providers screen.",
    },
    PROVIDER_STREAM_FAILED: {
      title: "The reply did not finish",
      detail:
        "ChatGPT stopped sending text. Any partial reply is marked unfinished. Send again if you want another reply.",
    },
    INVALID_PROVIDER_STREAM: {
      title: "ChatGPT did not return a text stream",
      detail:
        "There is no complete reply to show. Any text that arrived is marked unfinished. Nothing was sent through a paid API. Try the request again.",
    },
    PROVIDER_STREAM_INCOMPLETE: {
      title: "The reply stopped early",
      detail:
        "The account stream ended before the reply was finished. The text already shown stays marked unfinished.",
    },
    PROVIDER_STREAM_TOO_LARGE: {
      title: "The reply is too large",
      detail:
        "LockIn stopped reading the account stream at its size limit. The partial reply is unfinished.",
    },
    INVALID_IMPORT: {
      title: "The import was rejected",
      detail:
        "The desktop app did not save this file. Review the preview before trying again.",
    },
    ACCESS_DENIED: {
      title: "The file could not be opened",
      detail:
        "The desktop app was not allowed to read that file. Choose it again.",
    },
    EXPORT_TOO_LARGE: {
      title: "The export is over 5 MB",
      detail:
        "Choose a smaller UTF-8 file. The desktop import stops before parsing a file this large.",
    },
    INVALID_EXPORT: {
      title: "The file could not be parsed",
      detail:
        "The normalized JSON parser expects a UTF-8 JSON array of courses.",
    },
    EMPTY_IMPORT: {
      title: "This file has no assignments to save",
      detail:
        "The file has no courses, or a course with no assignments. LockIn will not replace a saved course with an empty snapshot.",
    },
    DESKTOP_ONLY: {
      title: "This action runs in the desktop app",
      detail:
        "The browser preview can inspect the interface and sample courses. Keys, saves, usage, and tutoring run in the desktop app.",
    },
    SAMPLE_DESK: {
      title: "The sample desk is not saved",
      detail:
        "These courses are synthetic. Switch to saved courses before writing to the database.",
    },
    IPC_FAILURE: {
      title: "LockIn could not complete that action",
      detail:
        "The desktop bridge returned an unexpected result. No secret or raw provider payload is shown here.",
    },
  };
  return messages[code] ?? messages.IPC_FAILURE;
}
