<?php

namespace ErnestDefoe\Scribe\Formatter\Markdown;

use s9e\TextFormatter\Plugins\Litedown\Configurator as LitedownConfigurator;

/**
 * s9e's Litedown, server side only.
 *
 * Markdown here is for text other extensions write (see
 * {@see \ErnestDefoe\Scribe\Formatter\MarkdownFromOtherWriters}); Scribe's own
 * editor never needs it in the browser. Leaving the JavaScript parser out keeps
 * about 5KB (gzipped) off forum.js, which every visitor downloads on every page.
 *
 * s9e names the PHP parser after this class, hence {@see Parser} beside it.
 */
class Configurator extends LitedownConfigurator
{
    public function getJSParser()
    {
        return null;
    }
}
