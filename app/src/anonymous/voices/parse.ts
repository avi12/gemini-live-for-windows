import { z } from "zod";

export interface PublicVoice {
  id: string;
  label: string;
  description: string;
}

// The module's own spelling of a voice; its lines may break after any comma
const LISTED_VOICE = /\{name:(?<id>"[^"]*"),\s*label:(?<label>"[^"]*"),\s*description:(?<description>"[^"]*")\}/gu;

export const publicVoiceSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1),
  // Gemini has no words for some
  description: z.string().trim()
});

function unquote(quoted: string) {
  try {
    return z.string().parse(JSON.parse(quoted));
  } catch {
    return "";
  }
}

/** The voices in the script's own words for them; empty when it names none. */
export function parsePublicVoices(text: string) {
  const entries = [...text.matchAll(LISTED_VOICE)].map(({ groups = {} }) => ({
    id: unquote(groups["id"] ?? ""),
    label: unquote(groups["label"] ?? ""),
    description: unquote(groups["description"] ?? "")
  }));
  const seen = new Set<string>();
  return entries.flatMap(entry => {
    const parsed = publicVoiceSchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.id)) {
      return [];
    }

    seen.add(parsed.data.id);
    return [parsed.data];
  });
}
