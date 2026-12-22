const MIN_RMS = 0;
const MAX_RMS = 1;

function clampRms(rms: number) {
  return Math.min(MAX_RMS, Math.max(MIN_RMS, rms));
}

// A muted mic reads silent even though the capture still hears the room
export function micLevel({ rms, isMuted }: { rms: number; isMuted: boolean }) {
  return isMuted ? MIN_RMS : clampRms(rms);
}

export function speakerLevel(rms: number) {
  return clampRms(rms);
}
