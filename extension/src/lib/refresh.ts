// Keeps this browser's Google session fresh without ever opening a page.
//
// The browser is the only owner of the session. Google rotates the short-lived auth cookies while its
// pages run; with none open for hours, the app's copy goes stale. This asks Google's rotation endpoint
// for new ones with the browser's own cookies: the response sets them in the browser's jar, and the
// cookie change reaches the app through the normal push. Signed out, nothing happens here: the app
// asks the user to sign in.

const ROTATE_URL = "https://accounts.google.com/RotateCookies";

// The body Google's own pages send; the values are placeholders the endpoint doesn't check
const ROTATE_BODY = '[000,"-0000000000000000000"]';

// Google answers 429 to rotations in quick succession, and the app asks after every failed start
const ROTATE_COOLDOWN_MS = 60_000;

let lastRotationAt = 0;

/** Asks Google to rotate the session's cookies, unless it was just asked. */
export async function rotateGoogleSession() {
  if (Date.now() - lastRotationAt < ROTATE_COOLDOWN_MS) {
    return;
  }

  lastRotationAt = Date.now();

  try {
    const response = await fetch(ROTATE_URL, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json"
      },
      body: ROTATE_BODY
    });
    if (!response.ok) {
      console.warn(`Google refused to rotate the session: ${response.status}`);
    }
  } catch (error) {
    // Offline: the next alarm tries again
    console.warn("Could not rotate the Google session", error);
  }
}
