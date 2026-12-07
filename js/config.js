// Site settings. Everything else (sneaks, links, home text) lives in data/site.json and is edited on admin.html.
window.APEX_CONFIG = {
  // GitHub repo the admin panel publishes to
  repo: "hrvsuliman/apex-strikers",
  branch: "main",

  // where applications are sent
  api: "https://script.google.com/macros/s/AKfycbz_wtnr8nmCj2kFRM4H0XnGX8TlaqgqiROQimn2sJrgAnXQcXlZA5PK5LXyNKa5wUdiqw/exec",

  // Used until data/site.json has a Discord link
  discord: "https://discord.gg/apexstrikers",

  // Forum database (Supabase project URL + its public "anon" key, both safe to be public). Empty = "forum opens soon".
  // short links that show a proper preview in Discord (Cloudflare worker); empty = plain site links
  share: "https://apex.hrv-suliman.workers.dev",

  supabase: { url: "https://sqaedwoatbzieqklarlb.supabase.co", anonKey: "sb_publishable_r-TDFg_4nl18iRD9jP2RMQ_kT5Xvq_A" },
};
