import { errorMessage } from "@/lib/error-message.ts";

// A swap gives the functions of an object already made their newest code, but not the variables that code
// asks for and the object was made without. So what was made once has to be made again, or it stays broken
// until the app restarts: on 2027-01-01 that took the Google sign-in with it, twice.

// One too old to say whether it is in use is too old to be used
function isHeld<Part>({ current, isInUse }: { current: Part; isInUse: (part: Part) => boolean }) {
  try {
    return isInUse(current);
  } catch {
    return false;
  }
}

/**
 * The part to go on with after a dev swap: one made by the newest code, or the one there is while it is
 * in use or cannot be made again (a file saved half way). Until the next save, `note` says why it cannot.
 */
export function newestOf<Part>({
  current,
  isInUse,
  make,
  note
}: {
  current: Part;
  isInUse: (part: Part) => boolean;
  make: () => Part;
  note: (message: string) => void;
}) {
  const isKept = isHeld({
    current,
    isInUse
  });
  if (isKept) {
    return current;
  }

  try {
    return make();
  } catch (error) {
    note(errorMessage(error));
    return current;
  }
}
