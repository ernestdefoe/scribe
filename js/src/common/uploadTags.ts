/**
 * FoF Upload's tags in a post being edited: shown as the picture or file they
 * are, saved back as the exact text they were.
 *
 * 🚨 EDITING AN OLD RICH TEXT POST SHOWED ITS PICTURES AS RAW TEXT (Redline
 * session, 2026-12-13). fof/rich-text, like Markdown, stores an upload as
 *
 *     [upl-image-preview uuid=… url=… alt=… thumbnail_url=…]
 *     [upl-image uuid=… size=… url=…]name[/upl-image]
 *     [upl-file uuid=… size=…]name[/upl-file]
 *
 * and the server renders that BBCode, so the post itself was always fine. But
 * Scribe loaded it as a paragraph of text, so the editor showed a bracketed
 * line of attributes where the picture should be.
 *
 * legacyInsert turns a freshly INSERTED preview tag into an <img>, which is
 * right for a new upload. It is wrong here: it would rewrite every old upload
 * on save (uuid, thumbnail and FoF's own rendering gone) when nobody touched
 * it. So each tag becomes an atom node that keeps the whole tag in `bbcode`,
 * shows the picture in the editor, and serialises as that same text: an edit
 * that leaves it alone saves exactly what was there.
 *
 * The node is named `fofUploadImage` with a `bbcode` attribute on purpose:
 * that is fof/rich-text's own node, so Redline's "Edit image" chip, which
 * already reads and rewrites that attribute, works in Scribe unchanged.
 *
 * Kept free of TipTap (the node is a factory) so the tests run it in Node.
 */
/** TipTap's Node, handed in (see registry's ScribeTiptapKit): no import of TipTap here. */
interface NodeKit {
  Node: { create(config: any): any };
}

const TAG = /\[upl-image-preview\s[^\]]*\]|\[upl-image\s[^\]]*\][^[]*\[\/upl-image\]|\[upl-file\s[^\]]*\][^[]*\[\/upl-file\]/g;

export interface UploadTag {
  kind: 'image' | 'file';
  src: string | null;
  alt: string;
}

/** Pull one attribute out of a BBCode-style attribute list. */
function attribute(attrs: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}=("[^"]*"|'[^']*'|[^\\s\\]]+)`, 'i').exec(attrs);
  return match ? match[1].replace(/^["']|["']$/g, '') : null;
}

/** Only http(s) and root-relative addresses; never javascript: or data:. */
function safeUrl(url: string | null): string | null {
  const u = (url || '').trim();
  if (u.startsWith('/') && !u.startsWith('//')) return u;
  return /^https?:\/\//i.test(u) ? u : null;
}

/** What one whole tag shows as, or null when it is not one of FoF Upload's. */
export function readUploadTag(bbcode: string): UploadTag | null {
  const match = /^\[(upl-image-preview|upl-image|upl-file)\s([^\]]*)\]([^[]*)/.exec(bbcode);
  if (!match || bbcode.match(TAG)?.[0] !== bbcode) return null;

  const [, name, attrs, body] = match;
  if (name === 'upl-file') return { kind: 'file', src: null, alt: body };

  // The full picture, not the thumbnail: a sharp image stays sharp (see legacyInsert).
  const src = safeUrl(attribute(attrs, 'url')) ?? safeUrl(attribute(attrs, 'thumbnail_url'));
  return src ? { kind: 'image', src, alt: name === 'upl-image' ? body : (attribute(attrs, 'alt') ?? '') } : null;
}

/** Whether a node sits inside code, where the formatter keeps BBCode literal. */
function inCode(node: Node | null): boolean {
  for (let n = node; n; n = n.parentNode) {
    const tag = (n as Element).tagName;
    if (tag === 'CODE' || tag === 'PRE') return true;
  }
  return false;
}

/**
 * Wraps each upload tag in the HTML's text as `<span data-scribe-upl="…">`,
 * which the node below parses. Text only: never an attribute, never code.
 * HTML without a tag comes back as the same string.
 */
export function markUploadTags(html: string, doc: Document): string {
  if (!html.includes('[upl-')) return html;

  const body = doc.createElement('div');
  body.innerHTML = html;
  // One run of text is one node, however the parser split it (linkedom does at entities).
  body.normalize();
  let changed = false;

  const texts: Text[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) texts.push(n as Text);
    else n.childNodes.forEach(walk);
  };
  walk(body);

  for (const text of texts) {
    const value = text.data;
    if (!value.includes('[upl-') || inCode(text.parentNode)) continue;

    const parts: Node[] = [];
    let last = 0;
    for (const m of value.matchAll(TAG)) {
      if (!readUploadTag(m[0])) continue;
      if (m.index! > last) parts.push(doc.createTextNode(value.slice(last, m.index)));
      const span = doc.createElement('span');
      span.setAttribute('data-scribe-upl', m[0]);
      parts.push(span);
      last = m.index! + m[0].length;
    }
    if (!parts.length) continue;
    if (last < value.length) parts.push(doc.createTextNode(value.slice(last)));

    for (const part of parts) text.parentNode!.insertBefore(part, text);
    text.remove();
    changed = true;
  }

  return changed ? body.innerHTML : html;
}

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * What an insert from another extension becomes, given the text it handed
 * over and what legacyInsert made of it (null: nothing to translate).
 *
 * 🚨 FoF Upload's media manager inserts `[upl-image …]name[/upl-image]` (and
 * `[upl-file …]name[/upl-file]`) after its "Name this download" prompt. Only
 * a LOADED post went through markUploadTags, so an inserted tag landed as a
 * line of raw BBCode in the composer (MissGamerz, ernestdefoe.online d/336).
 * The same span a loaded post gets makes it the same node: the picture shows,
 * and the saved text is the tag byte for byte.
 */
