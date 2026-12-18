/**
 * Editing an old Rich Text (or Markdown) post: FoF Upload's tags load as the
 * picture or file they are, and an edit that leaves them alone saves them
 * byte for byte as they were (Redline session, 2026-12-13).
 *
 * The editor here is a real TipTap schema, parsed and serialised the way the
 * composer does it (DOMParser in, getHTML out), on linkedom.
 *
 *     npm test
 */

import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { check, done } from './_harness.mjs';

const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
globalThis.window = window;
globalThis.document = document;
// linkedom has no createHTMLDocument; getHTML() only needs a document to make a div in.
Object.defineProperty(document, 'implementation', {
  value: { createHTMLDocument: () => parseHTML('<!doctype html><html><body></body></html>').document },
});

const { Node, getSchema, getHTMLFromFragment } = await import('@tiptap/core');
const { DOMParser: PmParser } = await import('@tiptap/pm/model');
const { default: Document } = await import('@tiptap/extension-document');
const { default: Paragraph } = await import('@tiptap/extension-paragraph');
const { default: Text } = await import('@tiptap/extension-text');
const { default: Bold } = await import('@tiptap/extension-bold');
const { default: Code } = await import('@tiptap/extension-code');
const { default: CodeBlock } = await import('@tiptap/extension-code-block');
const { default: Link } = await import('@tiptap/extension-link');
const { default: Image } = await import('@tiptap/extension-image');
const { markUploadTags, markInsertedUploadTags, readUploadTag, uploadNodes, uploadsEnabled, unwrapUploadTags } =
  await import('../../.test-build/uploadTags.js');
const { toEditorContent } = await import('../../.test-build/legacyInsert.js');
const { toEditorSource } = await import('../../.test-build/legacySource.js');

const schema = getSchema([Document, Paragraph, Text, Bold, Code, CodeBlock, Link, Image.configure({ inline: true }), ...uploadNodes({ Node })]);

/** What the composer does: load the source, then getHTML() it back. */
function load(source, { uploads = true } = {}) {
  const html = toEditorSource(source);
  const content = uploads ? markUploadTags(html, document) : html;
  const el = document.createElement('div');
  el.innerHTML = content;
  return PmParser.fromSchema(schema).parse(el);
}
// What createEditor's getHTML() does.
const save = (doc) => unwrapUploadTags(getHTMLFromFragment(doc.content, schema));
const nodes = (doc, name) => {
  const found = [];
  doc.descendants((n) => {
    if (n.type.name === name) found.push(n);
  });
  return found;
};

const PREVIEW =
  '[upl-image-preview uuid=2b1c7e0a-1 url=https://forum.test/assets/files/2026-12-13/a.png?v=1&s=2 alt=a.png thumbnail_url=https://forum.test/assets/files/2026-12-13/a-thumb.png]';
const IMAGE = '[upl-image uuid=9f3d size=120kB url=https://forum.test/assets/files/b.jpg]b.jpg[/upl-image]';
const FILE = '[upl-file uuid=77aa size=12kB]notes.pdf[/upl-file]';

check('a Rich Text post: each tag becomes its node, holding the whole tag', () => {
  const doc = load(`Look at this\n\n${PREVIEW}\n\n${IMAGE}\n\nand ${FILE} too`);
  assert.deepEqual(
    nodes(doc, 'fofUploadImage').map((n) => n.attrs.bbcode),
    [PREVIEW, IMAGE]
  );
  assert.deepEqual(
    nodes(doc, 'fofUploadFile').map((n) => n.attrs.bbcode),
    [FILE]
  );
});

check('saving it unchanged writes exactly what loading it without the nodes did', () => {
  for (const source of [
    `Look at this\n\n${PREVIEW}\n\n${IMAGE}\n\nand ${FILE} too`,
    `**Bold** then ${PREVIEW} inline`,
    `<p>A Scribe post with ${FILE} in it</p>`,
    `<p>${PREVIEW.replace(/&/g, '&amp;')}</p><p>two</p>`,
  ]) {
    assert.equal(save(load(source)), save(load(source, { uploads: false })), source);
  }
});

check('saving it twice changes nothing: the tag is the same bytes every time', () => {
  const once = save(load(`x ${PREVIEW} y`));
  const twice = save(load(once));
  assert.equal(twice, once);
  assert.ok(once.includes(PREVIEW.replace(/&/g, '&amp;')), once);
});

check('the plain text (character counters) reads the tag as it was', () => {
  const doc = load(`x ${FILE}`);
  assert.equal(
    doc.textBetween(0, doc.content.size, '\n', (leaf) => leaf.attrs.bbcode ?? ''),
    `x ${FILE}`
  );
});

check('Redline rewrites bbcode in place; the new tag is what gets saved', () => {
  const doc = load(`x ${PREVIEW}`);
  let pos = -1;
  doc.descendants((n, p) => {
    if (n.type.name === 'fofUploadImage') pos = p;
  });
  const next = PREVIEW.replace('2b1c7e0a-1', 'edited-uuid').replace('a.png?v=1&s=2', 'a-edited.png');
  const edited = doc.type.create(
    null,
    doc.content.replaceChild(0, doc.firstChild.copy(doc.firstChild.content.replaceChild(1, doc.nodeAt(pos).type.create({ bbcode: next }))))
  );
  assert.equal(save(edited), `<p>x ${next}</p>`);
});

