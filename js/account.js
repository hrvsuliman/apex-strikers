/* Header account button on every page: "Sign in" when signed out, your picture + a menu when signed in
   (profile, new post, edit profile, settings, reports for mods, sign out). Needs js/supa.js. */
(() => {
  "use strict";
  const { $, esc, icon, toast } = window.Apex;
  const S = window.Supa;
  const sfx = (n) => window.Apex.sfx && window.Apex.sfx.play(n);
  const head = $(".head-in");
  if (!head) return;

  /* ---------- settings that work without an account ---------- */
  const MOTION = "apex.motion";
  const calm = () => { try { return localStorage.getItem(MOTION) === "calm"; } catch (e) { return false; } };
  document.documentElement.classList.toggle("calm", calm());

  if (!S || !S.ready) return;

  const box = document.createElement("div");
  box.className = "acct";
  const anchor = $(".snd", head) || $(".head-dc", head);
  anchor ? anchor.after(box) : head.append(box);

  const CACHE = "apex.me";
  const TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Apex"];
  const ROMAN = ["", "I", "II", "III"];
  const one = (x) => (Array.isArray(x) ? x[0] : x) || null;
  const picOf = (u) => (u.avatar ? S.fileUrl(u.avatar) : u.avatar_url || "");
  const rankOf = (u) => {
    const p = one(u.player);
    return p && TIERS.includes(p.tier) ? p : null;
  };
  const av = (u, cls) => {
    const src = picOf(u);
    return src
      ? `<img class="av ${cls}" data-acc="${esc(u.accent || "")}" src="${esc(src)}" alt="" referrerpolicy="no-referrer" />`
      : `<span class="av av-x ${cls}" data-acc="${esc(u.accent || "")}">${esc((u.display_name || u.username || "?").charAt(0).toUpperCase())}</span>`;
  };
  const isMod = (u) => !u.banned && ["mod", "admin", "owner"].includes(u.role);
  const onForum = () => document.body.dataset.page === "forum";

  let me = null, unread = 0;
  try { me = JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch (e) {}

  const paint = () => {
    if (!S.signedIn()) {
      box.innerHTML = `<button type="button" class="btn btn-sm btn-line acct-in" data-signin>${icon("user")}<span>Sign in</span></button>`;
      return;
    }
    if (!me) {
      box.innerHTML = `<span class="av acct-av skel" aria-hidden="true"></span>`;
      return;
    }
    const r = rankOf(me);
    const prof = `profile.html?u=${encodeURIComponent(me.username)}`;
    box.innerHTML = `<div class="bell"><button type="button" class="bell-btn" aria-haspopup="dialog" aria-expanded="false" aria-label="Notifications">${icon("bell")}<span class="bell-n"${unread ? "" : " hidden"}>${unread > 99 ? "99+" : unread}</span></button><div class="bell-panel" role="dialog" aria-label="Notifications" hidden></div></div>
      <button type="button" class="acct-btn" aria-haspopup="menu" aria-expanded="false" aria-label="Your account">${av(me, "acct-av")}</button>
      <div class="acct-menu" role="menu" hidden>
        <a class="acct-me" href="${prof}" role="menuitem">${av(me, "lg")}<span><b>${esc(me.display_name || me.username)}</b><span class="kicker">@${esc(me.username)}</span>${r ? `<span class="kicker acct-rank"><img class="rk sm" src="media/ranks/${r.tier.toLowerCase()}.webp" alt="" />${esc(r.tier)}${r.tier !== "Apex" && r.division ? " " + ROMAN[r.division] : ""} · ${r.points} LP</span>` : ""}</span></a>
        <a href="${prof}" role="menuitem">${icon("user")}My profile</a>
        <a href="forum.html?compose=1" role="menuitem" data-compose>${icon("plus")}New post</a>
        <a href="${prof}&edit=1" role="menuitem" data-edit-profile>${icon("edit")}Edit profile</a>
        ${isMod(me) ? `<a href="forum.html?tab=reports" role="menuitem" data-reports>${icon("flag")}Reports</a>` : ""}
        <button type="button" role="menuitem" data-settings>${icon("sliders")}Settings</button>
        <button type="button" role="menuitem" class="acct-out" data-signout>${icon("logout")}Sign out</button>
      </div>`;
  };

  const load = async () => {
    if (!S.signedIn()) return (me = null), sessionStorage.removeItem(CACHE), paint();
    const u = await S.user();
    if (!u) return (me = null), sessionStorage.removeItem(CACHE), paint();
    for (let i = 0; i < 3; i++) {
      const rows = await S.db(`profiles?select=username,display_name,avatar,avatar_url,accent,role,banned,player:players(tier,division,points)&id=eq.${u.id}`).catch(() => null);
      if (rows && rows[0]) {
        me = rows[0];
        try { sessionStorage.setItem(CACHE, JSON.stringify(me)); } catch (e) {}
        break;
      }
      await new Promise((r) => setTimeout(r, 700)); // the profile is made a moment after the first login
    }
    paint();
    countNow();
  };

  /* ---------- the menu ---------- */
  const menu = () => $(".acct-menu", box);
  const btn = () => $(".acct-btn", box);
  const setOpen = (open) => {
    const m = menu(), b = btn();
    if (!m || !b) return;
    m.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
    if (open) requestAnimationFrame(() => m.classList.add("in")), sfx("open");
    else m.classList.remove("in");
  };
  box.addEventListener("click", async (e) => {
    if (e.target.closest("[data-signin]")) return S.signIn();
    if (e.target.closest(".acct-btn")) return setBell(false), setOpen(menu().hidden);
    if (e.target.closest(".bell-btn")) return setOpen(false), setBell(panel().hidden);
    if (e.target.closest(".bell-panel")) return;
    const item = e.target.closest(".acct-menu a, .acct-menu button");
    if (!item) return;
    setOpen(false);
    if (item.hasAttribute("data-signout")) {
      e.preventDefault();
      await S.signOut();
      sessionStorage.removeItem(CACHE);
      toast("Signed out");
      location.reload();
    } else if (item.hasAttribute("data-settings")) {
      openSettings();
    } else if (onForum() && (item.hasAttribute("data-compose") || item.hasAttribute("data-reports"))) {
      // already on the forum: let forum.js handle it without a reload
      e.preventDefault();
      document.dispatchEvent(new CustomEvent("apex:forum", { detail: item.hasAttribute("data-compose") ? "compose" : "reports" }));
    }
  });
  document.addEventListener("click", (e) => !box.contains(e.target) && (menu() && !menu().hidden && setOpen(false), panel() && !panel().hidden && setBell(false)));
  addEventListener("keydown", (e) => e.key === "Escape" && (menu() && !menu().hidden ? (setOpen(false), btn().focus()) : panel() && !panel().hidden && setBell(false)));

  /* ---------- notifications ---------- */
  const panel = () => $(".bell-panel", box);
  const badge = () => {
    const n = $(".bell-n", box);
    if (!n) return;
    n.hidden = !unread;
    n.textContent = unread > 99 ? "99+" : String(unread);
  };
  const countNow = async () => {
    if (!me || document.hidden) return;
    try {
      const n = await S.rpc("unread_count");
      if (typeof n === "number" && n !== unread) {
        if (n > unread && unread >= 0) sfx("select");
        unread = n;
        badge();
      }
    } catch (e) {}
  };
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return "now";
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    return `${Math.floor(s / 86400)}d`;
  };
  const snip = (t) => {
    t = String(t || "").replace(/\s+/g, " ").trim();
    return t.length > 70 ? t.slice(0, 67) + "..." : t;
  };
  const LINE = {
    like: (w, n) => `${w}${n} liked your post`,
    comment: (w, n) => `${w}${n} commented on your post`,
    reply: (w, n) => `${w}${n} commented on a post you follow`,
    follow: (w) => `${w} followed you`,
    post: (w) => `${w} posted`,
    idea: () => "Your idea made the progress board",
  };
  const row = (x) => {
    const a = one(x.actor) || {};
    const p = one(x.post);
    const g = one(x.progress);
    const who = `<b>${esc(a.display_name || a.username || "Someone")}</b>`;
    const more = x.count > 1 ? ` and ${x.count - 1} other${x.count > 2 ? "s" : ""}` : "";
    const href = x.kind === "follow" ? `profile.html?u=${encodeURIComponent(a.username || "")}` : x.kind === "idea" ? `progress.html#item-${x.progress_id}` : `forum.html?p=${x.post_id}`;
    const extra = x.kind === "idea" ? (g ? g.title : "") : p ? snip(p.body) : "";
    return `<a class="bell-row${x.read ? "" : " new"}" href="${href}">${x.kind === "idea" ? `<span class="av sm bell-ic">${icon("star")}</span>` : av(a, "sm")}
      <span class="bell-txt"><span>${(LINE[x.kind] || LINE.post)(who, more)}</span>${extra ? `<span class="bell-snip">${esc(extra)}</span>` : ""}</span>
      <span class="kicker">${ago(x.created_at)}</span></a>`;
  };
  const loadList = async () => {
    const p = panel();
    p.innerHTML = `<div class="bell-head"><b>Notifications</b></div><div class="bell-list"><p class="muted small bell-empty">Loading...</p></div>`;
    try {
      const list = (await S.db("notifications?select=id,kind,count,read,created_at,post_id,progress_id,actor:profiles!actor(username,display_name,avatar_url,avatar,accent),post:posts(id,body),progress:progress(id,title)&order=created_at.desc&limit=40")) || [];
      $(".bell-list", p).innerHTML = list.length
        ? list.map(row).join("")
        : `<div class="bell-empty">${icon("bell")}<b>Nothing yet</b><span class="muted small">Likes, comments and new followers show up here.</span></div>`;
      if (list.some((x) => !x.read)) {
        await S.db("notifications?read=eq.false", { method: "PATCH", body: { read: true } }).catch(() => null);
        unread = 0;
        badge();
      }
    } catch (e) {
      $(".bell-list", p).innerHTML = `<p class="muted small bell-empty">Couldn't load them. Try again.</p>`;
    }
  };
  const setBell = (open) => {
    const p = panel(), b = $(".bell-btn", box);
    if (!p || !b) return;
    p.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
    if (open) requestAnimationFrame(() => p.classList.add("in")), sfx("open"), loadList();
    else p.classList.remove("in");
  };
  setInterval(countNow, 60000);
  document.addEventListener("visibilitychange", countNow);

  /* ---------- settings ---------- */
  const openSettings = () => {
    if ($(".modal")) return;
    const sound = () => { const s = $(".snd"); return !s || s.getAttribute("aria-pressed") !== "false"; };
    const m = document.createElement("div");
    m.className = "modal";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-label", "Settings");
    const row = (key, title, text, on) => `<label class="set-row"><span><b>${title}</b><span class="muted">${text}</span></span><input type="checkbox" class="switch" data-set="${key}" ${on ? "checked" : ""} /></label>`;
    m.innerHTML = `<div class="sheet">
      <header class="sheet-head"><div><p class="kicker">This browser</p><h2 class="display">Settings</h2></div><button type="button" class="ibtn" data-x aria-label="Close">${icon("close")}</button></header>
      <div class="sheet-body">
        <div class="set-list">
          ${row("sound", "Sounds", "Little clicks when you hover and press things.", sound())}
          ${row("calm", "Calm motion", "Turns off the big page animations and blur.", calm())}
        </div>
        ${me ? `<div class="set-list">
          <a class="set-row" href="profile.html?u=${encodeURIComponent(me.username)}&edit=1"><span><b>Profile</b><span class="muted">Name, picture, banner, color and bio.</span></span>${icon("right")}</a>
          <a class="set-row" href="profile.html?u=${encodeURIComponent(me.username)}"><span><b>Roblox account</b><span class="muted">Link it on your profile to show your in-game rank.</span></span>${icon("right")}</a>
          <button type="button" class="set-row" data-signout><span><b>Sign out</b><span class="muted">Signed in as @${esc(me.username)} with Discord.</span></span>${icon("logout")}</button>
        </div>` : ""}
      </div>
    </div>`;
    const close = () => {
      m.classList.remove("in");
      setTimeout(() => m.remove(), 200);
      document.documentElement.style.overflow = "";
      removeEventListener("keydown", key);
    };
    const key = (e) => e.key === "Escape" && close();
    m.addEventListener("click", async (e) => {
      if (e.target === m || e.target.closest("[data-x]")) return close();
      if (e.target.closest("[data-signout]")) {
        await S.signOut();
        sessionStorage.removeItem(CACHE);
        location.reload();
      }
    });
    m.addEventListener("change", (e) => {
      const k = e.target.dataset.set;
      if (k === "sound") {
        const s = $(".snd");
        if (s && sound() !== e.target.checked) s.click();
      }
      if (k === "calm") {
        try { localStorage.setItem(MOTION, e.target.checked ? "calm" : "full"); } catch (err) {}
        document.documentElement.classList.toggle("calm", e.target.checked);
      }
    });
    document.body.append(m);
    document.documentElement.style.overflow = "hidden";
    addEventListener("keydown", key);
    requestAnimationFrame(() => m.classList.add("in"));
    sfx("open");
  };

  // forum.js tells us when the profile changes (name, picture...)
  document.addEventListener("apex:me", (e) => {
    me = { ...(me || {}), ...e.detail };
    try { sessionStorage.setItem(CACHE, JSON.stringify(me)); } catch (err) {}
    paint();
  });

  if (S.loginError && !onForum()) toast(`Discord login didn't work: ${S.loginError}`);
  paint();
  load();
})();
