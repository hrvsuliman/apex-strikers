/* Forum: Discord login, posts with photos / clips / clip links, likes, comments, reports, mod tools. Data lives in Supabase (js/supa.js). */
(() => {
  "use strict";
  const { $, $$, esc, icon, toast, copy } = window.Apex;
  const S = window.Supa;
  const sfx = (n) => window.Apex.sfx && window.Apex.sfx.play(n);
  const composer = $("#composer"), feed = $("#feed"), side = $("#me"), tabs = $("#tabs"), more = $("#more"), fresh = $("#fresh");

  if (!S.ready) {
    composer.innerHTML = `<div class="notice">${icon("lock")}<span><b style="color:var(--fg)">The forum opens soon.</b><br />Join the Discord in the meantime, that's where we post first.</span></div>`;
    tabs.hidden = true;
    feed.hidden = true;
    side.innerHTML = `<p class="muted">Until then, the Discord is the place to talk.</p><a class="btn btn-solid" data-link="discord" href="${esc(window.APEX_CONFIG.discord)}" target="_blank" rel="noopener">${icon("discord")}Join the Discord</a>`;
    return;
  }

  const WHO = "who:profiles!author(id,username,display_name,avatar_url,role,banned)"; // !author = the poster (not the people who liked it)
  const POST = `id,body,media,likes,comments,reports,hidden,created_at,author,${WHO}`;
  const PAGE = 15;
  const single = Number(new URLSearchParams(location.search).get("p")) || 0;
  let me = null, mode = "new", posts = [], liked = new Set(), cursor = null, done = false, busy = false, newest = 0;
  const byId = new Map();
  const isMod = () => !!me && !me.banned && (me.role === "mod" || me.role === "admin");
  const isAdmin = () => !!me && !me.banned && me.role === "admin";

  /* ---------- small helpers ---------- */
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return "now";
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    if (s < 604800) return `${Math.floor(s / 86400)}d`;
    return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  };
  const ERR = {
    slow_down: "Slow down a little. Wait a few seconds and try again.",
    bad_media: "That file or link can't be posted.",
    not_allowed: "You can't do that.",
  };
  const friendly = (e) => {
    const m = String((e && e.message) || "");
    for (const k in ERR) if (m.includes(k)) return ERR[k];
    if ((e && e.status === 409) || /duplicate key/i.test(m)) return "You already did that.";
    if (e && e.status === 401) return "Your login ran out. Sign in again.";
    if (/row-level security|permission denied/i.test(m)) return "You can't do that right now.";
    if (/Payload too large|exceeded the maximum/i.test(m)) return "That file is too big.";
    return m || "Something went wrong. Try again.";
  };
  const linkify = (t) =>
    esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,!?;:)\]]/g, (u) => `<a href="${u}" target="_blank" rel="noopener nofollow ugc">${u.length > 64 ? u.slice(0, 61) + "..." : u}</a>`);
  const avatar = (u, cls = "") =>
    u && u.avatar_url
      ? `<img class="av ${cls}" src="${esc(u.avatar_url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
      : `<span class="av av-x ${cls}">${esc(((u && (u.display_name || u.username)) || "?").charAt(0).toUpperCase())}</span>`;
  const roleTag = (u) => (u && u.role === "admin" ? `<span class="tag t-admin">Admin</span>` : u && u.role === "mod" ? `<span class="tag t-mod">Mod</span>` : "");
  const skelPosts = (n) => Array.from({ length: n }, () => `<div class="post skel" aria-hidden="true"><div class="post-head"><span class="av"></span><div class="who"><div class="bar w30"></div></div></div><div class="bar w60"></div><div class="bar w90"></div></div>`).join("");
  const nameOf = (u) => esc((u && (u.display_name || u.username)) || "Player");

  /* ---------- clip links: YouTube, TikTok, Streamable play inline after a click; Medal opens on Medal ---------- */
  const CLIPS = [
    { site: "YouTube", re: /(?:youtube\.com\/(?:watch\?(?:\S*?&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i, url: (m) => `https://www.youtube.com/watch?v=${m[1]}`, embed: (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`, thumb: (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg` },
    { site: "TikTok", re: /tiktok\.com\/(@[\w.-]+)\/video\/(\d+)/i, url: (m) => `https://www.tiktok.com/${m[1]}/video/${m[2]}`, id: (m) => m[2], embed: (id) => `https://www.tiktok.com/embed/v2/${id}`, tall: true },
    { site: "Streamable", re: /streamable\.com\/(?:e\/)?([a-z0-9]{4,})/i, url: (m) => `https://streamable.com/${m[1]}`, embed: (id) => `https://streamable.com/e/${id}?autoplay=1` },
    { site: "Medal", re: /medal\.tv\/(?:[\w-]+\/)*clips?\/([\w-]+)/i, url: (m) => `https://medal.tv/clip/${m[1]}` },
  ];
  const findClip = (text) => {
    for (const hit of String(text).matchAll(/https?:\/\/\S+/g)) {
      for (const c of CLIPS) {
        const m = hit[0].match(c.re);
        if (m) return { type: "embed", site: c.site, id: c.id ? c.id(m) : m[1], url: c.url(m) };
      }
    }
    return null;
  };
  const clipOf = (x) => CLIPS.find((c) => c.site === x.site) || {};

  const mediaHtml = (p) => {
    const m = Array.isArray(p.media) ? p.media : [];
    if (!m.length) return "";
    return `<div class="pm pm-${Math.min(m.length, 4)}">${m
      .map((x, i) => {
        if (x.type === "image" || x.type === "gif")
          return `<button type="button" class="pm-item" data-act="view" data-i="${i}" aria-label="Open photo"><img src="${esc(S.fileUrl(x.path))}" alt="" loading="lazy" decoding="async" ${x.w ? `width="${x.w}" height="${x.h}"` : ""} /></button>`;
        if (x.type === "video")
          return `<div class="pm-item"><video src="${esc(S.fileUrl(x.path))}" ${x.poster ? `poster="${esc(S.fileUrl(x.poster))}"` : ""} controls playsinline preload="none"></video></div>`;
        if (x.type === "embed") {
          const c = clipOf(x);
          if (!c.embed) return `<a class="pm-item embed" href="${esc(x.url)}" target="_blank" rel="noopener nofollow"><span class="play">${icon("play")}<b>Watch on ${esc(x.site)}</b></span></a>`;
          return `<button type="button" class="pm-item embed${c.tall ? " tall" : ""}" data-act="embed" data-i="${i}" aria-label="Play ${esc(x.site)} clip">${c.thumb ? `<img src="${esc(c.thumb(x.id))}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : ""}<span class="play">${icon("play")}<b>${esc(x.site)}</b></span></button>`;
        }
        return "";
      })
      .join("")}</div>`;
  };

  /* ---------- posts ---------- */
  const postHtml = (p) => {
    const u = p.who || {};
    const on = liked.has(p.id);
    return `<article class="post${p.hidden ? " is-hidden" : ""}" data-id="${p.id}">
      <header class="post-head">
        ${avatar(u)}
        <div class="who"><div class="nm"><b>${nameOf(u)}</b>${roleTag(u)}${u.banned ? `<span class="tag">Banned</span>` : ""}</div>
          <span class="kicker">@${esc(u.username || "")} · <a class="when" href="?p=${p.id}" title="${esc(new Date(p.created_at).toLocaleString())}">${esc(ago(p.created_at))}</a></span></div>
        ${me ? `<button type="button" class="ibtn more" data-act="menu" aria-label="More options">${icon("dots")}</button>` : ""}
      </header>
      ${p.hidden ? `<p class="hidden-note kicker">${icon("eyeoff")}Hidden ${p.reports >= 5 ? "after reports" : "by a mod"}. Only the poster and mods can see it.</p>` : ""}
      ${p.body ? `<div class="post-body">${linkify(p.body)}</div>` : ""}
      ${mediaHtml(p)}
      <footer class="post-actions">
        <button type="button" class="pa like${on ? " on" : ""}" data-act="like" aria-pressed="${on}" aria-label="Like">${icon(on ? "heartFill" : "heart")}<span>${p.likes}</span></button>
        <button type="button" class="pa" data-act="comments" aria-label="Comments">${icon("chat")}<span>${p.comments}</span></button>
        <button type="button" class="pa" data-act="share" aria-label="Copy link">${icon("link")}<span>Share</span></button>
      </footer>
      <div class="post-comments" hidden></div>
    </article>`;
  };
  const put = (p) => (byId.set(p.id, p), p);
  const rerender = (id) => {
    const el = feed.querySelector(`.post[data-id="${id}"]`);
    const p = byId.get(id);
    if (!el || !p) return;
    const open = !el.querySelector(".post-comments").hidden;
    const box = el.querySelector(".post-comments").innerHTML;
    el.outerHTML = postHtml(p).replace('class="post', 'class="post still');
    if (open) {
      const n = feed.querySelector(`.post[data-id="${id}"] .post-comments`);
      n.innerHTML = box;
      n.hidden = false;
    }
  };

  const paintLike = (id) => {
    const b = feed.querySelector(`.post[data-id="${id}"] .pa.like`);
    const p = byId.get(id);
    if (!b || !p) return;
    const on = liked.has(id);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.innerHTML = `${icon(on ? "heartFill" : "heart")}<span>${p.likes}</span>`;
  };

  const loadLikes = async (rows) => {
    if (!me || !rows.length) return;
    try {
      const l = await S.db(`likes?select=post_id&user_id=eq.${me.id}&post_id=in.(${rows.map((r) => r.id).join(",")})`);
      l.forEach((x) => liked.add(x.post_id));
    } catch (e) {}
  };

  const loadFeed = async (reset) => {
    if (busy) return;
    busy = true;
    if (reset) {
      posts = [];
      cursor = null;
      done = false;
      feed.innerHTML = skelPosts(3);
    }
    try {
      let q = `posts?select=${POST}&limit=${PAGE}`;
      if (mode === "top") q += `&order=likes.desc,created_at.desc&offset=${posts.length}`;
      else q += `&order=created_at.desc,id.desc${cursor ? `&created_at=lt.${encodeURIComponent(cursor)}` : ""}`;
      const rows = (await S.db(q)) || [];
      await loadLikes(rows);
      if (reset) feed.innerHTML = "";
      if (single && reset) {
        const one = (await S.db(`posts?select=${POST}&id=eq.${single}`)) || [];
        await loadLikes(one);
        feed.insertAdjacentHTML(
          "beforeend",
          one.length
            ? `<div class="single">${postHtml(put(one[0]))}<a class="btn-text" href="forum.html">${icon("left")}All posts</a></div>`
            : `<div class="notice">${icon("info")}<span>That post is gone or hidden.</span></div>`
        );
        if (one.length) openComments(one[0].id);
      }
      rows.filter((r) => !(single && r.id === single)).forEach((r) => {
        posts.push(put(r));
        feed.insertAdjacentHTML("beforeend", postHtml(r));
      });
      if (!posts.length && !single) feed.innerHTML = `<div class="empty">${icon("chat")}<b>No posts yet</b><span>${me ? "Be the first. Share a clip or say hi." : "Sign in with Discord and start it off."}</span></div>`;
      if (rows.length) cursor = rows[rows.length - 1].created_at;
      if (mode === "new" && rows.length && !newest) newest = rows[0].id;
      done = rows.length < PAGE;
    } catch (e) {
      if (reset) feed.innerHTML = `<div class="notice">${icon("info")}<span>Couldn't load the forum: ${esc(friendly(e))}</span></div>`;
      else toast(friendly(e));
    }
    more.hidden = done || mode === "reports";
    busy = false;
  };
  more.addEventListener("click", () => loadFeed(false));

  /* ---------- who am I ---------- */
  const loadMe = async () => {
    me = null;
    if (!S.signedIn()) return;
    const u = await S.user();
    if (!u) return;
    for (let i = 0; i < 3 && !me; i++) {
      const rows = await S.db(`profiles?select=id,username,display_name,avatar_url,role,banned&id=eq.${u.id}`).catch(() => []);
      me = rows && rows[0];
      if (!me) await new Promise((r) => setTimeout(r, 600)); // the profile is made right after the first login
    }
  };

  const renderSide = () => {
    side.innerHTML = me
      ? `<div class="me-row">${avatar(me, "lg")}<div><b>${nameOf(me)}</b>${roleTag(me)}<span class="kicker">@${esc(me.username)}</span></div></div>
         <button type="button" class="btn btn-sm btn-line" id="signOut">${icon("logout")}Sign out</button>`
      : "";
    side.hidden = !me;
    const out = $("#signOut");
    if (out) out.onclick = async () => (await S.signOut(), location.reload());
  };

  /* ---------- the composer ---------- */
  let files = []; // { file, kind, url }
  const MAX_VIDEO = 25 * 1048576, MAX_GIF = 8 * 1048576;
  const renderComposer = () => {
    if (!me) {
      composer.innerHTML = `<div class="signin-box"><div><b>Join the conversation</b><p class="muted">Sign in with Discord to post clips and photos, like and comment. We get your Discord name, picture and email. Only your name and picture are shown.</p></div>
        <button type="button" class="btn btn-solid" data-signin>${icon("discord")}Sign in with Discord</button></div>`;
      return;
    }
    if (me.banned) {
      composer.innerHTML = `<div class="notice">${icon("lock")}<span><b style="color:var(--fg)">You're banned from posting.</b><br />You can still read. Think it's a mistake? Ask a mod on Discord.</span></div>`;
      return;
    }
    composer.innerHTML = `<form class="composer" id="cform" novalidate>
      <div class="c-row">${avatar(me)}<textarea class="inp" id="cbody" maxlength="2000" rows="3" placeholder="Share a clip, a photo or what's on your mind"></textarea></div>
      <div class="c-media" id="cmedia" hidden></div>
      <div class="c-bar">
        <label class="btn btn-sm btn-line c-attach">${icon("image")}<span>Photo / clip</span><input type="file" id="cfile" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" multiple hidden /></label>
        <span class="kicker c-hint">YouTube, TikTok and Medal links play right here</span>
        <span class="f-count" id="ccount">0 / 2000</span>
        <button class="btn btn-sm btn-solid" type="submit" id="cpost">${icon("send")}<span>Post</span></button>
      </div>
    </form>`;
    const body = $("#cbody");
    body.addEventListener("input", () => ($("#ccount").textContent = `${body.value.length} / 2000`));
    $("#cfile").addEventListener("change", (e) => addFiles([...e.target.files]));
    $("#cform").addEventListener("submit", submitPost);
    body.addEventListener("paste", (e) => {
      const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) => /^(image|video)\//.test(f.type));
      if (fs.length) e.preventDefault(), addFiles(fs);
    });
  };
  const addFiles = (list) => {
    for (const f of list) {
      if (files.length >= 4) { toast("4 photos or clips per post"); break; }
      const kind = f.type.startsWith("video/") ? "video" : f.type === "image/gif" ? "gif" : f.type.startsWith("image/") ? "image" : "";
      if (!kind) { toast(`${f.name} isn't a photo or clip`); continue; }
      if (kind === "video" && f.size > MAX_VIDEO) { toast("Clips can be 25 MB at most. Trim it, or paste a YouTube / TikTok / Medal link"); continue; }
      if (kind === "gif" && f.size > MAX_GIF) { toast("GIFs can be 8 MB at most"); continue; }
      files.push({ file: f, kind, url: URL.createObjectURL(f) });
    }
    drawFiles();
  };
  const drawFiles = () => {
    const box = $("#cmedia");
    if (!box) return;
    box.hidden = !files.length;
    box.innerHTML = files
      .map((x, i) => `<div class="c-thumb">${x.kind === "video" ? `<video src="${x.url}" muted playsinline preload="metadata"></video><span class="badge r">${icon("play")}Clip</span>` : `<img src="${x.url}" alt="" />`}<button type="button" class="ibtn" data-rm="${i}" aria-label="Remove">${icon("close")}</button></div>`)
      .join("");
    box.onclick = (e) => {
      const b = e.target.closest("[data-rm]");
      if (!b) return;
      const [x] = files.splice(Number(b.dataset.rm), 1);
      URL.revokeObjectURL(x.url);
      drawFiles();
    };
  };

  // Photos are shrunk and turned into WebP before upload; clips get a poster frame
  const toWebp = (src, w0, h0, maxW, q) =>
    new Promise((ok) => {
      const s = Math.min(1, maxW / Math.max(w0, h0));
      const c = document.createElement("canvas");
      c.width = Math.round(w0 * s);
      c.height = Math.round(h0 * s);
      c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
      c.toBlob((b) => ok({ blob: b, w: c.width, h: c.height }), "image/webp", q);
    });
  const posterOf = (file) =>
    new Promise((ok, no) => {
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = URL.createObjectURL(file);
      v.onloadeddata = () => (v.currentTime = Math.min(0.5, (v.duration || 1) / 4));
      v.onseeked = async () => {
        const out = await toWebp(v, v.videoWidth, v.videoHeight, 1280, 0.8);
        URL.revokeObjectURL(v.src);
        ok(out);
      };
      v.onerror = () => no(new Error("Couldn't read that clip. Use MP4 or WebM."));
      setTimeout(() => no(new Error("That clip took too long to load.")), 15000);
    });
  const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

  async function submitPost(e) {
    e.preventDefault();
    const btn = $("#cpost"), label = btn.querySelector("span");
    const text = $("#cbody").value.trim();
    const clip = findClip(text);
    if (!text && !files.length) return toast("Write something or add a photo / clip");
    btn.classList.add("is-busy");
    const uploaded = [];
    const media = [];
    try {
      for (let i = 0; i < files.length; i++) {
        label.textContent = files.length > 1 ? `Uploading ${i + 1}/${files.length}` : "Uploading";
        const x = files[i];
        const base = `${me.id}/${rid()}`;
        if (x.kind === "image") {
          const bmp = await createImageBitmap(x.file);
          const out = await toWebp(bmp, bmp.width, bmp.height, 1800, 0.82);
          uploaded.push(await S.upload(`${base}.webp`, out.blob));
          media.push({ type: "image", path: `${base}.webp`, w: out.w, h: out.h });
        } else if (x.kind === "gif") {
          uploaded.push(await S.upload(`${base}.gif`, x.file));
          media.push({ type: "gif", path: `${base}.gif` });
        } else {
          const poster = await posterOf(x.file).catch(() => null);
          const ext = x.file.type === "video/webm" ? "webm" : "mp4";
          uploaded.push(await S.upload(`${base}.${ext}`, x.file));
          const item = { type: "video", path: `${base}.${ext}` };
          if (poster) {
            uploaded.push(await S.upload(`${base}-p.webp`, poster.blob));
            Object.assign(item, { poster: `${base}-p.webp`, w: poster.w, h: poster.h });
          }
          media.push(item);
        }
      }
      if (clip && media.length < 4) media.push(clip);
      label.textContent = "Posting";
      const rows = await S.db(`posts?select=${POST}`, { method: "POST", body: { body: text, media }, prefer: "return=representation" });
      files.forEach((x) => URL.revokeObjectURL(x.url));
      files = [];
      renderComposer();
      sfx("success");
      toast("Posted");
      if (mode === "new" && rows && rows[0]) {
        const p = put(rows[0]);
        posts.unshift(p);
        newest = Math.max(newest, p.id);
        $(".empty", feed)?.remove();
        feed.insertAdjacentHTML(feed.querySelector(".single") ? "beforeend" : "afterbegin", postHtml(p));
      }
    } catch (err) {
      S.removeFiles(uploaded);
      sfx("error");
      toast(friendly(err));
    } finally {
      btn.classList.remove("is-busy");
      label.textContent = "Post";
    }
  }

  /* ---------- comments ---------- */
  const commentHtml = (c) => {
    const u = c.who || {};
    const mine = me && c.author === me.id;
    return `<div class="cm${c.hidden ? " is-hidden" : ""}" data-cid="${c.id}">
      ${avatar(u, "sm")}
      <div class="cm-main"><div class="nm"><b>${nameOf(u)}</b>${roleTag(u)}<span class="kicker">${esc(ago(c.created_at))}</span></div>
        <div class="cm-body">${linkify(c.body)}</div>
        ${me ? `<div class="cm-acts">${!mine ? `<button type="button" class="btn-text" data-act="report-c">${icon("flag")}Report</button>` : ""}${mine || isMod() ? `<button type="button" class="btn-text" data-act="delete-c">${icon("trash")}Delete</button>` : ""}${isMod() && !mine && !(u.role === "admin") ? `<button type="button" class="btn-text" data-act="ban-c" data-uid="${esc(c.author)}">${icon("ban")}Ban</button>` : ""}</div>` : ""}
      </div>
    </div>`;
  };
  const openComments = async (id) => {
    const el = feed.querySelector(`.post[data-id="${id}"] .post-comments`);
    if (!el) return;
    el.hidden = false;
    el.innerHTML = `<p class="kicker">Loading comments...</p>`;
    try {
      const rows = (await S.db(`comments?select=id,body,hidden,created_at,author,${WHO}&post_id=eq.${id}&order=created_at.asc&limit=300`)) || [];
      const p = byId.get(id);
      el.innerHTML = `<div class="cm-list">${rows.map(commentHtml).join("") || `<p class="kicker cm-none">No comments yet.</p>`}</div>${
        me && !me.banned && p && !p.hidden
          ? `<form class="cm-form" data-post="${id}"><input class="inp" maxlength="1000" placeholder="Write a comment" aria-label="Write a comment" /><button class="btn btn-sm btn-solid" type="submit">${icon("send")}<span>Send</span></button></form>`
          : !me ? `<button type="button" class="btn-text" data-signin>${icon("discord")}Sign in to comment</button>` : ""
      }`;
    } catch (e) {
      el.innerHTML = `<p class="kicker">${esc(friendly(e))}</p>`;
    }
  };
  feed.addEventListener("submit", async (e) => {
    const f = e.target.closest(".cm-form");
    if (!f) return;
    e.preventDefault();
    const input = f.querySelector("input"), btn = f.querySelector("button");
    const text = input.value.trim();
    if (!text) return;
    const id = Number(f.dataset.post);
    btn.classList.add("is-busy");
    try {
      const rows = await S.db(`comments?select=id,body,hidden,created_at,author,${WHO}`, { method: "POST", body: { post_id: id, body: text }, prefer: "return=representation" });
      input.value = "";
      const list = f.parentElement.querySelector(".cm-list");
      list.querySelector(".cm-none")?.remove();
      list.insertAdjacentHTML("beforeend", commentHtml(rows[0]));
      const p = byId.get(id);
      if (p) p.comments++, (feed.querySelector(`.post[data-id="${id}"] [data-act="comments"] span`).textContent = p.comments);
      sfx("select");
    } catch (err) {
      toast(friendly(err));
    }
    btn.classList.remove("is-busy");
  });

  /* ---------- menu (report / delete / hide / ban / mod) ---------- */
  const REASONS = [["spam", "Spam or ads"], ["mean", "Mean or bullying"], ["nsfw", "NSFW or gross"], ["personal", "Personal info"], ["other", "Something else"]];
  const closeMenus = () => $$(".pmenu").forEach((m) => m.remove());
  const openMenu = (anchor, items) => {
    closeMenus();
    const m = document.createElement("div");
    m.className = "pmenu";
    m.innerHTML = items.map(([act, label, ic, danger]) => `<button type="button" data-m="${act}" class="${danger ? "danger" : ""}">${icon(ic)}${esc(label)}</button>`).join("");
    anchor.parentElement.append(m);
    return new Promise((ok) => {
      const done = (v) => {
        document.removeEventListener("click", off, true);
        removeEventListener("keydown", esc_);
        m.remove();
        ok(v);
      };
      const off = (e) => !m.contains(e.target) && done(null);
      const esc_ = (e) => e.key === "Escape" && done(null);
      m.addEventListener("click", (e) => {
        const b = e.target.closest("[data-m]");
        if (b) e.stopPropagation(), done(b.dataset.m);
      });
      setTimeout(() => (document.addEventListener("click", off, true), addEventListener("keydown", esc_)), 0);
    });
  };
  const pickReason = (anchor) => openMenu(anchor, REASONS.map(([k, t]) => [k, t, "flag"]));
  const report = async (anchor, body) => {
    const reason = await pickReason(anchor);
    if (!reason) return;
    try {
      await S.db("reports", { method: "POST", body: { ...body, reason } });
      toast("Thanks. A mod will take a look.");
    } catch (e) {
      toast(friendly(e));
    }
  };
  const ban = async (uid, name) => {
    if (!confirm(`Ban ${name}? They can still read, but can't post, comment or like anymore.`)) return;
    try {
      await S.rpc("set_ban", { target: uid, value: true });
      toast(`${name} is banned`);
      [...byId.values()].filter((p) => p.author === uid).forEach((p) => ((p.who.banned = true), rerender(p.id)));
    } catch (e) {
      toast(friendly(e));
    }
  };
  const deletePost = async (p) => {
    if (!confirm("Delete this post for good?")) return;
    try {
      S.removeFiles((p.media || []).flatMap((x) => [x.path, x.poster]).filter(Boolean));
      await S.db(`posts?id=eq.${p.id}`, { method: "DELETE" });
      byId.delete(p.id);
      feed.querySelector(`.post[data-id="${p.id}"]`)?.remove();
      toast("Deleted");
    } catch (e) {
      toast(friendly(e));
    }
  };

  /* ---------- photo viewer ---------- */
  const viewPhotos = (p, start) => {
    const pics = (p.media || []).filter((x) => x.type === "image" || x.type === "gif");
    let i = Math.max(0, pics.indexOf((p.media || [])[start]));
    const v = document.createElement("div");
    v.className = "viewer";
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-modal", "true");
    const paint = () => {
      v.innerHTML = `<div class="v-top"><span class="kicker">${pics.length > 1 ? `${i + 1} / ${pics.length}` : ""}</span><button type="button" class="ibtn" data-v="close" aria-label="Close">${icon("close")}</button></div>
        <div class="v-stage"><div class="v-media"><img src="${esc(S.fileUrl(pics[i].path))}" alt="" /></div>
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

  /* ---------- clicks in the feed ---------- */
  feed.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const postEl = b.closest(".post") || b.closest('.rep[data-kind="post"]');
    const id = postEl ? Number(postEl.dataset.id) : 0;
    const p = byId.get(id);
    const act = b.dataset.act;
    const needMe = () => (me ? true : (toast("Sign in with Discord first"), false));

    if (act === "like") {
      if (!needMe() || !p) return;
      if (me.banned) return toast("You're banned from liking");
      const on = !liked.has(id);
      on ? liked.add(id) : liked.delete(id);
      p.likes += on ? 1 : -1;
      paintLike(id);
      sfx("select");
      try {
        if (on) await S.db("likes", { method: "POST", body: { post_id: id } });
        else await S.db(`likes?post_id=eq.${id}&user_id=eq.${me.id}`, { method: "DELETE" });
      } catch (err) {
        on ? liked.delete(id) : liked.add(id);
        p.likes += on ? -1 : 1;
        paintLike(id);
        toast(friendly(err));
      }
    } else if (act === "comments") {
      const box = postEl.querySelector(".post-comments");
      box.hidden ? openComments(id) : (box.hidden = true);
    } else if (act === "share") {
      copy(`${location.origin}${location.pathname}?p=${id}`, "Link copied");
    } else if (act === "view") {
      viewPhotos(p, Number(b.dataset.i));
    } else if (act === "embed") {
      const x = p.media[Number(b.dataset.i)];
      const c = clipOf(x);
      b.outerHTML = `<div class="pm-item embed on${c.tall ? " tall" : ""}"><iframe src="${esc(c.embed(x.id))}" title="${esc(x.site)} clip" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
    } else if (act === "menu" && p) {
      const mine = me && p.author === me.id;
      const u = p.who || {};
      const items = [];
      if (!mine) items.push(["report", "Report", "flag"]);
      if (isMod()) items.push(["hide", p.hidden ? "Show again" : "Hide", "eyeoff"]);
      if (mine || isMod()) items.push(["delete", "Delete", "trash", true]);
      if (isMod() && !mine && u.role !== "admin") items.push(u.banned ? ["unban", `Unban @${u.username}`, "ban"] : ["ban", `Ban @${u.username}`, "ban", true]);
      if (isAdmin() && !mine && u.role !== "admin") items.push(u.role === "mod" ? ["unmod", "Remove mod", "user"] : ["mod", "Make mod", "user"]);
      const pick = await openMenu(b, items);
      if (pick === "report") report(b, { post_id: id });
      if (pick === "delete") deletePost(p);
      if (pick === "hide") {
        try {
          await S.db(`posts?id=eq.${id}`, { method: "PATCH", body: { hidden: !p.hidden } });
          p.hidden = !p.hidden;
          rerender(id);
          toast(p.hidden ? "Hidden" : "Visible again");
        } catch (err) { toast(friendly(err)); }
      }
      if (pick === "ban") ban(p.author, `@${u.username}`);
      if (pick === "unban") {
        try { await S.rpc("set_ban", { target: p.author, value: false }); u.banned = false; rerender(id); toast("Unbanned"); } catch (err) { toast(friendly(err)); }
      }
      if (pick === "mod" || pick === "unmod") {
        try { await S.rpc("set_role", { target: p.author, value: pick === "mod" ? "mod" : "user" }); u.role = pick === "mod" ? "mod" : "user"; rerender(id); toast(pick === "mod" ? `@${u.username} is a mod now` : "Mod removed"); } catch (err) { toast(friendly(err)); }
      }
    } else if (act === "report-c") {
      report(b, { comment_id: Number(b.closest(".cm").dataset.cid) });
    } else if (act === "delete-c") {
      if (!confirm("Delete this comment?")) return;
      const cm = b.closest(".cm");
      try {
        await S.db(`comments?id=eq.${cm.dataset.cid}`, { method: "DELETE" });
        cm.remove();
        if (p) p.comments = Math.max(0, p.comments - 1), (postEl.querySelector('[data-act="comments"] span').textContent = p.comments);
      } catch (err) { toast(friendly(err)); }
    } else if (act === "ban-c") {
      ban(b.dataset.uid, "this player");
    }
  });

  /* ---------- reports queue (mods) ---------- */
  const loadReports = async () => {
    feed.innerHTML = `<p class="kicker">Loading reports...</p>`;
    more.hidden = true;
    try {
      const rows = (await S.db(`reports?select=id,reason,post_id,comment_id,created_at,post:posts!post_id(${POST}),comment:comments!comment_id(id,body,hidden,post_id,created_at,author,${WHO})&resolved=eq.false&order=created_at.desc&limit=300`)) || [];
      const groups = new Map();
      rows.forEach((r) => {
        const k = r.post_id ? `p${r.post_id}` : `c${r.comment_id}`;
        const g = groups.get(k) || { key: k, post: r.post, comment: r.comment, reasons: {}, n: 0 };
        g.reasons[r.reason] = (g.reasons[r.reason] || 0) + 1;
        g.n++;
        groups.set(k, g);
      });
      const list = [...groups.values()].filter((g) => g.post || g.comment);
      list.forEach((g) => g.post && put(g.post));
      $("#tabReports sup") && ($("#tabReports sup").textContent = list.length);
      feed.innerHTML = list.length
        ? list
            .map((g) => {
              const item = g.post || g.comment;
              const u = item.who || {};
              const why = Object.entries(g.reasons).map(([k, n]) => `${(REASONS.find((r) => r[0] === k) || [k, k])[1]}${n > 1 ? ` x${n}` : ""}`).join(", ");
              return `<div class="rep" data-key="${g.key}" data-kind="${g.post ? "post" : "comment"}" data-id="${item.id}" data-uid="${esc(item.author)}">
                <div class="rep-head"><span class="tag t-mod">${g.n} report${g.n > 1 ? "s" : ""}</span><span class="kicker">${esc(why)}</span>${item.hidden ? `<span class="tag">Hidden</span>` : ""}</div>
                <div class="rep-who">${avatar(u, "sm")}<b>${nameOf(u)}</b><span class="kicker">@${esc(u.username || "")}</span></div>
                ${item.body ? `<div class="post-body">${linkify(item.body)}</div>` : ""}
                ${g.post ? mediaHtml(g.post) : `<a class="btn-text" href="?p=${item.post_id}" target="_blank">${icon("out")}Open the post</a>`}
                <div class="rep-acts">
                  <button type="button" class="btn btn-sm btn-line" data-r="keep">${icon("check")}Keep it</button>
                  <button type="button" class="btn btn-sm btn-line" data-r="hide">${icon("eyeoff")}${item.hidden ? "Keep hidden" : "Hide"}</button>
                  <button type="button" class="btn btn-sm btn-line" data-r="delete">${icon("trash")}Delete</button>
                  ${u.role === "admin" || u.banned ? "" : `<button type="button" class="btn btn-sm btn-line" data-r="ban">${icon("ban")}Ban @${esc(u.username || "")}</button>`}
                </div>
              </div>`;
            })
            .join("")
        : `<div class="empty">${icon("check")}<b>No open reports</b><span>All clear.</span></div>`;
    } catch (e) {
      feed.innerHTML = `<div class="notice">${icon("info")}<span>${esc(friendly(e))}</span></div>`;
    }
  };
  feed.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-r]");
    if (!b) return;
    const rep = b.closest(".rep");
    const kind = rep.dataset.kind, id = Number(rep.dataset.id), table = kind === "post" ? "posts" : "comments", col = kind === "post" ? "post_id" : "comment_id";
    const resolve = () => S.db(`reports?${col}=eq.${id}`, { method: "PATCH", body: { resolved: true } });
    try {
      if (b.dataset.r === "keep") {
        await S.db(`${table}?id=eq.${id}`, { method: "PATCH", body: { hidden: false } });
        await resolve();
      } else if (b.dataset.r === "hide") {
        await S.db(`${table}?id=eq.${id}`, { method: "PATCH", body: { hidden: true } });
        await resolve();
      } else if (b.dataset.r === "delete") {
        if (!confirm(`Delete this ${kind} for good?`)) return;
        await S.db(`${table}?id=eq.${id}`, { method: "DELETE" });
      } else if (b.dataset.r === "ban") {
        await ban(rep.dataset.uid, "this player");
        return;
      }
      rep.remove();
      toast("Done");
      if (!$(".rep", feed)) loadReports();
    } catch (err) {
      toast(friendly(err));
    }
  });

  /* ---------- tabs, new-post check, sign in ---------- */
  const renderTabs = () => {
    tabs.innerHTML = `<button type="button" class="chip${mode === "new" ? " on" : ""}" data-mode="new">New</button><button type="button" class="chip${mode === "top" ? " on" : ""}" data-mode="top">Top</button>${
      isMod() ? `<button type="button" class="chip${mode === "reports" ? " on" : ""}" data-mode="reports" id="tabReports">${icon("flag")}Reports<sup></sup></button>` : ""
    }`;
  };
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b || b.dataset.mode === mode) return;
    mode = b.dataset.mode;
    renderTabs();
    fresh.hidden = true;
    mode === "reports" ? loadReports() : loadFeed(true);
  });
  document.addEventListener("click", (e) => e.target.closest("[data-signin]") && S.signIn());
  setInterval(async () => {
    if (mode !== "new" || document.hidden || !newest) return;
    try {
      const r = await S.db("posts?select=id&order=id.desc&limit=1");
      if (r && r[0] && r[0].id > newest) fresh.hidden = false;
    } catch (e) {}
  }, 60000);
  fresh.addEventListener("click", () => ((fresh.hidden = true), (newest = 0), loadFeed(true), scrollTo({ top: 0, behavior: "smooth" })));

  (async () => {
    if (S.loginError) toast(`Discord login didn't work: ${S.loginError}`);
    renderComposer();
    renderSide();
    await loadMe();
    renderComposer();
    renderSide();
    renderTabs();
    loadFeed(true);
    if (isMod()) S.db("reports?select=id&resolved=eq.false&limit=500").then((r) => $("#tabReports sup") && ($("#tabReports sup").textContent = (r || []).length || "")).catch(() => {});
  })();
})();
