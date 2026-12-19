//! OpenAI's documented open-source Sign in with ChatGPT flow.
use crate::{
    responses_stream::{error_code, provider_code, Decoder, Event},
    tutor::{self, Mode},
    Result, Store,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use reqwest::{Client, Response, Url};
use ring::{
    digest,
    rand::{SecureRandom, SystemRandom},
    signature,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs::{File, OpenOptions},
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{oneshot, Mutex},
    time::{timeout, Instant},
};

const ISSUER: &str = "https://auth.openai.com";
const AUTHORIZE: &str = "https://auth.openai.com/api/accounts/authorize";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const DISCOVERY: &str = "https://auth.openai.com/.well-known/openid-configuration";
const JWKS: &str = "https://auth.openai.com/.well-known/jwks.json";
const RESOURCE: &str = "https://api.openai.com/v1";
const RESPONSES: &str = "https://api.openai.com/v1/responses";
const MODELS: &str = "https://api.openai.com/v1/models";
const SCOPES: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const DYNAMIC: &str = "dynamic_agent_client";
const AUTH: &str = "CHATGPT_AUTH_FAILED";
const VAULT: &str = "CREDENTIAL_UNAVAILABLE";
const CORRUPT: &str = "CHATGPT_REGISTRATION_CORRUPT";
const RECOVERY_NOT_NEEDED: &str = "CHATGPT_RECOVERY_NOT_NEEDED";
const REGISTRATION_ENTRY: &str = "chatgpt-registration-v1";
const CALLBACK: &str = "/auth/callback";

#[derive(Serialize, Deserialize)]
struct Registration {
    client_id: String,
    subject: String,
    refresh: Option<String>,
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
    id_token: Option<String>,
    token_type: String,
    expires_in: u64,
    scope: String,
}

#[derive(Default)]
struct Session {
    lock: Option<File>,
    access: Option<(String, Instant)>,
}

pub struct ChatGpt {
    path: PathBuf,
    session: Mutex<Session>,
    pending_connect: Mutex<Option<oneshot::Sender<()>>>,
    last: std::sync::Mutex<Option<StreamDiagnostic>>,
}

/// What the last `chatgpt_ask` saw on the wire, for support. Every string is one
/// of a fixed set of known values or "other", so a copied diagnostic cannot carry
/// tokens, prompt or reply text, provider messages, the model or a request ID.
/// It lives in memory until the app closes and is never written to disk.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct StreamDiagnostic {
    http_status: Option<u16>,
    content_type: Option<&'static str>,
    events: BTreeMap<&'static str, u32>,
    bytes: usize,
    completed: bool,
    provider_code: Option<&'static str>,
    code: Option<&'static str>,
}

impl StreamDiagnostic {
    fn record(&mut self, decoder: &Decoder) {
        self.events = decoder.kinds().clone();
        self.bytes = decoder.bytes();
        self.completed = decoder.completed();
        if decoder.provider_code().is_some() {
            self.provider_code = decoder.provider_code();
        }
    }
}

/// Largest JSON body read when a 2xx reply is not a stream.
const JSON_LIMIT: usize = 65_536;

/// The media type of a response, reduced to a known value or "other".
fn media_type(response: &Response) -> Option<&'static str> {
    let value = response.headers().get(reqwest::header::CONTENT_TYPE)?;
    let media = value
        .to_str()
        .ok()
        .and_then(|v| v.split(';').next())
        .map(|v| v.trim().to_ascii_lowercase());
    Some(match media.as_deref() {
        Some("text/event-stream") => "text/event-stream",
        Some("application/json") => "application/json",
        Some("text/plain") => "text/plain",
        Some("text/html") => "text/html",
        _ => "other",
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    connected: bool,
    plan_usage_granted: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlanRequest {
    model: String,
    mode: Mode,
    text: String,
    active_assessment: bool,
    consent: bool,
}

#[derive(Serialize, Deserialize)]
pub struct Model {
    slug: String,
    display_name: String,
}

fn entry(name: &str) -> Result<keyring::Entry> {
    keyring::Entry::new("org.lockin.study", name).map_err(|_| VAULT)
}

fn load() -> Result<Option<Registration>> {
    decode_registration(entry(REGISTRATION_ENTRY)?.get_password())
}

fn decode_registration(value: keyring::Result<String>) -> Result<Option<Registration>> {
    match value {
        Ok(json) => serde_json::from_str(&json).map(Some).map_err(|_| CORRUPT),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(VAULT),
    }
}

fn save(registration: &Registration) -> Result<()> {
    let value = serde_json::to_string(registration).map_err(|_| VAULT)?;
    entry(REGISTRATION_ENTRY)?
        .set_password(&value)
        .map_err(|_| VAULT)
}

fn host() -> Result<String> {
    let entry = entry("chatgpt-host-v1")?;
    match entry.get_password() {
        Ok(host) => Ok(host),
        Err(keyring::Error::NoEntry) => {
            let host = format!("urn:uuid:{}", uuid::Uuid::new_v4());
            entry.set_password(&host).map_err(|_| VAULT)?;
            Ok(host)
        }
        Err(_) => Err(VAULT),
    }
}

fn random() -> Result<String> {
    let mut bytes = [0_u8; 32];
    SystemRandom::new().fill(&mut bytes).map_err(|_| AUTH)?;
    Ok(B64.encode(bytes))
}

fn client() -> Result<Client> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|_| AUTH)
}

