(() => {
  "use strict";
  const { $, $$, esc, icon, fmtDate, pad3, media, load, sneaksOf, linksOf, linkBy, info, sneakCard, skelCards, linkCard, fadeImages } = window.Apex;

  $("#latest").innerHTML = skelCards(3);

  load().then((d) => {
    // Hero
    $("#tagline").textContent = d.home.tagline || "Fast football on Roblox, built around styles and big moments.";
    $("#intro").textContent = d.home.intro || "";
    $("#intro").hidden = !d.home.intro;
    const play = linkBy(d, "roblox");
    if (play) {
      const btn = $("#playBtn");
      btn.href = play.url;
      btn.innerHTML = `${icon("play")}${esc(play.label || "Play")}`;
      btn.hidden = false;
      $("#heroSneaks").hidden = true;
    }
    if (d.home.heroImage) {
      const frame = $("#heroArt .frame");
      frame.querySelector(".mark").outerHTML = `<img class="fade" src="${esc(media(d.home.heroImage))}" alt="Apex Strikers key art" decoding="async" fetchpriority="high" />`;
      if (d.home.heroWide) frame.classList.add("wide");
      fadeImages(frame);
    }
    if (d.home.heroCaption) $("#heroCap").textContent = d.home.heroCaption;

    // Sneaks
    const { list, num } = sneaksOf(d);
    $("#statCount").textContent = pad3(list.length);
    const newest = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    $("#statLast").textContent = newest ? fmtDate(newest.date) : "None yet";
    $("#latest").innerHTML = list.length
      ? list.slice(0, 3).map((s) => sneakCard(s, num(s))).join("")
      : `<div class="empty">${icon("image")}<b>No sneaks yet</b><span>The first one drops soon. Join the Discord to get pinged.</span></div>`;
    fadeImages($("#latest"));

    // Links
    const ls = linksOf(d);
    const grid = $("#linkGrid");
    grid.className = `grid links n${Math.min(ls.length, 4)}`;
    grid.innerHTML = ls.length ? ls.map(linkCard).join("") : `<div class="empty">${icon("link")}<b>Links coming soon</b></div>`;
    fadeImages(grid);
  });

  // Which applications are open right now
  info().then((res) => {
    const open = res ? res.open : {};
    let any = 0;
    $$("#applyRows .row").forEach((row) => {
      const on = !!open[row.dataset.kind];
      any += on;
      const st = row.querySelector(".state");
      st.textContent = on ? "Open" : "Closed";
      st.classList.toggle("open", on);
    });
    $("#statApply").textContent = any ? `${any} of 3 open` : "Closed";
  });
})();
