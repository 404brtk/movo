import { open, type FileHandle } from "node:fs/promises";

const sampleBytes = Float32Array.BYTES_PER_ELEMENT;
const maxEngineSamples = 2 ** 31 - 1;
const readChunkBytes = 16 * 1024 * 1024;
export const preparedSampleRate = 16000;
export const soundFrameMs = 10;
const frameSamples = (preparedSampleRate * soundFrameMs) / 1000;

export function assertPreparedAudioSize(bytes: number) {
  if (bytes === 0 || bytes % sampleBytes !== 0)
    throw new Error("Prepared audio is empty or incomplete.");
  if (bytes / sampleBytes > maxEngineSamples)
    throw new Error("The recording is longer than the transcription engine supports (37 hours).");
}

async function withPreparedAudio<A>(
  path: string,
  read: (file: FileHandle, size: number) => Promise<A>,
) {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    assertPreparedAudioSize(size);
    return await read(file, size);
  } finally {
    await file.close();
  }
}

async function fill(target: Buffer, file: FileHandle, position: number) {
  for (let offset = 0; offset < target.length;) {
    const { bytesRead } = await file.read(
      target,
      offset,
      Math.min(readChunkBytes, target.length - offset),
      position + offset,
    );
    if (bytesRead === 0) throw new Error("Prepared audio is empty or incomplete.");
    offset += bytesRead;
  }
}

export const readPreparedAudio = (path: string) =>
  withPreparedAudio(path, async (file, size) => {
    const pcm = Buffer.allocUnsafeSlow(size);
    await fill(pcm, file, 0);
    return pcm;
  });

export const readSoundLevels = (path: string) =>
  withPreparedAudio(path, async (file, size) => {
    const frameBytes = frameSamples * sampleBytes;
    const levels = new Float32Array(Math.ceil(size / frameBytes));
    const buffer = Buffer.allocUnsafeSlow(Math.min(size, 10_000 * frameBytes));
    let frame = 0;
    for (let position = 0; position < size; position += buffer.length) {
      const chunk = buffer.subarray(0, size - position);
      await fill(chunk, file, position);
      const samples = new Float32Array(chunk.buffer, 0, chunk.length / sampleBytes);
      for (let start = 0; start < samples.length; start += frameSamples) {
        const end = Math.min(start + frameSamples, samples.length);
        let energy = 0;
        for (let index = start; index < end; index++) energy += (samples[index] ?? 0) ** 2;
        levels[frame++] = energy / (end - start);
      }
    }
    return levels;
  });
