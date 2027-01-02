import type { CaptureScheduler } from "./capture-schema.ts";

export const timerScheduler: CaptureScheduler = {
  repeat({ intervalMilliseconds, run }) {
    let deadline = performance.now() + intervalMilliseconds;
    let timer: NodeJS.Timeout | undefined;

    function arm() {
      timer = setTimeout(fire, Math.max(0, Math.floor(deadline - performance.now())));
    }

    // The next one is set before the work is done: work may stop the timer it runs on (the display was
    // unplugged), and can only stop what is already there
    function fire() {
      deadline = Math.max(deadline + intervalMilliseconds, performance.now());
      arm();
      run();
    }

    arm();
    return () => clearTimeout(timer);
  }
};
