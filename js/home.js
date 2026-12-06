(() => {
  "use strict";
  const { $, $$, esc, icon, fmtDate, pad3, media, load, sneaksOf, linksOf, linkBy, info, sneakCard, skelCards, linkCard, fadeImages, reveal, countUp } = window.Apex;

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
    // The page ships with the default art in place; the admin can swap each one or clear it
    const swap = (img, path) => {
      const want = media(path);
      if (img.getAttribute("src") !== want) img.removeAttribute("width"), img.removeAttribute("height"), (img.src = want);
    };
    if (d.home.logo === "") $(".hero-logo").outerHTML = `<h1 class="display hero-title">Apex<br />Strikers</h1>`;
    else if (d.home.logo) swap($("#heroLogo"), d.home.logo);
    const frame = $("#heroArt .frame");
    if (d.home.heroImage === "") {
      frame.classList.remove("has-img");
      $("#heroImg").outerHTML = `<div class="mark"><img src="assets/logo-mark.webp" alt="" style="width:60%;height:auto" /></div>`;
    } else swap($("#heroImg"), d.home.heroImage);
    frame.classList.toggle("wide", !!d.home.heroWide);
    if (d.home.heroCaption) $("#heroCap").textContent = d.home.heroCaption;
    if (d.home.keyArt === "") $("#keyArt").hidden = true;
    else if (d.home.keyArt) swap($("#keyArtImg"), d.home.keyArt);

    // Sneaks
    const { list, num } = sneaksOf(d);
    countUp($("#statCount"), list.length, pad3);
    const newest = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    $("#statLast").textContent = newest ? fmtDate(newest.date) : "None yet";
    $("#latest").innerHTML = list.length
      ? list.slice(0, 3).map((s) => sneakCard(s, num(s))).join("")
      : `<div class="empty">${icon("image")}<b>No sneaks yet</b><span>The first one drops soon. Join the Discord to get pinged.</span></div>`;
    fadeImages($("#latest"));
    reveal($("#latest"));

    // Links
    const ls = linksOf(d);
    const grid = $("#linkGrid");
    grid.className = `grid links n${Math.min(ls.length, 4)}`;
    grid.innerHTML = ls.length ? ls.map(linkCard).join("") : `<div class="empty">${icon("link")}<b>Links coming soon</b></div>`;
    fadeImages(grid);
    reveal(grid);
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
    $("#statApply").textContent = any ? `${any} of ${$$("#applyRows .row").length} open` : "Closed";
  });
})();
