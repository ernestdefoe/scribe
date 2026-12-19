/**
 * Browser test: select text, open Text color (and Highlighter), pick a colour, then pick
 * again in a row, twice: a swatch, another swatch, then a hex code typed + Apply. Every
 * pick must land on the selected word (d/338, MissGamerz 2026-12-19: the pickers lost
 * the selection the way the other toolbar buttons did before 1.6.11).
 *
 * Runs a new DISCUSSION and a REPLY, each three ways:
 *   none   the page as it is;
 *   blur   a page script that collapses the selection whenever the editor blurs
 *          (the hex field has to take focus, so this is the hard case);
 *   steal  a page script that blurs the editor and collapses the selection on every
 *          mousedown in the toolbar or the colour row, before the click.
 * Each for both pickers, at 1280px and 390px.
 *
 *     SCRIBE_E2E_BASE=https://forum.test \
 *     SCRIBE_E2E_REMEMBER=<a flarum_remember token for a member who can start discussions and reply> \
 *     SCRIBE_E2E_DISCUSSION=12 \
 *     npx -y -p puppeteer node tests/e2e/color-pickers.mjs
 *
 * The open composer's text is replaced with "alpha bravo charlie"; nothing is saved.
 */

import puppeteer from "puppeteer";

const BASE = process.env.SCRIBE_E2E_BASE;
const REMEMBER = process.env.SCRIBE_E2E_REMEMBER;
const DISCUSSION = process.env.SCRIBE_E2E_DISCUSSION;
if (!BASE || !REMEMBER || !DISCUSSION) {
  console.error(
    "Set SCRIBE_E2E_BASE, SCRIBE_E2E_REMEMBER and SCRIBE_E2E_DISCUSSION.",
  );
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MARK = { color: "scribeColor", highlight: "highlight" };
// The swatch index picked, or a hex code typed into the field and applied.
const PICKS = [0, 4, "#2f9e44"];
const SWATCHES = [
  "#d83e3e",
  "#e8590c",
  "#f08c00",
  "#2f9e44",
  "#1971c2",
  "#6741d9",
  "#868e96",
];

async function centerOf(page, selector, index = 0) {
  return page.evaluate(
    (selector, index) => {
      const el = document.querySelectorAll(selector)[index];
      if (!el) return null;
      el.scrollIntoView({ block: "nearest", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    selector,
    index,
  );
}

async function run(browser, open, hostile, kind, width) {
  const phone = width < 500;
  const page = await browser.newPage();
  await page.setViewport({
    width,
    height: phone ? 844 : 900,
    isMobile: phone,
    hasTouch: phone,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { hostname } = new URL(BASE);
  await page.setCookie({
    name: "flarum_remember",
    value: REMEMBER,
    domain: hostname,
    path: "/",
    secure: BASE.startsWith("https"),
    httpOnly: true,
  });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("welcomeHidden", "true");
    // A cookie banner over the composer is not what is tested; hide it without answering it.
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        ".CookieBanner, #herd-ai-host { display: none !important; }";
      document.head.append(style);
    });
  });
  await page.goto(
    open === "reply" ? `${BASE}/d/${DISCUSSION}` : `${BASE}/all`,
    { waitUntil: "load" },
  );
  await page.waitForFunction(
    () => window.app && document.querySelector(".PostStream, .IndexPage"),
    { timeout: 90000 },
  );
  await sleep(1500);

  try {
    // A forum can leave the colour buttons off its toolbar (the Scribe settings); put them on for this page.
    await page.evaluate(() => {
      for (const key of ["scribeToolbar", "scribeToolbarPhone"]) {
        const saved = app.forum.attribute(key);
        if (Array.isArray(saved))
          app.forum.pushAttributes({
            [key]: [
              ...saved.filter((k) => k !== "color" && k !== "highlight"),
              "color",
              "highlight",
            ],
          });
      }
    });
    await page.evaluate(async (open) => {
      if (open === "reply") {
        const b =
          [...document.querySelectorAll("button")].find((x) =>
            /^Reply$/.test(x.textContent.trim()),
          ) || document.querySelector(".SplitDropdown-button");
        b.click();
      } else {
        document.querySelector(".IndexPage-newDiscussion").click();
      }
    }, open);
    await page.waitForSelector(".Composer .ProseMirror", { timeout: 30000 });
    // A new discussion opens the tag chooser first (Tags); it is not what is tested.
    await sleep(800);
    await page.evaluate(() => app.modal.close());
    // The composer slides up; measure the text only once it has stopped moving.
    await sleep(2500);

    await page.evaluate(() =>
      document
        .querySelector(".Composer .ProseMirror")
        .editor.commands.setContent("<p>alpha bravo charlie</p>"),
    );
    await sleep(300);
    const word = await page.evaluate(() => {
      const pm = document.querySelector(".Composer .ProseMirror");
      pm.scrollIntoView({ block: "center" });
      const walker = document.createTreeWalker(pm, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const i = t.data.indexOf("bravo");
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(t, i);
        r.setEnd(t, i + 5);
        const b = r.getBoundingClientRect();
        return { x1: b.left + 1, x2: b.right - 1, y: b.y + b.height / 2 };
      }
      return null;
    });
    // A real drag across "bravo".
    await page.mouse.move(word.x1, word.y);
    await page.mouse.down();
    await page.mouse.move((word.x1 + word.x2) / 2, word.y, { steps: 4 });
    await page.mouse.move(word.x2, word.y, { steps: 4 });
    await page.mouse.up();
    await sleep(300);
    const selected = await page.evaluate(() => {
      const ed = document.querySelector(".Composer .ProseMirror").editor;
      return ed.state.doc.textBetween(
        ed.state.selection.from,
        ed.state.selection.to,
      );
    });
    if (selected !== "bravo") {
      if (process.env.SCRIBE_E2E_SHOTS)
        await page.screenshot({
          path: `${process.env.SCRIBE_E2E_SHOTS}/color-noselect-${open}-${width}.png`,
        });
      throw new Error(`could not select the word (got "${selected}")`);
    }

    await page.evaluate((hostile) => {
      const pm = document.querySelector(".Composer .ProseMirror");
      const ed = pm.editor;
      const collapse = () =>
        ed.commands.setTextSelection(ed.state.selection.to);
      if (hostile === "blur") pm.addEventListener("blur", collapse);
      if (hostile === "steal") {
        document.addEventListener(
          "mousedown",
          (e) => {
            if (
              e.target.closest?.(".Scribe-toolbarButton, .Scribe-prompt--color")
            ) {
              pm.blur();
              collapse();
            }
          },
          true,
        );
      }
    }, hostile);

    for (const [n, pick] of PICKS.entries()) {
      const button = await centerOf(
        page,
        `.Scribe-toolbarButton[data-key="${kind}"]`,
      );
      if (!button) throw new Error(`no ${kind} button`);
      await page.mouse.click(button.x, button.y);
      await page.waitForSelector(".Scribe-prompt--color", { timeout: 5000 });
      await sleep(200);
      let want;
      if (typeof pick === "number") {
        want = SWATCHES[pick];
        const swatch = await centerOf(
          page,
          ".Scribe-prompt--color .Scribe-swatch",
          pick,
        );
        await page.mouse.click(swatch.x, swatch.y);
      } else {
        want = pick;
        const field = await centerOf(
          page,
          ".Scribe-prompt--color .Scribe-promptHex",
        );
        await page.mouse.click(field.x, field.y);
        await page.keyboard.type(pick);
        await sleep(150);
        const apply = await centerOf(
          page,
          ".Scribe-prompt--color .Scribe-promptApply",
        );
        await page.mouse.click(apply.x, apply.y);
      }
      await sleep(500);
      const got = await page.evaluate((mark) => {
        const ed = document.querySelector(".Composer .ProseMirror").editor;
        // "bravo" is positions 7-11 of "alpha bravo charlie".
        const colours = [7, 8, 9, 10, 11].map(
          (p) =>
            ed.state.doc.nodeAt(p)?.marks.find((x) => x.type.name === mark)
              ?.attrs.color ?? null,
        );
        const outside = [];
        ed.state.doc.descendants((node, pos) => {
          if (
            node.isText &&
            node.marks.some((x) => x.type.name === mark) &&
            (pos < 7 || pos + node.text.length > 12)
          )
            outside.push(node.text);
        });
        return { colours, outside, html: ed.getHTML() };
      }, MARK[kind]);
      if (
        got.colours.length !== 5 ||
        got.colours.some((c) => c?.toLowerCase() !== want)
      ) {
        return {
          ok: false,
          why: `pick ${n + 1} (${want}) did not land on "bravo": ${got.html}`,
        };
      }
      if (got.outside.length)
        return {
          ok: false,
          why: `pick ${n + 1} coloured other text: ${got.html}`,
        };
    }
    if (errors.length)
      return { ok: false, why: `page errors: ${errors.join(" | ")}` };
    return { ok: true, why: "" };
  } catch (e) {
    return { ok: false, why: e.message };
  } finally {
    await page.close();
  }
}

const browser = await puppeteer.launch({ headless: "new" });
let failed = 0;
for (const width of [1280, 390]) {
  for (const open of ["discussion", "reply"]) {
    for (const hostile of ["none", "blur", "steal"]) {
      for (const kind of ["color", "highlight"]) {
        const r = await run(browser, open, hostile, kind, width);
        if (!r.ok) failed++;
        console.log(
          `${r.ok ? "ok  " : "FAIL"} ${String(width).padStart(4)}px ${open.padEnd(10)} ${hostile.padEnd(5)} ${kind.padEnd(9)} ${r.why}`,
        );
      }
    }
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passing");
process.exit(failed ? 1 : 0);
