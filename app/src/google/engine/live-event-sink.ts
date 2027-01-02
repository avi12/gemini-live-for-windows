import { type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";

/** What someone said, as an engine's transcript event carries it. */
export type TranscriptCaption = Omit<Extract<LiveEvent, { kind: typeof LiveEventKind.TRANSCRIPT }>, "kind">;

export interface LiveEventSink {
  emit(event: LiveEvent): void;
  status(text: string): void;
  transcript(caption: TranscriptCaption): void;
}

export function createLiveEventSink(emit: (event: LiveEvent) => void) {
  return {
    emit,
    status(text) {
      emit({
        kind: LiveEventKind.STATUS,
        status: text
      });
    },
    transcript(caption) {
      emit({
        ...caption,
        kind: LiveEventKind.TRANSCRIPT
      });
    }
  } satisfies LiveEventSink;
}
