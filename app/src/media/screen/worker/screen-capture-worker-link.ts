import { errorMessage } from "@/lib/error-message.ts";
import { createMachine } from "@/lib/state/machine.ts";
import type { OcrLine, ReadLinesRequest } from "@/media/ocr/ocr-geometry.ts";
import type { EncodedFrame, GrabRequest, ScreenCapture } from "@/media/screen/screen-capture.ts";

import { LinkEventKind, LinkKind, step } from "./capture-link-state.ts";
import type { LinkEvent, LinkState } from "./capture-link-state.ts";
import { CaptureCommandKind, CaptureReplyKind, captureReplySchema } from "./screen-capture-protocol.ts";
import type { CaptureCommand, CaptureReply, GrabCommand, ReadLinesCommand } from "./screen-capture-protocol.ts";

// The parts of a node:worker_threads Worker the link uses, so tests can hand it a fake
export interface CaptureWorker {
  postMessage(command: CaptureCommand): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "exit", listener: (exitCode: number) => void): unknown;
  terminate?(): unknown;
}

// A grab or text read that takes longer than this is taken for a wedged worker
export const CAPTURE_TIMEOUT_MS = 15_000;

// A thread nobody asks anything for this long is let go. The app runs two, for frames and for text, which
// hold 120 to 190 MB once used, and after a conversation would hold it until the app quits
export const CAPTURE_REST_MS = 60_000;

type Answer = Exclude<CaptureReply, { kind: typeof CaptureReplyKind.FAILED }>;

// Every command that waits for an answer, before the link numbers it
type AskedCommand = Omit<GrabCommand, "id"> | Omit<ReadLinesCommand, "id">;

interface Pending {
  resolve(answer: Answer): void;
  reject: (error: Error) => void;
}

// A worker with what was asked of it, so its end fails its own requests and never the next worker's
interface CaptureThread {
  worker: CaptureWorker;
  pending: Map<number, Pending>;
  // Runs while nothing is asked of it
  restTimer?: NodeJS.Timeout;
}

function frameOf(answer: Answer) {
  if (answer.kind !== CaptureReplyKind.FRAME) {
    throw new Error(`The screen capture worker answered a grab with ${answer.kind}`);
  }

  return {
    jpeg: answer.jpeg,
    width: answer.width,
    height: answer.height
  } satisfies EncodedFrame;
}

function linesOf(answer: Answer) {
  if (answer.kind !== CaptureReplyKind.LINES) {
    throw new Error(`The screen capture worker answered a text read with ${answer.kind}`);
  }

  return answer.lines satisfies OcrLine[];
}

/** The worker ended under a request: the next request starts a new one, so the request can be asked again. */
class WorkerEndedError extends Error {}

function failAll({ pending, error }: { pending: CaptureThread["pending"]; error: Error }) {
  for (const { reject } of pending.values()) {
    reject(error);
  }

  pending.clear();
}

