/**
 * Everything that pulls TipTap into the build lives behind this module, and
 * nothing imports it statically.
 *
 * 🚨 This file IS the performance design. TipTap and ProseMirror are ~430KB
 * minified; bundled into forum.js they are downloaded, parsed and executed by
 * every visitor on every page view, including people who never open the
 * composer and guests who cannot post at all. Splitting it behind a dynamic
 * import means a forum page costs nothing for an editor nobody opened.
 */
import { Editor, type EditorOptions } from '@tiptap/core';
import { buildExtensions } from '../../common/tiptap/extensions';
import { unwrapUploadTags } from '../../common/uploadTags';

export function createEditor(options: Omit<EditorOptions, 'extensions'> & { placeholder: string }) {
  const { placeholder, ...rest } = options;
  const editor = new Editor({ ...rest, extensions: buildExtensions(placeholder) } as Partial<EditorOptions>);
  // FoF Upload's tags are saved as the text they were, whoever asks for the HTML; see uploadTags.
  const getHTML = editor.getHTML.bind(editor);
  editor.getHTML = () => unwrapUploadTags(getHTML());
  return editor;
}

export type { Editor };
export { cleanTableHtml, hasTable, tsvRows, tsvToTableHtml } from '../../common/spreadsheetPaste';
// Paste clean-up rides here too: only a composer pastes.
export { cleanPastedHtml, isEditorHtml } from '../../common/pasteClean';
export { embeddedImages, unreachableImagesOnly, uploaderTakesPastes, pastedPictureHasNowhereToGo } from '../../common/pastedImages';
export { wordNotesToSuperscript } from '../../common/wordNotes';
export { toEditorSource } from '../../common/legacySource';
export { toEditorContent } from '../../common/legacyInsert';
export { looksLikeMarkdown, markdownToHtml, isStyledPlainText } from '../../common/markdownPaste';
export { markUploadTags, markInsertedUploadTags, uploadsEnabled } from '../../common/uploadTags';
