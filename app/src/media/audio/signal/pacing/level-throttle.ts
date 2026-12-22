// Keeps the loudest RMS seen since the last report and releases it at most once per interval, so the
// glow is not flooded: it follows the loudest moment, and that moment is never lost between reports.
export function createLevelThrottle({
  intervalMilliseconds,
  now
}: {
  intervalMilliseconds: number;
  now: () => number;
}) {
  let heldRms = 0;
  let lastReportAt = Number.NEGATIVE_INFINITY;

  function offer(rms: number) {
    heldRms = Math.max(heldRms, rms);
    const current = now();
    const isValueBelowIntervalMilliseconds = current - lastReportAt < intervalMilliseconds;
    if (isValueBelowIntervalMilliseconds) {
      return undefined;
    }

    const report = heldRms;
    heldRms = 0;
    lastReportAt = current;
    return report;
  }

  return { offer };
}
