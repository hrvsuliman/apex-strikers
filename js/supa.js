/* Tiny Supabase client for the forum: Discord login, database (REST) and file uploads. No SDK needed. */
(() => {
  "use strict";
  const C = (window.APEX_CONFIG && window.APEX_CONFIG.supabase) || {};
  const BASE = String(C.url || "").replace(/\/+$/, "");
  const KEY = C.anonKey || "";
  const ready = !!(BASE && KEY);
  const SKEY = "apex.forum.session";

  const load = () => { try { return JSON.parse(localStorage.getItem(SKEY)); } catch (e) { return null; } };
  let session = load();
  const save = (s) => {
    session = s;
    try { s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY); } catch (e) {}
  };

  // Coming back from Discord: the login tokens arrive in the address bar after #, take them and clean the URL
  // A failed login comes back as ?error=... (and sometimes #error=...): show it once, then clean the address bar
  let loginError = null;
  const cleanSearch = () => {
    const q = new URLSearchParams(location.search);
    ["error", "error_code", "error_description"].forEach((k) => q.delete(k));
    return q.toString() ? "?" + q : "";
  };
  if (ready) {
    const h = new URLSearchParams(location.hash.slice(1));
    const q = new URLSearchParams(location.search);
    if (h.get("access_token")) {
      save({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_at: Date.now() / 1000 + Number(h.get("expires_in") || 3600) });
      history.replaceState(null, "", location.pathname + cleanSearch());
    } else if (h.get("error") || q.get("error")) {
      loginError = h.get("error_description") || q.get("error_description") || h.get("error") || q.get("error");
      history.replaceState(null, "", location.pathname + cleanSearch());
    }
  }

  let refreshing = null;
  const token = async () => {
    if (!session) return null;
    if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
    refreshing ||= fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.access_token) {
          save({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || Date.now() / 1000 + (d.expires_in || 3600), user: session && session.user });
          return session.access_token;
        }
        save(null);
        return null;
      })
      .catch(() => (session ? session.access_token : null))
      .finally(() => (refreshing = null));
    return refreshing;
  };
  const headers = async (extra = {}) => {
    const t = await token();
    return { apikey: KEY, ...(t ? { Authorization: `Bearer ${t}` } : {}), ...extra }; // the key alone = a visitor; works with old anon keys and new publishable keys
  };
  const fail = async (r) => {
    let msg = "";
    try {
      const j = await r.json();
      msg = j.message || j.msg || j.error_description || j.error || "";
    } catch (e) {}
    return Object.assign(new Error(msg || r.statusText || "Request failed"), { status: r.status });
  };

  // Database: PostgREST paths like "posts?select=*&order=created_at.desc"
  const db = async (path, { method = "GET", body, prefer } = {}) => {
    const r = await fetch(`${BASE}/rest/v1/${path}`, {
      method,
      headers: await headers({ ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(prefer ? { Prefer: prefer } : {}) }),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw await fail(r);
    return r.status === 204 ? null : r.json().catch(() => null);
  };
  const rpc = (fn, args) => db(`rpc/${fn}`, { method: "POST", body: args || {} });

  // Files go to the public "forum" bucket, always inside the uploader's own folder
  const upload = async (path, blob) => {
    const r = await fetch(`${BASE}/storage/v1/object/forum/${path}`, {
      method: "POST",
      headers: await headers({ "Content-Type": blob.type || "application/octet-stream", "cache-control": "max-age=31536000", "x-upsert": "false" }),
      body: blob,
    });
    if (!r.ok) throw await fail(r);
    return path;
  };
  const removeFiles = async (paths) => {
    if (!paths || !paths.length) return;
    try {
      await fetch(`${BASE}/storage/v1/object/forum`, { method: "DELETE", headers: await headers({ "Content-Type": "application/json" }), body: JSON.stringify({ prefixes: paths }) });
    } catch (e) {}
  };
  const fileUrl = (path) => `${BASE}/storage/v1/object/public/forum/${String(path).split("/").map(encodeURIComponent).join("/")}`;

  const user = async () => {
    if (!session) return null;
    if (session.user && session.user.id) return session.user;
    const r = await fetch(`${BASE}/auth/v1/user`, { headers: await headers() });
    if (!r.ok) {
      if (r.status === 401 || r.status === 403) save(null);
      return null;
    }
    const u = await r.json();
    session.user = { id: u.id };
    save(session);
    return session.user;
  };
  const signIn = () => {
    location.href = `${BASE}/auth/v1/authorize?provider=discord&redirect_to=${encodeURIComponent(location.origin + location.pathname + cleanSearch())}`;
  };
  const signOut = async () => {
    try { await fetch(`${BASE}/auth/v1/logout`, { method: "POST", headers: await headers() }); } catch (e) {}
    save(null);
  };

  window.Supa = { ready, db, rpc, upload, removeFiles, fileUrl, user, signIn, signOut, loginError, signedIn: () => !!session };
})();
