import ask from "@/locales/en/ask.json";
import common from "@/locales/en/common.json";
import recording from "@/locales/en/recording.json";
import downloads from "@/locales/en/downloads.json";
import library from "@/locales/en/library.json";
import transcript from "@/locales/en/transcript.json";
import type { TranscriptFormat } from "../demo/reading";
export const messages = {
  title: "movo: turn recordings into text",
  description:
    "Transcribe audio and video on your computer. Search across recordings, see who said what and jump straight to the right moment. Free for Windows, macOS and Linux.",
  language: common.language,
  skip: "Skip to content",
  sections: "Sections",
  get: "Get movo",
  source: "View on GitHub",
  search: "Search",
  add: "Add",
  read: "Read",
  agents: "Agents",
  privacy: "Privacy",
  headline: "Turn recordings",
  ending: "into text.",
  pitch:
    "movo transcribes audio and video on your own computer, with names and times. Then search every word and jump to the second it was said.",
  hero: {
    scene:
      "A lighthouse at sea. Sentences from recordings hang in the fog, and the beam makes them readable.",
    suggestions: "Try another word",
    empty: "Type a word and the light turns to it.",
    trySearch: "Try it. Search the sentences in the fog.",
    placeholder: "Search what was said",
    initial: "fog signal",
    birds: "birds",
    letter: "letter",
    ship: "ship",
    jump: "Read it there",
    none: "Nobody says “{query}” here. Try birds, letter or ship.",
    hits: "{index} of {total}, {speaker} at {time}.",
  },
  libraryTitle: "Put in a file or a link.",
  libraryText:
    "Interviews, meetings, lectures, voice memos, podcast episodes. movo writes down who spoke and when.",
  demo: {
    library: common.library,
    ask: common.ask,
    settings: common.settings,
    play: common.play,
    pause: common.pause,
    summary: recording.summary,
    chapters: recording.chapters,
    original: recording.original,
    copyTranscript: transcript.copyTranscript,
    copiedTranscript: transcript.copied,
    copyError: transcript.copyError,
    exportTranscript: recording.exportTranscript,
    speakers: transcript.speakers,
    fromLink: downloads.fromLink,
    download: downloads.download,
    addLinks: downloads.addLinks,
    importFiles: library.importFiles,
    transcribed: library.transcribed,
    audio: library.audio,
    video: library.video,
    readTitle: "Read along while it plays.",
    readText:
      "Press a sentence and the recording jumps there. Or take the lamp and slide it down the page.",
    note: "A few passages from a longer recording, without sound.",
    previous: "Previous sentence",
    next: "Next sentence",
    position: "Position in the recording",
    language: "Transcript language",
    cat: "Pull the cat’s tail",
    askTitle: "Ask, and see who said it.",
    askText:
      "Every answer comes with the times it is based on. Press one and the recording slides off the shelf.",
    askNote:
      "Use your own API key, or a local model through Ollama, LM Studio, Jan or any OpenAI-compatible server. An online model receives your question and parts of the transcript.",
    questions: "Questions to try",
    father: "What did her father write down every night?",
    distance: "How far did the fog signal carry?",
    pier: "Which step on the pier is loose?",
    askPlaceholder: "Ask a follow-up…",
    send: "Send question",
  },
  agentTitle: "Let your agent do the typing.",
  agentText:
    "Claude Code, Codex, Antigravity and other agents can work in your library while movo runs. They search it, read transcripts, add links and fix names.",
  jobs: {
    label: "Jobs to try",
    tasks: [
      {
        q: "Collect every quote about the fog signal",
        log: [
          "Searched the library for “fog signal”",
          "Read The last lighthouse keeper",
          "Read Harbour master, second call",
        ],
        end: "Two quotes for your notes: Edda at 9:15 and Marit at 3:24.",
      },
      {
        q: "Save this video and transcribe it",
        log: ["Downloaded Walking the north pier", "Started the transcription"],
        end: "It is in your library, 18:24 long. Ines and Tom are talking.",
      },
      {
        q: "The harbour master is Marit, not Mary",
        log: [
          "Found the name in Harbour master, second call",
          "Corrected the transcript",
          "Renamed the speaker",
        ],
        end: "Done. Every line of hers now says Marit.",
      },
    ],
  },
  commands: {
    copy: "Copy",
    copied: "Copied",
    failed: "Copying is blocked. Select the text instead.",
    how: "Ways to run movo yourself",
    agent: "Agent",
    openLocal: "Then open",
    mcp: "It connects over MCP, on your own computer.",
    gpu: "For NVIDIA, use movo:cuda with --gpus all.",
  },
  localTitle: "Your recordings stay in the building.",
  localText:
    "Download the speech model once, 740 MB. After that movo transcribes without a connection. Try it and pull the plug.",
  power: {
    transcribing: transcript.transcribing,
    network: "Network connection",
    online: "Online",
    offline: "Offline",
    connected: "The cable is in.",
    disconnected: "Unplugged. The transcript keeps coming.",
    plug: "Network plug",
    night: "Night watch",
  },
  install: "Put movo on your computer.",
  open: "Install the app and open your first recording.",
  browser: "Or run it yourself and use it in your browser.",
  downloads: {
    windows:
      "Windows may say it “protected your PC”. Nothing’s wrong, movo just isn’t signed yet. Click More info, then Run anyway.",
    mac: "For Macs with Apple silicon. movo isn’t signed yet, so macOS blocks the first launch. Go to System Settings, Privacy & Security and click Open Anyway.",
    linux:
      "Your browser saves it as a plain file, so make it runnable first: chmod +x, or tick Allow executing in its Properties.",
    mobile: "movo installs on a computer, not on a phone or tablet.",
    version: "Version {version}, an early release.",
    downloadFor: "Download for {name}",
    gpu: "NVIDIA card? Use {image} with {flags}.",
  },
  reader: {
    speaker: "Speaker {number}",
    renameHint: "Rename someone and every line changes.",
    span: "{from} to {to}",
    grip: "Reading lamp, moves through the transcript",
    download: "Download {format}",
    formats: {
      TXT: transcript.plainText,
      SRT: transcript.subRip,
      VTT: transcript.webVtt,
    } satisfies Record<TranscriptFormat, string>,
  },
  rooms: {
    close: common.close,
    downloading: downloads.downloading,
    fromLinks: downloads.fromLinks,
    sampleLink:
      "This one is made up. In movo you paste links from YouTube, podcasts and other sites.",
    importing: "Importing",
    transcribing: "Transcribing",
    job: {
      downloading: "{title}: downloading",
      importing: "{title}: importing",
      transcribing: "{title}: transcribing",
      transcribed: "{title}: transcribed",
    },
    askText:
      "Every answer comes with the times it is based on. Press one and the recording slides off the shelf.",
    answers: [
      "Four things: wind, visibility, lamp and visitors {0}. The visitors were mostly birds that had hit the glass {1}.",
      "Eleven miles on a good night, says Marit, who ran the harbour {0}. The film about fog signals adds that you feel it in your chest first {1}.",
      "The third one. Ines warns Tom before they set out {0}. It has moved since the winter the harbour froze {1}.",
    ],
    noModel:
      "There is no model behind this page, only three prepared answers. In movo, the model you connect reads your own transcripts.",
    showLine: "Show the line at {time}",
    askRecordings: "Ask about your recordings",
    allRecordings: ask.allRecordings,
  },
  slogan: "Recordings in, text out. Open source, and it runs on your own computer.",
  readAlong: "Read along",
  getIt: "Get it",
  tower: "In the tower",
  project: "The project",
  releases: "Releases",
  issues: "Report a problem",
  desktop: "Desktop app",
  footer: "Footer",
};
export type Messages = typeof messages;
export type Locale = "en" | "pl";
