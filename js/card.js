/* Preview pictures for shared links (Discord and co.): a forum post, poll or progress card drawn on a canvas in the
   site's own look. Saved once next to the post, the share worker hands it to Discord as the big image. */
(() => {
  "use strict";
  const W = 1200, H = 630, P = 72;
  const FG = "#ffffff", MUTE = "#8d8d8d", LINE = "#2a2a2a", LINE2 = "#3a3a3a", GOLD = "#ffe7a3";
  const SANS = "Archivo, 'Arial Narrow', Arial, sans-serif";
  const MONO = "'JetBrains Mono', ui-monospace, monospace";

  const img = (src) =>
    new Promise((ok) => {
      if (!src) return ok(null);
      const i = new Image();
      i.crossOrigin = "anonymous";
      i.decoding = "async";
      i.onload = () => ok(i);
      i.onerror = () => ok(null);
      i.src = src;
    });
  const ready = () =>
    Promise.all(["800 80px Archivo", "650 40px Archivo", "500 22px 'JetBrains Mono'"].map((f) => document.fonts.load(f).catch(() => null)));

  // Split text into lines that fit; the last line gets "..." when it doesn't all fit
  const wrap = (ctx, text, max, maxLines) => {
    const out = [];
    for (const para of String(text || "").split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        let w = word;
        while (ctx.measureText(w).width > max) {
          // a very long word: cut it
          let cut = w.length - 1;
          while (cut > 1 && ctx.measureText(w.slice(0, cut)).width > max) cut--;
          if (line) out.push(line), (line = "");
          out.push(w.slice(0, cut));
          w = w.slice(cut);
        }
        const next = line ? line + " " + w : w;
        if (ctx.measureText(next).width > max) out.push(line), (line = w);
        else line = next;
      }
      out.push(line);
    }
    while (out.length && !out[out.length - 1]) out.pop();
    if (out.length <= maxLines) return out;
    const keep = out.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last && ctx.measureText(last + "...").width > max) last = last.slice(0, -1);
    keep[maxLines - 1] = last.trimEnd() + "...";
    return keep;
  };
  const font = (ctx, weight, size, family = SANS, stretch = "normal") => {
    ctx.font = `${weight} ${size}px ${family}`;
    if ("fontStretch" in ctx) ctx.fontStretch = stretch;
    if ("letterSpacing" in ctx) ctx.letterSpacing = family === MONO ? "3px" : "0px";
  };

  async function render(o) {
    await ready();
    const [logo, pic] = await Promise.all([img("assets/logo-mark.webp"), img(o.author && o.author.pic)]);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, W - 48, H - 48);
    ctx.textBaseline = "alphabetic";

    // top: what it is + the logo
    font(ctx, 500, 22, MONO);
    ctx.fillStyle = MUTE;
    ctx.fillText(String(o.kicker || "Apex Strikers").toUpperCase(), P, P + 20);
    if (logo) {
      const h = 52, w = (logo.width / logo.height) * h;
      ctx.drawImage(logo, W - P - w, P - 12, w, h);
    }

    let y = P + 70;
    if (o.author) {
      const s = 76;
      if (pic) ctx.drawImage(pic, P, y, s, s);
      else {
        ctx.fillStyle = "#161616";
        ctx.fillRect(P, y, s, s);
        font(ctx, 800, 34);
        ctx.fillStyle = "#c9c9c9";
        ctx.textAlign = "center";
        ctx.fillText((o.author.name || "?").charAt(0).toUpperCase(), P + s / 2, y + s / 2 + 12);
        ctx.textAlign = "left";
      }
      ctx.strokeStyle = LINE2;
      ctx.strokeRect(P, y, s, s);
      font(ctx, 700, 34);
      ctx.fillStyle = FG;
      ctx.fillText(wrap(ctx, o.author.name || "Player", 760, 1)[0] || "", P + s + 22, y + 34);
      if (o.author.handle) {
        font(ctx, 500, 22, MONO);
        ctx.fillStyle = MUTE;
        ctx.fillText(`@${o.author.handle}`, P + s + 22, y + 68);
      }
      y += s + 44;
    }

    const max = W - P * 2;
    if (o.options && o.options.length) {
      // poll: the question, then the answers as rows
      font(ctx, 750, 44, SANS, "condensed");
      ctx.fillStyle = FG;
      const q = wrap(ctx, o.text || "Poll", max, 2);
      q.forEach((l, i) => ctx.fillText(l, P, y + 40 + i * 52));
      y += 40 + (q.length - 1) * 52 + 30;
      const room = Math.max(1, Math.floor((H - 40 - y) / 62));
      const shown = o.options.slice(0, o.options.length > room ? room - 1 : room);
      shown.forEach((opt, i) => {
        const top = y + i * 62;
        ctx.strokeStyle = LINE2;
        ctx.strokeRect(P, top, max, 50);
        font(ctx, 600, 22, MONO);
        ctx.fillStyle = MUTE;
        ctx.fillText(String.fromCharCode(65 + i), P + 20, top + 33);
        font(ctx, 600, 28);
        ctx.fillStyle = FG;
        ctx.fillText(wrap(ctx, opt, max - 90, 1)[0] || "", P + 62, top + 35);
      });
      if (shown.length < o.options.length) {
        font(ctx, 500, 22, MONO);
        ctx.fillStyle = MUTE;
        ctx.fillText(`+${o.options.length - shown.length} MORE`, P, y + shown.length * 62 + 26);
      }
    } else if (o.title) {
      // progress card: status, big title, a bit of the details
      if (o.status) {
        font(ctx, 600, 20, MONO);
        const t = o.status.toUpperCase();
        const w = ctx.measureText(t).width + 36;
        if (o.statusSolid) {
          ctx.fillStyle = FG;
          ctx.fillRect(P, y, w, 40);
          ctx.fillStyle = "#000";
        } else {
          ctx.strokeStyle = LINE2;
          ctx.strokeRect(P, y, w, 40);
          ctx.fillStyle = "#c9c9c9";
        }
        ctx.fillText(t, P + 18, y + 27);
        y += 70;
      }
      font(ctx, 800, 76, SANS, "condensed");
      ctx.fillStyle = FG;
      const t = wrap(ctx, String(o.title).toUpperCase(), max, 2);
      t.forEach((l, i) => ctx.fillText(l, P, y + 64 + i * 78));
      y += 64 + (t.length - 1) * 78 + 22;
      if (o.text) {
        font(ctx, 500, 28);
        ctx.fillStyle = MUTE;
        const room = Math.max(0, Math.floor((H - (o.credit ? 120 : 70) - y) / 38));
        wrap(ctx, o.text, max, Math.min(3, room)).forEach((l, i) => ctx.fillText(l, P, y + 30 + i * 38));
      }
    } else {
      // plain post: the text, bigger when it's short
      const size = String(o.text || "").length < 70 ? 60 : 46;
      font(ctx, 650, size);
      ctx.fillStyle = FG;
      const lh = Math.round(size * 1.25);
      const lines = wrap(ctx, o.text || "", max, Math.max(1, Math.floor((H - 60 - y) / lh)));
      lines.forEach((l, i) => ctx.fillText(l, P, y + size + i * lh));
    }

    if (o.credit) {
      font(ctx, 600, 22, MONO);
      ctx.fillStyle = GOLD;
      ctx.fillText(String(o.credit).toUpperCase(), P, H - P + 10);
    }
    return new Promise((ok) => c.toBlob(ok, "image/png"));
  }

  window.ApexCard = { render };
})();
