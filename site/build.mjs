// Builds the SmartCar4Activities guide into site/dist from the repo's Markdown.
//
//   cd site && npm ci && npm run build      # then open dist/index.html
//
// Every docs/*.md must appear in PAGES below, or the build fails: a new doc is
// never silently left off the site. Links and `code` mentions of a listed file
// become links to its page; links to anything else in the repo go to GitHub.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, cpSync } from "node:fs";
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
      { src: "docs/PRE_SESSION_SETUP.md", slug: "pre-session-setup", title: "Pre-session setup",
        blurb: "The night-before checklist: flash, check the version, sticker and verify every car."},
      { src: "docs/FLASH_MATRIX.md", slug: "flash-matrix", title: "Flash matrix",
        blurb: "Which firmware goes on which board, for each kit version." },
      { src: "docs/POWER_AND_PROGRAMMING.md", slug: "power-and-programming", title: "Power, wiring and programming",
        blurb: "How the UNO and ESP32 share a serial link, and how to flash each without the other getting in the way." },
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
/* Guide layout on the Coachable Robots brand kit (brand/cr.css): colours are --cr-* tokens. */
html{scroll-padding-top:5.5rem}
.cr-top .cr-logo small{font-weight:500;color:var(--cr-mute);margin-left:.45rem}
.cr-top .toc{display:none}
.wrap{display:grid;grid-template-columns:260px minmax(0,1fr);gap:0 2rem;max-width:1180px;margin:0 auto;padding:0 max(4vw,16px)}
.wrap>nav{padding:1.5rem 0;font-size:15px;position:sticky;top:5.2rem;align-self:start;max-height:calc(100vh - 5.2rem);overflow:auto}
.wrap>nav h4{margin:1.2rem 0 .4rem;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--cr-mute)}
.wrap>nav h4:first-child{margin-top:0}
.wrap>nav a{display:block;padding:.3rem .6rem;border-radius:10px;border:2px solid transparent;color:var(--cr-ink);text-decoration:none;font-weight:500}
.wrap>nav a:hover{background:var(--cr-panel);border-color:var(--cr-line)}
.wrap>nav a[aria-current]{background:var(--cr-red);color:var(--cr-red-ink);border-color:var(--cr-line);font-weight:700}
main{padding:1.75rem 0 3rem;min-width:0}
main>h1{margin:.2rem 0 1rem;font-size:clamp(30px,4vw,44px)}
main h2{font-size:clamp(22px,2.6vw,28px);margin:2.2rem 0 .7rem;padding-top:.9rem;border-top:3px solid var(--cr-line)}
main h3{font-size:19px;margin:1.6rem 0 .45rem}
main h4{margin:1.2rem 0 .3rem;font-size:16px}
main p,main li{max-width:48rem}
main p,main ul,main ol{margin-block:.6rem}
:not(pre)>code{color:inherit}
pre{background:var(--cr-console-bg);color:var(--cr-console-ink);border:3px solid var(--cr-line);border-radius:var(--cr-radius-sm);padding:.85rem 1rem;overflow:auto;font-size:13px;line-height:1.6}
pre code{background:none;border:0;padding:0;font-size:inherit}
table{border-collapse:collapse;margin:1rem 0;display:block;overflow:auto;font-size:14px;border:3px solid var(--cr-line);border-radius:var(--cr-radius-sm);max-width:max-content}
th,td{border-bottom:2px solid color-mix(in srgb,var(--cr-line) 25%,transparent);padding:.45rem .7rem;text-align:left;vertical-align:top}
th{background:var(--cr-deep);font-weight:600}
tbody tr:last-child td{border-bottom:0}
td{background:var(--cr-panel)}
blockquote{margin:1rem 0;padding:.7rem 1rem;border:3px solid var(--cr-line);border-left:12px solid var(--cr-key);background:var(--cr-panel);border-radius:var(--cr-radius-sm);max-width:48rem}
blockquote p{margin:.2rem 0}
hr{border:0;border-top:3px solid var(--cr-line);margin:2rem 0}
.meta{margin-top:3rem;padding-top:1rem;border-top:3px solid var(--cr-line);color:var(--cr-mute);font-size:14px;display:flex;gap:1.5rem;flex-wrap:wrap}
.hero{margin-bottom:1.25rem}
.hero p{color:var(--cr-mute);font-size:17px;max-width:62ch}
.note{background:var(--cr-panel);border:3px solid var(--cr-line);border-left:12px solid var(--cr-key);border-radius:var(--cr-radius);padding:.9rem 1.1rem;margin:1.25rem 0;max-width:48rem}
.cards{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));margin:.7rem 0 1.8rem}
.card{display:block;background:var(--cr-panel);border:var(--cr-edge);border-radius:var(--cr-radius);padding:1rem 1.15rem;color:inherit;text-decoration:none;box-shadow:0 10px 30px var(--cr-shadow)}
.card:hover{background:var(--cr-soft)}
.card strong{display:block;font-size:17px;margin-bottom:.25rem}
.card span{color:var(--cr-mute);font-size:15px}
.card:hover span{color:var(--cr-ink)}
main h2.group{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--cr-mute);margin:1.8rem 0 0;border:0;padding:0}
.cr-foot{margin-top:1rem}
.cr-foot .cr-row{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;justify-content:space-between;padding:1.1rem max(4vw,16px);font-size:14px;color:var(--cr-mute);background:var(--cr-deep)}
.cr-foot nav{display:flex;flex-wrap:wrap;gap:.3rem 1.2rem;font-weight:600}
@media (max-width:820px){.wrap{grid-template-columns:minmax(0,1fr)}main{order:1;padding-top:1.25rem}.wrap>nav{order:2;position:static;max-height:none;border-top:3px solid var(--cr-line)}.cr-top .toc{display:inline;white-space:nowrap}.cr-top .home{display:none}.cr-top .cr-logo small{display:none}}
@media print{.wrap>nav,.meta,.cr-foot{display:none}.wrap{display:block;padding:0}main{padding:0}pre{background:#f3eee4;color:#1f1812}h2,h3{break-after:avoid}pre,table,blockquote{break-inside:avoid}}`;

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
<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/brand/cr.css">
<script src="/brand/theme.js" defer></script>
<style>${CSS}</style>
</head>
<body>
<header class="cr-top"><div class="cr-wrap">
<a class="cr-logo" href="/"><i aria-hidden="true"></i><span>SmartCar4Activities<small>Coachable Robots</small></span></a>
<nav aria-label="Site"><a class="toc" href="#guide">Contents</a><a class="home" href="${HOME}">Coachable Robots</a><a href="${REPO}">GitHub</a></nav>
<button class="cr-mode" id="cr-mode" type="button">Night</button>
</div><div class="cr-stripe"></div></header>
<div class="wrap">
<nav id="guide" aria-label="Guide">${nav(current)}</nav>
<main>
${body}
</main>
</div>
<footer class="cr-foot"><div class="cr-stripe"></div><div class="cr-row"><span>SmartCar4Activities is part of <a href="${HOME}">Coachable Robots</a>.</span>
<nav aria-label="Elsewhere"><a href="https://coglet.coachablerobots.org/">Coglet</a><a href="https://admin.coachablerobots.org/">Hub dashboard</a><a href="${REPO}">GitHub</a></nav></div></footer>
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
// The Coachable Robots brand kit (a copy of coachablerobots.org/brand; update it there first).
cpSync(join(ROOT, "site", "brand"), join(OUT, "brand"), { recursive: true });
cpSync(join(ROOT, "site", "robots.txt"), join(OUT, "robots.txt"));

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
