import test from "node:test";
import assert from "node:assert/strict";
import { body, check, oneLine, toId } from "../../lib/http.js";

const status = (fn) => { try { fn(); return 200; } catch (e) { return e.status; } };

test("ids must be positive whole numbers", () => {
  assert.equal(toId("12"), 12);
  assert.equal(toId(12), 12);
  for (const bad of ["abc", "", undefined, null, 0, -1, 1.5, "1e99", [1], {}, true]) assert.equal(status(() => toId(bad)), 400, String(bad));
});

test("single-line text has no line breaks or hidden characters", () => {
  assert.equal(oneLine("  Jo\r\nBcc: x@y.z\u2028\u200b Smith ", 80), "Jo Bcc: x@y.z Smith");
  assert.equal(oneLine("abcdef", 3), "abc");
  assert.equal(oneLine(null, 80), "");
});

test("request bodies are cleaned, and broken ones are a 400", () => {
  assert.deepEqual(body({ body: '{"a":"x\\u0000y","b":["\\ud83d"]}' }), { a: "xy", b: ["\ufffd"] });
  assert.deepEqual(body({}), {});
  for (const bad of ["{oops", "null!", "[1]", '"text"', "5"]) assert.equal(status(() => body({ body: bad })), 400, bad);
  assert.equal(status(() => body({ get body() { throw new SyntaxError("bad JSON"); } })), 400);
});

test("bad values are the sender's fault (400), other database errors are ours (500)", () => {
  const log = console.error;
  console.error = () => {};
  assert.equal(status(() => check({ error: { code: "22P02" } })), 400);
  assert.equal(status(() => check({ error: { code: "23514" } })), 400);
  assert.equal(status(() => check({ error: { code: "42501" } })), 500);
  console.error = log;
});
