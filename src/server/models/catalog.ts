import type { ModelId, ModelRole, SpeakerModelId } from "../../shared/contracts/models.ts";
import { maxSpeakers } from "../../shared/contracts/transcriptions.ts";
import type { DownloadSource } from "../files/download.ts";

export interface ModelFile extends DownloadSource {
  title: string;
  repository: string;
  revision: string;
  filename: string;
  ggufArchitecture?: string;
}

type ModelFileRole =
  | "transcription"
  | "diarization"
  | "segmentation"
  | "embedding"
  | "search"
  | "searchData"
  | "tokenizer"
  | "tokenizerConfig";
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

interface SpeakerModelDefinition extends ModelDefinition {
  id: SpeakerModelId;
  role: "speakers";
  maxSpeakers: number;
}

const huggingFaceFile = (file: Omit<ModelFile, "url">): ModelFile => ({
  ...file,
  url: `https://huggingface.co/${file.repository}/resolve/${file.revision}/${file.filename}`,
});

const parakeetFile = huggingFaceFile({
  title: "Parakeet Ultra Q8_0",
  repository: "handy-computer/parakeet-ultra-gguf",
  revision: "39eeb55181f0d354fd934f06e92fd8d5037fed8e",
  filename: "parakeet-ultra-Q8_0.gguf",
  bytes: 740363168,
  sha256: "007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59",
  ggufArchitecture: "parakeet",
});

export const transcriptionModel = {
  id: "parakeet-ultra-q8",
  role: "transcription",
  name: "Parakeet Ultra",
  description: "25 European languages, including Polish and English",
  sourceUrl: `https://huggingface.co/${parakeetFile.repository}/tree/${parakeetFile.revision}`,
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
} satisfies ModelDefinition;

const sortformerFile = huggingFaceFile({
  title: "Streaming Sortformer 4spk v2.1 Q8_0",
  repository: "handy-computer/diar_streaming_sortformer_4spk-v2.1-gguf",
  revision: "60ebab3ef7cae9869be0abcde13360347e96ba03",
  filename: "diar_streaming_sortformer_4spk-v2.1-Q8_0.gguf",
  bytes: 139310336,
  sha256: "a5dacdc650790266c7a362e54e6bf51952015487edaa606c4e11632bc32442a9",
  ggufArchitecture: "sortformer",
});

export const sortformerModel = {
  id: "sortformer-4spk-q8",
  role: "speakers",
  name: "Sortformer",
  description: "GPU or CPU",
  sourceUrl: `https://huggingface.co/${sortformerFile.repository}/tree/${sortformerFile.revision}`,
  files: { diarization: sortformerFile },
  license: "NVIDIA Open Model License",
  languages: ["en"],
  maxSpeakers: 4,
} satisfies SpeakerModelDefinition;

export const pyannoteModel = {
  id: "pyannote-wespeaker",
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
      title: "WeSpeaker ResNet34-LM",
      repository: "csukuangfj/speaker-embedding-models",
      revision: "a8055d6daef723a6a4ecf4de233708575bf4994f",
      filename: "wespeaker_en_voxceleb_resnet34_LM.onnx",
      bytes: 26530550,
      sha256: "e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012",
    }),
  },
  license: "MIT and CC BY 4.0",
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
  description: "Finds what was said by meaning in over 100 languages",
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

export const speakerModels = [sortformerModel, pyannoteModel];
export const modelCatalog = [transcriptionModel, ...speakerModels, searchModel];