check('a copy out of the editor pastes back as the node', () => {
  const el = document.createElement('div');
  el.innerHTML = getHTMLFromFragment(load(`x ${IMAGE}`).content, schema); // the clipboard keeps the span
  const pasted = PmParser.fromSchema(schema).parse(el);
  assert.deepEqual(
    nodes(pasted, 'fofUploadImage').map((n) => n.attrs.bbcode),
    [IMAGE]
  );
  el.innerHTML = '<p><span data-scribe-upl="[b]not an upload[/b]">x</span></p>';
  assert.equal(nodes(PmParser.fromSchema(schema).parse(el), 'fofUploadImage').length, 0);
});

check('what a tag shows: the full picture, not the thumbnail, and the alt', () => {
  assert.deepEqual(readUploadTag(PREVIEW), { kind: 'image', src: 'https://forum.test/assets/files/2026-12-13/a.png?v=1&s=2', alt: 'a.png' });
  assert.deepEqual(readUploadTag(IMAGE), { kind: 'image', src: 'https://forum.test/assets/files/b.jpg', alt: 'b.jpg' });
  assert.deepEqual(readUploadTag(FILE), { kind: 'file', src: null, alt: 'notes.pdf' });
  assert.equal(readUploadTag(`${FILE} and more`), null);
});

check('a tag with no address it may show stays text', () => {
  const bad = '[upl-image-preview uuid=x url=javascript:alert(1)]';
  assert.equal(readUploadTag(bad), null);
  assert.equal(nodes(load(`x ${bad}`), 'fofUploadImage').length, 0);
  assert.equal(save(load(`x ${bad}`)), `<p>x ${bad}</p>`);
});

check('inside code a tag is literal, as the formatter keeps it', () => {
  const html = `<pre><code>${FILE}</code></pre><p><code>${PREVIEW.replace(/&/g, '&amp;')}</code></p>`;
  assert.equal(markUploadTags(html, document), html);
});

check('HTML without a tag comes back as the same string', () => {
  const html = '<p>Hi <a href="https://x.test/[upl-file uuid=1]">x</a></p>';
  assert.equal(markUploadTags('<p>Hi <strong>there</strong></p>', document), '<p>Hi <strong>there</strong></p>');
  assert.equal(markUploadTags(html, document), html, 'an attribute is never touched');
});

check('FoF Upload off: no nodes, the tag stays plain text, nothing throws', () => {
  delete globalThis.flarum;
  assert.equal(uploadsEnabled(), false);
  globalThis.flarum = { extensions: { 'flarum-tags': {} } };
  assert.equal(uploadsEnabled(), false);
  const doc = load(`x ${PREVIEW}`, { uploads: uploadsEnabled() });
  assert.equal(nodes(doc, 'fofUploadImage').length, 0);
  assert.equal(save(doc), `<p>x ${PREVIEW.replace(/&/g, '&amp;')}</p>`);
  globalThis.flarum = { extensions: { 'fof-upload': {} } };
  assert.equal(uploadsEnabled(), true);
  delete globalThis.flarum;
});

/** What the driver's insert does with a string from another extension: translate, then parse it. */
function inserted(text) {
  const html = markInsertedUploadTags(text, toEditorContent(text), document) ?? text;
  const el = document.createElement('div');
  el.innerHTML = html;
  return PmParser.fromSchema(schema).parse(el);
}

check("an inserted [upl-image]name[/upl-image] (media manager's name prompt) is the picture, not raw BBCode", () => {
  // fof/upload hands over the tag plus a newline, with the name the author typed
  const named = IMAGE.replace(']b.jpg[', ']Sunset over the lake[');
  const doc = inserted(named + '\n');
  assert.deepEqual(
    nodes(doc, 'fofUploadImage').map((n) => n.attrs.bbcode),
    [named]
  );
  assert.ok(!doc.textContent.includes('[upl-image'), 'no raw tag left as text');
  assert.ok(save(doc).includes(named), 'saves as the same tag, byte for byte');
  assert.equal(save(doc), `<p>${named}</p>`, 'on a line of its own, like an inserted image-preview');
});

check('an inserted [upl-file] becomes its node and saves unchanged', () => {
  const doc = inserted(FILE + '\n');
  assert.deepEqual(
    nodes(doc, 'fofUploadFile').map((n) => n.attrs.bbcode),
    [FILE]
  );
  assert.ok(save(doc).includes(FILE));
});

check('an inserted image-preview still becomes an <img>, as before', () => {
  const html = markInsertedUploadTags(PREVIEW + '\n', toEditorContent(PREVIEW + '\n'), document);
  assert.equal(html, toEditorContent(PREVIEW + '\n'), 'legacyInsert keeps its translation');
  assert.match(html, /<img src="https:\/\/forum\.test\/assets\/files\/2026-12-13\/a\.png/);
});

check('an insert without a tag is untouched (null stays null, HTML stays HTML)', () => {
  assert.equal(markInsertedUploadTags('@"Name"#p12 ', null, document), null);
  assert.equal(markInsertedUploadTags('plain [upl-something] text', null, document), null);
  const quote = toEditorContent('> quoted');
  assert.equal(markInsertedUploadTags('> quoted', quote, document), quote);
});

check('an inserted tag with markup around it cannot inject HTML', () => {
  const doc = inserted(`<img src=x onerror=alert(1)>${FILE}`);
  assert.equal(nodes(doc, 'image').length, 0, 'the text stays text');
  assert.ok(doc.textContent.includes('<img src=x onerror=alert(1)>'));
  assert.equal(nodes(doc, 'fofUploadFile').length, 1);
});

done();