// Screen capture and OCR on a worker thread of their own: the GDI grab of a large display, the JPEG
// encode and the text recognition (Windows OCR, the LiteRT Hebrew model) take from a hundred
// milliseconds to seconds, which on the caller's thread freezes the pill. The caller only posts the
// request and awaits the answer. The thread starts at the first request, and again after a crash or a
// rest; the worker serialises the grabs itself. `dispose()` lets the worker finish its work and end.
export function createScreenCaptureWorker({
  spawn,
  log
}: {
  spawn: () => CaptureWorker;
  log: (message: string) => void;
}) {
  let nextId = 0;
  const machine = createMachine<LinkState<CaptureThread>, LinkEvent<CaptureThread>>({
    initial: {
      kind: LinkKind.IDLE
    },
    step,
    stayOf: state => (state.kind === LinkKind.RUNNING ? state.thread : state.kind),
    follow({ last, state, event }) {
      const hasLeft = last.kind === LinkKind.RUNNING && state !== last;
      if (!hasLeft) {
        return;
      }

      clearTimeout(last.thread.restTimer);

      // Let go while it runs: it finishes what it was asked for, and ends by itself
      const isLetGo = event.kind !== LinkEventKind.ENDED;
      if (isLetGo) {
        last.thread.worker.postMessage({ kind: CaptureCommandKind.DISPOSE });
      }
    }
  });

  function restUnlessAsked(thread: CaptureThread) {
    clearTimeout(thread.restTimer);
    const isAsked = thread.pending.size > 0;
    if (isAsked) {
      return;
    }

    thread.restTimer = setTimeout(
      () =>
        machine.send({
          kind: LinkEventKind.RESTED,
          thread
        }),
      CAPTURE_REST_MS
    );
    thread.restTimer.unref();
  }

  function receive({ thread, message }: { thread: CaptureThread; message: unknown }) {
    const { pending } = thread;
    const parsed = captureReplySchema.safeParse(message);
    if (!parsed.success) {
      log(`screen capture worker: unreadable reply: ${parsed.error.message}`);
      return;
    }

    const reply = parsed.data;
    const waiter = pending.get(reply.id);
    pending.delete(reply.id);
    restUnlessAsked(thread);

    if (reply.kind === CaptureReplyKind.FAILED) {
      waiter?.reject(new Error(reply.message));
      return;
    }

    waiter?.resolve(reply);
  }

  function start() {
    const thread: CaptureThread = {
      worker: spawn(),
      pending: new Map()
    };
    const { worker, pending } = thread;
    worker.on("message", message =>
      receive({
        thread,
        message
      })
    );
    worker.on("error", error => {
      log(`screen capture worker: ${errorMessage(error)}`);
    });
    worker.on("exit", exitCode => {
      machine.send({
        kind: LinkEventKind.ENDED,
        thread
      });
      failAll({
        pending,
        error: new WorkerEndedError(`The screen capture worker ended (exit code ${exitCode})`)
      });
    });
    machine.send({
      kind: LinkEventKind.STARTED,
      thread
    });
    return thread;
  }

  // A worker that never answers would leave the caller awaiting forever (the frame loop skips every
  // tick behind a grab that never ends, so the model sits on one frame). Fail what waits and start over.
  function recycle({ thread, id }: { thread: CaptureThread; id: number }) {
    log(`screen capture worker: request ${id} timed out after ${CAPTURE_TIMEOUT_MS} ms, restarting it`);
    machine.send({
      kind: LinkEventKind.ENDED,
      thread
    });
    failAll({
      pending: thread.pending,
      error: new Error(`The screen capture worker did not answer in ${CAPTURE_TIMEOUT_MS} ms`)
    });
    thread.worker.terminate?.();
  }

  function ask(command: AskedCommand) {
    const { state } = machine;
    if (state.kind === LinkKind.DISPOSED) {
      return Promise.reject(new Error("The screen capture is disposed"));
    }

    const thread = state.kind === LinkKind.RUNNING ? state.thread : start();
    clearTimeout(thread.restTimer);
    nextId += 1;
    const id = nextId;
    const answer = new Promise<Answer>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          recycle({
            thread,
            id
          }),
        CAPTURE_TIMEOUT_MS
      );
      thread.pending.set(id, {
        resolve(value) {
          clearTimeout(timer);
          resolve(value);
        },
        reject(error) {
          clearTimeout(timer);
          reject(error);
        }
      });
    });
    thread.worker.postMessage({
      ...command,
      id
    });
    return answer;
  }

  // A grab the worker ended under (in dev it restarts when a file it loaded is saved) is asked once
  // more of the next worker, so Gemini never misses a frame to a restart
  async function grab({ monitor, region, detail }: GrabRequest) {
    const command = {
      kind: CaptureCommandKind.GRAB,
      monitor,
      region,
      detail
    } as const;
    const answer = await ask(command).catch(async (error: unknown) => {
      const isRestart = error instanceof WorkerEndedError && machine.state.kind !== LinkKind.DISPOSED;
      if (!isRestart) {
        throw error;
      }

      return ask(command);
    });
    return frameOf(answer);
  }

  // All text lines of an encoded picture, as ocr.ts's readLines reads them, on the worker's thread.
  // The picture is copied to the worker, so the caller keeps its bytes.
  async function readLines({ image, region }: ReadLinesRequest) {
    return linesOf(
      await ask({
        kind: CaptureCommandKind.READ_LINES,
        image,
        region
      })
    );
  }

  return {
    grab,
    readLines,
    dispose: () => machine.send({ kind: LinkEventKind.DISPOSE })
  } satisfies ScreenCapture & { readLines: typeof readLines };
}
