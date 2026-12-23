import assert from "node:assert/strict";
import test from "node:test";
import ws from "ws";

import { resolveNeonWebSocketConstructor } from "./client.ts";

test("usa o WebSocket global quando ele existe", () => {
  assert.equal(typeof WebSocket, "function");
  assert.equal(resolveNeonWebSocketConstructor(), WebSocket);
});

test("usa o pacote ws quando o WebSocket global não existe", () => {
  const original = globalThis.WebSocket;

  try {
    Reflect.deleteProperty(globalThis, "WebSocket");
    assert.equal(typeof WebSocket, "undefined");
    assert.equal(resolveNeonWebSocketConstructor(), ws);
  } finally {
    globalThis.WebSocket = original;
  }
});
