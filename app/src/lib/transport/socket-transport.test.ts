import assert from "node:assert/strict";
import net from "node:net";
import { describe, it } from "node:test";

import { noop } from "@/lib/noop.ts";
import { socketTransport } from "@/lib/transport/socket-transport.ts";

describe("a socket whose other end is gone", () => {
  // A copy that ended before it was answered, or an app that ended before it was told: an error nobody hears
  // would be an unhandled one, which fails this test too
  it("closes, and its error is nobody's to handle", async () => {
    const socket = new net.Socket();
    const closed = Promise.withResolvers<void>();
    socket.once("close", () => closed.resolve());
    socketTransport(socket).listen(noop);
    socket.destroy(new Error("write EPIPE"));
    await closed.promise;
    assert.equal(socket.errored?.message, "write EPIPE");
  });
});
