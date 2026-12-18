<?php

namespace ErnestDefoe\Scribe\Tests\integration\api;

use Carbon\Carbon;
use Flarum\Discussion\Discussion;
use Flarum\Formatter\Formatter;
use Flarum\Post\CommentPost;
use Flarum\Testing\integration\RetrievesAuthorizedUsers;
use Flarum\Testing\integration\TestCase;
use Flarum\User\User;
use PHPUnit\Framework\Attributes\Test;

/**
 * Markdown written by anything other than Scribe's editor (chat messages, bots,
 * API clients, other extensions) renders while flarum/markdown is off
 * (MissGamerz, ernestdefoe.online d/334), and nothing else changes.
 */
class MarkdownFromOtherWritersTest extends TestCase
{
    use RetrievesAuthorizedUsers;

    /** What ramon/chat's discussion announcement writes, as in the report. */
    private const ANNOUNCEMENT = "**[testing](/d/43)**\n\nALERT this is a test ALERT this is a test";

    private function seed(): void
    {
        $this->prepareDatabase([
            User::class => [$this->normalUser()],
            Discussion::class => [
                ['id' => 1, 'title' => 'Downloads', 'created_at' => Carbon::now()->subDay(), 'user_id' => 2, 'first_post_id' => null, 'comment_count' => 0],
            ],
        ]);
    }

    private function post(string $content): string
    {
        $response = $this->send($this->request('POST', '/api/posts', [
            'authenticatedAs' => 2,
            'json' => ['data' => ['type' => 'posts', 'attributes' => ['content' => $content], 'relationships' => ['discussion' => ['data' => ['type' => 'discussions', 'id' => '1']]]]],
        ]));
        $this->assertSame(201, $response->getStatusCode(), (string) $response->getBody());

        return json_decode((string) $response->getBody(), true)['data']['attributes']['contentHtml'];
    }

    #[Test]
    public function markdown_an_extension_writes_renders_with_markdown_off(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->seed();
        $this->app();

        // The way an extension or a bot posts: server side, no editor involved.
        $post = new CommentPost();
        $post->discussion_id = 1;
        $post->user_id = 2;
        $post->created_at = Carbon::now();
        $post->setContentAttribute(self::ANNOUNCEMENT, User::query()->findOrFail(2));
        $post->save();
        $html = CommentPost::query()->findOrFail($post->id)->formatContent();

        $this->assertStringContainsString('<strong><a href="/d/43"', $html);
        $this->assertStringContainsString('>testing</a></strong>', $html);
        $this->assertStringContainsString('ALERT this is a test', $html);
        $this->assertStringNotContainsString('**', $html);
        $this->assertStringNotContainsString('](', $html);
    }

    #[Test]
    public function markdown_sent_through_the_api_renders_too(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->seed();

        $html = $this->post("# Heading\n\n- one\n- two\n\n> quoted _text_ and `code`");

        $this->assertStringContainsString('<h1>Heading</h1>', $html);
        $this->assertMatchesRegularExpression('~<ul><li>one</li>\s*<li>two</li></ul>~', $html);
        $this->assertStringContainsString('<blockquote>', $html);
        $this->assertStringContainsString('<em>text</em>', $html);
        $this->assertStringContainsString('<code>code</code>', $html);
    }

    #[Test]
    public function asterisks_typed_in_scribe_stay_literal(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->seed();

        $html = $this->post('<p>2 **times** 3 and [not](a link) _either_</p>');

        $this->assertSame('<p>2 **times** 3 and [not](a link) _either_</p>', $html);
    }

    #[Test]
    public function scribe_html_parses_exactly_as_before(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->seed();

        // A picture first (as in the report's own post), a figure, a list and a table.
        $html = $this->post('<img src="https://example.com/a.png" alt=""><figure data-align="center" class="Scribe-imgAlign"><img src="https://example.com/b.png"></figure><ul><li><p>one</p></li></ul><p>a <strong>b</strong></p>');

        $this->assertStringStartsWith('<img src="https://example.com/a.png"', $html);
        $this->assertStringNotContainsString('<p><img', $html);
        $this->assertStringContainsString('<ul><li><p>one</p></li></ul><p>a <strong>b</strong></p>', $html);
    }

    #[Test]
    public function an_autolink_at_the_start_is_still_markdown(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->seed();

        $html = $this->post('<https://example.com> is **bold**');

        $this->assertStringContainsString('<strong>bold</strong>', $html);
        $this->assertStringContainsString('href="https://example.com"', $html);
    }

    #[Test]
    public function markdown_cannot_smuggle_html_past_the_vocabulary(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->seed();

        $html = $this->post('**hi** <script>alert(1)</script> [x](javascript:alert(1))');

        $this->assertStringContainsString('<strong>hi</strong>', $html);
        $this->assertStringNotContainsString('<script', $html);
        $this->assertStringNotContainsString('href="javascript', $html);
    }

    #[Test]
    public function the_editor_side_never_ships_litedown_in_forum_js(): void
    {
        $this->extension('ernestdefoe-scribe');
        $this->app();

        $js = $this->app()->getContainer()->make(Formatter::class)->getJs();

        $this->assertStringNotContainsString('Litedown', $js);
    }

    #[Test]
    public function nothing_changes_when_flarum_markdown_is_enabled(): void
    {
        $this->extension('flarum-markdown', 'ernestdefoe-scribe');
        $this->seed();

        $html = $this->post(self::ANNOUNCEMENT);

        // flarum/markdown's own paragraphs: Scribe left Litedown to it.
        $this->assertStringContainsString('<p><strong><a href="/d/43"', $html);
        $this->assertStringContainsString('<p>ALERT this is a test ALERT this is a test</p>', $html);
    }
}
