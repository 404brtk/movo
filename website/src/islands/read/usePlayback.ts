import { useEffect, useRef, useState } from "react";
import { isRecordingId, recordings, type RecordingId } from "../../demo/data";
import type { Recording } from "../../demo/recording";
import { advance, finished, lineAt, seekable, wordAt } from "../../demo/reading";

function locate(recording: Recording, target: number) {
  const clamped = seekable(recording, target);
  const line = lineAt(recording.lines, clamped);
  const spoken = recording.lines[line];
  return {
    clamped,
    rendered: {
      second: Math.round(clamped),
      line,
      word: spoken ? wordAt(spoken, clamped) : -1,
    },
  };
}

export function usePlayback() {
  const [{ id, recording }, setOpened] = useState<{ id: RecordingId; recording: Recording }>({
    id: "edda",
    recording: recordings.edda,
  });
  const [time, setTime] = useState(7);
  const [playing, setPlaying] = useState(false);
  const [arrival, setArrival] = useState(0);
  const liveTime = useRef(7);
  const rendered = useRef({ second: 7, line: 0, word: -1 });
  const lastFrame = useRef<number | undefined>(undefined);
  const { lines } = recording;
  const current = lineAt(lines, time);

  const commit = (target: number) => {
    const position = locate(recording, target);
    liveTime.current = position.clamped;
    rendered.current = position.rendered;
    setTime(position.clamped);
  };
  const seek = (target: number) => commit(target);
  const hop = (step: number) => {
    const target = lines[Math.max(0, Math.min(lines.length - 1, current + step))];
    if (target) commit(target.time);
  };
  const togglePlay = () => {
    if (!playing && finished(recording, liveTime.current)) commit(0);
    setPlaying(!playing);
  };

  useEffect(() => {
    const reader = document.getElementById("read");
    if (!reader) throw new Error("Missing transcript section");
    const open = () => {
      const target = reader.dataset.recording;
      if (!target) return false;
      const start = Number(reader.dataset.time);
      if (!isRecordingId(target) || !Number.isFinite(start))
        throw new Error(`Cannot open passage ${target} at ${reader.dataset.time}`);
      const opened = { id: target, recording: recordings[target] };
      const position = locate(opened.recording, start);
      liveTime.current = position.clamped;
      rendered.current = position.rendered;
      setOpened(opened);
      setTime(position.clamped);
      setPlaying(false);
      return true;
    };
    const visit = () => {
      if (open()) setArrival((count) => count + 1);
    };
    reader.dataset.ready = "";
    reader.dispatchEvent(new Event("readerready"));
    visit();
    reader.addEventListener("passage", visit);
    const watch = new IntersectionObserver(([entry]) => {
      if (entry && !entry.isIntersecting) setPlaying(false);
    });
    watch.observe(reader);
    return () => {
      reader.removeEventListener("passage", visit);
      watch.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!playing) {
      lastFrame.current = undefined;
      return undefined;
    }
    let handle = 0;
    const step = (moment: number) => {
      const seconds =
        lastFrame.current === undefined ? 1 / 60 : (moment - lastFrame.current) / 1000;
      lastFrame.current = moment;
      const next = advance(recording, liveTime.current, Math.min(Math.max(seconds, 0), 0.05));
      liveTime.current = next.time;
      dispatchEvent(new CustomEvent("readertime", { detail: next.time }));
      const nextSecond = Math.round(next.time);
      const nextLineIndex = lineAt(recording.lines, next.time);
      const nextLine = recording.lines[nextLineIndex];
      const nextWord = nextLine ? wordAt(nextLine, next.time) : -1;
      if (
        !next.playing ||
        nextSecond !== rendered.current.second ||
        nextLineIndex !== rendered.current.line ||
        nextWord !== rendered.current.word
      ) {
        rendered.current = { second: nextSecond, line: nextLineIndex, word: nextWord };
        setTime(next.time);
      }
      if (!next.playing) {
        setPlaying(false);
        return;
      }
      handle = requestAnimationFrame(step);
    };
    handle = requestAnimationFrame(step);
    return () => cancelAnimationFrame(handle);
  }, [playing, recording]);

  useEffect(() => {
    const follow = (event: Event) => {
      if (
        !(event instanceof CustomEvent) ||
        typeof event.detail !== "number" ||
        !Number.isFinite(event.detail)
      )
        throw new Error("lampseek needs a time in seconds");
      setPlaying(false);
      const position = locate(recording, event.detail);
      liveTime.current = position.clamped;
      rendered.current = position.rendered;
      setTime(position.clamped);
    };
    addEventListener("lampseek", follow);
    return () => removeEventListener("lampseek", follow);
  }, [recording]);

  return { id, recording, time, playing, setPlaying, current, arrival, seek, hop, togglePlay };
}
