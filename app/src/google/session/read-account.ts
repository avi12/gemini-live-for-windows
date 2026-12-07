import type { GoogleAccount } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";

// Run in the Gemini page the sign-in lands on: its account button (every Google page has one, labelled
// "Google Account: <name> (<address>)" in the page's language) holds the name and the picture. Null
// until the page has drawn it.
export const READ_ACCOUNT_SCRIPT = `(() => {
  const button = document.querySelector('a[aria-label*="@"]');
  if (!button) return null;
  const picture = button.querySelector("img") ?? button;
  return { label: button.getAttribute("aria-label"), picture: picture.getAttribute("src") };
})()`;

const accountButtonSchema = z.object({
  label: z.string().nullable(),
  picture: z.string().nullable()
});

const pictureSchema = z.url();
const LABEL_SEPARATOR = ":";

// "Google Account: Avi Example\n(avi@example.com)" gives "Avi Example": what follows the colon, up to the
// address in brackets
function nameOfLabel(label: string) {
  const afterColon = label.includes(LABEL_SEPARATOR) ? label.slice(label.indexOf(LABEL_SEPARATOR) + 1) : label;
  const beforeAddress = afterColon.split("(")[0] ?? "";
  return beforeAddress.trim();
}

// The account the sign-in just made, from what the page's account button held (the script's result);
// null when the page had no such button or it named nobody
export function parseAccountButton(result: unknown) {
  const button = accountButtonSchema.safeParse(result);
  if (!button.success || button.data.label === null) {
    return null;
  }

  const name = nameOfLabel(button.data.label);
  if (name.length === 0) {
    return null;
  }

  const picture = pictureSchema.safeParse(button.data.picture);
  return {
    name,
    pictureUri: picture.success ? picture.data : null
  } satisfies GoogleAccount;
}
