import type {
  ModelFileRole,
  ModelId,
  ModelRole,
  SpeakerModelId,
  TranscriptionModelId,
} from "../../shared/contracts/models.ts";
import { maxSpeakers } from "../../shared/contracts/transcriptions.ts";
import type { DownloadSource } from "../files/download.ts";

export interface ModelFile extends DownloadSource {
  title: string;
  repository: string;
  revision: string;
  filename: string;
  ggufArchitecture?: string;
}

export type ModelPaths = Partial<Record<ModelFileRole, string>>;

export interface ModelDefinition {
  id: ModelId;
  role: ModelRole;
  name: string;
  description: string;
  sourceUrl: string;
  license: string;
  languages: string[];
  maxSpeakers?: number;
  files: Readonly<Partial<Record<ModelFileRole, ModelFile>>>;
}

interface TranscriptionModelDefinition extends ModelDefinition {
  id: TranscriptionModelId;
  role: "transcription";
}

interface SpeakerModelDefinition extends ModelDefinition {
  id: SpeakerModelId;
  role: "speakers";
  maxSpeakers: number;
}

const huggingFaceFile = (file: Omit<ModelFile, "url">): ModelFile => ({
  ...file,
  url: `https://huggingface.co/${file.repository}/resolve/${file.revision}/${file.filename}`,
});

const huggingFaceTree = (file: Pick<ModelFile, "repository" | "revision">) =>
  `https://huggingface.co/${file.repository}/tree/${file.revision}`;

const parakeetFile = huggingFaceFile({
  title: "Parakeet Ultra Q8_0",
  repository: "handy-computer/parakeet-ultra-gguf",
  revision: "39eeb55181f0d354fd934f06e92fd8d5037fed8e",
  filename: "parakeet-ultra-Q8_0.gguf",
  bytes: 740363168,
  sha256: "007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59",
  ggufArchitecture: "parakeet",
});

export const parakeetModel = {
  id: "parakeet-ultra-q8",
  role: "transcription",
  name: "Parakeet Ultra",
  description: "Fast, 25 European languages",
  sourceUrl: huggingFaceTree(parakeetFile),
  files: { transcription: parakeetFile },
  license: "CC BY 4.0",
  languages: [
    "en",
    "de",
    "fr",
    "es",
    "it",
    "pt",
    "ru",
    "uk",
    "hr",
    "sl",
    "lv",
    "lt",
    "et",
    "fi",
    "sv",
    "da",
    "nl",
    "pl",
    "cs",
    "sk",
    "hu",
    "ro",
    "bg",
    "el",
    "mt",
  ],
} satisfies TranscriptionModelDefinition;

const cohereLanguages = ["en", "fr", "de", "it", "es", "pt", "el", "nl", "pl", "ko", "vi", "ar"];

const cohereFile = huggingFaceFile({
  title: "Cohere Transcribe 2 Q8_0",
  repository: "handy-computer/cohere-transcribe-2.0-gguf",
  revision: "c5ee570b152bafdede71a08da15a10526d889209",
  filename: "cohere-transcribe-2.0-Q8_0.gguf",
  bytes: 2352361856,
  sha256: "5541edf296d1c2eac72aa299d653ad750dc1161c8986e1a3df560c3f1507d9ca",
  ggufArchitecture: "cohere_v2",
});

const cohereModel = {
  id: "cohere-transcribe-2-q8",
  role: "transcription",
  name: "Cohere Transcribe 2",
  description: "Most accurate, slower, 12 languages",
  sourceUrl: huggingFaceTree(cohereFile),
  files: { transcription: cohereFile },
  license: "Apache 2.0",
  languages: cohereLanguages,
} satisfies TranscriptionModelDefinition;

const cohereNanoFile = huggingFaceFile({
  title: "Cohere Transcribe 2 Nano Q8_0",
  repository: "handy-computer/cohere-transcribe-2.0-nano-gguf",
  revision: "e964315c3683c5c767418452ccce0819f455ac11",
  filename: "cohere-transcribe-2.0-nano-Q8_0.gguf",
  bytes: 527797280,
  sha256: "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
  ggufArchitecture: "cohere_v2",
});

