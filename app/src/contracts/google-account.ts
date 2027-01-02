import type { GoogleAccount } from "@gemini-live/protocol/view";

/** Who is shown as signed in when Google did not say: the account is there to use and to leave. */
export const UNNAMED_ACCOUNT: GoogleAccount = {
  name: "Google account",
  pictureUri: null
};
