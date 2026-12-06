/* Wiki page: reads the Apex Strikers Fandom wiki straight from its public API (no login, read only). */
(() => {
  "use strict";
  const { $, $$, esc, icon, fmtDate, reveal, fadeImages, skelCards } = window.Apex;
  const BASE = "https://apex-strikers.fandom.com";
  const API = BASE + "/api.php";
  const SKIP = new Set(["Main Page", "Apex Strikers Wiki"]);
  const link = (title) => `${BASE}/wiki/${encodeURIComponent(String(title).replace(/ /g, "_"))}`;
  const ask = (params) => fetch(`${API}?${new URLSearchParams({ format: "json", origin: "*", ...params })}`).then((r) => r.json());
  const ago = (iso) => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (!(m >= 0)) return "";
    if (m < 60) return `${Math.max(m, 1)}m ago`;
    if (m < 1440) return `${Math.round(m / 60)}h ago`;
    if (m < 43200) return `${Math.round(m / 1440)}d ago`;
    return fmtDate(iso);
  };
  const failed = (what) => `<div class="empty">${icon("book")}<b>Couldn't load the ${what}</b><span>Fandom didn't answer. <a class="btn-text" href="${link("Apex Strikers Wiki")}" target="_blank" rel="noopener">Open the wiki</a></span></div>`;

  /* -- All pages, with their picture when the page has one -- */
  const grid = $("#wikiGrid");
  let titles = []; // every page name, for instant search
  grid.innerHTML = skelCards(8);
  ask({ action: "query", generator: "allpages", gapnamespace: 0, gaplimit: 200, prop: "pageimages|info", piprop: "thumbnail", pithumbsize: 480 })
    .then((d) => {
      const pages = Object.values((d.query && d.query.pages) || {})
        .filter((p) => !SKIP.has(p.title))
        .sort((a, b) => (b.thumbnail ? 1 : 0) - (a.thumbnail ? 1 : 0) || a.title.localeCompare(b.title));
      titles = pages.map((p) => p.title);
      $("#wikiCount").textContent = `${pages.length} pages`;
      grid.innerHTML = pages.length
        ? pages
            .map(
              (p) => `<a class="card wiki-card" href="${esc(link(p.title))}" target="_blank" rel="noopener">
                <div class="card-media">${
                  p.thumbnail
                    ? `<img class="fade" src="${esc(p.thumbnail.source)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
                    : `<div class="ph letter display">${esc(p.title.trim().charAt(0))}</div>`
                }</div>
                <div class="card-body">
                  <h3 class="card-title">${esc(p.title)}</h3>
                  <div class="card-meta kicker"><span>Updated ${esc(fmtDate(p.touched))}</span></div>
                </div>
              </a>`
            )
            .join("")
        : `<div class="empty">${icon("book")}<b>No pages yet</b><span>Be the first to write one.</span></div>`;
      fadeImages(grid);
      reveal(grid);
    })
    .catch(() => (grid.innerHTML = failed("pages")));

  /* -- Latest edits (one line per page) -- */
  const recent = $("#wikiRecent");
  ask({ action: "query", list: "recentchanges", rcnamespace: 0, rclimit: 50, rcprop: "title|timestamp|user", rctype: "edit|new" })
    .then((d) => {
      const seen = new Set();
      const list = ((d.query && d.query.recentchanges) || []).filter((c) => !seen.has(c.title) && seen.add(c.title)).slice(0, 6);
      recent.innerHTML = list.length
        ? list
            .map(
              (c) => `<a class="row wiki-row" href="${esc(link(c.title))}" target="_blank" rel="noopener">
                <span class="n">${esc(ago(c.timestamp))}</span>
                <div><h3 class="display">${esc(c.title)}</h3><p>${c.type === "new" ? "Created" : "Edited"} by ${esc(c.user || "someone")}</p></div>
                <span></span>
                <span class="arrow">${icon("out")}</span>
              </a>`
            )
            .join("")
        : `<div class="empty">${icon("book")}<b>No edits yet</b></div>`;
      reveal(recent);
    })
    .catch(() => (recent.innerHTML = failed("latest edits")));

  /* -- Search as you type -- */
  const form = $("#wikiForm"), input = $("#wikiQ"), box = $("#wikiResults");
  let timer, seq = 0, hits = [];
  const show = (items, term) => {
    hits = items;
    box.hidden = !term;
    box.innerHTML = items.length
      ? items.map((h, i) => `<a class="wiki-hit" href="${esc(h.url)}" target="_blank" rel="noopener" role="option" data-i="${i}">${icon("book")}<span>${esc(h.title)}</span>${icon("out")}</a>`).join("")
      : `<a class="wiki-hit none" href="${esc(`${BASE}/wiki/Special:Search?query=${encodeURIComponent(term)}`)}" target="_blank" rel="noopener">${icon("search")}<span>No page called that. Search the whole wiki for "${esc(term)}"</span>${icon("out")}</a>`;
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const term = input.value.trim();
    if (!term) return show([], "");
    // page names that match right away, then whatever Fandom search finds inside the pages
    const low = term.toLowerCase();
    const local = titles
      .filter((t) => t.toLowerCase().includes(low))
      .sort((a, b) => (b.toLowerCase().startsWith(low) ? 1 : 0) - (a.toLowerCase().startsWith(low) ? 1 : 0))
      .map((t) => ({ title: t, url: link(t) }));
    if (local.length || !titles.length) show(local.slice(0, 8), term);
    timer = setTimeout(() => {
      const mine = ++seq;
      ask({ action: "opensearch", search: term, limit: 8, namespace: 0 })
        .then((d) => {
          if (mine !== seq) return;
          const seen = new Set(local.map((h) => h.title));
          const more = (d[1] || []).filter((t) => !SKIP.has(t) && !seen.has(t)).map((t, i) => ({ title: t, url: link(t) }));
          show(local.concat(term.length > 2 ? more : []).slice(0, 8), term);
        })
        .catch(() => mine === seq && show(local.slice(0, 8), term));
    }, 220);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const term = input.value.trim();
    if (!term) return;
    window.open(hits[0] ? hits[0].url : `${BASE}/wiki/Special:Search?query=${encodeURIComponent(term)}`, "_blank", "noopener");
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      const first = $(".wiki-hit", box);
      if (first) e.preventDefault(), first.focus();
    }
    if (e.key === "Escape") show([], "");
  });
  box.addEventListener("keydown", (e) => {
    const all = $$(".wiki-hit", box);
    const i = all.indexOf(document.activeElement);
    if (e.key === "ArrowDown" && i < all.length - 1) e.preventDefault(), all[i + 1].focus();
    if (e.key === "ArrowUp") e.preventDefault(), i > 0 ? all[i - 1].focus() : input.focus();
    if (e.key === "Escape") show([], ""), input.focus();
  });
  document.addEventListener("click", (e) => !form.contains(e.target) && (box.hidden = true));
  input.addEventListener("focus", () => input.value.trim() && (box.hidden = false));
})();