const cohereNanoModel = {
  id: "cohere-transcribe-2-nano-q8",
  role: "transcription",
  name: "Cohere Transcribe 2 Nano",
  description: "Smallest, 12 languages",
  sourceUrl: huggingFaceTree(cohereNanoFile),
  files: { transcription: cohereNanoFile },
  license: "Apache 2.0",
  languages: cohereLanguages,
} satisfies TranscriptionModelDefinition;

const nemotronFile = huggingFaceFile({
  title: "Nemotron 3 Diarization Q8_0",
  repository: "handy-computer/Nemotron-3-Diarization-gguf",
  revision: "dfb4385f5adcd8a108821404b787dbf3835b4590",
  filename: "Nemotron-3-Diarization-Q8_0.gguf",
  bytes: 108664384,
  sha256: "8bb6dbb3de10c94f2b413e83e0219f6a7c4a86e3a9be3074e2b46e17b9770028",
  ggufArchitecture: "nemotron3_diar",
});

const nemotronModel = {
  id: "nemotron-3-diarization-q8",
  role: "speakers",
  name: "Nemotron",
  description: "GPU or CPU",
  sourceUrl: huggingFaceTree(nemotronFile),
  files: { diarization: nemotronFile },
  license: "OpenMDW 1.1",
  languages: ["en"],
  maxSpeakers: 8,
} satisfies SpeakerModelDefinition;

export const pyannoteModel = {
  id: "pyannote-campplus",
  role: "speakers",
  name: "Pyannote",
  description: "CPU only",
  sourceUrl: "https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/models.html",
  files: {
    segmentation: huggingFaceFile({
      title: "Pyannote segmentation 3.0",
      repository: "csukuangfj/sherpa-onnx-pyannote-segmentation-3-0",
      revision: "9403a6902bb58e3d5ae8c7e77c3422de279db2e0",
      filename: "model.onnx",
      bytes: 5992913,
      sha256: "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079",
    }),
    embedding: huggingFaceFile({
      title: "3D-Speaker CAM++ zh_en advanced",
      repository: "csukuangfj/speaker-embedding-models",
      revision: "7829dca2f727a909e19d85983779c16db91a8f98",
      filename: "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
      bytes: 28281165,
      sha256: "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
    }),
  },
  license: "MIT and Apache 2.0",
  languages: ["en"],
  maxSpeakers,
} satisfies SpeakerModelDefinition;

const gemmaFile = (file: Pick<ModelFile, "title" | "filename" | "bytes" | "sha256">) =>
  huggingFaceFile({
    ...file,
    repository: "onnx-community/embeddinggemma-300m-ONNX",
    revision: "5090578d9565bb06545b4552f76e6bc2c93e4a66",
  });

export const searchModel = {
  id: "embeddinggemma-300m-q4",
  role: "search",
  name: "EmbeddingGemma",
  description: "Finds the same idea in other words or languages",
  sourceUrl:
    "https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX/tree/5090578d9565bb06545b4552f76e6bc2c93e4a66",
  files: {
    search: gemmaFile({
      title: "EmbeddingGemma 300M Q4",
      filename: "onnx/model_q4.onnx",
      bytes: 519322,
      sha256: "ad1dfee81a70f7944b9b9d1cc6e48075b832881cf33fab2f2b248be78f3f0043",
    }),
    searchData: gemmaFile({
      title: "EmbeddingGemma 300M Q4 weights",
      filename: "onnx/model_q4.onnx_data",
      bytes: 196725760,
      sha256: "599962c3143b040de2dd05e5975be3e9091dd067cacc6a8f7186e3203bab9e02",
    }),
    tokenizer: gemmaFile({
      title: "Tokenizer",
      filename: "tokenizer.json",
      bytes: 20323312,
      sha256: "4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47",
    }),
    tokenizerConfig: gemmaFile({
      title: "Tokenizer settings",
      filename: "tokenizer_config.json",
      bytes: 1156830,
      sha256: "3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a",
    }),
  },
  license: "Gemma Terms of Use",
  languages: [],
} satisfies ModelDefinition;

export const modelCatalog: readonly ModelDefinition[] = [
  parakeetModel,
  cohereModel,
  cohereNanoModel,
  nemotronModel,
  pyannoteModel,
  searchModel,
];
