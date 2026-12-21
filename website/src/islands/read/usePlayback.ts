import { useEffect, useRef, useState } from "react";
import { isRecordingId, recordings, type RecordingId } from "../../demo/data";
import type { Recording } from "../../demo/recording";
import { advance, finished, lineAt, seekable, wordAt } from "../../demo/reading";

export function usePlayback() {
  const [id, setId] = useState<RecordingId>("edda");
  const [time, setTime] = useState(7);
  const [playing, setPlaying] = useState(false);
  const [arrival, setArrival] = useState(0);
  const liveTime = useRef(7);
  const rendered = useRef({ second: 7, line: 0, word: -1 });
  const lastFrame = useRef<number | undefined>(undefined);
  const recording: Recording = recordings[id];
  const { lines } = recording;
  const current = lineAt(lines, time);

  const commit = (target: number) => {
    const clamped = seekable(recording, target);
    const nextLineIndex = lineAt(lines, clamped);
    const nextLine = lines[nextLineIndex];
    liveTime.current = clamped;
    rendered.current = {
      second: Math.round(clamped),
      line: nextLineIndex,
      word: nextLine ? wordAt(nextLine, clamped) : -1,
    };
    setTime(clamped);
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
      const nextRecording = recordings[target];
      const clamped = seekable(nextRecording, start);
      const nextLineIndex = lineAt(nextRecording.lines, clamped);
      const nextLine = nextRecording.lines[nextLineIndex];
      liveTime.current = clamped;
      rendered.current = {
        second: Math.round(clamped),
        line: nextLineIndex,
        word: nextLine ? wordAt(nextLine, clamped) : -1,
      };
      setId(target);
      setTime(clamped);
      setPlaying(false);
      return true;
    };
    const visit = () => {
      if (open()) setArrival((count) => count + 1);
    };
    reader.dataset.ready = "";
    reader.dispatchEvent(new Event("readerready"));
    open();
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
      const clamped = seekable(recording, event.detail);
      const nextLineIndex = lineAt(recording.lines, clamped);
      const nextLine = recording.lines[nextLineIndex];
      liveTime.current = clamped;
      rendered.current = {
        second: Math.round(clamped),
        line: nextLineIndex,
        word: nextLine ? wordAt(nextLine, clamped) : -1,
      };
      setTime(clamped);
    };
    addEventListener("lampseek", follow);
    return () => removeEventListener("lampseek", follow);
  }, [recording]);

  return { id, recording, time, playing, setPlaying, current, arrival, seek, hop, togglePlay };
}
