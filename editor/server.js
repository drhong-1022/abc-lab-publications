#!/usr/bin/env node
/**
 * ABC LAB — Local Publications & Media Editor Server
 * Zero external dependencies (built-in Node.js modules only).
 * Binds to 127.0.0.1 only for safety.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const DOCS_DIR = path.join(ROOT, "docs");
const IMG_DIR = path.join(DOCS_DIR, "img");
const PUBS_PATH = path.join(DATA_DIR, "publications.json");
const MEDIA_PATH = path.join(DATA_DIR, "media.json");
const METRICS_PATH = path.join(DATA_DIR, "journal_metrics.json");
const PUBS_HTML_PATH = path.join(DOCS_DIR, "index.html");
const MEDIA_HTML_PATH = path.join(DOCS_DIR, "media.html");
const EDITOR_HTML_PATH = path.join(__dirname, "index.html");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 4321);

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function normalizeDoi(d) {
  return String(d || "")
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\/doi\.org\//, "");
}

function boldPi(authorsEscaped) {
  return authorsEscaped
    .replace(/\b(TH Hong|T Hong|Tae Hwa Hong)\b/g, "<strong>$1</strong>")
    .replace(/[†‡]/g, '<sup class="author-mark">†</sup>')
    .replace(/\*/g, '<sup class="author-mark">*</sup>');
}

