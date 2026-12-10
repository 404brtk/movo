import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { MediaError } from "../media/error.ts";
import { vectorDimensions } from "./vectors.ts";

export interface EncoderFiles {
  model: string;
  tokenizer: string;
  tokenizerConfig: string;
}

export interface Encoder {
  encode: (texts: readonly string[]) => Promise<Float32Array[]>;
  close: () => Promise<void>;
}

export type CreateEncoder = (files: EncoderFiles) => Encoder;

const WorkerReady = Schema.Union([
  Schema.Struct({ ready: Schema.Literal(true) }),
  Schema.Struct({ ready: Schema.Literal(false), error: Schema.String }),
]);
const WorkerReply = Schema.Union([
  Schema.Struct({ id: Schema.Number, vectors: Schema.Array(Schema.instanceOf(Float32Array)) }),
  Schema.Struct({ id: Schema.Number, error: Schema.String }),
]);

const workerFailure = (detail: string, cause?: unknown) =>
  new MediaError(
    "unavailable",
    `The search by meaning model stopped working. Check free memory, then try again. ${detail}`.trim(),
    cause,
  );

interface Running {
  child: ChildProcess;
  ready: Promise<void>;
  exited: Promise<void>;
}

export function createProcessEncoder(
  files: EncoderFiles,
  {
    idleMs = 5 * 60 * 1000,
    command = process.execPath,
  }: { idleMs?: number; command?: string } = {},
): Encoder {
  const workerPath = fileURLToPath(
    new URL(
      import.meta.url.endsWith(".ts") ? "./encoder-worker.ts" : "./encoder-worker.js",
      import.meta.url,
    ),
  );
  const pending = new Map<
    number,
    { resolve: (vectors: Float32Array[]) => void; reject: (cause: unknown) => void }
  >();
  let nextId = 0;
  let running: Running | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const stop = async () => {
    const current = running;
    running = undefined;
    if (!current) return;
    current.child.kill();
    await current.exited;
  };

  const start = (): Running => {
    let stderr = "";
    const child = spawn(
      command,
      [workerPath, files.model, files.tokenizer, files.tokenizerConfig],
      {
        env: { ...process.env, WATCH_REPORT_DEPENDENCIES: undefined },
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        serialization: "advanced",
      },
    );
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    let settleReady: { resolve: () => void; reject: (cause: unknown) => void } | undefined;
    const ready = new Promise<void>((resolve, reject) => {
      settleReady = { resolve, reject };
    });
    const forget = () => {
      if (running?.child === child) running = undefined;
    };
    const exited = new Promise<void>((resolve) => {
      child.once("close", () => {
        forget();
        const failure = workerFailure(stderr.trim().split(/\r?\n/u).at(-1) ?? "");
        settleReady?.reject(failure);
        for (const request of pending.values()) request.reject(failure);
        pending.clear();
        resolve();
      });
    });
    const fail = (failure: MediaError) => {
      forget();
      settleReady?.reject(failure);
      settleReady = undefined;
      for (const request of pending.values()) request.reject(failure);
      pending.clear();
      child.kill();
    };
    const unexpected = () => fail(workerFailure("It sent an unexpected message."));
    child.on("error", (cause) => fail(workerFailure(cause.message, cause)));
    child.once("disconnect", forget);
    child.on("message", (message) => {
      if (settleReady) {
        if (!Schema.is(WorkerReady)(message)) return unexpected();
        if (message.ready) settleReady.resolve();
        else settleReady.reject(workerFailure(message.error));
        settleReady = undefined;
        return undefined;
      }
      if (!Schema.is(WorkerReply)(message)) return unexpected();
      const reply = message;
      const request = pending.get(reply.id);
      pending.delete(reply.id);
      if ("error" in reply) request?.reject(workerFailure(reply.error));
      else request?.resolve([...reply.vectors]);
      return undefined;
    });
    ready.catch(() => undefined);
    return { child, ready, exited };
  };

  const scheduleIdleStop = () => {
    clearTimeout(idleTimer);
    if (pending.size === 0) idleTimer = setTimeout(() => void stop(), idleMs);
  };

  return {
    encode: async (texts) => {
      if (closed) throw new MediaError("unavailable", "Movo is shutting down.");
      if (texts.length === 0) return [];
      clearTimeout(idleTimer);
      running ??= start();
      const { child, ready } = running;
      try {
        await ready;
        const id = nextId++;
        const vectors = await new Promise<Float32Array[]>((resolve, reject) => {
          pending.set(id, { resolve, reject });
          child.send({ id, texts }, (error) => {
            if (!error) return;
            pending.delete(id);
            reject(workerFailure(error.message, error));
          });
        });
        if (
          vectors.length !== texts.length ||
          vectors.some((vector) => vector.length !== vectorDimensions)
        )
          throw workerFailure("It returned vectors of an unexpected size.");
        return vectors;
      } finally {
        if (!closed) scheduleIdleStop();
      }
    },
    close: async () => {
      closed = true;
      clearTimeout(idleTimer);
      await stop();
    },
  };
}
