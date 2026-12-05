/* Admin: edit sneaks, links and the home page (published to GitHub), and review applications (Google Sheet script). */
(() => {
  "use strict";
  const { $, $$, esc, icon, fmtDate, pad3, toast, copy, normalize, setResolver, media, CFG, post, isUrl, host } = window.Apex;
  const F = window.APEX_FORMS;
  const main = $("#main");
  const bar = $("#admBar");

  /* ── Sign-in storage: remembered on this device only if asked ── */
  const store = {
    get: (k) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v, keep) => { try { (keep ? localStorage : sessionStorage).setItem(k, v); } catch (e) {} },
    del: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} },
  };
  const auth = { token: store.get("apx.token") || "", password: store.get("apx.pw") || "" };
  const repo = CFG.repo, branch = CFG.branch || "main";
  const LOCAL = location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  /* ── Content state ── */
  let data = null, original = "", siteSha = null, canWrite = false;
  const pending = new Map(); // repo path -> { blob, url } waiting to be published
  const local = new Map(); // repo path -> blob url, keeps previews working until Pages has the file
  // Published media comes straight from the repo so freshly published images show before Pages rebuilds
  setResolver((p) => (/^(https?:|blob:|data:)/.test(p) ? p : pending.get(p)?.url || local.get(p) || (LOCAL ? p : `https://raw.githubusercontent.com/${repo}/${branch}/${p}`)));
  const json = (v) => JSON.stringify(v, null, 2) + "\n";
  const dirty = () => !!data && (json(data) !== original || pending.size > 0);

  /* ── Applications state ── */
  let apps = null, openMap = {}, appKind = "tester", appSel = null, appFilter = { status: "Pending", q: "", role: "" };

  let tab = "sneaks", sneakSel = null;

  /* ── GitHub API ── */
  const gh = async (path, opts = {}) => {
    const res = await fetch(`https://api.github.com/repos/${repo}${path ? "/" + path : ""}`, {
      method: opts.method || "GET",
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${auth.token}`, "X-GitHub-Api-Version": "2022-11-28", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
    if (!res.ok) {
      let msg = "";
      try { msg = (await res.json()).message; } catch (e) {}
      throw Object.assign(new Error(msg || res.statusText), { status: res.status });
    }
    return res.status === 204 ? null : res.json();
  };
  const ghError = (e, writing) => {
    if (e.status === 401) return "That GitHub token isn't valid or has expired. Make a new one.";
    if (e.status === 403 || (writing && e.status === 404)) return "This token can't write to the repo. Give it Contents: Read and write on " + repo + ".";
    if (e.status === 404) return "Couldn't find " + repo + ", or the token has no access to it.";
    if (e.status === 409 || e.status === 422) return "GitHub rejected it (" + e.message + "). Try again.";
    return e.message === "Failed to fetch" ? "No connection to GitHub. Check your internet." : e.message || "Something went wrong.";
  };
  const textOf = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  const b64Of = (blob) =>
    new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1] || "");
      r.onerror = no;
      r.readAsDataURL(blob);
    });

  const loadContent = async () => {
    try {
      const f = await gh(`contents/data/site.json?ref=${branch}`);
      siteSha = f.sha;
      data = normalize(JSON.parse(textOf(f.content)));
    } catch (e) {
      if (e.status !== 404) throw e;
      siteSha = null;
      data = normalize({});
    }
    original = json(data);
  };

  // Every media path the data points at
  const refs = (d) => {
    const out = new Set();
    if (!d) return out;
    ["logo", "heroImage", "keyArt"].forEach((k) => d.home[k] && out.add(d.home[k]));
    d.links.forEach((l) => l.image && out.add(l.image));
    d.sneaks.forEach((s) => s.media.forEach((m) => ["src", "thumb", "poster"].forEach((k) => m[k] && out.add(m[k]))));
    return new Set([...out].filter((p) => p.startsWith("media/")));
  };

  const summary = (before, after) => {
    const b = new Map(before.sneaks.map((s) => [s.id, JSON.stringify(s)]));
    const a = new Map(after.sneaks.map((s) => [s.id, JSON.stringify(s)]));
    const added = after.sneaks.filter((s) => !b.has(s.id));
    const parts = [];
    if (added.length === 1) parts.push(`add sneak "${added[0].title || "Untitled"}"`);
    else if (added.length) parts.push(`add ${added.length} sneaks`);
    const gone = [...b.keys()].filter((id) => !a.has(id)).length;
    if (gone) parts.push(`remove ${gone} sneak${gone > 1 ? "s" : ""}`);
    const changed = [...a].filter(([id, v]) => b.has(id) && b.get(id) !== v).length;
    if (changed) parts.push(`edit ${changed} sneak${changed > 1 ? "s" : ""}`);
    if (JSON.stringify(before.links) !== JSON.stringify(after.links)) parts.push("update links");
    if (JSON.stringify(before.home) !== JSON.stringify(after.home)) parts.push("update home");
    const s = parts.join(", ") || "update site";
    return s[0].toUpperCase() + s.slice(1);
  };

  // Everything goes up as one commit, so the site rebuilds once
  const publish = async () => {
    if (!dirty()) return;
    const btn = $("#publishBtn");
    btn.classList.add("is-busy");
    btn.lastChild.textContent = "Publishing";
    try {
      const ref = await gh(`git/ref/heads/${branch}`);
      const head = ref.object.sha;
      const commit = await gh(`git/commits/${head}`);
      // someone else published since this page loaded? don't overwrite their work
      let liveSha = null;
      try { liveSha = (await gh(`contents/data/site.json?ref=${head}`)).sha; } catch (e) { if (e.status !== 404) throw e; }
      if (liveSha !== siteSha) throw new Error("The site changed since you opened this page (another tab or person). Copy your text somewhere, reload, and redo it.");

      const before = normalize(JSON.parse(original));
      const used = refs(data);
      const tree = [];
      let n = 0;
      for (const [path, f] of pending) {
        if (!used.has(path)) continue;
        btn.lastChild.textContent = `Uploading ${++n}/${[...pending.keys()].filter((p) => used.has(p)).length}`;
        const blob = await gh("git/blobs", { method: "POST", body: { content: await b64Of(f.blob), encoding: "base64" } });
        tree.push({ path, mode: "100644", type: "blob", sha: blob.sha });
      }
      // media nothing points at anymore gets deleted from the repo
      refs(before).forEach((p) => !used.has(p) && tree.push({ path: p, mode: "100644", type: "blob", sha: null }));
      tree.push({ path: "data/site.json", mode: "100644", type: "blob", content: json(data) });
      btn.lastChild.textContent = "Saving";
      const t = await gh("git/trees", { method: "POST", body: { base_tree: commit.tree.sha, tree } });
      const c = await gh("git/commits", { method: "POST", body: { message: summary(before, data), tree: t.sha, parents: [head] } });
      await gh(`git/refs/heads/${branch}`, { method: "PATCH", body: { sha: c.sha } });

      pending.forEach((f, p) => (used.has(p) ? local.set(p, f.url) : URL.revokeObjectURL(f.url)));
      pending.clear();
      original = json(data);
      siteSha = (await gh(`contents/data/site.json?ref=${c.sha}`)).sha;
      toast("Published. Live in about a minute.");
    } catch (e) {
      toast(e.status ? ghError(e, true) : e.message);
    } finally {
      btn.classList.remove("is-busy");
      btn.lastChild.textContent = "Publish";
      syncBar();
    }
  };
  const discard = () => {
    if (!dirty() || !confirm("Throw away everything you haven't published?")) return;
    pending.forEach((f) => URL.revokeObjectURL(f.url));
    pending.clear();
    data = normalize(JSON.parse(original));
    sneakSel = null;
    render();
  };
  addEventListener("beforeunload", (e) => {
    if (dirty()) e.preventDefault(), (e.returnValue = "");
  });

  /* ── Media processing: images become WebP (full + thumbnail), GIFs stay animated, clips get a poster ── */
  const MAX_VIDEO = 25 * 1024 * 1024;
  const rid = () => Math.random().toString(36).slice(2, 8);
  const toBlob = (canvas, q) => new Promise((ok) => canvas.toBlob(ok, "image/webp", q));
  const draw = async (src, w0, h0, maxW, q) => {
    const s = Math.min(1, maxW / w0);
    const c = document.createElement("canvas");
    c.width = Math.round(w0 * s);
    c.height = Math.round(h0 * s);
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    return { blob: await toBlob(c, q), w: c.width, h: c.height };
  };
  const frameOf = (file) =>
    new Promise((ok, no) => {
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = URL.createObjectURL(file);
      v.onloadeddata = () => (v.currentTime = Math.min(0.5, (v.duration || 1) / 4));
      v.onseeked = () => ok(v);
      v.onerror = () => no(new Error("Couldn't read that clip. Use MP4 (H.264) or WebM."));
      setTimeout(() => no(new Error("That clip took too long to load.")), 15000);
    });
  const addFile = (path, blob) => {
    const url = URL.createObjectURL(blob);
    pending.set(path, { blob, url });
    return path;
  };
  // Returns a media entry for site.json; files are queued in `pending`
  const processFile = async (file, base, { maxW = 2400, thumbW = 720 } = {}) => {
    const id = `${base}-${rid()}`;
    if (/^video\/(mp4|webm)$/.test(file.type)) {
      if (file.size > MAX_VIDEO) throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(1)} MB. Clips can be 25 MB at most, so trim or compress it.`);
      const v = await frameOf(file);
      const poster = await draw(v, v.videoWidth, v.videoHeight, 1600, 0.82);
      const thumb = await draw(v, v.videoWidth, v.videoHeight, thumbW, 0.8);
      URL.revokeObjectURL(v.src);
      const ext = file.type === "video/webm" ? "webm" : "mp4";
      return { type: "video", src: addFile(`${id}.${ext}`, file), poster: addFile(`${id}-p.webp`, poster.blob), thumb: addFile(`${id}-t.webp`, thumb.blob), w: poster.w, h: poster.h };
    }
    if (!file.type.startsWith("image/")) throw new Error(`${file.name} isn't an image or an MP4/WebM clip.`);
    const bmp = await createImageBitmap(file).catch(() => {
      throw new Error(`Couldn't read ${file.name}.`);
    });
    const thumb = await draw(bmp, bmp.width, bmp.height, thumbW, 0.8);
    if (file.type === "image/gif") {
      if (file.size > 15 * 1048576) throw new Error(`${file.name} is over 15 MB. Make it a clip instead, it'll be way smaller.`);
      return { type: "gif", src: addFile(`${id}.gif`, file), thumb: addFile(`${id}-t.webp`, thumb.blob), w: bmp.width, h: bmp.height };
    }
    const full = await draw(bmp, bmp.width, bmp.height, maxW, 0.86);
    return { type: "image", src: addFile(`${id}.webp`, full.blob), thumb: addFile(`${id}-t.webp`, thumb.blob), w: full.w, h: full.h };
  };
  // A single image (link cards, hero). Returns the path.
  const processSingle = async (file, base, maxW) => {
    if (!file.type.startsWith("image/") || file.type === "image/gif") throw new Error("Use a PNG, JPG or WebP image here.");
    const bmp = await createImageBitmap(file);
    const out = await draw(bmp, bmp.width, bmp.height, maxW, 0.86);
    return addFile(`${base}-${rid()}.webp`, out.blob);
  };
  const pick = (accept, multiple) =>
    new Promise((ok) => {
      const i = Object.assign(document.createElement("input"), { type: "file", accept, multiple });
      i.onchange = () => ok([...i.files]);
      i.click();
    });

  /* ── Top bar ── */
  const TABS = [
    { id: "sneaks", label: "Sneaks", needs: "token" },
    { id: "links", label: "Links", needs: "token" },
    { id: "home", label: "Home", needs: "token" },
    { id: "apps", label: "Applications", needs: "password" },
  ];
  const has = (n) => (n === "token" ? canWrite : !!apps);
  const syncBar = () => {
    bar.hidden = !(canWrite || apps);
    const pendingCount = apps ? Object.values(apps).flat().filter((r) => (r.status || "Pending") === "Pending").length : 0;
    $("#tabs").innerHTML = TABS.map(
      (t) => `<button type="button" class="tab${t.id === tab ? " on" : ""}${has(t.needs) ? "" : " locked"}" data-tab="${t.id}">${t.label}${t.id === "sneaks" && data ? `<span class="cnt">${data.sneaks.length}</span>` : ""}${t.id === "apps" && apps ? `<span class="cnt">${pendingCount}</span>` : ""}</button>`
    ).join("");
    const d = dirty();
    $("#pub").hidden = !canWrite;
    $("#dirty").textContent = d ? "Not published" : "All published";
    $("#dirty").classList.toggle("on", d);
    $("#publishBtn").disabled = !d;
    $("#discardBtn").disabled = !d;
  };
  bar.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) (tab = t.dataset.tab), render();
    if (e.target.closest("#publishBtn")) publish();
    if (e.target.closest("#discardBtn")) discard();
    if (e.target.closest("#outBtn")) signOut();
  });
  addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && canWrite) e.preventDefault(), publish();
  });
  const changed = () => syncBar();

  /* ── Sign in ── */
  const signInView = (msg) => {
    bar.hidden = true;
    main.innerHTML = `<div class="wrap"><form class="signin" id="signin" novalidate>
      <div><p class="kicker">Apex Strikers</p><h1 class="display" style="margin-top:12px">Admin</h1></div>
      ${msg ? `<div class="notice">${icon("info")}<span>${esc(msg)}</span></div>` : ""}
      <div class="field"><label class="f-label" for="pw">Password <span class="opt-tag">Applications</span></label>
        <input class="inp" id="pw" type="password" autocomplete="current-password" value="${esc(auth.password)}" />
        <p class="f-hint">The ADMIN_PASSWORD from the Google Sheet script.</p></div>
      <div class="field"><label class="f-label" for="tk">GitHub token <span class="opt-tag">Sneaks, links, home</span></label>
        <input class="inp mono" id="tk" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_..." value="${esc(auth.token)}" />
        <p class="f-hint">Fill in one or both. Each one unlocks its part of the panel.</p></div>
      <details><summary>How to make a GitHub token</summary><ol>
        <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a>.</li>
        <li>Name it "Apex site admin" and pick an expiry.</li>
        <li>Repository access: <b>Only select repositories</b> and pick <code>${esc(repo)}</code>.</li>
        <li>Permissions: <b>Contents</b> set to <b>Read and write</b>. Nothing else.</li>
        <li>Generate, copy it, paste it here.</li></ol></details>
      <label class="check"><input type="checkbox" id="keep" ${store.get("apx.keep") ? "checked" : ""} /><span>Remember me on this device. Only tick this on your own computer.</span></label>
      <button class="btn btn-solid" type="submit">${icon("arrow")}Sign in</button>
      <a class="btn-text" href="./" style="align-self:flex-start">${icon("left")}Back to the site</a>
    </form></div>`;
    $("#signin").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pw = $("#pw").value.trim(), tk = $("#tk").value.trim(), keep = $("#keep").checked;
      if (!pw && !tk) return toast("Fill in at least one");
      const btn = $("#signin button[type=submit]");
      btn.classList.add("is-busy");
      auth.password = pw;
      auth.token = tk;
      const res = await connect();
      btn.classList.remove("is-busy");
      if (res.errors.length) {
        if (!res.any) return signInView(res.errors.join(" "));
        toast(res.errors.join(" "));
      }
      ["apx.token", "apx.pw", "apx.keep"].forEach(store.del);
      if (canWrite) store.set("apx.token", auth.token, keep);
      if (apps) store.set("apx.pw", auth.password, keep);
      if (keep) store.set("apx.keep", "1", true);
      tab = canWrite ? (TABS.find((t) => t.id === tab && t.needs === "token") ? tab : "sneaks") : "apps";
      render();
    });
  };
  // Tries both credentials. { any, errors }
  const connect = async () => {
    const errors = [];
    canWrite = false;
    apps = null;
    if (auth.token) {
      try {
        const r = await gh("");
        if (!r.permissions || !r.permissions.push) throw Object.assign(new Error(""), { status: 403 });
        await loadContent();
        canWrite = true;
      } catch (e) {
        errors.push(ghError(e, true));
      }
    }
    if (auth.password) {
      const e = await loadApps();
      if (e) errors.push(e);
    }
    return { any: canWrite || !!apps, errors };
  };
  const signOut = () => {
    if (dirty() && !confirm("You have changes that aren't published. Sign out anyway?")) return;
    ["apx.token", "apx.pw", "apx.keep"].forEach(store.del);
    auth.token = auth.password = "";
    canWrite = false;
    apps = null;
    data = null;
    pending.clear();
    signInView();
  };

  /* ── Render ── */
  const render = () => {
    syncBar();
    const t = TABS.find((x) => x.id === tab);
    if (!has(t.needs)) {
      main.innerHTML = `<div class="wrap"><div class="notice">${icon("lock")}<span>${t.needs === "token" ? "Sign in with a GitHub token to edit this." : "Sign in with the applications password to see these."} <button type="button" class="btn-text" id="reSign">Sign in again</button></span></div></div>`;
      $("#reSign").onclick = signInView;
      return;
    }
    ({ sneaks: sneaksView, links: linksView, home: homeView, apps: appsView })[tab]();
  };

  /* ════════ Sneaks ════════ */
  const today = () => new Date().toISOString().slice(0, 10);
  const sneakNums = () => new Map([...data.sneaks].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id))).map((s, i) => [s.id, i + 1]));
  const sortedSneaks = () => [...data.sneaks].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.date).localeCompare(String(a.date)));

  const sneaksView = () => {
    const nums = sneakNums();
    const list = sortedSneaks();
    if (sneakSel && !data.sneaks.find((s) => s.id === sneakSel)) sneakSel = null;
    const s = data.sneaks.find((x) => x.id === sneakSel);
    main.innerHTML = `<div class="wrap split">
      <div class="panel sticky">
        <div class="panel-head"><span class="kicker">${pad3(list.length)} sneaks</span><button type="button" class="btn btn-sm btn-solid" id="newSneak">${icon("plus")}New sneak</button></div>
        <div class="list" id="sneakList">${
          list.length
            ? list.map((x) => {
                const t = x.media[0];
                return `<button type="button" class="item${x.id === sneakSel ? " on" : ""}" data-id="${esc(x.id)}">
                  <span class="th">${t ? `<img src="${esc(media(t.thumb || t.poster || t.src))}" alt="" loading="lazy" />` : icon("image")}</span>
                  <span style="min-width:0"><b>${esc(x.title || "Untitled")}</b><span class="kicker">#${pad3(nums.get(x.id))} · ${esc(fmtDate(x.date))}</span></span>
                  <span class="flags">${x.pinned ? `<span class="flag inv">Pin</span>` : ""}${x.hidden ? `<span class="flag">Draft</span>` : ""}</span>
                </button>`;
              }).join("")
            : `<div class="det-empty">No sneaks yet. Make the first one.</div>`
        }</div>
      </div>
      <div id="sneakEd">${s ? sneakEditor(s, nums.get(s.id)) : `<div class="panel"><div class="det-empty">${icon("image")}<p style="margin-top:10px">Pick a sneak on the left or make a new one.<br />You can also paste a screenshot (Ctrl+V) to start a new sneak with it.</p></div></div>`}</div>
    </div>`;
    $("#newSneak").onclick = () => newSneak();
    $("#sneakList").onclick = (e) => {
      const b = e.target.closest("[data-id]");
      if (b) (sneakSel = b.dataset.id), sneaksView();
    };
    if (s) bindSneakEditor(s);
  };
  const newSneak = (files) => {
    const s = { id: `s${Date.now().toString(36)}`, title: "", text: "", date: today(), tag: "", pinned: false, hidden: false, media: [] };
    data.sneaks.push(s);
    sneakSel = s.id;
    sneaksView();
    changed();
    if (files && files.length) addMedia(s, files);
    else $("#s-title")?.focus();
  };

  const sneakEditor = (s, n) => {
    const tags = [...new Set(data.sneaks.map((x) => x.tag).filter(Boolean))];
    return `<div class="panel">
      <div class="panel-head"><span class="kicker">#${pad3(n)} · ${esc(s.id)}</span>
        <span style="display:flex;gap:6px">${!s.hidden ? `<a class="btn btn-sm btn-line" href="sneaks.html?s=${encodeURIComponent(s.id)}" target="_blank" rel="noopener">${icon("out")}View</a>` : ""}<button type="button" class="btn btn-sm btn-line" id="delSneak">${icon("trash")}Delete</button></span></div>
      <div class="panel-body">
        <div class="field"><label class="f-label" for="s-title">Title</label><input class="inp" id="s-title" maxlength="90" value="${esc(s.title)}" placeholder="What's in it, in a few words" /></div>
        <div class="row2">
          <div class="field"><label class="f-label" for="s-date">Date</label><input class="inp" id="s-date" type="date" value="${esc(s.date)}" /></div>
          <div class="field"><label class="f-label" for="s-tag">Tag <span class="opt-tag">Optional</span></label><input class="inp" id="s-tag" maxlength="24" list="tagList" value="${esc(s.tag)}" placeholder="e.g. Styles, Maps, UI" /><datalist id="tagList">${tags.map((t) => `<option value="${esc(t)}">`).join("")}</datalist></div>
        </div>
        <div class="field"><label class="f-label" for="s-text">Text <span class="opt-tag">Optional</span></label><textarea class="inp" id="s-text" maxlength="1500" rows="4" placeholder="A line or two about it">${esc(s.text)}</textarea></div>
        <div class="toggles">
          <label class="check"><input type="checkbox" id="s-pin" ${s.pinned ? "checked" : ""} /><span>Pin to the top</span></label>
          <label class="check"><input type="checkbox" id="s-hidden" ${s.hidden ? "checked" : ""} /><span>Draft (hidden on the site)</span></label>
        </div>
        <div class="field"><span class="f-label">Images and clips</span>
          <p class="f-hint">PNG, JPG, WebP and GIF, or MP4/WebM clips up to 25 MB. Images get resized and turned into WebP so the site stays fast. The first one is the cover.</p>
          <div class="tiles" id="tiles">${s.media.map((m, i) => `<div class="tile" data-i="${i}">
            ${i === 0 ? `<span class="badge first">Cover</span>` : ""}
            <div class="pic"><img src="${esc(media(m.thumb || m.poster || m.src))}" alt="" /></div>
            <div class="bar"><span class="kicker">${m.type === "video" ? "Clip" : m.type === "gif" ? "GIF" : "Image"}${m.w ? ` · ${m.w}×${m.h}` : ""}</span><span style="display:flex">
              <button type="button" class="ibtn" data-mv="-1" title="Move left" ${i === 0 ? "disabled" : ""}>${icon("left")}</button>
              <button type="button" class="ibtn" data-mv="1" title="Move right" ${i === s.media.length - 1 ? "disabled" : ""}>${icon("right")}</button>
              <button type="button" class="ibtn" data-rm title="Remove">${icon("close")}</button></span></div>
          </div>`).join("")}</div>
          <label class="drop" id="drop"><input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm" />${icon("upload")}<span>Drop files here, click to pick, or paste a screenshot</span></label>
        </div>
      </div>
    </div>`;
  };

  const bindSneakEditor = (s) => {
    const upd = (k, v) => {
      s[k] = v;
      changed();
    };
    const relist = () => {
      // refresh the list row without rebuilding the editor (keeps focus)
      const row = $(`#sneakList [data-id="${CSS.escape(s.id)}"]`);
      if (row) row.querySelector("b").textContent = s.title || "Untitled";
    };
    $("#s-title").oninput = (e) => (upd("title", e.target.value), relist());
    $("#s-title").onblur = (e) => upd("title", e.target.value.trim());
    $("#s-date").onchange = (e) => (upd("date", e.target.value || today()), sneaksView());
    $("#s-tag").oninput = (e) => upd("tag", e.target.value.trim());
    $("#s-text").oninput = (e) => upd("text", e.target.value);
    $("#s-text").onblur = (e) => upd("text", e.target.value.trim());
    $("#s-pin").onchange = (e) => (upd("pinned", e.target.checked), sneaksView());
    $("#s-hidden").onchange = (e) => (upd("hidden", e.target.checked), sneaksView());
    $("#delSneak").onclick = () => {
      if (!confirm(`Delete "${s.title || "Untitled"}"? Its images get removed from the site when you publish.`)) return;
      data.sneaks = data.sneaks.filter((x) => x !== s);
      sneakSel = null;
      sneaksView();
      changed();
    };
    $("#tiles").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const i = Number(b.closest(".tile").dataset.i);
      if (b.dataset.mv) {
        const j = i + Number(b.dataset.mv);
        [s.media[i], s.media[j]] = [s.media[j], s.media[i]];
      } else if (b.dataset.rm != null) {
        const [m] = s.media.splice(i, 1);
        // a file that was never published can go right away
        ["src", "thumb", "poster"].forEach((k) => m[k] && pending.has(m[k]) && (URL.revokeObjectURL(pending.get(m[k]).url), pending.delete(m[k])));
      }
      sneaksView();
      changed();
    };
    const drop = $("#drop");
    drop.querySelector("input").onchange = (e) => addMedia(s, [...e.target.files]);
    drop.ondragover = (e) => (e.preventDefault(), drop.classList.add("over"));
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      addMedia(s, [...e.dataTransfer.files]);
    };
  };

  let adding = false;
  const addMedia = async (s, files) => {
    if (!files.length || adding) return;
    adding = true;
    const drop = $("#drop");
    drop?.classList.add("busy");
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      toast(`Processing ${i + 1} of ${files.length}`);
      try {
        s.media.push(await processFile(files[i], `media/sneaks/${s.id}`));
        ok++;
      } catch (e) {
        toast(e.message);
        await new Promise((r) => setTimeout(r, 2200));
      }
    }
    adding = false;
    if (ok) toast(`Added ${ok}. Publish when you're done.`);
    if (tab === "sneaks" && sneakSel === s.id) sneaksView();
    changed();
  };
  // Paste a screenshot anywhere on the sneaks tab
  document.addEventListener("paste", (e) => {
    if (tab !== "sneaks" || !canWrite) return;
    if (e.target.closest && e.target.closest("input, textarea")) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    const s = data.sneaks.find((x) => x.id === sneakSel);
    s ? addMedia(s, files) : newSneak(files);
  });

  /* ════════ Links ════════ */
  const LINK_ICONS = [["discord", "Discord"], ["book", "Wiki"], ["roblox", "Roblox game (shows as the Play button)"], ["community", "Roblox group"], ["youtube", "YouTube"], ["tiktok", "TikTok"], ["x", "X"], ["twitch", "Twitch"], ["instagram", "Instagram"], ["link", "Other"]];
  const linksView = () => {
    main.innerHTML = `<div class="wrap" style="max-width:900px">
      <div class="panel">
        <div class="panel-head"><span class="kicker">${data.links.length} links · shown on the home page and in the footer</span><button type="button" class="btn btn-sm btn-solid" id="addLink">${icon("plus")}Add link</button></div>
        <div id="linkEds">${data.links.length ? data.links.map(linkEditor).join("") : `<div class="det-empty">No links yet.</div>`}</div>
      </div>
      <p class="f-hint" style="margin-top:14px">A link without a URL stays hidden on the site. The first Discord link is used for every Discord button, the first Roblox link becomes the Play button.</p>
    </div>`;
    $("#addLink").onclick = () => {
      data.links.push({ id: `l${Date.now().toString(36)}`, label: "", url: "", text: "", icon: "link", image: "", hidden: false });
      linksView();
      changed();
      $$("#linkEds .link-ed").pop()?.querySelector("input")?.focus();
    };
    const box = $("#linkEds");
    box.addEventListener("input", onLinkInput);
    box.addEventListener("change", onLinkInput);
    box.addEventListener("focusout", (e) => {
      const ed = e.target.closest(".link-ed");
      if (!ed || e.target.dataset.k !== "url") return;
      const l = data.links[Number(ed.dataset.i)];
      if (l.url && !/^[a-z]+:\/\//i.test(l.url)) (l.url = "https://" + l.url), (e.target.value = l.url), changed();
      ed.querySelector("[data-url-err]").textContent = l.url && !isUrl(l.url) ? "Links have to start with https://" : "";
    });
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      const ed = e.target.closest(".link-ed");
      if (!b || !ed) return;
      const i = Number(ed.dataset.i);
      const l = data.links[i];
      if (b.dataset.mv) {
        const j = i + Number(b.dataset.mv);
        if (j < 0 || j >= data.links.length) return;
        [data.links[i], data.links[j]] = [data.links[j], data.links[i]];
      } else if (b.dataset.del != null) {
        if (!confirm(`Remove the "${l.label || "untitled"}" link?`)) return;
        data.links.splice(i, 1);
      } else if (b.dataset.img != null) {
        const [f] = await pick("image/png,image/jpeg,image/webp", false);
        if (!f) return;
        try {
          dropPending(l.image);
          l.image = await processSingle(f, `media/links/${l.id}`, 1400);
        } catch (err) {
          return toast(err.message);
        }
      } else if (b.dataset.noimg != null) {
        dropPending(l.image);
        l.image = "";
      } else return;
      linksView();
      changed();
    });
  };
  const dropPending = (p) => p && pending.has(p) && (URL.revokeObjectURL(pending.get(p).url), pending.delete(p));
  const onLinkInput = (e) => {
    const ed = e.target.closest(".link-ed");
    const k = e.target.dataset.k;
    if (!ed || !k) return;
    const l = data.links[Number(ed.dataset.i)];
    l[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value.trim();
    if (k === "icon") ed.querySelector(".top .kicker").innerHTML = `${icon(l.icon)} ${esc(host(l.url) || "no link yet")}`;
    changed();
  };
  const linkEditor = (l, i) => `<div class="link-ed" data-i="${i}">
    <div class="top"><span class="kicker" style="display:inline-flex;gap:8px;align-items:center">${icon(l.icon || "link")} ${esc(host(l.url) || "no link yet")}</span>
      <span class="grp"><button type="button" class="ibtn" data-mv="-1" title="Move up" ${i === 0 ? "disabled" : ""}>${icon("up")}</button><button type="button" class="ibtn" data-mv="1" title="Move down" ${i === data.links.length - 1 ? "disabled" : ""}>${icon("down")}</button><button type="button" class="ibtn" data-del title="Remove">${icon("trash")}</button></span></div>
    <div class="row3">
      <div class="field"><label class="f-label">Name</label><input class="inp" data-k="label" maxlength="32" value="${esc(l.label)}" placeholder="Discord" /></div>
      <div class="field" style="grid-column:span 2"><label class="f-label">URL</label><input class="inp" data-k="url" inputmode="url" maxlength="300" value="${esc(l.url)}" placeholder="https://" /><p class="f-err" data-url-err style="display:flex;min-height:0"></p></div>
    </div>
    <div class="row3">
      <div class="field" style="grid-column:span 2"><label class="f-label">Line under it <span class="opt-tag">Optional</span></label><input class="inp" data-k="text" maxlength="120" value="${esc(l.text)}" placeholder="What people find there" /></div>
      <div class="field"><label class="f-label">Icon</label><select class="inp" data-k="icon">${LINK_ICONS.map(([v, n]) => `<option value="${v}" ${l.icon === v ? "selected" : ""}>${n}</option>`).join("")}</select></div>
    </div>
    <div class="img-field"><div class="pic">${l.image ? `<img src="${esc(media(l.image))}" alt="" />` : icon(l.icon || "link")}</div>
      <div class="btns" style="flex-direction:column;align-items:flex-start"><span class="f-hint" style="margin:0">Card image, wide works best (2:1). Without one the card shows the icon.</span>
        <span class="btns"><button type="button" class="btn btn-sm btn-line" data-img>${icon("image")}${l.image ? "Change image" : "Add image"}</button>${l.image ? `<button type="button" class="btn btn-sm btn-line" data-noimg>Remove</button>` : ""}</span>
        <label class="check"><input type="checkbox" data-k="hidden" ${l.hidden ? "checked" : ""} /><span>Hide on the site</span></label></div></div>
  </div>`;

  /* ════════ Home ════════ */
  // The three pieces of art on the home page. Logos keep their transparency (WebP with alpha).
  const HOME_ART = [
    { key: "logo", label: "Logo", hint: "The big logo at the top. Use a PNG with a transparent background. Without one the page shows APEX STRIKERS in text.", base: "media/home/logo", maxW: 1400, pic: "contain" },
    { key: "heroImage", label: "Art next to the logo", hint: "Tall art works best. Without one the page shows the emblem.", base: "media/home/hero", maxW: 1600, wide: true },
    { key: "keyArt", label: "Key art band", hint: "The big wide image right under the top section. 3:2 works best. Without one the band is hidden.", base: "media/home/key-art", maxW: 2400 },
  ];
  const homeView = () => {
    const h = data.home;
    const o = (data.owner ||= { name: "", roblox: "", discord: "" });
    const artField = (a) => `<div class="field"><span class="f-label">${esc(a.label)}</span><p class="f-hint">${esc(a.hint)}</p>
      <div class="img-field"><div class="pic"${a.pic === "contain" ? ' style="background:var(--bg)"' : ""}>${h[a.key] ? `<img src="${esc(media(h[a.key]))}" alt=""${a.pic === "contain" ? ' style="object-fit:contain"' : ""} />` : icon("image")}</div>
      <div class="btns" style="flex-direction:column;align-items:flex-start"><span class="btns"><button type="button" class="btn btn-sm btn-line" data-art="${a.key}">${icon("image")}${h[a.key] ? "Change image" : "Add image"}</button>${h[a.key] ? `<button type="button" class="btn btn-sm btn-line" data-noart="${a.key}">Remove</button>` : ""}</span>
      ${a.wide ? `<label class="check"><input type="checkbox" id="h-wide" ${h.heroWide ? "checked" : ""} /><span>Crop it to a wide frame (16:10)</span></label>` : ""}</div></div></div>`;
    main.innerHTML = `<div class="wrap" style="max-width:900px"><div class="panel">
      <div class="panel-head"><span class="kicker">Home page</span><a class="btn btn-sm btn-line" href="./" target="_blank" rel="noopener">${icon("out")}View</a></div>
      <div class="panel-body">
        <label class="check"><input type="checkbox" id="h-sneaks" ${h.showSneaks ? "checked" : ""} /><span><b>Show sneaks on the site.</b> When this is off, the Sneaks page, menu link and home section are hidden. You can still prepare sneaks in the Sneaks tab.</span></label>
        ${artField(HOME_ART[0])}
        <div class="field"><label class="f-label" for="h-tag">Main line</label><p class="f-hint">Sits right under the logo.</p><input class="inp" id="h-tag" maxlength="140" value="${esc(h.tagline)}" placeholder="Fast football on Roblox, built around styles and big moments." /></div>
        <div class="field"><label class="f-label" for="h-intro">Second line <span class="opt-tag">Optional</span></label><textarea class="inp" id="h-intro" maxlength="400" rows="3">${esc(h.intro)}</textarea></div>
        ${artField(HOME_ART[1])}
        <div class="field"><label class="f-label" for="h-cap">Caption above the art <span class="opt-tag">Optional</span></label><input class="inp" id="h-cap" maxlength="40" value="${esc(h.heroCaption || "")}" placeholder="In development" /></div>
        ${artField(HOME_ART[2])}
        <div class="field"><span class="f-label">Owner</span><p class="f-hint">Shown in the footer of every page. The Discord name copies when clicked.</p>
          <div class="row3">
            <input class="inp" id="o-name" maxlength="32" value="${esc(o.name)}" placeholder="Name" aria-label="Owner name" />
            <input class="inp" id="o-roblox" maxlength="200" inputmode="url" value="${esc(o.roblox)}" placeholder="Roblox profile link" aria-label="Owner Roblox profile" />
            <input class="inp" id="o-discord" maxlength="32" value="${esc(o.discord)}" placeholder="Discord username" aria-label="Owner Discord username" autocapitalize="none" spellcheck="false" />
          </div></div>
      </div></div></div>`;
    const upd = (k, v) => ((h[k] = v), changed());
    $("#h-tag").oninput = (e) => upd("tagline", e.target.value.trim());
    $("#h-intro").oninput = (e) => upd("intro", e.target.value.trim());
    $("#h-cap").oninput = (e) => upd("heroCaption", e.target.value.trim());
    $("#h-wide").onchange = (e) => upd("heroWide", e.target.checked);
    $("#h-sneaks").onchange = (e) => upd("showSneaks", e.target.checked);
    const oupd = (k, v) => ((o[k] = v), changed());
    $("#o-name").oninput = (e) => oupd("name", e.target.value.trim());
    $("#o-roblox").oninput = (e) => oupd("roblox", e.target.value.trim());
    $("#o-discord").oninput = (e) => oupd("discord", e.target.value.trim().replace(/^@+/, "").toLowerCase());
    main.querySelectorAll("[data-art]").forEach(
      (b) =>
        (b.onclick = async () => {
          const a = HOME_ART.find((x) => x.key === b.dataset.art);
          const [f] = await pick("image/png,image/jpeg,image/webp", false);
          if (!f) return;
          try {
            dropPending(h[a.key]);
            upd(a.key, await processSingle(f, a.base, a.maxW));
            homeView();
          } catch (err) {
            toast(err.message);
          }
        })
    );
    main.querySelectorAll("[data-noart]").forEach((b) => (b.onclick = () => (dropPending(h[b.dataset.noart]), upd(b.dataset.noart, ""), homeView())));
  };

  /* ════════ Applications ════════ */
  const loadApps = async () => {
    try {
      const r = await post({ action: "list", password: auth.password });
      if (!r.ok) {
        apps = null;
        return r.error === "Unknown action" ? "The Google Sheet script is still the old version. Paste the new Code.gs (see SETUP.md)." : r.error || "Couldn't load the applications.";
      }
      apps = r.applications;
      openMap = r.open || {};
      KIND_LIST.forEach((k) => (apps[k] = (apps[k] || []).sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)))));
      return "";
    } catch (e) {
      apps = null;
      return "Couldn't reach the Google Sheet script. Check the api URL in js/config.js.";
    }
  };
  const KIND_LIST = ["tester", "creator", "developer"];
  const stOf = (r) => r.status || "Pending";
  const ago = (iso) => {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const m = Math.round((Date.now() - d) / 60000);
    if (m < 60) return `${Math.max(m, 1)}m ago`;
    if (m < 1440) return `${Math.round(m / 60)}h ago`;
    if (m < 43200) return `${Math.round(m / 1440)}d ago`;
    return fmtDate(iso);
  };
  const sumOf = (r) => {
    if (r.kind === "developer") return `${r.role || ""}${r.experience ? " · " + r.experience : ""}`;
    if (r.kind === "creator") return `${Number(r.totalFollowers || 0).toLocaleString("en-US")} followers · ${F.PLATFORMS.filter((p) => r[p.id]).map((p) => p.name).join(", ")}`;
    return `${r.wasTester === "Yes" ? "Tested before" : "New"}${r.legacy ? ` · old sheet: ${r.legacy}` : ""} · ${r.devices || ""}`;
  };
  const filtered = () => {
    const q = appFilter.q.toLowerCase();
    return (apps[appKind] || []).filter(
      (r) =>
        (!appFilter.status || stOf(r) === appFilter.status) &&
        (!appFilter.role || appKind !== "developer" || r.role === appFilter.role) &&
        (!q || [r.discord, r.roblox, r.code].some((v) => String(v || "").toLowerCase().includes(q)))
    );
  };

  const appsView = () => {
    const all = apps[appKind] || [];
    const count = (s) => all.filter((r) => stOf(r) === s).length;
    const list = filtered();
    if (appSel && !all.find((r) => r.id === appSel)) appSel = null;
    const sel = all.find((r) => r.id === appSel);
    main.innerHTML = `<div class="wrap">
      <div class="app-tools">
        <div class="l chips">${KIND_LIST.map((k) => `<button type="button" class="chip${k === appKind ? " on" : ""}" data-kind="${k}">${esc(F.KINDS[k].title)}<sup>${(apps[k] || []).filter((r) => stOf(r) === "Pending").length}</sup></button>`).join("")}</div>
        <div class="r">
          <button type="button" class="switch${openMap[appKind] ? " on" : ""}" id="openSw" title="Turn ${esc(F.KINDS[appKind].title.toLowerCase())} applications on or off"><span class="knob"></span>${openMap[appKind] ? "Taking applications" : "Closed"}</button>
          <button type="button" class="ibtn" id="reload" title="Refresh">${icon("refresh")}</button>
        </div>
      </div>
      <div class="stats">${["Pending", "Accepted", "Declined"].map((s) => `<div><span class="kicker">${s}</span><b>${count(s)}</b></div>`).join("")}<div><span class="kicker">Total</span><b>${all.length}</b></div></div>
      <div class="app-tools">
        <div class="l chips">${["Pending", "Accepted", "Declined", ""].map((s) => `<button type="button" class="chip${appFilter.status === s ? " on" : ""}" data-st="${s}">${s || "All"}</button>`).join("")}</div>
        <div class="r">${appKind === "developer" ? `<select class="inp" id="roleF"><option value="">Every role</option>${F.ROLES.map((r) => `<option ${appFilter.role === r ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>` : ""}
          <input class="inp" id="q" placeholder="Search name or code" value="${esc(appFilter.q)}" autocomplete="off" spellcheck="false" /></div>
      </div>
      <div class="split wide-r">
        <div class="panel"><div id="appList">${list.length ? list.map(appRow).join("") : `<div class="det-empty">Nothing here.</div>`}</div></div>
        <div class="panel sticky" id="appDet">${sel ? appDetail(sel) : `<div class="det-empty">Pick an application to read it.</div>`}</div>
      </div>
    </div>`;
    main.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => ((appKind = b.dataset.kind), (appSel = null), (appFilter.role = ""), appsView())));
    main.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => ((appFilter.status = b.dataset.st), appsView())));
    $("#q").oninput = (e) => {
      appFilter.q = e.target.value;
      $("#appList").innerHTML = filtered().map(appRow).join("") || `<div class="det-empty">Nothing here.</div>`;
    };
    if ($("#roleF")) $("#roleF").onchange = (e) => ((appFilter.role = e.target.value), appsView());
    $("#reload").onclick = async () => {
      $("#reload").classList.add("is-busy");
      const err = await loadApps();
      if (err) toast(err);
      render();
    };
    $("#openSw").onclick = async () => {
      const want = !openMap[appKind];
      if (!want && !confirm(`Close ${F.KINDS[appKind].title.toLowerCase()} applications? The form on the site stops taking new ones right away.`)) return;
      $("#openSw").classList.add("busy");
      try {
        const r = await post({ action: "setOpen", kind: appKind, open: want, password: auth.password });
        if (!r.ok) throw new Error(r.error);
        openMap = r.open;
        toast(want ? "Open. People can apply now." : "Closed.");
      } catch (e) {
        toast(e.message || "Couldn't change it.");
      }
      appsView();
    };
    $("#appList").onclick = (e) => {
      const b = e.target.closest("[data-app]");
      if (!b) return;
      appSel = b.dataset.app;
      $$("#appList .app-row").forEach((x) => x.classList.toggle("on", x === b));
      $("#appDet").innerHTML = appDetail(all.find((r) => r.id === appSel));
      bindDetail();
      if (innerWidth < 1000) $("#appDet").scrollIntoView({ behavior: "smooth" });
    };
    if (sel) bindDetail();
  };
  const appRow = (r) => `<button type="button" class="app-row${r.id === appSel ? " on" : ""}" data-app="${esc(r.id)}">
    <span class="st ${stOf(r).toLowerCase()}">${esc(stOf(r))}</span>
    <span style="min-width:0"><b>@${esc(r.discord)}</b><span class="sub">${esc(r.roblox)}</span></span>
    <span class="sum sub">${esc(sumOf(r))}</span>
    <span class="when">${esc(ago(r.submittedAt))}</span>
  </button>`;

  // Full link minus the https://www., so two YouTube videos don't both read "youtube.com/watch"
  const short = (u) => {
    const t = String(u).replace(/^https?:\/\/(www\.)?/i, "");
    return t.length > 64 ? t.slice(0, 61) + "..." : t;
  };
  const linkOut = (u) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${icon("out")}${esc(short(u))}</a>`;
  const answer = (f, r) => {
    if (f.type === "socials")
      return F.PLATFORMS.filter((p) => r[p.id]).map((p) => `<span class="soc">${icon(p.id)}<a href="${esc(r[p.id])}" target="_blank" rel="noopener noreferrer">${esc(host(r[p.id]))}</a><span>${Number(r[p.id + "Followers"] || 0).toLocaleString("en-US")}</span></span>`).join("") + `<span class="soc"><span></span><span class="kicker">Total</span><span>${Number(r.totalFollowers || 0).toLocaleString("en-US")}</span></span>`;
    const v = r[f.id];
    if (v === "" || v == null) return `<span class="muted">-</span>`;
    if (f.type === "urls") return `<span style="display:flex;flex-direction:column;gap:6px">${String(v).split("\n").filter(Boolean).map(linkOut).join("")}</span>`;
    if (f.type === "url") return linkOut(v);
    if (f.type === "multi") return `<span class="tags">${String(v).split(", ").map((t) => `<span class="flag">${esc(t)}</span>`).join("")}</span>`;
    if (f.type === "check") return v ? "Yes" : "No";
    return esc(v);
  };
  const appDetail = (r) => {
    if (!r) return `<div class="det-empty">Pick an application to read it.</div>`;
    const st = stOf(r);
    const fields = F.fieldsOf(r.kind).filter((f) => !["discord", "roblox"].includes(f.id) && f.type !== "check");
    const legacy = r.kind === "tester" ? `<div><dt>Old tester sheet</dt><dd>${r.legacy ? `Found, status there: <b>${esc(r.legacy)}</b>` : `<span class="muted">Not in the old sheet${r.wasTester === "Yes" ? ", so double-check their claim" : ""}</span>`}</dd></div>` : "";
    return `<div class="det">
      <div class="det-head">
        <div class="meta kicker"><span class="mono">${esc(r.code)}</span><span>${esc(fmtDate(r.submittedAt))}</span><span>${esc(F.KINDS[r.kind].title)}</span></div>
        <h2 class="display">@${esc(r.discord)}</h2>
        <div class="meta"><span>Roblox: ${r.robloxId ? `<a href="https://www.roblox.com/users/${encodeURIComponent(r.robloxId)}/profile" target="_blank" rel="noopener noreferrer">${esc(r.roblox)}</a>` : `${esc(r.roblox)} <span class="flag">Not verified</span>`}</span>
          <button type="button" class="btn-text" data-copy="${esc(r.discord)}">${icon("copy")}Copy Discord</button></div>
      </div>
      <div class="decide">${[["Pending", "flag"], ["Accepted", "check"], ["Declined", "close"]].map(([s, ic]) => `<button type="button" class="${st === s ? "on" : ""}" data-set="${s}">${icon(ic)}${s === "Accepted" ? "Accept" : s === "Declined" ? "Decline" : "Pending"}</button>`).join("")}</div>
      <dl class="answers">${legacy}${fields.map((f) => `<div><dt>${esc(F.labelOf(f, r))}</dt><dd>${answer(f, r)}</dd></div>`).join("")}</dl>
      <div class="det-foot">
        <div class="field"><label class="f-label" for="note">Note <span class="opt-tag">Only you see this</span></label><textarea class="inp" id="note" rows="3" maxlength="2000" placeholder="Why yes or no, follow-ups…">${esc(r.note || "")}</textarea></div>
        <div class="btns"><span class="kicker">${r.reviewedAt ? `Reviewed ${esc(fmtDate(r.reviewedAt))}` : "Not reviewed yet"}</span><button type="button" class="btn btn-sm btn-line" id="delApp">${icon("trash")}Delete</button></div>
      </div>
    </div>`;
  };
  const bindDetail = () => {
    const r = (apps[appKind] || []).find((x) => x.id === appSel);
    if (!r) return;
    const det = $("#appDet");
    det.querySelector("[data-copy]").onclick = (e) => copy(e.currentTarget.dataset.copy, "Discord name copied");
    $$("[data-set]", det).forEach(
      (b) =>
        (b.onclick = async () => {
          const s = b.dataset.set;
          if (s === stOf(r)) return;
          const prev = r.status;
          r.status = s;
          r.reviewedAt = new Date().toISOString();
          appsView();
          try {
            const res = await post({ action: "update", kind: r.kind, id: r.id, status: s, password: auth.password });
            if (!res.ok) throw new Error(res.error);
            toast(`${s}: @${r.discord}`);
          } catch (e) {
            r.status = prev;
            appsView();
            toast(e.message || "Couldn't save that. Try again.");
          }
          syncBar();
        })
    );
    const note = $("#note");
    let last = r.note || "";
    note.onblur = async () => {
      const v = note.value.trim();
      if (v === last) return;
      try {
        const res = await post({ action: "update", kind: r.kind, id: r.id, note: v, password: auth.password });
        if (!res.ok) throw new Error(res.error);
        r.note = last = v;
        toast("Note saved");
      } catch (e) {
        toast(e.message || "Couldn't save the note.");
      }
    };
    $("#delApp").onclick = async () => {
      if (!confirm(`Delete @${r.discord}'s application? It's removed from the sheet for good, and they can apply again.`)) return;
      try {
        const res = await post({ action: "delete", kind: r.kind, id: r.id, password: auth.password });
        if (!res.ok) throw new Error(res.error);
        apps[r.kind] = apps[r.kind].filter((x) => x !== r);
        appSel = null;
        appsView();
        syncBar();
        toast("Deleted");
      } catch (e) {
        toast(e.message || "Couldn't delete it.");
      }
    };
  };

  /* ── Start ── */
  (async () => {
    if (!auth.token && !auth.password) return signInView();
    main.innerHTML = `<div class="wrap"><div class="notice">${icon("refresh")}<span>Signing in…</span></div></div>`;
    const res = await connect();
    if (!res.any) return signInView(res.errors.join(" "));
    if (res.errors.length) toast(res.errors.join(" "));
    tab = canWrite ? "sneaks" : "apps";
    render();
  })();
})();
