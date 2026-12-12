type QueueTarget = "library" | "downloads";
type Notification =
  | { target: QueueTarget; status: "completed"; name: string; mediaId: string }
  | { target: QueueTarget; status: "failed"; mediaId?: string }
  | { target: QueueTarget; status: "finished"; completed: number; failed: number }
  | { target: "settings"; name: string; success: boolean };

type Send = (notice: Notification) => void;

export type QueueEvents = {
  completed: (id: string, title: string) => void;
  failed: (mediaId?: string) => void;
  idle: () => void;
};

function queue(target: QueueTarget, send: Send): QueueEvents {
  let completed = 0;
  let failed = 0;
  let last: Notification | undefined;
  return {
    completed(mediaId, title) {
      completed++;
      last = { status: "completed", name: title, target, mediaId };
    },
    failed(mediaId) {
      failed++;
      last = {
        status: "failed",
        target,
        ...(mediaId ? { mediaId } : {}),
      };
    },
    idle() {
      if (!last) return;
      send(completed + failed === 1 ? last : { status: "finished", completed, failed, target });
      completed = 0;
      failed = 0;
      last = undefined;
    },
  };
}

export function createNotifications(send: Send) {
  return {
    transcriptions: queue("library", send),
    downloads: queue("downloads", send),
    model: (name: string, success: boolean) => send({ target: "settings", name, success }),
  };
}
