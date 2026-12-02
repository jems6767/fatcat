// Supabase calls: what each one sends, what it gives back, and how it reports errors.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const API = require("../api.js");
const { fakeSupabase, ops } = require("./helpers.js");

const ME = "11111111-1111-1111-1111-111111111111";
const boom = (message, code) => Object.assign(new Error(message), code ? { code } : {});

test("emailFor builds the hidden login email from the username", () => {
  assert.equal(API.createDataApi(fakeSupabase(), "cats.example").emailFor("sam"), "sam@cats.example");
  assert.equal(API.createDataApi(fakeSupabase(), "").emailFor("sam"), "sam@fatcat.github.io");
  assert.equal(API.createDataApi(fakeSupabase()).emailFor("sam"), "sam@fatcat.github.io");
});

test("signIn sends the hidden email and password", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "cats.example").signIn("sam", "hunter22");
  assert.deepEqual(ops(sb.calls[0]), [["signInWithPassword", { email: "sam@cats.example", password: "hunter22" }]]);
});

test("signIn throws Supabase's error", async () => {
  const sb = fakeSupabase();
  sb.auth.result = { data: null, error: boom("Invalid login credentials") };
  await assert.rejects(API.createDataApi(sb, "x").signIn("sam", "nope"), /Invalid login credentials/);
});

test("signUp sends the cat details as user metadata and returns the session", async () => {
  const sb = fakeSupabase();
  sb.auth.result = { data: { session: { access_token: "t" } }, error: null };
  const session = await API.createDataApi(sb, "cats.example")
    .signUp({ username: "sam", password: "hunter22", cat_name: "Mochi", fur: "gray", target: 1800 });
  assert.deepEqual(session, { access_token: "t" });
  assert.deepEqual(ops(sb.calls[0]), [["signUp", {
    email: "sam@cats.example",
    password: "hunter22",
    options: { data: { username: "sam", cat_name: "Mochi", fur: "gray", target: 1800 } },
  }]]);
});

test("signUp returns null when Supabase wants email confirmation", async () => {
  const sb = fakeSupabase();
  sb.auth.result = { data: { user: {}, session: null }, error: null };
  assert.equal(await API.createDataApi(sb, "x").signUp({ username: "sam", password: "p" }), null);
});

test("signUp throws Supabase's error", async () => {
  const sb = fakeSupabase();
  sb.auth.result = { data: null, error: boom("User already registered") };
  await assert.rejects(API.createDataApi(sb, "x").signUp({ username: "sam", password: "p" }), /already registered/);
});

test("signOut calls Supabase", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").signOut();
  assert.deepEqual(ops(sb.calls[0]), [["signOut"]]);
});

test("loadAccount reads profile, goal and friends", async () => {
  const profile = { id: ME, username: "sam", cat_name: "Mochi", fur: "orange" };
  const sb = fakeSupabase((call) => ({
    profiles: { data: profile, error: null },
    goals: { data: { target: 1700 }, error: null },
    friends: { data: [{ friend_id: "a" }, { friend_id: "b" }], error: null },
  })[call.table]);
  const account = await API.createDataApi(sb, "x").loadAccount(ME);
  assert.deepEqual(account, { error: null, profile, target: 1700, friends: ["a", "b"] });

  const byTable = Object.fromEntries(sb.calls.map((c) => [c.table, ops(c)]));
  assert.deepEqual(byTable.profiles, [["select", "id,username,cat_name,fur"], ["eq", "id", ME], ["maybeSingle"]]);
  assert.deepEqual(byTable.goals, [["select", "target"], ["eq", "user_id", ME], ["maybeSingle"]]);
  assert.deepEqual(byTable.friends, [["select", "friend_id"], ["order", "created_at"]]);
});

test("loadAccount falls back to a 2000 kcal target and no friends", async () => {
  const sb = fakeSupabase((call) => (call.table === "profiles"
    ? { data: { id: ME }, error: null }
    : { data: null, error: null }));
  const account = await API.createDataApi(sb, "x").loadAccount(ME);
  assert.equal(account.target, 2000);
  assert.deepEqual(account.friends, []);
});