/// Streaming replies can run longer than any fixed deadline, so only a stalled
/// connection or read ends them. `client()`'s total timeout covers the body too.
fn stream_client() -> Result<Client> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|_| AUTH)
}

/// Read at most `limit` bytes of a body that is expected to be a small JSON error.
/// Bodies over `limit` are cut there. A read error gives `None`, so a transport
/// failure is never mistaken for a malformed body.
async fn bounded_body(mut response: Response, limit: usize) -> Option<Vec<u8>> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if body.len() + chunk.len() > limit {
            break;
        }
        body.extend_from_slice(&chunk);
    }
    Some(body)
}

async fn value(mut response: Response) -> Result<Value> {
    let mut bytes = Vec::new();
    while let Some(part) = response.chunk().await.map_err(|_| AUTH)? {
        if bytes.len() + part.len() > 1024 * 1024 {
            return Err(AUTH);
        }
        bytes.extend_from_slice(&part);
    }
    serde_json::from_slice(&bytes).map_err(|_| AUTH)
}

fn plan_granted(scopes: &str) -> bool {
    scopes
        .split_ascii_whitespace()
        .any(|scope| scope == "chatgpt.tokens.use.direct")
}

async fn token(client: &Client, form: &[(&str, &str)]) -> Result<Tokens> {
    let reply = client
        .post(TOKEN)
        .form(form)
        .send()
        .await
        .map_err(|_| AUTH)?;
    let success = reply.status().is_success();
    let body = value(reply).await?;
    if !success {
        return Err(match body["error"].as_str() {
            Some(
                "invalid_grant"
                | "invalid_refresh_token"
                | "token_expired"
                | "refresh_token_expired"
                | "refresh_token_invalidated"
                | "refresh_token_reused",
            ) => "CHATGPT_REAUTH_REQUIRED",
            _ => AUTH,
        });
    }
    let tokens: Tokens = serde_json::from_value(body).map_err(|_| AUTH)?;
    if !tokens.token_type.eq_ignore_ascii_case("bearer")
        || tokens.access_token.is_empty()
        || tokens.refresh_token.is_empty()
        || !(1..=3600).contains(&tokens.expires_in)
    {
        return Err(AUTH);
    }
    Ok(tokens)
}

async fn subject(client: &Client, jwt: &str, audience: &str, nonce: &str) -> Result<String> {
    let (unsigned, sig) = jwt.rsplit_once('.').ok_or(AUTH)?;
    let (header, claims) = unsigned.split_once('.').ok_or(AUTH)?;
    let decode = |part: &str| -> Result<Value> {
        serde_json::from_slice(&B64.decode(part).map_err(|_| AUTH)?).map_err(|_| AUTH)
    };
    let header = decode(header)?;
    let kid = header["kid"].as_str().ok_or(AUTH)?;
    if header["alg"] != "RS256" || header.get("crit").is_some() {
        return Err(AUTH);
    }
    let response = client
        .get(JWKS)
        .send()
        .await
        .map_err(|_| AUTH)?
        .error_for_status()
        .map_err(|_| AUTH)?;
    let keys = value(response).await?;
    let key = keys["keys"]
        .as_array()
        .ok_or(AUTH)?
        .iter()
        .find(|key| key["kid"] == kid && key["kty"] == "RSA")
        .ok_or(AUTH)?;
    let component = |field: &str| {
        B64.decode(key[field].as_str().ok_or(AUTH)?)
            .map_err(|_| AUTH)
    };
    signature::RsaPublicKeyComponents {
        n: &component("n")?,
        e: &component("e")?,
    }
    .verify(
        &signature::RSA_PKCS1_2048_8192_SHA256,
        unsigned.as_bytes(),
        &B64.decode(sig).map_err(|_| AUTH)?,
    )
    .map_err(|_| AUTH)?;
    let claims = decode(claims)?;
    let matches_audience = claims["aud"] == audience
        || claims["aud"]
            .as_array()
            .is_some_and(|a| a.len() == 1 && a[0] == audience);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| AUTH)?
        .as_secs();
    if claims["iss"] != ISSUER
        || !matches_audience
        || claims["nonce"] != nonce
        || claims["exp"].as_u64().is_none_or(|expiry| expiry <= now)
    {
        return Err(AUTH);
    }
    claims["sub"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or(AUTH)
}

