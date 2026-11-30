// The Magpie Report collector.
// Runs on GitHub each morning: reads sources.json, collects recent stories from each
// source's feeds (or a Google News search when a feed doesn't work), tags them with
// your topics, and writes report.json for the Magpie app to show.
import fs from "node:fs/promises";

const CFG_FILE = process.env.MAGPIE_SOURCES || "sources.json";
const OUT_FILE = process.env.MAGPIE_REPORT || "report.json";
const cfg = JSON.parse(await fs.readFile(CFG_FILE, "utf8"));
const NOW = process.env.MAGPIE_NOW ? Date.parse(process.env.MAGPIE_NOW) : Date.now();
const TOP_N = cfg.topN || 50;
const MIN_PER_TOPIC = cfg.minPerTopic || 3;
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
function fresh(i, win = WINDOW) { return !i.published || NOW - i.published < win; }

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
  const win = (s.windowDays || cfg.windowDays || 2) * 86400000;
  for (const f of s.feeds || []) {
    try { items.push(...(await get(f)).filter((i) => fresh(i, win))); }
    catch (e) { errors.push(`${domainOf(f)}: ${e.message}`); }
  }
  status.via = "feed";
  if (!items.length && s.fallback) {
    const q = `${s.fallback}${s.filter ? " " + BROAD : ""} when:${Math.max(2, s.windowDays || 2)}d`;
    try { items = (await get(googleUrl(q))).filter((i) => fresh(i, win)); status.via = "google"; }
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
    const raw = (await get(googleUrl(`${t.google} -coupon -promo -discount when:2d`))).filter((i) => fresh(i, 2 * 86400000));
    const out = raw.map((r) => toItem(r, "Google News", "google", [t.id])).slice(0, MAX_PER);
    status.ok = true; status.count = out.length;
    return { items: out, status };
  } catch (e) {
    status.error = e.message;
    return { items: [], status };
  }
}

// ---------------------------------------------------------------- collect everything
let candidates;
let statuses = [];
if (process.env.MAGPIE_CANDIDATES) {
  // Test hook: rank an existing set of stories instead of fetching.
  candidates = JSON.parse(await fs.readFile(process.env.MAGPIE_CANDIDATES, "utf8")).items;
} else {
  const results = await Promise.all([...cfg.sources.map(collectSource), ...cfg.topics.filter((t) => t.google).map(collectTopic)]);
  candidates = results.flatMap((r) => r.items);
  statuses = results.map((r) => r.status);
}

// ---------------------------------------------------------------- ranking
// Each story gets a score from: where it's about (UK > US > Europe > rest of world),
// how squarely it's about careers and employability, whether it comes from one of
// your named sources, how many outlets covered it, and how recent it is.
// Then: at least MIN_PER_TOPIC stories per topic, and the best of the rest, up to TOP_N.

const SPECIALIST = new Set(cfg.sources.filter((s) => s.filter === false).map((s) => s.name));
const NAMED_SOURCES = new Set(cfg.sources.map((s) => s.name));
const NAMED_DOMAINS = cfg.sources.flatMap((s) => [...(s.fallback || "").matchAll(/site:([\w.-]+)/g)].map((m) => m[1]));
const SPECIALIST_DOMAINS = cfg.sources.filter((s) => s.filter === false).flatMap((s) => [...(s.fallback || "").matchAll(/site:([\w.-]+)/g)].map((m) => m[1]));
const onDomain = (d, list) => !!d && list.some((x) => d === x || d.endsWith("." + x));

const UK_DOMAINS = ["bbc.co.uk", "bbc.com", "theguardian.com", "economist.com", "ft.com", "spectator.co.uk", "thetimes.com", "mirror.co.uk", "metro.co.uk",
  "independent.co.uk", "telegraph.co.uk", "novaramedia.com", "spiked-online.com", "wonkhe.com", "hepi.ac.uk", "fenews.co.uk", "feweek.co.uk", "schoolsweek.co.uk",
  "prospects.ac.uk", "tes.com", "personneltoday.com", "hrmagazine.co.uk", "peoplemanagement.co.uk", "cipd.org", "standard.co.uk", "inews.co.uk", "cityam.com",
  "gbnews.com", "dailymail.co.uk", "express.co.uk", "news.sky.com", "itv.com", "channel4.com", "newstatesman.com", "prospectmagazine.co.uk", "lbc.co.uk",
  "edcentral.uk", "timeshighereducation.com", "thecareersgroup.co.uk", "ise.org.uk", "gov.uk", "ons.gov.uk", "ifs.org.uk", "resolutionfoundation.org",
  "learningandwork.org.uk", "edtechinnovationhub.com", "theyworkforyou.com", "huffingtonpost.co.uk", "manchestereveningnews.co.uk", "walesonline.co.uk", "scotsman.com", "heraldscotland.com"];
