// Builds the SmartCar4Activities guide into site/dist from the repo's Markdown.
//
//   cd site && npm ci && npm run build      # then open dist/index.html
//
// Every docs/*.md must appear in PAGES below, or the build fails: a new doc is
// never silently left off the site. Links and `code` mentions of a listed file
// become links to its page; links to anything else in the repo go to GitHub.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, normalize, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import { gfmHeadingId } from "marked-gfm-heading-id";

const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), ".."));
const OUT = join(ROOT, "site", "dist");
const REPO = "https://github.com/ricklon/smartcar4activities";
const HOME = "https://coachablerobots.org/";

const PAGES = [
  {
    group: "Start here",
    items: [
      { src: "wifi-control-ui/STUDENT_QUICKSTART.md", slug: "student", title: "Student quickstart",
        blurb: "The one-page handout: join the car's Wi-Fi, connect, drive safely." },
      { src: "docs/QUICKSTART.md", slug: "quickstart", title: "Classroom quickstart",
        blurb: "The instructor's checklist for class day, from installing Node.js to the first drive." },
    ],
  },
  {
    group: "Activity cards",
    items: [
      { src: "docs/STEM_ACTIVITY_CARDS.md", slug: "activities", title: "Classroom activities",
        blurb: "Teacher-ready cards for the dashboard's driving and sensor modes." },
      { src: "docs/STEM_ACTIVITY_CARDS_CROSS_PLATFORM.md", slug: "activities-cross-platform", title: "Mixed-platform activities",
        blurb: "Activities for a room using both the stock ELEGOO app and this dashboard." },
      { src: "docs/STEM_ACTIVITY_CARDS_IR_REMOTE.md", slug: "activities-ir-remote", title: "IR remote activities",
        blurb: "No network needed: activities with the car's infrared remote." },
    ],
  },
  {
    group: "When something goes wrong",
    items: [
      { src: "docs/ESP32_S3_TROUBLESHOOTING.md", slug: "troubleshooting", title: "Troubleshooting",
        blurb: "Wi-Fi, camera and control recovery steps." },
    ],
  },
  {
    group: "Instructors and builders",
    items: [
      { src: "docs/FLASH_MATRIX.md", slug: "flash-matrix", title: "Flash matrix",
        blurb: "Which firmware goes on which board, for each kit version." },
      { src: "docs/ARDUINO_CLI_GUIDE.md", slug: "arduino-cli", title: "Arduino CLI guide",
        blurb: "Compiling and uploading the firmware from the command line." },
      { src: "docs/FIRMWARE_COMPAT_CHECKLIST.md", slug: "firmware-checklist", title: "Firmware checklist",
        blurb: "What to check before calling a firmware build compatible." },
      { src: "docs/CAR_TEST_PLAN.md", slug: "test-plan", title: "Car test plan",
        blurb: "Bench and floor tests for a car before class." },
    ],
  },
  {
    group: "Reference",
    items: [
      { src: "docs/PROJECT_OVERVIEW.md", slug: "overview", title: "Project overview",
        blurb: "What this project adds to the stock car, and how the pieces connect." },
      { src: "docs/SYSTEM_PROTOCOL.md", slug: "protocol", title: "System protocol",
        blurb: "The car's control socket, commands and telemetry." },
      { src: "docs/IMU_TELEMETRY_PLAN.md", slug: "imu-telemetry", title: "IMU telemetry plan",
        blurb: "Design notes for motion-sensor telemetry." },
      { src: "docs/LICENSING.md", slug: "licensing", title: "Licensing",
        blurb: "Licences for this project and the ELEGOO code it includes." },
    ],
  },
];

const ALL = PAGES.flatMap((g) => g.items);
const BY_SRC = new Map(ALL.map((p) => [p.src, p]));

// Every doc must be listed.
const unlisted = readdirSync(join(ROOT, "docs"))
  .filter((f) => f.endsWith(".md"))
  .map((f) => `docs/${f}`)
  .filter((f) => !BY_SRC.has(f));
if (unlisted.length) {
  console.error(`Not on the site: ${unlisted.join(", ")}. Add them to PAGES in site/build.mjs.`);
  process.exit(1);
}

