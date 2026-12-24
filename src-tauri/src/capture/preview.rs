use super::{
    Captures, LEVEL_INTERVAL, Phase, blocking, failure,
    microphone::{Choice, Microphone, request_permission},
    mixer::peak,
    sink::{Input, Message, QUEUED_MESSAGES, Sink, Sound},
};
use serde_json::Value;
use std::{
    sync::{
        Arc, Mutex,
        mpsc::{self, Receiver, TryRecvError},
    },
    thread,
};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct Current {
    generation: u64,
    microphone: Option<Microphone>,
}

#[derive(Default)]
pub struct Preview(Mutex<Current>);

impl Preview {
    pub fn close(&self) -> u64 {
        let mut current = self.0.lock().unwrap();
        current.generation += 1;
        current.microphone = None;
        current.generation
    }

    fn awaits(&self, generation: u64) -> bool {
        self.0.lock().unwrap().generation == generation
    }

    fn keep(&self, generation: u64, microphone: Microphone) {
        let mut current = self.0.lock().unwrap();
        if current.generation == generation {
            current.microphone = Some(microphone);
        }
    }
}

pub fn close(app: &AppHandle) {
    if let Some(captures) = app.try_state::<Captures>() {
        captures.preview.close();
    }
}

fn next_peak(messages: &Receiver<Message>) -> Option<f32> {
    let mut highest = 0f32;
    loop {
        match messages.try_recv() {
            Ok(Message::Heard(_, Sound::Chunk { samples, .. })) => {
                highest = highest.max(peak(&samples));
            }
            Ok(_) => {}
            Err(TryRecvError::Empty) => return Some(highest),
            Err(TryRecvError::Disconnected) => return None,
        }
    }
}

fn report_levels(app: &AppHandle, messages: &Receiver<Message>) {
    while let Some(level) = next_peak(messages) {
        if let Err(error) = app.emit("microphone-preview-level", level) {
            eprintln!("Could not report the microphone level: {error}");
        }
        thread::sleep(LEVEL_INTERVAL);
    }
}

#[tauri::command]
pub async fn preview_microphone(app: AppHandle, microphone: Choice) -> Result<(), Value> {
    let captures = app.state::<Captures>();
    let generation = {
        let phase = captures.phase.lock().unwrap();
        if !matches!(*phase, Phase::Idle) {
            return Err(failure("captureBusy"));
        }
        captures.preview.close()
    };
    request_permission(&app).await?;
    if !captures.preview.awaits(generation) {
        return Ok(());
    }
    let (sender, messages) = mpsc::sync_channel(QUEUED_MESSAGES);
    let sink = Sink::new(sender, Input::Microphone, Arc::default());
    let opened = blocking(move || Microphone::open(microphone, sink)).await?;
    captures.preview.keep(generation, opened);
    let app = app.clone();
    thread::spawn(move || report_levels(&app, &messages));
    Ok(())
}

#[tauri::command]
pub fn stop_microphone_preview(captures: State<'_, Captures>) {
    captures.preview.close();
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/preview.rs"]
mod tests;
