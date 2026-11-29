// The Magpie Report collector.
// Runs on GitHub each morning: reads sources.json, collects recent stories from each
// source's feeds (or a Google News search when a feed doesn't work), tags them with
// your topics, and writes report.json for the Magpie app to show.
import fs from "node:fs/promises";

const CFG_FILE = process.env.MAGPIE_SOURCES || "sources.json";
const OUT_FILE = process.env.MAGPIE_REPORT || "report.json";
const cfg = JSON.parse(await fs.readFile(CFG_FILE, "utf8"));
const NOW = Date.now();
const WINDOW = (cfg.windowDays || 3) * 86400000;
const MAX_PER = cfg.maxPerSource || 25;
const LOCALE = cfg.googleLocale || "hl=en-GB&gl=GB&ceid=GB:en";
const UA = "Mozilla/5.0 (compatible; MagpieReport/1.0; +https://github.com)";

// Broad terms added to Google fallbacks for general news sites, so we fetch relevant stories.
const BROAD = '(education OR university OR graduates OR apprenticeships OR schools OR skills OR jobs OR careers OR "labour market" OR AI)';

// ---------------------------------------------------------------- topic matching
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const topicRes = cfg.topics.map((t) => {
  // Short all-caps keywords (AI, DfE, ONS, NEET) must match case exactly, so "said" or
  // "Neet" in a name don't count. Everything else is case-insensitive.
  const exact = t.keywords.filter((k) => /^[A-Z]{2,5}s?$/.test(k));
  const loose = t.keywords.filter((k) => !exact.includes(k));
  return {
    id: t.id,
    exact: exact.length ? new RegExp(`\\b(${exact.map(esc).join("|")})\\b`) : null,
    loose: loose.length ? new RegExp(`\\b(${loose.map(esc).join("|")})\\b`, "i") : null,
  };
});
function topicsFor(text) {
  return topicRes.filter((t) => (t.exact && t.exact.test(text)) || (t.loose && t.loose.test(text))).map((t) => t.id);
}

// ---------------------------------------------------------------- feed parsing (RSS + Atom, no dependencies)
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", pound: "£", euro: "€" };
function decode(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
}
const stripTags = (s) => decode(decode(s)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[2] : "";
}
function attr(block, name, a) {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${a}=["']([^"']+)["'][^>]*>`, "i"));
  return m ? decode(m[1]) : "";
}
function parseFeed(xml) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map((b) => {
    let link = stripTags(tag(b, "link"));
    if (!/^https?:/i.test(link)) {
      link = attr(b, 'link[^>]*rel=["\']alternate["\']', "href") || attr(b, "link", "href") || stripTags(tag(b, "guid"));
    }
    const date = stripTags(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    return {
      title: stripTags(tag(b, "title")),
      url: link.trim(),
      published: Date.parse(date) || null,
      summary: stripTags(tag(b, "description") || tag(b, "summary") || tag(b, "content")).slice(0, 280),
      sourceName: stripTags(tag(b, "source")),
      sourceUrl: attr(b, "source", "url"),
    };
  }).filter((i) => i.title && /^https?:\/\//i.test(i.url));
}

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(20000), redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text)) throw new Error("not a feed");
  return parseFeed(text);
}
const googleUrl = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${LOCALE}`;

// ---------------------------------------------------------------- helpers
const hash = (s) => { let h = 5381; for (const c of s) h = ((h << 5) + h + c.codePointAt(0)) >>> 0; return h.toString(36); };
const domainOf = (u) => { try { return new URL(u).hostname.replace(/^(www|m)\./, ""); } catch { return ""; } };
const titleKey = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80);
function cleanUrl(u) {
  try {
    const x = new URL(u);
    [...x.searchParams.keys()].forEach((k) => { if (/^(utm_|at_|CMP|ito|fbclid|gclid)/i.test(k)) x.searchParams.delete(k); });
    x.hash = "";
    return x.toString();
  } catch { return u; }
}
function fresh(i) { return !i.published || NOW - i.published < WINDOW; }

