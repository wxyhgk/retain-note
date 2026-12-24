//! The RetainNote's terminal.
//!
//! The dev server starts this program and talks to it over stdin/stdout:
//!
//! - stdout, first line: `{"port":N}`, the loopback port it listens on;
//! - stdin, one line per terminal the page may open:
//!   `{"ticket":"…","cwd":"/abs/dir","env":{"K":"V"}}`;
//!   each is answered on stdout with `{"granted":"…"}` once it can be used;
//! - stdin closing means the dev server is gone: the program exits, and the
//!   shells it started lose their terminal and are hung up.
//!
//! The page connects to `ws://127.0.0.1:N/pty?ticket=…`. A ticket works once,
//! for 60 seconds, and only from a page served by localhost. Over the socket,
//! binary messages are terminal bytes both ways; text messages are JSON
//! controls: `{"type":"resize","cols":C,"rows":R}` from the page, and
//! `{"type":"exit","code":N}` to it when the shell ends.
//! A page can opt into backpressure with `{"type":"flow"}`, then sends
//! `{"type":"ack","bytes":N}` for bytes parsed since its previous receipt.
//!
//! The page's terminal (xterm.js) speaks UTF-8 only, so the shell is given a
//! UTF-8 locale when the one it would inherit is not (see `utf8_locale`).

use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Deserialize;
use tokio::io::{AsyncBufReadExt, BufReader};

const TICKET_LIFETIME: Duration = Duration::from_secs(60);

#[derive(Deserialize)]
struct Grant {
    ticket: String,
    cwd: String,
    #[serde(default)]
    env: HashMap<String, String>,
}

struct Ticket {
    cwd: String,
    env: HashMap<String, String>,
    expires: Instant,
}

#[derive(Clone)]
struct AppState {
    port: u16,
    tickets: Arc<Mutex<HashMap<String, Ticket>>>,
}

#[derive(Deserialize)]
struct Connect {
    ticket: String,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Control {
    Resize { cols: u16, rows: u16 },
    Flow,
    Ack { bytes: usize },
}

// Like Kettu's terminal-host/flow.ts, but count raw PTY bytes, including
// output already on its way when the page opts in. Old clients never pause.
#[derive(Default)]
struct OutputWindow {
    enabled: bool,
    pending: usize,
    paused: bool,
}

impl OutputWindow {
    const HIGH: usize = 128 * 1024;
    const LOW: usize = 32 * 1024;

    fn sent(&mut self, bytes: usize) {
        self.pending = self.pending.saturating_add(bytes);
        if self.enabled && self.pending >= Self::HIGH {
            self.paused = true;
        }
    }

    fn enable(&mut self) {
        self.enabled = true;
        self.sent(0);
    }

    fn consumed(&mut self, bytes: usize) {
        self.pending = self.pending.saturating_sub(bytes);
        if self.pending <= Self::LOW {
            self.paused = false;
        }
    }
}

#[tokio::main]
async fn main() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("cannot listen on 127.0.0.1");
    let port = listener.local_addr().expect("no local address").port();
    let state = AppState {
        port,
        tickets: Arc::default(),
    };
    tokio::spawn(read_grants(state.tickets.clone()));
    say(&format!("{{\"port\":{port}}}"));

    let app = Router::new().route("/pty", get(connect)).with_state(state);
    axum::serve(listener, app).await.expect("server stopped");
}

fn say(line: &str) {
    let mut stdout = std::io::stdout().lock();
    let _ = writeln!(stdout, "{line}");
    let _ = stdout.flush();
}

/// Tickets from the dev server, until it goes away.
async fn read_grants(tickets: Arc<Mutex<HashMap<String, Ticket>>>) {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(grant) = serde_json::from_str::<Grant>(&line) else {
            continue;
        };
        let mut tickets = tickets.lock().unwrap();
        let now = Instant::now();
        tickets.retain(|_, ticket| ticket.expires > now);
        tickets.insert(
            grant.ticket.clone(),
            Ticket {
                cwd: grant.cwd,
                env: grant.env,
                expires: now + TICKET_LIFETIME,
            },
        );
        drop(tickets);
        say(&serde_json::json!({ "granted": grant.ticket }).to_string());
    }
    std::process::exit(0);
}

async fn connect(
    State(state): State<AppState>,
    Query(query): Query<Connect>,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Response {
    let header = |name: &str| {
        headers
            .get(name)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
    };
    // The Host check stops a site that points its own name at 127.0.0.1 (DNS rebinding).
    if header("host") != format!("127.0.0.1:{}", state.port) || !is_local_origin(header("origin")) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let ticket = state.tickets.lock().unwrap().remove(&query.ticket);
    match ticket {
        Some(ticket) if ticket.expires > Instant::now() => {
            upgrade.on_upgrade(move |socket| async move {
                if let Err(error) = run_shell(socket, ticket).await {
                    eprintln!("retainnote-terminal: {error}");
                }
            })
        }
        _ => StatusCode::FORBIDDEN.into_response(),
    }
}

/// `http(s)://localhost`, `127.0.0.1` or `[::1]`, with or without a port.
fn is_local_origin(origin: &str) -> bool {
    let Some(rest) = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
    else {
        return false;
    };
    let port = ["localhost", "127.0.0.1", "[::1]"]
        .iter()
        .find_map(|host| rest.strip_prefix(host));
    match port {
        Some("") => true,
        Some(port) => port
            .strip_prefix(':')
            .is_some_and(|digits| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())),
        None => false,
    }
}

