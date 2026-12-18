/**
 * Browser test: FoF Upload's media manager → Insert → "Name this download" → Insert,
 * with Scribe as the editor (MissGamerz, ernestdefoe.online d/336).
 *
 * Proves, on a real forum:
 *   - the name prompt closes after Insert, Enter, Escape and its close button;
 *   - the picture lands in the editor as Scribe's upload node, not as raw BBCode;
 *   - the draft typed before opening the media manager is still there.
 *
 * Needs a forum with Scribe + FoF Upload enabled, flarum/markdown off, images on a
 * LABELLED template (FoF Upload's "image" template: the prompt only appears for
 * file, image and text-preview), and a member who may upload.
 *
 *     SCRIBE_E2E_BASE=https://forum.test \
 *     SCRIBE_E2E_REMEMBER=<a flarum_remember token for that member> \
 *     SCRIBE_E2E_DISCUSSION=12 \
 *     npx -y -p puppeteer node tests/e2e/fof-upload-insert.mjs
 *
 * Runs every mode at 1280px and 390px; exits non-zero on any failure. Each run
 * uploads one small PNG and deletes it again.
 */

import puppeteer from 'puppeteer';
import { deflateSync } from 'node:zlib';

const BASE = process.env.SCRIBE_E2E_BASE;
const REMEMBER = process.env.SCRIBE_E2E_REMEMBER;
const DISCUSSION = process.env.SCRIBE_E2E_DISCUSSION;
if (!BASE || !REMEMBER || !DISCUSSION) {
  console.error('Set SCRIBE_E2E_BASE, SCRIBE_E2E_REMEMBER and SCRIBE_E2E_DISCUSSION.');
  process.exit(2);
}

const DRAFT = 'My draft text that must survive';
const MODES = ['insert', 'enter', 'escape', 'close'];
const WIDTHS = [1280, 390];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A 64×48 gradient PNG, made here so the test needs no fixture file. */
function png() {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, sum]);
  };
  const [w, h] = [64, 48];
  const rows = [];
  for (let y = 0; y < h; y++) {
    rows.push(0);
    for (let x = 0; x < w; x++) rows.push((x * 4) % 256, (y * 5) % 256, 160);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

async function run(browser, mode, width) {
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

  const upload = await page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const fd = new FormData();
    fd.append('files[]', new File([bin], 'scribe-e2e.png', { type: 'image/png' }));
    const r = await fetch('/api/fof/upload', { method: 'POST', body: fd, headers: { 'X-CSRF-Token': app.session.csrfToken } });
    const file = (await r.json()).data?.[0];
    return { status: r.status, uuid: file?.attributes?.uuid, tag: file?.attributes?.tag };
  }, png());

  const result = { mode, width, ok: false, why: '' };
  try {
    if (upload.status !== 200) throw new Error(`upload refused (${upload.status})`);
    if (upload.tag !== 'image') throw new Error(`images use the "${upload.tag}" template; the name prompt needs "image"`);

    await page.evaluate(() => {
      const reply = [...document.querySelectorAll('button')].find((b) => /^Reply$/.test(b.textContent.trim())) || document.querySelector('.SplitDropdown-button');
      reply.click();
    });
    await page.waitForSelector('.Composer .ProseMirror', { timeout: 30000 });
    await sleep(1000);
    await page.focus('.Composer .ProseMirror');
    await page.keyboard.type(DRAFT);

    await page.evaluate(() => {
      const media = [...document.querySelectorAll('.Composer button.fof-upload-button')].find((b) => /media/i.test(b.getAttribute('aria-label') || b.title || b.textContent));
      // A DOM click: a forum's cookie banner can sit over the composer's controls row.
      media.click();
    });
    await page.waitForSelector('.Modal .UploadedFile img[alt^="scribe-e2e"]', { timeout: 30000 });
    await sleep(1000);
    await page.evaluate(() => {
      document.querySelector('.Modal .UploadedFile img[alt^="scribe-e2e"]').setAttribute('data-e2e', 'file');
    });
    await page.click('[data-e2e="file"]');
    // DOM click, as for the media button: on a phone the footer can sit under a cookie banner.
    await page.waitForSelector('.Modal-footer .Button--primary:not([disabled]):not(.disabled)', { timeout: 10000 });
    await page.evaluate(() => document.querySelector('.Modal-footer .Button--primary').click());
    await page.waitForSelector('.fof-upload-display-name-modal input', { timeout: 15000 });
    await sleep(800);

    if (mode === 'insert') await page.click('.fof-upload-display-name-modal .Button--primary');
    else if (mode === 'enter') {
      await page.click('.fof-upload-display-name-modal input');
      await page.keyboard.press('Enter');
    } else if (mode === 'escape') await page.keyboard.press('Escape');
    else await page.click('.fof-upload-display-name-modal .Modal-close button, .fof-upload-display-name-modal .Modal-close');
    await sleep(2000);

    const state = await page.evaluate(() => {
      const editor = document.querySelector('.Composer .ProseMirror').editor;
      let nodes = 0;
      let raw = false;
      editor.state.doc.descendants((n) => {
        if (n.type.name === 'fofUploadImage') nodes++;
        if (n.isText && n.text.includes('[upl-image')) raw = true;
      });
      return {
        open: [...document.querySelectorAll('.Modal')].some((m) => m.offsetParent !== null),
        draft: editor.getText().includes('My draft text that must survive'),
        nodes,
        raw,
        img: !!document.querySelector('.Composer .ProseMirror img[src*="scribe-e2e"]'),
      };
    });

    const inserting = mode === 'insert' || mode === 'enter';
    if (state.open) result.why = 'a modal is still open';
    else if (!state.draft) result.why = 'the draft is gone';
    else if (state.raw) result.why = 'the upload tag is raw text';
    else if (inserting && !(state.nodes === 1 && state.img)) result.why = `expected one picture, found ${state.nodes} node(s), img ${state.img}`;
    else if (!inserting && state.nodes) result.why = 'cancelling still inserted the file';
    else if (errors.length) result.why = `page errors: ${errors.join(' | ')}`;
    else result.ok = true;
  } catch (e) {
    result.why = e.message;
  } finally {
    if (!result.ok && process.env.SCRIBE_E2E_SHOTS) {
      await page.screenshot({ path: `${process.env.SCRIBE_E2E_SHOTS}/fail-${width}-${mode}.png` });
    }
    if (upload.uuid) {
      await page.evaluate(
        (uuid) => fetch(`/api/fof/upload/delete/${uuid}`, { method: 'DELETE', headers: { 'X-CSRF-Token': app.session.csrfToken } }),
        upload.uuid
      );
    }
    await page.close();
  }
  return result;
}

const browser = await puppeteer.launch({ headless: 'new' });
let failed = 0;
for (const width of WIDTHS) {
  for (const mode of MODES) {
    const r = await run(browser, mode, width);
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${String(width).padStart(4)}px ${mode.padEnd(6)} ${r.why}`);
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passing');
process.exit(failed ? 1 : 0);
