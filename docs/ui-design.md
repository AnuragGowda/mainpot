# Mainpot UI

Mainpot should feel like a clear table ledger. Lead with the task for the current phase. Use the filled charcoal action for the next step, a secondary button for alternatives, and plain text for supporting links. Keep money and status easy to scan with tabular amounts, explicit labels, and text alongside status colors.

## Shared components and spacing

- Use `components/ui/Button`, `Input`, `Select`, `Card`, `Badge` and `Avatar` as the defaults. Use `GameSetupShell` for Create and Join. Prefer their existing variants before adding utility overrides. Keep decorative landing art in its own component styles.
- Use the global surface and ink tokens for foundations and the shared field border and hint tokens for form controls. Preserve the keyboard focus ring when composing a custom control. Use at least 4.5:1 contrast for normal text and 3:1 for boundaries and indicators needed to identify controls. [W3C Text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [W3C Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
- Use the 4 px spacing scale. Start with 8 px inside control groups, 12 px between tightly related form items, 16 px inside phone cards, and 24–32 px to separate major sections. Use `app-touch-row` for custom phone disclosures and choice labels and keep frequent touch targets at least 44 CSS px tall. This is a product target based on the 44-point iOS default. Apply the WCAG minimum and spacing exceptions when evaluating other controls. [Apple Accessibility HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility), [W3C Target Size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- Associate hints and errors with their fields through shared `Input` props. Keep correction beside the field and leave the next action in reach. Explain payment responsibility before asking for confirmation.
- A new fixed or sticky bar that covers page content should declare `data-focus-obstacle="top"` or `data-focus-obstacle="bottom"`. Keep safe-area insets and enough end padding for the final control to scroll clear. `ViewportFocus` uses the bar’s rendered bounds when keyboard or validation focus moves. Surface one transient notice at the top edge. Announce routine updates without a floating notice. [W3C Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), [W3C Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
- Keep the landing example still until requested, provide a persistent pause control during playback, and honor reduced-motion preferences. [W3C Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).

## What CI checks

The existing browser job discovers `tests/e2e/design-regression.spec.ts` through the standard Playwright config. It asserts entry field contrast, phone target size and action placement, unobscured validation focus, useful join correction, and page-width reflow at 320, 390, and 1440 CSS px. It also checks keyboard traversal of a seven-seat room and cash-out form at 390 px, notice placement, and keyboard playback and pause on the landing example. Lint and TypeScript check code conventions. Palette, hierarchy, spacing at other screen sizes, and native-device behavior still need review.

Run the focused suite in a local checkout with browser-local fixtures.

```sh
PLAYWRIGHT_PORT=4311 npm run test:e2e -- tests/e2e/design-regression.spec.ts
```

For a wider review use `npm run test:ui:acceptance` and inspect screenshots at phone and desktop widths. Tab through Create errors and a crowded room, and check cash-outs and results during notifications. On a physical phone check the software keyboard, safe areas, zoom, and whether the frequent actions are reachable with either hand. [W3C Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).
