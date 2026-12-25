import type { CustomProperties } from "@/css-properties";
import { recordings, type RecordingId } from "../demo/data";
import { metadata, tags } from "../demo/metadata";
import type { Locale } from "../i18n/en";

const wave = [68, 84, 100, 62, 40, 60, 46, 40, 54, 38, 72, 90, 52, 76, 44];
const waveShapes: Partial<Record<RecordingId, number>> = {
  monday: 2,
  harbour: 3,
  ferry: 1,
  call: 4,
  podcasts: 5,
  video: 6,
  microphone: 1,
};

export function Thumb({ id }: { id: RecordingId }) {
  const style = { "--hue": metadata[id].hue } satisfies CustomProperties;
  if (recordings[id].kind === "Video")
    return (
      <span className="vid" style={style}>
        <i />
      </span>
    );
  const shape = waveShapes[id] ?? 0;
  return (
    <span className="wave" style={style}>
      {Array.from({ length: 11 }, (_, bar) => (
        <i
          key={bar}
          style={{ height: `${wave[(bar * (shape + 1) + shape * 4) % wave.length]}%` }}
        />
      ))}
    </span>
  );
}

export function Tags({ id, locale }: { id: RecordingId; locale: Locale }) {
  return metadata[id].tags.map((name) => {
    const tag = tags[name];
    if (!tag) throw new Error(`Missing tag ${name}`);
    return (
      <span
        key={name}
        className="tag tag-row"
        style={{ "--h": tag.hue } satisfies CustomProperties}
      >
        {tag[locale]}
      </span>
    );
  });
}
