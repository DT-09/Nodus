import { hash, id, json, now } from "./db.js";

const SESSION_MS = 2 * 60 * 60 * 1000;
const MAX_BYTES = 350_000;
const jsonResult = (body, status = 200) => json(body, status, { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });

export function publicPageUrl(input) {
  let url;
  try { url = new URL(input); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || url.port || !host ||
      host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".invalid") ||
      host.endsWith(".example") || ["nip.io", "sslip.io", "xip.io", "localtest.me"].some(suffix => host === suffix || host.endsWith(`.${suffix}`)) ||
      /^\d+(\.\d+){3}$/.test(host) || host.includes(":")) return null;
  url.hash = "";
  return url;
}

function decode(value) {
  return value.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))))
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}

function text(html) {
  return decode(html.replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
}

function extract(html, sourceUrl, retrievedAt) {
  const title = text(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").slice(0, 240);
  const descriptionMeta = [...html.matchAll(/<meta\b[^>]*>/gi)].find(tag => /\bname\s*=\s*["']description["']/i.test(tag[0]))?.[0] || "";
  const description = text(descriptionMeta.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] || "").slice(0, 400);
  const headings = [...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)].slice(0, 30)
    .map(match => ({ level: Number(match[1]), text: text(match[2]).slice(0, 240) })).filter(item => item.text);
  const excerpts = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)].slice(0, 80)
    .map(match => text(match[1]).slice(0, 500)).filter(value => value.length > 20).slice(0, 20);
  const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi)].slice(0, 150)
    .map(match => ({ url: (() => { try { return new URL(match[1], sourceUrl).href; } catch { return ""; } })(), text: text(match[2]).slice(0, 100) }))
    .filter(link => link.url && link.text && /^https?:\/\//i.test(link.url)).slice(0, 30);
  const levelOne = headings.filter(item => item.level === 1);
  const hasContact = links.some(link => /contact|book|schedule|demo|talk to|email/i.test(`${link.text} ${link.url}`));
  const hasAction = links.some(link => /start|sign up|buy|book|schedule|request|contact|demo|try|order/i.test(`${link.text} ${link.url}`));
  const observations = [
    { id: "title", claim: title ? `Page title is “${title}”.` : "No page title was found.", status: title ? "observed" : "not_found", source_url: sourceUrl, retrieved_at: retrievedAt },
    { id: "description", claim: description ? `Meta description is present: “${description}”.` : "No meta description was found.", status: description ? "observed" : "not_found", source_url: sourceUrl, retrieved_at: retrievedAt },
    { id: "h1", claim: levelOne.length ? `${levelOne.length} level-one heading${levelOne.length === 1 ? "" : "s"} found: ${levelOne.map(item => `“${item.text}”`).join("; ")}.` : "No level-one heading was found.", status: levelOne.length ? "observed" : "not_found", source_url: sourceUrl, retrieved_at: retrievedAt },
    { id: "contact_path", claim: hasContact ? "A contact, booking, demo or email path is visible in page links." : "No obvious contact, booking, demo or email link was found in the retrieved page.", status: hasContact ? "observed" : "not_found", source_url: sourceUrl, retrieved_at: retrievedAt },
    { id: "call_to_action", claim: hasAction ? "At least one action-oriented link is visible." : "No obvious action-oriented link was found in the retrieved page.", status: hasAction ? "observed" : "not_found", source_url: sourceUrl, retrieved_at: retrievedAt }
  ];
  const recommendations = [];
  if (!title) recommendations.push({ priority: "high", title: "Add a descriptive page title", reason: "The retrieved page has no title to identify it in search results or browser tabs.", source_url: sourceUrl });
  if (!levelOne.length) recommendations.push({ priority: "high", title: "Add one clear primary heading", reason: "The retrieved HTML has no level-one heading to communicate the page purpose.", source_url: sourceUrl });
  if (!hasContact && !hasAction) recommendations.push({ priority: "high", title: "Make the next step visible", reason: "No obvious contact or action link was found in the retrieved page.", source_url: sourceUrl });
  if (!description) recommendations.push({ priority: "medium", title: "Write a concise search description", reason: "The retrieved page has no meta description.", source_url: sourceUrl });
  if (!recommendations.length) recommendations.push({ priority: "low", title: "Validate the page with customer evidence", reason: "The basic title, heading and action checks passed; this automated scan does not assess conversion performance or accessibility.", source_url: sourceUrl });
  return {
    business_information: { page_title: title, meta_description: description, headings, content_excerpts: excerpts, visible_links: links },
    observations, recommendations,
    unresolved_questions: ["What customer segment and buying task should this page serve?", "Do visitors understand the offer and trust it enough to act?", "How does this page perform on mobile and with real customers?"],
    limitations: ["This rules-based scan retrieves one public HTML page.", "It does not run JavaScript, inspect private pages, measure traffic or verify business claims against independent sources.", "Recommendations are heuristics and need review against customer evidence."],
    verification_status: "source_linked_structural_observations_not_independently_verified"
  };
}

