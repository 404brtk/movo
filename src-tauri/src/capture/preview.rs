use super::{
    Captures, LEVEL_INTERVAL, Phase, blocking, failure,
    microphone::{Choice, Microphone, request_permission},
    mixer::{Layout, Meters, Mixer},
    platform,
    sink::{Input, Message, QUEUED_MESSAGES, Sink},
};
use serde_json::Value;
use std::{
    io,
    sync::{
        Arc, Mutex,
        mpsc::{self, Receiver, TryRecvError},
    },
    thread,
    time::Duration,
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

    fn keep(&self, generation: u64, microphone: Microphone) -> bool {
        let mut current = self.0.lock().unwrap();
        let awaited = current.generation == generation;
        if awaited {
            current.microphone = Some(microphone);
        }
        awaited
    }
}

pub fn close(app: &AppHandle) {
    if let Some(captures) = app.try_state::<Captures>() {
        captures.preview.close();
    }
}

struct RecordedLevel {
    mixer: Mixer,
    meters: Arc<Meters>,
}

impl RecordedLevel {
    fn since(origin: Duration) -> io::Result<Self> {
        let meters = Arc::new(Meters::new(Layout::Microphone));
        let mut mixer = Mixer::new(meters.clone());
        mixer.receive(Message::Begin(origin), &mut io::sink())?;
        Ok(Self { mixer, meters })
    }

    fn next(&mut self, messages: &Receiver<Message>, now: Duration) -> io::Result<Option<f32>> {
        loop {
            match messages.try_recv() {
                Ok(message) => self.mixer.receive(message, &mut io::sink())?,
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return Ok(None),
            }
        }
        self.mixer.advance(now, &mut io::sink())?;
        Ok(self.meters.take().microphone)
    }
}

fn report_levels(
    app: &AppHandle,
    messages: &Receiver<Message>,
    opened_at: Duration,
) -> io::Result<()> {
    let mut recorded = RecordedLevel::since(opened_at)?;
    while let Some(level) = recorded.next(messages, platform::clock())? {
        if let Err(error) = app.emit("microphone-preview-level", level) {
            eprintln!("Could not report the microphone level: {error}");
        }
        thread::sleep(LEVEL_INTERVAL);
    }
    Ok(())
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
    let opened_at = platform::clock();
    let opened = blocking(move || Microphone::open(microphone, sink)).await?;
    if !captures.preview.keep(generation, opened) {
        return Ok(());
    }
    let app = app.clone();
    thread::spawn(move || {
        if let Err(error) = report_levels(&app, &messages, opened_at) {
            eprintln!("The microphone level stopped: {error}");
        }
    });
    Ok(())
}

#[tauri::command]
pub fn stop_microphone_preview(captures: State<'_, Captures>) {
    captures.preview.close();
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/preview.rs"]
mod tests;
