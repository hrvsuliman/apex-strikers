/* Home page: a small look into the forum. Hot = best voted posts of the last two weeks, New = the latest. */
(() => {
  "use strict";
  const { $, esc, icon, reveal, fadeImages } = window.Apex;
  const S = window.Supa;
  const sec = $("#forumPeek"), grid = $("#peekGrid"), tabs = $("#peekTabs");
  if (!sec || !S || !S.ready) return;

  const WHO = "who:profiles!author(username,display_name,avatar,avatar_url,accent,role)";
  const SEL = `id,body,media,score,comments,created_at,${WHO}`;
  const one = (x) => (Array.isArray(x) ? x[0] : x) || {};
  const ago = (iso) => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 60) return `${Math.max(m, 1)}m ago`;
    if (m < 1440) return `${Math.round(m / 60)}h ago`;
    return `${Math.round(m / 1440)}d ago`;
  };
  const pic = (p) => {
    for (const x of Array.isArray(p.media) ? p.media : []) {
      if (x.type === "image" || x.type === "gif") return S.fileUrl(x.path);
      if (x.type === "video" && x.poster) return S.fileUrl(x.poster);
      if (x.type === "embed" && x.site === "YouTube" && /^[\w-]{11}$/.test(x.id)) return `https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`;
    }
    return "";
  };
  const isClip = (p) => (p.media || []).some((x) => x.type === "video" || x.type === "embed");
  const avatar = (u) => {
    const src = u.avatar ? S.fileUrl(u.avatar) : u.avatar_url;
    return src
      ? `<img class="av sm" data-acc="${esc(u.accent || "")}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
      : `<span class="av av-x sm" data-acc="${esc(u.accent || "")}">${esc((u.display_name || u.username || "?").charAt(0).toUpperCase())}</span>`;
  };
  const tag = (u) => (u.role === "owner" ? `<span class="tag t-owner">Owner</span>` : u.role === "admin" ? `<span class="tag t-admin">Admin</span>` : u.role === "mod" ? `<span class="tag t-mod">Mod</span>` : "");
  const card = (p) => {
    const u = one(p.who);
    const img = pic(p);
    const text = String(p.body || "").replace(/https?:\/\/\S+/g, "").trim();
    return `<a class="card peek-card${img ? "" : " text-only"}" href="forum.html?p=${p.id}">
      ${img ? `<div class="card-media"><img class="fade" src="${esc(img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />${isClip(p) ? `<span class="badge r">${icon("play")}Clip</span>` : ""}</div>` : ""}
      <div class="card-body">
        <div class="peek-who">${avatar(u)}<b>${esc(u.display_name || u.username || "Player")}</b>${tag(u)}<span class="kicker">${esc(ago(p.created_at))}</span></div>
        ${text ? `<p class="peek-text">${esc(text)}</p>` : ""}
        <div class="card-meta kicker"><span class="peek-score">${icon("up")}${p.score || 0}</span><span>${icon("chat")}${p.comments || 0}</span></div>
      </div>
    </a>`;
  };

  const cache = {};
  const get = async (mode) => {
    if (cache[mode]) return cache[mode];
    let rows = [];
    if (mode === "hot") {
      const since = new Date(Date.now() - 14 * 864e5).toISOString();
      rows = (await S.db(`posts?select=${SEL}&created_at=gt.${encodeURIComponent(since)}&order=score.desc,created_at.desc&limit=3`)) || [];
      if (rows.length < 3) rows = (await S.db(`posts?select=${SEL}&order=score.desc,created_at.desc&limit=3`)) || [];
    } else {
      rows = (await S.db(`posts?select=${SEL}&order=created_at.desc&limit=3`)) || [];
    }
    return (cache[mode] = rows);
  };
  const show = async (mode) => {
    try {
      const rows = await get(mode);
      if (!rows.length) return; // stays hidden until the forum has posts
      grid.innerHTML = rows.map(card).join("");
      sec.hidden = false;
      fadeImages(grid);
      reveal(sec);
    } catch (e) {}
  };
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-peek]");
    if (!b || b.classList.contains("on")) return;
    tabs.querySelectorAll("[data-peek]").forEach((x) => x.classList.toggle("on", x === b));
    show(b.dataset.peek);
  });
  show("hot");
})();