const US_DOMAINS = ["washingtonpost.com", "nytimes.com", "nbcnews.com", "bostonglobe.com", "cnn.com", "cnbc.com", "foxnews.com", "foxbusiness.com", "apnews.com",
  "bloomberg.com", "wsj.com", "forbes.com", "businessinsider.com", "axios.com", "npr.org", "usatoday.com", "insidehighered.com", "chronicle.com", "hechingerreport.org",
  "edweek.org", "the74million.org", "fortune.com", "time.com", "theatlantic.com", "politico.com", "nba.com", "espn.com", "newsweek.com", "shrm.org", "hbr.org",
  "fastcompany.com", "inc.com", "techcrunch.com", "theverge.com", "wired.com", "latimes.com", "nypost.com", "abcnews.go.com", "cbsnews.com", "marketwatch.com",
  "k12dive.com", "highereddive.com", "hrdive.com", "yahoo.com", "msn.com", "thehill.com", "vox.com", "fortune.com", "zdnet.com", "venturebeat.com"];
const EU_DOMAINS = ["euronews.com", "politico.eu", "dw.com", "france24.com", "irishtimes.com", "rte.ie", "euractiv.com", "thelocal.fr", "thelocal.de", "thelocal.se", "brusselstimes.com"];
const EU_TLD = /\.(ie|fr|de|es|it|nl|be|eu|se|dk|no|fi|pt|at|ch|pl|cz|gr|hu|ro|lu)$/;
const ROW_TLD = /\.(au|in|ca|nz|za|sg|ng|ke|pk|ph|my|ae|jp|cn|hk|kr|br|mx|ar|gh|bd|lk|qa|sa)$/;
const ROW_DOMAINS = ["indiatimes.com", "hindustantimes.com", "ndtv.com", "aljazeera.com", "scmp.com", "straitstimes.com", "gulfnews.com", "khaleejtimes.com", "livemint.com", "thehindu.com", "news18.com", "firstpost.com"];

const CUE = {
  UK: /\b(UK|U\.K\.|Britain|British|England|Scotland|Scottish|Wales|Welsh|Northern Ireland|London|Ofsted|Ofqual|DfE|NHS|UCAS|GCSEs?|A-levels?|Whitehall|Skills England|T Levels?|Russell Group|£\d)/,
  US: /\b(U\.S\.|US|USA|America|American|Americans|Trump|White House|Congress|Senate|Biden|California|Texas|Florida|New York|Massachusetts|Boston|Washington|federal)\b|\$\d/,
  EU: /\b(Europe|European|EU|Brussels|France|French|Germany|German|Ireland|Irish|Spain|Spanish|Italy|Italian|Netherlands|Dutch|Poland|Polish|Sweden|Swedish|Denmark|Norway|Finland)\b|€\d/,
  RoW: /\b(India|Indian|Australia|Australian|China|Chinese|Japan|Japanese|Canada|Canadian|Africa|African|Nigeria|Nigerian|Kenya|Kenyan|Ghana|Singapore|Pakistan|Malaysia|Malaysian|Philippines|Filipino|Indonesia|Fiji|Dubai|UAE|Saudi|Qatar|New Zealand|Sydney|Melbourne|Victorian|Delhi|Mumbai)\b/,
};
function regionOf(it) {
  const d = it.site || domainOf(it.url);
  const text = `${it.title} ${it.summary || ""}`;
  if (CUE.UK.test(text)) return "UK";
  let dom = null;
  if (d.endsWith(".uk") || onDomain(d, UK_DOMAINS)) dom = "UK";
  else if (d.endsWith(".edu") || d.endsWith(".gov") || onDomain(d, US_DOMAINS)) dom = "US";
  else if (EU_TLD.test(d) || onDomain(d, EU_DOMAINS)) dom = "EU";
  else if (ROW_TLD.test(d) || onDomain(d, ROW_DOMAINS)) dom = "RoW";
  // A story about somewhere else counts as that place, whoever published it.
  for (const r of ["US", "EU", "RoW"]) if (CUE[r].test(text)) return r;
  return dom || "other";
}
const REGION_PTS = { UK: 35, US: 18, EU: 10, other: 0, RoW: -5 };

