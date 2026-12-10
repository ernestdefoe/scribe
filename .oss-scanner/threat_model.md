# Threat model: Scribe (ernestdefoe/scribe)

## What this project does
Scribe is a Flarum 2 extension that replaces the Markdown editor with a WYSIWYG editor (TipTap). The composer submits HTML, not Markdown. On the server, Scribe configures s9e TextFormatter's HTMLElements plugin to turn a small, closed list of HTML elements into the same tags Flarum's Markdown always stored (`STRONG`, `EM`, `H1`–`H6`, `LIST`, `URL`, `IMG`, `CODE`…), plus its own: tables, `U`, `MARK` and `SPAN` colors, spoilers (`SCRIBESPOILER`), info boxes (`SCRIBEINFO`), image alignment (`SCRIBEIMGALIGN`), "reply to view" blocks (`SCRIBEREPLY`) and click-to-load video embeds (`SCRIBEVIDEO`). Old Markdown posts keep rendering through the same templates. The editor JS only loads when flarum/markdown and fof/rich-text are off; the formatter is always registered.

Scribe has no API routes, no database tables and no file handling. Its attack surface is the formatter: what HTML a member can get stored and rendered to everyone, and whether "reply to view" content leaks.

## Where untrusted input enters
- Post content from any member who can start a discussion or reply (and edit their posts). The browser sends HTML. Anything the client-side editor or paste cleaners do (js/src/common/pasteClean.ts, spreadsheetPaste.ts, markdownPaste.ts) is NOT a security boundary: a member can post raw HTML through `POST /api/posts` directly.
- The server boundary is src/Formatter/Configure.php and src/Formatter/Vocabulary.php. Only elements in `Vocabulary::ELEMENTS` and `EXTRA_ELEMENTS` are aliased; everything else is stripped. Only `br` passes through as itself. Attribute values go through s9e filters in `Vocabulary::ATTRIBUTES`: `#url` for `href`/`src`, `#color` for colors (`data-color`, `data-font`, `data-bg`, `data-border`), `#simpletext` for `align`, `colwidth`, `lang`, `alt`, `title`, `type`, `#uint` for `start`, `colspan`, `rowspan`, and a custom `#title` regexp (no control characters, 1–80 chars) for spoiler and info titles. Several of these values are written into a `style` attribute by the templates (`text-align:`, `color:`, `background:`, `border-color:`, `width:…px`), so the filter is the only thing between a member and CSS injection.
- Video embeds (src/Formatter/VideoEmbed.php, resources/video-providers.json): each provider has a strict id pattern, an attribute filter and a tag filter (`filterTag`) that checks the id against THIS provider's pattern. Watch and thumbnail URLs are built only from the validated id and start. The iframe is created client-side on click by js/src/forum/videoEmbeds.ts from the registry, re-validating provider and id.
- Parse callbacks that rewrite member text before s9e parses it: src/Formatter/BareDiscordLinks.php (unwraps bare Discord links when fof/discord-autolink is on), BlockUploadsOutOfParagraphs.php, CodeBlocksWithoutInnerCode.php. Render callbacks: DecodeEntitiesInCode.php (decodes then re-escapes text inside code) and ReplyGate.php. Regex rewriting of markup is where escaping mistakes hide.
- Migrations (migrations/2026_10_10_000000_decode_entities_in_scribe_posts.php, 2026_10_12_000000_repair_code_blocks_and_upload_paragraphs.php) rewrite stored post XML in place with the same helpers.
- Admin settings serialized to the forum (`scribeToolbar`, `scribeToolbarPhone`, `scribeSlashMenu`, `scribeVideoEmbeds`, `scribeVideoOff`), decoded defensively in extend.php. Admin-only.
- Translations spliced into compiled XSL templates (the reply-gate message, video labels): escaped by `Configure::xml()` and `VideoEmbed::avt()`.

## Trust boundaries
- Guest → member → moderator → administrator. Any member who can post controls the HTML Scribe parses. That makes stored XSS by a member the main threat.
- "Reply to view" (`SCRIBEREPLY`, src/Formatter/ReplyGate.php): the block's children leave the server only for the post's author, admins, actors who can `editPosts` in the discussion, and members with a visible comment reply in that discussion. For everyone else, including guests and renders with no request (emails, notifications), the children are removed from the XML before rendering. fof/synopsis excerpts, built from stored XML, are wrapped by src/Api/SynopsisExcerpt.php. Any other path that shows gated text to a non-entitled viewer is a leak.
- Where flarum/bbcode is enabled it owns `CODE`, `QUOTE`, `URL`, `IMG`, `LIST`, `LI`, `DEL`, `EMAIL`; Scribe does not override them (`Configure::registerTags`).

## Components that matter most / least
- Most: src/Formatter/Vocabulary.php and Configure.php (allowed elements, attribute filters, templates that build `style` and `href`); src/Formatter/VideoEmbed.php and js/src/forum/videoEmbeds.ts (iframe src); src/Formatter/ReplyGate.php and src/Api/SynopsisExcerpt.php; the parse and render callbacks that rewrite markup with regexes.
- Less: toolbar settings, the editor UI and paste helpers in js/src/common (client-side only), styling in less/.
- Out of scope: bugs in s9e TextFormatter, TipTap or Flarum core (report upstream), and anything needing shell access.

## How to exercise it
- `ext-test` runs both suites offline on SQLite: the unit suite (tests/Formatter: ReplyGateTest, VideoEmbedTest, LegacyPostTest, and one test per callback) and the integration suite (tests/integration/api: ScribeTest, SynopsisTest).
- `forum-start` serves a Flarum 2 forum with Scribe enabled at http://127.0.0.1:8080/. Accounts: admin (administrator), mod (Mods group), alice and bob (members), password "password", plus a discussion by alice. Log in as bob and post crafted HTML straight to `POST /api/posts` (bypassing the editor), then view the discussion as alice and as a guest. Test reply-gated content as bob before and after replying. There is no network, so video thumbnails will not load. Mail goes to the log.

## How we rate severity
- Critical: script execution for every reader from a post any member can write, on default settings, that also reaches the admin (for example a `javascript:` URL or event handler that survives into rendered HTML); code execution on the server.
- High: stored XSS by a member that runs for other users; CSS injection through a `style`-bound attribute that can overlay the page or load attacker URLs; an iframe or link built from an unvalidated video id or provider; "reply to view" content reaching a guest or a member who has not replied, through any API field, notification, email, excerpt or search result.
- Medium: issues needing an admin or moderator to act on attacker input; a parse or migration callback that corrupts other members' posts; leaking that a gated block exists beyond what the page already shows.
- Low: denial of service needing an admin, rendering glitches with no security effect, hardening with no demonstrated exploit.
- Administrators are fully trusted. Toolbar and embed settings are admin choices.

## Anything to leave alone
- External images by `#url` in `IMG` are allowed, as in Flarum's Markdown; that alone is not a finding.
- The formatter staying registered when another editor is enabled is intentional, so old posts keep rendering.
- The locked message in the reply gate is a translated token, replaced again client-side; its wording is not a finding.
