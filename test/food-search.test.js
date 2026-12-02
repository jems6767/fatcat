// Food search: USDA FoodData Central first, Open Food Facts as the backup.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const API = require("../api.js");
const { withFetch, abortError } = require("./helpers.js");

// A USDA search result with `kcal` per 100 g (nutrient 1008).
const usdaFood = (description, kcal, extra = {}) => ({
  description,
  dataType: "SR Legacy",
  foodNutrients: kcal == null ? [] : [{ nutrientId: 1008, value: kcal }],
  ...extra,
});

// An Open Food Facts search hit.
const offHit = (name, kcal, extra = {}) => ({
  product_name: name,
  brands: ["Acme"],
  nutriments: { "energy-kcal_100g": kcal },
  ...extra,
});

// ---------- helpers ------------------------------------------------------------

test("prettyName fixes ALL-CAPS names and leaves the rest alone", () => {
  assert.equal(API.prettyName("BANANA CHIPS"), "Banana Chips");
  assert.equal(API.prettyName("PEANUT BUTTER, SMOOTH"), "Peanut Butter, Smooth");
  assert.equal(API.prettyName("Bananas, raw"), "Bananas, raw");
  assert.equal(API.prettyName("100%"), "100%");
  assert.equal(API.prettyName(""), "Food");
  assert.equal(API.prettyName(undefined), "Food");
});

test("prettyName doesn't capitalize the letter after an apostrophe", () => {
  assert.equal(API.prettyName("REESE'S PEANUT BUTTER CUPS"), "Reese's Peanut Butter Cups");
  assert.equal(API.prettyName("KELLOGG’S FROSTED FLAKES"), "Kellogg’s Frosted Flakes");
  assert.equal(API.prettyName("CAN'T STOP, WON'T STOP"), "Can't Stop, Won't Stop");
  assert.equal(API.prettyName("'NDUJA"), "'Nduja");
});

test("kcalPer100 prefers kcal, then the Atwater values, then converts kJ", () => {
  const f = (...ns) => ({ foodNutrients: ns.map(([nutrientId, value]) => ({ nutrientId, value })) });
  assert.equal(API.kcalPer100(f([1008, 89], [2047, 90])), 89);
  assert.equal(API.kcalPer100(f([2047, 90], [2048, 91])), 90);
  assert.equal(API.kcalPer100(f([2048, 91])), 91);
  assert.ok(Math.abs(API.kcalPer100(f([1062, 418.4])) - 100) < 1e-9);
  assert.equal(API.kcalPer100(f([1008, null], [2048, 91])), 91, "skips nutrients without a number");
  assert.equal(API.kcalPer100(f([1003, 1.1])), null);
  assert.equal(API.kcalPer100({}), null);
});

test("portionsFor lists the branded serving, household measures, then 100 g", () => {
  assert.deepEqual(API.portionsFor({
    dataType: "Branded", servingSize: 28.35, servingSizeUnit: "GRM", householdServingFullText: " 1 OZ ",
  }), [{ label: "1 oz (28 g)", grams: 28.35 }, { label: "100 g", grams: 100 }]);

  assert.deepEqual(API.portionsFor({ dataType: "Branded", servingSize: 355, servingSizeUnit: "MLT" }),
    [{ label: "1 serving (355 ml)", grams: 355 }, { label: "100 g", grams: 100 }]);

  // servings in other units are skipped
  assert.deepEqual(API.portionsFor({ dataType: "Branded", servingSize: 1, servingSizeUnit: "OZ" }),
    [{ label: "100 g", grams: 100 }]);
});

test("portionsFor keeps at most 4 useful household measures", () => {
  const m = (disseminationText, gramWeight) => ({ disseminationText, gramWeight });
  const portions = API.portionsFor({
    dataType: "Survey (FNDDS)",
    foodMeasures: [
      m("1 medium", 118), m("Quantity not specified", 100), m("", 50), m("1 slice", 0),
      m("1 cup, sliced", 150.4), m("1 small", 101), m("1 large", 136), m("1 extra large", 152), m("1 huge", 200),
    ],
  });
  assert.deepEqual(portions.map((p) => p.label), [
    "1 medium (118 g)", "1 cup, sliced (150 g)", "1 small (101 g)", "1 large (136 g)", "100 g",
  ]);
  assert.equal(portions[1].grams, 150.4);
});

