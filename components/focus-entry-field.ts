/** Reveal the validation message with its field when an action bar covers the bottom of the viewport. */
export function focusEntryField(field: HTMLElement | null) {
  if (!field) return;
  field.focus();
  // Measure after React renders the message and WebKit finishes scrolling to the field.
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    if (document.activeElement !== field) return;
    const viewport = window.visualViewport;
    const gutter = 8;
    const header = document.querySelector<HTMLElement>('header[data-focus-obstacle="top"]');
    const footer = field.closest("form")?.parentElement?.querySelector<HTMLElement>('[data-focus-obstacle="bottom"]');
    const top = Math.max(viewport?.offsetTop ?? 0, header?.getBoundingClientRect().bottom ?? 0) + gutter;
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const footerBounds = footer?.getBoundingClientRect();
    const footerPosition = footer ? getComputedStyle(footer).position : undefined;
    const footerCoversBottom = footerPosition === "fixed" ||
      (footerPosition === "sticky" && footerBounds && footerBounds.bottom >= viewportBottom - 1);
    const footerTop = footerCoversBottom && footerBounds ? footerBounds.top : viewportBottom;
    const bottom = Math.min(viewportBottom, footerTop) - gutter;
    const bounds = field.getBoundingClientRect();
    const feedback = document.getElementById(`${field.id}-error`);
    const feedbackBottom = feedback?.getBoundingClientRect().bottom ?? bounds.bottom;
    const roomAbove = bounds.top - top;
    const scrollBy = roomAbove < 0 ? roomAbove : Math.min(roomAbove, Math.max(0, feedbackBottom - bottom));
    if (scrollBy) window.scrollBy({ top: scrollBy, behavior: "instant" });
  }));
}
