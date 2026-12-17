<?php

namespace ErnestDefoe\Scribe\Tests\integration\api;

use Flarum\Formatter\Formatter;
use Flarum\Testing\integration\RetrievesAuthorizedUsers;
use Flarum\Testing\integration\TestCase;
use Flarum\User\User;
use Illuminate\Contracts\View\Factory;
use PHPUnit\Framework\Attributes\Test;

/**
 * Scribe 1.6.7 handed email views a formatter that sent everything but
 * convert() to the POST formatter. Core's mail formatter has helpers the post
 * formatter lacks (htmlToPlain, plainToHtml), so every plain-text email part
 * failed, and an extension decorating the formatter (ernestdefoe/maintenance)
 * made no difference (ernestdefoe.online, 2026-12-17).
 */
class MailLinksCoreHelpersTest extends TestCase
{
    use RetrievesAuthorizedUsers;

    protected function setUp(): void
    {
        parent::setUp();

        $this->extension('ernestdefoe-scribe');
        $this->prepareDatabase([User::class => [$this->normalUser()]]);
    }

    /** A decorator like Maintenance's: a Formatter subclass with nothing extra. */
    private function decorateFormatter(): void
    {
        $container = $this->app()->getContainer();
        $real = $container->make(Formatter::class);
        $container->instance(Formatter::class, new class($real) extends Formatter {
            public function __construct(private Formatter $inner)
            {
            }

            public function convert(?string $content): string
            {
                return $this->inner->convert($content);
            }
        });
    }

    private function views(): Factory
    {
        return $this->app()->getContainer()->make(Factory::class);
    }

    #[Test]
    public function the_plain_text_part_of_a_notification_renders(): void
    {
        $this->decorateFormatter();

        $text = $this->views()->make('mail::plain.notification', [
            'user' => User::find(2),
            'type' => 'Post mentioned',
            'forumTitle' => 'Board',
            'unsubscribeLink' => 'https://forum.test/notifications/unsubscribe/2/abc',
            'settingsLink' => 'https://forum.test/settings',
            'body' => 'Hello <b>there</b>',
        ])->render();

        // Values stay masked until core sends the message; the text around them is what matters here.
        $this->assertStringContainsString('unsubscribe here:', $text);
        $this->assertStringContainsString('Hello there', $text);
        $this->assertStringNotContainsString('<b>', $text, 'htmlToPlain ran');
    }

    #[Test]
    public function core_mail_helpers_are_answered_and_convert_still_links(): void
    {
        $this->decorateFormatter();

        $html = $this->views()->make('mail::html.notification', [
            'user' => User::find(2),
            'type' => 'Post mentioned',
            'unsubscribeLink' => 'https://forum.test/u',
            'settingsLink' => 'https://forum.test/settings',
            'body' => 'Hello',
        ])->render();
        $this->assertStringContainsString('<a href="https://forum.test/u">unsubscribe here</a>', $html);

        $formatter = new \ErnestDefoe\Scribe\Mail\MailLinks($this->app()->getContainer()->make(Formatter::class));
        $this->assertSame('a & b', $formatter->htmlToPlain('<p>a &amp; b</p>'));
        $this->assertStringContainsString('<a href="https://x.test"', $formatter->plainToHtml('see https://x.test'));
    }
}
