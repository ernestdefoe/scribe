<?php

namespace ErnestDefoe\Scribe\Mail;

use Flarum\Formatter\Formatter;
use Flarum\Mail\SafeSubstitution;

/**
 * The formatter email views get, on a forum that writes with Scribe.
 *
 * Core writes the links in its email footers as Markdown, "[unsubscribe
 * here]({unsubscribeLink})", and turns them into HTML with the POST formatter.
 * Scribe lets a forum uninstall flarum/markdown, and then nothing knows that
 * syntax: every notification arrives with "[unsubscribe here](https://…)" as
 * dead text (mabioca, ernestdefoe.online d/103 #17).
 *
 * So after the real formatter has run, a "[text](url)" it left behind becomes a
 * link. It runs while core's mail translator still holds each value behind a
 * marker, so a member's name or email can never turn into a link of its own;
 * only the string's own Markdown does. The address must be http(s) or mailto.
 * Where flarum/markdown is enabled it has already made the links and this
 * finds nothing to do.
 */
class MailLinks
{
    private const LINK = '/\[([^\[\]<>]+)\]\(([^\s()<>"\']+)\)/';

    public function __construct(
        private readonly Formatter $formatter
    ) {
    }

    public function convert(?string $content): string
    {
        $html = preg_replace_callback(self::LINK, function (array $m): string {
            $url = html_entity_decode(SafeSubstitution::restore($m[2], false), ENT_QUOTES | ENT_HTML5);

            return preg_match('~^(https?://|mailto:)~i', $url) ? '<a href="'.e($url).'">'.$m[1].'</a>' : $m[0];
        }, $this->formatter->convert($content));

        return SafeSubstitution::restore((string) $html);
    }

    /**
     * Anything else an email view reaches for goes to the real formatter.
     *
     * @param array<mixed> $arguments
     */
    public function __call(string $method, array $arguments): mixed
    {
        return $this->formatter->$method(...$arguments);
    }
}
