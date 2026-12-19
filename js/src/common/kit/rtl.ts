/**
 * Right-to-left helpers for position, scroll and key math. Flarum 2.1 sets dir="rtl" on <html> for an RTL
 * locale; CSS follows on its own when it uses logical properties, JS that reads left/right does not.
 *
 * Direction-neutral already (leave as is): pointer deltas (clientX - startX), a drag ghost placed at its own
 * getBoundingClientRect().left, hit tests against rects, scrollLeft += delta where the delta came from rects.
 * Needs these: anything that treats scrollLeft as "distance from the start" (it is 0 at the start and goes
 * NEGATIVE in RTL, in Chrome, Firefox and Safari alike), offsetLeft compared with scrollLeft, "next" mapped to
 * ArrowRight or a swipe to the left, a tap on the right third meaning forward.
 */

/** Whether el (default: the page) lays out right to left. */
export function isRtl(el?: Element | null): boolean {
  const node = el || document.documentElement;
  return getComputedStyle(node).direction === 'rtl';
}

/** 1 in LTR, -1 in RTL: multiply an x delta "toward the inline end" by it. */
export function inlineSign(el?: Element | null): 1 | -1 {
  return isRtl(el) ? -1 : 1;
}

/** How far a scroller has moved from its inline start (always >= 0, both directions). */
export function scrollStart(el: Element): number {
  return Math.abs(el.scrollLeft);
}

/** How far a scroller can still move toward its inline end. */
export function scrollRemaining(el: Element): number {
  return Math.max(0, el.scrollWidth - el.clientWidth - scrollStart(el));
}

/** Scroll to a distance from the inline start (the value scrollStart reads back). */
export function setScrollStart(el: Element, distance: number, behavior: ScrollBehavior = 'auto'): void {
  el.scrollTo({ left: inlineSign(el) * distance, behavior });
}

/** Scroll by a distance toward the inline end (negative: toward the start). */
export function scrollInline(el: Element, distance: number, behavior: ScrollBehavior = 'auto'): void {
  el.scrollBy({ left: inlineSign(el) * distance, behavior });
}

/** Distance of rect's inline-start edge from box's inline-start edge (offsetLeft that works both ways). */
export function fromStart(rect: DOMRect, box: DOMRect, el?: Element | null): number {
  return isRtl(el) ? box.right - rect.right : rect.left - box.left;
}

/**
 * An arrow key as a step along the reading order: 1 = next (toward the inline end), -1 = previous, 0 = not a
 * left/right arrow. ArrowLeft is "next" in RTL. Use for lists, tabs, carousels and pages; keep physical keys for
 * things that do not mirror (a map, a canvas, a game world).
 */
export function arrowStep(key: string, el?: Element | null): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
  const toEnd = key === 'ArrowRight' ? 1 : -1;
  return (toEnd * inlineSign(el)) as 1 | -1;
}

/** A horizontal swipe (dx = endX - startX) as a step: 1 = next. A swipe toward the start edge shows what comes next. */
export function swipeStep(dx: number, el?: Element | null): 1 | -1 {
  return ((dx < 0 ? 1 : -1) * inlineSign(el)) as 1 | -1;
}