fn callback(
    target: &str,
    redirect: &Url,
    state: &str,
    issued: Option<&str>,
) -> Result<(String, String)> {
    if !target.starts_with("/auth/callback?") {
        return Err(AUTH);
    }
    let url = redirect.join(target).map_err(|_| AUTH)?;
    if url.path() != CALLBACK || url.fragment().is_some() {
        return Err(AUTH);
    }
    let mut fields = std::collections::HashMap::new();
    for (key, value) in url.query_pairs() {
        if fields.insert(key, value).is_some() {
            return Err(AUTH);
        }
    }
    if fields.get("state").is_none_or(|s| s != state) {
        return Err(AUTH);
    }
    if fields.contains_key("error") {
        return Err("CHATGPT_CONSENT_DECLINED");
    }
    let code = fields.get("code").filter(|s| !s.is_empty()).ok_or(AUTH)?;
    let returned = fields.get("client_id").map(|s| s.as_ref());
    let id = issued
        .or(returned)
        .filter(|id| !id.is_empty() && *id != DYNAMIC)
        .ok_or(AUTH)?;
    if returned.is_some_and(|other| other != id) {
        return Err(AUTH);
    }
    Ok((code.to_string(), id.to_owned()))
}

async fn target(stream: &mut TcpStream, authority: &str) -> Result<String> {
    let mut data = Vec::new();
    let mut chunk = [0; 1024];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        let count = stream.read(&mut chunk).await.map_err(|_| AUTH)?;
        if count == 0 || data.len() + count > 8192 {
            return Err(AUTH);
        }
        data.extend_from_slice(&chunk[..count]);
    }
    let text = std::str::from_utf8(&data).map_err(|_| AUTH)?;
    let mut lines = text.split("\r\n");
    let parts: Vec<_> = lines.next().ok_or(AUTH)?.split_ascii_whitespace().collect();
    let hosts: Vec<_> = lines
        .take_while(|s| !s.is_empty())
        .filter_map(|s| {
            let (key, value) = s.split_once(':')?;
            key.eq_ignore_ascii_case("host").then(|| value.trim())
        })
        .collect();
    if parts.len() != 3 || parts[0] != "GET" || hosts != [authority] {
        return Err(AUTH);
    }
    Ok(parts[1].into())
}

async fn receive(
    listener: TcpListener,
    redirect: &Url,
    state: &str,
    issued: Option<&str>,
) -> Result<(String, String)> {
    let authority = format!("127.0.0.1:{}", redirect.port().ok_or(AUTH)?);
    timeout(Duration::from_secs(180), async {
        loop {
            let (mut stream, _) = listener.accept().await.map_err(|_| AUTH)?;
            let result = match timeout(Duration::from_secs(2), target(&mut stream, &authority)).await {
                Ok(Ok(path)) => callback(&path, redirect, state, issued),
                _ => Err(AUTH),
            };
            let valid_attempt = result != Err(AUTH);
            let reply: &[u8] = if valid_attempt {
                b"HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nReturn to LockIn to check the sign-in result."
            } else {
                b"HTTP/1.1 400 Bad Request\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
            };
            let _ = timeout(Duration::from_secs(1), stream.write_all(reply)).await;
            if valid_attempt { return result; }
        }
    }).await.map_err(|_| "CHATGPT_AUTH_TIMEOUT")?
}