async function boundedHtml(response) {
  if (!response.ok) return { error: `The website returned HTTP ${response.status}.` };
  if (!(response.headers.get("content-type") || "").toLowerCase().includes("text/html")) return { error: "The URL did not return an HTML page." };
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) return { error: "The page is larger than the 350 KB scan limit." };
  if (!response.body) return { error: "The page did not return readable content." };
  const reader = response.body.getReader(); const chunks = []; let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { await reader.cancel(); return { error: "The page is larger than the 350 KB scan limit." }; }
      chunks.push(value);
    }
  } catch { return { error: "The page could not be read completely." }; }
  const all = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
  return { html: new TextDecoder("utf-8", { fatal: false }).decode(all) };
}

async function retrieve(input, fetcher) {
  let url = publicPageUrl(input);
  if (!url) return { error: "Use a public HTTPS URL without credentials or a custom port." };
  const initialHost = url.hostname;
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      let response;
      try { response = await fetcher(url.href, { method: "GET", redirect: "manual", signal: controller.signal, headers: { accept: "text/html,application/xhtml+xml;q=0.9" } }); }
      catch { return { error: "The website could not be reached before the 12 second scan limit." }; }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || redirects === 3) return { error: "The website redirected too many times or returned an invalid redirect." };
        const next = publicPageUrl(new URL(location, url).href);
        if (!next || next.hostname !== initialHost) return { error: "The website redirected to a different host. Cross-host redirects are blocked." };
        url = next; continue;
      }
      const page = await boundedHtml(response);
      return page.error ? page : { url: url.href, html: page.html };
    }
    return { error: "The website redirected too many times." };
  } finally { clearTimeout(timer); }
}

async function increment(db, bucket, windowMs) {
  const stamp = Date.now(); const windowStart = stamp - windowMs;
  await db.prepare("INSERT INTO website_intelligence_limits(bucket_hash,window_started_at,request_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(bucket_hash) DO UPDATE SET request_count=CASE WHEN window_started_at<=? THEN 1 ELSE request_count+1 END,window_started_at=CASE WHEN window_started_at<=? THEN ? ELSE window_started_at END,updated_at=excluded.updated_at")
    .bind(bucket, stamp, now(), windowStart, windowStart, stamp).run();
  return Number((await db.prepare("SELECT request_count FROM website_intelligence_limits WHERE bucket_hash=?").bind(bucket).first())?.request_count || 0);
}

async function sessionFor(request, db) {
  const token = (request.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{40,64})$/)?.[1];
  if (!token) return null;
  const digest = await hash(token);
  return db.prepare("SELECT id FROM guest_intelligence_sessions WHERE token_hash=? AND status='active' AND expires_at>?").bind(digest, now()).first();
}