// Careers relevance: "core" terms are squarely about careers and employability,
// "context" terms put a story in the world of work and education.
const CORE = ["careers?", "employability", "career development", "career (change|progression|paths?|prospects)", "graduates?", "graduate (jobs|schemes?|market|recruitment)",
  "apprentices(hips?)?", "early careers", "internships?", "work experience", "entry[- ]level", "school leavers?", "young people", "youth (unemployment|employment|guarantee|jobs)",
  "NEETs?", "skills (gaps?|shortages?|england|bootcamps?|levy)", "upskill(ing)?", "reskill(ing)?", "labou?r market", "jobs? market", "job ?seekers?", "T Levels?",
  "further education", "higher education", "careers (advice|guidance|education|leaders?)", "first jobs?", "talent pipeline", "hiring (freeze|slump|young)",
  "graduate (unemployment|pay|salaries)", "student (employability|outcomes|loans?)", "technical education", "vocational", "lifelong learning", "workforce (skills|planning|development)",
  "entrepreneurs?", "entrepreneurship", "enterprise (education|advisers?)", "Young Enterprise", "Youth Guarantee", "post-16", "Skills England", "curriculum (review|overhaul|reform)",
  "Careers and Enterprise Company", "National Careers Service", "Gatsby"];
const CONTEXT = ["universit(y|ies)", "students?", "pupils?", "schools?", "colleges?", "teachers?", "curriculum", "training", "qualifications?", "employers?", "hiring", "recruit(ment|ers|ing)?",
  "workforce", "workers?", "jobs?", "unemployment", "employment", "vacanc(y|ies)", "wages?", "salar(y|ies)", "pay", "redundanc(y|ies)", "layoffs?", "job cuts", "job losses", "skills",
  "productivity", "education", "Ofsted", "DfE", "graduation", "pupil", "learners?", "start-?ups?", "self-employ(ed|ment)", "founders?",
  "education secretary", "Department for Education", "skills minister", "white paper", "DWP"];
const coreRes = CORE.map((t) => new RegExp(`\\b${t}\\b`, t === "NEETs?" || t === "T Levels?" ? "" : "i"));
const ctxRes = CONTEXT.map((t) => new RegExp(`\\b${t}\\b`, /^[A-Z]{2,}/.test(t) ? "" : "i"));
// Off-topic signals: sport, markets/crypto, celebrity, crime, shopping, horoscopes.
const NEGATIVE = /\b(NBA|NFL|MLB|NHL|Premier League|Champions League|football|soccer|basketball|baseball|cricket|rugby|tennis|golf|Formula 1|F1|playoffs?|quarterback|transfer window|crypto|bitcoin|ethereum|price prediction|stocks? to buy|share price|Nasdaq|Dow Jones|S&P 500|celebrity|box office|Love Island|Strictly|Netflix|horoscope|recipe|murder|stabbing|shooting|Black Friday|Cyber Monday|deals?|discount|coupon|promo codes?|giveaway|lottery|weather|obituary|killed|killing|crash(es|ed)?|dies|died|death|injured|arrested|jailed|sentenced|charged|police|abuse|assault|militant|terror\w*|spying|cyber[- ]?attacks?|hack|hackers?)\b/i;

