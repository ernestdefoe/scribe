<?php

namespace ErnestDefoe\Scribe\Mail;

use Flarum\Formatter\Formatter;
use Flarum\Mail\MailFormatter;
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

    /** Core's own mail formatter: everything but convert() goes to it. */
    private readonly MailFormatter $mail;

    public function __construct(
        private readonly Formatter $formatter
    ) {
        $this->mail = new MailFormatter($formatter);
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
     * Anything else an email view reaches for goes to core's mail formatter.
     *
     * 🚨 Not to the post formatter. Core's mail formatter has helpers of its
     * own (htmlToPlain() and plainToHtml() since Flarum 2.0.2), and the
     * post formatter, decorated or not, has neither: Scribe 1.6.7 forwarded
     * them there, and every plain-text email part failed with "Call to
     * undefined method …::htmlToPlain()" (ernestdefoe.online, 2026-12-17).
     * Whatever core's version has, it answers; the rest falls to the formatter.
     *
     * @param array<mixed> $arguments
     */
    public function __call(string $method, array $arguments): mixed
    {
        return method_exists($this->mail, $method)
            ? $this->mail->$method(...$arguments)
            : $this->formatter->$method(...$arguments);
    }
}
