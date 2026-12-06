/* The three application forms and their rules.
   google-script/Code.gs checks the same rules again on the server, so if you change an option
   list or a limit here, change it there too (tools/check-forms.js compares the two). */
(() => {
  "use strict";

  const REGIONS = ["Europe", "North America", "South America", "Asia", "Oceania", "Middle East / Africa"];
  const HOURS = ["Under 2 hours", "2 to 5 hours", "5 to 10 hours", "10+ hours"];
  const YESNO = ["Yes", "No"];
  const DEVICES = ["PC", "Console", "Phone", "Tablet"];
  const CONTENT = ["Gameplay videos", "Shorts / TikToks", "Livestreams", "Guides", "Edits / montages"];
  const VIEWS = ["Under 1K", "1K to 10K", "10K to 50K", "50K to 250K", "250K+"];
  const POSTING = ["Daily", "A few times a week", "Weekly", "A few times a month"];
  const ROLES = ["Scripter", "Builder", "3D Modeler", "Animator", "VFX Artist", "SFX Designer", "Composer", "Voice Actor", "UI Designer", "2D / GFX Artist"];
  const EXPERIENCE = ["Under 1 year", "1 to 2 years", "3 to 5 years", "5+ years"];
  const PAY = ["Robux", "USD", "Revenue share", "Open to talk"];
  const AGES = ["13 to 15", "16 to 17", "18+"];
  const MOD_WHERE = ["Discord server", "In-game servers"];
  const ONLINE = ["Mornings", "Afternoons", "Evenings", "Late nights", "It changes"];
  const TOOLS = {
    Scripter: ["Luau", "Rojo", "roblox-ts", "Git", "Wally", "VS Code"],
    Builder: ["Roblox Studio", "Blender", "Archimedes", "F3X", "Substance Painter"],
    "3D Modeler": ["Blender", "Maya", "3ds Max", "ZBrush", "Substance Painter"],
    Animator: ["Moon Animator", "Blender", "Roblox Animation Editor", "Maya"],
    "VFX Artist": ["Roblox particles", "Beams / trails", "Blender", "Photoshop", "After Effects"],
    "SFX Designer": ["FL Studio", "Ableton", "Reaper", "Audacity", "Logic Pro", "Pro Tools"],
    Composer: ["FL Studio", "Ableton", "Logic Pro", "Cubase", "Reaper"],
    "Voice Actor": ["Condenser mic", "Dynamic mic", "USB mic", "Treated room", "Audacity", "Reaper"],
    "UI Designer": ["Figma", "Photoshop", "Illustrator", "Roblox Studio", "Affinity"],
    "2D / GFX Artist": ["Photoshop", "Clip Studio Paint", "Procreate", "Blender", "Krita"],
  };
  const ROLE_Q = {
    Scripter: "What's the hardest system you've built, and how did it work?",
    Builder: "What do you build, and how do you keep big maps running smooth?",
    "3D Modeler": "What do you model, and how do you keep poly counts sane for Roblox?",
    Animator: "R6 or R15, and what kind of animations are you best at?",
    "VFX Artist": "What kind of effects do you make? Walk us through one you're proud of.",
    "SFX Designer": "How do you make a sound, from the idea to the final file?",
    Composer: "What do you write, and have you scored a game before?",
    "Voice Actor": "What voices can you do, and in which languages?",
    "UI Designer": "Walk us through a UI you designed. What problem did it solve?",
    "2D / GFX Artist": "What do you make most: thumbnails, icons, key art or concept art?",
  };
  const PLATFORMS = [
    { id: "youtube", name: "YouTube", re: /^https:\/\/(www\.)?youtube\.com\/(@[A-Za-z0-9._-]{3,30}|channel\/UC[A-Za-z0-9_-]{22}|c\/[A-Za-z0-9._-]{1,100}|user\/[A-Za-z0-9._-]{1,100})$/i, handle: (h) => `https://www.youtube.com/@${h}`, eg: "youtube.com/@yourchannel" },
    { id: "tiktok", name: "TikTok", re: /^https:\/\/(www\.)?tiktok\.com\/@[A-Za-z0-9._]{2,24}$/i, handle: (h) => `https://www.tiktok.com/@${h}`, eg: "tiktok.com/@you" },
    { id: "twitch", name: "Twitch", re: /^https:\/\/(www\.)?twitch\.tv\/[A-Za-z0-9_]{3,25}$/i, handle: (h) => `https://www.twitch.tv/${h}`, eg: "twitch.tv/you" },
    { id: "x", name: "X", re: /^https:\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]{1,15}$/i, handle: (h) => `https://x.com/${h}`, eg: "x.com/you" },
    { id: "instagram", name: "Instagram", re: /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._]{1,30}$/i, handle: (h) => `https://www.instagram.com/${h}`, eg: "instagram.com/you" },
    { id: "kick", name: "Kick", re: /^https:\/\/(www\.)?kick\.com\/[A-Za-z0-9_-]{3,25}$/i, handle: (h) => `https://kick.com/${h}`, eg: "kick.com/you" },
  ];
  const MAX_FOLLOWERS = 2000000000;

  /* -- Fields every form starts with -- */
  const DISCORD = { id: "discord", type: "discord", label: "Discord username", hint: "Your username, not your display name. All lowercase, no #1234 tag. This is the only way we contact you.", placeholder: "username" };
  const ROBLOX = { id: "roblox", type: "roblox", label: "Roblox username", hint: "Not your display name. We check that the account exists.", placeholder: "Username" };
  const REGION = { id: "region", type: "choice", label: "Where do you play from?", options: REGIONS };
  const AGE = { id: "age", type: "check", label: "I'm 13 or older." };

  const KINDS = {
    tester: {
      title: "Tester",
      blurb: "Testers play builds before anyone else and help us find what's broken. Good bug reports matter more than skill.",
      looking: ["You can explain a bug so we can make it happen again", "You show up when a test is scheduled", "You keep what you see in tests to yourself"],
      sections: [
        { title: "You", fields: [DISCORD, ROBLOX, REGION] },
        {
          title: "Apex",
          fields: [
            { id: "wasTester", type: "choice", label: "Have you been an Apex tester before?", options: YESNO },
            { id: "wasTesterWhen", type: "text", label: "When was that, and what did you test?", placeholder: "e.g. the November test, mostly ranked and the keeper", min: 8, max: 200, if: { id: "wasTester", eq: "Yes" } },
            { id: "devices", type: "multi", label: "What do you play on?", hint: "Pick everything you could test on.", options: DEVICES },
            { id: "hours", type: "choice", label: "How much time could you give us per week?", options: HOURS },
          ],
        },
        {
          title: "Testing",
          fields: [
            { id: "why", type: "long", label: "Why do you want to test Apex?", min: 40, minWords: 8, max: 800 },
            { id: "bugReport", type: "long", label: "Quick test: you score, but the goal doesn't count. Write the bug report you'd send us.", hint: "What happened, what you expected, and the steps to make it happen again.", min: 60, minWords: 12, max: 1000 },
          ],
        },
        { title: "Rules", fields: [{ id: "noLeak", type: "check", label: "I won't share clips, screenshots or info from test sessions unless the team says it's fine." }, AGE] },
      ],
    },

    creator: {
      title: "Content creator",
      blurb: "Creators get early access, sneaks before everyone else and a direct line to the team. Size matters less than how good your stuff is.",
      looking: ["You post regularly", "Your videos are actually watchable", "You can keep a secret until release day"],
      sections: [
        { title: "You", fields: [DISCORD, ROBLOX, REGION] },
        { title: "Channels", fields: [{ id: "socials", type: "socials", label: "Your channels", hint: "Add at least one. Paste the link to your profile (or just your @handle) and the exact follower count shown on it.", platforms: PLATFORMS.map((p) => p.id) }] },
        {
          title: "Content",
          fields: [
            { id: "content", type: "multi", label: "What do you make?", options: CONTENT },
            { id: "avgViews", type: "choice", label: "Average views per video", options: VIEWS },
            { id: "postRate", type: "choice", label: "How often do you post?", options: POSTING },
            { id: "bestVideo", type: "url", label: "Link the video you're proudest of", placeholder: "https://" },
            { id: "plan", type: "long", label: "What would you make about Apex?", hint: "Ideas for videos, series, streams. Be specific.", min: 40, minWords: 8, max: 800 },
          ],
        },
        { title: "Rules", fields: [{ id: "noLeak", type: "check", label: "I won't post anything unreleased unless the team OKs it first." }, AGE] },
      ],
    },

    developer: {
      title: "Developer",
      blurb: "We're building Apex with a small team. If you make games and you're good at it, show us your work.",
      looking: ["A portfolio we can actually look at", "You finish what you start", "You take feedback without drama"],
      sections: [
        { title: "You", fields: [DISCORD, ROBLOX, REGION] },
        {
          title: "Role",
          fields: [
            { id: "role", type: "choice", label: "What's your main role?", options: ROLES },
            { id: "extra", type: "multi", label: "Anything else you can do?", options: ROLES, optional: true, exclude: "role" },
            { id: "experience", type: "choice", label: "How long have you been doing it?", options: EXPERIENCE },
            { id: "tools", type: "multi", label: "What do you work with?", optionsBy: { id: "role", map: TOOLS }, hint: "Pick your main role first.", if: { id: "role" } },
          ],
        },
        {
          title: "Work",
          fields: [
            { id: "roleQ", type: "long", label: "Tell us about your work.", labelBy: { id: "role", map: ROLE_Q }, min: 40, minWords: 8, max: 1000 },
            { id: "portfolio", type: "urls", label: "Portfolio links", labelBy: { id: "role", map: { "Voice Actor": "Voice demos" } }, hint: "1 to 5 links: a showcase, YouTube, ArtStation, GitHub, Google Drive, anything that shows your best work. Make sure we can open them.", min: 1, max: 5 },
            { id: "games", type: "text", label: "Games you've worked on", hint: "Names or links, and what you did on them.", optional: true, max: 300 },
          ],
        },
        {
          title: "Deal",
          fields: [
            { id: "hours", type: "choice", label: "How many hours a week can you work on Apex?", options: HOURS },
            { id: "pay", type: "choice", label: "How do you want to get paid?", options: PAY },
            { id: "rate", type: "text", label: "Your usual rate", placeholder: "e.g. 5K Robux per map, $20 an hour", optional: true, max: 80 },
            { id: "why", type: "long", label: "Why Apex?", min: 30, minWords: 6, max: 800 },
          ],
        },
        { title: "Rules", fields: [{ id: "nda", type: "check", label: "Everything I see or make for Apex stays private until it's announced." }, AGE] },
      ],
    },

    moderator: {
      title: "Moderator",
      blurb: "Mods keep the Discord and the game servers fun and fair for everyone. Staying calm matters more than being strict.",
      looking: ["You stay calm when chat doesn't", "You treat everyone the same, friends included", "You're around when people need you"],
      sections: [
        { title: "You", fields: [DISCORD, ROBLOX, REGION, { id: "ageRange", type: "choice", label: "How old are you?", hint: "Just the range. Mods talk to a lot of players, so it matters.", options: AGES }] },
        {
          title: "Experience",
          fields: [
            { id: "where", type: "multi", label: "Where do you want to moderate?", hint: "Pick one or both.", options: MOD_WHERE },
            { id: "modBefore", type: "choice", label: "Have you been a moderator before?", options: YESNO },
            { id: "modBeforeWhere", type: "text", label: "Where was that, and for how long?", placeholder: "e.g. a 20K member Discord server, about a year", min: 8, max: 200, if: { id: "modBefore", eq: "Yes" } },
            { id: "hours", type: "choice", label: "How much time could you give us per week?", options: HOURS },
            { id: "online", type: "multi", label: "When are you usually online?", hint: "Pick everything that fits.", options: ONLINE },
          ],
        },
        {
          title: "Situations",
          fields: [
            { id: "scenarioFight", type: "long", label: "Two players start insulting each other in the Discord chat. What do you do, step by step?", min: 60, minWords: 12, max: 1000 },
            { id: "scenarioExploit", type: "long", label: "Someone sends you a clip of a player exploiting in a match. What do you do?", min: 40, minWords: 8, max: 1000 },
            { id: "why", type: "long", label: "Why do you want to moderate Apex?", min: 40, minWords: 8, max: 800 },
          ],
        },
        { title: "Rules", fields: [{ id: "fair", type: "check", label: "I'll be fair to everyone, and what happens in the mod team stays in the mod team." }] },
      ],
    },
  };

  /* -- Cleaning and checking answers -- */
  const DISCORD_RE = /^(?!.*\.\.)[a-z0-9_.]{2,32}$/;
  const ROBLOX_RE = /^(?=.{3,20}$)[A-Za-z0-9]+(_[A-Za-z0-9]+)?$/;
  const URL_RE = /^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}(:\d{2,5})?(\/\S*)?$/i;

  const cleanDiscord = (v) => String(v || "").trim().replace(/^@+/, "").toLowerCase();
  const cleanUrl = (v) => {
    v = String(v || "").trim();
    if (!v) return "";
    if (!/^[a-z]+:\/\//i.test(v)) v = "https://" + v;
    return v.replace(/^http:\/\//i, "https://");
  };
  // Profile links: accept a bare @handle, strip ?si= tracking bits, no trailing slash
  const cleanSocial = (pid, v) => {
    v = String(v || "").trim();
    if (!v) return "";
    const p = PLATFORMS.find((x) => x.id === pid);
    if (!v.includes("/") && /^@?[A-Za-z0-9._-]+$/.test(v) && !/\.(com|tv|net)$/i.test(v)) return p.handle(v.replace(/^@/, ""));
    v = cleanUrl(v).replace(/[?#].*$/, "").replace(/\/+$/, "");
    return v.replace(/^https:\/\/(m\.|mobile\.)/i, "https://www.");
  };
  const cleanCount = (v) => String(v ?? "").trim().replace(/[\s,.'\u2019_]/g, "");

  const words = (s) => String(s || "").trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]{2,}/u.test(w)).length;

  const visible = (f, a) => {
    if (!f.if) return true;
    const v = a[f.if.id];
    return f.if.eq == null ? !!v : v === f.if.eq;
  };
  const optionsOf = (f, a) => (f.optionsBy ? f.optionsBy.map[a[f.optionsBy.id]] || [] : (f.options || []).filter((o) => !f.exclude || o !== a[f.exclude]));
  const labelOf = (f, a) => (f.labelBy && f.labelBy.map[a[f.labelBy.id]]) || f.label;
  const fieldsOf = (kind) => KINDS[kind].sections.flatMap((s) => s.fields);

  // Returns "" when the answer is fine, otherwise a short message. Socials return an object of per-platform messages.
  const check = (f, a) => {
    const v = a[f.id];
    const empty = v == null || v === "" || (Array.isArray(v) && !v.length) || v === false;
    if (f.type === "socials") {
      const out = {};
      const filled = PLATFORMS.filter((p) => v && v[p.id] && (v[p.id].url || v[p.id].followers));
      if (!filled.length) return { _: "Add at least one channel." };
      filled.forEach((p) => {
        const s = v[p.id];
        if (!s.url) out[p.id] = `Add the link to your ${p.name} profile.`;
        else if (!p.re.test(s.url)) out[p.id] = `That isn't a ${p.name} profile link. It should look like ${p.eg}`;
        else if (s.followers === "" || s.followers == null) out[p.id] = "Add your follower count.";
        else if (!/^\d{1,10}$/.test(s.followers) || +s.followers > MAX_FOLLOWERS) out[p.id] = "Followers has to be the exact number, like 12400.";
      });
      return Object.keys(out).length ? out : "";
    }
    if (empty) {
      if (f.optional) return "";
      if (f.type === "check") return "You need to agree to this to apply.";
      if (f.type === "choice") return "Pick one.";
      if (f.type === "multi") return "Pick at least one.";
      if (f.type === "urls") return "Add at least one link.";
      return "This one's required.";
    }
    switch (f.type) {
      case "discord":
        if (/#\d{1,4}$/.test(v)) return "Discord dropped the #1234 tags. Use your current username.";
        if (v.length < 2 || v.length > 32) return "Discord usernames are 2 to 32 characters.";
        if (/\.\./.test(v)) return "Discord usernames can't have two dots in a row.";
        if (!DISCORD_RE.test(v)) return "Only lowercase letters, numbers, _ and . are allowed.";
        return "";
      case "roblox":
        if (v.length < 3 || v.length > 20) return "Roblox usernames are 3 to 20 characters.";
        if (!ROBLOX_RE.test(v)) return "Only letters, numbers and one underscore that isn't at the start or end.";
        return "";
      case "choice":
        return optionsOf(f, a).includes(v) ? "" : "Pick one.";
      case "multi":
        return v.every((x) => optionsOf(f, a).includes(x)) ? "" : "Pick from the list.";
      case "url":
        return URL_RE.test(v) && v.length <= 300 ? "" : "That doesn't look like a link. It should start with https://";
      case "urls": {
        if (v.length > (f.max || 5)) return `${f.max || 5} links at most.`;
        const bad = v.findIndex((u) => !(URL_RE.test(u) && u.length <= 300));
        if (bad >= 0) return `Link ${bad + 1} doesn't look right. Links start with https://`;
        if (new Set(v.map((u) => u.toLowerCase())).size !== v.length) return "You added the same link twice.";
        return "";
      }
      case "text":
      case "long":
        if (f.min && v.length < f.min) return `Write a bit more, at least ${f.min} characters.`;
        if (f.max && v.length > f.max) return `That's too long, ${f.max} characters at most.`;
        if (f.minWords && words(v) < f.minWords) return "Give us a real answer in full sentences.";
        return "";
    }
    return "";
  };

  // Every visible field, checked. { ok, errors: { id: message | {platform: message} } }
  const validate = (kind, a) => {
    const errors = {};
    fieldsOf(kind).forEach((f) => {
      if (!visible(f, a)) return;
      const e = check(f, a);
      if (e) errors[f.id] = e;
    });
    return { ok: !Object.keys(errors).length, errors };
  };

  // Only the answers the server should get (hidden follow-ups dropped, socials trimmed to filled ones)
  const payload = (kind, a) => {
    const out = {};
    fieldsOf(kind).forEach((f) => {
      if (!visible(f, a)) return;
      let v = a[f.id];
      if (f.type === "socials") {
        const s = {};
        PLATFORMS.forEach((p) => v && v[p.id] && v[p.id].url && (s[p.id] = { url: v[p.id].url, followers: Number(v[p.id].followers) }));
        v = s;
      }
      if (f.type === "multi") v = (v || []).filter((x) => optionsOf(f, a).includes(x));
      if (v != null && v !== "") out[f.id] = v;
    });
    return out;
  };

  window.APEX_FORMS = {
    KINDS, PLATFORMS, ROLES, TOOLS, REGIONS, HOURS, YESNO, DEVICES, CONTENT, VIEWS, POSTING, EXPERIENCE, PAY, AGES, MOD_WHERE, ONLINE, MAX_FOLLOWERS,
    cleanDiscord, cleanUrl, cleanSocial, cleanCount, visible, optionsOf, labelOf, fieldsOf, check, validate, payload,
  };
})();
