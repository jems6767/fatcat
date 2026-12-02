// FAT CAT: everything that talks to Supabase or the food databases.
// There's no page code in here, so the tests in test/ can run it in Node.
// In the browser it becomes window.FatCatAPI; in Node, require("./api.js").
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FatCatAPI = api;
})(typeof self !== "undefined" ? self : this, () => {
  "use strict";

  // ---------- dates (always the user's local day, as "YYYY-MM-DD") ----------------

  function isoDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  const today = () => isoDate(new Date());
  function addDays(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    return isoDate(new Date(y, m - 1, d + n));
  }

  // ---------- login errors -> friendly words ---------------------------------------

  function authMessage(err) {
    const msg = err?.message || String(err);
    const code = err?.code || "";
    if (code === "user_already_exists" || /already (registered|exists)/i.test(msg)) return "That username is taken 😿 Try another one.";
    if (/invalid login credentials/i.test(msg)) return "Wrong username or password.";
    if (code === "email_address_invalid" || /email.*invalid|invalid.*email/i.test(msg))
      return "Login setup problem: change EMAIL_DOMAIN in config.js (see SETUP.md).";
    if (/database error/i.test(msg)) return "Couldn't create your cat. Did you run supabase-setup.sql in Supabase?";
    if (/rate limit|too many/i.test(msg)) return "Too many tries. Wait a minute and try again.";
    if (/signups? not allowed|signup.*disabled/i.test(msg)) return "Sign-ups are turned off in Supabase (Authentication settings).";
    if (/failed to fetch|network/i.test(msg)) return "Can't reach Supabase. Check your internet and the URL in config.js.";
    return msg;
  }

  // ---------- Supabase ---------------------------------------------------------------
  // `sb` is a Supabase client. The database rules (supabase-setup.sql) make sure
  // each query only ever sees the signed-in user's own entries, goals and friends.

  function createDataApi(sb, emailDomain) {
    const emailFor = (username) => `${username}@${emailDomain || "fatcat.github.io"}`;

    return {
      emailFor,

      async signIn(username, password) {
        const { error } = await sb.auth.signInWithPassword({ email: emailFor(username), password });
        if (error) throw error;
      },

      // Resolves to the new session, or null when Supabase wants email confirmation first.
      async signUp({ username, password, cat_name, fur, target }) {
        const { data, error } = await sb.auth.signUp({
          email: emailFor(username),
          password,
          options: { data: { username, cat_name, fur, target } },
        });
        if (error) throw error;
        return data.session || null;
      },

      signOut: () => sb.auth.signOut(),

      // Profile, calorie target and friend list for the signed-in user.
      async loadAccount(userId) {
        const [prof, goal, fr] = await Promise.all([
          sb.from("profiles").select("id,username,cat_name,fur").eq("id", userId).maybeSingle(),
          sb.from("goals").select("target").eq("user_id", userId).maybeSingle(),
          sb.from("friends").select("friend_id").order("created_at"),
        ]);
        return {
          // If any of these failed, don't guess: a made-up target (or empty friends list)
          // would be shown as real, and Settings could later save the guess over real data.
          error: prof.error || goal.error || fr.error || null,
          profile: prof.data || null,
          target: goal.data?.target ?? 2000,
          friends: (fr.data || []).map((r) => r.friend_id),
        };
      },

      // The last 7 days of entries, ending on `day`.
      async loadWeek(day) {
        const { data, error } = await sb.from("entries").select("*").gte("day", addDays(day, -6)).lte("day", day);
        if (error) throw error;
        return data || [];
      },

      async loadDiary(day) {
        const { data, error } = await sb.from("entries").select("*").eq("day", day).order("created_at");
        if (error) throw error;
        return data || [];
      },

      // Each cat's size, keyed by user id. Only sizes are shared, never anyone's log.
      async loadShapes(ids, day) {
        const { data, error } = await sb.rpc("cat_shapes", { ids, today: day });
        if (error) throw error;
        const map = {};
        for (const row of data || []) map[row.id] = row;
        return map;
      },

      async addEntry({ kind, name, emoji, calories, day }) {
        const { error } = await sb.from("entries").insert({ kind, name, emoji, calories, day });
        if (error) throw error;
      },

      async updateEntry(id, { name, calories, day }) {
        const { error } = await sb.from("entries").update({ name, calories, day }).eq("id", id);
        if (error) throw error;
      },

      async deleteEntry(id) {
        const { error } = await sb.from("entries").delete().eq("id", id);
        if (error) throw error;
      },

      // Other players whose username contains `q` (up to 10), never including yourself.
      async searchProfiles(q, myId) {
        const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
        const { data, error } = await sb.from("profiles").select("id,username,cat_name,fur").ilike("username", like).neq("id", myId).limit(10);
        if (error) throw error;
        return data || [];
      },

      async addFriend(friendId) {
        const { error } = await sb.from("friends").insert({ friend_id: friendId });
        // 23505 = already friends, which is fine
        if (error && error.code !== "23505") throw error;
      },

      async removeFriend(friendId) {
        const { error } = await sb.from("friends").delete().eq("friend_id", friendId);
        if (error) throw error;
      },

      async updateProfile(userId, { cat_name, fur }) {
        const { error } = await sb.from("profiles").update({ cat_name, fur }).eq("id", userId);
        if (error) throw error;
      },

      async updateTarget(userId, target) {
        const { error } = await sb.from("goals").update({ target }).eq("user_id", userId);
        if (error) throw error;
      },
    };
  }

  // ---------- food search ---------------------------------------------------------------

  function prettyName(s) {
    if (!s) return "Food";
    const letters = s.replace(/[^a-z]/gi, "");
    if (letters && letters === letters.toUpperCase()) {
      // Capitalize each word, but not the "s" in "Reese's" (a letter, an apostrophe, then this letter).
      return s.toLowerCase().replace(/\b[a-z]/g, (c, i, str) => (/[a-z]['’]$/.test(str.slice(Math.max(0, i - 2), i)) ? c : c.toUpperCase()));
    }
    return s;
  }

  function kcalPer100(food) {
    const ns = food.foodNutrients || [];
    const by = (id) => ns.find((n) => n.nutrientId === id && typeof n.value === "number");
    const k = by(1008) || by(2047) || by(2048);
    if (k) return k.value;
    const kj = by(1062);
    return kj ? kj.value / 4.184 : null;
  }

  function portionsFor(food) {
    const out = [];
    if (food.dataType === "Branded" && food.servingSize && /^(g|grm|ml|mlt)$/i.test(food.servingSizeUnit || "")) {
      const g = Math.round(food.servingSize);
      const unit = /^m/i.test(food.servingSizeUnit) ? "ml" : "g";
      const hh = (food.householdServingFullText || "").trim().toLowerCase();
      out.push({ label: hh ? `${hh} (${g} ${unit})` : `1 serving (${g} ${unit})`, grams: food.servingSize });
    }
    for (const m of food.foodMeasures || []) {
      if (out.length >= 4) break;
      if (!(m.gramWeight > 0) || !m.disseminationText || /not specified/i.test(m.disseminationText)) continue;
      out.push({ label: `${m.disseminationText} (${Math.round(m.gramWeight)} g)`, grams: m.gramWeight });
    }
    out.push({ label: "100 g", grams: 100 });
    return out;
  }

  // 1st choice: USDA FoodData Central (best for plain foods like "banana").
  async function searchUSDA(q, { signal, apiKey } = {}) {
    const types = ["Survey (FNDDS)", "SR Legacy", "Foundation", "Branded"].map(encodeURIComponent).join(",");
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(apiKey || "DEMO_KEY")}` +
      `&query=${encodeURIComponent(q)}&pageSize=40&dataType=${types}`;
    // USDA sometimes hiccups, so try twice before giving up
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(url, { signal });
        if (res.ok || res.status === 429 || attempt >= 1) break;
      } catch (ex) {
        if (ex.name === "AbortError" || attempt >= 1) throw ex;
      }
    }
    if (res.status === 429) throw new Error("limit");
    if (!res.ok) throw new Error(`USDA error ${res.status}`);
    const data = await res.json();
    const foods = (data.foods || [])
      .map((f) => ({
        name: prettyName(f.description),
        brand: f.brandName || f.brandOwner || "",
        generic: f.dataType !== "Branded",
        kcal100: kcalPer100(f),
        portions: portionsFor(f),
        source: "USDA",
      }))
      .filter((f) => f.kcal100 != null);
    foods.sort((a, b) => Number(b.generic) - Number(a.generic));
    return foods;
  }

  // 2nd choice: Open Food Facts (free, no key, millions of packaged foods). Used when USDA
  // is out of searches, down, or finds nothing.
  function offBrand(brands) {
    const b = (Array.isArray(brands) ? brands[0] : String(brands || "").split(",")[0]) || "";
    const clean = b.replace(/^[a-z]{2}:/i, "").trim();
    // tags come as slugs like "clover-valley": turn them back into words
    if (!/^[a-z0-9-]+$/.test(clean)) return clean;
    return clean.replace(/-s\b/g, "'s").replace(/-/g, " ").replace(/(^|\s)([a-z])/g, (m, sp, c) => sp + c.toUpperCase());
  }

  async function searchOpenFoodFacts(q, { signal } = {}) {
    const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=40&langs=en` +
      "&fields=product_name,product_name_en,brands,nutriments,serving_size,serving_quantity,serving_quantity_unit";
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`Open Food Facts error ${res.status}`);
    const data = await res.json();
    const seen = new Set();
    const foods = [];
    for (const p of data.hits || []) {
      const n = p.nutriments || {};
      const kj = Number(n["energy-kj_100g"]);
      let kcal = Number(n["energy-kcal_100g"]);
      if (!(kcal >= 0) && kj >= 0) kcal = kj / 4.184;
      const name = prettyName(String(p.product_name_en || p.product_name || "").trim());
      if (!(kcal >= 0 && kcal < 1000) || !name || name === "Food") continue;
      const brand = offBrand(p.brands);
      const key = `${name}|${brand}|${Math.round(kcal)}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const portions = [];
      const g = Number(p.serving_quantity);
      const unit = String(p.serving_quantity_unit || "g").toLowerCase();
      if (g > 0 && g < 5000 && (unit === "g" || unit === "ml")) {
        const label = String(p.serving_size || "").trim().toLowerCase();
        portions.push({ label: !label ? `1 serving (${Math.round(g)} ${unit})` : /\d\s*(g|ml)\b/.test(label) ? label : `${label} (${Math.round(g)} ${unit})`, grams: g });
      }
      portions.push({ label: "100 g", grams: 100 });
      foods.push({ name, brand, generic: false, kcal100: kcal, portions, source: "Open Food Facts" });
    }
    // foods whose name has every word you typed come first ("banana" before "banana-brand vinegar")
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hasAll = (f) => words.every((w) => f.name.toLowerCase().includes(w));
    return foods.sort((a, b) => Number(hasAll(b)) - Number(hasAll(a)));
  }

  // USDA first, then Open Food Facts. Resolves to:
  //   { foods }               the results (maybe none)
  //   { foods: [], down: true } both searches failed
  //   null                    the search was cancelled (a newer one started)
  async function searchFood(q, { signal, apiKey } = {}) {
    let foods = [];
    let usdaError = null;
    try {
      foods = await searchUSDA(q, { signal, apiKey });
    } catch (ex) {
      if (ex.name === "AbortError") return null;
      usdaError = ex;
    }
    if (!foods.length) {
      try {
        foods = await searchOpenFoodFacts(q, { signal });
      } catch (ex) {
        if (ex.name === "AbortError") return null;
        if (usdaError) return { foods: [], down: true };
      }
    }
    if (signal?.aborted) return null;
    return { foods };
  }

  return {
    isoDate, today, addDays,
    authMessage, createDataApi,
    prettyName, kcalPer100, portionsFor, offBrand,
    searchUSDA, searchOpenFoodFacts, searchFood,
  };
});