test("offBrand cleans up Open Food Facts brand names", () => {
  assert.equal(API.offBrand(["Clover Valley", "Other"]), "Clover Valley");
  assert.equal(API.offBrand("Kellogg's, Kellogg"), "Kellogg's");
  assert.equal(API.offBrand("clover-valley"), "Clover Valley");
  assert.equal(API.offBrand("en:trader-joe-s"), "Trader Joe's");
  assert.equal(API.offBrand(""), "");
  assert.equal(API.offBrand(undefined), "");
  assert.equal(API.offBrand([]), "");
});

// ---------- USDA -----------------------------------------------------------------

test("searchUSDA sends the query, key and food types", async (t) => {
  const f = withFetch(t, [{ body: { foods: [] } }]);
  const signal = new AbortController().signal;
  await API.searchUSDA("big mac & fries", { signal, apiKey: "K&Y" });
  const url = new URL(f.requests[0].url);
  assert.equal(url.origin + url.pathname, "https://api.nal.usda.gov/fdc/v1/foods/search");
  assert.equal(url.searchParams.get("api_key"), "K&Y");
  assert.equal(url.searchParams.get("query"), "big mac & fries");
  assert.equal(url.searchParams.get("pageSize"), "40");
  assert.equal(url.searchParams.get("dataType"), "Survey (FNDDS),SR Legacy,Foundation,Branded");
  assert.equal(f.requests[0].options.signal, signal);
});

test("searchUSDA uses DEMO_KEY when no key is set", async (t) => {
  const f = withFetch(t, [{ body: {} }]);
  assert.deepEqual(await API.searchUSDA("banana"), []);
  assert.equal(new URL(f.requests[0].url).searchParams.get("api_key"), "DEMO_KEY");
});

test("searchUSDA shapes results, drops foods without calories and puts plain foods first", async (t) => {
  withFetch(t, [{ body: { foods: [
    usdaFood("BANANA CHIPS", 519, { dataType: "Branded", brandOwner: "Acme Foods" }),
    usdaFood("Mystery", null),
    usdaFood("Bananas, raw", 89),
  ] } }]);
  const foods = await API.searchUSDA("banana");
  assert.deepEqual(foods.map((f) => [f.name, f.brand, f.generic, f.kcal100, f.source]), [
    ["Bananas, raw", "", true, 89, "USDA"],
    ["Banana Chips", "Acme Foods", false, 519, "USDA"],
  ]);
  assert.deepEqual(foods[0].portions, [{ label: "100 g", grams: 100 }]);
});

test("searchUSDA prefers brandName over brandOwner", async (t) => {
  withFetch(t, [{ body: { foods: [usdaFood("Cola", 42, { brandName: "Fizz", brandOwner: "Fizz Corp" })] } }]);
  assert.equal((await API.searchUSDA("cola"))[0].brand, "Fizz");
});

test("searchUSDA tries again once after a server error", async (t) => {
  const f = withFetch(t, [{ status: 503 }, { body: { foods: [usdaFood("Apple", 52)] } }]);
  assert.equal((await API.searchUSDA("apple")).length, 1);
  assert.equal(f.requests.length, 2);
});

test("searchUSDA tries again once after a network error", async (t) => {
  const f = withFetch(t, [new TypeError("Failed to fetch"), { body: { foods: [usdaFood("Apple", 52)] } }]);
  assert.equal((await API.searchUSDA("apple")).length, 1);
  assert.equal(f.requests.length, 2);
});

test("searchUSDA gives up after two failures", async (t) => {
  let f = withFetch(t, [{ status: 500 }, { status: 502 }]);
  await assert.rejects(API.searchUSDA("apple"), /USDA error 502/);
  assert.equal(f.requests.length, 2);

  f = withFetch(t, [new TypeError("Failed to fetch"), new TypeError("Failed to fetch again")]);
  await assert.rejects(API.searchUSDA("apple"), /Failed to fetch again/);
  assert.equal(f.requests.length, 2);
});

