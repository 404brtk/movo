import { expect, it, vi } from "vitest";
import { createNotifications } from "../../../src/server/notifications.ts";

it("reports one destination per finished queue and never repeats a notice on idle polls", () => {
  const send = vi.fn<Parameters<typeof createNotifications>[0]>();
  const { transcriptions, downloads, model } = createNotifications(send);
  transcriptions.idle();
  transcriptions.completed("a", "Meeting");
  downloads.failed();
  expect(send).not.toHaveBeenCalled();
  downloads.idle();
  transcriptions.idle();
  transcriptions.idle();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenNthCalledWith(1, { status: "failed", target: "downloads" });
  expect(send).toHaveBeenNthCalledWith(2, {
    status: "completed",
    name: "Meeting",
    target: "library",
    mediaId: "a",
  });
  transcriptions.failed("b");
  transcriptions.completed("c", "Interview");
  transcriptions.idle();
  expect(send).toHaveBeenLastCalledWith({
    status: "finished",
    completed: 1,
    failed: 1,
    target: "library",
  });
  model("Speech", true);
  expect(send).toHaveBeenLastCalledWith({
    success: true,
    name: "Speech",
    target: "settings",
  });
});