async function create(request, env, db) {
  const raw = await request.text();
  if (raw.length > 4000) return jsonResult({ error: "Request too large." }, 413);
  let body; try { body = JSON.parse(raw); } catch { return jsonResult({ error: "Invalid JSON." }, 400); }
  const url = publicPageUrl(String(body.url || ""));
  if (!url) return jsonResult({ error: "Use a public HTTPS URL without credentials or a custom port." }, 400);
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip) return jsonResult({ error: "Guest session protection is unavailable. No scan was started." }, 503);
  const limiter = await hash(`${env.GUEST_SESSION_SECRET || "nodus-website-intelligence-v1"}:${ip}`);
  if (await increment(db, limiter, 60 * 60 * 1000) > 3) return jsonResult({ error: "Website scan limit reached for this hour. Try again later." }, 429);
  const global = await hash(`${env.GUEST_SESSION_SECRET || "nodus-website-intelligence-v1"}:all`);
  if (await increment(db, global, 24 * 60 * 60 * 1000) > 120) return jsonResult({ error: "Today's public website scan allowance has been reached. Try again tomorrow." }, 429);
  const fetched = await retrieve(url.href, env.FETCH || fetch);
  if (fetched.error) return jsonResult({ error: fetched.error }, 502);
  const createdAt = now(), expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  const sessionId = id(), assetId = id();
  const bytes = crypto.getRandomValues(new Uint8Array(32)); const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const asset = { type: "website_intelligence", source_url: fetched.url, retrieved_at: createdAt, ...extract(fetched.html, fetched.url, createdAt), corrections: [], refreshes: [] };
  const versions = [{ version: 1, retrieved_at: createdAt, source_url: fetched.url }];
  const ipHash = await hash(`${env.GUEST_SESSION_SECRET || "nodus-guest-session-v1"}:${ip}`);
  try {
    await db.prepare("DELETE FROM guest_intelligence_sessions WHERE expires_at<=? OR status<>'active'").bind(createdAt).run();
    await db.batch([
      db.prepare("INSERT INTO guest_intelligence_sessions(id,token_hash,ip_hash,status,created_at,last_seen_at,expires_at) VALUES(?,?,?,'active',?,?,?)").bind(sessionId, await hash(token), ipHash, createdAt, createdAt, expiresAt),
      db.prepare("INSERT INTO guest_website_assets(id,guest_session_id,source_url,asset_json,versions_json,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,?,?)").bind(assetId, sessionId, fetched.url, JSON.stringify(asset), JSON.stringify(versions), createdAt, createdAt, expiresAt)
    ]);
  } catch { return jsonResult({ error: "The page was retrieved but the operational asset could not be saved. No saved result is being claimed." }, 503); }
  return jsonResult({ ok: true, session_token: token, asset: { ...asset, id: assetId, version: 1, versions, created_at: createdAt, updated_at: createdAt, expires_at: expiresAt } }, 201);
}

function readAsset(row) {
  if (!row) return null;
  try { const versions = JSON.parse(row.versions_json); return { ...JSON.parse(row.asset_json), id: row.id, version: versions.length || 1, versions, created_at: row.created_at, updated_at: row.updated_at, expires_at: row.expires_at }; }
  catch { return null; }
}

async function get(request, db) {
  const session = await sessionFor(request, db); if (!session) return jsonResult({ error: "Guest session is invalid or expired." }, 401);
  const id = new URL(request.url).searchParams.get("asset_id"); if (!id) return jsonResult({ error: "Asset id is required." }, 400);
  const row = await db.prepare("SELECT * FROM guest_website_assets WHERE id=? AND guest_session_id=? AND expires_at>?").bind(id, session.id, now()).first();
  const asset = readAsset(row); return asset ? jsonResult({ ok: true, asset }) : jsonResult({ error: "Website asset was not found in this guest session." }, 404);
}

async function revoke(request, db) {
  const session = await sessionFor(request, db);
  if (!session) return jsonResult({ error: "Guest session is invalid or expired." }, 401);
  await db.prepare("DELETE FROM guest_intelligence_sessions WHERE id=? AND status='active'").bind(session.id).run();
  return jsonResult({ ok: true });
}

