/**
 * The toolbar puts the member's selection back when something collapsed it
 * (a forum running Cascade, MissGamerz 2026-12-18), and only then.
 *
 *     npm test
 */

import assert from 'node:assert/strict';
import { check, done } from './_harness.mjs';

const { getSchema } = await import('@tiptap/core');
const { default: Document } = await import('@tiptap/extension-document');
const { default: Paragraph } = await import('@tiptap/extension-paragraph');
const { default: Text } = await import('@tiptap/extension-text');
const { default: Highlight } = await import('@tiptap/extension-highlight');
const { Transform } = await import('@tiptap/pm/transform');
const { nextRemembered, rangeToRestore, rememberSelection, restoreSelection, forgetSelection, followEdits } = await import(
  '../../.test-build/selectionMemory.js'
);

const schemaA = getSchema([Document, Paragraph, Text]);
// A second schema: what a rebuilt editor has (same extensions, new instances).
const schemaB = getSchema([Document, Paragraph, Text]);
const doc = (schema, text) => schema.node('doc', null, [schema.node('paragraph', null, text ? [schema.text(text)] : [])]);
const range = (from, to) => ({ from, to, empty: from === to });

const DOC = doc(schemaA, 'alpha bravo charlie');
const BRAVO = range(7, 12);

check('a range made while focused is remembered; a collapse made while focused forgets it', () => {
  const r = nextRemembered(null, BRAVO, DOC, true);
  assert.deepEqual([r.from, r.to], [7, 12]);
  assert.equal(nextRemembered(r, range(3, 3), DOC, true), null, 'the member clicked into the text');
});

check('a change while NOT focused (a blur, another script) keeps what was remembered', () => {
  const r = nextRemembered(null, BRAVO, DOC, true);
  assert.equal(nextRemembered(r, range(12, 12), DOC, false), r);
});

check('collapsed selection + same document: the range comes back', () => {
  const r = nextRemembered(null, BRAVO, DOC, true);
  assert.deepEqual(rangeToRestore(r, range(12, 12), DOC), { from: 7, to: 12 });
});

check('a rebuilt editor with the same content (new schema instance) still gets it back', () => {
  const r = nextRemembered(null, BRAVO, DOC, true);
  assert.deepEqual(rangeToRestore(r, range(1, 1), doc(schemaB, 'alpha bravo charlie')), { from: 7, to: 12 });
});

check('changed text: nothing is restored (it could land on the wrong words)', () => {
  const r = nextRemembered(null, BRAVO, DOC, true);
  assert.equal(rangeToRestore(r, range(1, 1), doc(schemaA, 'alpha bravo charliee')), null);
  assert.equal(rangeToRestore(r, range(1, 1), doc(schemaA, 'alpha')), null, 'shorter doc');
});

check('a live selection is never overridden', () => {
  const r = nextRemembered(null, BRAVO, DOC, true);
  assert.equal(rangeToRestore(r, range(1, 6), DOC), null);
});

check('nothing remembered: nothing restored', () => {
  assert.equal(rangeToRestore(null, range(1, 1), DOC), null);
});

check('the editor wiring: remember while focused, restore through setTextSelection', () => {
  forgetSelection();
  const calls = [];
  const editor = { isFocused: true, state: { selection: BRAVO, doc: DOC }, commands: { setTextSelection: (r) => calls.push(r) } };
  rememberSelection(editor);
  editor.isFocused = false;
  editor.state = { selection: range(12, 12), doc: DOC };
  rememberSelection(editor); // the blur-time collapse: ignored
  restoreSelection(editor);
  assert.deepEqual(calls, [{ from: 7, to: 12 }]);
  editor.isDestroyed = true;
  restoreSelection(editor);
  assert.equal(calls.length, 1, 'a destroyed editor is left alone');
  forgetSelection();
});

// A colour applied and then a second one picked in a row (d/338, MissGamerz 2026-12-19).
const schemaM = getSchema([Document, Paragraph, Text, Highlight.configure({ multicolor: true })]);
const MDOC = doc(schemaM, 'alpha bravo charlie');

check('a colour applied to the range keeps it remembered on the new document, so a second pick still gets it back', () => {
  const r = nextRemembered(null, BRAVO, MDOC, true);
  const tr = new Transform(MDOC).addMark(7, 12, schemaM.mark('highlight', { color: '#f08c00' }));
  const next = followEdits(r, [tr]);
  assert.deepEqual([next.from, next.to], [7, 12]);
  assert.equal(next.doc, tr.doc);
  assert.deepEqual(rangeToRestore(next, range(12, 12), tr.doc), { from: 7, to: 12 });
  assert.equal(rangeToRestore(r, range(12, 12), tr.doc), null, 'the old behaviour: the range was lost');
});

check('text typed before the range moves it; deleting the range forgets it', () => {
  const r = nextRemembered(null, BRAVO, MDOC, true);
  const typed = new Transform(MDOC).insert(1, schemaM.text('the '));
  const moved = followEdits(r, [typed]);
  assert.deepEqual([moved.from, moved.to], [11, 16]);
  assert.equal(followEdits(r, [new Transform(MDOC).delete(5, 14)]), null);
});

check('appended transactions are followed in order; an edit from another document is left alone', () => {
  const r = nextRemembered(null, BRAVO, MDOC, true);
  const first = new Transform(MDOC).insert(1, schemaM.text('a '));
  const second = new Transform(first.doc).insert(1, schemaM.text('b '));
  const next = followEdits(r, [first, second]);
  assert.deepEqual([next.from, next.to], [11, 16]);
  assert.equal(followEdits(r, [new Transform(doc(schemaM, 'other')).insert(1, schemaM.text('x'))]), r);
  assert.equal(followEdits(null, [first]), null);
});

done();