test("searchUSDA does not retry when over the rate limit", async (t) => {
  const f = withFetch(t, [{ status: 429 }]);
  await assert.rejects(API.searchUSDA("apple"), /^Error: limit$/);
  assert.equal(f.requests.length, 1);
});

test("searchUSDA does not retry a cancelled search", async (t) => {
  const f = withFetch(t, [abortError()]);
  await assert.rejects(API.searchUSDA("apple"), { name: "AbortError" });
  assert.equal(f.requests.length, 1);
});

// ---------- Open Food Facts ---------------------------------------------------------

test("searchOpenFoodFacts sends the query", async (t) => {
  const f = withFetch(t, [{ body: { hits: [] } }]);
  assert.deepEqual(await API.searchOpenFoodFacts("pain au chocolat"), []);
  const url = new URL(f.requests[0].url);
  assert.equal(url.origin + url.pathname, "https://search.openfoodfacts.org/search");
  assert.equal(url.searchParams.get("q"), "pain au chocolat");
  assert.equal(url.searchParams.get("page_size"), "40");
  assert.match(url.searchParams.get("fields"), /nutriments/);
});

test("searchOpenFoodFacts shapes results", async (t) => {
  withFetch(t, [{ body: { hits: [offHit("GRANOLA BAR", 450, {
    brands: "nature-valley", serving_size: "1 bar (42 g)", serving_quantity: 42, serving_quantity_unit: "g",
  })] } }]);
  assert.deepEqual(await API.searchOpenFoodFacts("granola bar"), [{
    name: "Granola Bar",
    brand: "Nature Valley",
    generic: false,
    kcal100: 450,
    portions: [{ label: "1 bar (42 g)", grams: 42 }, { label: "100 g", grams: 100 }],
    source: "Open Food Facts",
  }]);
});

test("searchOpenFoodFacts prefers the English name", async (t) => {
  withFetch(t, [{ body: { hits: [offHit("Pain au chocolat", 400, { product_name_en: "Chocolate croissant" })] } }]);
  assert.equal((await API.searchOpenFoodFacts("croissant"))[0].name, "Chocolate croissant");
});

test("searchOpenFoodFacts converts kJ when kcal is missing", async (t) => {
  withFetch(t, [{ body: { hits: [{ product_name: "Rice cake", nutriments: { "energy-kj_100g": 1673.6 } }] } }]);
  assert.ok(Math.abs((await API.searchOpenFoodFacts("rice cake"))[0].kcal100 - 400) < 1e-9);
});

test("searchOpenFoodFacts skips foods with no name or impossible calories", async (t) => {
  withFetch(t, [{ body: { hits: [
    { product_name: "No energy", nutriments: {} },
    { product_name: "Too much", nutriments: { "energy-kcal_100g": 1200 } },
    { product_name: "Negative", nutriments: { "energy-kcal_100g": -5 } },
    { product_name: "   ", nutriments: { "energy-kcal_100g": 100 } },
    { nutriments: { "energy-kcal_100g": 100 } },
    { product_name: "No nutriments" },
    offHit("Water", 0),
  ] } }]);
  assert.deepEqual((await API.searchOpenFoodFacts("x")).map((f) => f.name), ["Water"]);
});

test("searchOpenFoodFacts drops duplicates", async (t) => {
  withFetch(t, [{ body: { hits: [offHit("Oat milk", 46), offHit("OAT MILK", 46.2), offHit("Oat milk", 60)] } }]);
  assert.deepEqual((await API.searchOpenFoodFacts("oat milk")).map((f) => f.kcal100), [46, 60]);
});

