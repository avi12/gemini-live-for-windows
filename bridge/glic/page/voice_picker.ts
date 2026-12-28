// Gemini's own "Choose a voice" picker, driven for the app's voice card. Google sends the voices and
// their sample clips to the picker alone, so it stays the one place they are read, heard and saved:
// moving its carousel plays a voice's sample, and its Start button keeps the voice on the account.

/** How long the picker may take to show or to leave. */
const PICKER_WAIT_MS = 5000;

/** How long the carousel must hold still before the voice it shows is taken as the one in use. */
const SETTLE_MS = 1000;

/** The picker's controls, by the labels and test ids Glic gives them. */
enum Selector {
  PICKER = "voice-selector",
  NAME = 'voice-selector [data-test-id="voice-name"]',
  DESCRIPTION = '[data-test-id="voice-description"]',
  PREVIOUS = 'voice-selector [aria-label="Select previous voice"]',
  NEXT = 'voice-selector [aria-label="Select next voice"]',
  CONFIRM = 'voice-selector [aria-label="Start"]',
  MORE_OPTIONS = '[aria-label="More options"]',
  BACK = '[aria-label="Go back"]',
  MENU_ITEM = '[role^="menuitem"]'
}

const PICKER_MENU_ITEM = "Select voice";

// The picker's steps run one at a time: a Confirm pressed while a preview was still moving the carousel
// would otherwise move it at the same moment
let pickerQueue: Promise<unknown> = Promise.resolve();
// Ends the wait for the sample now playing, when a later step supersedes it
let stopSampleWait: (() => void) | undefined;

function inTurn<T>(task: () => Promise<T>) {
  const run = pickerQueue.then(task);
  pickerQueue = run.catch(() => undefined);
  return run;
}

function supersedeSample() {
  stopSampleWait?.();
  stopSampleWait = undefined;
}

export function isVoicePickerOpen() {
  return document.querySelector(Selector.PICKER) !== null;
}

function click(selector: string) {
  document.querySelector<HTMLElement>(selector)?.click();
}

/** Waits for the page to reach a state; whether it did in time. */
function until({ isReached, waitMs = PICKER_WAIT_MS }: { isReached: () => boolean; waitMs?: number }) {
  return new Promise<boolean>(resolve => {
    const observer = new MutationObserver(check);
    const deadline = setTimeout(() => finish(false), waitMs);
    function finish(isDone: boolean) {
      observer.disconnect();
      clearTimeout(deadline);
      resolve(isDone);
    }

    function check() {
      if (isReached()) {
        finish(true);
      }
    }

    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true
    });
    check();
  });
}

function menuItem() {
  // The page keeps hidden copies of menus it showed before
  return [...document.querySelectorAll<HTMLElement>(Selector.MENU_ITEM)].find(
    item => item.textContent?.trim() === PICKER_MENU_ITEM && item.getClientRects().length > 0
  );
}

/** The menu choices on screen, for saying why the voice choice is missing. */
function shownMenuItems() {
  return [...document.querySelectorAll<HTMLElement>(Selector.MENU_ITEM)]
    .filter(item => item.getClientRects().length > 0)
    .map(item => item.textContent?.trim())
    .join(", ");
}

function names() {
  return [...document.querySelectorAll(Selector.NAME)];
}

function currentIndex() {
  return names().findIndex(name => name.parentElement?.getAttribute("aria-hidden") === "false");
}

async function open() {
  if (!isVoicePickerOpen()) {
    // Already showing, another click would put the menu away
    if (!menuItem()) {
      click(Selector.MORE_OPTIONS);
    }

    if (!(await until({ isReached: () => menuItem() !== undefined }))) {
      throw new Error(`Gemini's menu has no voice choice (it offers: ${shownMenuItems() || "nothing"})`);
    }

    menuItem()?.click();
  }

  if (!(await until({ isReached: () => names().length > 0 }))) {
    throw new Error("Gemini's voices didn't load");
  }
}

