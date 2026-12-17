<?php

namespace ErnestDefoe\Scribe\Mail;

use Flarum\Formatter\Formatter;
use Flarum\Foundation\AbstractServiceProvider;
use Illuminate\Contracts\View\Factory;
use Illuminate\Contracts\View\View;

/**
 * Hands email views {@see MailLinks} as their formatter. Core shares its own
 * the same way, for the same views (its `mail::` namespace and any view with
 * "email" in its name); this composer runs after core's and replaces it.
 */
class MailLinksProvider extends AbstractServiceProvider
{
    public function boot(Factory $views): void
    {
        $formatter = null;

        $views->composer('*', function (View $view) use (&$formatter) {
            $name = $view->name();

            if (str_starts_with($name, 'mail::') || str_contains($name, 'email')) {
                $view->with('formatter', $formatter ??= new MailLinks($this->container->make(Formatter::class)));
            }
        });
    }
}
