//! Incremental SSE decoder for text-only Responses API consumers.
use serde_json::Value;
use std::collections::BTreeMap;

const MAX_BYTES: usize = 1024 * 1024;
const INVALID: &str = "INVALID_PROVIDER_STREAM";
/// Event names a diagnostic may show. Anything else is counted as "other", so a
/// copied diagnostic can never carry provider-chosen or user-derived text.
const EVENT_NAMES: &[&str] = &[
    "response.created",
    "response.in_progress",
    "response.queued",
    "response.output_item.added",
    "response.output_item.done",
    "response.content_part.added",
    "response.content_part.done",
    "response.output_text.delta",
    "response.output_text.done",
    "response.refusal.delta",
    "response.refusal.done",
    "response.reasoning_summary_part.added",
    "response.reasoning_summary_part.done",
    "response.reasoning_summary_text.delta",
    "response.reasoning_summary_text.done",
    "response.completed",
    "response.incomplete",
    "response.failed",
    "error",
];

/// Provider error codes a diagnostic may show; any other code is "other".
const PROVIDER_CODES: &[&str] = &[
    "subscription_sharing_usage_limit_exceeded",
    "subscription_sharing_usage_unavailable",
    "subscription_sharing_user_not_eligible",
    "subscription_sharing_v2_client_not_enabled",
    "invalid_request_error",
    "invalid_request",
    "unsupported_parameter",
    "model_not_found",
    "invalid_api_key",
    "insufficient_quota",
    "rate_limit_exceeded",
    "server_error",
    "invalid_grant",
    "invalid_token",
    "token_expired",
];

fn known(list: &[&'static str], value: &str) -> &'static str {
    list.iter()
        .find(|item| **item == value)
        .copied()
        .unwrap_or("other")
}

#[derive(Debug, PartialEq, Eq)]
pub enum Event {
    Text(String),
    Completed(Option<i64>),
}

#[derive(Default)]
pub struct Decoder {
    line: Vec<u8>,
    data: Vec<u8>,
    bytes: usize,
    started: bool,
    completed: bool,
    error: Option<&'static str>,
    kinds: BTreeMap<&'static str, u32>,
    provider_code: Option<&'static str>,
}

/// The provider's error code from an error object, reduced to a known value or "other".
pub fn provider_code(value: &Value) -> Option<&'static str> {
    value["response"]["error"]["code"]
        .as_str()
        .or_else(|| value["error"]["code"].as_str())
        .or_else(|| value["code"].as_str())
        .or_else(|| value["error"].as_str())
        .map(|code| known(PROVIDER_CODES, code))
}

/// Map an OpenAI error object (HTTP body, `error` event or `response.failed`) to a LockIn code.
pub fn error_code(value: &Value) -> Option<&'static str> {
    let code = value["response"]["error"]["code"]
        .as_str()
        .or_else(|| value["error"]["code"].as_str())
        .or_else(|| value["code"].as_str())?;
    Some(match code {
        "subscription_sharing_usage_limit_exceeded" => "PLAN_LIMIT",
        "subscription_sharing_usage_unavailable" => "PLAN_USAGE_UNAVAILABLE",
        "subscription_sharing_user_not_eligible" => "PLAN_INELIGIBLE",
        _ => "PROVIDER_STREAM_FAILED",
    })
}

