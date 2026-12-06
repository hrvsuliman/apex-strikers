/* UI sounds: Kenney "Interface Sounds" + "UI Audio" (CC0), trimmed and levelled in media/sfx.
   Web Audio, so sounds are instant and can overlap. Browsers only allow audio after the first
   click or tap, so the site is silent until then. The header button turns sound on and off. */
(() => {
  "use strict";
  const { $, icon } = window.Apex;
  if (document.body.dataset.page === "admin") return;

  // name -> volume (hover is a whisper, results are the loudest)
  const VOL = { hover: 0.14, click: 0.38, select: 0.3, open: 0.32, close: 0.28, success: 0.42, error: 0.34 };
  const KEY = "apex.sound";
  let on = (() => { try { return localStorage.getItem(KEY) !== "off"; } catch (e) { return true; } })();
  let ctx = null, ready = null;
  const buf = {}, raw = {}, last = {};

  // fetch the files early (they're ~2 KB each), decode once audio is allowed
  const prefetch = () =>
    Object.keys(VOL).forEach((n) => {
      raw[n] ||= fetch(`media/sfx/${n}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    });
  if ("requestIdleCallback" in window) requestIdleCallback(prefetch, { timeout: 3000 });
  else setTimeout(prefetch, 1500);

  const unlock = () => {
    if (ctx) {
      if (ctx.state === "suspended") ctx.resume();
      return ready;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.resolve();
    ctx = new AC();
    prefetch();
    ready = Promise.all(
      Object.keys(VOL).map((n) =>
        raw[n]
          .then((b) => b && ctx.decodeAudioData(b.slice(0)))
          .then((d) => d && (buf[n] = d))
          .catch(() => {})
      )
    );
    return ready;
  };

  const play = (name, { rate = 1, gap = 0 } = {}) => {
    if (!on || !ctx || !buf[name] || document.hidden) return;
    const now = performance.now();
    if (gap && now - (last[name] || 0) < gap) return;
    last[name] = now;
    const src = ctx.createBufferSource();
    src.buffer = buf[name];
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = VOL[name];
    src.connect(g).connect(ctx.destination);
    src.start();
  };

  /* ── What makes a sound ── */
  const HOVER = "a[href], button:not([disabled]), .opt, .chip, .check, summary";
  const PICK = ".opt, .check"; // choosing an answer in a form
  let hovered = null;
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const el = e.target.closest(HOVER);
    if (el === hovered) return;
    hovered = el;
    // a hair of random pitch so running the mouse over a list doesn't sound like a machine gun
    if (el) play("hover", { gap: 45, rate: 0.96 + Math.random() * 0.08 });
  });
  document.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const el = e.target.closest(`${HOVER}, .card, .row, .role`);
    const first = !ctx;
    const go = () => el && play(el.closest(PICK) ? "select" : "click");
    if (on) unlock();
    first && ready ? ready.then(go) : go();
  }, { passive: true });
  // keyboard: Enter / Space on a button or link
  document.addEventListener("click", (e) => {
    if (e.detail !== 0) return;
    const el = e.target.closest(`${HOVER}, .card, .row, .role`);
    if (el) on && unlock(), play(el.closest(PICK) ? "select" : "click");
  });

  /* ── Sound on/off button in the header ── */
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ibtn snd";
  const paint = () => {
    btn.innerHTML = icon(on ? "sound" : "mute");
    btn.setAttribute("aria-pressed", String(on));
    btn.title = on ? "Sound on (click to mute)" : "Sound off (click to unmute)";
    btn.setAttribute("aria-label", on ? "Mute sounds" : "Turn sounds on");
  };
  paint();
  btn.addEventListener("click", () => {
    on = !on;
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) {}
    paint();
    if (on) unlock().then(() => play("select"));
  });
  const dc = $(".head-dc");
  if (dc) dc.after(btn);
  else $(".head-in")?.append(btn);

  window.Apex.sfx = { play, unlock };
})();
