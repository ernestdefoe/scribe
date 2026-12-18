/**
 * Browser test: select text in the composer and click Bold; the selection must survive
 * the click and the word must be bolded (a forum running Cascade, MissGamerz 2026-12-18).
 *
 * Runs EDIT (an existing post) and REPLY, each three ways:
 *   none   the page as it is;
 *   blur   a page script that collapses the selection whenever the editor blurs;
 *   steal  a page script that blurs the editor and collapses the selection on a
 *          toolbar mousedown, before the button's click.
 * Plus "collapse": the member clicks into the text first, so Bold must NOT re-bold
 * the old word. Each at 1280px and 390px.
 *
 *     SCRIBE_E2E_BASE=https://forum.test \
 *     SCRIBE_E2E_REMEMBER=<a flarum_remember token for a member who can edit a post there> \
 *     SCRIBE_E2E_DISCUSSION=12 \
 *     npx -y -p puppeteer node tests/e2e/toolbar-selection.mjs
 *
 * The open composer's text is replaced with "alpha bravo charlie"; nothing is saved.
 */

import puppeteer from 'puppeteer';

const BASE = process.env.SCRIBE_E2E_BASE;
const REMEMBER = process.env.SCRIBE_E2E_REMEMBER;
const DISCUSSION = process.env.SCRIBE_E2E_DISCUSSION;
if (!BASE || !REMEMBER || !DISCUSSION) {
  console.error('Set SCRIBE_E2E_BASE, SCRIBE_E2E_REMEMBER and SCRIBE_E2E_DISCUSSION.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CASES = [
  ['edit', 'none'],
  ['edit', 'blur'],
  ['edit', 'steal'],
  ['edit', 'collapse'],
  ['reply', 'none'],
  ['reply', 'steal'],
];

async function run(browser, open, hostile, width) {
  const phone = width < 500;
  const page = await browser.newPage();
  await page.setViewport({ width, height: phone ? 844 : 900, isMobile: phone, hasTouch: phone });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { hostname } = new URL(BASE);
  await page.setCookie({ name: 'flarum_remember', value: REMEMBER, domain: hostname, path: '/', secure: BASE.startsWith('https'), httpOnly: true });
  await page.evaluateOnNewDocument(() => localStorage.setItem('welcomeHidden', 'true'));
  await page.goto(`${BASE}/d/${DISCUSSION}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.app && document.querySelector('.PostStream'), { timeout: 90000 });
  await sleep(1500);

  try {
    const opened = await page.evaluate(async (open) => {
      if (open === 'reply') {
        const b = [...document.querySelectorAll('button')].find((x) => /^Reply$/.test(x.textContent.trim())) || document.querySelector('.SplitDropdown-button');
        b.click();
        return true;
      }
      const post = app.store.all('posts').find((p) => p.contentType() === 'comment' && p.canEdit() && p.discussion()?.id() === app.current.get('discussion')?.id());
      if (!post) return false;
      await flarum.reg.get('core', 'forum/utils/PostControls').editAction.call(post);
      return true;
    }, open);
    if (!opened) throw new Error('no post this member can edit in that discussion');
    await page.waitForSelector('.Composer .ProseMirror', { timeout: 30000 });
    await sleep(1500);

    await page.evaluate(() => document.querySelector('.Composer .ProseMirror').editor.commands.setContent('<p>alpha bravo charlie</p>'));
    await sleep(300);
    const word = await page.evaluate(() => {
      const pm = document.querySelector('.Composer .ProseMirror');
      const walker = document.createTreeWalker(pm, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const i = t.data.indexOf('bravo');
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
      const ed = document.querySelector('.Composer .ProseMirror').editor;
      return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to);
    });
    if (selected !== 'bravo') throw new Error(`could not select the word (got "${selected}")`);

    if (hostile === 'collapse') {
      await page.mouse.click(word.x1 - 30, word.y);
      await sleep(300);
    }
    await page.evaluate((hostile) => {
      const pm = document.querySelector('.Composer .ProseMirror');
      const ed = pm.editor;
      const collapse = () => ed.commands.setTextSelection(ed.state.selection.to);
      if (hostile === 'blur') pm.addEventListener('blur', collapse);
      if (hostile === 'steal') {
        document.addEventListener(
          'mousedown',
          (e) => {
            if (e.target.closest?.('.Scribe-toolbarButton')) {
              pm.blur();
              collapse();
            }
          },
          true
        );
      }
    }, hostile);

    const bold = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.Scribe-toolbarButton')].find((x) => x.querySelector('.fa-bold'));
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.click(bold.x, bold.y);
    await sleep(600);
    const html = await page.evaluate(() => document.querySelector('.Composer .ProseMirror').editor.getHTML());

    if (hostile === 'collapse') {
      if (html.includes('<strong>')) return { ok: false, why: `Bold with a plain cursor bolded text: ${html}` };
    } else if (!html.includes('<strong>bravo</strong>')) {
      return { ok: false, why: `not bolded: ${html}` };
    }
    if (errors.length) return { ok: false, why: `page errors: ${errors.join(' | ')}` };
    return { ok: true, why: '' };
  } catch (e) {
    return { ok: false, why: e.message };
  } finally {
    await page.close();
  }
}

const browser = await puppeteer.launch({ headless: 'new' });
let failed = 0;
for (const width of [1280, 390]) {
  for (const [open, hostile] of CASES) {
    const r = await run(browser, open, hostile, width);
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${String(width).padStart(4)}px ${open.padEnd(5)} ${hostile.padEnd(8)} ${r.why}`);
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passing');
process.exit(failed ? 1 : 0);
