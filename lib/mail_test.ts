/**
 * Tests for reply-threading helpers — a wrong "Re:" prefix or a mangled
 * quote is the kind of small discourtesy that compounds over an entire
 * correspondence.
 * Run: deno test -A lib/mail_test.ts
 */

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  attachLateErrorGuard,
  buildReplySubject,
  quoteOriginal,
} from "./mail.ts";

Deno.test("reply subjects avoid stacking Re:", () => {
  assert.equal(buildReplySubject("Hello"), "Re: Hello");
  assert.equal(buildReplySubject("Re: Hello"), "Re: Hello");
  assert.equal(buildReplySubject("RE: Hello"), "RE: Hello");
  assert.equal(buildReplySubject("Fwd: Hello"), "Fwd: Hello");
  assert.equal(buildReplySubject(""), "Re: (no subject)");
});

Deno.test("quotes carry the > prefix and cap long originals", () => {
  const short = "line one\nline two";
  assert.equal(quoteOriginal(short), "> line one\n> line two");

  const long = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n");
  const quoted = quoteOriginal(long);
  assert.ok(quoted.startsWith("> line 1\n> line 2"));
  assert.ok(quoted.endsWith("> …"));
  assert.equal(quoted.split("\n").length, 31); // 30 quoted + ellipsis marker

  const withBlank = "top\n\nbottom";
  assert.equal(quoteOriginal(withBlank), "> top\n>\n> bottom");
});

// -------------------------------------------------------------------------
// The late-error guard — the daemon lives or dies by this.
//
// imapflow's timeout handler ends at `client.emit("error")` when no
// pending promise owns the failure. On an EventEmitter without an
// "error" listener, that emit THROWS — and a throw from a timer callback
// is uncaught, which killed the daemon twice on the night of Nov 3→4.
// These pins hold the guard to the exact mechanism.
// -------------------------------------------------------------------------

Deno.test("unguarded emitter confirms the kill mechanism — emit alone throws", () => {
  const naked = new EventEmitter();
  // Deno's node shim throws the original error straight out of emit —
  // exactly the "Uncaught Error: Socket timeout" the daemon logs showed.
  assert.throws(
    () => naked.emit("error", new Error("Socket timeout")),
    (err: Error) => err.message === "Socket timeout",
  );
});

Deno.test("guarded emitter absorbs late errors and reports them", () => {
  const client = new EventEmitter();
  const seen: Error[] = [];
  attachLateErrorGuard(client, (err) => seen.push(err));

  const timeout = new Error("Socket timeout");
  assert.doesNotThrow(() => client.emit("error", timeout));
  assert.doesNotThrow(() => client.emit("error", new Error("ECONNRESET")));
  assert.equal(seen.length, 2);
  assert.equal(seen[0], timeout);
});

Deno.test("guard works without a callback — silence must still be a listener", () => {
  const client = new EventEmitter();
  attachLateErrorGuard(client);
  // The point is not the logging — it is that emit('error') finds a
  // listener instead of the process floor.
  assert.equal(client.listenerCount("error"), 1);
  assert.doesNotThrow(() => client.emit("error", new Error("Socket timeout")));
});
