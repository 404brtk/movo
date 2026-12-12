use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{self, Write},
    process::ChildStdin,
    sync::{Arc, Mutex},
};
use tokio::sync::oneshot;

#[derive(Deserialize)]
struct Reply {
    token: String,
    result: Value,
}

struct Connection {
    input: Option<ChildStdin>,
    pending: HashMap<String, oneshot::Sender<Value>>,
}

impl Connection {
    fn send(&mut self, message: Value) -> Result<(), String> {
        let input = self.input.as_mut().ok_or("The local service stopped.")?;
        writeln!(input, "{message}").map_err(|error| error.to_string())
    }
}

#[derive(Clone)]
pub struct Service(Arc<Mutex<Connection>>);

impl Service {
    pub fn new(input: ChildStdin) -> Self {
        Self(Arc::new(Mutex::new(Connection {
            input: Some(input),
            pending: HashMap::new(),
        })))
    }

    pub fn disconnect(&self) {
        let mut connection = self.0.lock().unwrap();
        connection.input.take();
        connection.pending.clear();
    }

    pub fn receive(&self, message: &str) -> io::Result<()> {
        let reply: Reply = serde_json::from_str(message)?;
        if let Some(sender) = self.0.lock().unwrap().pending.remove(&reply.token) {
            let _ = sender.send(reply.result);
        }
        Ok(())
    }

    pub async fn request(&self, token: String, mut message: Value) -> Result<Value, String> {
        let (sender, receiver) = oneshot::channel();
        {
            let mut connection = self.0.lock().unwrap();
            if connection.pending.contains_key(&token) {
                return Err("The file is already being imported.".into());
            }
            message["token"] = json!(token);
            connection.send(message)?;
            connection.pending.insert(token, sender);
        }
        receiver
            .await
            .map_err(|_| "The local service stopped.".into())
    }

    pub fn cancel(&self, token: String) -> Result<(), String> {
        let mut connection = self.0.lock().unwrap();
        if connection.pending.contains_key(&token) {
            connection.send(json!({"type": "cancel", "token": token}))?;
        }
        Ok(())
    }
}