impl ChatGpt {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            session: Mutex::new(Session::default()),
            pending_connect: Mutex::new(None),
            last: std::sync::Mutex::new(None),
        }
    }

    async fn locked(&self) -> Result<tokio::sync::MutexGuard<'_, Session>> {
        let mut session = self.session.lock().await;
        if session.lock.is_none() {
            let file = OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .truncate(false)
                .open(&self.path)
                .map_err(|_| VAULT)?;
            file.try_lock().map_err(|_| "CHATGPT_SESSION_BUSY")?;
            session.lock = Some(file);
        }
        Ok(session)
    }

    pub async fn status(&self) -> Result<Status> {
        let _session = self.locked().await?;
        let connected = load()?.is_some_and(|r| r.refresh.is_some());
        Ok(Status {
            connected,
            plan_usage_granted: connected,
        })
    }

    pub async fn cancel_connect(&self) -> bool {
        self.pending_connect
            .lock()
            .await
            .take()
            .is_some_and(|sender| sender.send(()).is_ok())
    }

    async fn wait_for_callback<T>(
        &self,
        callback: impl std::future::Future<Output = Result<T>>,
    ) -> Result<T> {
        let (sender, mut cancellation) = oneshot::channel();
        *self.pending_connect.lock().await = Some(sender);
        let result = tokio::select! {
            biased;
            _ = &mut cancellation => Err("CHATGPT_AUTH_CANCELLED"),
            result = callback => result,
        };
        let mut pending = self.pending_connect.lock().await;
        if pending.take().is_none() {
            // A cancellation accepted while the callback was returning wins.
            return Err("CHATGPT_AUTH_CANCELLED");
        }
        result
    }

    pub async fn connect(&self, eligible_and_consented: bool) -> Result<Status> {
        if !eligible_and_consented {
            return Err("CONSENT_REQUIRED");
        }
        let mut session = self.locked().await?;
        let previous = load()?;
        if previous.as_ref().is_some_and(|r| r.refresh.is_some()) {
            return Ok(Status {
                connected: true,
                plan_usage_granted: true,
            });
        }
        let issued = previous.as_ref().map(|r| r.client_id.as_str());
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|_| AUTH)?;
        let redirect = Url::parse(&format!(
            "http://127.0.0.1:{}{CALLBACK}",
            listener.local_addr().map_err(|_| AUTH)?.port()
        ))
        .map_err(|_| AUTH)?;
        let (state, nonce, verifier) = (random()?, random()?, random()?);
        let challenge = B64.encode(digest::digest(&digest::SHA256, verifier.as_bytes()));
        let mut authorize = Url::parse(AUTHORIZE).map_err(|_| AUTH)?;
        authorize.query_pairs_mut().extend_pairs([
            ("client_id", issued.unwrap_or(DYNAMIC)),
            ("ext_agent_host_id", &host()?),
            ("redirect_uri", redirect.as_str()),
            ("resource", RESOURCE),
            ("scope", SCOPES),
            ("state", &state),
            ("nonce", &nonce),
            ("response_type", "code"),
            ("code_challenge_method", "S256"),
            ("code_challenge", &challenge),
        ]);
        if issued.is_none() {
            authorize
                .query_pairs_mut()
                .append_pair("agent_name_hint", "LockIn");
        } else {
            // A new explicit connect after a declined or expired grant may request consent again.
            authorize.query_pairs_mut().append_pair("prompt", "consent");
        }
        let (code, client_id) = self
            .wait_for_callback(async {
                open::that_detached(authorize.as_str()).map_err(|_| "CHATGPT_BROWSER_FAILED")?;
                receive(listener, &redirect, &state, issued).await
            })
            .await?;
        let client = client()?;
        let tokens = token(
            &client,
            &[
                ("grant_type", "authorization_code"),
                ("client_id", &client_id),
                ("code", &code),
                ("code_verifier", &verifier),
                ("redirect_uri", redirect.as_str()),
                ("resource", RESOURCE),
            ],
        )
        .await?;
        let identity = subject(
            &client,
            tokens.id_token.as_deref().ok_or(AUTH)?,
            &client_id,
            &nonce,
        )
        .await?;
        if previous.is_some_and(|p| p.subject != identity) {
            return Err(AUTH);
        }
        let granted = plan_granted(&tokens.scope);
        let registration = Registration {
            client_id,
            subject: identity,
            refresh: granted.then(|| tokens.refresh_token.clone()),
        };
        let saved = save(&registration);
        if !granted || saved.is_err() {
            let _ = revoke(&registration.client_id, &tokens.refresh_token).await;
            saved?;
            return Err("CHATGPT_CONSENT_DECLINED");
        }
        session.access = Some((
            tokens.access_token,
            Instant::now() + Duration::from_secs(tokens.expires_in),
        ));
        Ok(Status {
            connected: true,
            plan_usage_granted: true,
        })
    }

    async fn access(session: &mut Session, client: &Client) -> Result<String> {
        if let Some((access, expiry)) = &session.access {
            if *expiry > Instant::now() + Duration::from_secs(30) {
                return Ok(access.clone());
            }
        }
        let mut registration = load()?.ok_or("CHATGPT_REAUTH_REQUIRED")?;
        let refresh = registration
            .refresh
            .as_deref()
            .ok_or("CHATGPT_REAUTH_REQUIRED")?;
        let tokens = token(
            client,
            &[
                ("grant_type", "refresh_token"),
                ("client_id", &registration.client_id),
                ("refresh_token", refresh),
                ("resource", RESOURCE),
            ],
        )
        .await;
        match tokens {
            Ok(tokens) if plan_granted(&tokens.scope) => {
                registration.refresh = Some(tokens.refresh_token);
                session.access = None;
                save(&registration)?;
                session.access = Some((
                    tokens.access_token.clone(),
                    Instant::now() + Duration::from_secs(tokens.expires_in),
                ));
                Ok(tokens.access_token)
            }
            Ok(_) | Err("CHATGPT_REAUTH_REQUIRED") => {
                session.access = None;
                registration.refresh = None;
                save(&registration)?;
                Err("CHATGPT_REAUTH_REQUIRED")
            }
            Err(error) => Err(error),
        }
    }

    pub async fn disconnect(&self, clear_corrupt_registration: bool) -> Result<bool> {
        let mut session = self.locked().await?;
        disconnect_registration(
            &mut session,
            load(),
            clear_corrupt_registration,
            |name| match entry(name)?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(_) => Err(VAULT),
            },
            |id, refresh| async move { revoke(&id, &refresh).await },
        )
        .await
    }

    pub async fn models(&self) -> Result<Vec<Model>> {
        let mut session = self.locked().await?;
        let client = client()?;
        let access = Self::access(&mut session, &client).await?;
        let response = check(
            client
                .get(MODELS)
                .bearer_auth(access)
                .send()
                .await
                .map_err(|_| AUTH)?,
        )
        .await?;
        let body = value(response).await?;
        body["models"]
            .as_array()
            .ok_or(AUTH)?
            .iter()
            .filter(|model| model["visibility"] == "list")
            .map(|model| serde_json::from_value(model.clone()).map_err(|_| AUTH))
            .collect()
    }

    /// The diagnostic from the most recent `ask`, if any.
    pub fn last_diagnostic(&self) -> Option<StreamDiagnostic> {
        self.last
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub async fn ask(
        &self,
        store: &Store,
        request: PlanRequest,
        text: impl FnMut(String) -> Result<()> + Send,
    ) -> Result<()> {
        let mut diagnostic = StreamDiagnostic::default();
        let result = self.ask_with(store, request, &mut diagnostic, text).await;
        diagnostic.code = result.err();
        *self
            .last
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(diagnostic);
        result
    }

    async fn ask_with(
        &self,
        store: &Store,
        request: PlanRequest,
        diagnostic: &mut StreamDiagnostic,
        text: impl FnMut(String) -> Result<()> + Send,
    ) -> Result<()> {
        if !request.consent {
            return Err("CONSENT_REQUIRED");
        }
        let message = tutor::message(
            &request.model,
            &request.mode,
            &request.text,
            request.active_assessment,
        )?;
        let mut session = self.locked().await?;
        let client = stream_client()?;
        let access = Self::access(&mut session, &client).await?;
        let response = client
            .post(RESPONSES)
            .bearer_auth(access)
            .header(reqwest::header::ACCEPT, "text/event-stream")
            .json(&json!({
                "model": request.model, "input": [message], "instructions": tutor::POLICY,
                "store": false, "stream": true
            }))
            .send()
            .await
            .map_err(|_| "PROVIDER_STREAM_FAILED")?;
        reply(response, diagnostic, store, &request.model, text).await
    }
}