async function patch(request, env, db) {
  const session = await sessionFor(request, db); if (!session) return jsonResult({ error: "Guest session is invalid or expired." }, 401);
  let body; try { body = await request.json(); } catch { return jsonResult({ error: "Invalid JSON." }, 400); }
  const row = await db.prepare("SELECT * FROM guest_website_assets WHERE id=? AND guest_session_id=? AND expires_at>?").bind(String(body.asset_id || "").slice(0, 80), session.id, now()).first();
  const current = readAsset(row); if (!current) return jsonResult({ error: "Website asset was not found in this guest session." }, 404);
  if (Number(body.version) !== current.version) return jsonResult({ error: "Asset changed since it was opened. Reload before updating." }, 409);
  const at = now(); let next = { ...current };
  if (body.action === "correct") {
    const correction = String(body.correction || "").trim().slice(0, 1200);
    if (correction.length < 4) return jsonResult({ error: "Enter a correction of at least 4 characters." }, 400);
    next.corrections = [...current.corrections, { id: id(), recorded_at: at, original_claim: String(body.original_claim || "").slice(0, 500), correction, source_url: current.source_url, status: "user_reported_unverified" }];
  } else if (body.action === "refresh") {
    const refreshBucket = await hash(`${env.GUEST_SESSION_SECRET || "nodus-website-intelligence-v1"}:refresh:${session.id}`);
    if (await increment(db, refreshBucket, 60 * 60 * 1000) > 10) return jsonResult({ error: "This asset has reached its refresh limit for the hour." }, 429);
    const fetched = await retrieve(current.source_url, env.FETCH || fetch); if (fetched.error) return jsonResult({ error: fetched.error }, 502);
    const fresh = extract(fetched.html, fetched.url, at);
    next = { ...current, source_url: fetched.url, retrieved_at: at, ...fresh, refreshes: [...current.refreshes, { checked_at: at, previous_observations: current.observations, next_observations: fresh.observations }] };
  } else return jsonResult({ error: "Choose a supported asset action." }, 400);
  const version = current.version + 1;
  const versions = [...current.versions, { version, retrieved_at: next.retrieved_at, updated_at: at, action: body.action, source_url: next.source_url }];
  for (const key of ["id", "version", "versions", "created_at", "updated_at", "expires_at"]) delete next[key];
  const changed = await db.prepare("UPDATE guest_website_assets SET source_url=?,asset_json=?,versions_json=?,updated_at=? WHERE id=? AND guest_session_id=? AND updated_at=? AND expires_at>?")
    .bind(next.source_url, JSON.stringify(next), JSON.stringify(versions), at, row.id, session.id, row.updated_at, at).run();
  if (!changed.meta?.changes) return jsonResult({ error: "Asset changed concurrently. Reload before retrying." }, 409);
  const saved = readAsset(await db.prepare("SELECT * FROM guest_website_assets WHERE id=? AND guest_session_id=?").bind(row.id, session.id).first());
  return jsonResult({ ok: true, asset: saved });
}

export async function onRequest({ request, env }) {
  if (!["GET", "POST", "PATCH", "DELETE"].includes(request.method)) return jsonResult({ error: "Method not allowed." }, 405);
  const url = new URL(request.url); const origin = request.headers.get("origin");
  if (origin) { try { if (new URL(origin).origin !== url.origin) return jsonResult({ error: "Origin not allowed." }, 403); } catch { return jsonResult({ error: "Invalid origin." }, 403); } }
  const db = env.NODUS_DB; if (!db) return jsonResult({ error: "Website Intelligence is temporarily unavailable." }, 503);
  try {
    await db.prepare("DELETE FROM guest_intelligence_sessions WHERE expires_at<=? OR status<>'active'").bind(now()).run();
    await db.prepare("DELETE FROM website_intelligence_limits WHERE updated_at<?").bind(new Date(Date.now()-48*60*60*1000).toISOString()).run();
    if (request.method === "GET") return await get(request, db);
    if (request.method === "PATCH") return await patch(request, env, db);
    if (request.method === "DELETE") return await revoke(request, db);
    return await create(request, env, db);
  } catch (error) {
    console.error("Website Intelligence failed safely", String(error?.message || error).slice(0, 160));
    return jsonResult({ error: "Website Intelligence failed safely. No successful result is being claimed." }, 503);
  }
}
