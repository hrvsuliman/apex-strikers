/* Forum: Discord login, posts with photos / clips / clip links, likes, comments, reports, mod tools. Data lives in Supabase (js/supa.js). */
(() => {
  "use strict";
  const { $, $$, esc, icon, toast, copy } = window.Apex;
  const S = window.Supa;
  const sfx = (n) => window.Apex.sfx && window.Apex.sfx.play(n);
  // forum.html shows the feed; profile.html (data-view="profile") shows one player and their posts
  const onProfile = document.body.dataset.view === "profile";
  const composer = $("#composer"), feed = $("#feed"), side = $("#me"), tabs = $("#tabs"), more = $("#more"), fresh = $("#fresh"), topBox = $("#top"), prof = $("#profile");

  if (!S.ready) {
    const soon = `<div class="notice">${icon("lock")}<span><b style="color:var(--fg)">The forum opens soon.</b><br />Join the Discord in the meantime, that's where we post first.</span></div>`;
    if (composer) composer.innerHTML = soon;
    if (prof) prof.innerHTML = soon;
    if (tabs) tabs.hidden = true;
    feed.hidden = true;
    $$(".prof-posts-head").forEach((h) => (h.hidden = true));
    if (side) side.innerHTML = `<p class="muted">Until then, the Discord is the place to talk.</p><a class="btn btn-solid" data-link="discord" href="${esc(window.APEX_CONFIG.discord)}" target="_blank" rel="noopener">${icon("discord")}Join the Discord</a>`;
    return;
  }

  const RANK = "player:players(roblox_id,roblox_name,tier,division,points,stats)";
  const WHO = `who:profiles!author(id,username,display_name,avatar_url,avatar,accent,role,banned,${RANK})`; // !author = the poster (not the people who liked it)
  const POST = `id,body,media,card,likes,score,comments,reports,hidden,created_at,author,${WHO}`;
  const ME = `id,username,discord_username,display_name,avatar_url,avatar,banner,bio,accent,setup_done,roblox_id,roblox_name,role,banned,created_at,${RANK}`;
  const PAGE = 15;
  const params = new URLSearchParams(location.search);
  const single = onProfile ? 0 : Number(params.get("p")) || 0;
  let me = null, mode = "new", posts = [], votes = new Map(), pollCounts = new Map(), myPoll = new Map(), cursor = null, done = false, busy = false, newest = 0;
  let author = null; // the profile being viewed on profile.html
  let followedPosts = new Set(), followees = null; // posts I follow, players I follow (loaded when needed)
  const byId = new Map();
  const isMod = () => !!me && !me.banned && ["mod", "admin", "owner"].includes(me.role);
  const isAdmin = () => !!me && !me.banned && ["admin", "owner"].includes(me.role);
  const isOwner = () => !!me && !me.banned && me.role === "owner";
  // who I may ban / reset: mods handle players, admins handle mods too, only the owner handles admins, nobody touches the owner
  const canPunish = (u) => isMod() && !!u && u.role !== "owner" && (u.role !== "admin" || isOwner()) && (u.role !== "mod" || isAdmin());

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
    bad_username: "Usernames are 3 to 20 characters: a-z, 0-9, _ and . only.",
    name_taken: "That username is taken. Try another one.",
    bad_poll: "A poll needs a question in the text box and 2 to 6 answers.",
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
  const picOf = (u) => (u && u.avatar ? S.fileUrl(u.avatar) : (u && u.avatar_url) || "");
  const avatar = (u, cls = "") => {
    const src = picOf(u);
    const acc = (u && u.accent) || "";
    return src
      ? `<img class="av ${cls}" data-acc="${esc(acc)}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
      : `<span class="av av-x ${cls}" data-acc="${esc(acc)}">${esc(((u && (u.display_name || u.username)) || "?").charAt(0).toUpperCase())}</span>`;
  };
  const roleTag = (u) =>
    u && u.role === "owner" ? `<span class="tag t-owner">Owner</span>` : u && u.role === "admin" ? `<span class="tag t-admin">Admin</span>` : u && u.role === "mod" ? `<span class="tag t-mod">Mod</span>` : "";
  const skelPosts = (n) => Array.from({ length: n }, () => `<div class="post skel" aria-hidden="true"><div class="post-head"><span class="av"></span><div class="who"><div class="bar w30"></div></div></div><div class="bar w60"></div><div class="bar w90"></div></div>`).join("");
  const nameOf = (u) => esc((u && (u.display_name || u.username)) || "Player");
  // links with a real preview in Discord when the share worker is set up
  const SHARE = String(window.APEX_CONFIG.share || "").replace(/[/]+$/, "");
  const shareUrl = (kind, key, plain) => (SHARE ? `${SHARE}/${kind}/${encodeURIComponent(key)}` : plain);
  const profUrl = (u) => `profile.html?u=${encodeURIComponent((u && u.username) || "")}`;

  // In-game ladder rank (Bronze..Apex, I-III), synced from the game into "players"
  const TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Apex"];
  const ROMAN = ["", "I", "II", "III"];
  const one = (x) => (Array.isArray(x) ? x[0] : x) || null;
  const rankOf = (u) => {
    const p = one(u && u.player);
    return p && TIERS.includes(p.tier) ? p : null;
  };
  const rankLabel = (p) => (p ? `${p.tier}${p.tier !== "Apex" && p.division ? " " + ROMAN[p.division] : ""}` : "");
  const rankBadge = (p, cls = "") =>
    p ? `<img class="rk ${cls}" src="media/ranks/${p.tier.toLowerCase()}.webp" alt="${esc(rankLabel(p))}" title="${esc(rankLabel(p))}" width="22" height="22" decoding="async" />` : "";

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

  const pollOf = (p) => (Array.isArray(p.media) ? p.media : []).find((x) => x && x.type === "poll") || null;
  // Poll: vote by clicking an answer; after voting (or when signed out) the bars show the results
  const pollHtml = (p) => {
    const poll = pollOf(p);
    if (!poll) return "";
    const counts = pollCounts.get(p.id) || [];
    const total = counts.reduce((a, n) => a + (n || 0), 0);
    const mine = myPoll.has(p.id) ? myPoll.get(p.id) : -1;
    const showResults = mine !== -1 || !me;
    return `<div class="poll${showResults ? " voted" : ""}">${poll.options
      .map((o, i) => {
        const n = counts[i] || 0;
        const pct = total ? Math.round((n / total) * 100) : 0;
        return `<button type="button" class="poll-opt${i === mine ? " mine" : ""}" data-act="poll" data-c="${i}" aria-pressed="${i === mine}"${!me ? " disabled" : ""}>
          <span class="poll-bar" style="width:${showResults ? pct : 0}%"></span>
          <span class="poll-label">${i === mine ? icon("check") : ""}${esc(o)}</span>
          ${showResults ? `<span class="poll-pct">${pct}%</span>` : ""}
        </button>`;
      })
      .join("")}<p class="kicker poll-foot">${total} vote${total === 1 ? "" : "s"}${mine !== -1 ? " · tap another answer to change your vote" : me ? " · tap an answer to vote" : " · sign in to vote"}</p></div>`;
  };
  const paintPoll = (id) => {
    const el = feed.querySelector(`.post[data-id="${id}"] .poll`);
    const p = byId.get(id);
    if (el && p) el.outerHTML = pollHtml(p);
  };
  const loadPolls = async (rows) => {
    const ids = rows.filter((r) => pollOf(r)).map((r) => r.id);
    if (!ids.length) return;
    try {
      const counts = (await S.rpc("poll_counts", { ids })) || [];
      ids.forEach((id) => pollCounts.set(id, []));
      counts.forEach((c) => (pollCounts.get(c.post_id)[c.choice] = Number(c.votes)));
      if (me) {
        const mine = (await S.db(`poll_votes?select=post_id,choice&user_id=eq.${me.id}&post_id=in.(${ids.join(",")})`)) || [];
        mine.forEach((v) => myPoll.set(v.post_id, v.choice));
      }
    } catch (e) {}
  };

  const mediaHtml = (p) => {
    const m = (Array.isArray(p.media) ? p.media : []).filter((x) => x && x.type !== "poll");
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
    return `<article class="post${p.hidden ? " is-hidden" : ""}" data-id="${p.id}">
      <header class="post-head">
        <a class="av-link" href="${profUrl(u)}" aria-label="${nameOf(u)}'s profile">${avatar(u)}</a>
        <div class="who"><div class="nm"><a class="nm-link" href="${profUrl(u)}"><b>${nameOf(u)}</b></a>${rankBadge(rankOf(u))}${roleTag(u)}${u.banned ? `<span class="tag">Banned</span>` : ""}</div>
          <span class="kicker">@${esc(u.username || "")} · <a class="when" href="?p=${p.id}" title="${esc(new Date(p.created_at).toLocaleString())}">${esc(ago(p.created_at))}</a></span></div>
        ${me ? `<button type="button" class="ibtn more" data-act="menu" aria-label="More options">${icon("dots")}</button>` : ""}
      </header>
      ${p.hidden ? `<p class="hidden-note kicker">${icon("eyeoff")}Hidden ${p.reports >= 5 ? "after reports" : "by a mod"}. Only the poster and mods can see it.</p>` : ""}
      ${p.body ? `<div class="post-body">${linkify(p.body)}</div>` : ""}
      ${pollHtml(p)}
      ${mediaHtml(p)}
      <footer class="post-actions">
        ${voteHtml(p)}
        <button type="button" class="pa" data-act="comments" aria-label="Comments">${icon("chat")}<span>${p.comments}</span></button>
        <button type="button" class="pa" data-act="share" aria-label="Copy link">${icon("link")}<span>Share</span></button>
      </footer>
      <div class="post-comments" hidden></div>
    </article>`;
  };
  const put = (p) => (byId.set(p.id, p), p);

  /* ---------- preview pictures for shared links (posts without a photo get a drawn card) ---------- */
  const hasVisual = (p) => (Array.isArray(p.media) ? p.media : []).some((x) => x && (x.type === "image" || x.type === "gif" || x.type === "video" || (x.type === "embed" && x.site === "YouTube")));
  const cardQueue = [];
  let cardBusy = false, cardsMade = 0;
  const makeCard = async (p) => {
    const u = p.who || {};
    const poll = pollOf(p);
    const blob = await window.ApexCard.render({
      kicker: poll ? "Apex Strikers · Forum poll" : "Apex Strikers · Forum",
      author: { name: u.display_name || u.username, handle: u.username, pic: picOf(u) },
      text: p.body,
      options: poll ? poll.options : null,
    });
    const path = await S.upload(`${me.id}/card-${rid()}.png`, blob);
    await S.rpc("set_post_card", { pid: p.id, path });
    p.card = path;
  };
  const ensureCards = (list) => {
    if (!me || me.banned || !window.ApexCard) return;
    for (const p of list) if (p && !p.card && !hasVisual(p) && (p.author === me.id || isAdmin()) && !cardQueue.includes(p)) cardQueue.push(p);
    if (cardBusy) return;
    cardBusy = true;
    (async () => {
      while (cardQueue.length && cardsMade < 12) {
        const p = cardQueue.shift();
        try { await makeCard(p); cardsMade++; } catch (e) { /* try again next visit */ }
      }
      cardBusy = false;
    })();
  };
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

  // Up / down votes like Reddit: the number is ups minus downs
  function voteHtml(p) {
    const v = votes.get(p.id) || 0;
    return `<div class="vote${v === 1 ? " up" : v === -1 ? " down" : ""}">
      <button type="button" class="vb" data-act="vote" data-v="1" aria-label="Upvote" aria-pressed="${v === 1}">${icon("up")}</button>
      <span class="vs">${p.score || 0}</span>
      <button type="button" class="vb" data-act="vote" data-v="-1" aria-label="Downvote" aria-pressed="${v === -1}">${icon("down")}</button>
    </div>`;
  }
  const paintVote = (id) => {
    const el = feed.querySelector(`.post[data-id="${id}"] .vote`);
    const p = byId.get(id);
    if (el && p) el.outerHTML = voteHtml(p);
  };

  const loadLikes = async (rows) => {
    if (!me || !rows.length) return;
    try {
      const l = await S.db(`likes?select=post_id,value&user_id=eq.${me.id}&post_id=in.(${rows.map((r) => r.id).join(",")})`);
      l.forEach((x) => votes.set(x.post_id, x.value || 1));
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
      let q = `posts?select=${POST}&limit=${PAGE}${author ? `&author=eq.${author.id}` : ""}`;
      if (mode === "following") {
        const ids = await myFollowees();
        q += `&author=in.(${(ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).join(",")})`;
      }
      if (mode === "top") q += `&order=score.desc,created_at.desc&offset=${posts.length}`;
      else q += `&order=created_at.desc,id.desc${cursor ? `&created_at=lt.${encodeURIComponent(cursor)}` : ""}`;
      const rows = (await S.db(q)) || [];
      await Promise.all([loadLikes(rows), loadPolls(rows)]);
      if (reset) feed.innerHTML = "";
      if (single && reset) {
        const one = (await S.db(`posts?select=${POST}&id=eq.${single}`)) || [];
        await Promise.all([loadLikes(one), loadPolls(one)]);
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
      if (!posts.length && !single)
        feed.innerHTML = author
          ? `<div class="empty">${icon("chat")}<b>No posts yet</b><span>${me && me.id === author.id ? `Your posts show up here. <a class="btn-text" href="forum.html">Go to the forum</a>` : "Nothing here yet."}</span></div>`
          : mode === "following"
            ? `<div class="empty">${icon("user")}<b>Nothing from people you follow</b><span>Open someone's profile and press Follow. Their new posts show up here.</span></div>`
            : `<div class="empty">${icon("chat")}<b>No posts yet</b><span>${me ? "Be the first. Share a clip or say hi." : "Sign in with Discord and start it off."}</span></div>`;
      ensureCards([...byId.values()]);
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
      const rows = await S.db(`profiles?select=${ME}&id=eq.${u.id}`).catch(() => []);
      me = rows && rows[0];
      if (!me) await new Promise((r) => setTimeout(r, 600)); // the profile is made right after the first login
    }
    if (me) {
      const fp = await S.db(`post_follows?select=post_id&user_id=eq.${me.id}&limit=2000`).catch(() => []);
      followedPosts = new Set((fp || []).map((x) => x.post_id));
    }
  };
  const myFollowees = async () => {
    if (followees) return followees;
    const rows = me ? await S.db(`follows?select=followee&follower=eq.${me.id}&limit=1000`).catch(() => []) : [];
    return (followees = (rows || []).map((x) => x.followee));
  };

  const renderSide = () => {
    if (!side) return;
    side.innerHTML = me
      ? `<a class="me-row" href="${profUrl(me)}">${avatar(me, "lg")}<div><b>${nameOf(me)}</b>${rankBadge(rankOf(me), "sm")}${roleTag(me)}<span class="kicker">@${esc(me.username)}</span></div></a>
         <div class="me-btns">
           <a class="btn btn-sm btn-line" href="${profUrl(me)}">${icon("user")}Profile</a>
           <button type="button" class="btn btn-sm btn-line" data-edit-profile>${icon("edit")}Edit</button>
         </div>
         <button type="button" class="btn-text" id="signOut">${icon("logout")}Sign out</button>`
      : "";
    side.hidden = !me;
    const out = $("#signOut");
    if (out) out.onclick = async () => (await S.signOut(), location.reload());
  };

  /* ---------- top players (in-game ladder) ---------- */
  const loadTop = async () => {
    if (!topBox) return;
    try {
      const rows = (await S.db(`players?select=roblox_id,roblox_name,tier,division,points,profile:profiles(username,display_name,avatar,avatar_url,accent)&tier=neq.&order=points.desc&limit=8`)) || [];
      if (!rows.length) return;
      topBox.innerHTML = `<p class="kicker">Top players</p><ol class="top-list">${rows
        .map((r, i) => {
          const p = one(r.profile);
          const name = p ? nameOf(p) : esc(r.roblox_name || "Player");
          const inner = `<span class="n">${String(i + 1).padStart(2, "0")}</span>${rankBadge(r)}<span class="t-name">${name}</span><span class="t-lp">${r.points} LP</span>`;
          return `<li>${p ? `<a href="${profUrl(p)}">${inner}</a>` : `<span>${inner}</span>`}</li>`;
        })
        .join("")}</ol><p class="muted small">From the in-game ladder. Link your Roblox account on your profile to show your rank here.</p>`;
      topBox.hidden = false;
    } catch (e) {}
  };

  /* ---------- the composer ---------- */
  let files = []; // { file, kind, url }
  const MAX_VIDEO = 25 * 1048576, MAX_GIF = 8 * 1048576;
  const renderComposer = () => {
    if (!composer) return;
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
      <div class="c-poll" id="cpoll" hidden>
        <p class="kicker">Poll · the text above is the question</p>
        <div class="c-poll-opts" id="cpollOpts"></div>
        <div class="c-poll-bar"><button type="button" class="btn-text" id="cpollAdd">${icon("plus")}Add an answer</button><button type="button" class="btn-text" id="cpollOff">${icon("close")}Remove poll</button></div>
      </div>
      <div class="c-bar">
        <label class="btn btn-sm btn-line c-attach">${icon("image")}<span>Photo / clip</span><input type="file" id="cfile" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" multiple hidden /></label>
        <button type="button" class="btn btn-sm btn-line c-pollbtn" id="cpollOn">${icon("poll")}<span>Poll</span></button>
        <span class="kicker c-hint">YouTube, TikTok and Medal links play right here</span>
        <span class="f-count" id="ccount">0 / 2000</span>
        <button class="btn btn-sm btn-solid" type="submit" id="cpost">${icon("send")}<span>Post</span></button>
      </div>
    </form>`;
    const body = $("#cbody");
    body.addEventListener("input", () => ($("#ccount").textContent = `${body.value.length} / 2000`));
    $("#cfile").addEventListener("change", (e) => addFiles([...e.target.files]));
    $("#cform").addEventListener("submit", submitPost);
    // poll editor
    const box = $("#cpoll"), opts = $("#cpollOpts");
    const optRow = (v = "") => `<div class="c-poll-row"><input class="inp" maxlength="80" placeholder="Answer" value="${esc(v)}" /><button type="button" class="ibtn" data-rmopt aria-label="Remove answer">${icon("close")}</button></div>`;
    const sync = () => {
      const n = opts.children.length;
      $("#cpollAdd").hidden = n >= 6;
      opts.querySelectorAll("[data-rmopt]").forEach((b) => (b.disabled = n <= 2));
    };
    $("#cpollOn").addEventListener("click", () => {
      if (!box.hidden) return;
      box.hidden = false;
      opts.innerHTML = optRow() + optRow();
      sync();
      body.placeholder = "Ask your question";
      body.focus();
    });
    $("#cpollOff").addEventListener("click", () => {
      box.hidden = true;
      opts.innerHTML = "";
      body.placeholder = "Share a clip, a photo or what's on your mind";
    });
    $("#cpollAdd").addEventListener("click", () => {
      opts.insertAdjacentHTML("beforeend", optRow());
      sync();
      opts.lastElementChild.querySelector("input").focus();
    });
    opts.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rmopt]");
      if (b && opts.children.length > 2) b.parentElement.remove(), sync();
    });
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
    const pollBox = $("#cpoll");
    let poll = null;
    if (pollBox && !pollBox.hidden) {
      const answers = [...pollBox.querySelectorAll("input")].map((x) => x.value.trim()).filter(Boolean);
      if (!text) return toast("Write the poll question in the text box");
      if (answers.length < 2) return toast("A poll needs at least 2 answers");
      if (new Set(answers.map((x) => x.toLowerCase())).size !== answers.length) return toast("Two answers are the same");
      poll = { type: "poll", options: answers.slice(0, 6) };
    }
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
      if (poll) media.push(poll);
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
        if (pollOf(p)) pollCounts.set(p.id, []);
        posts.unshift(p);
        newest = Math.max(newest, p.id);
        $(".empty", feed)?.remove();
        feed.insertAdjacentHTML(feed.querySelector(".single") ? "beforeend" : "afterbegin", postHtml(p));
      }
      if (rows && rows[0]) ensureCards([rows[0]]);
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
      <a class="av-link" href="${profUrl(u)}" aria-label="${nameOf(u)}'s profile">${avatar(u, "sm")}</a>
      <div class="cm-main"><div class="nm"><a class="nm-link" href="${profUrl(u)}"><b>${nameOf(u)}</b></a>${rankBadge(rankOf(u), "sm")}${roleTag(u)}<span class="kicker">${esc(ago(c.created_at))}</span></div>
        <div class="cm-body">${linkify(c.body)}</div>
        ${me ? `<div class="cm-acts">${!mine ? `<button type="button" class="btn-text" data-act="report-c">${icon("flag")}Report</button>` : ""}${mine || canPunish(u) ? `<button type="button" class="btn-text" data-act="delete-c">${icon("trash")}Delete</button>` : ""}${!mine && canPunish(u) ? `<button type="button" class="btn-text" data-act="ban-c" data-uid="${esc(c.author)}">${icon("ban")}Ban</button>` : ""}</div>` : ""}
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

    if (act === "poll") {
      if (!needMe() || !p) return;
      if (me.banned) return toast("You're banned from voting");
      const c = Number(b.dataset.c);
      const was = myPoll.has(id) ? myPoll.get(id) : -1;
      if (was === c) return;
      const counts = pollCounts.get(id) || [];
      const apply = (from, to) => {
        if (from !== -1) counts[from] = Math.max(0, (counts[from] || 0) - 1);
        if (to !== -1) counts[to] = (counts[to] || 0) + 1;
        pollCounts.set(id, counts);
        to === -1 ? myPoll.delete(id) : myPoll.set(id, to);
        paintPoll(id);
      };
      apply(was, c);
      sfx("select");
      try {
        if (was === -1) await S.db("poll_votes", { method: "POST", body: { post_id: id, choice: c } });
        else await S.db(`poll_votes?post_id=eq.${id}&user_id=eq.${me.id}`, { method: "PATCH", body: { choice: c } });
      } catch (err) {
        apply(c, was);
        toast(friendly(err));
      }
    } else if (act === "vote") {
      if (!needMe() || !p) return;
      if (me.banned) return toast("You're banned from voting");
      const want = Number(b.dataset.v);
      const was = votes.get(id) || 0;
      const now = was === want ? 0 : want; // same arrow again = take the vote back
      const apply = (from, to) => {
        p.score = (p.score || 0) - from + to;
        p.likes = Math.max(0, (p.likes || 0) - (from === 1 ? 1 : 0) + (to === 1 ? 1 : 0));
        to ? votes.set(id, to) : votes.delete(id);
        paintVote(id);
      };
      apply(was, now);
      sfx("select");
      try {
        if (!was) await S.db("likes", { method: "POST", body: { post_id: id, value: now } });
        else if (!now) await S.db(`likes?post_id=eq.${id}&user_id=eq.${me.id}`, { method: "DELETE" });
        else await S.db(`likes?post_id=eq.${id}&user_id=eq.${me.id}`, { method: "PATCH", body: { value: now } });
      } catch (err) {
        apply(now, was);
        toast(friendly(err));
      }
    } else if (act === "comments") {
      const box = postEl.querySelector(".post-comments");
      box.hidden ? openComments(id) : (box.hidden = true);
    } else if (act === "share") {
      const sp = byId.get(id);
      // the picture id rides along, so Discord fetches a fresh preview once the picture exists
      const ver = sp && sp.card ? `?v=${String(sp.card).slice(-12, -4)}` : "";
      copy(SHARE ? shareUrl("p", id) + ver : `${location.origin}${location.pathname.replace(/[^/]*$/, "")}forum.html?p=${id}`, "Link copied");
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
      if (me && !mine) items.push(followedPosts.has(p.id) ? ["fpost", "Unfollow post", "bellOff"] : ["fpost", "Follow post", "bell"]);
      if (!mine) items.push(["report", "Report", "flag"]);
      if (mine ? isMod() : canPunish(u)) items.push(["hide", p.hidden ? "Show again" : "Hide", "eyeoff"]);
      if (mine || canPunish(u)) items.push(["delete", "Delete", "trash", true]);
      if (!mine && canPunish(u)) items.push(u.banned ? ["unban", `Unban @${u.username}`, "ban"] : ["ban", `Ban @${u.username}`, "ban", true]);
      if (!mine && canPunish(u)) items.push(["reset", "Reset name, picture, bio", "refresh"]);
      if (!mine && isAdmin() && u.role !== "owner" && (u.role !== "admin" || isOwner())) {
        if (u.role === "admin") items.push(["unadmin", "Remove admin", "user"]);
        else items.push(u.role === "mod" ? ["unmod", "Remove mod", "user"] : ["mod", "Make mod", "user"]);
        if (isOwner() && u.role !== "admin") items.push(["admin", "Make admin", "user"]);
      }
      const pick = await openMenu(b, items);
      if (pick === "fpost") {
        const on = followedPosts.has(p.id);
        try {
          if (on) await S.db(`post_follows?user_id=eq.${me.id}&post_id=eq.${p.id}`, { method: "DELETE" }), followedPosts.delete(p.id);
          else await S.db("post_follows", { method: "POST", body: { user_id: me.id, post_id: p.id }, prefer: "resolution=ignore-duplicates" }), followedPosts.add(p.id);
          toast(on ? "Unfollowed" : "Following. New comments ping your bell.");
        } catch (err) { toast(friendly(err)); }
        return;
      }
      if (pick === "reset") {
        if (!confirm(`Reset @${u.username}'s name, picture, banner and bio?`)) return;
        try {
          await S.rpc("reset_profile", { target: p.author });
          Object.assign(u, { display_name: u.username, avatar: "" });
          [...byId.values()].filter((x) => x.author === p.author).forEach((x) => rerender(x.id));
          toast("Profile reset");
        } catch (err) { toast(friendly(err)); }
      }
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
      if (["mod", "unmod", "admin", "unadmin"].includes(pick)) {
        const value = pick === "mod" ? "mod" : pick === "admin" ? "admin" : "user";
        try {
          await S.rpc("set_role", { target: p.author, value });
          u.role = value;
          [...byId.values()].filter((x) => x.author === p.author).forEach((x) => rerender(x.id));
          toast(value === "user" ? "Role removed" : `@${u.username} is ${value === "admin" ? "an admin" : "a mod"} now`);
        } catch (err) { toast(friendly(err)); }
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

  /* ---------- edit profile (also the first-time setup) ---------- */
  const ACCENTS = { "": "#3a3a3a", blue: "#a9d6ff", pink: "#ffb9d8", green: "#b6f0c9", purple: "#cdbdff", yellow: "#ffe7a3", orange: "#ffc9a3", red: "#ffb3b3", white: "#ffffff" };
  const BANNERS = [["flowers", "Flowers"], ["makima", "Makima"], ["megumi", "Megumi"], ["denji-reze", "Denji and Reze"], ["isagi", "Isagi"], ["nagi", "Nagi"], ["bob", "Bob"]];
  const bannerUrl = (b) => (!b ? "" : b.startsWith("preset:") ? `media/banners/${b.slice(7).replace(/[^a-z0-9-]/g, "")}.webp` : S.fileUrl(b));
  const MAX_GIF_PIC = 4 * 1048576, MAX_GIF_BANNER = 8 * 1048576;
  // GIFs go up as they are so they keep moving (the page crops them to fit); other pictures are cut to shape and turned into WebP
  const prepImage = async (file, w, h, maxGif) => {
    if (file.type === "image/gif") {
      if (file.size > maxGif) throw new Error(`GIFs can be ${maxGif / 1048576} MB at most`);
      return file;
    }
    return cropTo(file, w, h);
  };
  const extOf = (blob) => (blob.type === "image/gif" ? "gif" : "webp");
  // Center-crop a picked image to the given shape and turn it into WebP
  const cropTo = async (file, w, h) => {
    const bmp = await createImageBitmap(file);
    const s = Math.max(w / bmp.width, h / bmp.height);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").drawImage(bmp, (w - bmp.width * s) / 2, (h - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    return new Promise((ok) => c.toBlob(ok, "image/webp", 0.85));
  };

  const openEditor = (first) => {
    if (!me || me.banned || $(".modal")) return;
    const d = { username: me.username, display_name: me.display_name || me.username, avatar: me.avatar || "", banner: me.banner || "", accent: me.accent || "", bio: me.bio || "" };
    let picBlob = null, bannerBlob = null, picUrl = "", bannerBlobUrl = "";
    const m = document.createElement("div");
    m.className = "modal";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-label", first ? "Set up your profile" : "Edit profile");
    m.innerHTML = `<form class="sheet" novalidate>
      <header class="sheet-head">
        <div><p class="kicker">${first ? "Welcome to the forum" : "Your profile"}</p><h2 class="display">${first ? "Make it yours" : "Edit profile"}</h2></div>
        <button type="button" class="ibtn" data-x aria-label="Close">${icon("close")}</button>
      </header>
      <div class="sheet-body">
        <div class="pv" id="pv"></div>
        <div class="field"><label class="f-label" for="eName">Name</label><input class="inp" id="eName" maxlength="32" autocomplete="off" /><p class="f-hint">Shown on your posts.</p></div>
        <div class="field"><label class="f-label" for="eUser">Username</label><div class="prefix"><span>@</span><input class="inp" id="eUser" maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" /></div><p class="f-hint">3 to 20 characters: a-z, 0-9, _ and . Your Discord @${esc(me.discord_username || me.username)} stays linked and can't be changed here.</p></div>
        <div class="field"><span class="f-label">Picture</span>
          <div class="opts" id="ePic">
            <label class="opt"><input type="radio" name="pic" value="discord" /><span>Discord picture</span></label>
            <label class="opt"><input type="radio" name="pic" value="own" /><span>${icon("upload")}Upload my own</span></label>
            <input type="file" id="ePicFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
          </div>
          <p class="f-hint">PNG, JPG or GIF. GIFs stay animated (up to 4 MB).</p>
        </div>
        <div class="field"><span class="f-label">Banner</span>
          <div class="ban-pick" id="eBan">
            <button type="button" class="ban-tile none" data-ban="">None</button>
            ${BANNERS.map(([k, t]) => `<button type="button" class="ban-tile" data-ban="preset:${k}" aria-label="${t}"><img src="media/banners/${k}.webp" alt="" loading="lazy" /></button>`).join("")}
            <button type="button" class="ban-tile up" data-ban="upload">${icon("upload")}Upload</button>
            <input type="file" id="eBanFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
          </div>
          <p class="f-hint">Or upload your own: PNG, JPG or an animated GIF (up to 8 MB). Wide pictures look best.</p>
        </div>
        <div class="field"><span class="f-label">Color</span>
          <div class="swatches" id="eAcc">${Object.entries(ACCENTS).map(([k, c]) => `<button type="button" class="sw" data-acc-pick="${k}" style="--c:${c}" aria-label="${k || "No color"}"></button>`).join("")}</div>
        </div>
        <div class="field"><label class="f-label" for="eBio">Bio</label><textarea class="inp" id="eBio" maxlength="300" rows="3" placeholder="Main style, favorite move, best goal..."></textarea><div class="f-foot"><span class="f-count" id="eBioN"></span></div></div>
      </div>
      <footer class="sheet-foot">
        <button type="button" class="btn btn-line" data-x>${first ? "Skip for now" : "Cancel"}</button>
        <button type="submit" class="btn btn-solid" id="eSave">${icon("check")}<span>Save</span></button>
      </footer>
    </form>`;
    const q = (s) => m.querySelector(s);
    const paint = () => {
      const pic = picUrl || (d.avatar ? S.fileUrl(d.avatar) : me.avatar_url);
      const ban = bannerBlobUrl || bannerUrl(d.banner);
      q("#pv").innerHTML = `<div class="pv-ban" data-acc="${esc(d.accent)}" data-up="ban" title="Upload a banner">${ban ? `<img src="${esc(ban)}" alt="" />` : ""}</div>
        <div class="pv-row"><span class="pv-pic" data-up="pic" title="Upload a picture">${pic ? `<img class="av xl" data-acc="${esc(d.accent)}" src="${esc(pic)}" alt="" referrerpolicy="no-referrer" />` : `<span class="av av-x xl" data-acc="${esc(d.accent)}">${esc((d.display_name || "?").charAt(0).toUpperCase())}</span>`}</span>
        <div><b class="display">${esc(d.display_name || me.username)}</b><span class="kicker">@${esc(d.username || me.username)}</span></div></div>`;
      m.querySelectorAll("[data-ban]").forEach((b) => b.classList.toggle("on", b.dataset.ban === (bannerBlob || (d.banner && !d.banner.startsWith("preset:")) ? "upload" : d.banner)));
      m.querySelectorAll("[data-acc-pick]").forEach((b) => b.classList.toggle("on", b.dataset.accPick === d.accent));
      m.querySelector(`[name=pic][value=${picBlob || d.avatar ? "own" : "discord"}]`).checked = true;
      q("#eBioN").textContent = `${d.bio.length} / 300`;
    };
    q("#pv").addEventListener("click", (e) => {
      const up = e.target.closest("[data-up]");
      if (up) q(up.dataset.up === "pic" ? "#ePicFile" : "#eBanFile").click();
    });
    q("#eName").value = d.display_name;
    q("#eUser").value = d.username;
    q("#eUser").addEventListener("input", (e) => {
      const v = e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "");
      if (v !== e.target.value) e.target.value = v;
      d.username = v;
      paint();
    });
    q("#eBio").value = d.bio;
    q("#eName").addEventListener("input", (e) => ((d.display_name = e.target.value), paint()));
    q("#eBio").addEventListener("input", (e) => ((d.bio = e.target.value), (q("#eBioN").textContent = `${d.bio.length} / 300`)));
    q("#ePic").addEventListener("change", (e) => {
      if (e.target.name !== "pic") return;
      if (e.target.value === "discord") (picBlob = null), (d.avatar = ""), paint();
      else q("#ePicFile").click();
    });
    q("#ePicFile").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return paint();
      try {
        picBlob = await prepImage(f, 400, 400, MAX_GIF_PIC);
        picUrl = URL.createObjectURL(picBlob);
      } catch (err) { picBlob = null; toast(/GIFs/.test(err.message) ? err.message : "Couldn't read that picture"); }
      paint();
    });
    q("#eBan").addEventListener("click", (e) => {
      const b = e.target.closest("[data-ban]");
      if (!b) return;
      if (b.dataset.ban === "upload") return q("#eBanFile").click();
      bannerBlob = null;
      bannerBlobUrl = "";
      d.banner = b.dataset.ban;
      paint();
    });
    q("#eBanFile").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        bannerBlob = await prepImage(f, 1500, 500, MAX_GIF_BANNER);
        bannerBlobUrl = URL.createObjectURL(bannerBlob);
      } catch (err) { bannerBlob = null; toast(/GIFs/.test(err.message) ? err.message : "Couldn't read that picture"); }
      paint();
    });
    q("#eAcc").addEventListener("click", (e) => {
      const b = e.target.closest("[data-acc-pick]");
      if (b) (d.accent = b.dataset.accPick), paint();
    });
    const close = async (skip) => {
      if (first && skip && !me.setup_done) S.db(`profiles?id=eq.${me.id}`, { method: "PATCH", body: { setup_done: true } }).catch(() => {});
      me.setup_done = true;
      m.classList.remove("in");
      setTimeout(() => m.remove(), 200);
      document.documentElement.style.overflow = "";
      removeEventListener("keydown", key);
    };
    const key = (e) => e.key === "Escape" && close(true);
    m.addEventListener("click", (e) => (e.target === m || e.target.closest("[data-x]")) && close(true));
    q("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = q("#eSave");
      btn.classList.add("is-busy");
      const old = [me.avatar, me.banner].filter((x) => x && !x.startsWith("preset:"));
      try {
        if (picBlob) d.avatar = await S.upload(`${me.id}/avatar-${rid()}.${extOf(picBlob)}`, picBlob);
        if (bannerBlob) d.banner = await S.upload(`${me.id}/banner-${rid()}.${extOf(bannerBlob)}`, bannerBlob);
        const body = { display_name: d.display_name.trim() || me.username, avatar: d.avatar, banner: d.banner, accent: d.accent, bio: d.bio.trim(), setup_done: true };
        const uname = (d.username || "").trim().toLowerCase();
        if (uname && uname !== me.username) {
          if (!/^[a-z0-9_.]{3,20}$/.test(uname)) throw new Error("bad_username");
          body.username = uname;
        }
        const rows = await S.db(`profiles?id=eq.${me.id}&select=${ME}`, { method: "PATCH", body, prefer: "return=representation" });
        S.removeFiles(old.filter((x) => x !== d.avatar && x !== d.banner));
        Object.assign(me, (rows && rows[0]) || body);
        sfx("success");
        toast("Profile saved");
        document.dispatchEvent(new CustomEvent("apex:me", { detail: { username: me.username, display_name: me.display_name, avatar: me.avatar, accent: me.accent } }));
        if (onProfile && author && author.id === me.id && params.get("u") !== me.username) history.replaceState(null, "", "?u=" + encodeURIComponent(me.username));
        close(false);
        renderSide();
        renderComposer();
        if (author && author.id === me.id) (author = { ...author, ...me }), renderProfile();
        [...byId.values()].filter((p) => p.author === me.id).forEach((p) => (Object.assign(p.who, { username: me.username, display_name: me.display_name, avatar: me.avatar, accent: me.accent }), rerender(p.id)));
      } catch (err) {
        sfx("error");
        toast(friendly(err));
      }
      btn.classList.remove("is-busy");
    });
    paint();
    document.body.append(m);
    document.documentElement.style.overflow = "hidden";
    addEventListener("keydown", key);
    requestAnimationFrame(() => m.classList.add("in"));
    sfx("open");
  };
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-edit-profile]");
    if (!t || !me) return;
    e.preventDefault();
    openEditor(false);
  });

  /* ---------- profile page ---------- */
  const STAT_NAMES = { wins: "Wins", goals: "Goals", assists: "Assists", mvps: "MVPs", matches: "Matches", saves: "Saves", streak: "Best streak" };
  let linkTimer = null;
  const forumStats = (fs) => `<div><b>${fs ? fs.posts : "-"}</b><span class="kicker">Posts</span></div><div><b>${fs ? fs.likes : "-"}</b><span class="kicker">Likes got</span></div>`;
  const renderProfile = (stats) => {
    if (!prof || !author) return;
    const u = author;
    const mine = me && me.id === u.id;
    const r = rankOf(u);
    const pl = one(u.player);
    const ban = bannerUrl(u.banner);
    const st = (pl && pl.stats) || {};
    const statRows = Object.keys(STAT_NAMES).filter((k) => typeof st[k] === "number");
    if (stats) prof._stats = stats;
    const fs = prof._stats;
    prof.innerHTML = `<section class="prof">
        <div class="prof-banner" data-acc="${esc(u.accent || "")}">${ban ? `<img src="${esc(ban)}" alt="" decoding="async" />` : ""}</div>
        <div class="prof-row">
          ${avatar(u, "xl")}
          <div class="prof-name">
            <h1 class="display">${nameOf(u)}</h1>
            <div class="nm"><span class="kicker">@${esc(u.username)}</span>${roleTag(u)}${u.discord_username ? `<span class="kicker prof-dc">${icon("discord")}${esc(u.discord_username)}</span>` : ""}${u.banned ? `<span class="tag">Banned</span>` : ""}<span class="kicker">Joined ${esc(new Date(u.created_at).toLocaleDateString("en-GB", { month: "short", year: "numeric" }))}</span></div>
            <div class="prof-counts" id="profCounts"></div>
          </div>
          <div class="prof-acts">
            ${mine ? `<button type="button" class="btn btn-sm btn-solid" data-edit-profile>${icon("edit")}Edit profile</button>` : ""}
            ${!mine ? `<button type="button" class="btn btn-sm btn-line follow-btn" id="profFollow">${icon("plus")}<span>Follow</span></button>` : ""}
            <button type="button" class="btn btn-sm btn-line" id="profShare">${icon("link")}Share</button>
          </div>
        </div>
        ${u.bio ? `<p class="prof-bio">${linkify(u.bio)}</p>` : mine ? `<p class="prof-bio muted">No bio yet. <button type="button" class="btn-text" data-edit-profile>Add one</button></p>` : ""}
      </section>
      <div class="prof-cards">
        <div class="pcard rank-card" ${r ? `data-tier="${r.tier.toLowerCase()}"` : ""}>
          <p class="kicker">In-game rank</p>
          ${
            r
              ? `<div class="rank-main">${rankBadge(r, "xl")}<div><b class="display">${esc(rankLabel(r))}</b><span class="kicker">${r.points} LP</span></div></div>
                 ${statRows.length ? `<div class="stat-grid">${statRows.map((k) => `<div><b>${st[k]}</b><span class="kicker">${STAT_NAMES[k]}</span></div>`).join("")}</div>` : ""}`
              : u.roblox_id
                ? `<p class="muted">Linked to Roblox. Play a ranked match and the rank shows up here.</p>`
                : mine
                  ? `<div id="linkBox"><p class="muted">Link your Roblox account to show your rank, LP and stats from the game.</p><button type="button" class="btn btn-sm btn-solid" id="linkGo">${icon("roblox")}Link Roblox</button></div>`
                  : `<p class="muted">Hasn't linked a Roblox account yet.</p>`
          }
          ${u.roblox_id ? `<div class="rank-foot"><a class="btn-text" href="https://www.roblox.com/users/${Number(u.roblox_id)}/profile" target="_blank" rel="noopener">${icon("roblox")}${esc(u.roblox_name || "Roblox profile")}</a>${mine ? `<button type="button" class="btn-text" id="unlink">Unlink</button>` : ""}</div>` : ""}
        </div>
        <div class="pcard">
          <p class="kicker">On the forum</p>
          <div class="stat-grid" id="fStats">${forumStats(fs)}</div>
        </div>
      </div>`;
    followUi(u, mine);
    $("#profShare").onclick = () => copy(shareUrl("u", u.username, location.origin + location.pathname + "?u=" + encodeURIComponent(u.username)), "Link copied");
    const go = $("#linkGo");
    if (go) go.onclick = () => startLink(go);
    const un = $("#unlink");
    if (un)
      un.onclick = async () => {
        if (!confirm("Unlink your Roblox account? Your rank stops showing.")) return;
        try {
          await S.rpc("unlink_roblox");
          Object.assign(author, { roblox_id: null, roblox_name: "", player: null });
          Object.assign(me, { roblox_id: null, roblox_name: "", player: null });
          renderProfile();
        } catch (e) { toast(friendly(e)); }
      };
  };
  // Link: the site makes a code, the player types /link CODE in game, the game confirms it
  const startLink = async (btn) => {
    btn.classList.add("is-busy");
    try {
      const code = await S.rpc("new_link_code");
      $("#linkBox").innerHTML = `<p class="muted">Join Apex Strikers on Roblox and type this in the chat:</p>
        <div class="code-box"><b>/link ${esc(code)}</b><button type="button" id="linkCopy">${icon("copy")}Copy</button></div>
        <p class="kicker link-wait">Waiting for the game... the code works for 10 minutes</p>`;
      $("#linkCopy").onclick = () => copy(`/link ${code}`, "Copied");
      clearInterval(linkTimer);
      const until = Date.now() + 600000;
      linkTimer = setInterval(async () => {
        if (Date.now() > until) {
          clearInterval(linkTimer);
          $(".link-wait") && ($(".link-wait").textContent = "The code ran out. Refresh the page for a new one.");
          return;
        }
        const rows = await S.db(`profiles?select=${ME}&id=eq.${me.id}`).catch(() => null);
        if (rows && rows[0] && rows[0].roblox_id) {
          clearInterval(linkTimer);
          Object.assign(me, rows[0]);
          author = { ...author, ...rows[0] };
          renderProfile();
          sfx("success");
          toast(`Linked to ${rows[0].roblox_name || "Roblox"}`);
        }
      }, 4000);
    } catch (e) {
      btn.classList.remove("is-busy");
      toast(friendly(e));
    }
  };
  const loadProfile = async () => {
    let name = (params.get("u") || "").trim().replace(/^@/, "");
    if (!name && me) {
      history.replaceState(null, "", "?u=" + encodeURIComponent(me.username));
      name = me.username;
    }
    if (!name) {
      prof.innerHTML = `<div class="signin-box"><div><b>Your profile</b><p class="muted">Sign in with Discord to set up your profile: picture, banner, bio and your in-game rank.</p></div><button type="button" class="btn btn-solid" data-signin>${icon("discord")}Sign in with Discord</button></div>`;
      feed.hidden = true;
      $$(".prof-posts-head").forEach((h) => (h.hidden = true));
      return false;
    }
    const rows = await S.db(`profiles?select=id,username,discord_username,display_name,avatar_url,avatar,banner,bio,accent,role,banned,created_at,roblox_id,roblox_name,${RANK}&username=eq.${encodeURIComponent(name)}`).catch(() => []);
    author = rows && rows[0];
    if (!author) {
      prof.innerHTML = `<div class="empty">${icon("user")}<b>No player called @${esc(name)}</b><span><a class="btn-text" href="forum.html">Back to the forum</a></span></div>`;
      feed.hidden = true;
      $$(".prof-posts-head").forEach((h) => (h.hidden = true));
      return false;
    }
    document.title = `${author.display_name || author.username} · Apex Strikers`;
    renderProfile();
    S.db(`posts?select=likes&author=eq.${author.id}&limit=1000`)
      .then((ps) => {
        prof._stats = { posts: (ps || []).length, likes: (ps || []).reduce((a, p) => a + (p.likes || 0), 0) };
        const g = $("#fStats");
        if (g) g.innerHTML = forumStats(prof._stats);
      })
      .catch(() => {});
    return true;
  };

  /* ---------- follow a player (profile page) ---------- */
  const followUi = async (u, mine) => {
    const counts = $("#profCounts"), fb = $("#profFollow");
    let following = false, n = { followers: 0, following: 0 };
    const paintF = () => {
      if (counts) counts.innerHTML = `<span><b>${n.followers}</b> follower${n.followers === 1 ? "" : "s"}</span><span><b>${n.following}</b> following</span>`;
      if (fb) fb.classList.toggle("on", following), (fb.querySelector("span").textContent = following ? "Following" : "Follow"), (fb.querySelector(".i").outerHTML = icon(following ? "check" : "plus"));
    };
    try {
      const c = await S.rpc("follow_counts", { uid: u.id });
      const row = Array.isArray(c) ? c[0] : c;
      if (row) n = { followers: Number(row.followers) || 0, following: Number(row.following) || 0 };
      if (me && !mine) following = !!((await S.db(`follows?select=followee&follower=eq.${me.id}&followee=eq.${u.id}`)) || []).length;
    } catch (e) {}
    paintF();
    if (!fb) return;
    fb.onclick = async () => {
      if (!me) return toast("Sign in with Discord first");
      if (me.banned) return toast("You can't follow people right now");
      fb.disabled = true;
      try {
        if (following) await S.db(`follows?follower=eq.${me.id}&followee=eq.${u.id}`, { method: "DELETE" }), n.followers--;
        else await S.db("follows", { method: "POST", body: { follower: me.id, followee: u.id }, prefer: "resolution=ignore-duplicates" }), n.followers++, sfx("success");
        following = !following;
        followees = null;
        paintF();
      } catch (err) { toast(friendly(err)); }
      fb.disabled = false;
    };
  };

  /* ---------- tabs, new-post check, sign in ---------- */
  const renderTabs = () => {
    if (!tabs) return;
    tabs.innerHTML = `<button type="button" class="chip${mode === "new" ? " on" : ""}" data-mode="new">New</button><button type="button" class="chip${mode === "top" ? " on" : ""}" data-mode="top">Top</button>${
      me ? `<button type="button" class="chip${mode === "following" ? " on" : ""}" data-mode="following">Following</button>` : ""
    }${
      isMod() ? `<button type="button" class="chip${mode === "reports" ? " on" : ""}" data-mode="reports" id="tabReports">${icon("flag")}Reports<sup></sup></button>` : ""
    }`;
  };
  tabs?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b || b.dataset.mode === mode) return;
    mode = b.dataset.mode;
    renderTabs();
    fresh.hidden = true;
    mode === "reports" ? loadReports() : loadFeed(true);
  });
  document.addEventListener("click", (e) => e.target.closest("[data-signin]") && S.signIn());
  if (fresh) setInterval(async () => {
    if (mode !== "new" || document.hidden || !newest) return;
    try {
      const r = await S.db("posts?select=id&order=id.desc&limit=1");
      if (r && r[0] && r[0].id > newest) fresh.hidden = false;
    } catch (e) {}
  }, 60000);
  fresh?.addEventListener("click", () => ((fresh.hidden = true), (newest = 0), loadFeed(true), scrollTo({ top: 0, behavior: "smooth" })));

  // "New post" from the header menu: jump to the composer (or the sign-in box)
  const goCompose = () => {
    if (!composer) return (location.href = "forum.html?compose=1");
    composer.scrollIntoView({ behavior: "smooth", block: "center" });
    const t = $("#cbody");
    if (t) setTimeout(() => t.focus({ preventScroll: true }), 350);
  };
  document.addEventListener("apex:forum", (e) => {
    if (e.detail === "compose") goCompose();
    if (e.detail === "reports" && isMod() && tabs && mode !== "reports") {
      mode = "reports";
      renderTabs();
      if (fresh) fresh.hidden = true;
      loadReports();
      tabs.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  (async () => {
    if (S.loginError) toast(`Discord login didn't work: ${S.loginError}`);
    renderComposer();
    renderSide();
    await loadMe();
    renderComposer();
    renderSide();
    renderTabs();
    loadTop();
    if (onProfile) {
      if (await loadProfile()) loadFeed(true);
    } else if (params.get("tab") === "reports" && isMod()) {
      mode = "reports";
      renderTabs();
      loadReports();
    } else {
      loadFeed(true);
    }
    // links from the header account menu: ?compose=1, ?tab=reports, profile ?edit=1
    if (params.get("compose")) goCompose();
    if (me && !me.banned && !me.setup_done) openEditor(true);
    else if (params.get("edit") && onProfile && me && author && author.id === me.id) openEditor(false);
    if (params.get("compose") || params.get("tab") || params.get("edit")) {
      const keep = new URLSearchParams(location.search);
      ["compose", "tab", "edit"].forEach((k) => keep.delete(k));
      history.replaceState(null, "", location.pathname + (keep.toString() ? "?" + keep : ""));
    }
    if (isMod() && tabs) S.db("reports?select=id&resolved=eq.false&limit=500").then((r) => $("#tabReports sup") && ($("#tabReports sup").textContent = (r || []).length || "")).catch(() => {});
  })();
})();
