import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { Tokenizer } from "@huggingface/tokenizers";
import { Schema } from "effect";
import { InferenceSession, Tensor } from "onnxruntime-node";

const maxTokens = 512;
const EncodeRequest = Schema.Struct({ id: Schema.Number, texts: Schema.Array(Schema.String) });

const ownerDisconnected = () => process.kill(process.pid, "SIGKILL");
process.once("disconnect", ownerDisconnected);

const send = (message: unknown) => process.send?.(message);
const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : "The search model failed.";

async function load(modelPath: string, tokenizerPath: string, tokenizerConfigPath: string) {
  const session = await InferenceSession.create(modelPath, {
    intraOpNumThreads: Math.max(1, Math.floor(availableParallelism() / 2)),
    interOpNumThreads: 1,
    enableCpuMemArena: false,
  });
  const [tokenizerJson, tokenizerConfig] = await Promise.all([
    readFile(tokenizerPath, "utf8"),
    readFile(tokenizerConfigPath, "utf8"),
  ]);
  const tokenizer = new Tokenizer(JSON.parse(tokenizerJson), JSON.parse(tokenizerConfig));
  return { tokenizer, session };
}

function tokenIds(tokenizer: Tokenizer, text: string): number[] {
  const { ids } = tokenizer.encode(text);
  const last = ids.at(-1);
  return ids.length > maxTokens && last !== undefined
    ? [...ids.slice(0, maxTokens - 1), last]
    : ids;
}

async function encode(
  { tokenizer, session }: Awaited<ReturnType<typeof load>>,
  texts: readonly string[],
) {
  const encoded = texts.map((text) => tokenIds(tokenizer, text));
  const width = Math.max(1, ...encoded.map((ids) => ids.length));
  const shape = [texts.length, width];
  const ids = new BigInt64Array(texts.length * width);
  const mask = new BigInt64Array(texts.length * width);
  encoded.forEach((row, rowIndex) =>
    row.forEach((id, column) => {
      ids[rowIndex * width + column] = BigInt(id);
      mask[rowIndex * width + column] = 1n;
    }),
  );
  const feeds: Record<string, Tensor> = {
    input_ids: new Tensor("int64", ids, shape),
    attention_mask: new Tensor("int64", mask, shape),
  };
  if (session.inputNames.includes("token_type_ids"))
    feeds.token_type_ids = new Tensor("int64", new BigInt64Array(ids.length), shape);
  const outputName = session.outputNames[0];
  if (outputName === undefined) throw new Error("The search model has no output.");
  const output = (await session.run(feeds))[outputName];
  const dimensions = output?.dims[2];
  const hidden = output?.data;
  if (!(hidden instanceof Float32Array) || dimensions === undefined)
    throw new Error("The search model returned an unexpected output.");
  return encoded.map((row, rowIndex) => {
    const vector = new Float32Array(dimensions);
    for (let column = 0; column < row.length; column += 1) {
      const offset = (rowIndex * width + column) * dimensions;
      for (let dimension = 0; dimension < dimensions; dimension += 1)
        vector[dimension] = (vector[dimension] ?? 0) + (hidden[offset + dimension] ?? 0);
    }
    const norm = Math.hypot(...vector);
    if (!(norm > 0)) throw new Error("The search model returned an empty vector.");
    return vector.map((value) => value / norm);
  });
}

try {
  if (!process.connected) throw new Error("The search worker must be started by Movo.");
  const [, , modelPath, tokenizerPath, tokenizerConfigPath, ...unexpected] = process.argv;
  if (!modelPath || !tokenizerPath || !tokenizerConfigPath || unexpected.length > 0)
    throw new Error("Missing search worker arguments.");
  const model = await load(modelPath, tokenizerPath, tokenizerConfigPath);
  const respond = async ({ id, texts }: typeof EncodeRequest.Type) => {
    try {
      send({ id, vectors: await encode(model, texts) });
    } catch (cause) {
      send({ id, error: errorMessage(cause) });
    }
  };
  let queue = Promise.resolve();
  process.on("message", (message) => {
    const request = Schema.decodeUnknownSync(EncodeRequest)(message);
    queue = queue.then(() => respond(request));
  });
  send({ ready: true });
} catch (cause) {
  send({ ready: false, error: errorMessage(cause) });
  process.off("disconnect", ownerDisconnected);
  process.disconnect?.();
  process.exitCode = 1;
}
