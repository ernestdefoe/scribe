<?php

namespace ErnestDefoe\Scribe\Tests\integration\api;

use Flarum\Testing\integration\RetrievesAuthorizedUsers;
use Flarum\Testing\integration\TestCase;
use Flarum\User\User;
use Illuminate\Contracts\View\Factory;
use PHPUnit\Framework\Attributes\Test;

/**
 * Core's notification email footer, on a forum with Scribe and without
 * flarum/markdown (mabioca, ernestdefoe.online d/103 #17).
 */
class MailLinksTest extends TestCase
{
    use RetrievesAuthorizedUsers;

    protected function setUp(): void
    {
        parent::setUp();

        $this->extension('ernestdefoe-scribe');
        $this->setting('forum_title', 'Board [x](https://evil.example)');
        $this->prepareDatabase([User::class => [$this->normalUser()]]);
    }

    private function footer(): string
    {
        $views = $this->app()->getContainer()->make(Factory::class);
        $user = User::find(2);

        return $views->make('mail::html.notification', [
            'user' => $user,
            'type' => 'Post mentioned',
            'unsubscribeLink' => 'https://forum.test/notifications/unsubscribe/2/abc?x=1&y=2',
            'settingsLink' => 'https://forum.test/settings',
            'body' => 'Hello',
        ])->render();
    }

    #[Test]
    public function footer_links_are_links_without_markdown(): void
    {
        $html = $this->footer();

        $this->assertStringNotContainsString('](https://forum.test', $html, 'raw Markdown link left in the footer');
        $this->assertStringContainsString('<a href="https://forum.test/notifications/unsubscribe/2/abc?x=1&amp;y=2">unsubscribe here</a>', $html);
        $this->assertStringContainsString('<a href="https://forum.test/settings">here</a>', $html);
    }

    #[Test]
    public function a_value_inside_the_string_never_becomes_a_link(): void
    {
        $html = $this->footer();

        // The forum title is a value, so its "[x](…)" stays text inside the forum link.
        $this->assertStringNotContainsString('href="https://evil.example"', $html);
        $this->assertStringContainsString('Board [x](https://evil.example)</a>', $html);
    }
}
