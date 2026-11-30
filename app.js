/* Magpie — collect links into collections, straight from Android's share menu. */
(() => {
  "use strict";

  // ---------------------------------------------------------------- config
  const KEY = "magpie.v1";

  const TYPES = [
    { id: "news", label: "News" },
    { id: "blog", label: "Blog" },
    { id: "newsletter", label: "Newsletter" },
    { id: "podcast", label: "Podcast" },
    { id: "video", label: "Video" },
    { id: "report", label: "Report" },
    { id: "post", label: "Post" },
  ];
  const TYPE_RULES = [
    ["podcast", /(open\.spotify\.com\/(episode|show)|podcasts\.apple\.com|pca\.st|pocketcasts\.com|overcast\.fm|castbox\.fm|podcastaddict\.com|podbean\.com|bbc\.co\.uk\/sounds|player\.fm|acast\.com|simplecast\.com|buzzsprout\.com|transistor\.fm|music\.amazon\.[a-z.]+\/podcasts|podcasts\.google\.com|\/podcasts?\/)/i],
    ["video", /(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|bbc\.co\.uk\/iplayer|loom\.com|twitch\.tv)/i],
    ["post", /(twitter\.com|\/\/(www\.)?x\.com|bsky\.app|threads\.net|linkedin\.com\/(posts|feed|pulse)|reddit\.com|instagram\.com|facebook\.com|mastodon\.)/i],
    ["newsletter", /(substack\.com|beehiiv\.com|buttondown\.(email|com)|mailchi\.mp|campaign-archive\.com|convertkit|kit\.com|ghost\.io|\/newsletters?\/|linkedin\.com\/newsletters)/i],
    ["report", /(\.pdf($|\?)|arxiv\.org|ssrn\.com|doi\.org|oecd\.org|ons\.gov\.uk|gov\.uk\/government\/publications|weforum\.org\/publications|\/reports?\/|\/research\/|\/whitepaper)/i],
    ["blog", /(medium\.com|wordpress\.com|blogspot\.|hashnode|tumblr\.com|\/blog\/|\/blogs\/)/i],
  ];

  // Topic tags: colour + icon, so they can be told apart at a glance.
  const TI = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" class="st" stroke-width="2"/></svg>`;
  const TOPICS = [
    { id: "ai", label: "AI", color: "#6D28D9", icon: TI("M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z") },
    { id: "he", label: "HE and Graduates", short: "HE & Grads", color: "#1D4ED8", icon: TI("M2 9l10-5 10 5-10 5z M6 11.5V16c3 2.2 9 2.2 12 0v-4.5 M22 9v5") },
    { id: "early", label: "Early Careers and Recruitment", short: "Early Careers", color: "#0E7490", icon: TI("M4 20h4v-4h4v-4h4V8h4 M16 4h4v4") },
    { id: "schools", label: "Schools", color: "#15803D", icon: TI("M3 5h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H3z M21 5h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h7z") },
    { id: "fe", label: "FE", color: "#854D0E", icon: TI("M4 21V9l8-5 8 5v12 M2 21h20 M10 21v-6h4v6") },
    { id: "skills", label: "Skills", color: "#C2410C", icon: TI("M14.7 6.3a4 4 0 0 0-5.2 5.2L4 17l3 3 5.5-5.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-.6-.6-2.4z") },
    { id: "apprenticeships", label: "Apprenticeships", short: "Apprentices", color: "#A21CAF", icon: TI("M3 18h18 M5 18a7 7 0 0 1 14 0 M10 11V7h4v4") },
    { id: "policy", label: "Policy", color: "#B91C1C", icon: TI("M3 21h18 M4 10h16 M12 3l8 5H4z M6 10v8 M10 10v8 M14 10v8 M18 10v8") },
    { id: "careers", label: "Careers Sector", short: "Careers", color: "#DB2777", icon: TI("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M15.5 8.5l-2 5-5 2 2-5z") },
    { id: "lmi", label: "Labour Market Intelligence", short: "LMI", color: "#475569", icon: TI("M4 20V11 M10 20V5 M16 20v-6 M22 20H2") },
    { id: "jobs", label: "Jobs", color: "#4D7C0F", icon: TI("M3 8h18v12H3z M9 8V5h6v3 M3 13h18") },
    { id: "enterprise", label: "Enterprise", color: "#A16207", icon: TI("M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z") },
  ];
  const topic = (id) => TOPICS.find((t) => t.id === id);
  const dot = (t, size = "") => `<span class="tdot ${size}" style="background:${t.color}" title="${t.label}">${t.icon}</span>`;
  const dots = (ids = []) => ids.map(topic).filter(Boolean).map((t) => dot(t)).join("");

  const MODES = {
    issue: { name: "Newsletter issue", desc: "Mark items as used, then mark the issue sent", todo: "To use", done: "Used", count: "to use", mark: "Mark as used", unmark: "Mark as to use" },
    read: { name: "Reading list", desc: "Mark items as read", todo: "Unread", done: "Read", count: "unread", mark: "Mark as read", unmark: "Mark as unread" },
    share: { name: "Sharing list", desc: "Items tick off when you share them", todo: "To share", done: "Shared", count: "to share", mark: "Mark as shared", unmark: "Mark as to share" },
  };

  const DEFAULT_COLLECTIONS = [
    { id: "twic-main", group: "#TheWeekInCareers", name: "Main issue", mode: "issue" },
    { id: "twic-rest", group: "#TheWeekInCareers", name: "Best of the Rest", mode: "issue" },
    { id: "work", group: "Work", name: "Points of interest", mode: "read" },
    { id: "shares", group: "Share on", name: "Must-shares", mode: "share" },
  ];

  // Icons (stroke SVG)
  const I = {
    menu: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" class="st" stroke-width="1.8"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" class="st" stroke-width="2"/></svg>',
    dots: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="5" cy="12" r="1.8" class="fl"/><circle cx="12" cy="12" r="1.8" class="fl"/><circle cx="19" cy="12" r="1.8" class="fl"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="7" class="st" stroke-width="2"/><path d="M20 20l-3.5-3.5" class="st" stroke-width="2"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" class="st" stroke-width="3"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" class="st" stroke-width="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" class="st" stroke-width="2"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M4 12l16-8-6 16-3-7-7-1z" class="st" stroke-width="2"/></svg>',
    share: '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><circle cx="18" cy="5" r="2.5" class="st" stroke-width="1.9"/><circle cx="6" cy="12" r="2.5" class="st" stroke-width="1.9"/><circle cx="18" cy="19" r="2.5" class="st" stroke-width="1.9"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" class="st" stroke-width="1.9"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7" class="st" stroke-width="2"/></svg>',
    edit: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" class="st" stroke-width="1.8"/></svg>',
    logo: '<svg viewBox="0 0 100 100" width="34" height="34" aria-hidden="true"><rect width="100" height="100" rx="24" fill="#0b0b0b"/><g transform="translate(5 2)"><g fill="#fff"><path d="M56 55 L89 80 L84 88 L51 62 Z"/><ellipse cx="46" cy="52" rx="19" ry="12.5" transform="rotate(28 46 52)"/><circle cx="32" cy="35" r="10"/><path d="M24 32 L12 36.5 L24 39.5 Z"/></g><path d="M37 41 C49 38 61 44 65 55 C55 54 45 50 37 41 Z" fill="#0b0b0b"/><circle cx="30" cy="33.5" r="1.9" fill="#0b0b0b"/></g></svg>',
  };

  // ---------------------------------------------------------------- state
  let db = load();
  const ui = { q: "", allQ: "", allType: null, allTopic: null, tabs: {}, ctopic: {}, rTopic: null, rSource: "", rLimit: 60 };

  // A scrolling row of topic filter chips, for the topics present in `ids`.
  function topicChips(ids, active, act) {
    const present = TOPICS.filter((t) => ids.has(t.id));
    if (!present.length) return "";
    return `<div class="chips scroll topics">${present.map((t) => {
      const on = active === t.id;
      return `<button class="chip tchip${on ? " on" : ""}" data-act="${act}" data-topic="${t.id}" aria-pressed="${on}" style="${on ? `background:${t.color};border-color:${t.color}` : ""}">${dot(t, "sm")}${esc(t.short || t.label)}</button>`;
    }).join("")}</div>`;
  }

  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
    if (!d || !Array.isArray(d.items)) d = { v: 1, collections: DEFAULT_COLLECTIONS.map((c) => ({ ...c })), items: [], domainTypes: {} };
    d.domainTypes = d.domainTypes || {};
    d.handled = d.handled || {}; // report story id -> "kept" | "dismissed"
    return d;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch { toast("Couldn't save: phone storage is full or blocked"); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------------------------------------------------------------- helpers
  const $ = (id) => document.getElementById(id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const coll = (id) => db.collections.find((c) => c.id === id);
  const item = (id) => db.items.find((i) => i.id === id);
  const typeLabel = (id) => (TYPES.find((t) => t.id === id) || TYPES[0]).label;

  function normaliseUrl(raw) {
    try {
      const u = new URL(String(raw).trim());
      [...u.searchParams.keys()].forEach((k) => {
        if (/^(utm_|fbclid|gclid|mc_|igshid|si$|ref_src|ref$|trk|trackingId|lipi)/i.test(k)) u.searchParams.delete(k);
      });
      u.hash = "";
      let s = u.toString();
      if (s.endsWith("/") && u.pathname !== "/") s = s.slice(0, -1);
      return s;
    } catch { return String(raw).trim(); }
  }
  const siteOf = (it) => it.site || domainOf(it.url);
  function domainOf(url) {
    try { return new URL(url).hostname.replace(/^(www|m|amp)\./, ""); } catch { return ""; }
  }
  function extractUrl(text) {
    const m = String(text || "").match(/https?:\/\/[^\s<>"]+/i);
    return m ? m[0].replace(/[).,;!?]+$/, "") : "";
  }
  function guessType(url) {
    const d = domainOf(url);
    if (d && db.domainTypes[d]) return { type: db.domainTypes[d], why: `Remembered for ${d}` };
    for (const [type, re] of TYPE_RULES) if (re.test(url)) return { type, why: "Guessed from the link" };
    return { type: "news", why: url ? "Guessed from the link" : "" };
  }
  function relTime(ts) {
    const d = (Date.now() - ts) / 1000;
    if (d < 60) return "just now";
    if (d < 3600) return Math.floor(d / 60) + "m ago";
    if (d < 86400) return Math.floor(d / 3600) + "h ago";
    if (d < 172800) return "yesterday";
    if (d < 86400 * 7) return Math.floor(d / 86400) + "d ago";
    return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  const stateIn = (it, cid) => (it.colls[cid] ? it.colls[cid].state : null);
  const itemsIn = (cid, state) => db.items
    .filter((i) => i.colls[cid] && (!state || i.colls[cid].state === state))
    .sort((a, b) => state === "done" || state === "sent"
      ? (b.colls[cid].at || 0) - (a.colls[cid].at || 0)
      : b.created - a.created);

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  // ---------------------------------------------------------------- dialogs + back button
  // Each open sheet adds a history entry, so Android's back gesture closes the sheet
  // instead of leaving the app.
  let ignorePop = false;
  let afterPop = null;
  function openDialog(d) {
    if (d.open) return;
    // A sheet that just closed is still stepping history back: open once that lands.
    if (ignorePop) { afterPop = () => openDialog(d); return; }
    d.showModal();
    history.pushState({ sheet: true }, "");
  }
  document.querySelectorAll("dialog").forEach((d) => {
    d.addEventListener("close", () => {
      if (history.state && history.state.sheet) { ignorePop = true; history.back(); }
    });
    d.addEventListener("click", (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) d.close();
    });
    d.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => d.close()));
  });
  window.addEventListener("popstate", () => {
    if (ignorePop) {
      ignorePop = false;
      if (afterPop) { const fn = afterPop; afterPop = null; fn(); }
      return;
    }
    const open = document.querySelector("dialog[open]");
    if (open) open.close();
  });

  function actions(title, text, list) {
    $("actTitle").textContent = title;
    $("actText").textContent = text || "";
    $("actText").hidden = !text;
    $("actList").replaceChildren(...list.map((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "act-item" + (a.danger ? " danger" : "") + (a.primary ? " primary" : "");
      b.textContent = a.label;
      b.addEventListener("click", () => { $("actions").close(); setTimeout(a.fn, 30); });
      return b;
    }));
    openDialog($("actions"));
  }

  // ---------------------------------------------------------------- views
  const view = $("view");

  function route() {
    const h = location.hash.slice(1);
    if (h.startsWith("c/") && coll(h.slice(2))) return renderCollection(h.slice(2));
    if (h === "all") return renderAll();
    if (h === "report") return renderReport();
    renderHome();
  }
  window.addEventListener("hashchange", () => { route(); window.scrollTo(0, 0); });

  function rowHTML(it, opts = {}) {
    const cid = opts.cid;
    const c = cid ? coll(cid) : null;
    const st = cid ? stateIn(it, cid) : null;
    const done = st === "done" || st === "sent";
    const m = c ? MODES[c.mode] : null;
    const collBadges = opts.badges
      ? Object.keys(it.colls).map((k) => coll(k)).filter(Boolean).map((k) => `<span class="cbadge">${esc(k.name)}</span>`).join("") : "";
    const tline = (it.topics && it.topics.length) || collBadges
      ? `<div class="tline">${dots(it.topics)}${collBadges}</div>` : "";
    const check = cid ? `<button class="tick${done ? " on" : ""}" data-act="tick" aria-pressed="${done}" aria-label="${done ? m.unmark : m.mark}" ${st === "sent" ? "disabled" : ""}>${done ? I.check : ""}</button>` : "";
    const when = cid && st !== "todo" && it.colls[cid].at
      ? `${st === "sent" ? "sent" : m.done.toLowerCase()} ${relTime(it.colls[cid].at)}`
      : relTime(it.created);
    return `
      <article class="row${done ? " done" : ""}${cid ? "" : " no-tick"}" data-id="${it.id}">
        ${check}
        <div class="row-body">
          <div class="meta"><span class="tag">${esc(typeLabel(it.type)).toUpperCase()}</span><span>${esc(siteOf(it))} · ${when}</span></div>
          <a class="row-title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title || siteOf(it) || it.url)}</a>
          ${it.note ? `<div class="blurb">“${esc(it.note)}”</div>` : ""}
          ${tline}
        </div>
        <div class="row-side">
          <button class="icon-btn sm" data-act="share" aria-label="Share">${I.share}</button>
          <button class="icon-btn sm" data-act="edit" aria-label="Edit">${I.edit}</button>
        </div>
      </article>`;
  }

  function tileHTML(c) {
    const n = itemsIn(c.id, "todo").length;
    return `
      <a class="tile${c.mode === "issue" ? " dark" : ""}" href="#c/${esc(c.id)}">
        <div>
          ${c.group ? `<div class="tile-group">${esc(c.group)}</div>` : ""}
          <div class="tile-name">${esc(c.name)}</div>
        </div>
        <div class="tile-count"><b>${n}</b><span>${MODES[c.mode].count}</span></div>
      </a>`;
  }

  function renderHome() {
    document.body.dataset.view = "home";
    const q = ui.q.trim().toLowerCase();
    const results = q ? search(q) : [];
    view.innerHTML = `
      <header class="top">
        <div class="brand">${I.logo}<h1>Magpie</h1></div>
        <button class="icon-btn" data-act="menu" aria-label="Menu">${I.menu}</button>
      </header>
      <label class="search">${I.search}<input id="homeSearch" type="search" placeholder="Search everything you've saved" value="${esc(ui.q)}" aria-label="Search"></label>
      ${q ? `
        <div class="section-head"><h2>${results.length} result${results.length === 1 ? "" : "s"}</h2></div>
        <div class="rows">${results.map((it) => rowHTML(it, { badges: true })).join("") || `<p class="empty-line">Nothing matches “${esc(ui.q)}”.</p>`}</div>
      ` : `
        ${reportBanner()}
        <div class="section-head"><h2>Collections</h2><button class="text-btn dark" data-act="newColl">+ New</button></div>
        <div class="tiles">${db.collections.map(tileHTML).join("")}</div>
        <div class="section-head"><h2>Recently saved</h2>${db.items.length ? `<a class="text-btn dark" href="#all">All items</a>` : ""}</div>
        <div class="rows">${
          db.items.length
            ? [...db.items].sort((a, b) => b.created - a.created).slice(0, 5).map((it) => rowHTML(it, { badges: true })).join("")
            : `<div class="empty"><p><b>Nothing saved yet.</b></p><p>Find something worth keeping, tap <b>Share</b> and choose <b>Magpie</b>. Or copy a link and tap <b>Paste link</b>.</p></div>`
        }</div>
      `}`;
    const s = $("homeSearch");
    s.addEventListener("input", () => {
      ui.q = s.value;
      const pos = s.selectionStart;
      renderHome();
      const s2 = $("homeSearch"); s2.focus(); s2.setSelectionRange(pos, pos);
    });
  }

  function search(q, type, topicF) {
    return db.items
      .filter((i) => (!type || i.type === type) &&
        (!topicF || (i.topics || []).includes(topicF)) &&
        (!q || [i.title, i.url, i.site, i.note, typeLabel(i.type), ...(i.topics || []).map((t) => topic(t)?.label || ""), ...Object.keys(i.colls).map((k) => coll(k)?.name || "")]
          .join(" ").toLowerCase().includes(q)))
      .sort((a, b) => b.created - a.created);
  }

  function renderCollection(cid) {
    document.body.dataset.view = "coll";
    const c = coll(cid);
    const m = MODES[c.mode];
    const tabs = [["todo", m.todo], ["done", m.done]];
    if (c.mode === "issue") tabs.push(["sent", "Sent"]);
    const tab = ui.tabs[cid] && tabs.some((t) => t[0] === ui.tabs[cid]) ? ui.tabs[cid] : "todo";
    const counts = Object.fromEntries(tabs.map(([k]) => [k, itemsIn(cid, k).length]));
    const all = itemsIn(cid);
    const tf = ui.ctopic[cid] && all.some((i) => (i.topics || []).includes(ui.ctopic[cid])) ? ui.ctopic[cid] : null;
    const list = itemsIn(cid, tab).filter((i) => !tf || (i.topics || []).includes(tf));
    const total = all.length;
    const emptyMsg = {
      todo: total ? `Nothing ${m.count} — nice.` : "Nothing here yet. Share a link to Magpie and pick this collection.",
      done: `Items you mark as ${m.done.toLowerCase()} show up here.`,
      sent: "When you mark an issue sent, its used items move here.",
    }[tab];

    view.innerHTML = `
      <header class="top slim">
        <button class="icon-btn" data-act="back" aria-label="Back">${I.back}</button>
        <button class="icon-btn" data-act="collMenu" aria-label="Collection options">${I.dots}</button>
      </header>
      <div class="coll-head">
        ${c.group ? `<div class="overline">${esc(c.group)}</div>` : ""}
        <h1>${esc(c.name)}</h1>
        <div class="sub">${total} item${total === 1 ? "" : "s"} · ${counts.todo} ${m.count}${counts.done ? ` · ${counts.done} ${m.done.toLowerCase()}` : ""}</div>
      </div>
      <div class="coll-actions">
        <button class="solid-btn" data-act="copyList">${I.copy} Copy as list</button>
        ${c.mode === "issue" ? `<button class="outline-btn" data-act="sendIssue">${I.send} Mark issue sent</button>` : ""}
      </div>
      ${topicChips(new Set(all.flatMap((i) => i.topics || [])), tf, "ctopic")}
      <div class="seg" role="tablist">
        ${tabs.map(([k, label]) => `<button role="tab" aria-selected="${k === tab}" data-act="tab" data-tab="${k}">${label}${k !== "sent" ? ` · ${counts[k]}` : ""}</button>`).join("")}
      </div>
      <div class="rows" data-cid="${esc(cid)}">${list.map((it) => rowHTML(it, { cid })).join("") || `<p class="empty-line">${emptyMsg}</p>`}</div>`;
  }

  function renderAll() {
    document.body.dataset.view = "all";
    const q = ui.allQ.trim().toLowerCase();
    const list = search(q, ui.allType, ui.allTopic);
    const present = TYPES.filter((t) => db.items.some((i) => i.type === t.id));
    view.innerHTML = `
      <header class="top slim">
        <button class="icon-btn" data-act="back" aria-label="Back">${I.back}</button>
      </header>
      <div class="coll-head"><h1>All items</h1><div class="sub">${db.items.length} saved</div></div>
      <label class="search">${I.search}<input id="allSearch" type="search" placeholder="Search" value="${esc(ui.allQ)}" aria-label="Search all items"></label>
      ${topicChips(new Set(db.items.flatMap((i) => i.topics || [])), ui.allTopic, "allTopic")}
      ${present.length > 1 ? `<div class="chips scroll">${present.map((t) => `<button class="chip${ui.allType === t.id ? " on" : ""}" data-act="allType" data-type="${t.id}">${t.label}</button>`).join("")}</div>` : ""}
      <div class="rows">${list.map((it) => rowHTML(it, { badges: true })).join("") || `<p class="empty-line">Nothing found.</p>`}</div>`;
    const s = $("allSearch");
    s.addEventListener("input", () => {
      ui.allQ = s.value;
      const pos = s.selectionStart;
      renderAll();
      const s2 = $("allSearch"); s2.focus(); s2.setSelectionRange(pos, pos);
    });
  }

  // ---------------------------------------------------------------- the Magpie Report
  let report = null;        // last fetched report.json
  let reportState = "idle"; // idle | loading | ready | missing | offline

  async function loadReport() {
    reportState = report ? "ready" : "loading";
    try {
      const res = await fetch("report.json", { cache: "no-store" });
      if (res.status === 404) { reportState = report ? "ready" : "missing"; return; }
      if (!res.ok) throw new Error();
      report = await res.json();
      reportState = "ready";
      // Forget kept/dismissed marks for stories that have dropped out of the report.
      const ids = new Set(report.items.map((i) => i.id));
      Object.keys(db.handled).forEach((k) => { if (!ids.has(k)) delete db.handled[k]; });
      save();
    } catch {
      reportState = report ? "ready" : "offline";
    }
  }
  const savedUrls = () => new Set(db.items.map((i) => i.url));
  const freshStories = () => report ? report.items.filter((i) => !db.handled[i.id] && !savedUrls().has(i.url)) : [];

  function clock(ts) {
    const d = new Date(ts);
    const today = new Date();
    const y = new Date(Date.now() - 86400000);
    const hm = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === today.toDateString()) return `today ${hm}`;
    if (d.toDateString() === y.toDateString()) return `yesterday ${hm}`;
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " " + hm;
  }
  function dayLabel(ts) {
    const d = new Date(ts).toDateString();
    if (d === new Date().toDateString()) return "Today";
    if (d === new Date(Date.now() - 86400000).toDateString()) return "Yesterday";
    return new Date(ts).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  }

  function reportBanner() {
    let line = "Your daily round-up · 07:00";
    let big = "Open the report";
    if (reportState === "ready") {
      const n = freshStories().length;
      big = n ? `${n} new stor${n === 1 ? "y" : "ies"}` : "All caught up";
      line = `Updated ${clock(report.generated)}`;
    } else if (reportState === "missing") { big = "First report coming"; line = "It runs every morning at 07:00"; }
    else if (reportState === "loading") { big = "Loading…"; }
    return `
      <a class="report-banner" href="#report">
        <div><div class="rb-over">The Magpie Report</div><div class="rb-big">${big}</div><div class="rb-line">${line}</div></div>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7" class="st" stroke-width="2.2"/></svg>
      </a>`;
  }

  function storyHTML(st, saved) {
    const kept = db.handled[st.id] === "kept" || saved.has(st.url);
    return `
      <article class="story" data-sid="${esc(st.id)}">
        <div class="meta">${st.rank ? `<span class="rank">${st.rank}</span>` : ""}<b class="src">${esc(st.source)}</b><span>${st.site && st.site !== st.source ? esc(st.site) + " · " : ""}${relTime(st.published)}</span></div>
        <a class="row-title" href="${esc(st.url)}" target="_blank" rel="noopener">${esc(st.title)}</a>
        ${st.summary ? `<p class="story-sum">${esc(st.summary)}</p>` : ""}
        <div class="story-foot">
          <div class="tline">${dots(st.topics)}</div>
          ${kept
            ? `<span class="kept">Saved ✓</span>`
            : `<div class="story-acts"><button class="mini ghost" data-act="dismiss" aria-label="Dismiss">Dismiss</button><button class="mini solid" data-act="keep">Keep</button></div>`}
        </div>
      </article>`;
  }

  function renderReport() {
    document.body.dataset.view = "report";
    const head = `
      <header class="top slim">
        <button class="icon-btn" data-act="back" aria-label="Back">${I.back}</button>
        <button class="icon-btn" data-act="refreshReport" aria-label="Check for a new report">${I.refresh}</button>
      </header>
      <div class="coll-head"><div class="overline">Every morning at 07:00</div><h1>The Magpie Report</h1>`;
    if (reportState !== "ready") {
      const msg = {
        loading: "Loading the latest report…",
        missing: "No report yet. It's created each morning at 07:00, or you can run it now from the Actions tab of your GitHub project (Magpie Report → Run workflow).",
        offline: "Couldn't load the report. Check your connection and try again.",
        idle: "Loading…",
      }[reportState];
      view.innerHTML = `${head}</div><p class="empty-line">${msg}</p>`;
      return;
    }
    const saved = savedUrls();
    const open = report.items.filter((i) => !db.handled[i.id] || db.handled[i.id] === "kept");
    const topicsPresent = new Set(open.flatMap((i) => i.topics));
    const tf = topicsPresent.has(ui.rTopic) ? ui.rTopic : null;
    const sources = [...new Set(open.map((i) => i.source))].sort();
    const sf = sources.includes(ui.rSource) ? ui.rSource : "";
    const list = open.filter((i) => (!tf || i.topics.includes(tf)) && (!sf || i.source === sf));
    const shown = list.slice(0, ui.rLimit);
    const newCount = freshStories().length;
    const dismissed = report.items.filter((i) => db.handled[i.id] === "dismissed").length;

    // Ranked reports are shown best-first; older reports are grouped by day.
    let lastDay = "";
    const body = shown.map((st) => {
      if (report.ranked) return storyHTML(st, saved);
      const d = dayLabel(st.published);
      const h = d !== lastDay ? `<h2 class="day">${d}</h2>` : "";
      lastDay = d;
      return h + storyHTML(st, saved);
    }).join("");

    const working = report.sources.filter((x) => x.ok).length;
    view.innerHTML = `${head}
        <div class="sub">${report.ranked ? `Top ${report.items.length}${report.considered ? ` of ${report.considered}` : ""} · ` : ""}updated ${clock(report.generated)} · ${newCount} new</div>
      </div>
      ${topicChips(topicsPresent, tf, "rTopic")}
      <div class="filter-row">
        <label class="select"><span class="sr">Source</span>
          <select id="rSource"><option value="">All sources</option>${sources.map((x) => `<option${x === sf ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>
        </label>
        ${dismissed ? `<button class="text-btn" data-act="undismiss">Restore ${dismissed} dismissed</button>` : ""}
      </div>
      <div class="stories">${body || `<p class="empty-line">Nothing here${tf || sf ? " for this filter" : ""}.</p>`}</div>
      ${list.length > shown.length ? `<button class="ghost-btn wide more" data-act="moreStories">Show more (${list.length - shown.length})</button>` : ""}
      <details class="sources">
        <summary>${report.sources.length} sources · ${working} working</summary>
        <ul>${report.sources.map((x) => `<li class="${x.ok ? "ok" : "bad"}"><span>${x.ok ? "✓" : "✗"} ${esc(x.name)}</span><span>${x.ok ? `${x.count} · ${x.via === "google" ? "via Google News" : "feed"}` : "not working"}</span></li>`).join("")}</ul>
        <p class="muted small">Sources and topic keywords live in <b>sources.json</b> in your GitHub project.</p>
      </details>`;
    $("rSource").addEventListener("change", (e) => { ui.rSource = e.target.value; ui.rLimit = 60; renderReport(); });
  }

  function keepStory(st) {
    openSheet({ prefill: {
      url: st.url, title: st.title, site: st.site, topics: st.topics,
      onSaved: () => { db.handled[st.id] = "kept"; save(); },
    } });
  }

  // ---------------------------------------------------------------- view interactions
  view.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    const row = b.closest(".row");
    const it = row ? item(row.dataset.id) : null;
    const cid = location.hash.startsWith("#c/") ? location.hash.slice(3) : null;

    if (act === "menu") return openMenu();
    if (act === "back") return history.length > 1 ? history.back() : (location.hash = "");
    if (act === "newColl") return openCollForm();
    if (act === "collMenu") return openCollMenu(cid);
    if (act === "tab") { ui.tabs[cid] = b.dataset.tab; return route(); }
    const story = b.closest(".story");
    const st = story && report ? report.items.find((x) => x.id === story.dataset.sid) : null;
    if (act === "keep" && st) return keepStory(st);
    if (act === "dismiss" && st) {
      db.handled[st.id] = "dismissed"; save();
      story.classList.add("gone");
      setTimeout(renderReport, 180);
      return;
    }
    if (act === "undismiss") { Object.keys(db.handled).forEach((k) => { if (db.handled[k] === "dismissed") delete db.handled[k]; }); save(); return renderReport(); }
    if (act === "moreStories") { ui.rLimit += 60; return renderReport(); }
    if (act === "rTopic") { ui.rTopic = ui.rTopic === b.dataset.topic ? null : b.dataset.topic; ui.rLimit = 60; return renderReport(); }
    if (act === "refreshReport") { await loadReport(); toast(reportState === "ready" ? `Report updated ${clock(report.generated)}` : "No new report yet"); return route(); }
    if (act === "ctopic") { ui.ctopic[cid] = ui.ctopic[cid] === b.dataset.topic ? null : b.dataset.topic; return route(); }
    if (act === "allTopic") { ui.allTopic = ui.allTopic === b.dataset.topic ? null : b.dataset.topic; return route(); }
    if (act === "allType") { ui.allType = ui.allType === b.dataset.type ? null : b.dataset.type; return route(); }
    if (act === "copyList") return copyList(cid);
    if (act === "sendIssue") return sendIssue(cid);
    if (act === "edit" && it) return openSheet({ item: it });
    if (act === "tick" && it && cid) {
      const s = it.colls[cid];
      s.state = s.state === "todo" ? "done" : "todo";
      s.at = Date.now();
      it.updated = Date.now();
      save(); route();
      if (s.state === "done") toast(`${MODES[coll(cid).mode].done} ✓`);
      return;
    }
    if (act === "share" && it) return shareItem(it, cid);
  });

  async function shareItem(it, cid) {
    if (navigator.share) {
      try {
        await navigator.share({ title: it.title || undefined, url: it.url });
        // Sharing from a sharing list ticks it off.
        const c = cid && coll(cid);
        if (c && c.mode === "share" && it.colls[cid].state === "todo") {
          it.colls[cid] = { state: "done", at: Date.now() };
          save(); route(); toast("Shared ✓");
        }
      } catch {}
      return;
    }
    try { await navigator.clipboard.writeText(it.url); toast("Link copied"); } catch { toast("Couldn't share this link"); }
  }

  async function copyList(cid) {
    const c = coll(cid);
    const tab = ui.tabs[cid] || "todo";
    const tf = ui.ctopic[cid];
    const list = itemsIn(cid, tab).filter((i) => !tf || (i.topics || []).includes(tf));
    if (!list.length) return toast("Nothing to copy in this tab");
    const text = list.map((i) => [i.title || domainOf(i.url), i.note, i.url].filter(Boolean).join("\n")).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast(`${list.length} item${list.length === 1 ? "" : "s"} copied: paste into your draft`);
    } catch {
      toast("Couldn't reach the clipboard");
    }
  }

  function sendIssue(cid) {
    const c = coll(cid);
    // An issue spans every newsletter collection with the same label (e.g. Main issue + Best of the Rest).
    const group = db.collections.filter((x) => x.mode === "issue" && (c.group ? x.group === c.group : x.id === c.id));
    const used = group.flatMap((x) => itemsIn(x.id, "done").map((i) => [i, x.id]));
    if (!used.length) return toast(`Mark the items you used first, then mark the issue sent`);
    const label = c.group || c.name;
    actions("Mark issue sent?",
      `${used.length} used item${used.length === 1 ? "" : "s"} across ${group.map((x) => x.name).join(" and ")} will move to Sent. Anything still “to use” stays for next week.`,
      [{ label: "Mark issue sent", primary: true, fn: () => {
        const at = Date.now();
        used.forEach(([i, id]) => { i.colls[id] = { state: "sent", at }; });
        save(); route();
        toast(`${label} sent: ${used.length} item${used.length === 1 ? "" : "s"} filed`);
      } }]);
  }

  function openCollMenu(cid) {
    const c = coll(cid);
    actions(c.name, "", [
      { label: "Rename or change type", fn: () => openCollForm(c) },
      { label: "Delete collection", danger: true, fn: () => {
        const n = itemsIn(cid).length;
        actions(`Delete “${c.name}”?`,
          n ? `Its ${n} item${n === 1 ? "" : "s"} stay in Magpie (and in any other collections). Items that were only here can still be found under All items.` : "",
          [{ label: "Delete collection", danger: true, fn: () => {
            db.collections = db.collections.filter((x) => x.id !== cid);
            db.items.forEach((i) => delete i.colls[cid]);
            save(); location.hash = ""; toast("Collection deleted");
          } }]);
      } },
    ]);
  }

  // ---------------------------------------------------------------- collection form
  let cEditing = null;
  let cMode = "read";
  function renderModes() {
    $("cModes").replaceChildren(...Object.entries(MODES).map(([k, m]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mode" + (cMode === k ? " on" : "");
      b.setAttribute("aria-pressed", cMode === k);
      b.innerHTML = `<b>${m.name}</b><span>${m.desc}</span>`;
      b.addEventListener("click", () => { cMode = k; renderModes(); });
      return b;
    }));
  }
  function openCollForm(c = null) {
    cEditing = c ? c.id : null;
    $("cFormTitle").textContent = c ? "Edit collection" : "New collection";
    $("cName").value = c ? c.name : "";
    $("cGroup").value = c ? c.group || "" : "";
    cMode = c ? c.mode : "read";
    renderModes();
    openDialog($("collForm"));
  }
  $("cForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("cName").value.trim();
    if (!name) return;
    const data = { name, group: $("cGroup").value.trim(), mode: cMode };
    if (cEditing) {
      const c = coll(cEditing);
      // Switching a list's purpose: keep ticks, but "sent" only makes sense for issues.
      if (c.mode === "issue" && cMode !== "issue") db.items.forEach((i) => { if (i.colls[c.id]?.state === "sent") i.colls[c.id].state = "done"; });
      Object.assign(c, data);
    } else {
      db.collections.push({ id: uid(), ...data });
    }
    save();
    $("collForm").close();
    route();
    toast(cEditing ? "Collection updated" : "Collection added");
  });

  // ---------------------------------------------------------------- save / edit sheet
  const f = {
    url: $("fUrl"), title: $("fTitle"), note: $("fNote"), domain: $("fDomain"), favicon: $("fFavicon"),
    colls: $("fColls"), types: $("fTypes"), typeHint: $("typeHint"), saveBtn: $("saveBtn"), deleteBtn: $("deleteBtn"),
  };
  let editing = null;
  let fColls = new Set();
  let fTopics = new Set();
  let fSite = "";
  let onSaved = null;
  let fType = "news";
  let typeTouched = false;

  function renderFormColls() {
    f.colls.replaceChildren(...db.collections.map((c) => {
      const on = fColls.has(c.id);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "coll-toggle" + (on ? " on" : "");
      b.setAttribute("aria-pressed", on);
      b.innerHTML = `<span class="box">${on ? I.check : ""}</span><span class="coll-text">${c.group ? `<small>${esc(c.group)}</small>` : ""}<b>${esc(c.name)}</b></span>`;
      b.addEventListener("click", () => { on ? fColls.delete(c.id) : fColls.add(c.id); renderFormColls(); });
      return b;
    }));
    const n = fColls.size;
    f.saveBtn.disabled = n === 0;
    f.saveBtn.textContent = n === 0 ? "Pick a collection" : editing ? "Save changes" : `Save to ${n} collection${n === 1 ? "" : "s"}`;
  }

  function renderFormTypes() {
    f.types.replaceChildren(...TYPES.map((t) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (fType === t.id ? " on" : "");
      b.setAttribute("aria-pressed", fType === t.id);
      b.textContent = t.label;
      b.addEventListener("click", () => { fType = t.id; typeTouched = true; f.typeHint.textContent = ""; renderFormTypes(); });
      return b;
    }));
  }

  function renderFormTopics() {
    $("fTopics").replaceChildren(...TOPICS.map((t) => {
      const on = fTopics.has(t.id);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip tchip" + (on ? " on" : "");
      b.setAttribute("aria-pressed", on);
      if (on) { b.style.background = t.color; b.style.borderColor = t.color; }
      b.innerHTML = `${dot(t, "sm")}${esc(t.short || t.label)}`;
      b.addEventListener("click", () => { on ? fTopics.delete(t.id) : fTopics.add(t.id); renderFormTopics(); });
      return b;
    }));
  }

  function refreshPreview() {
    const u = f.url.value.trim();
    const d = (domainOf(u) === "news.google.com" && fSite) || domainOf(u);
    f.domain.textContent = d || "New link";
    f.favicon.textContent = d ? d[0].toUpperCase() : "";
    f.url.hidden = !!(d && !editing && f.url.dataset.lock === "1");
    if (!typeTouched && !editing) {
      const g = guessType(fSite && domainOf(u) === "news.google.com" ? `https://${fSite}/` : u);
      fType = g.type; f.typeHint.textContent = g.why;
      renderFormTypes();
    }
  }
  f.url.addEventListener("input", () => { f.url.dataset.lock = "0"; refreshPreview(); });

  function openSheet({ item: it = null, prefill = {} } = {}) {
    editing = it ? it.id : null;
    $("sheetTitle").textContent = it ? "Edit" : "Save to Magpie";
    f.deleteBtn.hidden = !it;
    f.url.value = it ? it.url : prefill.url || "";
    f.url.dataset.lock = prefill.url && !it ? "1" : "0";
    f.title.value = it ? it.title : prefill.title || "";
    f.note.value = it ? it.note || "" : "";
    fColls = new Set(it ? Object.keys(it.colls) : []);
    fTopics = new Set(it ? it.topics || [] : prefill.topics || []);
    fSite = it ? it.site || "" : prefill.site || "";
    onSaved = prefill.onSaved || null;
    typeTouched = !!it;
    fType = it ? it.type : "news";
    f.typeHint.textContent = "";
    $("newCollRow").hidden = true;
    $("newCollToggle").hidden = false;
    refreshPreview();
    renderFormTypes();
    renderFormTopics();
    renderFormColls();
    openDialog($("sheet"));
    if (!f.url.value) setTimeout(() => f.url.focus(), 80);
  }

  $("newCollToggle").addEventListener("click", () => {
    $("newCollRow").hidden = false;
    $("newCollToggle").hidden = true;
    $("newCollName").value = "";
    $("newCollName").focus();
  });
  function addInlineColl() {
    const name = $("newCollName").value.trim();
    if (!name) return;
    const c = { id: uid(), name, group: "", mode: "read" };
    db.collections.push(c);
    save();
    fColls.add(c.id);
    $("newCollRow").hidden = true;
    $("newCollToggle").hidden = false;
    renderFormColls();
  }
  $("newCollAdd").addEventListener("click", addInlineColl);
  $("newCollName").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addInlineColl(); } });

  $("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const url = normaliseUrl(f.url.value);
    if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) { f.url.hidden = false; f.url.focus(); return toast("That doesn't look like a web link"); }
    if (!fColls.size) return;

    // Another saved item with this link? Merge into it rather than duplicating.
    const dupe = db.items.find((i) => i.url === url && i.id !== editing);
    const target = editing ? item(editing) : dupe;
    const now = Date.now();
    const colls = {};
    fColls.forEach((id) => { colls[id] = (target && target.colls[id]) || { state: "todo", at: now }; });

    const data = { url, title: f.title.value.trim(), type: fType, note: f.note.value.trim(), topics: TOPICS.map((t) => t.id).filter((id) => fTopics.has(id)), colls, updated: now };
    if (fSite && domainOf(url) === "news.google.com") data.site = fSite;
    if (target) Object.assign(target, data);
    else db.items.push({ id: uid(), created: now, ...data });
    if (dupe && editing) db.items = db.items.filter((i) => i.id !== dupe.id);

    const d = data.site || domainOf(url);
    if (d && typeTouched && d !== "news.google.com") db.domainTypes[d] = fType; // remember your choice for this site
    if (onSaved) { onSaved(); onSaved = null; }

    save();
    $("sheet").close();
    route();
    toast(editing ? "Saved changes" : dupe ? "Already saved: updated it" : `Saved to ${fColls.size} collection${fColls.size === 1 ? "" : "s"}`);
  });

  f.deleteBtn.addEventListener("click", () => {
    const it = item(editing);
    if (!it) return;
    $("sheet").close();
    setTimeout(() => actions("Delete this link?", it.title || it.url, [{
      label: "Delete", danger: true, fn: () => {
        db.items = db.items.filter((i) => i.id !== it.id);
        save(); route(); toast("Deleted");
      },
    }]), 60);
  });

  // ---------------------------------------------------------------- paste + incoming shares
  $("pasteBtn").addEventListener("click", async () => {
    let url = "";
    try { url = extractUrl(await navigator.clipboard.readText()); } catch {}
    const existing = url && db.items.find((i) => i.url === normaliseUrl(url));
    if (existing) { toast("Already saved: opening it"); return openSheet({ item: existing }); }
    openSheet({ prefill: { url } });
  });

  function handleShare() {
    const p = new URLSearchParams(location.search);
    if (!p.has("url") && !p.has("text") && !p.has("title")) return;
    const sTitle = (p.get("title") || "").trim();
    const sText = (p.get("text") || "").trim();
    const url = (p.get("url") || "").trim() || extractUrl(sText) || extractUrl(sTitle);
    history.replaceState(null, "", location.pathname);
    if (!url) return toast("No link found in what was shared");

    const existing = db.items.find((i) => i.url === normaliseUrl(url));
    if (existing) { toast("Already saved: opening it"); return openSheet({ item: existing }); }

    // Many apps send "Check this out https://…" with no title.
    let title = sTitle;
    if (!title || /^https?:\/\//i.test(title)) {
      title = sText.replace(url, "").replace(/\s+/g, " ").trim().replace(/[:\-–—|]+$/, "").trim();
    }
    if (/^(check (this|it) out|check out this|listen to this|watch this|shared (via|from)|i('m| am) (listening|reading))/i.test(title) && title.length < 60) title = "";
    title = title.replace(/\s+[-–—|·]\s+(YouTube|Spotify|Medium|Substack|LinkedIn|Apple Podcasts|BBC News|The Guardian|Financial Times|FT\.com)$/i, "").trim();
    openSheet({ prefill: { url, title } });
  }

  // ---------------------------------------------------------------- menu: backup, install
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });

  function openMenu() {
    const list = [
      { label: "Export backup", fn: exportBackup },
      { label: "Import backup", fn: () => $("importInput").click() },
      { label: "New collection", fn: () => openCollForm() },
    ];
    if (installPrompt) list.unshift({ label: "Install Magpie on this phone", primary: true, fn: async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; } });
    actions("Magpie", `${db.items.length} link${db.items.length === 1 ? "" : "s"} saved on this phone. Export a backup now and then, and before clearing Chrome's data or changing phones.`, list);
  }

  async function exportBackup() {
    const name = `magpie-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([JSON.stringify({ app: "magpie", exported: new Date().toISOString(), ...db }, null, 2)], { type: "application/json" });
    const file = new File([blob], name, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const importInput = document.createElement("input");
  importInput.type = "file"; importInput.accept = "application/json,.json"; importInput.id = "importInput"; importInput.hidden = true;
  document.body.appendChild(importInput);
  importInput.addEventListener("change", async () => {
    const file = importInput.files[0];
    importInput.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.items) || !Array.isArray(data.collections)) throw 0;
      data.collections.forEach((c) => { if (c && c.id && c.name && !coll(c.id)) db.collections.push({ id: c.id, name: c.name, group: c.group || "", mode: MODES[c.mode] ? c.mode : "read" }); });
      let added = 0;
      data.items.forEach((r) => {
        if (!r || !r.url || !r.colls) return;
        const url = normaliseUrl(r.url);
        if (db.items.some((i) => i.id === r.id || i.url === url)) return;
        db.items.push({ id: r.id || uid(), url, title: r.title || "", type: TYPES.some((t) => t.id === r.type) ? r.type : "news",
          note: r.note || "", topics: Array.isArray(r.topics) ? r.topics.filter(topic) : [], ...(r.site ? { site: r.site } : {}),
          colls: r.colls, created: r.created || Date.now(), updated: r.updated || Date.now() });
        added++;
      });
      Object.assign(db.domainTypes, data.domainTypes || {});
      save(); route();
      toast(added ? `Imported ${added} link${added === 1 ? "" : "s"}` : "Nothing new to import");
    } catch { toast("That file isn't a Magpie backup"); }
  });

  // ---------------------------------------------------------------- start
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  route();
  handleShare();
  // Re-render once the report arrives, unless you're mid-typing in a search box.
  const quietRoute = () => { if (!view.contains(document.activeElement)) route(); };
  loadReport().then(quietRoute);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") loadReport().then(quietRoute);
  });
})();