/// Read a Responses reply into `text`, recording what arrived in `diagnostic`.
async fn reply(
    mut response: Response,
    diagnostic: &mut StreamDiagnostic,
    store: &Store,
    model: &str,
    mut text: impl FnMut(String) -> Result<()> + Send,
) -> Result<()> {
    let status = response.status();
    diagnostic.http_status = Some(status.as_u16());
    diagnostic.content_type = media_type(&response);
    if !status.is_success() {
        let body = bounded_body(response, JSON_LIMIT).await.unwrap_or_default();
        diagnostic.bytes = body.len();
        let body = serde_json::from_slice(&body).unwrap_or(Value::Null);
        diagnostic.provider_code = provider_code(&body);
        return Err(rejection(status, &body));
    }
    // OpenAI's devkit notes that this route can send valid SSE without a
    // Content-Type, so an absent header is decided by the first non-blank byte.
    let mut sniff = match diagnostic.content_type {
        Some("text/event-stream") => false,
        None => true,
        // A 2xx JSON body can still carry an account error such as an exhausted allowance.
        Some(_) => return Err(json_error(response, &[], diagnostic).await),
    };
    let mut decoder = Decoder::default();
    let mut output = false;
    let mut id = None;
    loop {
        let bytes = match response.chunk().await {
            Ok(Some(bytes)) => bytes,
            Ok(None) => break,
            Err(_) => {
                diagnostic.record(&decoder);
                return Err("PROVIDER_STREAM_INCOMPLETE");
            }
        };
        if sniff {
            if let Some(start) = bytes.iter().position(|b| !b.is_ascii_whitespace()) {
                sniff = false;
                if bytes[start] == b'{' {
                    let error = json_error(response, &bytes[start..], diagnostic).await;
                    diagnostic.bytes += decoder.bytes() + start;
                    return Err(error);
                }
            }
        }
        // Leading blank bytes go through the decoder too, so its byte bound covers them.
        let events = decoder.push(&bytes);
        diagnostic.record(&decoder);
        let events = events?;
        if id.is_none() && !sniff {
            id = Some(store.reserve("chatgpt", model, 0, 0)?);
        }
        for event in events {
            match event {
                Event::Text(delta) => {
                    output |= !delta.trim().is_empty();
                    text(delta)?;
                }
                Event::Completed(tokens) => {
                    if let (Some(tokens), Some(id)) = (tokens, id) {
                        store.settle(id, tokens, 0)?;
                    }
                }
            }
        }
    }
    decoder.finish()?;
    if !output {
        return Err("EMPTY_RESPONSE");
    }
    Ok(())
}

/// Classify a 2xx reply that is JSON instead of a stream. `start` holds bytes
/// already read; the whole body, including them, is capped at `JSON_LIMIT`.
async fn json_error(
    response: Response,
    start: &[u8],
    diagnostic: &mut StreamDiagnostic,
) -> &'static str {
    diagnostic.bytes = start.len();
    if start.len() > JSON_LIMIT {
        return "INVALID_PROVIDER_STREAM";
    }
    let mut body = start.to_vec();
    let Some(rest) = bounded_body(response, JSON_LIMIT - start.len()).await else {
        return "PROVIDER_STREAM_INCOMPLETE";
    };
    body.extend(rest);
    diagnostic.bytes = body.len();
    let value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    diagnostic.provider_code = provider_code(&value);
    error_code(&value).unwrap_or("INVALID_PROVIDER_STREAM")
}

