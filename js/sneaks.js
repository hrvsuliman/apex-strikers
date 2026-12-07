(() => {
  "use strict";
  const { $, $$, esc, icon, fmtDate, pad3, media, load, sneaksOf, sneakCard, skelCards, fadeImages, copy, reveal } = window.Apex;

  const grid = $("#all");
  grid.innerHTML = skelCards(6);
  let list = [], num = () => 0, tag = "";

  const render = () => {
    const shown = tag ? list.filter((s) => s.tag === tag) : list;
    $("#count").textContent = `${pad3(shown.length)} ${shown.length === 1 ? "sneak" : "sneaks"}`;
    grid.innerHTML = shown.length
      ? shown.map((s) => sneakCard(s, num(s))).join("")
      : `<div class="empty">${icon("image")}<b>No sneaks yet</b><span>The first one drops soon. Join the Discord to get pinged.</span></div>`;
    fadeImages(grid);
    reveal(grid);
  };

  const renderTags = () => {
    const counts = new Map();
    list.forEach((s) => s.tag && counts.set(s.tag, (counts.get(s.tag) || 0) + 1));
    const box = $("#tags");
    box.hidden = counts.size < 1;
    box.innerHTML = [["", list.length], ...[...counts].sort((a, b) => b[1] - a[1])]
      .map(([t, n]) => `<button type="button" class="chip${t === tag ? " on" : ""}" data-tag="${esc(t)}" aria-pressed="${t === tag}">${esc(t || "All")}<sup>${n}</sup></button>`)
      .join("");
  };
  $("#tags").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    tag = b.dataset.tag;
    renderTags();
    render();
  });

  /* ── Viewer: every media item of every sneak in one row, arrows walk through all of them ── */
  let flat = [], at = -1, view = null, lastFocus = null, pushed = false;
  const rebuildFlat = () => {
    flat = [];
    list.forEach((s) => (s.media.length ? s.media : [null]).forEach((m, i) => flat.push({ s, m, i })));
  };
  const firstOf = (id) => flat.findIndex((f) => f.s.id === id);

  const mediaHtml = (m) => {
    if (!m) return `<div class="empty" style="background:none">${icon("image")}<span>No image on this one.</span></div>`;
    if (m.type === "video")
      return `<video src="${esc(media(m.src))}" ${m.poster ? `poster="${esc(media(m.poster))}"` : ""} controls playsinline preload="metadata"></video>`;
    return `<img src="${esc(media(m.src))}" alt="" decoding="async" ${m.w ? `width="${m.w}" height="${m.h}"` : ""} />`;
  };

  const paint = () => {
    const { s, m, i } = flat[at];
    const n = s.media.length;
    view.setAttribute("aria-label", s.title || "Sneak");
    view.querySelector(".v-pos").innerHTML = `<span>#${pad3(num(s))}</span>${n > 1 ? `<span>${i + 1} / ${n}</span>` : ""}`;
    view.querySelector(".v-media").innerHTML = mediaHtml(m);
    view.querySelector(".nav-l").disabled = at <= 0;
    view.querySelector(".nav-r").disabled = at >= flat.length - 1;
    view.querySelector(".v-info").innerHTML = `
      <h2 class="display">${esc(s.title || "Untitled")}</h2>
      <div class="card-meta kicker"><span>${esc(fmtDate(s.date))}</span>${s.tag ? `<span>${esc(s.tag)}</span>` : ""}</div>
      ${s.text ? `<p class="txt">${esc(s.text)}</p>` : ""}
      ${n > 1 ? `<div class="v-thumbs">${s.media.map((x, k) => `<button type="button" class="${k === i ? "on" : ""}" data-k="${k}" aria-label="Item ${k + 1}"><img src="${esc(media(x.thumb || x.poster || x.src))}" alt="" loading="lazy" /></button>`).join("")}</div>` : ""}`;
    // warm up the next image so arrowing through feels instant
    const nx = flat[at + 1];
    if (nx && nx.m && nx.m.type !== "video") new Image().src = media(nx.m.src);
  };

  const open = (index, how) => {
    if (index < 0) return;
    at = index;
    if (!view) {
      lastFocus = document.activeElement;
      view = document.createElement("div");
      view.className = "viewer";
      view.setAttribute("role", "dialog");
      view.setAttribute("aria-modal", "true");
      view.innerHTML = `
        <div class="v-top">
          <div class="grp kicker v-pos"></div>
          <div class="grp">
            <button type="button" class="ibtn" data-act="link" title="Copy link">${icon("link")}</button>
            <button type="button" class="ibtn" data-act="close" title="Close (Esc)">${icon("close")}</button>
          </div>
        </div>
        <div class="v-stage">
          <div class="v-media"></div>
          <button type="button" class="ibtn nav-l" data-act="prev" title="Previous">${icon("left")}</button>
          <button type="button" class="ibtn nav-r" data-act="next" title="Next">${icon("right")}</button>
        </div>
        <div class="v-info"></div>`;
      document.body.append(view);
      document.documentElement.style.overflow = "hidden";
      window.Apex.sfx?.play("open");
      requestAnimationFrame(() => view.classList.add("in"));
      view.addEventListener("click", onClick);
      swipe(view.querySelector(".v-stage"));
      view.querySelector("[data-act=close]").focus();
    }
    paint();
    const url = `?s=${encodeURIComponent(flat[at].s.id)}`;
    if (how === "push") history.pushState({ viewer: 1 }, "", url), (pushed = true);
    else if (how !== "pop") history.replaceState(history.state, "", url);
  };

  const closeUi = () => {
    if (!view) return;
    const v = view;
    view = null;
    window.Apex.sfx?.play("close");
    v.classList.remove("in");
    setTimeout(() => v.remove(), 200);
    document.documentElement.style.overflow = "";
    lastFocus?.focus?.();
  };
  const close = () => {
    if (pushed) {
      pushed = false;
      history.back(); // popstate closes it
    } else {
      history.replaceState(null, "", location.pathname);
      closeUi();
    }
  };
  const step = (d) => at + d >= 0 && at + d < flat.length && open(at + d);

  function onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "close") close();
    else if (act === "prev") step(-1);
    else if (act === "next") step(1);
    else if (act === "link") copy(window.APEX_CONFIG.share ? `${String(window.APEX_CONFIG.share).replace(/[/]+$/, "")}/s/${encodeURIComponent(flat[at].s.id)}` : location.href, "Link copied");
    else if (b.dataset.k != null) open(firstOf(flat[at].s.id) + Number(b.dataset.k));
  }
  function swipe(el) {
    let x0 = null;
    el.addEventListener("pointerdown", (e) => e.pointerType !== "mouse" && (x0 = e.clientX));
    el.addEventListener("pointerup", (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    });
  }
  addEventListener("keydown", (e) => {
    if (!view) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "Tab") {
      // keep focus inside the viewer
      const f = $$("button:not([disabled]), video", view);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) last.focus(), e.preventDefault();
      else if (!e.shiftKey && document.activeElement === last) first.focus(), e.preventDefault();
    }
  });
  addEventListener("popstate", () => {
    const id = new URLSearchParams(location.search).get("s");
    if (id && firstOf(id) >= 0) open(firstOf(id), "pop");
    else closeUi(), (pushed = false);
  });
  grid.addEventListener("click", (e) => {
    const a = e.target.closest(".sneak-card");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    open(firstOf(a.dataset.id), "push");
  });

  load().then((d) => {
    ({ list, num } = sneaksOf(d));
    rebuildFlat();
    renderTags();
    render();
    const id = new URLSearchParams(location.search).get("s");
    if (id) {
      const k = firstOf(id);
      if (k >= 0) open(k, "replace");
      else history.replaceState(null, "", location.pathname);
    }
  });
})();
