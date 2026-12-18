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
const { nextRemembered, rangeToRestore, rememberSelection, restoreSelection, forgetSelection } = await import('../../.test-build/selectionMemory.js');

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

done();