fn rejection(status: reqwest::StatusCode, body: &Value) -> &'static str {
    match body["error"]["code"].as_str() {
        Some("subscription_sharing_usage_limit_exceeded") => "PLAN_LIMIT",
        Some("subscription_sharing_usage_unavailable") => "PLAN_USAGE_UNAVAILABLE",
        Some("subscription_sharing_user_not_eligible") => "PLAN_INELIGIBLE",
        _ if status.as_u16() == 429 => "PLAN_RATE_LIMITED",
        _ => "PROVIDER_REJECTED",
    }
}

async fn check(response: Response) -> Result<Response> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let body = value(response).await.unwrap_or(Value::Null);
    Err(rejection(status, &body))
}

async fn disconnect_registration<F>(
    session: &mut Session,
    registration: Result<Option<Registration>>,
    clear_corrupt: bool,
    delete: impl FnOnce(&str) -> Result<()>,
    revoke: impl FnOnce(String, String) -> F,
) -> Result<bool>
where
    F: std::future::Future<Output = Result<()>>,
{
    let registration = match (clear_corrupt, registration) {
        (true, Err(CORRUPT)) => None,
        (true, Ok(_)) => return Err(RECOVERY_NOT_NEEDED),
        (false, Ok(Some(registration))) => Some(registration),
        (false, Ok(None)) => return Ok(true),
        (_, Err(error)) => return Err(error),
    };
    session.access = None;
    delete(REGISTRATION_ENTRY)?;
    let Some(registration) = registration else {
        return Ok(false);
    };
    match registration.refresh {
        Some(refresh) => Ok(revoke(registration.client_id, refresh).await.is_ok()),
        None => Ok(true),
    }
}