test("searchOpenFoodFacts builds serving labels", async (t) => {
  withFetch(t, [{ body: { hits: [
    offHit("A", 100, { serving_quantity: 30 }),
    offHit("B", 100, { serving_size: "2 Cookies", serving_quantity: "25.4", serving_quantity_unit: "g" }),
    offHit("C", 100, { serving_size: "1 can (330ml)", serving_quantity: 330, serving_quantity_unit: "ML" }),
    offHit("D", 100, { serving_size: "1 cup", serving_quantity: 8, serving_quantity_unit: "oz" }),
    offHit("E", 100, { serving_size: "huge", serving_quantity: 9000 }),
  ] } }]);
  const labels = Object.fromEntries((await API.searchOpenFoodFacts("x")).map((f) => [f.name, f.portions.map((p) => p.label)]));
  assert.deepEqual(labels, {
    A: ["1 serving (30 g)", "100 g"],
    B: ["2 cookies (25 g)", "100 g"],
    C: ["1 can (330ml)", "100 g"],
    D: ["100 g"],
    E: ["100 g"],
  });
});

test("searchOpenFoodFacts puts foods that match every word first", async (t) => {
  withFetch(t, [{ body: { hits: [offHit("Banana vinegar", 20), offHit("Peanut butter", 600), offHit("Banana bread", 300)] } }]);
  assert.deepEqual((await API.searchOpenFoodFacts("Banana  bread")).map((f) => f.name),
    ["Banana bread", "Banana vinegar", "Peanut butter"]);
});

test("searchOpenFoodFacts throws on an HTTP error", async (t) => {
  withFetch(t, [{ status: 503 }]);
  await assert.rejects(API.searchOpenFoodFacts("x"), /Open Food Facts error 503/);
});

// ---------- searchFood (USDA, then Open Food Facts) -----------------------------------

test("searchFood returns USDA results without asking Open Food Facts", async (t) => {
  const f = withFetch(t, [{ body: { foods: [usdaFood("Apple", 52)] } }]);
  const found = await API.searchFood("apple", { apiKey: "K" });
  assert.deepEqual(found.foods.map((x) => x.name), ["Apple"]);
  assert.equal(found.down, undefined);
  assert.equal(f.requests.length, 1);
  assert.equal(new URL(f.requests[0].url).searchParams.get("api_key"), "K");
});

test("searchFood falls back to Open Food Facts when USDA finds nothing", async (t) => {
  const f = withFetch(t, [{ body: { foods: [] } }, { body: { hits: [offHit("Tim Tam", 500)] } }]);
  const found = await API.searchFood("tim tam");
  assert.deepEqual(found.foods.map((x) => [x.name, x.source]), [["Tim Tam", "Open Food Facts"]]);
  assert.match(f.requests[1].url, /openfoodfacts/);
});

test("searchFood falls back to Open Food Facts when USDA is over its limit", async (t) => {
  withFetch(t, [{ status: 429 }, { body: { hits: [offHit("Apple", 52)] } }]);
  assert.equal((await API.searchFood("apple")).foods.length, 1);
});

test("searchFood says search is down when both fail", async (t) => {
  withFetch(t, [{ status: 429 }, { status: 500 }]);
  assert.deepEqual(await API.searchFood("apple"), { foods: [], down: true });
});

test("searchFood shows 'no results' when USDA finds nothing and Open Food Facts fails", async (t) => {
  withFetch(t, [{ body: { foods: [] } }, { status: 500 }]);
  assert.deepEqual(await API.searchFood("zzz"), { foods: [] });
});

test("searchFood returns null when the search is cancelled", async (t) => {
  withFetch(t, [abortError()]);
  assert.equal(await API.searchFood("apple"), null);

  withFetch(t, [{ body: { foods: [] } }, abortError()]);
  assert.equal(await API.searchFood("apple"), null);

  // cancelled after the answer arrived
  const ctl = new AbortController();
  const real = globalThis.fetch;
  globalThis.fetch = async () => { ctl.abort(); return { ok: true, status: 200, json: async () => ({ foods: [usdaFood("Apple", 52)] }) }; };
  t.after(() => { globalThis.fetch = real; });
  assert.equal(await API.searchFood("apple", { signal: ctl.signal }), null);
});
