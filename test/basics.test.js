// Dates and login error messages.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const API = require("../api.js");

test("isoDate uses the local calendar day", () => {
  assert.equal(API.isoDate(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.equal(API.isoDate(new Date(2026, 11, 31, 0, 0)), "2026-12-31");
});

test("today is today's local date", () => {
  assert.equal(API.today(), API.isoDate(new Date()));
  assert.match(API.today(), /^\d{4}-\d{2}-\d{2}$/);
});

test("addDays crosses month, year and leap-day boundaries", () => {
  assert.equal(API.addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(API.addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(API.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(API.addDays("2026-01-01", -6), "2025-12-26");
  assert.equal(API.addDays("2026-05-10", 0), "2026-05-10");
});

test("addDays is not thrown off by daylight saving changes", () => {
  // Every day of a year, forwards and back, lands exactly one day away.
  let d = "2026-01-01";
  for (let i = 0; i < 365; i++) {
    const next = API.addDays(d, 1);
    assert.equal(API.addDays(next, -1), d);
    assert.notEqual(next, d);
    d = next;
  }
  assert.equal(d, "2027-01-01");
});

test("authMessage turns Supabase errors into friendly words", () => {
  const cases = [
    [{ code: "user_already_exists", message: "x" }, /username is taken/],
    [{ message: "User already registered" }, /username is taken/],
    [{ message: "Invalid login credentials" }, /Wrong username or password/],
    [{ code: "email_address_invalid", message: "x" }, /EMAIL_DOMAIN/],
    [{ message: 'Email address "a@b" is invalid' }, /EMAIL_DOMAIN/],
    [{ message: "Database error saving new user" }, /supabase-setup\.sql/],
    [{ message: "Email rate limit exceeded" }, /Too many tries/],
    [{ message: "Too many requests" }, /Too many tries/],
    [{ message: "Signups not allowed for this instance" }, /Sign-ups are turned off/],
    [{ message: "Failed to fetch" }, /Can't reach Supabase/],
    [{ message: "NetworkError when attempting to fetch resource." }, /Can't reach Supabase/],
  ];
  for (const [err, want] of cases) assert.match(API.authMessage(err), want, JSON.stringify(err));
});

test("authMessage passes unknown errors through", () => {
  assert.equal(API.authMessage({ message: "Something odd" }), "Something odd");
  assert.equal(API.authMessage("plain string"), "plain string");
  assert.equal(API.authMessage(new Error("boom")), "boom");
});
