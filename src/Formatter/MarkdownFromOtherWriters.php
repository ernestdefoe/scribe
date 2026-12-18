<?php

namespace ErnestDefoe\Scribe\Formatter;

use ErnestDefoe\Scribe\Formatter\Markdown\Configurator as Markdown;
use Flarum\Extension\ExtensionManager;
use s9e\TextFormatter\Configurator;
use s9e\TextFormatter\Configurator\RulesGenerators\ManageParagraphs;
use s9e\TextFormatter\Parser;

/**
 * Markdown keeps working for everything that is NOT Scribe's editor.
 *
 * Scribe asks admins to disable flarum/markdown, and the formatter is shared:
 * chat messages, bot posts, API clients and other extensions' composers all
 * write Markdown into it. With Markdown gone they showed as written, e.g. a
 * ramon/chat announcement read `**[testing](/d/43)**` (MissGamerz,
 * ernestdefoe.online d/334).
 *
 * So, only while flarum/markdown is NOT enabled, Litedown is loaded too, and
 * each parse picks one:
 *
 * - text that OPENS with an HTML element is Scribe's editor (TipTap's output
 *   always starts with one): Litedown is off, so a member who types `**`
 *   keeps their asterisks, exactly as before;
 * - anything else is Markdown, the way it would have been read with
 *   flarum/markdown on.
 *
 * Where flarum/markdown is enabled it owns Litedown and none of this runs.
 *
 * 🚨 Litedown's paragraph rules (ManageParagraphs) are kept OUT. They apply to
 * every tag, not just Markdown, and would wrap the images and figures in
 * Scribe's HTML in extra <p> elements (measured on the editor fixtures).
 * Without them a blank line in Markdown renders as two line breaks instead of
 * a new paragraph, which reads the same.
 */
class MarkdownFromOtherWriters
{
    /** Set on the parser when Scribe, not flarum/markdown, loaded Litedown. */
    public const FLAG = 'scribeMarkdown';

    /** An opening element: `<p>`, `<img src…>`, `<br/>`; never an autolink like `<https://…>`. */
    private const OPENS_WITH_ELEMENT = '~^\s*<[a-z][a-z0-9-]*[\s/>]~i';

    public function __construct(private readonly ExtensionManager $extensions)
    {
    }

    public function __invoke(Configurator $config): void
    {
        if ($this->extensions->isEnabled('flarum-markdown') || isset($config->Litedown)) {
            return;
        }

        $hadParagraphs = $this->hasParagraphRules($config);

        $config->plugins['Litedown'] = new Markdown($config);

        if (! $hadParagraphs) {
            foreach ($config->rulesGenerator as $i => $generator) {
                if ($generator instanceof ManageParagraphs) {
                    unset($config->rulesGenerator[$i]);
                }
            }
        }

        $config->registeredVars[self::FLAG] = true;
    }

    /** The parse callback: Markdown for everything but Scribe's own HTML. */
    public static function parse(Parser $parser, mixed $context, string $text): string
    {
        if (! empty($parser->registeredVars[self::FLAG])) {
            // The parser is reused for every parse in a request: always set it, both ways.
            preg_match(self::OPENS_WITH_ELEMENT, $text)
                ? $parser->disablePlugin('Litedown')
                : $parser->enablePlugin('Litedown');
        }

        return $text;
    }

    private function hasParagraphRules(Configurator $config): bool
    {
        foreach ($config->rulesGenerator as $generator) {
            if ($generator instanceof ManageParagraphs) {
                return true;
            }
        }

        return false;
    }
}
