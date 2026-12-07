import { readFile } from "node:fs/promises";

import type { z } from "@gemini-live/protocol/zod";

/** The text's JSON, or undefined when it is not JSON; the caller checks the shape */
export function parseJson(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

/** A JSON file's content; undefined when it cannot be read or does not fit the schema */
export async function readJsonFile<Schema extends z.ZodType>({
  filePath,
  schema
}: {
  filePath: string;
  schema: Schema;
}) {
  try {
    return schema.safeParse(parseJson(await readFile(filePath, "utf8"))).data;
  } catch {
    return undefined;
  }
}