test("loadAccount reports a missing profile and a profile error", async () => {
  let sb = fakeSupabase(() => ({ data: null, error: null }));
  let account = await API.createDataApi(sb, "x").loadAccount(ME);
  assert.equal(account.profile, null);
  assert.equal(account.error, null);

  const err = boom("Failed to fetch");
  sb = fakeSupabase((call) => (call.table === "profiles" ? { data: null, error: err } : { data: null, error: null }));
  account = await API.createDataApi(sb, "x").loadAccount(ME);
  assert.equal(account.error, err);
});

test("loadAccount reports a failed goal or friends load, so a default target is never shown as yours", async () => {
  for (const failing of ["goals", "friends"]) {
    const err = boom(`${failing} failed`);
    const sb = fakeSupabase((call) => (call.table === "profiles"
      ? { data: { id: ME }, error: null }
      : { data: null, error: call.table === failing ? err : null }));
    const account = await API.createDataApi(sb, "x").loadAccount(ME);
    assert.equal(account.error, err, failing);
  }
});

test("loadWeek asks for the 7 days ending on the given day", async () => {
  const rows = [{ id: 1 }];
  const sb = fakeSupabase(() => ({ data: rows, error: null }));
  assert.equal(await API.createDataApi(sb, "x").loadWeek("2026-03-02"), rows);
  assert.equal(sb.calls[0].table, "entries");
  assert.deepEqual(ops(sb.calls[0]), [["select", "*"], ["gte", "day", "2026-02-24"], ["lte", "day", "2026-03-02"]]);
});

test("loadWeek returns [] for no rows and throws errors", async () => {
  let sb = fakeSupabase(() => ({ data: null, error: null }));
  assert.deepEqual(await API.createDataApi(sb, "x").loadWeek("2026-03-02"), []);
  sb = fakeSupabase(() => ({ data: null, error: boom("nope") }));
  await assert.rejects(API.createDataApi(sb, "x").loadWeek("2026-03-02"), /nope/);
});

test("loadDiary asks for one day in the order things were logged", async () => {
  const rows = [{ id: 1 }, { id: 2 }];
  const sb = fakeSupabase(() => ({ data: rows, error: null }));
  assert.equal(await API.createDataApi(sb, "x").loadDiary("2026-03-02"), rows);
  assert.deepEqual(ops(sb.calls[0]), [["select", "*"], ["eq", "day", "2026-03-02"], ["order", "created_at"]]);
});

test("loadDiary returns [] for no rows and throws errors", async () => {
  let sb = fakeSupabase(() => ({ data: null, error: null }));
  assert.deepEqual(await API.createDataApi(sb, "x").loadDiary("2026-03-02"), []);
  sb = fakeSupabase(() => ({ data: null, error: boom("nope") }));
  await assert.rejects(API.createDataApi(sb, "x").loadDiary("2026-03-02"), /nope/);
});

test("loadShapes calls cat_shapes and keys the rows by id", async () => {
  const rows = [{ id: "a", stage: "fit" }, { id: "b", stage: "chonky" }];
  const sb = fakeSupabase(() => ({ data: rows, error: null }));
  const map = await API.createDataApi(sb, "x").loadShapes(["a", "b"], "2026-03-02");
  assert.deepEqual(map, { a: rows[0], b: rows[1] });
  assert.equal(sb.calls[0].table, "rpc:cat_shapes");
  assert.deepEqual(ops(sb.calls[0]), [["rpc", { ids: ["a", "b"], today: "2026-03-02" }]]);
});

test("loadShapes returns {} for no rows and throws errors", async () => {
  let sb = fakeSupabase(() => ({ data: null, error: null }));
  assert.deepEqual(await API.createDataApi(sb, "x").loadShapes([], "2026-03-02"), {});
  sb = fakeSupabase(() => ({ data: null, error: boom("permission denied") }));
  await assert.rejects(API.createDataApi(sb, "x").loadShapes(["a"], "2026-03-02"), /permission denied/);
});

test("addEntry inserts only the entry fields (the database fills in user_id)", async () => {
  const sb = fakeSupabase();
  const entry = { kind: "food", name: "Banana", emoji: "🍌", calories: 105, day: "2026-03-02" };
  await API.createDataApi(sb, "x").addEntry({ ...entry, id: 99, user_id: "someone-else" });
  assert.deepEqual(ops(sb.calls[0]), [["insert", entry]]);
});