// Words in the headline count far more than words in the summary.
function relevance(it) {
  const hits = (res, text) => res.filter((r) => r.test(text)).length;
  const tCore = hits(coreRes, it.title), tCtx = hits(ctxRes, it.title);
  const sCore = hits(coreRes, it.summary || ""), sCtx = hits(ctxRes, it.summary || "");
  return { rel: Math.min(40, tCore * 12 + tCtx * 5 + sCore * 4 + sCtx * 1.5), inTitle: tCore + tCtx };
}
// Job adverts and site pages that aren't articles.
const JOB_AD = /\s[-–]\s[^-–]+\s[-–]\s[^,]+,\s*[A-Z]|,\s*(United Kingdom|UK|England|Scotland|Wales|London|Remote|Hybrid)\s*$|^[^:]{0,80}\b(Lecturer|Director|Manager|Engineer|Officer|Co-?ordinator|Head of|Assistant|Associate|Analyst|Adviser|Advisor|Graduate)\b[^:]{0,60},\s*[A-Z][\w ]+,\s*[A-Z][\w ]+$/;
const NOT_ARTICLE = /\b(membership|subscribe|subscription|sign in|log ?in|my account|cookie|privacy policy|terms and conditions|contact us)\b/i;

const titleWords = (t) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3));
function similar(a, b) {
  let n = 0; for (const w of a) if (b.has(w)) n++;
  return n / Math.max(1, Math.min(a.size, b.size)) >= 0.6 && n >= 3;
}

function originOf(it) {
  const d = it.site || domainOf(it.url);
  if (SPECIALIST.has(it.source) || onDomain(d, SPECIALIST_DOMAINS)) return "specialist";
  if (NAMED_SOURCES.has(it.source) || onDomain(d, NAMED_DOMAINS)) return "named";
  return "google";
}
const ORIGIN_PTS = { specialist: 24, named: 14, google: 0 };

function score(it) {
  const { rel, inTitle } = relevance(it);
  const origin = originOf(it);
  const neg = NEGATIVE.test(it.title);
  const hours = Math.max(0, (NOW - it.published) / 3600000);
  const recency = hours <= 24 ? 10 - (hours * 10) / 24 : Math.max(-20, -(hours - 24) / 2);
  let s = REGION_PTS[it.region] + rel + ORIGIN_PTS[origin] + recency + Math.min(12, it.topics.length * 3) + Math.min(18, (it.outlets - 1) * 6);
  if (!inTitle && origin !== "specialist") s -= 25;       // tangential: the headline isn't about careers, work or education
  if (rel < 9 && origin !== "specialist") s -= 20;
  if (origin === "google" && rel < 18) s -= 15;           // general Google results must be clearly on-topic
  if (neg) s -= 45;
  if (/^(live|watch|listen|quiz|podcast|photos?):/i.test(it.title) || /\b(as it happened|live updates)\b/i.test(it.title)) s -= 12;
  if (it.title.split(/\s+/).length < 5) s -= 15;
  if (JOB_AD.test(it.rawTitle || it.title) || NOT_ARTICLE.test(it.title)) s -= 80;
  return { score: Math.round(s * 10) / 10, origin, rel, neg };
}

// 1. Merge the same story from different outlets (keeping the best version) and count outlets.
const pool = [];
for (const raw of candidates) {
  if (!raw.title) continue;
  // Drop a trailing " - The Times" / " | Guardian" style suffix before judging the headline.
  const title = raw.title.replace(/\s+[-–—|]\s+[^-–—|]{2,40}$/, (m) => (raw.title.length - m.length > 25 ? "" : m)).trim();
  const it = { ...raw, title, rawTitle: raw.title, summary: raw.summary || "", topics: raw.topics || [], words: titleWords(raw.title), outlets: 1, outletNames: new Set([raw.source]) };
  it.region = regionOf(it);
  it.strong = topicsFor(it.title); // topics the headline itself is about
  const twin = pool.find((p) => p.url === it.url || similar(p.words, it.words));
  if (twin) {
    twin.outletNames.add(it.source);
    twin.outlets = twin.outletNames.size;
    twin.topics = [...new Set([...twin.topics, ...it.topics])];
    twin.strong = [...new Set([...twin.strong, ...it.strong])];
    const better = ORIGIN_PTS[originOf(it)] > ORIGIN_PTS[originOf(twin)] || (originOf(it) === originOf(twin) && twin.via === "google" && it.via !== "google");
    if (better) Object.assign(twin, { ...it, topics: twin.topics, strong: twin.strong, outlets: twin.outlets, outletNames: twin.outletNames });
    continue;
  }
  pool.push(it);
}
for (const it of pool) Object.assign(it, score(it));