function toItem(raw, sourceName, via, extraTopics = []) {
  const isGoogle = domainOf(raw.url) === "news.google.com";
  let title = raw.title;
  if (isGoogle && raw.sourceName) title = title.replace(new RegExp(`\\s+[-–—]\\s+${esc(raw.sourceName)}$`), "");
  const text = `${title} ${raw.summary}`;
  const topics = [...new Set([...extraTopics, ...topicsFor(text)])];
  const url = isGoogle ? raw.url : cleanUrl(raw.url);
  return {
    id: hash(url),
    title,
    url,
    site: isGoogle ? domainOf(raw.sourceUrl) || raw.sourceName : domainOf(url),
    source: sourceName === "Google News" && raw.sourceName ? raw.sourceName : sourceName,
    via,
    published: raw.published || NOW,
    summary: isGoogle ? "" : raw.summary,
    topics,
  };
}

// ---------------------------------------------------------------- collect
async function collectSource(s) {
  const status = { name: s.name, ok: false, via: "none", count: 0, error: "" };
  let items = [];
  const errors = [];
  for (const f of s.feeds || []) {
    try { items.push(...(await get(f)).filter(fresh)); }
    catch (e) { errors.push(`${domainOf(f)}: ${e.message}`); }
  }
  status.via = "feed";
  if (!items.length && s.fallback) {
    const q = `${s.fallback}${s.filter ? " " + BROAD : ""} when:2d`;
    try { items = (await get(googleUrl(q))).filter(fresh); status.via = "google"; }
    catch (e) { errors.push(`google: ${e.message}`); }
  }
  let out = items.map((r) => toItem(r, s.name, status.via));
  if (s.filter) out = out.filter((i) => i.topics.length);
  // de-dupe within the source (sections overlap), newest first, capped
  const seen = new Set();
  out = out.sort((a, b) => b.published - a.published).filter((i) => !seen.has(i.url) && seen.add(i.url)).slice(0, MAX_PER);
  status.count = out.length;
  status.ok = items.length > 0;
  if (!items.length) { status.via = "none"; status.error = errors.join("; ") || "no recent stories"; }
  return { items: out, status };
}

async function collectTopic(t) {
  const status = { name: `Google: ${t.label}`, ok: false, via: "google", count: 0, error: "" };
  try {
    const raw = (await get(googleUrl(`${t.google} when:1d`))).filter(fresh);
    const out = raw.map((r) => toItem(r, "Google News", "google", [t.id])).slice(0, MAX_PER);
    status.ok = true; status.count = out.length;
    return { items: out, status };
  } catch (e) {
    status.error = e.message;
    return { items: [], status };
  }
}

const results = await Promise.all([...cfg.sources.map(collectSource), ...cfg.topics.filter((t) => t.google).map(collectTopic)]);

// Carry over still-recent stories from the last report, so nothing vanishes between runs.
let previous = [];
try { previous = JSON.parse(await fs.readFile(OUT_FILE, "utf8")).items || []; } catch {}

const byUrl = new Map();
const byTitle = new Map();
for (const it of [...results.flatMap((r) => r.items), ...previous.filter(fresh)]) {
  const tk = titleKey(it.title);
  const existing = byUrl.get(it.url) || byTitle.get(tk);
  if (existing) {
    existing.topics = [...new Set([...existing.topics, ...it.topics])];
    // Prefer a direct link over a Google News redirect.
    if (existing.via === "google" && it.via !== "google") Object.assign(existing, { ...it, topics: existing.topics });
    continue;
  }
  const copy = { ...it };
  byUrl.set(copy.url, copy);
  byTitle.set(tk, copy);
}

const items = [...new Set(byUrl.values())].sort((a, b) => b.published - a.published).slice(0, 500);
const report = {
  generated: new Date(NOW).toISOString(),
  windowDays: cfg.windowDays || 3,
  items,
  sources: results.map((r) => r.status),
};
await fs.writeFile(OUT_FILE, JSON.stringify(report, null, 1));

const working = report.sources.filter((s) => s.ok).length;
console.log(`Magpie Report: ${items.length} stories from ${working}/${report.sources.length} sources`);
for (const s of report.sources) console.log(`${s.ok ? "✓" : "✗"} ${s.name} — ${s.count} (${s.via})${s.error ? " — " + s.error : ""}`);