test("updateEntry changes name, calories and day of one entry", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").updateEntry(7, { name: "Apple", calories: 95, day: "2026-03-01", kind: "exercise" });
  assert.deepEqual(ops(sb.calls[0]), [["update", { name: "Apple", calories: 95, day: "2026-03-01" }], ["eq", "id", 7]]);
});

test("deleteEntry deletes one entry by id", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").deleteEntry(7);
  assert.deepEqual(ops(sb.calls[0]), [["delete"], ["eq", "id", 7]]);
});

test("entry writes throw Supabase's error", async () => {
  const sb = fakeSupabase(() => ({ data: null, error: boom("violates check constraint") }));
  const db = API.createDataApi(sb, "x");
  await assert.rejects(db.addEntry({}), /check constraint/);
  await assert.rejects(db.updateEntry(1, {}), /check constraint/);
  await assert.rejects(db.deleteEntry(1), /check constraint/);
});

test("searchProfiles looks for usernames containing the text, skipping yourself", async () => {
  const rows = [{ id: "a", username: "samantha" }];
  const sb = fakeSupabase(() => ({ data: rows, error: null }));
  assert.equal(await API.createDataApi(sb, "x").searchProfiles("sam", ME), rows);
  assert.deepEqual(ops(sb.calls[0]), [
    ["select", "id,username,cat_name,fur"], ["ilike", "username", "%sam%"], ["neq", "id", ME], ["limit", 10],
  ]);
});

test("searchProfiles escapes LIKE wildcards so _ and % match themselves", async () => {
  const sb = fakeSupabase(() => ({ data: [], error: null }));
  await API.createDataApi(sb, "x").searchProfiles("a_b%c\\d", ME);
  assert.deepEqual(ops(sb.calls[0])[1], ["ilike", "username", "%a\\_b\\%c\\\\d%"]);
});

test("searchProfiles returns [] for no rows and throws errors", async () => {
  let sb = fakeSupabase(() => ({ data: null, error: null }));
  assert.deepEqual(await API.createDataApi(sb, "x").searchProfiles("sam", ME), []);
  sb = fakeSupabase(() => ({ data: null, error: boom("nope") }));
  await assert.rejects(API.createDataApi(sb, "x").searchProfiles("sam", ME), /nope/);
});

test("addFriend inserts the friend's id", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").addFriend("a");
  assert.equal(sb.calls[0].table, "friends");
  assert.deepEqual(ops(sb.calls[0]), [["insert", { friend_id: "a" }]]);
});

test("addFriend treats 'already friends' as success but throws other errors", async () => {
  let sb = fakeSupabase(() => ({ data: null, error: boom("duplicate key", "23505") }));
  await API.createDataApi(sb, "x").addFriend("a");
  sb = fakeSupabase(() => ({ data: null, error: boom("violates check constraint", "23514") }));
  await assert.rejects(API.createDataApi(sb, "x").addFriend("a"), /check constraint/);
});

test("removeFriend deletes by friend id", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").removeFriend("a");
  assert.deepEqual(ops(sb.calls[0]), [["delete"], ["eq", "friend_id", "a"]]);
  const bad = fakeSupabase(() => ({ data: null, error: boom("nope") }));
  await assert.rejects(API.createDataApi(bad, "x").removeFriend("a"), /nope/);
});

test("updateProfile changes only the cat name and fur", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").updateProfile(ME, { cat_name: "Biscuit", fur: "black", username: "hacker" });
  assert.equal(sb.calls[0].table, "profiles");
  assert.deepEqual(ops(sb.calls[0]), [["update", { cat_name: "Biscuit", fur: "black" }], ["eq", "id", ME]]);
});

test("updateTarget changes the calorie target", async () => {
  const sb = fakeSupabase();
  await API.createDataApi(sb, "x").updateTarget(ME, 2200);
  assert.equal(sb.calls[0].table, "goals");
  assert.deepEqual(ops(sb.calls[0]), [["update", { target: 2200 }], ["eq", "user_id", ME]]);
});

test("updateProfile and updateTarget throw Supabase's error", async () => {
  const sb = fakeSupabase(() => ({ data: null, error: boom("violates check constraint") }));
  const db = API.createDataApi(sb, "x");
  await assert.rejects(db.updateProfile(ME, {}), /check constraint/);
  await assert.rejects(db.updateTarget(ME, 1), /check constraint/);
});
