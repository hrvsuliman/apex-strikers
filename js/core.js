/* Shared by every page: helpers, icons, site data, header and footer. */
(() => {
  "use strict";
  const CFG = window.APEX_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  /* ── Icons: line icons are 24px, square caps, miter joins. Brand marks are filled. ── */
  const LINE = {
    arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    out: '<path d="M7 17 17 7M8 7h9v9"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    close: '<path d="m5 5 14 14M19 5 5 19"/>',
    menu: '<path d="M3 7h18M3 12h18M3 17h18"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    minus: '<path d="M4 12h16"/>',
    copy: '<path d="M8 8h12v12H8z"/><path d="M16 8V4H4v12h4"/>',
    image: '<path d="M3 4h18v16H3z"/><path d="m3 16 5-5 4 4 3-3 6 6"/><path d="M15 8h.01"/>',
    play: '<path d="M7 4v16l13-8z"/>',
    book: '<path d="M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z"/><path d="M12 7v14"/>',
    link: '<path d="M10 14 14 10"/><path d="M9 7 11 5a4 4 0 0 1 6 0l2 2a4 4 0 0 1 0 6l-2 2"/><path d="m15 17-2 2a4 4 0 0 1-6 0l-2-2a4 4 0 0 1 0-6l2-2"/>',
    info: '<path d="M3 3h18v18H3z"/><path d="M12 11v6M12 7h.01"/>',
    lock: '<path d="M5 11h14v10H5z"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>',
    search: '<path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z"/><path d="m20 20-4.8-4.8"/>',
    pin: '<path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/>',
    film: '<path d="M3 4h18v16H3zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
    stack: '<path d="M7 3h14v14"/><path d="M3 7h14v14H3z"/>',
    send: '<path d="M21 3 10 14"/><path d="M21 3 14 21l-4-7-7-4z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
    upload: '<path d="M12 16V4M6 10l6-6 6 6M4 20h16"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    up: '<path d="m5 15 7-7 7 7"/>',
    down: '<path d="m5 9 7 7 7-7"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    logout: '<path d="M10 4H4v16h6M16 8l4 4-4 4M20 12H9"/>',
    user: '<path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0"/>',
    flag: '<path d="M5 21V4h12l-2 4 2 4H5"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    bellOff: '<path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8M10 21h4M3 3l18 18"/>',
    save: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h8V4M8 20v-6h8v6"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
    sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5M19 7a7 7 0 0 1 0 10"/>',
    mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
    star: '<path d="m12 3 2.8 5.9 6.2.8-4.6 4.3 1.2 6.2L12 17.2 6.4 20.2l1.2-6.2L3 9.7l6.2-.8z"/>',
    heart: '<path d="M12 20 4.2 12.2a4.6 4.6 0 0 1 6.5-6.5L12 7l1.3-1.3a4.6 4.6 0 0 1 6.5 6.5z"/>',
    chat: '<path d="M4 4h16v12H9l-5 4z"/>',
    ban: '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8"/>',
    eyeoff: '<path d="M2 12s4-7 10-7c2 0 3.7.8 5.1 1.8M22 12s-4 7-10 7c-2 0-3.7-.8-5.1-1.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><path d="M15 4v4M9 10v4M17 16v4"/>',
    poll: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  };
  const FILL = {
    heartFill: '<path d="M12 21 3.5 12.5a5.1 5.1 0 0 1 7.2-7.2L12 6.6l1.3-1.3a5.1 5.1 0 0 1 7.2 7.2z"/>',
    discord: '<path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.86-.6 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .09-.03c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1 0-.12l.37-.3a.07.07 0 0 1 .08-.01c3.93 1.8 8.18 1.8 12.06 0a.07.07 0 0 1 .08.01l.37.3a.08.08 0 0 1 0 .12c-.6.35-1.22.65-1.88.9a.08.08 0 0 0-.04.1c.36.7.77 1.37 1.23 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/>',
    roblox: '<path d="M5.2 2 2 18.8 18.8 22 22 5.2zm8.4 12.7-4.3-.9.9-4.3 4.3.9z"/>',
    youtube: '<path d="M1.5 5h21v14h-21zm8 3.5v7l6-3.5z" fill-rule="evenodd"/>',
    tiktok: '<path d="M14 2h3.2c.3 2.4 1.8 3.9 4.3 4.1v3.3a7.6 7.6 0 0 1-4.3-1.4v6.9a6.2 6.2 0 1 1-6.2-6.2c.3 0 .6 0 .9.1v3.4a2.9 2.9 0 1 0 2.1 2.8z"/>',
    x: '<path d="M17.8 3h3.3l-7.2 8.2L22.4 21h-6.6l-5.2-6.8L4.6 21H1.3l7.7-8.8L.9 3h6.8l4.7 6.2zm-1.2 16h1.8L7.1 4.9H5.1z"/>',
    twitch: '<path d="M4 2 2 6v14h5v3h3l3-3h4l5-5V2zm16 12-3 3h-5l-3 3v-3H5V4h15zM15 7h2v6h-2zm-5 0h2v6h-2z"/>',
    instagram: '<path d="M3 3h18v18H3zm2 2v14h14V5zm7 3.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm0 2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM16 6.5h2v2h-2z" fill-rule="evenodd"/>',
    kick: '<path d="M3 3h6v6h2V7h2V5h2V3h6v6h-2v2h-2v2h2v2h2v6h-6v-2h-2v-2h-2v-2H9v6H3z"/>',
  };
  FILL.community = FILL.roblox;
  const icon = (name, cls = "") => {
    if (FILL[name]) return `<svg class="i i-fill ${cls}" viewBox="0 0 24 24" aria-hidden="true">${FILL[name]}</svg>`;
    return `<svg class="i i-line ${cls}" viewBox="0 0 24 24" aria-hidden="true">${LINE[name] || LINE.link}</svg>`;
  };
  const EMBLEM =
    '<svg class="emblem" viewBox="0 0 100 100" aria-hidden="true"><path d="M52.59 8.88L91.16 36.9L76.89 41.54L52.59 23.88ZM92.76 41.83L78.03 87.17L69.21 75.04L78.49 46.46ZM73.84 90.21L26.16 90.21L34.98 78.08L65.02 78.08ZM21.97 87.17L7.24 41.83L21.51 46.46L30.79 75.04ZM8.84 36.9L47.41 8.88L47.41 23.88L23.11 41.54Z"/><path d="M50 34L68.07 47.13L61.17 68.37L38.83 68.37L31.93 47.13Z"/></svg>';

  /* ── Small helpers ── */
  const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const fmtDate = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? `${m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : "";
  };
  const host = (url) => {
    try {
      const u = new URL(url);
      return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
    } catch (e) {
      return "";
    }
  };
  const pad3 = (n) => String(n).padStart(3, "0");
  const isUrl = (v) => /^https?:\/\//i.test(String(v || ""));
  // Media paths in site.json are relative to the site root; the admin panel swaps in local previews before publishing.
  let resolver = (p) => p;
  const media = (p) => (p ? resolver(p) : "");
  const setResolver = (fn) => (resolver = fn);

  let toastT;
  const toast = (msg) => {
    let t = $("#toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.className = "toast";
      t.setAttribute("role", "status");
      document.body.append(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("show"), 3000);
  };
  const copy = async (text, msg = "Copied") => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast(msg);
  };
  // Images fade in once they've loaded instead of popping in line by line
  const fadeImages = (root = document) =>
    $$("img.fade:not(.in)", root).forEach((img) => {
      const on = () => img.classList.add("in");
      if (img.complete && img.naturalWidth) on();
      else img.addEventListener("load", on, { once: true }), img.addEventListener("error", on, { once: true });
    });

  /* ── Data ── */
  // home.logo / heroImage / keyArt: missing = keep the art the page ships with, "" = removed in the admin
  const EMPTY = { home: { tagline: "", intro: "" }, links: [], sneaks: [] };
  const normalize = (d) => {
    d = d && typeof d === "object" ? d : {};
    d.home = Object.assign({ tagline: "", intro: "" }, d.home || {});
    d.links = Array.isArray(d.links) ? d.links : [];
    d.sneaks = Array.isArray(d.sneaks) ? d.sneaks : [];
    d.sneaks.forEach((s) => (s.media = Array.isArray(s.media) ? s.media : []));
    return d;
  };
  let dataP = null;
  const load = () =>
    (dataP ||= fetch(`data/site.json?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : EMPTY))
      .catch(() => EMPTY)
      .then(normalize));

  // Newest first, pinned on top. Numbers count up from the oldest sneak (#001).
  const byDate = (a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id).localeCompare(String(b.id));
  const sneaksOf = (d) => {
    const live = d.sneaks.filter((s) => !s.hidden);
    const nums = new Map([...live].sort(byDate).map((s, i) => [s.id, i + 1]));
    const list = [...live].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || byDate(b, a));
    return { list, num: (s) => nums.get(s.id) || 0 };
  };
  const linksOf = (d) => d.links.filter((l) => !l.hidden && isUrl(l.url));
  const linkBy = (d, kind) => linksOf(d).find((l) => l.icon === kind);

  /* ── Applications backend ── */
  // Open/closed rarely changes, so one answer is reused for 2 minutes per visitor (fewer requests on busy days)
  let infoP = null;
  const INFO_KEY = "apex.info";
  const info = () =>
    (infoP ||= (() => {
      if (!CFG.api) return Promise.resolve(null);
      try {
        const c = JSON.parse(sessionStorage.getItem(INFO_KEY) || "null");
        if (c && Date.now() - c.t < 120000) return Promise.resolve(c.d);
      } catch (e) {}
      return fetch(`${CFG.api}?action=info`)
        .then((r) => r.json())
        .then((d) => {
          const ok = d && d.ok && d.v >= 2 ? d : null;
          if (ok) try { sessionStorage.setItem(INFO_KEY, JSON.stringify({ t: Date.now(), d: ok })); } catch (e) {}
          return ok;
        })
        .catch(() => null);
    })());
  // text/plain so the browser skips the CORS preflight (Apps Script can't answer those).
  // When the server says it's busy (or Google answers with an error page instead of data), nothing was saved,
  // so it quietly tries again up to twice. A lost connection is NOT retried: the first send may have gone through.
  const post = async (body, { retries = 2 } = {}) => {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 30000);
        const r = await fetch(CFG.api, { method: "POST", body: JSON.stringify(body), signal: ctrl.signal });
        clearTimeout(timer);
        res = await r.json().catch(() => ({ ok: false, busy: true, error: "The server is busy. Try again in a moment." }));
      } catch (e) {
        return { ok: false, error: e.name === "AbortError" ? "The server took too long to answer. Check your status below before sending again." : "Couldn't reach the server. Check your connection and try again." };
      }
      if (!res.busy || attempt >= retries) return res;
      await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1)));
    }
  };

  /* ── Cards ── */
  const thumbOf = (s) => {
    const m = s.media[0];
    return m ? media(m.thumb || m.poster || m.src) : "";
  };
  const sneakCard = (s, n, tag = "a") => {
    const t = thumbOf(s);
    const vids = s.media.some((m) => m.type === "video");
    const attrs = tag === "a" ? `href="sneaks.html?s=${encodeURIComponent(s.id)}"` : `type="button"`;
    return `<${tag} class="card sneak-card" data-id="${esc(s.id)}" ${attrs}>
      <div class="card-media">
        ${t ? `<img class="fade" src="${esc(t)}" alt="" loading="lazy" decoding="async" />` : `<div class="ph">${icon("image")}</div>`}
        ${s.pinned ? `<span class="badge inv">${icon("pin")}Pinned</span>` : ""}
        ${vids ? `<span class="badge r">${icon("play")}Video</span>` : s.media.length > 1 ? `<span class="badge r">${icon("stack")}${s.media.length}</span>` : ""}
      </div>
      <div class="card-body">
        <div class="card-meta kicker"><span>#${pad3(n)}</span><span>${esc(fmtDate(s.date))}</span>${s.tag ? `<span>${esc(s.tag)}</span>` : ""}</div>
        <h3 class="card-title">${esc(s.title || "Untitled")}</h3>
        ${s.text ? `<p class="card-text">${esc(s.text)}</p>` : ""}
      </div>
    </${tag}>`;
  };
  const skelCards = (n) =>
    Array.from({ length: n }, () => `<div class="card skel" aria-hidden="true"><div class="card-media"></div><div class="card-body"><div class="bar w30"></div><div class="bar w60"></div></div></div>`).join("");
  const linkCard = (l) => {
    const img = media(l.image);
    return `<a class="card link-card" href="${esc(l.url)}" target="_blank" rel="noopener">
      <div class="card-media">${img ? `<img class="fade" src="${esc(img)}" alt="" loading="lazy" decoding="async" />` : `<div class="ph">${icon(l.icon || "link")}</div>`}</div>
      <div class="card-body">
        <div>
          <h3 class="display">${esc(l.label)}</h3>
          ${l.text ? `<p>${esc(l.text)}</p>` : ""}
          <span class="host kicker">${esc(host(l.url))}</span>
        </div>
        <span class="go">${icon("out")}</span>
      </div>
    </a>`;
  };

  /* ── Header + footer ── */
  const page = document.body.dataset.page;
  $$(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.nav === page));
  const head = $(".site-head");
  const menuBtn = $(".menu-btn");
  const nav = $("#nav");
  if (menuBtn && nav) {
    // full-screen menu on phones: links come in one after another, Discord button at the bottom
    $$("a", nav).forEach((a, i) => a.style.setProperty("--i", i));
    nav.insertAdjacentHTML("beforeend", `<div class="nav-foot"><a class="btn btn-line" data-link="discord" data-icon="discord" href="#" target="_blank" rel="noopener">Join the Discord</a></div>`);
    const set = (open) => {
      nav.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.innerHTML = icon(open ? "close" : "menu");
      document.documentElement.style.overflow = open ? "hidden" : "";
      window.Apex.sfx?.play(open ? "open" : "close");
      if (open) head.classList.remove("hide");
    };
    menuBtn.addEventListener("click", () => set(!nav.classList.contains("open")));
    nav.addEventListener("click", (e) => e.target.closest("a") && set(false));
    addEventListener("keydown", (e) => e.key === "Escape" && nav.classList.contains("open") && set(false));
    matchMedia("(min-width: 761px)").addEventListener("change", (e) => e.matches && set(false));
  }

  /* ── Motion ── */
  // Header slides away while reading down the page and comes back when scrolling up
  if (head && page !== "admin") {
    let lastY = scrollY, busy = false;
    addEventListener(
      "scroll",
      () => {
        if (busy) return;
        busy = true;
        requestAnimationFrame(() => {
          const y = Math.max(0, scrollY);
          if (!(nav && nav.classList.contains("open")) && Math.abs(y - lastY) > 4) head.classList.toggle("hide", y > lastY && y > 240);
          lastY = y;
          busy = false;
        });
      },
      { passive: true }
    );
    head.addEventListener("focusin", () => head.classList.remove("hide"));
  }
  // Scroll reveals. [data-stagger] containers reveal their children one after another.
  const io =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          (entries) =>
            entries.forEach((e) => {
              if (!e.isIntersecting) return;
              const el = e.target;
              el.classList.add("in");
              io.unobserve(el);
              const i = Number(getComputedStyle(el).getPropertyValue("--i")) || 0;
              setTimeout(() => el.classList.add("rv-done"), 1000 + i * 80);
            }),
          { rootMargin: "0px 0px -6% 0px", threshold: 0.08 }
        )
      : null;
  const within = (root, sel) => [...(root.matches && root.matches(sel) ? [root] : []), ...$$(sel, root)];
  const reveal = (root = document) => {
    within(root, "[data-stagger]").forEach((box) => {
      const per = Number(box.dataset.stagger) || 3;
      [...box.children].forEach((c, i) => {
        c.classList.add("rv");
        c.style.setProperty("--i", i % per);
      });
    });
    within(root, ".rv, .rv-title, .rv-wipe")
      .filter((el) => !el.classList.contains("in"))
      .forEach((el) => (io ? io.observe(el) : el.classList.add("in", "rv-done")));
  };
  // Numbers count up from zero the first time they show
  const countUp = (el, n, fmt = String) => {
    if (!n) return void (el.textContent = fmt(n));
    const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / 900);
      el.textContent = fmt(Math.round(n * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  // The ticker only runs while it's on screen
  $$(".ticker").forEach((t) => {
    if (!("IntersectionObserver" in window)) return;
    new IntersectionObserver(([e]) => t.classList.toggle("paused", !e.isIntersecting)).observe(t);
  });
  reveal();
  $$("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));
  $$("[data-emblem]").forEach((el) => el.insertAdjacentHTML("afterbegin", EMBLEM));
  $$("[data-link=discord]").forEach((a) => (a.href = CFG.discord));
  const year = $("#year");
  if (year) year.textContent = new Date().getFullYear();

  load().then((d) => {
    // Sneaks can be switched off from the admin (Home tab); everything marked data-sneaks follows it
    document.documentElement.classList.toggle("show-sneaks", !!d.home.showSneaks);
    if (page === "sneaks" && !d.home.showSneaks) return location.replace("./");
    const dc = linkBy(d, "discord");
    if (dc) $$("[data-link=discord]").forEach((a) => (a.href = dc.url));
    const foot = $("#footLinks");
    if (foot) {
      const ls = linksOf(d);
      foot.hidden = !ls.length;
      foot.insertAdjacentHTML("beforeend", ls.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${icon(l.icon || "link")}${esc(l.label)}</a>`).join(""));
    }
    // Owner: Roblox profile + Discord name (Discord has no profile links by name, so it copies)
    const own = $("#footOwner");
    const o = d.owner || {};
    if (own && (o.roblox || o.discord)) {
      own.hidden = false;
      own.insertAdjacentHTML(
        "beforeend",
        (o.roblox && isUrl(o.roblox) ? `<a href="${esc(o.roblox)}" target="_blank" rel="noopener">${icon("roblox")}${esc(o.name || "Owner")} on Roblox</a>` : "") +
          (o.discord ? `<button type="button" class="foot-copy" data-copy="${esc(o.discord)}" title="Copy Discord username">${icon("discord")}@${esc(o.discord)}<span class="kicker">Copy</span></button>` : "")
      );
      own.addEventListener("click", (e) => {
        const b = e.target.closest("[data-copy]");
        if (b) copy(b.dataset.copy, "Discord name copied");
      });
    }
  });

  window.Apex = { CFG, $, $$, esc, icon, EMBLEM, fmtDate, host, pad3, isUrl, media, setResolver, toast, copy, fadeImages, load, normalize, sneaksOf, linksOf, linkBy, info, post, sneakCard, skelCards, linkCard, reveal, countUp };
})();