/** Moves the carousel one voice along. */
async function step(control: Selector.NEXT | Selector.PREVIOUS) {
  const index = currentIndex();
  click(control);

  if (!(await until({ isReached: () => currentIndex() !== index }))) {
    throw new Error("Gemini's voice picker stopped responding");
  }
}

/** Where a voice sits in the carousel. */
async function indexOf(voice: string) {
  await open();
  const target = names().findIndex(name => name.textContent?.trim() === voice);
  if (target < 0) {
    throw new Error(`Gemini has no voice ${voice}`);
  }

  return target;
}

/**
 * Moves the carousel to a voice, which plays its sample; the samples of the voices passed on the way
 * are cut short by the next step, so only what the last step sets off is the voice's own.
 */
async function moveTo({ voice, beforeLastStep }: { voice: string; beforeLastStep?: () => void }) {
  const target = await indexOf(voice);
  for (let index = currentIndex(); index !== target; index = currentIndex()) {
    const isLastStep = Math.abs(target - index) === 1;
    if (isLastStep) {
      beforeLastStep?.();
    }

    await step(index < target ? Selector.NEXT : Selector.PREVIOUS);
  }
}

/** The voice the picker comes to rest on: it can show another before moving to the one in use. */
async function restingIndex() {
  let index = currentIndex();
  function hasMoved() {
    return currentIndex() !== index;
  }

  while (
    await until({
      isReached: hasMoved,
      waitMs: SETTLE_MS
    })
  ) {
    index = currentIndex();
  }

  return index;
}

/** Every voice on offer, and the one in use. */
export function listVoices(report: (text: string) => void) {
  return inTurn(async () => {
    await open();
    const openedAt = currentIndex();
    const restedAt = await restingIndex();
    report(`voices: the picker opened at ${openedAt}, rested at ${restedAt}`);
    const voices = names().map(name => ({
      name: name.textContent?.trim() ?? "",
      description: name.parentElement?.querySelector(Selector.DESCRIPTION)?.textContent?.trim() ?? ""
    }));
    return {
      voices,
      current: voices[restedAt]?.name ?? null
    };
  });
}

/**
 * Plays a voice's sample; answers once it has played out, as the page's playback tells. The carousel
 * plays a sample as it arrives at a voice, so for the voice it already shows it steps aside and comes
 * straight back.
 */
export async function previewVoice({
  voice,
  nextPlayedOut,
  onLastStep
}: {
  voice: string;
  nextPlayedOut: () => Promise<void>;
  // Told just before the step that plays the voice's own sample
  onLastStep: () => void;
}) {
  supersedeSample();
  const superseded = new Promise<void>(resolve => {
    stopSampleWait = resolve;
  });
  let playedOut: Promise<void> | undefined;
  await inTurn(async () => {
    const target = await indexOf(voice);
    const isShown = currentIndex() === target;
    if (isShown) {
      const isLast = target === names().length - 1;
      await step(isLast ? Selector.PREVIOUS : Selector.NEXT);
    }

    await moveTo({
      voice,
      beforeLastStep() {
        playedOut = nextPlayedOut();
        onLastStep();
      }
    });
  });
  // Outside the turn: Confirm waits for the carousel, never for the sample to fall silent
  await Promise.race([playedOut ?? Promise.resolve(), superseded]);
}

async function leavePicker() {
  if (!isVoicePickerOpen()) {
    return;
  }

  click(Selector.BACK);
  await until({ isReached: () => !isVoicePickerOpen() });
}

/** Leaves the picker without changing the voice; a sample still playing stops. */
export function closeVoices() {
  supersedeSample();
  return inTurn(leavePicker);
}

export function useVoice(voice: string) {
  supersedeSample();
  return inTurn(async () => {
    await moveTo({ voice });
    click(Selector.CONFIRM);

    if (!(await until({ isReached: () => !isVoicePickerOpen() }))) {
      await leavePicker();
    }
  });
}
