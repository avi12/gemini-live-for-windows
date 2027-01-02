import fileSystem from "node:fs/promises";
import path from "node:path";

import { Tone } from "@/contracts/tone.ts";
import { writeFileAtomic } from "@/lib/atomic-file.ts";

// Gemini Live's own tones, read from Google's static host as its web client does, and never shipped with
// the app. Undocumented: reverse-engineered from the scripts of gemini.google.com/glic
// (boq-gemini-web-uiserver, BardChatUi.en_US.tlZZnvZ56jI), captured 2027-01-02. The folder is the page's
// `p9hQne` setting; the files are the assets "start" and "stop" that its "[Live Chat] Play start audio" and
// "Play stop audio" play. A name belongs to one content for good (`Cache-Control: immutable`).
const ASSET_FOLDER = "https://gemini.gstatic.com/_/boq-gemini-web-uiserver/_/r/";
const ASSETS: Record<Tone, string> = {
  [Tone.LISTENING]: "LqTz4pj65mM.ogg",
  [Tone.STOPPED]: "2olEVb4jNGo.ogg"
};

const SOUNDS_FOLDER = "sounds";
const FETCH_TIMEOUT_MS = 10_000;
// What every Ogg file begins with (RFC 3533, section 6)
const OGG_MARK = "OggS";

async function isSaved(filePath: string) {
  try {
    await fileSystem.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** The tone's file on this computer, read from Google the first time it is needed. */
export async function toneFile({
  tone,
  dataDir,
  request = fetch
}: {
  tone: Tone;
  dataDir: string;
  request?: (url: string, init: RequestInit) => Promise<Response>;
}) {
  const filePath = path.join(dataDir, SOUNDS_FOLDER, ASSETS[tone]);
  if (await isSaved(filePath)) {
    return filePath;
  }

  const response = await request(`${ASSET_FOLDER}${ASSETS[tone]}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const content = Buffer.from(await response.arrayBuffer());
  const isOgg = content.toString("latin1", 0, OGG_MARK.length) === OGG_MARK;
  if (!isOgg) {
    throw new Error("Google answered with something else than a sound");
  }

  await writeFileAtomic({
    filePath,
    content
  });
  return filePath;
}
