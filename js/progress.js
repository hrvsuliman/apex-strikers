/* Progress page: what's planned, being worked on and added. Players suggest ideas; an accepted idea becomes a card
   that credits them. Admins and the owner add, edit and move cards and review ideas. Data lives in Supabase (js/supa.js). */
(() => {
  "use strict";
  const { $, esc, icon, toast } = window.Apex;
  const S = window.Supa;
  const sfx = (n) => window.Apex.sfx && window.Apex.sfx.play(n);
  const board = $("#board"), tabs = $("#ptabs"), suggestBox = $("#suggest"), mineBox = $("#mine"), inbox = $("#inbox"), addBtn = $("#padd");

  if (!S.ready) {
    board.innerHTML = `<div class="notice">${icon("lock")}<span><b style="color:var(--fg)">The progress board opens soon.</b><br />Join the Discord in the meantime.</span></div>`;
    return;
  }

  const STATUS = [
    ["working", "Working on it"],
    ["planned", "Planned"],
    ["added", "Added"],
  ];
  const label = Object.fromEntries(STATUS);
  const WHO = "id,username,display_name,avatar_url,avatar,accent";
  const ITEM = `id,title,body,status,images,card,created_at,updated_at,added_at,suggested_by,by:profiles!suggested_by(${WHO})`;
  const ERR = {
    slow_down: "Slow down a little. Wait a minute and try again.",
    too_many: "You have 5 ideas waiting already. Wait until we look at them.",
    bad_media: "That picture can't be used.",
    not_allowed: "You can't do that.",
  };
  const friendly = (e) => {
    const m = String((e && e.message) || "");
    for (const k in ERR) if (m.includes(k)) return ERR[k];
    if (e && e.status === 401) return "Your login ran out. Sign in again.";
    if (/row-level security|permission denied/i.test(m)) return "You can't do that right now.";
    if (/Payload too large|exceeded the maximum/i.test(m)) return "That picture is too big.";
    if (/check constraint/i.test(m)) return "Check the title: 3 to 80 characters.";
    return m || "Something went wrong. Try again.";
  };

  let me = null, items = [], mine = [], pending = [], filter = "all";
  const isAdmin = () => !!me && !me.banned && ["admin", "owner"].includes(me.role);
  const picOf = (u) => (u && u.avatar ? S.fileUrl(u.avatar) : (u && u.avatar_url) || "");
  const avatar = (u, cls = "") => {
    const src = picOf(u);
    return src
      ? `<img class="av ${cls}" data-acc="${esc((u && u.accent) || "")}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
      : `<span class="av av-x ${cls}" data-acc="${esc((u && u.accent) || "")}">${esc(((u && (u.display_name || u.username)) || "?").charAt(0).toUpperCase())}</span>`;
  };
  const nameOf = (u) => esc((u && (u.display_name || u.username)) || "a player");
  const profUrl = (u) => `profile.html?u=${encodeURIComponent((u && u.username) || "")}`;
  const one = (x) => (Array.isArray(x) ? x[0] : x) || null;
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
  const linkify = (t) => esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,!?;:)\]]/g, (u) => `<a href="${u}" target="_blank" rel="noopener nofollow ugc">${u.length > 60 ? u.slice(0, 57) + "..." : u}</a>`);
  const SHARE = String(window.APEX_CONFIG.share || "").replace(/[/]+$/, "");
  const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const imgs = (x) => (Array.isArray(x && x.images) ? x.images : []);

  /* ---------- pictures: shrunk to WebP before upload, GIFs go up as they are ---------- */
  const MAX_GIF = 8 * 1048576;
  const toWebp = async (file) => {
    if (file.type === "image/gif") {
      if (file.size > MAX_GIF) throw new Error("GIFs can be 8 MB at most");
      return file;
    }
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((ok) => c.toBlob(ok, "image/webp", 0.84));
  };
  const uploadAll = async (files, onStep) => {
    const out = [];
    for (let i = 0; i < files.length; i++) {
      onStep && onStep(i);
      const blob = await toWebp(files[i]);
      const path = `${me.id}/${rid()}.${blob.type === "image/gif" ? "gif" : "webp"}`;
      out.push(await S.upload(path, blob));
    }
    return out;
  };
  // A small picture picker: thumbnails with remove buttons, paste works too
  const picker = (root, max, keep = []) => {
    let kept = keep.slice(), files = [];
    const box = root.querySelector(".pg-pics"), input = root.querySelector("input[type=file]");
    const draw = () => {
      box.hidden = !kept.length && !files.length;
      box.innerHTML =
        kept.map((p, i) => `<div class="c-thumb"><img src="${esc(S.fileUrl(p))}" alt="" /><button type="button" class="ibtn" data-rk="${i}" aria-label="Remove">${icon("close")}</button></div>`).join("") +
        files.map((f, i) => `<div class="c-thumb"><img src="${esc(f.url)}" alt="" /><button type="button" class="ibtn" data-rf="${i}" aria-label="Remove">${icon("close")}</button></div>`).join("");
    };
    const add = (list) => {
      for (const f of list) {
        if (kept.length + files.length >= max) { toast(`${max} pictures at most`); break; }
        if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { toast(`${f.name} isn't a picture`); continue; }
        if (f.type === "image/gif" && f.size > MAX_GIF) { toast("GIFs can be 8 MB at most"); continue; }
        files.push(Object.assign(f, { url: URL.createObjectURL(f) }));
      }
      draw();
    };
    input.addEventListener("change", (e) => (add([...e.target.files]), (e.target.value = "")));
    root.addEventListener("paste", (e) => {
      const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) => f.type.startsWith("image/"));
      if (fs.length) e.preventDefault(), add(fs);
    });
    box.addEventListener("click", (e) => {
      const k = e.target.closest("[data-rk]"), f = e.target.closest("[data-rf]");
      if (k) kept.splice(Number(k.dataset.rk), 1);
      if (f) URL.revokeObjectURL(files.splice(Number(f.dataset.rf), 1)[0].url);
      if (k || f) draw();
    });
    draw();
    return { kept: () => kept, files: () => files, clear: () => (files.forEach((f) => URL.revokeObjectURL(f.url)), (files = []), (kept = []), draw()) };
  };

  // Cards without pictures get a drawn preview picture for shared links (admins only make them)
  const drawCard = async (it) => {
    if (!window.ApexCard || imgs(it).length) return "";
    const by = one(it.by);
    const blob = await window.ApexCard.render({
      kicker: "Apex Strikers · Progress",
      status: label[it.status] || it.status,
      statusSolid: it.status === "added",
      title: it.title,
      text: it.body,
      credit: it.suggested_by ? `Community idea · suggested by ${(by && (by.display_name || by.username)) || "a player"}` : "",
    });
    return S.upload(`${me.id}/card-${rid()}.png`, blob);
  };
  const refreshCard = async (it) => {
    if (!isAdmin() || imgs(it).length) return;
    try {
      const card = await drawCard(it);
      if (card) await S.db(`progress?id=eq.${it.id}`, { method: "PATCH", body: { card } }), (it.card = card);
    } catch (e) { /* the share preview just falls back */ }
  };

  /* ---------- the board ---------- */
  const card = (it) => {
    const by = one(it.by);
    const pics = imgs(it);
    const when = it.status === "added" ? `Added ${day(it.added_at)}` : it.status === "working" ? `Updated ${day(it.updated_at)}` : `Planned ${day(it.created_at)}`;
    return `<article class="pg-card" id="item-${it.id}" data-id="${it.id}" data-st="${it.status}">
      <header class="pg-top">
        <span class="pg-st" data-st="${it.status}">${esc(label[it.status] || it.status)}</span>
        <span class="kicker">${esc(when)}</span>
        ${isAdmin() ? `<span class="pg-tools"><button type="button" class="ibtn sm" data-act="menu" aria-label="Edit">${icon("dots")}</button></span>` : ""}
      </header>
      <h3 class="pg-title">${esc(it.title)}</h3>
      ${it.body ? `<p class="pg-body">${linkify(it.body)}</p>` : ""}
      ${pics.length ? `<div class="pg-imgs n${Math.min(pics.length, 3)}">${pics.map((p, i) => `<button type="button" class="pg-img" data-act="view" data-i="${i}"><img src="${esc(S.fileUrl(p))}" alt="" loading="lazy" decoding="async" /></button>`).join("")}</div>` : ""}
      ${it.suggested_by ? `<a class="pg-credit" href="${by ? profUrl(by) : "#"}">${icon("star")}<span class="pg-credit-k">Community idea</span>${by ? avatar(by, "sm") : ""}<span>Suggested by <b>${nameOf(by)}</b></span></a>` : ""}
    </article>`;
  };
  const counts = () => Object.fromEntries(STATUS.map(([k]) => [k, items.filter((x) => x.status === k).length]));
  const sortOf = (k) => (a, b) =>
    k === "added" ? new Date(b.added_at || b.updated_at) - new Date(a.added_at || a.updated_at) : new Date(b.updated_at) - new Date(a.updated_at);
  const drawTabs = () => {
    const c = counts();
    tabs.innerHTML = [["all", "All", items.length], ...STATUS.map(([k, t]) => [k, t, c[k]])]
      .map(([k, t, n]) => `<button type="button" class="chip${filter === k ? " on" : ""}" role="tab" aria-selected="${filter === k}" data-f="${k}">${esc(t)}<sup>${n}</sup></button>`)
      .join("");
  };
  const drawBoard = () => {
    drawTabs();
    if (!items.length) {
      board.innerHTML = `<div class="empty">${icon("stack")}<b>Nothing on the board yet</b><span>Check back soon, or suggest something.</span></div>`;
      return;
    }
    const groups = STATUS.filter(([k]) => filter === "all" || filter === k);
    board.innerHTML = groups
      .map(([k, t]) => {
        const list = items.filter((x) => x.status === k).sort(sortOf(k));
        if (!list.length) return filter === "all" ? "" : `<div class="empty"><b>Nothing here right now</b></div>`;
        return `<section class="pg-group" data-st="${k}"><h2 class="pg-group-h"><span>${esc(t)}</span><span class="kicker">${list.length}</span></h2><div class="pg-list">${list.map(card).join("")}</div></section>`;
      })
      .join("");
    const h = location.hash.match(/^#item-(\d+)$/);
    if (h) {
      const el = document.getElementById(`item-${h[1]}`);
      if (el) el.classList.add("flash"), el.scrollIntoView({ block: "center" });
    }
  };
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    filter = b.dataset.f;
    sfx("select");
    drawBoard();
  });

  /* ---------- photo viewer ---------- */
  const view = (pics, start) => {
    let i = start;
    const v = document.createElement("div");
    v.className = "viewer";
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-modal", "true");
    const paint = () => {
      v.innerHTML = `<div class="v-top"><span class="kicker">${pics.length > 1 ? `${i + 1} / ${pics.length}` : ""}</span><button type="button" class="ibtn" data-v="close" aria-label="Close">${icon("close")}</button></div>
        <div class="v-stage"><div class="v-media"><img src="${esc(S.fileUrl(pics[i]))}" alt="" /></div>
        ${pics.length > 1 ? `<button type="button" class="ibtn nav-l" data-v="prev" ${i ? "" : "disabled"} aria-label="Previous">${icon("left")}</button><button type="button" class="ibtn nav-r" data-v="next" ${i < pics.length - 1 ? "" : "disabled"} aria-label="Next">${icon("right")}</button>` : ""}</div><div></div>`;
    };
    const close = () => (v.classList.remove("in"), setTimeout(() => v.remove(), 200), (document.documentElement.style.overflow = ""), removeEventListener("keydown", key), sfx("close"));
    const key = (e) => (e.key === "Escape" ? close() : e.key === "ArrowRight" && i < pics.length - 1 ? (i++, paint()) : e.key === "ArrowLeft" && i > 0 ? (i--, paint()) : 0);
    paint();
    v.addEventListener("click", (e) => {
      const b = e.target.closest("[data-v]");
      if (!b && e.target.closest(".v-media img")) return;
      if (!b) return close();
      if (b.dataset.v === "close") close();
      if (b.dataset.v === "next") i++, paint();
      if (b.dataset.v === "prev") i--, paint();
    });
    addEventListener("keydown", key);
    document.body.append(v);
    document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(() => v.classList.add("in"));
    sfx("open");
  };

  /* ---------- small pop-up menu (admins) ---------- */
  const openMenu = (anchor, list) =>
    new Promise((ok) => {
      document.querySelectorAll(".pmenu").forEach((m) => m.remove());
      const m = document.createElement("div");
      m.className = "pmenu";
      m.innerHTML = list.map(([act, t, ic, danger]) => `<button type="button" data-m="${act}" class="${danger ? "danger" : ""}">${icon(ic)}${esc(t)}</button>`).join("");
      anchor.parentElement.append(m);
      const done = (v) => (document.removeEventListener("click", off, true), m.remove(), ok(v));
      const off = (e) => !m.contains(e.target) && done(null);
      m.addEventListener("click", (e) => {
        const b = e.target.closest("[data-m]");
        if (b) e.stopPropagation(), done(b.dataset.m);
      });
      setTimeout(() => document.addEventListener("click", off, true), 0);
    });

  board.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const it = items.find((x) => String(x.id) === b.closest("[data-id]").dataset.id);
    if (!it) return;
    if (b.dataset.act === "view") return view(imgs(it), Number(b.dataset.i));
    if (b.dataset.act !== "menu" || !isAdmin()) return;
    const pick = await openMenu(b, [
      ["edit", "Edit", "edit"],
      ...STATUS.filter(([k]) => k !== it.status).map(([k, t]) => [`to:${k}`, `Move to ${t}`, k === "added" ? "check" : "right"]),
      ["link", "Copy link", "link"],
      ["delete", "Delete", "trash", true],
    ]);
    if (!pick) return;
    if (pick === "edit") return editor(it);
    if (pick === "link") return window.Apex.copy(SHARE ? `${SHARE}/i/${it.id}` : `${location.origin}${location.pathname}#item-${it.id}`, "Link copied");
    if (pick === "delete") {
      if (!confirm(`Delete "${it.title}"?`)) return;
      try {
        await S.db(`progress?id=eq.${it.id}`, { method: "DELETE" });
        items = items.filter((x) => x !== it);
        drawBoard();
        toast("Deleted");
      } catch (err) { toast(friendly(err)); }
      return;
    }
    if (pick.startsWith("to:")) {
      try {
        const rows = await S.db(`progress?id=eq.${it.id}&select=${ITEM}`, { method: "PATCH", body: { status: pick.slice(3) }, prefer: "return=representation" });
        if (rows && rows[0]) Object.assign(it, rows[0]);
        drawBoard();
        sfx("success");
        toast(`Moved to ${label[it.status]}`);
        refreshCard(it);
      } catch (err) { toast(friendly(err)); }
    }
  });

  /* ---------- add / edit a card (admins) ---------- */
  const editor = (it) => {
    if (!isAdmin() || document.querySelector(".modal")) return;
    const m = document.createElement("div");
    m.className = "modal";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.innerHTML = `<form class="sheet" novalidate>
      <header class="sheet-head"><div><p class="kicker">Progress board</p><h2 class="display">${it ? "Edit" : "Add"}</h2></div><button type="button" class="ibtn" data-x aria-label="Close">${icon("close")}</button></header>
      <div class="sheet-body">
        <div class="field"><label class="f-label" for="gT">Title</label><input class="inp" id="gT" maxlength="80" autocomplete="off" /></div>
        <div class="field"><span class="f-label">Status</span><div class="chips" id="gS">${STATUS.map(([k, t]) => `<button type="button" class="chip" data-s="${k}">${esc(t)}</button>`).join("")}</div></div>
        <div class="field"><label class="f-label" for="gB">Details</label><textarea class="inp" id="gB" maxlength="1500" rows="5" placeholder="What it is, what changes for players"></textarea></div>
        <div class="field pg-pick"><span class="f-label">Pictures</span><div class="c-media pg-pics" hidden></div>
          <label class="btn btn-sm btn-line">${icon("image")}<span>Add pictures</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden /></label>
          <p class="f-hint">Up to 6. PNG, JPG or GIF. You can paste them too.</p></div>
        ${it && it.suggested_by ? `<p class="muted small">${icon("star")} Suggested by ${nameOf(one(it.by))}. The credit stays on the card.</p>` : ""}
      </div>
      <footer class="sheet-foot"><button type="button" class="btn btn-line" data-x>Cancel</button><button type="submit" class="btn btn-solid" id="gSave">${icon("check")}<span>Save</span></button></footer>
    </form>`;
    const q = (s) => m.querySelector(s);
    let status = it ? it.status : "planned";
    const paintS = () => m.querySelectorAll("[data-s]").forEach((b) => b.classList.toggle("on", b.dataset.s === status));
    q("#gS").addEventListener("click", (e) => { const b = e.target.closest("[data-s]"); if (b) (status = b.dataset.s), paintS(); });
    q("#gT").value = it ? it.title : "";
    q("#gB").value = it ? it.body : "";
    paintS();
    const pics = picker(q(".pg-pick"), 6, imgs(it));
    const close = () => (m.classList.remove("in"), setTimeout(() => m.remove(), 200), (document.documentElement.style.overflow = ""));
    m.addEventListener("click", (e) => (e.target === m || e.target.closest("[data-x]")) && close());
    q("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = q("#gT").value.trim(), body = q("#gB").value.trim();
      if (title.length < 2) return toast("Give it a title");
      const btn = q("#gSave");
      btn.disabled = true;
      try {
        const fresh = await uploadAll(pics.files(), (i) => (btn.querySelector("span").textContent = `Uploading ${i + 1}`));
        const row = { title, body, status, images: [...pics.kept(), ...fresh] };
        const rows = it
          ? await S.db(`progress?id=eq.${it.id}&select=${ITEM}`, { method: "PATCH", body: row, prefer: "return=representation" })
          : await S.db(`progress?select=${ITEM}`, { method: "POST", body: row, prefer: "return=representation" });
        if (rows && rows[0]) it ? Object.assign(it, rows[0]) : items.unshift(rows[0]);
        if (rows && rows[0]) refreshCard(it || rows[0]);
        drawBoard();
        sfx("success");
        toast(it ? "Saved" : "Added to the board");
        close();
      } catch (err) {
        toast(friendly(err));
        btn.disabled = false;
        btn.querySelector("span").textContent = "Save";
      }
    });
    document.body.append(m);
    document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(() => m.classList.add("in"));
    q("#gT").focus();
  };
  addBtn.addEventListener("click", () => editor(null));

  /* ---------- suggest an idea ---------- */
  const drawSuggest = () => {
    if (!me) {
      suggestBox.innerHTML = `<p class="kicker">Got an idea?</p><p class="muted">Suggest a feature, a style, a map, anything. If we add it, your name goes on the card.</p>
        <button type="button" class="btn btn-solid" data-signin>${icon("discord")}Sign in to suggest</button>`;
      return;
    }
    if (me.banned) {
      suggestBox.innerHTML = `<p class="kicker">Got an idea?</p><p class="muted">You're banned from posting, so you can't suggest right now.</p>`;
      return;
    }
    suggestBox.innerHTML = `<form class="pg-form" id="sform" novalidate>
      <p class="kicker">Got an idea?</p>
      <p class="muted small">If we add it, your name goes on the card.</p>
      <input class="inp" id="sT" maxlength="80" placeholder="Your idea in a few words" autocomplete="off" />
      <textarea class="inp" id="sB" maxlength="1000" rows="4" placeholder="Tell us more (optional)"></textarea>
      <div class="c-media pg-pics" hidden></div>
      <div class="pg-form-bar"><label class="btn btn-sm btn-line">${icon("image")}<span>Picture</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden /></label>
      <button type="submit" class="btn btn-sm btn-solid" id="sGo">${icon("send")}<span>Suggest</span></button></div>
    </form>`;
    const form = $("#sform");
    const pics = picker(form, 3);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = $("#sT").value.trim(), body = $("#sB").value.trim();
      if (title.length < 3) return toast("Write your idea in a few words first");
      const btn = $("#sGo");
      btn.disabled = true;
      try {
        const images = await uploadAll(pics.files(), (i) => (btn.querySelector("span").textContent = `Uploading ${i + 1}`));
        const rows = await S.db("suggestions?select=id,title,status,progress_id,created_at", { method: "POST", body: { title, body, images }, prefer: "return=representation" });
        if (rows && rows[0]) mine.unshift(rows[0]);
        pics.clear();
        form.reset();
        drawMine();
        if (isAdmin()) loadInbox();
        sfx("success");
        toast("Sent. Thanks for the idea!");
      } catch (err) {
        toast(friendly(err));
      }
      btn.disabled = false;
      btn.querySelector("span").textContent = "Suggest";
    });
  };

  const ST_TAG = { pending: ["Waiting", ""], accepted: ["On the board", "ok"], declined: ["Not this time", "no"] };
  const drawMine = () => {
    if (!me || !mine.length) return void (mineBox.hidden = true);
    mineBox.hidden = false;
    mineBox.innerHTML = `<p class="kicker">Your ideas</p><ul class="pg-mine">${mine
      .map((s) => {
        const [t, c] = ST_TAG[s.status] || ST_TAG.pending;
        return `<li data-sid="${s.id}"><span class="pg-mine-t">${esc(s.title)}</span><span class="tag ${c}">${t}</span>
          ${s.status === "accepted" && s.progress_id ? `<a class="btn-text" href="#item-${s.progress_id}" data-go="${s.progress_id}">See it</a>` : ""}
          ${s.status === "pending" ? `<button type="button" class="btn-text" data-take>Take back</button>` : ""}</li>`;
      })
      .join("")}</ul>`;
  };
  mineBox.addEventListener("click", async (e) => {
    const go = e.target.closest("[data-go]");
    if (go) {
      e.preventDefault();
      filter = "all";
      history.replaceState(null, "", `#item-${go.dataset.go}`);
      return drawBoard();
    }
    const tb = e.target.closest("[data-take]");
    if (!tb) return;
    const id = tb.closest("[data-sid]").dataset.sid;
    try {
      await S.db(`suggestions?id=eq.${id}`, { method: "DELETE" });
      mine = mine.filter((s) => String(s.id) !== id);
      drawMine();
      if (isAdmin()) loadInbox();
      toast("Taken back");
    } catch (err) { toast(friendly(err)); }
  });

  /* ---------- review ideas (admins) ---------- */
  const drawInbox = () => {
    if (!isAdmin()) return void (inbox.hidden = true);
    inbox.hidden = false;
    inbox.innerHTML = `<p class="kicker">Ideas to review <sup>${pending.length}</sup></p>${
      pending.length
        ? pending
            .map((s) => {
              const u = one(s.who);
              return `<div class="pg-idea" data-sid="${s.id}">
                <a class="pg-idea-who" href="${profUrl(u)}">${avatar(u, "sm")}<b>${nameOf(u)}</b><span class="kicker">${esc(day(s.created_at))}</span></a>
                <b class="pg-idea-t">${esc(s.title)}</b>
                ${s.body ? `<p class="pg-idea-b">${linkify(s.body)}</p>` : ""}
                ${imgs(s).length ? `<div class="pg-idea-imgs">${imgs(s).map((p, i) => `<button type="button" data-iv="${i}"><img src="${esc(S.fileUrl(p))}" alt="" loading="lazy" /></button>`).join("")}</div>` : ""}
                <div class="pg-idea-bar"><button type="button" class="btn btn-sm btn-solid" data-rv="1">${icon("check")}Accept</button><button type="button" class="btn btn-sm btn-line" data-rv="0">Decline</button></div>
              </div>`;
            })
            .join("")
        : `<p class="muted small">Nothing waiting.</p>`
    }`;
  };
  inbox.addEventListener("click", async (e) => {
    const box = e.target.closest("[data-sid]");
    if (!box) return;
    const s = pending.find((x) => String(x.id) === box.dataset.sid);
    const iv = e.target.closest("[data-iv]");
    if (iv && s) return view(imgs(s), Number(iv.dataset.iv));
    const rv = e.target.closest("[data-rv]");
    if (!rv || !s) return;
    const accept = rv.dataset.rv === "1";
    box.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      const pid = await S.rpc("review_suggestion", { sid: s.id, accept });
      pending = pending.filter((x) => x !== s);
      drawInbox();
      const ms = mine.find((x) => x.id === s.id);
      if (ms) Object.assign(ms, { status: accept ? "accepted" : "declined", progress_id: pid }), drawMine();
      if (accept && pid) {
        const rows = await S.db(`progress?id=eq.${pid}&select=${ITEM}`);
        if (rows && rows[0]) items.unshift(rows[0]);
        drawBoard();
      }
      sfx(accept ? "success" : "close");
      toast(accept ? `Added to Planned, credited to ${(one(s.who) || {}).display_name || "them"}` : "Declined");
    } catch (err) {
      toast(friendly(err));
      box.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  });
  const loadInbox = async () => {
    try {
      pending = (await S.db(`suggestions?select=id,title,body,images,created_at,who:profiles!author(${WHO})&status=eq.pending&order=created_at.asc&limit=60`)) || [];
    } catch (e) { pending = []; }
    drawInbox();
  };

  /* ---------- start ---------- */
  document.addEventListener("click", (e) => e.target.closest("[data-signin]") && S.signIn());
  const loadBoard = async () => {
    try {
      items = (await S.db(`progress?select=${ITEM}&order=updated_at.desc&limit=300`)) || [];
      drawBoard();
    } catch (e) {
      board.innerHTML = `<div class="notice">${icon("info")}<span>Couldn't load the board. Refresh to try again.</span></div>`;
    }
  };
  const loadMe = async () => {
    const u = await S.user().catch(() => null);
    if (u) {
      const rows = await S.db(`profiles?select=${WHO},role,banned&id=eq.${u.id}`).catch(() => null);
      me = (rows && rows[0]) || null;
    }
    addBtn.hidden = !isAdmin();
    drawSuggest();
    if (me) {
      mine = (await S.db(`suggestions?select=id,title,status,progress_id,created_at&author=eq.${me.id}&order=created_at.desc&limit=20`).catch(() => [])) || [];
      drawMine();
    }
    if (isAdmin()) loadInbox(), items.filter((x) => !x.card && !imgs(x).length).slice(0, 10).reduce((p, x) => p.then(() => refreshCard(x)), Promise.resolve());
  };
  board.innerHTML = `<div class="pg-list">${Array.from({ length: 3 }, () => `<div class="pg-card skel" aria-hidden="true"><div class="bar w30"></div><div class="bar w60"></div><div class="bar w90"></div></div>`).join("")}</div>`;
  drawSuggest();
  loadBoard().then(() => loadMe().then(() => isAdmin() && drawBoard()));
})();