// 2. Group stories about the same event (e.g. ten outlets covering one announcement).
//    The best version gets a bonus for wide coverage; at most 2 per event make the cut.
const GENERIC = new Set(("about after again against among because before being between could education government graduates people pupils schools " +
  "school students student universities university workers young careers career skills plans their there these those which while would " +
  "years under latest report reports warns says said calls urged million billion could should report first")
  .split(" "));
const eventWords = (t) => new Set(t.toLowerCase().replace(/[‘’']/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 5 && !GENERIC.has(w)));
let byScore = [...pool].sort((a, b) => b.score - a.score);
for (const it of byScore) it.ev = eventWords(it.title);
// "Hot" words: distinctive words in 5+ headlines today (e.g. "curriculum" on a curriculum-review day).
const freq = new Map();
for (const it of byScore) for (const w of it.ev) freq.set(w, (freq.get(w) || 0) + 1);
const hot = new Set([...freq].filter(([, n]) => n >= 5).map(([w]) => w));
const clusters = [];
for (const it of byScore) {
  const home = clusters.find((c) => c.some((m) => {
    let n = 0, h = 0;
    for (const w of it.ev) if (m.ev.has(w)) { n++; if (hot.has(w)) h++; }
    return n >= 2 || h >= 1;
  }));
  if (home) { home.push(it); it.cluster = home; } else { const c = [it]; clusters.push(c); it.cluster = c; }
}
for (const c of clusters) if (c.length > 1) c[0].score = Math.round((c[0].score + Math.min(15, (c.length - 1) * 3)) * 10) / 10;

// 3. Pick: per-topic minimums first, then the best of the rest; no outlet more than 6 times.
const ranked = [...pool].sort((a, b) => b.score - a.score);
const picked = new Set();
const perOutlet = new Map();
const outletKey = (it) => (it.origin === "google" ? it.site || it.source : it.source);
const canTake = (it) => !picked.has(it) && (perOutlet.get(outletKey(it)) || 0) < 6 && it.cluster.filter((m) => picked.has(m)).length < MAX_PER_EVENT;
const take = (it) => { picked.add(it); perOutlet.set(outletKey(it), (perOutlet.get(outletKey(it)) || 0) + 1); };
// A story counts towards a topic's minimum only if its headline is about that topic,
// and it has to be decent on its own merits: we'd rather show 2 good FE stories than 3 with filler.
const COVER_MIN_SCORE = 30;
const MAX_PER_EVENT = 3;
const FILL_MIN_SCORE = 38; // ruthless: on a thin day you get fewer than 50 rather than filler
const eligible = (it, t) => it.strong.includes(t) && !it.neg && it.score >= COVER_MIN_SCORE;
const topicIds = cfg.topics.map((t) => t.id)
  .sort((a, b) => ranked.filter((i) => eligible(i, a)).length - ranked.filter((i) => eligible(i, b)).length);
for (const t of topicIds) {
  for (const it of ranked) {
    if ([...picked].filter((p) => p.strong.includes(t)).length >= MIN_PER_TOPIC) break;
    if (eligible(it, t) && canTake(it)) take(it);
  }
}
for (const it of ranked) {
  if (picked.size >= TOP_N) break;
  if (it.score >= FILL_MIN_SCORE && !it.neg && canTake(it)) take(it);
}
const shortTopics = cfg.topics.filter((t) => [...picked].filter((p) => p.strong.includes(t.id)).length < MIN_PER_TOPIC).map((t) => t.id);

const items = [...picked].sort((a, b) => b.score - a.score).map((it, i) => ({
  id: it.id, title: it.title, url: it.url, site: it.site, source: it.source, via: it.via,
  published: it.published, summary: it.summary, topics: it.topics,
  rank: i + 1, score: it.score, region: it.region, outlets: it.outlets,
}));

const report = {
  generated: new Date(NOW).toISOString(),
  ranked: true,
  considered: pool.length,
  shortTopics,
  items,
  sources: statuses,
};
await fs.writeFile(OUT_FILE, JSON.stringify(report, null, 1));

console.log(`Magpie Report: top ${items.length} of ${pool.length} stories (${candidates.length} collected)${shortTopics.length ? `; under ${MIN_PER_TOPIC} good stories today for: ${shortTopics.join(", ")}` : ""}`);
for (const s of statuses) console.log(`${s.ok ? "✓" : "✗"} ${s.name} — ${s.count} (${s.via})${s.error ? " — " + s.error : ""}`);
