(() => {
  "use strict";
  const { $, $$, esc, icon, info, post, copy, toast, CFG, reveal } = window.Apex;
  const F = window.APEX_FORMS;
  const stage = $("#stage");
  const ORDER = ["tester", "creator", "developer", "moderator"];

  const mem = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: (k) => { try { localStorage.removeItem(k); } catch (e) {} },
  };
  const role = () => {
    const r = new URLSearchParams(location.search).get("role");
    return ORDER.includes(r) ? r : "";
  };
  const go = (r) => {
    history.pushState(null, "", r ? `?role=${r}` : location.pathname);
    route();
    scrollTo({ top: stage.getBoundingClientRect().top + scrollY - 120, behavior: "smooth" });
  };
  addEventListener("popstate", () => route());

  /* ── Role picker ── */
  const picker = (open) => {
    stage.innerHTML = `<div class="grid roles" data-stagger="3">${ORDER.map((k, i) => {
      const K = F.KINDS[k];
      const on = open ? !!open[k] : null;
      return `<a class="role${on === false ? " closed" : ""}" href="?role=${k}" data-role="${k}">
        <div class="top"><span class="kicker">A/0${i + 1}</span><span class="state${on ? " open" : ""}">${on == null ? "Checking" : on ? "Open" : "Closed"}</span></div>
        <h3 class="display">${esc(K.title)}</h3>
        <p>${esc(K.blurb)}</p>
        <div class="foot"><span class="kicker">${on === false ? "See details" : "Start"}</span>${icon("arrow")}</div>
      </a>`;
    }).join("")}</div>`;
    reveal(stage);
    // only the first render animates; the refresh once open/closed is known just swaps in place
    if (pickerShown) $$(".role", stage).forEach((r) => r.classList.add("in", "rv-done"));
    pickerShown = true;
  };
  let pickerShown = false;
  stage.addEventListener("click", (e) => {
    const a = e.target.closest("[data-role]");
    if (a && !e.metaKey && !e.ctrlKey) e.preventDefault(), go(a.dataset.role);
    const back = e.target.closest("[data-back]");
    if (back) e.preventDefault(), go("");
  });

  /* ── Field markup ── */
  let kind = "", a = {}, touched = new Set(), sending = false;

  const optHtml = (f, multi) => {
    const opts = F.optionsOf(f, a);
    if (!opts.length) return `<p class="f-hint">${esc(f.hint || "")}</p>`;
    return opts
      .map((o) => {
        const on = multi ? (a[f.id] || []).includes(o) : a[f.id] === o;
        return `<label class="opt${multi ? " multi" : ""}"><input type="${multi ? "checkbox" : "radio"}" name="${f.id}" value="${esc(o)}"${on ? " checked" : ""} /><span>${esc(o)}</span></label>`;
      })
      .join("");
  };
  const control = (f) => {
    const v = a[f.id];
    const common = `data-f="${f.id}" id="f-${f.id}" autocomplete="off" spellcheck="false"`;
    switch (f.type) {
      case "discord":
        return `<div class="prefix"><span>@</span><input class="inp" ${common} autocapitalize="none" maxlength="33" placeholder="${esc(f.placeholder)}" value="${esc(v || "")}" /></div>`;
      case "roblox":
        return `<input class="inp" ${common} autocapitalize="none" maxlength="20" placeholder="${esc(f.placeholder)}" value="${esc(v || "")}" />`;
      case "text":
        return `<input class="inp" ${common} maxlength="${f.max}" placeholder="${esc(f.placeholder || "")}" value="${esc(v || "")}" />`;
      case "url":
        return `<input class="inp" ${common} type="url" inputmode="url" maxlength="300" placeholder="${esc(f.placeholder || "https://")}" value="${esc(v || "")}" />`;
      case "long":
        return `<textarea class="inp" ${common} spellcheck="true" maxlength="${f.max}" rows="5">${esc(v || "")}</textarea>`;
      case "choice":
        return `<div class="opts" role="radiogroup" data-opts="${f.id}">${optHtml(f, false)}</div>`;
      case "multi":
        return `<div class="opts" data-opts="${f.id}">${optHtml(f, true)}</div>`;
      case "check":
        return `<label class="check"><input type="checkbox" data-f="${f.id}" id="f-${f.id}"${v ? " checked" : ""} /><span>${esc(f.label)}</span></label>`;
      case "urls":
        return urlsHtml(f, v && v.length ? v : [""]);
      case "socials": {
        const s = v || {};
        return `<div class="socials">${F.PLATFORMS.map((p) => {
          const x = s[p.id] || {};
          return `<div class="social${x.url || x.followers ? " on" : ""}" data-pf="${p.id}">
            <span class="name">${icon(p.id)}${esc(p.name)}</span>
            <input class="inp" data-pu="${p.id}" inputmode="url" maxlength="200" placeholder="${esc(p.eg)}" value="${esc(x.url || "")}" aria-label="${esc(p.name)} link" autocomplete="off" spellcheck="false" />
            <input class="inp mono" data-pn="${p.id}" inputmode="numeric" maxlength="14" placeholder="Followers" value="${esc(x.followers ?? "")}" aria-label="${esc(p.name)} followers" autocomplete="off" />
            <p class="f-err s-err"></p>
          </div>`;
        }).join("")}</div><div class="total"><span>Total followers</span><b id="totalF">0</b></div>`;
      }
    }
    return "";
  };
  const urlsHtml = (f, list) =>
    `<div class="urls" data-urls="${f.id}">${list
      .map((u, i) => `<div class="url-row"><input class="inp" data-url="${i}" type="url" inputmode="url" maxlength="300" placeholder="https://" value="${esc(u)}" aria-label="Link ${i + 1}" />${list.length > 1 ? `<button type="button" class="ibtn" data-del-url="${i}" aria-label="Remove link">${icon("minus")}</button>` : ""}</div>`)
      .join("")}${list.length < (f.max || 5) ? `<button type="button" class="btn-text" data-add-url style="align-self:flex-start">${icon("plus")}Add another link</button>` : ""}</div>`;
  const fieldHtml = (f, n) => {
    const countable = f.type === "long" || (f.type === "text" && f.max > 100);
    return `<div class="field" data-id="${f.id}"${F.visible(f, a) ? "" : " hidden"}>
      ${f.type === "check" ? "" : `<label class="f-label" for="f-${f.id}"><span class="lbl">${esc(F.labelOf(f, a))}</span>${f.optional ? '<span class="opt-tag">Optional</span>' : ""}</label>`}
      ${f.hint && f.type !== "check" ? `<p class="f-hint">${esc(f.hint)}</p>` : ""}
      ${control(f)}
      <div class="f-foot"><p class="f-err" id="e-${f.id}"></p>${countable ? `<span class="f-count" data-count="${f.id}">${(a[f.id] || "").length} / ${f.max}</span>` : ""}</div>
    </div>`;
  };

  /* ── Form view ── */
  const formView = (k, open) => {
    kind = k;
    const K = F.KINDS[k];
    a = mem.get(`apex.draft.${k}`, {});
    touched = new Set();
    const closed = !open || !open[k];
    stage.innerHTML = `<div class="apply-grid" data-kind="${k}">
      <aside class="apply-side">
        <a class="btn-text" href="apply.html" data-back>${icon("left")}All roles</a>
        <div><p class="kicker">Application</p><h2 class="display" style="margin-top:10px">${esc(K.title)}</h2></div>
        <p class="muted">${esc(K.blurb)}</p>
        <div><p class="kicker" style="margin-bottom:10px">What we look for</p><ul>${K.looking.map((l) => `<li>${icon("check")}<span>${esc(l)}</span></li>`).join("")}</ul></div>
        ${closed ? "" : `<div class="progress"><div class="kicker" id="progTxt">0 answered</div><div class="track"><div class="fill" id="progFill"></div></div></div>`}
      </aside>
      <div>${
        closed
          ? `<div class="notice">${icon("lock")}<div><b style="color:var(--fg)">${open ? `${esc(K.title)} applications are closed right now.` : "Applications can't be sent right now."}</b><br />${open ? "Join the Discord and you'll hear when they open again." : "Try again in a bit, or ask in the Discord."}</div></div>
             <div style="margin-top:20px"><a class="btn btn-line" href="${esc(CFG.discord)}" data-link="discord" target="_blank" rel="noopener">${icon("discord")}Join the Discord</a></div>`
          : `<form class="form" id="form" novalidate>
              ${K.sections.map((s, i) => `<fieldset class="fs rv"><div class="fs-head"><span class="sec-num" style="padding:0">0${i + 1}</span><legend class="display">${esc(s.title)}</legend></div><div class="fields">${s.fields.map((f) => fieldHtml(f)).join("")}</div></fieldset>`).join("")}
              <div class="hp" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off" /></label></div>
              <div class="form-end">
                <div class="form-msg" id="formMsg" role="alert"></div>
                <button class="btn btn-solid" type="submit" id="sendBtn">${icon("send")}Send application</button>
                <p class="kicker">We only ever contact you on Discord. One application per role.</p>
              </div>
            </form>`
      }</div>
    </div>`;
    reveal(stage);
    if (closed) return;
    const form = $("#form");
    form.addEventListener("input", onInput);
    form.addEventListener("change", onInput);
    form.addEventListener("focusout", onBlur);
    form.addEventListener("click", onClick);
    form.addEventListener("submit", onSubmit);
    $$(".field", form).forEach((el) => el.dataset.id && touched.has(el.dataset.id) && showErr(el.dataset.id));
    totals();
    progress();
  };

  /* ── Keeping `a` in sync with the inputs ── */
  const fieldById = (id) => F.fieldsOf(kind).find((f) => f.id === id);
  let saveT;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => mem.set(`apex.draft.${kind}`, a), 250);
  };

  function onInput(e) {
    const t = e.target;
    if (t.name === "website") return;
    if (t.dataset.f) {
      const f = fieldById(t.dataset.f);
      if (f.type === "check") a[f.id] = t.checked;
      else if (f.type === "discord") {
        // Discord usernames are always lowercase, so fix it as they type
        const pos = t.selectionStart;
        const cleaned = t.value.replace(/^@+/, "").toLowerCase().replace(/\s/g, "");
        if (cleaned !== t.value) {
          const shift = t.value.length - cleaned.length;
          t.value = cleaned;
          try { t.setSelectionRange(pos - shift, pos - shift); } catch (err) {}
        }
        a[f.id] = cleaned;
      } else if (f.type === "roblox") a[f.id] = t.value.trim();
      else a[f.id] = t.value;
      const c = $(`[data-count="${f.id}"]`);
      if (c) c.textContent = `${t.value.length} / ${f.max}`;
      recheck(f.id);
    } else if (t.closest("[data-opts]")) {
      const id = t.name;
      const f = fieldById(id);
      if (f.type === "multi") a[id] = $$(`input[name="${id}"]:checked`).map((x) => x.value);
      else a[id] = t.value;
      touched.add(id);
      if (e.type === "change") dependents(id);
      recheck(id);
    } else if (t.dataset.url != null) {
      const id = t.closest("[data-urls]").dataset.urls;
      a[id] = $$(`[data-urls="${id}"] [data-url]`).map((x) => x.value.trim()).filter(Boolean);
      recheck(id);
    } else if (t.dataset.pu || t.dataset.pn) {
      const pid = t.dataset.pu || t.dataset.pn;
      const s = (a.socials ||= {});
      const x = (s[pid] ||= { url: "", followers: "" });
      if (t.dataset.pu) x.url = t.value.trim();
      else x.followers = t.value.trim();
      if (!x.url && !x.followers) delete s[pid];
      t.closest(".social").classList.toggle("on", !!(x.url || x.followers));
      totals();
      recheck("socials");
    }
    save();
    progress();
  }

  // Tidy values when someone leaves a field, then show any problem with it
  function onBlur(e) {
    const t = e.target;
    if (t.dataset.f) {
      const f = fieldById(t.dataset.f);
      if (f.type === "discord") (a[f.id] = F.cleanDiscord(t.value)), (t.value = a[f.id]);
      if (f.type === "url" && t.value.trim()) (a[f.id] = F.cleanUrl(t.value)), (t.value = a[f.id]);
      if (f.type === "text" || f.type === "long") (a[f.id] = t.value.trim()), (t.value = a[f.id]);
      if (f.type !== "check") touched.add(f.id), showErr(f.id);
    } else if (t.dataset.url != null) {
      if (t.value.trim()) t.value = F.cleanUrl(t.value);
      const id = t.closest("[data-urls]").dataset.urls;
      a[id] = $$(`[data-urls="${id}"] [data-url]`).map((x) => x.value.trim()).filter(Boolean);
      touched.add(id);
      showErr(id);
    } else if (t.dataset.pu || t.dataset.pn) {
      const pid = t.dataset.pu || t.dataset.pn;
      const x = a.socials && a.socials[pid];
      if (x) {
        if (t.dataset.pu && x.url) (x.url = F.cleanSocial(pid, x.url)), (t.value = x.url);
        if (t.dataset.pn && x.followers !== "") (x.followers = F.cleanCount(x.followers)), (t.value = x.followers);
      }
      // only judge a row once both boxes have been visited or the row is left
      const row = t.closest(".social");
      if (!row.contains(e.relatedTarget)) touched.add("socials:" + pid), touched.add("socials");
      totals();
      showErr("socials");
    }
    save();
    progress();
  }

  function onClick(e) {
    const add = e.target.closest("[data-add-url]");
    const del = e.target.closest("[data-del-url]");
    if (!add && !del) return;
    const box = e.target.closest("[data-urls]");
    const id = box.dataset.urls;
    const vals = $$("[data-url]", box).map((x) => x.value.trim());
    if (add) vals.push("");
    else vals.splice(Number(del.dataset.delUrl), 1);
    a[id] = vals.filter(Boolean);
    box.outerHTML = urlsHtml(fieldById(id), vals.length ? vals : [""]);
    if (add) $$(`[data-urls="${id}"] [data-url]`).pop().focus();
    save();
    progress();
  }

  // A choice changed: show/hide follow-ups, swap option lists and labels that depend on it
  function dependents(id) {
    F.fieldsOf(kind).forEach((f) => {
      const el = $(`.field[data-id="${f.id}"]`);
      if (!el) return;
      if (f.if && f.if.id === id) el.hidden = !F.visible(f, a);
      if ((f.optionsBy && f.optionsBy.id === id) || f.exclude === id) {
        const keep = F.optionsOf(f, a);
        if (Array.isArray(a[f.id])) a[f.id] = a[f.id].filter((x) => keep.includes(x));
        $(`[data-opts="${f.id}"]`, el).innerHTML = optHtml(f, f.type === "multi");
        if (touched.has(f.id)) showErr(f.id);
      }
      if (f.labelBy && f.labelBy.id === id) $(".lbl", el).textContent = F.labelOf(f, a);
    });
  }

  /* ── Errors ── */
  const showErr = (id) => {
    const f = fieldById(id);
    const el = $(`.field[data-id="${id}"]`);
    if (!f || !el) return;
    const e = F.visible(f, a) ? F.check(f, a) : "";
    if (f.type === "socials") {
      const m = typeof e === "object" ? e : {};
      $$(".social", el).forEach((row) => {
        const pid = row.dataset.pf;
        const msg = touched.has("socials:" + pid) || touched.has("all") ? m[pid] || "" : "";
        row.classList.toggle("bad", !!msg);
        $(".s-err", row).textContent = msg;
        $$(".inp", row).forEach((i) => i.classList.toggle("bad", !!msg));
      });
      const top = (touched.has("all") && m._) || "";
      el.classList.toggle("bad", !!top);
      $(`#e-${id}`).textContent = top;
      return;
    }
    el.classList.toggle("bad", !!e);
    $(`#e-${id}`).textContent = e || "";
    const inp = $(`#f-${id}`);
    if (inp) inp.setAttribute("aria-invalid", String(!!e));
  };
  // While a field shows an error, clear it the moment it's fixed
  const recheck = (id) => {
    const el = $(`.field[data-id="${id}"]`);
    if (el && (el.classList.contains("bad") || el.querySelector(".social.bad") || touched.has(id))) showErr(id);
  };

  const totals = () => {
    const t = $("#totalF");
    if (!t) return;
    const n = Object.values(a.socials || {}).reduce((s, x) => s + (/^\d+$/.test(F.cleanCount(x.followers)) ? +F.cleanCount(x.followers) : 0), 0);
    t.textContent = n.toLocaleString("en-US");
  };
  const progress = () => {
    const fill = $("#progFill");
    if (!fill) return;
    const req = F.fieldsOf(kind).filter((f) => !f.optional && F.visible(f, a));
    const done = req.filter((f) => !F.check(f, a)).length;
    fill.style.width = `${(done / req.length) * 100}%`;
    $("#progTxt").textContent = `${done} of ${req.length} answered`;
  };

  /* ── Sending ── */
  async function onSubmit(e) {
    e.preventDefault();
    if (sending) return;
    // tidy everything like a blur would
    if (a.discord) a.discord = F.cleanDiscord(a.discord);
    Object.entries(a.socials || {}).forEach(([pid, x]) => ((x.url = F.cleanSocial(pid, x.url)), (x.followers = F.cleanCount(x.followers))));
    F.fieldsOf(kind).forEach((f) => {
      if (f.type === "url" && a[f.id]) a[f.id] = F.cleanUrl(a[f.id]);
      if (f.type === "urls" && a[f.id]) a[f.id] = a[f.id].map(F.cleanUrl);
      if ((f.type === "text" || f.type === "long") && a[f.id]) a[f.id] = a[f.id].trim();
    });
    touched.add("all");
    F.fieldsOf(kind).forEach((f) => touched.add(f.id));
    F.PLATFORMS.forEach((p) => touched.add("socials:" + p.id));
    F.fieldsOf(kind).forEach((f) => showErr(f.id));
    const msg = $("#formMsg");
    const v = F.validate(kind, a);
    if (!v.ok) {
      const first = $(".field.bad, .social.bad");
      msg.classList.remove("show");
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => first?.querySelector("input, textarea")?.focus({ preventScroll: true }), 300);
      toast(`${Object.keys(v.errors).length} ${Object.keys(v.errors).length === 1 ? "answer needs" : "answers need"} a fix`);
      window.Apex.sfx?.play("error");
      return;
    }
    sending = true;
    const btn = $("#sendBtn");
    btn.classList.add("is-busy");
    btn.lastChild.textContent = "Sending";
    msg.classList.remove("show");
    try {
      const res = await post({ action: "apply", kind, application: F.payload(kind, a), website: $("#form [name=website]").value });
      if (!res.ok) throw Object.assign(new Error(res.error || "Something went wrong."), { field: res.field });
      const mine = mem.get("apex.apps", []).filter((x) => !(x.kind === kind && x.discord === a.discord));
      mine.unshift({ kind, discord: a.discord, code: res.code, at: new Date().toISOString() });
      mem.set("apex.apps", mine.slice(0, 6));
      mem.del(`apex.draft.${kind}`);
      done(res.code, a.discord);
      window.Apex.sfx?.play("success");
    } catch (err) {
      window.Apex.sfx?.play("error");
      const el = err.field && $(`.field[data-id="${err.field}"]`);
      if (el) {
        el.classList.add("bad");
        $(`#e-${err.field}`).textContent = err.message;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        msg.innerHTML = `${icon("info")}<span>${esc(err.message === "Failed to fetch" ? "Couldn't reach the server. Check your connection and try again." : err.message)}</span>`;
        msg.classList.add("show");
      }
    } finally {
      sending = false;
      btn.classList.remove("is-busy");
      btn.lastChild.textContent = "Send application";
    }
  }

  const done = (code, discord) => {
    const K = F.KINDS[kind];
    stage.innerHTML = `<div class="result">
      <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
      <p class="kicker">${esc(K.title)} application</p>
      <h2 class="display">Sent. Thanks.</h2>
      <p>Save this code. With your Discord username (<b>@${esc(discord)}</b>) it's how you check your status here, and nobody else can look it up.</p>
      <div class="code-box"><b>${esc(code)}</b><button type="button" id="copyCode">${icon("copy")}Copy</button></div>
      <ol class="steps">
        <li>We read every application ourselves. That takes a few days, sometimes longer when lots come in.</li>
        <li>If it's a yes, we DM you on Discord. Keep DMs from server members open.</li>
        <li>You can check your status any time at the bottom of this page.</li>
      </ol>
      <div style="display:flex;gap:12px;flex-wrap:wrap"><a class="btn btn-line" href="apply.html" data-back>${icon("left")}Back to roles</a><a class="btn btn-line" href="${esc(CFG.discord)}" target="_blank" rel="noopener">${icon("discord")}Join the Discord</a></div>
    </div>`;
    $("#copyCode").addEventListener("click", () => copy(code, "Code copied"));
    stage.scrollIntoView({ behavior: "smooth", block: "start" });
    mine();
    const cf = $("#checkForm");
    cf.discord.value = discord;
    cf.code.value = code;
  };

  /* ── Status check ── */
  const STATUS_TEXT = {
    Pending: "We haven't gotten to it yet. Every application gets read, it just takes a while.",
    Accepted: "You're in. We'll DM you on Discord with what's next, so keep your DMs open.",
    Declined: "Not this time. Thanks for applying, really. You can apply for this role again 30 days after you sent it.",
  };
  const checkForm = $("#checkForm");
  checkForm.discord.addEventListener("input", (e) => (e.target.value = e.target.value.replace(/^@+/, "").toLowerCase().replace(/\s/g, "")));
  checkForm.code.addEventListener("input", (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")));
  const lookup = async (discord, code) => {
    const out = $("#checkOut");
    discord = F.cleanDiscord(discord);
    code = String(code || "").trim().toUpperCase();
    if (!/^(?!.*\.\.)[a-z0-9_.]{2,32}$/.test(discord) || !/^APX-[A-Z0-9]{6}$/.test(code)) {
      out.innerHTML = `<div class="status-card"><span class="display big">?</span><p class="kicker">Check your input</p><p>Enter your Discord username and the code that looks like APX-7K2M9Q.</p></div>`;
      return;
    }
    const btn = $("button", checkForm);
    btn.classList.add("is-busy");
    try {
      const r = await fetch(`${CFG.api}?action=status&discord=${encodeURIComponent(discord)}&code=${encodeURIComponent(code)}`).then((r) => r.json());
      if (!r.ok) throw new Error(r.error);
      if (!r.found) {
        out.innerHTML = `<div class="status-card"><span class="display big">?</span><p class="kicker">Not found</p><p>No application matches that username and code. Check both for typos.</p></div>`;
        return;
      }
      const st = r.status in STATUS_TEXT ? r.status : "Pending";
      window.Apex.sfx?.play(st === "Accepted" ? "success" : st === "Declined" ? "error" : "open");
      out.innerHTML = `<div class="status-card ${st.toLowerCase()}"><span class="display big">${esc(st)}</span><p class="kicker">${esc((F.KINDS[r.kind] || {}).title || "")} · sent ${esc(String(r.submittedAt || "").slice(0, 10))}</p><p>${esc(STATUS_TEXT[st])}</p></div>`;
    } catch (err) {
      out.innerHTML = `<div class="status-card"><span class="display big">!</span><p class="kicker">Couldn't check</p><p>The server didn't answer. Try again in a bit.</p></div>`;
    } finally {
      btn.classList.remove("is-busy");
    }
  };
  checkForm.addEventListener("submit", (e) => {
    e.preventDefault();
    lookup(checkForm.discord.value, checkForm.code.value);
  });
  // Applications sent from this browser, so people don't have to dig for their code
  const mine = () => {
    const list = mem.get("apex.apps", []);
    const box = $("#mine");
    box.innerHTML = list.length
      ? `<p class="kicker" style="margin:24px 0 8px">Sent from this device</p><div class="rows">${list
          .map((x) => `<div class="row" style="grid-template-columns:minmax(0,1fr) auto auto;padding:14px 0"><div><b>${esc((F.KINDS[x.kind] || {}).title || x.kind)}</b> <span class="muted">@${esc(x.discord)}</span></div><span class="kicker mono">${esc(x.code)}</span><button type="button" class="btn btn-sm btn-line" data-look="${esc(x.discord)}|${esc(x.code)}">Check</button></div>`)
          .join("")}</div>`
      : "";
  };
  $("#mine").addEventListener("click", (e) => {
    const b = e.target.closest("[data-look]");
    if (!b) return;
    const [d, c] = b.dataset.look.split("|");
    checkForm.discord.value = d;
    checkForm.code.value = c;
    lookup(d, c);
  });
  mine();

  /* ── Routing ── */
  let openState;
  const route = () => {
    const r = role();
    if (!r) return picker(openState && openState.open);
    formView(r, openState ? openState.open : null);
  };
  const r0 = role();
  if (!r0) picker(null);
  else stage.innerHTML = `<div class="notice">${icon("refresh")}<span>Loading the form…</span></div>`;
  info().then((res) => {
    openState = res || { open: null };
    route();
  });
})();
