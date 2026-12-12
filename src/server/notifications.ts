type Notification = {
  title: string;
  body: string;
  target: "library" | "downloads" | "settings";
  mediaId?: string;
};

type Send = (notice: Notification) => void;

export type QueueEvents = {
  completed: (id: string, title: string) => void;
  failed: (mediaId?: string) => void;
  idle: () => void;
};

function queue(kind: "Transcription" | "Download", send: Send): QueueEvents {
  const target = kind === "Transcription" ? "library" : "downloads";
  let completed = 0;
  let failed = 0;
  let last: Notification | undefined;
  return {
    completed(mediaId, title) {
      completed++;
      last = { title: `${kind} complete`, body: title, target, mediaId };
    },
    failed(mediaId) {
      failed++;
      last = {
        title: `${kind} failed`,
        body: "Open movo to review the error and try again.",
        target,
        ...(mediaId ? { mediaId } : {}),
      };
    },
    idle() {
      if (!last) return;
      send(
        completed + failed === 1
          ? last
          : {
              title: `${kind} queue finished`,
              body: `${completed} completed, ${failed} failed.`,
              target,
            },
      );
      completed = 0;
      failed = 0;
      last = undefined;
    },
  };
}

export function createNotifications(send: Send) {
  return {
    transcriptions: queue("Transcription", send),
    downloads: queue("Download", send),
    model: (name: string, success: boolean) =>
      send({
        title: success ? "Model ready" : "Model download failed",
        body: name,
        target: "settings",
      }),
  };
}
