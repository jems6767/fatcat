// FAT CAT settings. Fill these in (see SETUP.md).
// These values end up in public code on GitHub Pages, and that is OK:
// the Supabase "anon public" key is meant to be public, and the database rules
// protect everyone's data. NEVER put the "service_role" / secret key here.
window.FATCAT_CONFIG = {
  // Supabase > Project Settings > API (or Data API) > Project URL
  SUPABASE_URL: "https://hsayfjqrzljrxleeoqak.supabase.co",

  // Supabase > Project Settings > API Keys > "anon public" (or "publishable") key
  SUPABASE_ANON_KEY: "sb_publishable_ytX9jcjb60QxIv71jsdLGg_2FP3nuec",

  // Free key from https://fdc.nal.usda.gov/api-key-signup (DEMO_KEY works, but only ~10 searches/hour)
  USDA_API_KEY: "DEMO_KEY",

  // Behind the scenes, username "alice" logs in as "alice@<EMAIL_DOMAIN>".
  // No email is ever sent. Use your GitHub Pages address, e.g. "yourname.github.io".
  // Don't change this once people have signed up, or their logins stop working.
  EMAIL_DOMAIN: "jems6767.github.io",
};