impl Decoder {
    /// Accept arbitrary byte chunks, including splits inside UTF-8 and CRLF.
    ///
    /// Events decoded before a failure in the same chunk are still returned. The
    /// failure itself is returned by the next `push` or by `finish`, so text that
    /// shares a network chunk with a terminal error is not lost.
    pub fn push(&mut self, chunk: &[u8]) -> Result<Vec<Event>, &'static str> {
        if let Some(error) = self.error {
            return Err(error);
        }
        let mut events = Vec::new();
        if let Err(error) = self.decode(chunk, &mut events) {
            self.error = Some(error);
            if events.is_empty() {
                return Err(error);
            }
        }
        Ok(events)
    }

    fn decode(&mut self, chunk: &[u8], events: &mut Vec<Event>) -> Result<(), &'static str> {
        if chunk.len() > MAX_BYTES - self.bytes {
            return Err("PROVIDER_STREAM_TOO_LARGE");
        }
        self.bytes += chunk.len();
        for segment in chunk.split_inclusive(|byte| *byte == b'\n') {
            self.line.extend_from_slice(segment);
            if !self.started {
                // The SSE spec allows one leading UTF-8 byte order mark.
                if self.line.len() < 3 && b"\xEF\xBB\xBF".starts_with(&self.line) {
                    continue;
                }
                if self.line.starts_with(b"\xEF\xBB\xBF") {
                    self.line.drain(..3);
                }
                self.started = true;
            }
            if segment.last() != Some(&b'\n') {
                continue;
            }
            let line = &self.line[..self.line.len() - 1];
            let line = line.strip_suffix(b"\r").unwrap_or(line);
            if line.is_empty() {
                if !self.data.is_empty() {
                    let event = self.dispatch()?;
                    events.extend(event);
                    self.data.clear();
                }
            } else if let Some(data) = line.strip_prefix(b"data:") {
                let data = data.strip_prefix(b" ").unwrap_or(data);
                self.data.extend_from_slice(data);
                self.data.push(b'\n');
            }
            self.line.clear();
        }
        Ok(())
    }

    fn dispatch(&mut self) -> Result<Option<Event>, &'static str> {
        let data = self.data.strip_suffix(b"\n").unwrap_or(&self.data);
        if data.trim_ascii().is_empty() {
            return Ok(None);
        }
        if data == b"[DONE]" {
            self.count("done");
            return Ok(None);
        }
        let Ok(value) = serde_json::from_slice::<Value>(data) else {
            self.count("unparseable");
            return Err(INVALID);
        };
        match value["type"].as_str() {
            Some(kind) => self.count(known(EVENT_NAMES, kind)),
            None => self.count("untyped"),
        }
        let event = classify(&value).inspect_err(|_| {
            self.provider_code = provider_code(&value);
        })?;
        if self.completed {
            // Nothing may add text after the response finished; other events are ignored.
            return match event {
                Some(Event::Text(_)) | Some(Event::Completed(_)) => Err(INVALID),
                None => Ok(None),
            };
        }
        self.completed = matches!(event, Some(Event::Completed(_)));
        Ok(event)
    }

    /// Event names seen so far with their counts. Holds no payload text.
    pub fn kinds(&self) -> &BTreeMap<&'static str, u32> {
        &self.kinds
    }

    /// The allowlisted provider code of a terminal `error` or `response.failed` event.
    pub fn provider_code(&self) -> Option<&'static str> {
        self.provider_code
    }

    /// The failure recorded so far, if any.
    pub fn failed(&self) -> Option<&'static str> {
        self.error
    }

    pub fn completed(&self) -> bool {
        self.completed
    }

    pub fn bytes(&self) -> usize {
        self.bytes
    }

    fn count(&mut self, kind: &'static str) {
        *self.kinds.entry(kind).or_default() += 1;
    }

    pub fn finish(&self) -> Result<(), &'static str> {
        if let Some(error) = self.error {
            return Err(error);
        }
        if self.completed && self.data.is_empty() && self.line.trim_ascii().is_empty() {
            Ok(())
        } else {
            Err("PROVIDER_STREAM_INCOMPLETE")
        }
    }
}

