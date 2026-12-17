//! Incremental SSE decoder for text-only Responses API consumers.
use serde_json::Value;

const MAX_BYTES: usize = 1024 * 1024;
const INVALID: &str = "INVALID_PROVIDER_STREAM";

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
    pub fn push(&mut self, chunk: &[u8]) -> Result<Vec<Event>, &'static str> {
        if let Some(error) = self.error {
            return Err(error);
        }
        let result = self.decode(chunk);
        if let Err(error) = result {
            self.error = Some(error);
        }
        result
    }

    fn decode(&mut self, chunk: &[u8]) -> Result<Vec<Event>, &'static str> {
        if chunk.len() > MAX_BYTES - self.bytes {
            return Err("PROVIDER_STREAM_TOO_LARGE");
        }
        self.bytes += chunk.len();
        let mut events = Vec::new();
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
        Ok(events)
    }

    fn dispatch(&mut self) -> Result<Option<Event>, &'static str> {
        let data = self.data.strip_suffix(b"\n").unwrap_or(&self.data);
        if data.trim_ascii().is_empty() || data == b"[DONE]" {
            return Ok(None);
        }
        let value: Value = serde_json::from_slice(data).map_err(|_| INVALID)?;
        let event = classify(&value)?;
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

    pub fn finish(self) -> Result<(), &'static str> {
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
        // An untyped error object is still an error, not malformed text.
        return match error_code(value) {
            Some(code) => Err(code),
            None => Err(INVALID),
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
            "data: {\"no_type\":true}\n\n",
            "data: {\"type\":\"response.output_text.delta\",\"delta\":5}\n\n",
        ] {
            assert_eq!(run(wire), (vec![], Err(INVALID)), "{wire}");
        }
        let late = format!("{DONE}{DELTA}");
        assert_eq!(run(&late), (vec![Event::Completed(Some(7))], Err(INVALID)));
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
