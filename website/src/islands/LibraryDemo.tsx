import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Upload01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Icon } from "../components/Icon";
import { CURVE, prefersReducedMotion } from "../components/motion";
import { recordings, type RecordingId } from "../demo/data";
import type { Locale, Messages } from "../i18n/en";
import { fill } from "../i18n/fill";
import { AppHead } from "./library/AppHead";
import { LinkDialog } from "./library/LinkDialog";
import { RecordingRow } from "./library/RecordingRow";

const flash = [
  { backgroundColor: "oklch(.945 .028 255)" },
  { backgroundColor: "oklch(.945 .028 255/0)" },
];

type Work = "importing" | "transcribing";

export function LibraryDemo({
  t,
  words,
  locale,
}: {
  t: Messages["demo"];
  words: Messages["rooms"];
  locale: Locale;
}) {
  const [shown, setShown] = useState<RecordingId[]>(["edda", "nadia", "harbour", "fog", "ferry"]);
  const [working, setWorking] = useState<Partial<Record<RecordingId, Work>>>({});
  const [linkOpen, setLinkOpen] = useState(false);
  const [progress, setProgress] = useState(0);
  const [loadsOn, setLoadsOn] = useState(false);
  const [job, setJob] = useState("");
  const loading = useRef(false);
  const rows = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLElement>(null);

  const rowOf = (id: RecordingId) =>
    rows.current?.querySelector<HTMLElement>(`[data-row="${id}"]`) ?? undefined;
  const allRows = () => [...(rows.current?.querySelectorAll<HTMLElement>(".row") ?? [])];
  const announce = (state: keyof typeof words.job, id: RecordingId) =>
    setJob(fill(words.job[state], { title: recordings[id].title[locale] }));

  function add(id: RecordingId, imported = false) {
    const existing = rowOf(id);
    if (existing) {
      existing.animate(flash, 900);
      return;
    }
    const tops = new Map(
      allRows().map((row) => [row.dataset.row, row.getBoundingClientRect().top]),
    );
    flushSync(() => {
      setShown((previous) => [id, ...previous].slice(0, 5));
      setWorking((previous) => ({ ...previous, [id]: imported ? "importing" : "transcribing" }));
    });
    if (!prefersReducedMotion())
      for (const row of allRows()) {
        const was = tops.get(row.dataset.row);
        row.animate(
          was === undefined
            ? [
                { opacity: 0, transform: "translateY(-14px)" },
                { opacity: 1, transform: "none" },
              ]
            : [
                { transform: `translateY(${was - row.getBoundingClientRect().top}px)` },
                { transform: "none" },
              ],
          { duration: 300, easing: CURVE },
        );
      }
    rowOf(id)?.animate(flash, { duration: 1400, easing: "ease-out" });
    announce(imported ? "importing" : "transcribing", id);
    const transcribe = () => {
      setWorking((previous) => ({ ...previous, [id]: "transcribing" }));
      setTimeout(() => {
        setWorking((previous) => {
          const next = { ...previous };
          delete next[id];
          return next;
        });
        announce("transcribed", id);
      }, 2600);
    };
    if (imported) setTimeout(transcribe, 700);
    else transcribe();
  }

  function download(id: RecordingId) {
    if (loading.current) return;
    if (rowOf(id)) {
      add(id);
      return;
    }
    loading.current = true;
    setProgress(0);
    setLoadsOn(true);
    announce("downloading", id);
    let percent = 0;
    const timer = setInterval(() => {
      percent = Math.min(100, percent + 2 + Math.floor(Math.random() * 6));
      setProgress(percent);
      if (percent < 100) return;
      clearInterval(timer);
      loading.current = false;
      add(id);
      setTimeout(() => {
        if (!loading.current) setLoadsOn(false);
      }, 260);
    }, 90);
  }

  return (
    <>
      <AppHead t={t} downloading={words.downloading} loading={loadsOn} progress={progress} />
      <div className="bar">
        <h3>{t.library}</h3>
        <LinkDialog
          t={t}
          words={words}
          open={linkOpen}
          setOpen={setLinkOpen}
          container={room}
          submit={() => download("pier")}
        />
        <Button onClick={() => add("monday", true)}>
          <Icon icon={Upload01Icon} position="inline-start" />
          {t.importFiles}
        </Button>
      </div>
      <div
        className="rows"
        ref={(element) => {
          rows.current = element;
          room.current = element?.closest<HTMLElement>(".in") ?? null;
        }}
      >
        {shown.map((id) => {
          const work = working[id];
          return (
            <RecordingRow
              key={id}
              id={id}
              locale={locale}
              status={{ label: work ? words[work] : t.transcribed, working: Boolean(work) }}
            />
          );
        })}
      </div>
      <output className="sr">{job}</output>
    </>
  );
}
