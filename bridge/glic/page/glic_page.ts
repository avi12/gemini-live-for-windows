// Glic's page as the bridge reads and presses it: every label and phrase we match on, and the
// helpers that find them.
import type { Installation } from "@/shared/installation";
import { labelAndText } from "@/shared/text";

/** Fragments of Glic's button aria-labels. */
export enum Button {
  ADD_EVENT = "Add event",
  ADD_EVENT_TITLE_CASE = "Add Event",
  CONFIRM = "Confirm",
  CONFIRMS_ACTIONS = "Button that confirms actions",
  COPY = "Copy",
  CREATE = "Create",
  DELETE = "Delete",
  END = "End",
  GO_BACK = "Go back",
  GO_LIVE = "Go Live",
  GOOD_RESPONSE = "Good response",
  NO_THANKS = "No, thanks",
  // How Glic spelled it before
  NO_THANKS_UNPUNCTUATED = "No thanks",
  OKAY = "OK",
  PAUSE_LIVE = "Pause Live mode",
  REGENERATE = "Regenerate",
  REMOVE = "Remove",
  SAVE = "Save",
  SEND = "Send",
  SEND_MESSAGE = "Send message",
  SKIP = "Skip",
  START_LIVE = "Start Live mode",
  STOP_RESPONSE = "Stop response",
  SUBMIT = "Submit",
  TEXT_MODE = "Switch to text mode",
  TRY_AGAIN = "Try again",
  TURN_ON_CAPTIONS = "Turn on live captions",
  UPDATE = "Update"
}

/** Either one shows while Live is paused; clicking it resumes. */
export const RESUME_BUTTONS = [Button.START_LIVE, Button.GO_LIVE];

/** Phrases in Glic's visible text. */
export enum Phrase {
  MIC_CONSENT = "Live will use your microphone",
  UNAVAILABLE = "isn't available right now",
  WENT_WRONG = "Something went wrong"
}

const SIGN_IN_PATTERN = /\bSign in\b/;
const SIGN_IN_HOST = "accounts.google.com";

function pageText() {
  return document.body?.innerText || "";
}

export function pageSays(phrase: Phrase) {
  return pageText().includes(phrase);
}

/**
 * Whether a label contains the fragment, or is the fragment in other capitals: Google went from
 * "Pause live mode" to "Pause Live mode". Ignoring case in part of a label would match too much
 * ("OK" in "Book").
 */
function matchesLabel({ label, fragment }: { label: string; fragment: Button }) {
  return label.includes(fragment) || label.toLowerCase() === fragment.toLowerCase();
}

/** Finds the first button whose aria-label matches one of the fragments, trying them in order. */
export function findButton(...fragments: Button[]) {
  const buttons = [...document.querySelectorAll("button")];
  for (const fragment of fragments) {
    const match = buttons.find(button =>
      matchesLabel({
        label: button.getAttribute("aria-label") || "",
        fragment
      })
    );
    if (match) {
      return match;
    }
  }
  return null;
}

/** Like {@link findButton}, but matching the visible text too, for buttons Glic leaves unlabelled. */
export function findButtonByText(fragment: Button) {
  return [...document.querySelectorAll("button")].find(button => labelAndText(button).includes(fragment));
}

/** Clicks the first button {@link findButton} finds; whether one was clicked. */
export function clickButton(...fragments: Button[]) {
  const button = findButton(...fragments);
  if (!button) {
    return false;
  }

  button.click();
  return true;
}

export function isSignedOut() {
  return location.hostname === SIGN_IN_HOST || (SIGN_IN_PATTERN.test(pageText()) && !findButton(Button.GO_LIVE));
}

/** Never lets Glic see its hidden WebView as hidden, or it pauses Live. */
export function keepPageVisible(installation: Installation) {
  try {
    installation.define({
      target: document,
      key: "visibilityState",
      descriptor: {
        configurable: true,
        get: () => "visible"
      }
    });
    installation.define({
      target: document,
      key: "hidden",
      descriptor: {
        configurable: true,
        get: () => false
      }
    });
    installation.listen<Event>({
      target: document,
      type: "visibilitychange",
      listener: event => event.stopImmediatePropagation(),
      options: true
    });
  } catch {
    // Best effort: a page that froze these keeps its own visibility.
  }
}
