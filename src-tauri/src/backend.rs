use crate::imports::Imports;
use std::{
    io::{self, BufRead, BufReader},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

pub struct Backend {
    child: Child,
    pub imports: Imports,
    stopping: Arc<AtomicBool>,
}

fn read_port(reader: &mut impl BufRead) -> io::Result<u16> {
    let mut diagnostic = String::new();
    for line in reader.lines() {
        let line = line?;
        if let Some(value) = line.strip_prefix("MOVO_READY ") {
            return value
                .parse::<u16>()
                .ok()
                .filter(|port| *port >= 1024)
                .ok_or_else(|| io::Error::other("Invalid local service port"));
        }
        if diagnostic.len() < 2048 {
            diagnostic.push_str(&line);
            diagnostic.push('\n');
        }
    }
    Err(io::Error::other(format!(
        "The local service stopped before startup.\n{diagnostic}"
    )))
}

impl Backend {
    pub fn start(
        root: &Path,
        development: bool,
        on_notification: impl Fn(&str) + Send + 'static,
        on_exit: impl FnOnce() + Send + 'static,
    ) -> io::Result<(Self, u16)> {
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
        let imports = Imports::new(
            child
                .stdin
                .take()
                .ok_or_else(|| io::Error::other("Missing service input"))?,
        );
        let mut backend = Self {
            imports: imports.clone(),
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
                    if let Some(message) = line.strip_prefix("MOVO_IMPORT ") {
                        imports.receive(message)?;
                    } else if let Some(message) = line.strip_prefix("MOVO_NOTIFICATION ") {
                        on_notification(message);
                    }
                    Ok(())
                }) {
                    eprintln!("Failed to read service output: {error}");
                }
                imports.disconnect();
                if !stopping.load(Ordering::Acquire) {
                    on_exit();
                }
            }
        });
        let port = receiver
            .recv_timeout(Duration::from_secs(60))
            .map_err(|error| {
                io::Error::other(format!("Could not start the local service: {error}"))
            })??;
        Ok((backend, port))
    }

    fn shutdown(&mut self) -> io::Result<()> {
        self.stopping.store(true, Ordering::Release);
        self.imports.disconnect();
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
