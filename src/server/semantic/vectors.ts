import { endianness } from "node:os";

export const vectorDimensions = 384;
const vectorByteLength = vectorDimensions * Float32Array.BYTES_PER_ELEMENT;

if (endianness() !== "LE")
  throw new Error("Search by meaning stores vectors in little-endian order only.");

export function vectorBytes(vector: Float32Array) {
  if (vector.length !== vectorDimensions)
    throw new Error(`Expected a vector of ${vectorDimensions} numbers, got ${vector.length}.`);
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function createSimilarity(query: Float32Array) {
  if (query.length !== vectorDimensions)
    throw new Error(`Expected a vector of ${vectorDimensions} numbers, got ${query.length}.`);
  const stored = new Float32Array(vectorDimensions);
  const storedBytes = new Uint8Array(stored.buffer);
  return (bytes: Uint8Array) => {
    if (bytes.byteLength !== vectorByteLength)
      throw new Error(
        `A stored vector has ${bytes.byteLength} bytes instead of ${vectorByteLength}.`,
      );
    storedBytes.set(bytes);
    let similarity = 0;
    for (let index = 0; index < vectorDimensions; index += 1)
      similarity += (query[index] ?? 0) * (stored[index] ?? 0);
    return similarity;
  };
}