export function markInsertedUploadTags(text: string, html: string | null, doc: Document): string | null {
  if (!text.includes('[upl-')) return html;

  // One paragraph per line, as legacyInsert does for the image-preview tag: the picture gets its own line.
  const source =
    html ??
    text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => `<p>${escapeText(line)}</p>`)
      .join('');
  const marked = markUploadTags(source, doc);

  return marked === source ? html : marked;
}

/**
 * The nodes. `fofUploadImage` holds a picture tag, `fofUploadFile` a file tag;
 * both are inline atoms whose whole content is the tag in `bbcode`.
 */
export function uploadNodes({ Node }: NodeKit): any[] {
  const node = (name: string, kind: UploadTag['kind']) =>
    Node.create({
      name,
      group: 'inline',
      inline: true,
      atom: true,
      draggable: true,
      selectable: true,

      addAttributes() {
        return { bbcode: { default: '', rendered: false } };
      },

      parseHTML() {
        return [
          {
            tag: 'span[data-scribe-upl]',
            getAttrs: (el: HTMLElement) => {
              const bbcode = el.getAttribute('data-scribe-upl') || '';
              return readUploadTag(bbcode)?.kind === kind ? { bbcode } : false;
            },
          },
        ];
      },

      /*
       * 🚨 The saved form is the tag as TEXT, not an element. ProseMirror's
       * serialiser only takes an element, so the tag goes out wrapped in this
       * span, and unwrapUploadTags (on the editor's getHTML) takes the span
       * away again: what is saved is the tag, byte for byte, where it was, and
       * the formatter's BBCode pass renders it as it always did. A copy keeps
       * the span, so pasting it back into Scribe brings back the node.
       */
      renderHTML({ node }: any) {
        return ['span', { 'data-scribe-upl': node.attrs.bbcode }, node.attrs.bbcode];
      },

      renderText({ node }: any) {
        return node.attrs.bbcode;
      },

      addNodeView() {
        return ({ node }: any) => {
          const tag = readUploadTag(node.attrs.bbcode);
          const dom = document.createElement('span');
          dom.className = `Scribe-upload Scribe-upload--${kind}`;
          dom.contentEditable = 'false';

          if (tag?.kind === 'image') {
            const img = document.createElement('img');
            img.src = tag.src!;
            img.alt = tag.alt;
            img.title = tag.alt;
            img.draggable = false;
            dom.append(img);
          } else {
            const icon = document.createElement('i');
            icon.className = 'fas fa-paperclip';
            icon.setAttribute('aria-hidden', 'true');
            dom.append(icon, document.createTextNode(` ${tag?.alt || node.attrs.bbcode}`));
          }

          return { dom };
        };
      },
    });

  return [node('fofUploadImage', 'image'), node('fofUploadFile', 'file')];
}

/**
 * getHTML() with each upload node back as the bare tag. The span's text is
 * already escaped as text, exactly as the tag was before it became a node.
 */
export function unwrapUploadTags(html: string): string {
  return html.includes('data-scribe-upl') ? html.replace(/<span data-scribe-upl="[^"]*">([^<]*)<\/span>/g, '$1') : html;
}

/** Whether FoF Upload is on, so its tags mean something and become nodes. */
export function uploadsEnabled(): boolean {
  const extensions = (globalThis as any).flarum?.extensions;
  return !!extensions && 'fof-upload' in extensions;
}
