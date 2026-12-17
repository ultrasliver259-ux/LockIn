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
    completed: bool,
    error: Option<&'static str>,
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
            if segment.last() != Some(&b'\n') {
                continue;
            }
            let line = &self.line[..self.line.len() - 1];
            let line = line.strip_suffix(b"\r").unwrap_or(line);
            if line.is_empty() {
                if !self.data.is_empty() {
                    if self.completed {
                        return Err(INVALID);
                    }
                    let value: Value = serde_json::from_slice(&self.data).map_err(|_| INVALID)?;
                    if let Some(event) = classify(&value)? {
                        self.completed = matches!(event, Event::Completed(_));
                        events.push(event);
                    }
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

    pub fn finish(self) -> Result<(), &'static str> {
        if let Some(error) = self.error {
            return Err(error);
        }
        if self.completed && self.line.is_empty() && self.data.is_empty() {
            Ok(())
        } else {
            Err("PROVIDER_STREAM_INCOMPLETE")
        }
    }
}

fn classify(value: &Value) -> Result<Option<Event>, &'static str> {
    match value["type"].as_str().ok_or(INVALID)? {
        "response.output_text.delta" => Ok(Some(Event::Text(
            value["delta"].as_str().ok_or(INVALID)?.into(),
        ))),
        "response.completed" => Ok(Some(Event::Completed(
            value["response"]["usage"]["total_tokens"]
                .as_i64()
                .filter(|n| (0..=1_000_000_000).contains(n)),
        ))),
        "response.incomplete" => Err("PROVIDER_STREAM_INCOMPLETE"),
        "response.failed" | "error" => {
            let code = value["response"]["error"]["code"]
                .as_str()
                .or_else(|| value["error"]["code"].as_str())
                .or_else(|| value["code"].as_str());
            Err(match code {
                Some("subscription_sharing_usage_limit_exceeded") => "PLAN_LIMIT",
                Some("subscription_sharing_usage_unavailable") => "PLAN_USAGE_UNAVAILABLE",
                _ => "PROVIDER_STREAM_FAILED",
            })
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_completion_and_handles_split_utf8_and_multiline_data() {
        let mut decoder = Decoder::default();
        let wire = "data: {\"type\":\"response.output_text.delta\",\r\ndata: \"delta\":\"café\"}\r\n\r\ndata: {\"type\":\"response.completed\"}\n\n";
        let mut result = Vec::new();
        for byte in wire.as_bytes() {
            result.extend(decoder.push(&[*byte]).unwrap());
        }
        assert_eq!(result, [Event::Text("café".into()), Event::Completed(None)]);
        assert_eq!(decoder.finish(), Ok(()));
        assert_eq!(
            Decoder::default().finish(),
            Err("PROVIDER_STREAM_INCOMPLETE")
        );
    }

    #[test]
    fn plan_errors_are_terminal_and_input_is_bounded() {
        let mut decoder = Decoder::default();
        let wire = br#"data: {"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}"#;
        decoder.push(wire).unwrap();
        assert_eq!(decoder.push(b"\n\n"), Err("PLAN_LIMIT"));
        assert_eq!(decoder.finish(), Err("PLAN_LIMIT"));
        let mut oversized = Decoder::default();
        assert_eq!(
            oversized.push(&vec![0; MAX_BYTES + 1]),
            Err("PROVIDER_STREAM_TOO_LARGE")
        );
    }
}
