import type { GoogleAccount } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";

// Google's own list of the accounts signed in on this browser profile: a page of JSON text
export const ACCOUNT_LIST_URL = "https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard";

const ACCOUNT_ROW_TAG = "gaia.l.a";
const NAME_INDEX = 2;
const PICTURE_INDEX = 4;
const DEFAULT_FLAG_INDEX = 5;
const DEFAULT_FLAG = 1;
const ROWS_INDEX = 2;

const textSchema = z.string();
const pictureSchema = z.url();

function isRow(item: unknown): item is unknown[] {
  return Array.isArray(item) && item[0] === ACCOUNT_ROW_TAG;
}

function accountOf(row: unknown[]) {
  const name = textSchema.safeParse(row[NAME_INDEX]);
  if (!name.success || name.data.length === 0) {
    return undefined;
  }

  const picture = pictureSchema.safeParse(row[PICTURE_INDEX]);
  return {
    name: name.data,
    pictureUri: picture.success ? picture.data : null
  } satisfies GoogleAccount;
}

// The account the sign-in just made (the profile's default one) from the list page's text; null when the
// text is not the list or holds no account
export function parseAccountList(text: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  const rows = Array.isArray(parsed) ? parsed[ROWS_INDEX] : undefined;
  if (!Array.isArray(rows)) {
    return null;
  }

  const accounts = rows.filter(isRow);
  const chosen = accounts.find(row => row[DEFAULT_FLAG_INDEX] === DEFAULT_FLAG) ?? accounts[0];
  return chosen ? (accountOf(chosen) ?? null) : null;
}
