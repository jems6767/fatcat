// Test doubles for the Supabase client and fetch(). No libraries needed.
"use strict";

// A stand-in for a Supabase client. Every query is recorded as
// { table, ops: [[method, ...args], ...] } and resolves to whatever
// `respond(call)` returns (default: { data: null, error: null }).
function fakeSupabase(respond = () => ({ data: null, error: null })) {
  const calls = [];

  function query(table) {
    const call = { table, ops: [] };
    calls.push(call);
    const chain = new Proxy({}, {
      get(_, method) {
        if (method === "then") {
          return (ok, bad) => Promise.resolve().then(() => respond(call)).then(ok, bad);
        }
        return (...args) => { call.ops.push([method, ...args]); return chain; };
      },
    });
    return chain;
  }

  const record = (table, method, args, result) => {
    calls.push({ table, ops: [[method, ...args]] });
    return Promise.resolve(result);
  };

  const sb = {
    calls,
    from: query,
    rpc: (name, args) => {
      const call = { table: `rpc:${name}`, ops: [["rpc", args]] };
      calls.push(call);
      return Promise.resolve().then(() => respond(call));
    },
    auth: {
      result: { data: null, error: null },
      signInWithPassword(args) { return record("auth", "signInWithPassword", [args], this.result); },
      signUp(args) { return record("auth", "signUp", [args], this.result); },
      signOut() { return record("auth", "signOut", [], { error: null }); },
    },
  };
  return sb;
}

// The method name + arguments of each step in a recorded query, e.g. [["select","*"],["eq","day","2026-01-01"]].
const ops = (call) => call.ops;

// A fetch() stand-in. `replies` is a list; each item is used for one request, in order:
//   { status, body }   -> a Response-like object
//   an Error           -> fetch rejects with it
// Requests are saved on `fake.requests` as { url, options }.
function fakeFetch(replies) {
  const queue = [...replies];
  const fake = async (url, options) => {
    fake.requests.push({ url, options });
    if (!queue.length) throw new Error(`unexpected fetch: ${url}`);
    const r = queue.shift();
    if (r instanceof Error) throw r;
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body };
  };
  fake.requests = [];
  return fake;
}

function abortError() {
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}

// Swap globalThis.fetch for one test, putting the real one back afterwards.
function withFetch(t, replies) {
  const real = globalThis.fetch;
  const fake = fakeFetch(replies);
  globalThis.fetch = fake;
  t.after(() => { globalThis.fetch = real; });
  return fake;
}

module.exports = { fakeSupabase, ops, fakeFetch, abortError, withFetch };