async fn revoke(id: &str, refresh: &str) -> Result<()> {
    let client = client()?;
    let discovery = value(
        client
            .get(DISCOVERY)
            .send()
            .await
            .map_err(|_| AUTH)?
            .error_for_status()
            .map_err(|_| AUTH)?,
    )
    .await?;
    let endpoint =
        Url::parse(discovery["revocation_endpoint"].as_str().ok_or(AUTH)?).map_err(|_| AUTH)?;
    if endpoint.origin().ascii_serialization() != ISSUER
        || !endpoint.username().is_empty()
        || endpoint.password().is_some()
        || endpoint.query().is_some()
        || endpoint.fragment().is_some()
    {
        return Err(AUTH);
    }
    client
        .post(endpoint)
        .form(&[
            ("token", refresh),
            ("token_type_hint", "refresh_token"),
            ("client_id", id),
        ])
        .send()
        .await
        .map_err(|_| AUTH)?
        .error_for_status()
        .map_err(|_| AUTH)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn corrupt_registration_requires_explicit_local_clear() {
        let saved = std::cell::RefCell::new(Some(r#"{"client_id":"#.to_owned()));
        let read = || decode_registration(saved.borrow().clone().ok_or(keyring::Error::NoEntry));
        let mut session = Session {
            access: Some(("synthetic-access".into(), Instant::now())),
            ..Session::default()
        };

        assert_eq!(read().err(), Some(CORRUPT));
        assert_eq!(
            disconnect_registration(
                &mut session,
                read(),
                false,
                |_| panic!("ordinary disconnect must not delete a corrupt entry"),
                |_, _| async { panic!("corrupt registration cannot be revoked") },
            )
            .await,
            Err(CORRUPT)
        );
        assert!(saved.borrow().is_some());
        assert!(session.access.is_some());

        assert_eq!(
            disconnect_registration(
                &mut session,
                read(),
                true,
                |name| {
                    assert_eq!(name, REGISTRATION_ENTRY);
                    saved.borrow_mut().take();
                    Ok(())
                },
                |_, _| async { panic!("corrupt registration cannot be revoked") },
            )
            .await,
            Ok(false)
        );
        assert!(session.access.is_none());
        assert!(read().unwrap().is_none());
    }

    #[tokio::test]
    async fn recovery_distinguishes_missing_changed_and_unavailable_entries() {
        assert!(decode_registration(Err(keyring::Error::NoEntry))
            .unwrap()
            .is_none());
        assert_eq!(decode_registration(Ok("{}".into())).err(), Some(CORRUPT));
        assert_eq!(
            decode_registration(Err(keyring::Error::NoStorageAccess(Box::new(
                std::io::Error::other("synthetic vault read failure"),
            ))))
            .err(),
            Some(VAULT)
        );

        let mut session = Session::default();
        for (registration, expected) in [(Ok(None), RECOVERY_NOT_NEEDED), (Err(VAULT), VAULT)] {
            assert_eq!(
                disconnect_registration(
                    &mut session,
                    registration,
                    true,
                    |_| panic!("recovery cannot delete without a corrupt entry"),
                    |_, _| async { panic!("recovery must not revoke") },
                )
                .await,
                Err(expected)
            );
        }
        assert_eq!(
            disconnect_registration(
                &mut session,
                Err(CORRUPT),
                true,
                |_| Err(VAULT),
                |_, _| async { panic!("recovery must not revoke") },
            )
            .await,
            Err(VAULT)
        );
    }

    #[tokio::test]
    async fn valid_disconnect_still_deletes_then_attempts_revocation() {
        let saved = || {
            decode_registration(Ok(
                r#"{"client_id":"fixture-client","subject":"fixture-subject","refresh":"fixture-refresh"}"#.into(),
            ))
        };
        let mut session = Session::default();
        assert_eq!(
            disconnect_registration(
                &mut session,
                saved(),
                true,
                |_| panic!("a stale recovery confirmation must not delete a valid entry"),
                |_, _| async { panic!("recovery must not revoke") },
            )
            .await,
            Err(RECOVERY_NOT_NEEDED)
        );
        for revoked in [false, true] {
            let deleted = std::cell::Cell::new(false);
            assert_eq!(
                disconnect_registration(
                    &mut session,
                    saved(),
                    false,
                    |name| {
                        assert_eq!(name, REGISTRATION_ENTRY);
                        deleted.set(true);
                        Ok(())
                    },
                    |id, refresh| {
                        assert!(deleted.get());
                        assert_eq!(id, "fixture-client");
                        assert_eq!(refresh, "fixture-refresh");
                        async move {
                            if revoked {
                                Ok(())
                            } else {
                                Err(AUTH)
                            }
                        }
                    },
                )
                .await,
                Ok(revoked)
            );
        }
    }

    #[tokio::test]
    async fn cancelling_a_pending_sign_in_closes_its_loopback_listener() {
        let chatgpt = ChatGpt::new(PathBuf::new());
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let address = listener.local_addr().unwrap();
        let redirect = Url::parse(&format!("http://{address}{CALLBACK}")).unwrap();
        let cancel = async {
            loop {
                if chatgpt.cancel_connect().await {
                    break;
                }
                tokio::task::yield_now().await;
            }
        };
        let (result, ()) = timeout(Duration::from_secs(2), async {
            tokio::join!(
                chatgpt.wait_for_callback(receive(listener, &redirect, "state", None)),
                cancel
            )
        })
        .await
        .unwrap();
        assert_eq!(result, Err("CHATGPT_AUTH_CANCELLED"));
        assert!(TcpStream::connect(address).await.is_err());
        assert!(!chatgpt.cancel_connect().await);
        assert_eq!(chatgpt.wait_for_callback(async { Ok(42) }).await, Ok(42));
    }

    /// Serve one raw HTTP response on loopback and return the client's view of it.
    async fn served(raw: String) -> Response {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0_u8; 4096];
            let _ = socket.read(&mut request).await;
            socket.write_all(raw.as_bytes()).await.unwrap();
            let _ = socket.shutdown().await;
        });
        Client::builder()
            .no_proxy()
            .build()
            .unwrap()
            .get(format!("http://{address}/"))
            .send()
            .await
            .unwrap()
    }

    async fn ask_served(raw: String) -> (Result<()>, String, StreamDiagnostic) {
        let store = Store::open(rusqlite::Connection::open_in_memory().unwrap()).unwrap();
        let mut diagnostic = StreamDiagnostic::default();
        let mut text = String::new();
        let result = reply(
            served(raw).await,
            &mut diagnostic,
            &store,
            "gpt-test",
            |delta| {
                text.push_str(&delta);
                Ok(())
            },
        )
        .await;
        (result, text, diagnostic)
    }

    const SSE: &str = "data: {\"type\":\"response.created\"}\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"private answer\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"total_tokens\":9}}}\n\n";

    #[tokio::test]
    async fn stream_without_content_type_is_read_as_sse() {
        let raw = format!(
            "HTTP/1.1 200 OK\r\nx-request-id: req_abc123\r\nconnection: close\r\n\r\n{SSE}"
        );
        let (result, text, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Ok(()));
        assert_eq!(text, "private answer");
        assert_eq!(diagnostic.http_status, Some(200));
        assert_eq!(diagnostic.content_type, None);
        assert!(diagnostic.completed);
        assert_eq!(diagnostic.events["response.output_text.delta"], 1);
        let shown = serde_json::to_string(&diagnostic).unwrap();
        assert!(!shown.contains("private"), "{shown}");
    }

    #[tokio::test]
    async fn labelled_stream_still_works() {
        let raw = format!("HTTP/1.1 200 OK\r\ncontent-type: Text/Event-Stream; charset=utf-8\r\nconnection: close\r\n\r\n{SSE}");
        let (result, text, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Ok(()));
        assert_eq!(text, "private answer");
        assert_eq!(diagnostic.content_type, Some("text/event-stream"));
    }

    #[tokio::test]
    async fn json_replies_are_classified_with_or_without_a_label() {
        let limit =
            r#"{"error":{"code":"subscription_sharing_usage_limit_exceeded","message":"private"}}"#;
        for header in ["", "content-type: application/json\r\n"] {
            let raw = format!("HTTP/1.1 200 OK\r\n{header}connection: close\r\n\r\n  {limit}");
            let (result, text, diagnostic) = ask_served(raw).await;
            assert_eq!(result, Err("PLAN_LIMIT"), "{header}");
            assert!(text.is_empty());
            assert_eq!(
                diagnostic.provider_code,
                Some("subscription_sharing_usage_limit_exceeded")
            );
        }
        let raw = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n{\"output\":[]}".to_owned();
        let (result, _, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("INVALID_PROVIDER_STREAM"));
        assert_eq!(diagnostic.content_type, Some("application/json"));
    }

    #[tokio::test]
    async fn rejections_keep_status_and_code_but_not_messages() {
        let raw = "HTTP/1.1 400 Bad Request\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n{\"error\":{\"code\":\"unsupported_parameter\",\"message\":\"private detail\"}}".to_owned();
        let (result, _, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("PROVIDER_REJECTED"));
        assert_eq!(diagnostic.http_status, Some(400));
        assert_eq!(diagnostic.provider_code, Some("unsupported_parameter"));
        assert!(!serde_json::to_string(&diagnostic)
            .unwrap()
            .contains("private"));
    }

    #[tokio::test]
    async fn a_cut_stream_reports_what_arrived() {
        let raw = format!(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n{}",
            &SSE[..SSE.len() - 40]
        );
        let (result, text, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("PROVIDER_STREAM_INCOMPLETE"));
        assert_eq!(text, "private answer");
        assert!(!diagnostic.completed);
        assert_eq!(diagnostic.events.get("response.completed"), None);
    }

    #[tokio::test]
    async fn sensitive_looking_values_never_reach_the_diagnostic() {
        let raw = "HTTP/1.1 200 OK\r\ncontent-type: text/student-12345\r\nx-request-id: req_student-12345\r\nconnection: close\r\n\r\n{\"error\":{\"code\":\"sk-proj-abc123\"}}".to_owned();
        let (result, _, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("PROVIDER_STREAM_FAILED"));
        assert_eq!(diagnostic.content_type, Some("other"));
        assert_eq!(diagnostic.provider_code, Some("other"));

        let wire = "data: {\"type\":\"student-12345\"}\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"private answer\"}\n\ndata: {\"type\":\"error\",\"code\":\"sk-proj-abc123\",\"message\":\"private detail\"}\n\n";
        let raw = format!(
            "HTTP/1.1 200 OK\r\nx-request-id: req_student-12345\r\nconnection: close\r\n\r\n{wire}"
        );
        let (result, text, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("PROVIDER_STREAM_FAILED"));
        assert!(text.is_empty() || text == "private answer");
        assert_eq!(diagnostic.provider_code, Some("other"));
        assert_eq!(diagnostic.events["other"], 1);
        let shown = serde_json::to_string(&diagnostic).unwrap();
        for secret in ["student", "sk-proj", "private", "req_", "gpt-test"] {
            assert!(!shown.contains(secret), "{secret} in {shown}");
        }
    }

    #[tokio::test]
    async fn a_terminal_error_after_text_keeps_the_provider_code() {
        let wire = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"part\"}\n\ndata: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\"}}}\n\n";
        let raw = format!(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n{wire}"
        );
        let (result, text, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("PLAN_LIMIT"));
        // Text that shares a network chunk with the error is not delivered.
        assert!(text.is_empty() || text == "part");
        assert_eq!(
            diagnostic.provider_code,
            Some("subscription_sharing_usage_limit_exceeded")
        );
        assert_eq!(diagnostic.events["response.failed"], 1);
    }

    #[tokio::test]
    async fn an_oversized_blank_prefix_is_bounded() {
        let raw = format!(
            "HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n{}{SSE}",
            " ".repeat(1024 * 1024 + 1)
        );
        let (result, text, diagnostic) = ask_served(raw).await;
        assert_eq!(result, Err("PROVIDER_STREAM_TOO_LARGE"));
        assert!(text.is_empty());
        assert!(diagnostic.bytes <= 1024 * 1024);
    }

    #[test]
    fn callback_checks_state_path_and_client_binding() {
        let redirect = Url::parse("http://127.0.0.1:1455/auth/callback").unwrap();
        let valid = "/auth/callback?state=s&code=c&client_id=issued";
        assert_eq!(
            callback(valid, &redirect, "s", None),
            Ok(("c".into(), "issued".into()))
        );
        assert!(callback(valid, &redirect, "x", None).is_err());
        assert!(callback(valid, &redirect, "s", Some("other")).is_err());
        assert!(callback(
            "/auth/callback?state=s&state=s&code=c",
            &redirect,
            "s",
            Some("issued")
        )
        .is_err());
        assert_eq!(
            callback(
                "/auth/callback?state=s&error=access_denied",
                &redirect,
                "s",
                None
            ),
            Err("CHATGPT_CONSENT_DECLINED")
        );
        assert!(!plan_granted("openid chatgpt.tokens.use.direct.other"));
    }
}
