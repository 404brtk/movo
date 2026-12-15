use crate::{language::Messages, service::Service};
use std::{
    io::{self, BufRead, BufReader},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

pub struct Backend {
    child: Child,
    pub service: Service,
    stopping: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct RunningBackend(Mutex<Option<Backend>>);

impl RunningBackend {
    pub fn keep(&self, backend: Backend) {
        *self.0.lock().unwrap() = Some(backend);
    }

    pub fn stop(&self) {
        let backend = self.0.lock().unwrap().take();
        drop(backend);
    }

    pub fn is_running(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }
}

#[derive(Debug, Default)]
pub struct StartupFailure {
    code: Option<String>,
    diagnostic: String,
}

impl StartupFailure {
    pub fn message<'a>(&self, labels: &'a Messages) -> &'a str {
        match self.code.as_deref() {
            Some("libraryBusy") => &labels.library_busy,
            Some("portBusy") => &labels.port_busy,
            Some("configuration") => &labels.invalid_configuration,
            Some("timeout") => &labels.startup_timeout,
            _ => &labels.startup_failed,
        }
    }
}

impl std::fmt::Display for StartupFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Local service failed to start: {}", self.diagnostic)
    }
}

impl std::error::Error for StartupFailure {}

impl From<io::Error> for StartupFailure {
    fn from(error: io::Error) -> Self {
        Self {
            code: None,
            diagnostic: error.to_string(),
        }
    }
}

fn read_port(reader: &mut impl BufRead) -> Result<u16, StartupFailure> {
    let mut failure = StartupFailure::default();
    for line in reader.lines() {
        let line = line?;
        if let Some(value) = line.strip_prefix("MOVO_READY ") {
            return value
                .parse::<u16>()
                .ok()
                .filter(|port| *port >= 1024)
                .ok_or_else(|| io::Error::other("Invalid local service port").into());
        }
        if let Some(code) = line.strip_prefix("MOVO_STARTUP_ERROR ") {
            failure.code = Some(code.into());
        }
        if failure.diagnostic.len() < 2048 {
            failure.diagnostic.push_str(&line);
            failure.diagnostic.push('\n');
        }
    }
    Err(failure)
}

impl Backend {
    pub fn start(
        root: &Path,
        development: bool,
        on_notification: impl Fn(&str) + Send + 'static,
        on_exit: impl FnOnce() + Send + 'static,
    ) -> Result<(Self, u16), StartupFailure> {
        let mut command = if development {
            let mut node = Command::new("node");
            node.current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join(".."))
                .args(["--env-file-if-exists=.env", "src/server/main.ts"])
                .env("NODE_ENV", "development");
            node
        } else {
            let mut node = Command::new(root.join(if cfg!(windows) { "node.exe" } else { "node" }));
            node.current_dir(root)
                .arg("dist/server/server/main.js")
                .env("NODE_ENV", "production");
            node
        };
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .arg("--desktop")
            .env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let service = Service::new(
            child
                .stdin
                .take()
                .ok_or_else(|| io::Error::other("Missing service input"))?,
        );
        let mut backend = Self {
            service: service.clone(),
            child,
            stopping: Arc::new(AtomicBool::new(false)),
        };
        let stdout = backend
            .child
            .stdout
            .take()
            .ok_or_else(|| io::Error::other("Missing service output"))?;
        let stopping = backend.stopping.clone();
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let result = read_port(&mut reader);
            let started = result.is_ok();
            if sender.send(result).is_ok() && started {
                if let Err(error) = reader.lines().try_for_each(|line| -> io::Result<()> {
                    let line = line?;
                    if let Some(message) = line.strip_prefix("MOVO_REPLY ") {
                        service.receive(message)?;
                    } else if let Some(message) = line.strip_prefix("MOVO_NOTIFICATION ") {
                        on_notification(message);
                    }
                    Ok(())
                }) {
                    eprintln!("Failed to read service output: {error}");
                }
                service.disconnect();
                if !stopping.load(Ordering::Acquire) {
                    on_exit();
                }
            }
        });
        let port = receiver
            .recv_timeout(Duration::from_secs(60))
            .map_err(|error| StartupFailure {
                code: (error == mpsc::RecvTimeoutError::Timeout).then(|| "timeout".into()),
                diagnostic: error.to_string(),
            })??;
        Ok((backend, port))
    }

    fn shutdown(&mut self) -> io::Result<()> {
        self.stopping.store(true, Ordering::Release);
        self.service.disconnect();
        let deadline = Instant::now() + Duration::from_secs(10);
        while self.child.try_wait()?.is_none() {
            if Instant::now() >= deadline {
                self.child.kill()?;
                self.child.wait()?;
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
        Ok(())
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        if let Err(error) = self.shutdown() {
            eprintln!("Could not stop the local service: {error}");
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/backend.rs"]
mod tests;