function renderPublicationsHtml(pubs, metrics) {
  const visible = pubs.filter((p) => !p.hidden);
  const metricsLc = {};
  for (const [k, v] of Object.entries(metrics || {})) {
    metricsLc[k.toLowerCase()] = v;
  }

  const grouped = new Map();
  for (const p of visible) {
    const y = Number(p.year) || 2026;
    if (!grouped.has(y)) grouped.set(y, []);
    grouped.get(y).push(p);
  }

  const years = Array.from(grouped.keys()).sort((a, b) => b - a);
  const sections = [];
  let idx = visible.length;

  for (const y of years) {
    const itemsHtml = [];
    for (const p of grouped.get(y)) {
      const jname = String(p.journal || "").trim();
      const m = metricsLc[jname.toLowerCase()] || {};
      const ifVal = m.if || "";
      const jcrVal = m.jcr || "";
      let badge = "";
      if (ifVal || jcrVal) {
        const parts = [];
        if (ifVal) parts.push(`IF: ${escapeHtml(ifVal)}`);
        if (jcrVal) parts.push(escapeHtml(jcrVal));
        const badgeCls = jcrVal.includes("Q1") ? "badge badge-q1" : "badge";
        badge = ` <span class="${badgeCls}">${parts.join(" | ")}</span>`;
      }
      const vp = p.volume_pages ? `, ${escapeHtml(p.volume_pages)}` : "";
      let doiLink = "";
      if (p.doi) {
        const doiUrl = `https://doi.org/${escapeHtml(normalizeDoi(p.doi))}`;
        doiLink = ` <a class="doi-link" href="${doiUrl}" target="_blank" rel="noopener">DOI ↗</a>`;
      }
      const authorsFmt = boldPi(escapeHtml(p.authors || ""));
      itemsHtml.push(
        `<div class="pub-item">` +
          `<div class="pub-title">[${idx}] ${escapeHtml(p.title || "")}</div>` +
          `<div class="pub-authors">${authorsFmt}</div>` +
          `<div class="pub-venue"><strong><em>${escapeHtml(jname)}</em></strong>${vp} (${y})${badge}${doiLink}</div>` +
          `</div>`
      );
      idx -= 1;
    }
    sections.push(`<h2 class="year-header">${y}</h2>\n${itemsHtml.join("\n")}`);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ABC LAB — Publications</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,700;0,900;1,400;1,700&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #111111;
      background: #ffffff;
      margin: 0;
      padding: 4px 2px 24px 2px;
      line-height: 1.6;
    }
    .year-header {
      font-size: 22px;
      font-weight: 900;
      color: #111111;
      border-bottom: 2px solid #111111;
      padding-bottom: 4px;
      margin: 26px 0 12px 0;
    }
    .pub-legend {
      font-size: 13px;
      color: #3f3f46;
      background: #f4f4f5;
      border-left: 3px solid #111111;
      padding: 7px 12px;
      margin: 4px 0 18px 0;
      font-weight: 500;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .edit-trigger {
      font-size: 12px;
      font-weight: 700;
      color: #71717a;
      background: transparent;
      border: 1px solid #d4d4d8;
      border-radius: 4px;
      padding: 2px 8px;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }
    .edit-trigger:hover {
      color: #111111;
      border-color: #111111;
      background: #ffffff;
    }
    .author-mark {
      font-size: 0.78em;
      font-weight: 700;
      line-height: 0;
      margin-left: 1px;
    }
    .year-header:first-child { margin-top: 4px; }
    .pub-item {
      padding: 10px 14px;
      margin-bottom: 10px;
      border-left: 3px solid #d4d4d8;
      background: #fafafa;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .pub-item:hover {
      border-left-color: #111111;
      background: #f4f4f5;
    }
    .pub-title {
      font-size: 15px;
      font-weight: 700;
      color: #111111;
      margin-bottom: 3px;
    }
    .pub-authors {
      font-size: 13.5px;
      color: #3f3f46;
      margin-bottom: 3px;
    }
    .pub-venue {
      font-size: 13.5px;
      color: #27272a;
    }
    .badge {
      display: inline-block;
      font-size: 11.5px;
      font-weight: 700;
      padding: 1px 8px;
      border-radius: 10px;
      margin-left: 6px;
      background: #f4f4f5;
      color: #18181b;
      border: 1px solid #d4d4d8;
    }
    .badge-q1 {
      background: #111111;
      color: #ffffff;
      border-color: #111111;
    }
    .doi-link {
      font-size: 12px;
      font-weight: 700;
      color: #111111;
      text-decoration: underline;
      margin-left: 8px;
    }
  </style>
</head>
<body>
<div class="pub-legend">
  <span><sup class="author-mark">†</sup> These authors contributed equally &nbsp;&nbsp;|&nbsp;&nbsp; <sup class="author-mark">*</sup> Corresponding author</span>
  <a class="edit-trigger" href="./admin.html#pubs" target="_blank" rel="noopener" title="Edit Publications">✎ Edit</a>
</div>
${sections.join("\n")}
</body>
</html>
`;
}

function renderMediaHtml(items) {
  const visible = items.filter((it) => !it.hidden);
  const grouped = new Map();
  for (const it of visible) {
    const y = Number(it.year) || 2026;
    if (!grouped.has(y)) grouped.set(y, []);
    grouped.get(y).push(it);
  }

  const years = Array.from(grouped.keys()).sort((a, b) => b - a);
  const sections = [];

  for (const y of years) {
    const cards = [];
    for (const it of grouped.get(y)) {
      const ddate = escapeHtml(it.display_date || String(y));
      const title = escapeHtml(it.title || "");
      const outlet = escapeHtml(it.outlet || "");
      const tag = String(it.tag || "").trim();
      const tagHtml = tag ? ` <span class="badge badge-dark">${escapeHtml(tag)}</span>` : "";

      const linkParts = [];
      let primaryUrl = "";
      for (const lk of it.links || []) {
        const u = String(lk.url || "").trim();
        const lbl = escapeHtml(String(lk.label || "Article").trim());
        if (u) {
          if (!primaryUrl) primaryUrl = u;
          linkParts.push(
            `<a class="article-link" href="${escapeHtml(u)}" target="_blank" rel="noopener">${lbl} ↗</a>`
          );
        }
      }
      const linksHtml = linkParts.join(" &nbsp;·&nbsp; ");

      const imgSrc = String(it.image || "").trim();
      let thumbHtml = "";
      if (imgSrc) {
        const imgTag =
          `<img src="${escapeHtml(imgSrc)}" alt="${title}" ` +
          `loading="lazy" referrerpolicy="no-referrer" ` +
          `onerror="this.closest('.media-thumb').style.display='none'">`;
        thumbHtml = primaryUrl
          ? `<div class="media-thumb"><a href="${escapeHtml(primaryUrl)}" target="_blank" rel="noopener">${imgTag}</a></div>`
          : `<div class="media-thumb">${imgTag}</div>`;
      }

      cards.push(
        `<div class="media-item">` +
          `${thumbHtml}` +
          `<div class="media-body">` +
          `<div class="media-meta"><span class="media-date">[${ddate}]</span> <span class="media-outlet">${outlet}</span>${tagHtml}</div>` +
          `<div class="media-title">${title}</div>` +
          `<div class="media-links">${linksHtml}</div>` +
          `</div>` +
          `</div>`
      );
    }
    sections.push(`<h2 class="year-header">${y}</h2>\n${cards.join("\n")}`);
  }

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ABC LAB — Media</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,700;0,900;1,400;1,700&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Roboto', -apple-system, BlinkMacSystemFont, 'Malgun Gothic', 'Segoe UI', sans-serif;
      color: #111111;
      background: #ffffff;
      margin: 0;
      padding: 4px 2px 24px 2px;
      line-height: 1.6;
    }
    .media-note {
      font-size: 13px;
      color: #3f3f46;
      background: #f4f4f5;
      border-left: 3px solid #111111;
      padding: 7px 12px;
      margin: 4px 0 18px 0;
      font-weight: 500;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .edit-trigger {
      font-size: 12px;
      font-weight: 700;
      color: #71717a;
      background: transparent;
      border: 1px solid #d4d4d8;
      border-radius: 4px;
      padding: 2px 8px;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }
    .edit-trigger:hover {
      color: #111111;
      border-color: #111111;
      background: #ffffff;
    }
    .year-header {
      font-size: 22px;
      font-weight: 900;
      color: #111111;
      border-bottom: 2px solid #111111;
      padding-bottom: 4px;
      margin: 26px 0 12px 0;
    }
    .year-header:first-of-type { margin-top: 6px; }
    .media-item {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      padding: 13px 15px;
      margin-bottom: 12px;
      border-left: 3px solid #d4d4d8;
      background: #fafafa;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .media-item:hover {
      border-left-color: #111111;
      background: #f4f4f5;
    }
    .media-thumb {
      flex: 0 0 220px;
      width: 220px;
      height: 136px;
      overflow: hidden;
      border-radius: 4px;
      border: 1px solid #e4e4e7;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 4px;
    }
    .media-thumb a {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    }
    .media-thumb img {
      max-width: 100%;
      max-height: 100%;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      transition: transform 0.2s ease;
    }
    .media-item:hover .media-thumb img { transform: scale(1.02); }
    .media-body { flex: 1 1 auto; min-width: 0; }
    .media-meta {
      font-size: 13px;
      color: #52525b;
      margin-bottom: 5px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .media-date { font-weight: 700; color: #111111; }
    .media-outlet { font-weight: 500; color: #3f3f46; }
    .badge {
      display: inline-block;
      font-size: 11.5px;
      font-weight: 700;
      padding: 1px 8px;
      border-radius: 10px;
      background: #f4f4f5;
      color: #18181b;
      border: 1px solid #d4d4d8;
    }
    .badge-dark {
      background: #111111;
      color: #ffffff;
      border-color: #111111;
    }
    .media-title {
      font-size: 15.5px;
      font-weight: 700;
      color: #111111;
      margin-bottom: 7px;
      line-height: 1.45;
    }
    .media-links { font-size: 13px; color: #27272a; }
    .article-link {
      font-size: 12.5px;
      font-weight: 700;
      color: #111111;
      text-decoration: underline;
    }
    @media (max-width: 600px) {
      .media-item { flex-direction: column; gap: 10px; }
      .media-thumb { flex: none; width: 100%; height: 180px; }
    }
  </style>
</head>
<body>
<div class="media-note">
  <span>Press coverage &amp; university news featuring ABC LAB — automatically synced daily with Google News.</span>
  <a class="edit-trigger" href="./admin.html#media" target="_blank" rel="noopener" title="Edit Media">✎ Edit</a>
</div>
${sections.join("\n")}
</body>
</html>
`;
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function sortByDateDesc(list) {
  return [...list].sort((a, b) => {
    const ya = Number(a.year || 0);
    const yb = Number(b.year || 0);
    if (yb !== ya) return yb - ya;
    return String(b.date || "").localeCompare(String(a.date || ""));
  });
}

function rebuildHtml() {
  const pubs = readJson(PUBS_PATH, []);
  const media = readJson(MEDIA_PATH, []);
  const metrics = readJson(METRICS_PATH, {});
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  fs.writeFileSync(PUBS_HTML_PATH, renderPublicationsHtml(pubs, metrics), "utf8");
  fs.writeFileSync(MEDIA_HTML_PATH, renderMediaHtml(media), "utf8");
}

function runGit(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function getGitStatus() {
  try {
    const status = runGit(["status", "--short"]);
    const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"]);
    const lastCommit = runGit(["log", "-1", "--format=%h %ci %s"]);
    return { ok: true, branch, dirty: Boolean(status), status, lastCommit };
  } catch (err) {
    return { ok: false, error: err.stderr || err.message };
  }
}

function readRequestBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("요청 크기가 너무 큽니다."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://${HOST}:${PORT}`);
    const pathname = decodeURIComponent(u.pathname);

    if (req.method === "GET" && pathname === "/") {
      const html = fs.readFileSync(EDITOR_HTML_PATH, "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && pathname === "/preview/publications") {
      rebuildHtml();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(fs.readFileSync(PUBS_HTML_PATH, "utf8"));
      return;
    }

    if (req.method === "GET" && pathname === "/preview/media") {
      rebuildHtml();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(fs.readFileSync(MEDIA_HTML_PATH, "utf8"));
      return;
    }

    if (req.method === "GET" && (pathname.startsWith("/preview/img/") || pathname.startsWith("/img/"))) {
      const rel = pathname.replace(/^\/preview/, "").replace(/^\/+/, "");
      const filePath = path.resolve(DOCS_DIR, rel);
      if (!filePath.startsWith(IMG_DIR) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    if (req.method === "GET" && pathname === "/api/data") {
      const publications = readJson(PUBS_PATH, []);
      const media = readJson(MEDIA_PATH, []);
      const metrics = readJson(METRICS_PATH, {});
      const git = getGitStatus();
      sendJson(res, 200, { publications, media, metrics, git });
      return;
    }

    if (req.method === "POST" && pathname === "/api/save/publications") {
      const body = JSON.parse(await readRequestBody(req));
      if (!Array.isArray(body.publications)) {
        sendJson(res, 400, { ok: false, error: "publications 배열이 필요합니다." });
        return;
      }
      const sorted = sortByDateDesc(body.publications);
      fs.writeFileSync(PUBS_PATH, JSON.stringify(sorted, null, 2) + "\n", "utf8");
      rebuildHtml();
      sendJson(res, 200, { ok: true, publications: sorted, git: getGitStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/save/media") {
      const body = JSON.parse(await readRequestBody(req));
      if (!Array.isArray(body.media)) {
        sendJson(res, 400, { ok: false, error: "media 배열이 필요합니다." });
        return;
      }
      const sorted = sortByDateDesc(body.media);
      fs.writeFileSync(MEDIA_PATH, JSON.stringify(sorted, null, 2) + "\n", "utf8");
      rebuildHtml();
      sendJson(res, 200, { ok: true, media: sorted, git: getGitStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/save/metrics") {
      const body = JSON.parse(await readRequestBody(req));
      if (!body.metrics || typeof body.metrics !== "object" || Array.isArray(body.metrics)) {
        sendJson(res, 400, { ok: false, error: "metrics 객체가 필요합니다." });
        return;
      }
      fs.writeFileSync(METRICS_PATH, JSON.stringify(body.metrics, null, 2) + "\n", "utf8");
      rebuildHtml();
      sendJson(res, 200, { ok: true, metrics: body.metrics, git: getGitStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/upload-image") {
      const body = JSON.parse(await readRequestBody(req));
      const { filename, dataUrl } = body;
      const m = String(dataUrl || "").match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!m) {
        sendJson(res, 400, { ok: false, error: "지원되는 이미지 파일(PNG/JPG/WEBP/GIF)이 아닙니다." });
        return;
      }
      const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
      const safeBase = String(filename || "media")
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 40) || "media";
      const outName = `${safeBase}_${Date.now().toString().slice(-6)}.${ext}`;
      fs.mkdirSync(IMG_DIR, { recursive: true });
      fs.writeFileSync(path.join(IMG_DIR, outName), Buffer.from(m[2], "base64"));
      sendJson(res, 200, { ok: true, path: `img/${outName}` });
      return;
    }

    if (req.method === "POST" && pathname === "/api/git/pull") {
      try {
        const out = runGit(["pull", "--rebase", "--autostash", "origin", "main"]);
        sendJson(res, 200, {
          ok: true,
          output: out || "이미 최신 상태입니다.",
          publications: readJson(PUBS_PATH, []),
          media: readJson(MEDIA_PATH, []),
          metrics: readJson(METRICS_PATH, {}),
          git: getGitStatus(),
        });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.stderr || err.message });
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/git/publish") {
      try {
        const body = JSON.parse((await readRequestBody(req)) || "{}");
        const message = String(body.message || "chore: update publications/media via local editor").trim();
        rebuildHtml();
        runGit(["add", "data/", "docs/", "scripts/"]);
        const staged = runGit(["diff", "--cached", "--name-only"]);
        let commitOut = "변경된 파일이 없습니다.";
        if (staged) {
          commitOut = runGit(["commit", "-m", message]);
        }
        runGit(["pull", "--rebase", "origin", "main"]);
        const pushOut = runGit(["push", "origin", "main"]);
        sendJson(res, 200, {
          ok: true,
          output: [commitOut, pushOut].filter(Boolean).join("\n") || "GitHub에 성공적으로 반영되었습니다.",
          git: getGitStatus(),
        });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.stderr || err.message });
      }
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log("==================================================");
  console.log("  ABC LAB 논문 & 보도자료 편집기 실행 중");
  console.log(`  브라우저 주소: http://${HOST}:${PORT}`);
  console.log("  (이 창을 닫으면 편집기 서버가 종료됩니다)");
  console.log("==================================================");
});
