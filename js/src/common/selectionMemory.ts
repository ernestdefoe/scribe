/**
 * The text a member selected stays selected when they click a toolbar button.
 *
 * 🚨 On a forum running Cascade (MissGamerz, 2026-12-18), editing a post,
 * selecting text and clicking Bold lost the selection before the command ran,
 * so nothing was bolded; "like the composer refreshes on every click". It did
 * not reproduce in a headless browser with the same theme and extensions, so
 * this is the belt and braces for whatever on a forum takes the selection:
 *
 *   1. The toolbar's buttons keep focus in the editor (mousedown is
 *      prevented, see ScribeToolbar), so a click never blurs it.
 *   2. Should the selection still collapse while the editor was NOT the one
 *      being clicked in (a blur, a redraw that rebuilt the editor on the same
 *      content, another script moving the cursor), the last range the member
 *      made is put back before the command runs.
 *
 * Only a selection made while the editor had focus is remembered, and a
 * collapse the member made themselves (clicking into the text) forgets it, so
 * a Bold clicked with a plain cursor still means "bold from here". The range
 * is restored only onto the same document, compared by content, so it can
 * never land on text that has changed since.
 */

interface PmDoc {
  content: { size: number };
  toJSON(): unknown;
}

interface Selection {
  from: number;
  to: number;
  empty: boolean;
}

export interface Remembered {
  from: number;
  to: number;
  doc: PmDoc;
}

/** The same text and structure: the same object, or (a rebuilt editor) the same JSON. */
function sameDoc(a: PmDoc, b: PmDoc): boolean {
  return a === b || JSON.stringify(a.toJSON()) === JSON.stringify(b.toJSON());
}

/**
 * What to remember after a selection change: the range, or null to forget.
 * A change while the editor is not focused is not the member's: keep what was there.
 */
export function nextRemembered(current: Remembered | null, selection: Selection, doc: PmDoc, focused: boolean): Remembered | null {
  if (!focused) return current;
  return selection.empty ? null : { from: selection.from, to: selection.to, doc };
}

/** The range to put back before a toolbar command, or null to leave the selection alone. */
export function rangeToRestore(remembered: Remembered | null, selection: Selection, doc: PmDoc): { from: number; to: number } | null {
  if (!remembered || !selection.empty) return null;
  if (remembered.to > doc.content.size || !sameDoc(remembered.doc, doc)) return null;
  return { from: remembered.from, to: remembered.to };
}

interface Step {
  docChanged: boolean;
  before: PmDoc;
  doc: PmDoc;
  mapping: { map(pos: number, assoc?: number): number };
}

/**
 * The remembered range after an edit, moved with the text it covers.
 *
 * 🚨 Without this a colour applied to the selection (d/338, MissGamerz
 * 2026-12-19) left the remembered range on the document from BEFORE the
 * colour, because applying a mark leaves the selection where it was and so
 * fires no selection change. The range no longer matched the document and the
 * second colour picked in a row had nothing to put back.
 *
 * Only an edit that starts from the remembered document is followed (a
 * rebuilt editor's document is left to the content check in rangeToRestore).
 * TipTap emits the transaction before its selection change, so a selection
 * the member makes in the same transaction still replaces what this mapped.
 * A range the edit deleted is forgotten.
 */
export function followEdits(current: Remembered | null, steps: Step[]): Remembered | null {
  let next = current;
  for (const step of steps) {
    if (!next || !step.docChanged || next.doc !== step.before) continue;
    const from = step.mapping.map(next.from, 1);
    const to = step.mapping.map(next.to, -1);
    next = from < to ? { from, to, doc: step.doc } : null;
  }
  return next;
}

/*
 * One composer is open at a time, so one slot. It lives outside the editor so
 * a redraw that rebuilds the editor (same content, new instance) still finds it.
 */
let remembered: Remembered | null = null;

interface EditorLike {
  state: { selection: Selection; doc: PmDoc };
  isFocused: boolean;
  isDestroyed?: boolean;
  commands: { setTextSelection(range: { from: number; to: number }): boolean };
}

/** Wire to the editor's selectionUpdate (and focus) events. */
export function rememberSelection(editor: EditorLike): void {
  remembered = nextRemembered(remembered, editor.state.selection, editor.state.doc, editor.isFocused);
}

/** Wire to the editor's transaction event, with any appended transactions. */
export function followEdit(transactions: Step[]): void {
  remembered = followEdits(remembered, transactions);
}

/** Before a toolbar command: put the member's selection back if something collapsed it. */
export function restoreSelection(editor: EditorLike): void {
  if (editor.isDestroyed) return;
  const range = rangeToRestore(remembered, editor.state.selection, editor.state.doc);
  if (range) editor.commands.setTextSelection(range);
}

/** For tests: start clean. */
export function forgetSelection(): void {
  remembered = null;
}
