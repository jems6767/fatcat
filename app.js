// FAT CAT: app logic (login, logging food & exercise, diary, cat park).
(() => {
  "use strict";

  const { catSVG, PALETTES, STAGES, STAGE_ORDER } = window.FatCat;
  const API = window.FatCatAPI;
  const { today, addDays, authMessage } = API;
  const cfg = window.FATCAT_CONFIG || {};
  const $ = (id) => document.getElementById(id);

  // ---------- tiny helpers ----------------------------------------------------

  // Builds DOM nodes. Strings become text (never HTML), so user input is always safe.
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "html") el.innerHTML = v; // only ever used for our own cat SVGs
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style") el.setAttribute("style", v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const fmt = (n) => Math.round(n).toLocaleString();
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clampInt = (v, lo, hi, dflt) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };

  function dayLabel(iso) {
    if (iso === today()) return "Today";
    if (iso === addDays(today(), -1)) return "Yesterday";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long" });
  }
  function dayShort(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short" });
  }
  function dayLong(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  function burst(emojis, x, y, n = 6) {
    const fx = $("fx");
    for (let i = 0; i < n; i++) {
      const el = h("span", { class: "float" }, pick(emojis));
      el.style.left = `${x + (Math.random() - 0.5) * 120}px`;
      el.style.top = `${y + (Math.random() - 0.5) * 40}px`;
      el.style.animationDelay = `${i * 70}ms`;
      fx.append(el);
      setTimeout(() => el.remove(), 1700 + i * 70);
    }
  }

  function boing(el) {
    const svg = el.querySelector("svg.cat") || el;
    svg.classList.remove("boing");
    void svg.getBoundingClientRect();
    svg.classList.add("boing");
  }

  const STAGE_COLOR = (s) => (STAGES[s] || STAGES.normal).color;

  function badge(stage) {
    const s = STAGES[stage] || STAGES.normal;
    return h("span", { class: "badge", style: `background:${s.color}` }, `${s.emoji} ${s.label}`);
  }

  // Same rule as cat_shapes() in supabase-setup.sql (used only for the 7-day chart + fallback).
  function stageFor(avgNet, target) {
    if (avgNet == null) return "normal";
    const r = avgNet / target;
    if (r < 0.75) return "skinny";
    if (r <= 1.0) return "fit";
    if (r <= 1.1) return "normal";
    if (r <= 1.25) return "fat";
    return "chonky";
  }

  // ---------- food & exercise data --------------------------------------------

  const FOOD_EMOJI = [
    [/pizza/, "🍕"], [/burger|big mac|whopper/, "🍔"], [/fries|french fr/, "🍟"], [/hot ?dog/, "🌭"],
    [/taco|burrito/, "🌮"], [/sandwich|sub\b/, "🥪"], [/sushi/, "🍣"], [/ramen|noodle|pasta|spaghetti/, "🍜"],
    [/dumpling/, "🥟"], [/rice/, "🍚"], [/curry/, "🍛"], [/soup|stew/, "🍲"], [/salad/, "🥗"], [/egg/, "🥚"],
    [/chicken|wing/, "🍗"], [/steak|beef|pork|bacon|ham/, "🥩"], [/fish|salmon|tuna|shrimp/, "🐟"],
    [/bread|toast|bagel/, "🍞"], [/croissant/, "🥐"], [/pancake|waffle/, "🥞"], [/cheese/, "🧀"],
    [/banana/, "🍌"], [/apple/, "🍎"], [/orange|mandarin/, "🍊"], [/grape/, "🍇"], [/strawberr|berr/, "🍓"],
    [/watermelon|melon/, "🍉"], [/mango|pineapple/, "🍍"], [/avocado/, "🥑"], [/carrot/, "🥕"],
    [/broccoli|vegetable/, "🥦"], [/potato/, "🥔"], [/corn/, "🌽"], [/ice cream|gelato/, "🍦"],
    [/donut|doughnut/, "🍩"], [/cookie|biscuit/, "🍪"], [/cake|cupcake|muffin/, "🧁"], [/chocolate|candy/, "🍫"],
    [/popcorn/, "🍿"], [/boba|bubble tea|milk tea/, "🧋"], [/coffee|latte|cappuccino|espresso/, "☕"],
    [/\btea\b/, "🍵"], [/milk|yogurt|yoghurt/, "🥛"], [/juice/, "🧃"], [/soda|cola|coke|sprite/, "🥤"],
    [/beer/, "🍺"], [/wine/, "🍷"], [/nut|peanut|almond/, "🥜"], [/cereal|oat/, "🥣"],
  ];
  const foodEmoji = (name) => {
    const n = name.toLowerCase();
    for (const [re, e] of FOOD_EMOJI) if (re.test(n)) return e;
    return "🍽️";
  };

  // Rough calories per minute for an average adult (~70 kg).
  const EXERCISES = [
    { name: "Walking", emoji: "🚶", rate: 4 },
    { name: "Running", emoji: "🏃", rate: 11 },
    { name: "Cycling", emoji: "🚴", rate: 8 },
    { name: "Swimming", emoji: "🏊", rate: 9 },
    { name: "Weights", emoji: "🏋️", rate: 5 },
    { name: "Yoga", emoji: "🧘", rate: 3 },
    { name: "Dancing", emoji: "💃", rate: 6 },
    { name: "HIIT", emoji: "⚡", rate: 11 },
    { name: "Jump rope", emoji: "🪢", rate: 12 },
    { name: "Hiking", emoji: "🥾", rate: 6.5 },
    { name: "Basketball", emoji: "🏀", rate: 8 },
    { name: "Football", emoji: "⚽", rate: 9 },
    { name: "Tennis", emoji: "🎾", rate: 7.5 },
    { name: "Badminton", emoji: "🏸", rate: 5.5 },
    { name: "Cleaning", emoji: "🧹", rate: 3.5 },
  ];

  // ---------- startup -----------------------------------------------------------

  const configured =
    typeof cfg.SUPABASE_URL === "string" && cfg.SUPABASE_URL.startsWith("https://") &&
    !cfg.SUPABASE_URL.includes("YOUR-PROJECT") &&
    typeof cfg.SUPABASE_ANON_KEY === "string" && cfg.SUPABASE_ANON_KEY.length > 20 &&
    !cfg.SUPABASE_ANON_KEY.includes("YOUR-");

  if (!configured || !window.supabase) {
    $("setup-needed").hidden = false;
    $("setup-needed").querySelector(".card").prepend(h("div", { class: "auth-cat", html: catSVG("normal", "orange") }));
    return;
  }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const db = API.createDataApi(sb, cfg.EMAIL_DOMAIN);

  const state = {
    user: null,
    me: null,
    target: 2000,
    friends: [],
    week: [],
    shapes: {},
    diaryDay: today(),
    diary: [],
    logDay: null, // a past day picked from the diary; null = today
    lastStage: null,
    bubbleStage: null,
  };

  // ---------- auth screen ---------------------------------------------------------

  let authMode = "login";
  let authFur = "orange";

  function furPicker(container, selected, onPick) {
    container.replaceChildren();
    for (const [key, p] of Object.entries(PALETTES)) {
      container.append(h("button", {
        type: "button",
        class: `fur-opt${key === selected ? " active" : ""}`,
        title: p.label,
        "aria-label": p.label,
        "aria-pressed": key === selected ? "true" : "false",
        html: catSVG("normal", key),
        onclick: () => { onPick(key); furPicker(container, key, onPick); },
      }));
    }
  }

  function renderAuthCat() {
    $("auth-cat").innerHTML = catSVG(authMode === "signup" ? "normal" : "fit", authFur);
  }

  function setAuthMode(mode) {
    authMode = mode;
    document.querySelectorAll("[data-auth-tab]").forEach((b) => b.classList.toggle("active", b.dataset.authTab === mode));
    $("signup-extra").hidden = mode !== "signup";
    const signup = mode === "signup";
    $("auth-submit").textContent = signup ? "Create my account 🐾" : "Log in";
    $("auth-user-label").textContent = signup ? "Choose a username" : "Username";
    $("auth-pass-label").textContent = signup ? "Choose a password" : "Password";
    $("auth-hint").replaceChildren(...(signup
      ? ["Create a free account. Your friends will find you by your username."]
      : ["New here? Tap ", h("button", { type: "button", class: "link-btn", onclick: () => setAuthMode("signup") }, "Sign up"), " to create an account."]));
    $("auth-password").autocomplete = mode === "signup" ? "new-password" : "current-password";
    $("auth-error").textContent = "";
    renderAuthCat();
  }

  document.querySelectorAll("[data-auth-tab]").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.authTab)));
  furPicker($("auth-fur"), authFur, (k) => { authFur = k; renderAuthCat(); });
  $("auth-cat").addEventListener("click", () => boing($("auth-cat")));

  $("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("auth-error");
    err.textContent = "";
    const username = $("auth-username").value.trim().toLowerCase();
    const password = $("auth-password").value;
    if (!/^[a-z0-9_]{3,20}$/.test(username)) { err.textContent = "Usernames are 3–20 letters, numbers or _ (no spaces)."; return; }
    if (password.length < 6) { err.textContent = "Passwords need at least 6 characters."; return; }

    const btn = $("auth-submit");
    btn.disabled = true;
    try {
      if (authMode === "login") {
        await db.signIn(username, password);
      } else {
        const cat_name = $("auth-catname").value.trim().slice(0, 20) || "Mochi";
        const target = clampInt($("auth-target").value, 800, 6000, 2000);
        const session = await db.signUp({ username, password, cat_name, fur: authFur, target });
        if (!session) {
          err.textContent = "Account made, but Supabase wants email confirmation. Turn off “Confirm email” (see SETUP.md), then log in.";
          return;
        }
      }
    } catch (ex) {
      err.textContent = authMessage(ex);
    } finally {
      btn.disabled = false;
    }
  });

  function showAuth() {
    Object.assign(state, { user: null, me: null, friends: [], week: [], shapes: {}, diary: [], lastStage: null });
    $("app").hidden = true;
    $("auth").hidden = false;
    setAuthMode(authMode);
  }

  // Supabase tells us when someone logs in or out (also once on page load).
  sb.auth.onAuthStateChange((_event, session) => {
    const user = session?.user || null;
    // Don't call Supabase inside this callback directly; let it finish first.
    setTimeout(() => {
      if (user && user.id !== state.user?.id) startApp(user);
      else if (!user && (state.user || $("auth").hidden)) showAuth();
    }, 0);
  });

  // ---------- loading data ----------------------------------------------------------

  async function startApp(user) {
    state.user = user;
    const account = await db.loadAccount(user.id);
    if (account.error) {
      // Probably a network hiccup: keep the login, just ask them to try again.
      showAuth();
      $("auth-error").textContent = `Couldn't load your cat (${authMessage(account.error)}). Check your connection and reload the page.`;
      return;
    }
    if (!account.profile) {
      showAuth();
      $("auth-error").textContent = "This account has no cat (it was made before the database was set up). Sign up again with a new username.";
      await db.signOut();
      return;
    }
    state.me = account.profile;
    state.target = account.target;
    state.friends = account.friends;
    state.diaryDay = today();
    $("auth").hidden = true;
    $("app").hidden = false;
    showView("home");
    await refreshAll();
  }

  async function loadWeek() {
    state.week = await db.loadWeek(today());
  }

  async function loadDiary() {
    const day = state.diaryDay;
    const data = await db.loadDiary(day);
    // If the user flipped to another day while this was loading, drop the old answer.
    if (day === state.diaryDay) state.diary = data;
  }

  const loadShapes = (ids) => db.loadShapes(ids, today());

  async function loadAndRender() {
    try {
      const [, , shapes] = await Promise.all([
        loadWeek(),
        loadDiary(),
        loadShapes([state.me.id, ...state.friends]).catch((ex) => { toast(`😿 Cat shapes: ${ex.message}`); return null; }),
      ]);
      if (shapes) state.shapes = shapes;
    } catch (ex) {
      toast(`😿 ${ex.message || "Couldn't load data"}`);
    }
    if (!state.me) return; // logged out meanwhile
    renderHome();
    renderDiary();
    renderPark();
  }

  // Only one refresh runs at a time. If something changes while one is running
  // (e.g. you save food), it runs once more afterwards so the screen is never stale.
  let refreshing = null;
  let refreshAgain = false;
  async function refreshAll() {
    if (!state.me) return;
    if (refreshing) { refreshAgain = true; return refreshing; }
    refreshing = (async () => {
      do {
        refreshAgain = false;
        await loadAndRender();
      } while (refreshAgain && state.me);
    })();
    try { await refreshing; } finally { refreshing = null; }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.me) refreshAll();
  });

  // ---------- views & tabs ------------------------------------------------------------

  function showView(name) {
    for (const v of ["home", "log", "diary", "park"]) $(`view-${v}`).hidden = v !== name;
    document.querySelectorAll(".tab[data-view]").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
    window.scrollTo({ top: 0 });
    if (name === "log") setTimeout(() => { if (!$("log-food").hidden) $("food-q").focus(); }, 50);
  }

  document.querySelectorAll(".tab[data-view]").forEach((t) => t.addEventListener("click", () => {
    if (t.dataset.view === "log") state.logDay = null;
    showView(t.dataset.view);
  }));
  $("tab-settings").addEventListener("click", openSettings);
  $("open-settings").addEventListener("click", openSettings);

  // ---------- home ---------------------------------------------------------------------

  function myStage() {
    const fromDb = state.shapes[state.me.id]?.stage;
    if (fromDb) return fromDb;
    return stageFor(weekAverage().avg, state.target);
  }

  function dayTotals(entries, day) {
    let food = 0, ex = 0, hasFood = false;
    for (const e of entries) {
      if (e.day !== day) continue;
      if (e.kind === "food") { food += e.calories; hasFood = true; } else ex += e.calories;
    }
    return { food, ex, net: food - ex, hasFood };
  }

  function weekAverage() {
    const t = today();
    const nets = [];
    for (let i = 6; i >= 0; i--) {
      const d = dayTotals(state.week, addDays(t, -i));
      // today only counts once it's a "full" day (same rule as the database)
      if (d.hasFood && (i > 0 || d.net >= 0.75 * state.target)) nets.push(d.net);
    }
    return { avg: nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : null, days: nets.length };
  }

  function sayLine(stage) {
    const b = $("cat-bubble");
    b.textContent = pick((STAGES[stage] || STAGES.normal).lines);
    b.classList.remove("say");
    void b.offsetWidth;
    b.classList.add("say");
  }

  function renderHome() {
    if (!state.me) return;
    const stage = myStage();
    const fur = state.me.fur;

    $("my-cat").innerHTML = catSVG(stage, fur);
    $("my-cat-name").textContent = state.me.cat_name;
    $("topbar-user").textContent = `Hi, @${state.me.username}`;
    $("my-cat-badge").replaceWith(Object.assign(badge(stage), { id: "my-cat-badge" }));
    if (state.bubbleStage !== stage) { sayLine(stage); state.bubbleStage = stage; }

    if (state.lastStage && state.lastStage !== stage) {
      const s = STAGES[stage];
      toast(`${s.emoji} ${state.me.cat_name} is now ${s.label === "CHONKY" ? "CHONKY" : "a " + s.label}!`);
      boing($("my-cat"));
    }
    state.lastStage = stage;

    // 5-cat scale
    $("cat-scale").replaceChildren(...STAGE_ORDER.map((s) => h("div", { class: `scale-step${s === stage ? " on" : ""}` },
      h("div", { html: catSVG(s, fur) }),
      h("span", { class: "scale-label" }, STAGES[s].label.replace(" Cat", "")))));

    // today
    const t = dayTotals(state.week, today());
    const target = state.target;
    $("t-eaten").textContent = fmt(t.food);
    $("t-burned").textContent = fmt(t.ex);
    $("t-net").textContent = fmt(t.net);
    $("t-target").textContent = fmt(target);
    const ratio = Math.max(0, t.net) / target;
    $("t-bar").style.width = `${Math.min(ratio, 1.25) / 1.25 * 100}%`;
    $("t-bar").style.background = STAGE_COLOR(ratio <= 1 ? "fit" : stageFor(t.net, target));
    const left = target - t.net;
    $("t-left").textContent = !t.hasFood && !t.ex
      ? "Nothing logged today yet. Tap ＋ to feed your cat 🍽️"
      : left >= 0 ? `${fmt(left)} kcal left today 😺` : `${fmt(-left)} kcal over today 😼 Time for a walk?`;

    // week chart
    const week = $("week");
    const days = [];
    const tday = today();
    for (let i = 6; i >= 0; i--) {
      const day = addDays(tday, -i);
      const d = dayTotals(state.week, day);
      const r = d.hasFood ? Math.max(0, d.net) / target : 0;
      const hPct = d.hasFood ? Math.max(6, Math.min(r, 1.5) / 1.5 * 100) : 4;
      const inProgress = day === tday && d.net < 0.75 * target; // today doesn't count yet
      const color = !d.hasFood ? "#EEE" : inProgress ? "#C3B4FF" : STAGE_COLOR(stageFor(d.net, target));
      days.push(h("div", {
        class: `week-day${day === tday ? " today" : ""}`,
        title: d.hasFood ? `${dayShort(day)}: ${fmt(d.food)} eaten, ${fmt(d.ex)} burned` : `${dayShort(day)}: no food logged`,
      },
      h("div", { class: "week-bar-wrap" },
        h("div", { class: "week-bar", style: `height:${hPct}%;background:${color}` })),
      h("span", { class: "week-lbl" }, day === tday ? "Today" : dayShort(day))));
    }
    week.replaceChildren(h("div", { class: "week-line", title: "Your target" }), ...days);
    const wa = weekAverage();
    $("week-avg").textContent = wa.avg == null
      ? "· no food logged yet"
      : `· avg ${fmt(wa.avg)} kcal/day (${Math.round(wa.avg / target * 100)}% of target)`;
  }

  $("my-cat").addEventListener("click", (e) => {
    boing($("my-cat"));
    sayLine(myStage());
    burst(["⭐", "✨", "🐾", "😺"], e.clientX, e.clientY, 5);
  });

  // ---------- log: food search (USDA) ---------------------------------------------------

  let searchCtl = null;

  async function searchFood(q) {
    const box = $("food-results");
    if (searchCtl) searchCtl.abort();
    searchCtl = new AbortController();
    const { signal } = searchCtl;
    box.replaceChildren(h("div", { class: "loading" }, "🐾"));
    const found = await API.searchFood(q, { signal, apiKey: cfg.USDA_API_KEY });
    if (!found) return; // a newer search took over
    if (found.down) {
      box.replaceChildren(h("div", { class: "empty" },
        h("span", { class: "big-emoji" }, "🙀"),
        "Food search isn't working right now. You can still type calories yourself."));
      return;
    }
    renderFoodResults(found.foods.slice(0, 15), q);
  }

  function renderFoodResults(foods, q) {
    const box = $("food-results");
    if (!foods.length) {
      box.replaceChildren(h("div", { class: "empty" }, h("span", { class: "big-emoji" }, "🔍"),
        `No results for “${q}”. Try simpler words, or type calories yourself.`));
      return;
    }
    const credit = foods[0].source === "Open Food Facts"
      ? [h("p", { class: "hint center-text" }, "Results from Open Food Facts (openfoodfacts.org), made by volunteers. Check the calories.")]
      : [];
    box.replaceChildren(...credit, ...foods.map((f) => {
      const p = f.portions[0];
      const emoji = foodEmoji(f.name);
      return h("button", { type: "button", class: "result", onclick: () => openFoodSheet(f, emoji) },
        h("span", { class: "result-emoji" }, emoji),
        h("span", { class: "result-main" },
          h("span", { class: "result-name" }, f.name),
          h("span", { class: "result-sub" }, [f.brand, p.label].filter(Boolean).join(" · "))),
        h("span", { class: "result-cal" }, `${fmt(f.kcal100 * p.grams / 100)} kcal`));
    }));
  }

  $("food-search").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("food-q").value.trim();
    if (q) { $("food-q").blur(); searchFood(q); }
  });

  $("manual-food").addEventListener("click", () => openSheet({ mode: "add", kind: "food", emoji: "🍽️", name: "", calories: "" }));

  document.querySelectorAll("[data-log-tab]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-log-tab]").forEach((x) => x.classList.toggle("active", x === b));
    $("log-food").hidden = b.dataset.logTab !== "food";
    $("log-exercise").hidden = b.dataset.logTab !== "exercise";
  }));

  $("ex-grid").replaceChildren(...EXERCISES.map((ex) => h("button", { type: "button", class: "ex", onclick: () => openExerciseSheet(ex) },
    h("span", {}, ex.emoji), ex.name, h("small", {}, `~${fmt(ex.rate * 30)} kcal / 30 min`))));

  // ---------- entry sheet (add / edit) -------------------------------------------------------

  let sheet = null; // what the sheet is editing right now

  function openSheet(s) {
    sheet = { nameTouched: false, ...s };
    const isFood = s.kind === "food";
    $("e-title").textContent = s.mode === "edit" ? "Edit entry" : isFood ? "Add food" : "Add exercise";
    $("e-emoji").textContent = s.emoji || (isFood ? "🍽️" : "🔥");
    $("e-name").value = s.name || "";
    $("e-cal").value = s.calories ?? "";
    $("e-day").value = s.day || state.logDay || today();
    $("e-day").max = today();
    $("e-error").textContent = "";

    const hasAmount = s.mode === "add" && (s.per != null);
    $("e-amount-wrap").hidden = !hasAmount;
    $("e-chips").replaceChildren();
    if (hasAmount) {
      $("e-amount-label").textContent = isFood ? "Amount (grams)" : "Minutes";
      $("e-amount").value = s.amount;
      $("e-per").textContent = isFood
        ? `${fmt(s.per * 100)} kcal per 100 g · from ${s.source || "USDA"}, edit if it looks off`
        : `about ${s.per} kcal per minute · edit if you know better`;
      $("e-chips").replaceChildren(...s.chips.map((c) => h("button", {
        type: "button", class: "chip", "data-v": c.value,
        onclick: () => { $("e-amount").value = Math.round(c.value * 10) / 10; updateFromAmount(); },
      }, c.label)));
      updateFromAmount();
    }
    $("sheet").showModal();
    if (!hasAmount) setTimeout(() => (s.name ? $("e-cal") : $("e-name")).focus(), 30);
  }

  function updateFromAmount() {
    if (!sheet || sheet.per == null) return;
    const amt = Math.max(0, Number($("e-amount").value) || 0);
    $("e-cal").value = Math.round(sheet.per * amt);
    if (sheet.kind === "exercise" && !sheet.nameTouched) $("e-name").value = `${sheet.baseName} · ${Math.round(amt)} min`;
    $("e-chips").querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", Number(c.dataset.v) === amt || Math.abs(Number(c.dataset.v) - amt) < 0.05));
  }

  $("e-amount").addEventListener("input", updateFromAmount);
  $("e-name").addEventListener("input", () => {
    if (sheet) sheet.nameTouched = true;
    if (sheet?.kind === "food" && sheet.mode === "add" && !sheet.fixedEmoji) $("e-emoji").textContent = foodEmoji($("e-name").value);
  });

  function openFoodSheet(f, emoji) {
    openSheet({
      mode: "add", kind: "food", emoji, fixedEmoji: true, name: f.name, source: f.source,
      per: f.kcal100 / 100, amount: Math.round(f.portions[0].grams * 10) / 10,
      chips: f.portions.map((p) => ({ label: p.label, value: p.grams })),
    });
  }

  function openExerciseSheet(ex) {
    openSheet({
      mode: "add", kind: "exercise", emoji: ex.emoji, baseName: ex.name, name: `${ex.name} · 30 min`,
      per: ex.rate, amount: 30,
      chips: [15, 30, 45, 60, 90].map((m) => ({ label: `${m} min`, value: m })),
    });
  }

  function closeSheet() { $("sheet").close(); sheet = null; }
  $("e-cancel").addEventListener("click", closeSheet);

  // close dialogs when tapping the dark area around them
  for (const d of [$("sheet"), $("settings")]) {
    d.addEventListener("click", (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    });
  }

  $("entry-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!sheet) return;
    const err = $("e-error");
    const name = $("e-name").value.trim().slice(0, 120);
    const calories = Math.round(Number($("e-cal").value));
    const day = $("e-day").value;
    if (!name) { err.textContent = "Give it a name 🙂"; return; }
    if ($("e-cal").value === "" || !Number.isFinite(calories) || calories < 0 || calories > 20000) { err.textContent = "Calories should be a number from 0 to 20,000."; return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today()) { err.textContent = "Pick a day that isn't in the future."; return; }

    const s = sheet;
    $("e-save").disabled = true;
    try {
      if (s.mode === "edit") {
        await db.updateEntry(s.id, { name, calories, day });
        closeSheet();
        toast("✏️ Updated!");
      } else {
        const emoji = $("e-emoji").textContent;
        await db.addEntry({ kind: s.kind, name, emoji, calories, day });
        closeSheet();
        const cx = window.innerWidth / 2, cy = window.innerHeight * 0.45;
        if (s.kind === "food") {
          toast(`${emoji} +${fmt(calories)} kcal. Nom nom!`);
          burst([emoji, "😋", "✨"], cx, cy, 6);
        } else {
          toast(`${emoji} ${fmt(calories)} kcal burned. Go you!`);
          burst(["🔥", "💪", "✨", emoji], cx, cy, 6);
        }
        $("food-q").value = "";
        $("food-results").replaceChildren();
        state.logDay = null; // the next entry defaults to today again
        if (!$("view-log").hidden) { state.diaryDay = day; showView("home"); }
      }
      await refreshAll();
    } catch (ex) {
      err.textContent = `Couldn't save: ${ex.message}`;
    } finally {
      $("e-save").disabled = false;
    }
  });

  // ---------- diary ------------------------------------------------------------------------

  function renderDiary() {
    const day = state.diaryDay;
    $("day-title").textContent = dayLabel(day);
    $("day-sub").textContent = dayLong(day);
    $("day-next").disabled = day >= today();

    const foods = state.diary.filter((e) => e.kind === "food");
    const exs = state.diary.filter((e) => e.kind === "exercise");
    const sum = (arr) => arr.reduce((a, e) => a + e.calories, 0);
    const list = $("diary-list");
    const addBtn = h("button", { class: "btn primary wide", type: "button", onclick: () => { state.logDay = day === today() ? null : day; showView("log"); } },
      day === today() ? "＋ Log food or exercise" : `＋ Add to ${dayLabel(day)}`);

    if (!state.diary.length) {
      list.replaceChildren(h("div", { class: "card empty" },
        h("span", { class: "big-emoji" }, "🙀"), `Nothing logged ${day === today() ? "today" : "this day"}. Your cat is waiting...`), addBtn);
      return;
    }

    const item = (e) => h("div", { class: "item" },
      h("span", { class: "item-emoji" }, e.emoji || (e.kind === "food" ? "🍽️" : "🔥")),
      h("span", { class: "item-name" }, e.name),
      h("span", { class: "item-cal" }, `${e.kind === "food" ? "" : "−"}${fmt(e.calories)}`),
      h("button", { class: "icon-btn", type: "button", "aria-label": `Edit ${e.name}`, onclick: () => openSheet({ mode: "edit", ...e }) }, "✏️"),
      h("button", { class: "icon-btn", type: "button", "aria-label": `Delete ${e.name}`, onclick: () => deleteEntry(e) }, "🗑️"));

    const group = (title, arr, total) => arr.length
      ? h("div", { class: "diary-group" }, h("div", { class: "diary-head" }, h("span", {}, title), h("span", {}, total)), ...arr.map(item))
      : null;

    const net = sum(foods) - sum(exs);
    list.replaceChildren(
      group("🍽️ Food", foods, `${fmt(sum(foods))} kcal`),
      group("🔥 Exercise", exs, `−${fmt(sum(exs))} kcal`),
      h("div", { class: "card diary-total" }, `Net ${fmt(net)} of ${fmt(state.target)} kcal`),
      addBtn,
    );
  }

  async function deleteEntry(e) {
    if (!confirm(`Delete “${e.name}”?`)) return;
    try { await db.deleteEntry(e.id); } catch (ex) { toast(`😿 ${ex.message}`); return; }
    toast("🗑️ Deleted");
    await refreshAll();
  }

  async function changeDay(n) {
    const next = addDays(state.diaryDay, n);
    if (next > today()) return;
    state.diaryDay = next;
    state.diary = []; // never show the old day's entries under the new day's date
    let failed = null;
    try { await loadDiary(); } catch (ex) { failed = ex; }
    if (state.diaryDay !== next) return; // they flipped again; that load will draw the diary
    renderDiary();
    if (failed) {
      $("diary-list").replaceChildren(h("div", { class: "card empty" },
        h("span", { class: "big-emoji" }, "😿"), `Couldn't load this day (${failed.message}). Try again in a moment.`));
    }
  }
  $("day-prev").addEventListener("click", () => changeDay(-1));
  $("day-next").addEventListener("click", () => changeDay(1));

  // ---------- cat park & friends ------------------------------------------------------------

  function parkCard(p, { me = false, onRemove = null } = {}) {
    const stage = p.stage || "normal";
    const catBox = h("div", { html: catSVG(stage, p.fur) });
    catBox.addEventListener("click", (e) => { boing(catBox); burst(["⭐", "🐾"], e.clientX, e.clientY, 3); });
    return h("div", { class: `park-cat${me ? " me" : ""}` },
      me ? h("span", { class: "you-tag" }, "you") : null,
      onRemove ? h("button", { class: "remove-btn", type: "button", "aria-label": `Remove @${p.username}`, onclick: onRemove }, "✕") : null,
      catBox,
      h("div", { class: "pc-name" }, p.cat_name),
      h("div", { class: "pc-user" }, `@${p.username}`),
      badge(stage));
  }

  function renderPark() {
    if (!state.me) return;
    const grid = $("park-grid");
    const meRow = { ...state.me, ...(state.shapes[state.me.id] || {}), stage: myStage() };
    const cards = [parkCard(meRow, { me: true })];
    for (const id of state.friends) {
      const p = state.shapes[id];
      if (!p) continue;
      cards.push(parkCard(p, { onRemove: () => removeFriend(p) }));
    }
    if (cards.length === 1) {
      cards.push(h("div", { class: "park-cat empty" }, h("span", { class: "big-emoji" }, "🐈"), "Your cat is lonely! Add friends below 👇"));
    }
    grid.replaceChildren(...cards);
  }

  let friendSearchSeq = 0; // only the newest search may show its results

  $("friend-search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const seq = ++friendSearchSeq;
    const box = $("friend-results");
    const q = $("friend-q").value.trim().toLowerCase().replace(/^@/, "");
    if (q.length < 2) { box.replaceChildren(h("p", { class: "hint" }, "Type at least 2 letters of their username.")); return; }
    box.replaceChildren(h("div", { class: "loading" }, "🐾"));
    let data;
    try {
      data = await db.searchProfiles(q, state.me.id);
    } catch (ex) {
      if (seq === friendSearchSeq) box.replaceChildren(h("p", { class: "form-error" }, ex.message));
      return;
    }
    if (seq !== friendSearchSeq) return;
    if (!data.length) {
      box.replaceChildren(h("div", { class: "empty" }, h("span", { class: "big-emoji" }, "🔍"), `No cat owners called “${q}”.`));
      return;
    }
    let shapes = {};
    try { shapes = await loadShapes(data.map((p) => p.id)); } catch { /* cats just show as normal */ }
    if (seq !== friendSearchSeq) return;
    box.replaceChildren(...data.map((p) => {
      const already = state.friends.includes(p.id);
      const stage = shapes[p.id]?.stage || "normal";
      const btn = h("button", { class: `btn ${already ? "ghost" : "primary"}`, type: "button", disabled: already },
        already ? "Friends ✓" : "Add ＋");
      btn.addEventListener("click", () => addFriend(p, btn));
      return h("div", { class: "result" },
        h("span", { style: "width:52px;flex:none", html: catSVG(stage, p.fur) }),
        h("span", { class: "result-main" }, h("span", { class: "result-name" }, p.cat_name), h("span", { class: "result-sub" }, `@${p.username}`)),
        btn);
    }));
  });

  async function addFriend(p, btn) {
    btn.disabled = true;
    try { await db.addFriend(p.id); } catch (ex) { btn.disabled = false; toast(`😿 ${ex.message}`); return; }
    if (!state.friends.includes(p.id)) state.friends.push(p.id);
    btn.textContent = "Friends ✓";
    btn.className = "btn ghost";
    toast(`🐾 ${p.cat_name} joined your Cat Park!`);
    const r = btn.getBoundingClientRect();
    burst(["🤝", "⭐", "🐾"], r.left + r.width / 2, r.top, 5);
    await refreshAll();
  }

  async function removeFriend(p) {
    if (!confirm(`Remove @${p.username} from your Cat Park?`)) return;
    try { await db.removeFriend(p.id); } catch (ex) { toast(`😿 ${ex.message}`); return; }
    state.friends = state.friends.filter((id) => id !== p.id);
    renderPark();
    toast(`👋 Bye, ${p.cat_name}`);
  }

  // ---------- settings ---------------------------------------------------------------------------

  let settingsFur = "orange";

  function openSettings() {
    if (!state.me) return;
    $("s-username").textContent = `@${state.me.username}`;
    $("s-catname").value = state.me.cat_name;
    $("s-target").value = state.target;
    $("s-error").textContent = "";
    settingsFur = state.me.fur;
    furPicker($("s-fur"), settingsFur, (k) => { settingsFur = k; });
    $("settings").showModal();
  }

  let settingsSaving = false;
  const saveBtn = $("settings-form").querySelector('button[type="submit"]');

  $("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (settingsSaving) return;
    const err = $("s-error");
    const cat_name = $("s-catname").value.trim().slice(0, 20);
    const target = Math.round(Number($("s-target").value));
    if (!cat_name) { err.textContent = "Your cat needs a name!"; return; }
    if (!(target >= 800 && target <= 6000)) { err.textContent = "Target should be between 800 and 6,000 kcal."; return; }
    const fur = settingsFur;

    // Only send what actually changed, so an untouched field is never overwritten.
    const writes = [];
    if (cat_name !== state.me.cat_name || fur !== state.me.fur) {
      writes.push({
        run: () => db.updateProfile(state.me.id, { cat_name, fur }),
        apply: () => Object.assign(state.me, { cat_name, fur }),
      });
    }
    if (target !== state.target) {
      writes.push({
        run: () => db.updateTarget(state.me.id, target),
        apply: () => { state.target = target; },
      });
    }
    if (!writes.length) { $("settings").close(); return; }

    // Block double taps (and Enter) while the writes are in flight.
    settingsSaving = true;
    saveBtn.disabled = true;
    err.textContent = "";
    let results;
    try {
      results = await Promise.allSettled(writes.map((w) => w.run()));
    } finally {
      settingsSaving = false;
      saveBtn.disabled = false;
    }

    // Keep state in step with the database: apply every write that went through,
    // even if another one failed.
    const failed = results.find((r) => r.status === "rejected")?.reason;
    results.forEach((r, i) => { if (r.status === "fulfilled") writes[i].apply(); });
    if (failed) {
      err.textContent = failed.message;
      if (results.some((r) => r.status === "fulfilled")) await refreshAll();
      return;
    }
    $("settings").close();
    toast("😺 Saved!");
    await refreshAll();
  });

  $("s-logout").addEventListener("click", async () => {
    $("settings").close();
    await db.signOut();
  });
})();