const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Where a repo path (relative to the file mentioning it, or to the repo root)
// lives on the site, or on GitHub when it isn't a page.
function resolve(href, fromSrc) {
  if (/^[a-z]+:|^#|^\/\//i.test(href)) return null;
  const [path, hash = ""] = href.split("#");
  const anchor = hash ? `#${hash}` : "";
  for (const cand of [posix.normalize(posix.join(posix.dirname(fromSrc), path)), posix.normalize(path)]) {
    const page = BY_SRC.get(cand);
    if (page) return `/${page.slug}/${anchor}`;
  }
  const inRepo = posix.normalize(posix.join(posix.dirname(fromSrc), path));
  if (inRepo.startsWith("..")) return null;
  return `${REPO}/blob/main/${inRepo}${anchor}`;
}

function render(src) {
  const md = new Marked(gfmHeadingId());
  md.use({
    walkTokens(token) {
      if (token.type === "link") {
        const to = resolve(token.href, src);
        if (to) token.href = to;
      }
      if (token.type === "codespan") {
        const raw = token.raw.replace(/^`+|`+$/g, "").trim();
        const page = BY_SRC.get(raw) ?? BY_SRC.get(posix.normalize(posix.join(posix.dirname(src), raw)));
        if (page) token.pageHref = `/${page.slug}/`;
      }
    },
    renderer: {
      codespan(token) {
        if (!token.pageHref) return false;
        return `<a href="${token.pageHref}"><code>${token.text}</code></a>`;
      },
    },
  });
  const text = readFileSync(join(ROOT, src), "utf8");
  const h1 = text.match(/^#\s+(.+)$/m);
  return { html: md.parse(text), heading: h1 ? h1[1].trim() : null };
}

const CSS = `
*,*::before,*::after{box-sizing:border-box}
:root{--bg:#0f1117;--panel:#1a1f2e;--line:#2d3748;--text:#e2e8f0;--muted:#94a3b8;--accent:#60a5fa;--code:#111827}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);line-height:1.6}
a{color:var(--accent)}
.top{display:flex;align-items:center;gap:1rem;padding:.8rem 1.25rem;border-bottom:1px solid var(--line);background:#0b0e14;position:sticky;top:0;z-index:2}
.top .brand{color:#fff;font-weight:700;text-decoration:none;font-size:1.05rem}
.top .home{margin-left:auto;color:var(--muted);font-size:.85rem;text-decoration:none}
.top .home:hover{color:var(--accent)}
.wrap{display:grid;grid-template-columns:250px minmax(0,1fr);max-width:1180px;margin:0 auto}
nav{padding:1.25rem 1rem;border-right:1px solid var(--line);font-size:.9rem;position:sticky;top:3.2rem;align-self:start;max-height:calc(100vh - 3.2rem);overflow:auto}
nav h4{margin:1.1rem 0 .35rem;font-size:.72rem;text-transform:uppercase;letter-spacing:.08em;color:#64748b}
nav h4:first-child{margin-top:0}
nav a{display:block;padding:.22rem .5rem;border-radius:5px;color:var(--text);text-decoration:none}
nav a:hover{background:var(--panel)}
nav a[aria-current]{background:#1e3a5f;color:#bfdbfe}
main{padding:1.5rem 2rem 3rem;min-width:0}
main h1{font-size:1.9rem;color:#fff;margin:.2rem 0 1rem;line-height:1.25}
main h2{font-size:1.35rem;color:#fff;margin:2rem 0 .6rem;padding-top:.6rem;border-top:1px solid var(--line)}
main h3{font-size:1.1rem;color:#fff;margin:1.5rem 0 .4rem}
main h4{color:#fff;margin:1.2rem 0 .3rem}
main p,main li{max-width:48rem}
code{background:var(--code);border:1px solid var(--line);border-radius:4px;padding:.05rem .3rem;font-size:.88em}
pre{background:var(--code);border:1px solid var(--line);border-radius:8px;padding:.85rem 1rem;overflow:auto}
pre code{background:none;border:0;padding:0}
table{border-collapse:collapse;margin:1rem 0;display:block;overflow:auto;font-size:.92rem}
th,td{border:1px solid var(--line);padding:.4rem .65rem;text-align:left;vertical-align:top}
th{background:var(--panel)}
blockquote{margin:1rem 0;padding:.5rem 1rem;border-left:3px solid var(--accent);background:var(--panel);border-radius:0 6px 6px 0}
.meta{margin-top:3rem;padding-top:1rem;border-top:1px solid var(--line);color:var(--muted);font-size:.85rem;display:flex;gap:1.5rem;flex-wrap:wrap}
.hero p{color:var(--muted);font-size:1.05rem;max-width:42rem}
.note{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:.8rem 1rem;margin:1.25rem 0;max-width:48rem}
.cards{display:grid;gap:.9rem;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));margin:.6rem 0 1.6rem}
.card{display:block;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:1rem 1.1rem;color:inherit;text-decoration:none}
.card:hover{border-color:var(--accent)}
.card strong{display:block;color:#fff;margin-bottom:.25rem}
.card span{color:var(--muted);font-size:.9rem}
.group{font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin:1.6rem 0 0;border:0;padding:0}
.top .toc{display:none;color:var(--muted);font-size:.85rem;text-decoration:none}
@media (max-width:820px){.wrap{grid-template-columns:1fr}main{order:1;padding:1.25rem 1rem 2.5rem}nav{order:2;position:static;max-height:none;border-right:0;border-top:1px solid var(--line)}.top .toc{display:inline;white-space:nowrap}.top .home{display:none}.top .brand{margin-right:auto}}
@media print{
  :root{--bg:#fff;--panel:#f3f4f6;--line:#d1d5db;--text:#111;--muted:#444;--accent:#1d4ed8;--code:#f3f4f6}
  .top,nav,.meta{display:none}.wrap{display:block}main{padding:0}
  main h1,main h2,main h3,main h4,.card strong{color:#000}
  h2,h3{break-after:avoid}pre,table,blockquote{break-inside:avoid}
}`;

function nav(current) {
  return PAGES.map(
    (g) =>
      `<h4>${esc(g.group)}</h4>` +
      g.items
        .map((p) => `<a href="/${p.slug}/"${p.slug === current ? ' aria-current="page"' : ""}>${esc(p.title)}</a>`)
        .join(""),
  ).join("");
}

function shell({ title, current, body, description }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="data:,">
<style>${CSS}</style>
</head>
<body>
<header class="top"><a class="brand" href="/">SmartCar4Activities</a>
<a class="toc" href="#guide">Contents ↓</a>
<a class="home" href="${HOME}">Coachable Robots ↗</a></header>
<div class="wrap">
<nav id="guide" aria-label="Guide">${nav(current)}</nav>
<main>
${body}
</main>
</div>
</body>
</html>
`;
}

function write(rel, html) {
  const file = join(OUT, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

rmSync(OUT, { recursive: true, force: true });

for (const page of ALL) {
  const { html } = render(page.src);
  const meta = `<div class="meta"><a href="${REPO}/blob/main/${page.src}">View or edit on GitHub</a>
<span>Source: <code>${esc(page.src)}</code></span></div>`;
  write(
    `${page.slug}/index.html`,
    shell({ title: `${page.title} · SmartCar4Activities`, current: page.slug, body: html + meta, description: page.blurb }),
  );
}

const groups = PAGES.map(
  (g) =>
    `<h2 class="group">${esc(g.group)}</h2><div class="cards">` +
    g.items
      .map((p) => `<a class="card" href="/${p.slug}/"><strong>${esc(p.title)}</strong><span>${esc(p.blurb)}</span></a>`)
      .join("") +
    "</div>",
).join("");

write(
  "index.html",
  shell({
    title: "SmartCar4Activities",
    current: "",
    description: "Classroom guide for driving the ELEGOO Smart Robot Car V4.0 from a browser: setup, activity cards and troubleshooting.",
    body: `<div class="hero">
<h1>SmartCar4Activities</h1>
<p>Drive an <a href="https://us.elegoo.com/products/elegoo-smart-robot-car-kit-v-4-0">ELEGOO Smart Robot Car V4.0</a>
from a browser with a live camera view, watch its sensors, and work through classroom activity cards.
Works with both the older ESP32-WROVER and the newer ESP32-S3 kits, and keeps the stock app and IR remote working.</p>
</div>
<div class="note"><strong>Before class:</strong> the dashboard runs on a laptop that joins the car's Wi-Fi, so it isn't
a website you open from here. Get it from <a href="${REPO}">GitHub</a> and follow the
<a href="/quickstart/">classroom quickstart</a>; students use the <a href="/student/">student quickstart</a>.</div>
${groups}
<div class="meta"><a href="${REPO}">Source on GitHub</a><span>Part of <a href="${HOME}">Coachable Robots</a></span></div>`,
  }),
);

write(
  "404.html",
  shell({
    title: "Not found · SmartCar4Activities",
    current: "",
    description: "Page not found.",
    body: `<h1>That page isn't here</h1><p>Try the <a href="/">guide's start page</a>.</p>`,
  }),
);

console.log(`Built ${ALL.length} pages into site/dist`);