fn classify(value: &Value) -> Result<Option<Event>, &'static str> {
    let Some(kind) = value["type"].as_str() else {
        // An untyped error object is still an error. Other untyped objects carry no
        // text, so they are skipped like unknown event types, as OpenAI's devkit does.
        return match error_code(value) {
            Some(code) => Err(code),
            None => Ok(None),
        };
    };
    match kind {
        "response.output_text.delta" => Ok(Some(Event::Text(
            value["delta"].as_str().ok_or(INVALID)?.into(),
        ))),
        "response.completed" => Ok(Some(Event::Completed(
            value["response"]["usage"]["total_tokens"]
                .as_i64()
                .filter(|n| (0..=1_000_000_000).contains(n)),
        ))),
        "response.incomplete" => Err("PROVIDER_STREAM_INCOMPLETE"),
        "response.failed" | "error" => Err(error_code(value).unwrap_or("PROVIDER_STREAM_FAILED")),
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DELTA: &str = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"café ✓\"}\n\n";
    const DONE: &str =
        "data: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"total_tokens\":7}}}\n\n";

    /// Feed `wire` in chunks of every size from 1 to 16 bytes and require the same outcome.
    fn run(wire: &str) -> (Vec<Event>, Result<(), &'static str>) {
        let mut first = None;
        for size in 1..=16 {
            let mut decoder = Decoder::default();
            let mut events = Vec::new();
            let mut end = Ok(());
            for chunk in wire.as_bytes().chunks(size) {
                match decoder.push(chunk) {
                    Ok(more) => events.extend(more),
                    Err(error) => {
                        end = Err(error);
                        break;
                    }
                }
            }
            let end = end.and_then(|_| decoder.finish());
            let outcome = (events, end);
            match &first {
                None => first = Some(outcome),
                Some(seen) => assert_eq!(seen, &outcome, "chunk size {size}"),
            }
        }
        first.unwrap()
    }

    #[test]
    fn fragmented_stream_with_lifecycle_events_and_crlf() {
        let wire = format!(
            "event: response.created\r\ndata: {{\"type\":\"response.created\",\"response\":{{}}}}\r\n\r\n: keepalive\n\n{}{}",
            DELTA.replace("\n\n", "\r\n\r\n"),
            DONE
        );
        assert_eq!(
            run(&wire),
            (
                vec![Event::Text("café ✓".into()), Event::Completed(Some(7))],
                Ok(())
            )
        );
    }

    #[test]
    fn leading_bom_and_done_sentinel_are_not_errors() {
        let wire = format!("\u{feff}{DELTA}{DONE}data: [DONE]\n\n");
        assert_eq!(
            run(&wire),
            (
                vec![Event::Text("café ✓".into()), Event::Completed(Some(7))],
                Ok(())
            )
        );
    }

    #[test]
    fn account_limit_errors_are_classified_in_every_shape() {
        for body in [
            r#"{"type":"error","code":"subscription_sharing_usage_limit_exceeded","message":"m"}"#,
            r#"{"type":"error","error":{"code":"subscription_sharing_usage_limit_exceeded"}}"#,
            r#"{"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}"#,
            r#"{"error":{"code":"subscription_sharing_usage_limit_exceeded","message":"m"}}"#,
        ] {
            assert_eq!(
                run(&format!("data: {body}\n\n")),
                (vec![], Err("PLAN_LIMIT")),
                "{body}"
            );
        }
        assert_eq!(
            run("data: {\"type\":\"error\",\"error\":{\"code\":\"subscription_sharing_user_not_eligible\"}}\n\n"),
            (vec![], Err("PLAN_INELIGIBLE"))
        );
        assert_eq!(
            run("data: {\"type\":\"error\",\"code\":\"server_error\"}\n\n"),
            (vec![], Err("PROVIDER_STREAM_FAILED"))
        );
    }

    #[test]
    fn malformed_payloads_stay_invalid() {
        for wire in [
            "data: {not json}\n\n",
            "data: {\"type\":\"response.output_text.delta\",\"delta\":5}\n\n",
        ] {
            assert_eq!(run(wire), (vec![], Err(INVALID)), "{wire}");
        }
        let late = format!("{DONE}{DELTA}");
        assert_eq!(run(&late), (vec![Event::Completed(Some(7))], Err(INVALID)));
    }

    #[test]
    fn text_before_an_error_in_the_same_chunk_is_kept() {
        let wire = format!(
            "{DELTA}data: {{\"type\":\"response.failed\",\"response\":{{\"error\":{{\"code\":\"subscription_sharing_usage_limit_exceeded\"}}}}}}\n\n"
        );
        let mut decoder = Decoder::default();
        assert_eq!(
            decoder.push(wire.as_bytes()),
            Ok(vec![Event::Text("café ✓".into())])
        );
        assert_eq!(decoder.failed(), Some("PLAN_LIMIT"));
        assert_eq!(decoder.push(b"more"), Err("PLAN_LIMIT"));
        assert_eq!(decoder.finish(), Err("PLAN_LIMIT"));
        assert_eq!(
            run(&wire),
            (vec![Event::Text("café ✓".into())], Err("PLAN_LIMIT"))
        );
    }

    #[test]
    fn untyped_objects_without_errors_are_skipped() {
        let wire = format!("data: {{\"no_type\":true}}\n\n{DELTA}{DONE}");
        assert_eq!(
            run(&wire),
            (
                vec![Event::Text("café ✓".into()), Event::Completed(Some(7))],
                Ok(())
            )
        );
    }

    #[test]
    fn diagnostics_record_event_names_only() {
        let wire = format!(
            "data: {{\"type\":\"response.created\"}}\n\ndata: {{\"type\":\"secret text here\"}}\n\n{DELTA}{DELTA}{DONE}data: [DONE]\n\n"
        );
        let mut decoder = Decoder::default();
        decoder.push(wire.as_bytes()).unwrap();
        decoder.finish().unwrap();
        let kinds: Vec<_> = decoder.kinds().iter().map(|(k, n)| (*k, *n)).collect();
        assert_eq!(
            kinds,
            [
                ("done", 1),
                ("other", 1),
                ("response.completed", 1),
                ("response.created", 1),
                ("response.output_text.delta", 2)
            ]
        );
        assert!(decoder.completed());
        assert_eq!(decoder.bytes(), wire.len());
        let mut failed = Decoder::default();
        let _ =
            failed.push(b"data: {\"type\":\"error\",\"error\":{\"code\":\"student-12345\"}}\n\n");
        assert_eq!(failed.provider_code(), Some("other"));
        assert_eq!(failed.kinds().get("error"), Some(&1));
        for value in ["student-12345", "sk-proj-abc123", "a b"] {
            assert_eq!(
                provider_code(&serde_json::json!({"error": {"code": value}})),
                Some("other")
            );
        }
        assert_eq!(
            provider_code(&serde_json::json!({"error": "invalid_grant"})),
            Some("invalid_grant")
        );
    }

    #[test]
    fn interrupted_streams_are_incomplete() {
        let cut = format!("{DELTA}data: {{\"type\":\"resp");
        assert_eq!(
            run(&cut),
            (
                vec![Event::Text("café ✓".into())],
                Err("PROVIDER_STREAM_INCOMPLETE")
            )
        );
        assert_eq!(
            run(DELTA),
            (
                vec![Event::Text("café ✓".into())],
                Err("PROVIDER_STREAM_INCOMPLETE")
            )
        );
        assert_eq!(
            run("data: {\"type\":\"response.incomplete\"}\n\n"),
            (vec![], Err("PROVIDER_STREAM_INCOMPLETE"))
        );
        assert_eq!(run(""), (vec![], Err("PROVIDER_STREAM_INCOMPLETE")));
    }

    #[test]
    fn input_is_bounded() {
        let mut oversized = Decoder::default();
        assert_eq!(
            oversized.push(&vec![0; MAX_BYTES + 1]),
            Err("PROVIDER_STREAM_TOO_LARGE")
        );
        assert_eq!(oversized.finish(), Err("PROVIDER_STREAM_TOO_LARGE"));
    }
}