/// The locale a system surely has that reads and writes UTF-8 (`locale -a`):
/// macOS has no `C.UTF-8`; Linux (glibc 2.35+, Debian, Alpine) always has it.
const UTF8_LOCALE: &str = if cfg!(target_os = "macos") { "en_US.UTF-8" } else { "C.UTF-8" };

fn is_utf8(locale: &str) -> bool {
    let locale = locale.to_ascii_lowercase();
    locale.contains("utf-8") || locale.contains("utf8")
}

/// What to change in the shell's environment so that its characters are UTF-8
/// (`Some`: set it, `None`: take it away), given what it would inherit.
///
/// A server started by launchd (the Mac app, `nohup … &` from a login item) has
/// no `LANG`: in the C locale zsh's line editor takes each byte of 中 for a
/// character of its own and shows what is typed as `<0084>`, `ls` prints `???`.
/// Terminal.app and iTerm set `LANG` for the same reason. Only the characters
/// are made UTF-8: what was already chosen (an English `LANG`, `LC_TIME`) stays.
fn utf8_locale(inherited: impl Fn(&str) -> Option<String>) -> Vec<(&'static str, Option<&'static str>)> {
    let get = |name: &str| inherited(name).filter(|value| !value.is_empty());
    // What decides the characters, as setlocale(3) reads them: LC_ALL, then LC_CTYPE, then LANG.
    let deciding = get("LC_ALL").or_else(|| get("LC_CTYPE")).or_else(|| get("LANG"));
    if deciding.as_deref().is_some_and(is_utf8) {
        return Vec::new();
    }
    let mut changes = Vec::new();
    // LC_ALL=C (or any non-UTF-8 one) overrides everything below it.
    if get("LC_ALL").is_some() {
        changes.push(("LC_ALL", None));
    }
    if get("LANG").is_none() {
        changes.push(("LANG", Some(UTF8_LOCALE)));
    }
    let characters = get("LC_CTYPE").or_else(|| get("LANG"));
    if characters.is_some_and(|locale| !is_utf8(&locale)) {
        changes.push(("LC_CTYPE", Some(UTF8_LOCALE)));
    }
    changes
}

type Failure = Box<dyn std::error::Error + Send + Sync>;

