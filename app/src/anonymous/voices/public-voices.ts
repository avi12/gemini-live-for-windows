import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { requireUsable } from "@/anonymous/session/http.ts";
import { readPageOverHttps } from "@/anonymous/session/page-reader.ts";
import type { PageReader } from "@/anonymous/session/page-reader.ts";
import { cachePathIn } from "@/anonymous/voices/cache.ts";
import { fetchAndSaveVoices } from "@/anonymous/voices/cached-voices.ts";
import { readModuleOverHttps } from "@/anonymous/voices/module-reader.ts";
import type { ModuleReader } from "@/anonymous/voices/module-reader.ts";
import { parsePublicVoices } from "@/anonymous/voices/parse.ts";

/** The first script the page names: the shared bundle, whose address gives any other module. */
const FIRST_SCRIPT = /<script[^>]*\bsrc="(?<address>[^"]+\/m=_b\b[^"]*)"/u;
const FIRST_MODULE = "/m=_b";
// The module of Gemini Live's own page, where the list is
const LIVE_MODULE = "/m=hhkX1d";
// With its dependencies a module is eight times the size
const WITH_DEPENDENCIES = "/d=1/";
const ALONE = "/d=0/";

export interface PublicVoicesDeps {
  /** The app's data folder (%LOCALAPPDATA%\GeminiLive) */
  dataDir: string;
  readPage?: PageReader;
  readModule?: ModuleReader;
}

function moduleAddress(html: string) {
  const address = FIRST_SCRIPT.exec(html)?.groups?.["address"];
  return address?.replaceAll("&amp;", "&").replace(WITH_DEPENDENCIES, ALONE).replace(FIRST_MODULE, LIVE_MODULE);
}

async function fetchVoices({ readPage, readModule }: Required<Pick<PublicVoicesDeps, "readPage" | "readModule">>) {
  const html = await requireUsable({
    response: await readPage()
  }).text();
  const address = moduleAddress(html);
  if (!address) {
    throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, "the page names no script");
  }

  return parsePublicVoices(
    await requireUsable({
      response: await readModule(address)
    }).text()
  );
}

/** The voices Gemini's signed-out page lists. */
export function loadPublicVoices({
  dataDir,
  readPage = readPageOverHttps,
  readModule = readModuleOverHttps
}: PublicVoicesDeps) {
  return fetchAndSaveVoices({
    filePath: cachePathIn(dataDir),
    fetchVoices: () =>
      fetchVoices({
        readPage,
        readModule
      })
  });
}