async fn run_shell(socket: WebSocket, ticket: Ticket) -> Result<(), Failure> {
    let pty = native_pty_system().openpty(PtySize {
        rows: 24,
        cols: 80,
        pixel_width: 0,
        pixel_height: 0,
    })?;
    let shell = std::env::var("SHELL")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if cfg!(windows) {
                std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into())
            } else {
                "/bin/zsh".into()
            }
        });
    let mut command = CommandBuilder::new(&shell);
    // Windows has no default $SHELL, and cmd and PowerShell don't take
    // the Unix login flag. Keep it for Git Bash and Unix shells.
    let name = std::path::Path::new(&shell)
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if !cfg!(windows) || !matches!(name.as_str(), "cmd" | "powershell" | "pwsh") {
        command.arg("-l");
    }
    command.cwd(&ticket.cwd);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    for (key, value) in &ticket.env {
        command.env(key, value);
    }
    let inherited = |name: &str| ticket.env.get(name).cloned().or_else(|| std::env::var(name).ok());
    for (name, value) in utf8_locale(inherited) {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        }
    }
    let mut child = pty.slave.spawn_command(command)?;
    drop(pty.slave);
    let shell_group = child.process_id();
    let master: Arc<Mutex<Box<dyn MasterPty + Send>>> = Arc::new(Mutex::new(pty.master));

    // The PTY is read and written on threads of their own: both block.
    let mut reader = master.lock().unwrap().try_clone_reader()?;
    let (output_tx, mut output) = tokio::sync::mpsc::channel::<Vec<u8>>(64);
    std::thread::spawn(move || {
        let mut buffer = [0u8; 16 * 1024];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if output_tx.blocking_send(buffer[..n].to_vec()).is_err() {
                        break;
                    }
                }
            }
        }
    });
    let mut writer = master.lock().unwrap().take_writer()?;
    let (input, input_rx) = std::sync::mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        for bytes in input_rx {
            if writer
                .write_all(&bytes)
                .and_then(|()| writer.flush())
                .is_err()
            {
                break;
            }
        }
    });

    let (mut sink, mut stream) = socket.split();
    let mut page_left = false;
    let mut window = OutputWindow::default();
    loop {
        tokio::select! {
            // Let the bounded channel fill and block the reader. The page
            // can still type, resize, acknowledge output and close.
            bytes = output.recv(), if !window.paused => match bytes {
                Some(bytes) => {
                    window.sent(bytes.len());
                    if sink.send(Message::Binary(bytes.into())).await.is_err() {
                        page_left = true;
                        break;
                    }
                }
                // The shell closed its terminal: it has exited.
                None => break,
            },
            message = stream.next() => match message {
                Some(Ok(Message::Binary(bytes))) => {
                    let _ = input.send(bytes.to_vec());
                }
                Some(Ok(Message::Text(text))) => {
                    match serde_json::from_str::<Control>(&text) {
                        Ok(Control::Flow) => window.enable(),
                        Ok(Control::Ack { bytes }) => window.consumed(bytes),
                        Ok(Control::Resize { cols, rows }) => {
                            let size = PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 };
                            let _ = master.lock().unwrap().resize(size);
                        }
                        Err(_) => {}
                    }
                }
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => {
                    page_left = true;
                    break;
                }
                Some(Ok(_)) => {}
            },
        }
    }

    if page_left {
        // Hang up the shell and everything it started, as closing a terminal window does.
        if let Some(pid) = shell_group {
            hangup(pid);
        }
        drop(master);
        let _ = tokio::task::spawn_blocking(move || {
            std::thread::sleep(Duration::from_secs(2));
            if matches!(child.try_wait(), Ok(None)) {
                let _ = child.kill();
            }
            let _ = child.wait();
        })
        .await;
    } else {
        let status = tokio::task::spawn_blocking(move || child.wait()).await??;
        let exit = serde_json::json!({ "type": "exit", "code": status.exit_code() }).to_string();
        let _ = sink.send(Message::Text(exit.into())).await;
        let _ = sink.close().await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{is_local_origin, utf8_locale, OutputWindow, UTF8_LOCALE};

    #[test]
    fn output_waits_for_the_parser_only_after_opt_in() {
        let mut window = OutputWindow::default();
        window.sent(OutputWindow::HIGH);
        assert!(!window.paused);
        window.enable();
        assert!(window.paused);
        window.consumed(OutputWindow::HIGH - OutputWindow::LOW - 1);
        window.enable();
        assert!(window.paused);
        window.consumed(1);
        assert!(!window.paused);
        window.sent(OutputWindow::HIGH - OutputWindow::LOW);
        assert!(window.paused);
        window.consumed(usize::MAX);
        assert!(!window.paused);
        assert_eq!(window.pending, 0);
    }

    fn changes(env: &[(&str, &str)]) -> Vec<(&'static str, Option<&'static str>)> {
        utf8_locale(|name| env.iter().find(|(key, _)| *key == name).map(|(_, value)| value.to_string()))
    }

    #[test]
    fn the_shell_gets_utf8_characters() {
        // Started by launchd: nothing set.
        assert_eq!(changes(&[]), [("LANG", Some(UTF8_LOCALE))]);
        assert_eq!(changes(&[("LANG", "")]), [("LANG", Some(UTF8_LOCALE))]);
        // Already UTF-8, however it is set: left alone.
        assert_eq!(changes(&[("LANG", "zh_CN.UTF-8")]), []);
        assert_eq!(changes(&[("LANG", "C"), ("LC_CTYPE", "en_US.utf8")]), []);
        assert_eq!(changes(&[("LC_ALL", "zh_CN.UTF-8")]), []);
        assert_eq!(changes(&[("LC_CTYPE", "UTF-8")]), []);
        // Chosen, but not UTF-8: the characters made UTF-8, the rest kept.
        assert_eq!(changes(&[("LANG", "C")]), [("LC_CTYPE", Some(UTF8_LOCALE))]);
        assert_eq!(changes(&[("LANG", "en_US.UTF-8"), ("LC_CTYPE", "C")]), [("LC_CTYPE", Some(UTF8_LOCALE))]);
        assert_eq!(changes(&[("LC_ALL", "C")]), [("LC_ALL", None), ("LANG", Some(UTF8_LOCALE))]);
        assert_eq!(
            changes(&[("LC_ALL", "C"), ("LANG", "zh_CN.GB18030")]),
            [("LC_ALL", None), ("LC_CTYPE", Some(UTF8_LOCALE))],
        );
    }

    #[test]
    fn only_local_pages_may_connect() {
        for origin in [
            "http://localhost:4321",
            "http://127.0.0.1:4400",
            "http://[::1]:4321",
            "https://localhost",
        ] {
            assert!(is_local_origin(origin), "{origin}");
        }
        for origin in [
            "",
            "null",
            "http://localhost.evil.example",
            "http://localhost:4321.evil.example",
            "http://127.0.0.1.nip.io:4321",
            "http://evil.example",
            "file://",
            "http://localhost:",
        ] {
            assert!(!is_local_origin(origin), "{origin}");
        }
    }
}

/// Hangs up the shell (and what it started), as closing a terminal window does: SIGHUP to its process
/// group on Unix; on Windows there are no signals to send the group, so the tree is terminated.
#[cfg(unix)]
fn hangup(pid: u32) {
    unsafe { libc::killpg(pid as libc::pid_t, libc::SIGHUP) };
}

#[cfg(not(unix))]
fn hangup(pid: u32) {
    let _ = std::process::Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).status();
}
