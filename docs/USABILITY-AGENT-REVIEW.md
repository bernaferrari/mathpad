# Independent Luna usability walkthroughs

Date: 2026-10-26. Two fresh `gpt-6-luna` agents independently used the built app
through its rendered interface. They received task goals without source code,
test scripts, or navigation instructions. Desktop used Chromium; phone used an
iPhone 15 WebKit context. Neither agent edited source or used editor/storage APIs
to complete tasks. Browsers were closed after the sessions.

These are agent simulations. They provide reproducible usability findings,
not evidence of first-time human comprehension, satisfaction, or population-wide
completion rates. Real software-keyboard ergonomics were not reproduced by
headless phone emulation. No human participants have been tested.

## Observed task outcomes before fixes

| Task                      | Desktop Luna                                                       | Phone Luna                                                         |
| ------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| First calculation         | Starter total 50 was visible                                       | One-click calculation returned 42                                  |
| Change an input           | Failed: clicking displayed quantity then replacing it merged lines | Created and edited a named value successfully                      |
| Inspect working           | Highlighted answer unfolded the calculation                        | First-answer guidance was understood                               |
| Discover another feature  | Found conversion example; result 3.1069 miles                      | Found average example; result 18; existing work remained           |
| Correct a typo            | Used suggested sqrt fix; result 9                                  | Not separately tested                                              |
| Explain numerical limits  | Found fixed currency rates and numerical solver limitations        | Found syntax and accuracy disclosures                              |
| Explain saving and photos | Downloaded a backup                                                | Correctly identified browser-only saving and text-only share links |
| Keep/restore work         | Downloaded backup                                                  | Downloaded backup; located Import through All commands             |

No elapsed-time or ease scores were collected; none are inferred.

## Findings and changes

| Finding                                                                                                      | Severity / evidence                                                                                | Change and verification                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Clicking a displayed number and pressing Backspace could delete a paragraph boundary instead of that number. | Blocker. Desktop screenshot `luna-desktop-change-number.png`; starter's quantity-edit task failed. | Number clicks now select the recorded source range. Browser regression replaces 4 with 5 while preserving price and obtaining total 62.5. Horizontal dragging remains covered. |
| Phone header truncated the welcome notebook title.                                                           | Moderate. Phone screenshot `luna-mobile-welcome.png`.                                              | Phone header now gives the title its own row; toolbar actions occupy a second row. Browser check requires the complete welcome title to fit.                                   |
| The horizontal keypad showed clipped controls with no cue that more keys were available.                     | Moderate. Phone observed keys extending beyond the visible toolbar.                                | Added a labeled More math keys control and a swipe label. The control scrolls to reveal the remaining keys; browser check reaches Pi.                                          |
| Numerical limits and photo/sharing information required scrolling through Examples.                          | Minor. Phone agent found the information, but noted the discovery burden.                          | Added Calculation limits and Saving and sharing shortcuts immediately below search. They reveal/focus the relevant content without changing notebooks.                         |

## Evidence

Screenshots were saved under `test-results/luna-desktop-*.png` and
`test-results/luna-mobile-*.png` during the walkthroughs. Test artifacts are
local and ignored by Git. The agent observations above preserve the findings
without depending on those temporary files.

Both agents repeated their affected tasks against the updated build and
confirmed their fixes. Desktop verified both direct replacement and Backspace
then typing; price stayed 12.50, quantity became 5, and total became 62.5.
Phone verified the full title, the in-bounds 44 × 44 More math keys control,
all remaining keys after activation, and the two help shortcuts below search.

Preserved post-fix screenshots:

- [Desktop quantity replacement](usability/desktop-number-edit.png)
- [Phone first use](usability/mobile-first-use.png)

Automated regression checks also cover the exact reported paths. Extending a
text selection with Shift+ArrowRight can include a paragraph boundary; replacing
that deliberately extended selection joins the selected paragraphs, as expected
in a text editor. This was distinguished from the original incorrect caret placement.

## Performance follow-up

The 400-line browser benchmark exposed an early-edit slowdown during parallel
checks (50.3–59.5 ms median, against the existing 50 ms target). In isolation,
the median was 46.2 ms. A browser probe showed that editing an early comment
recreated all 300 math widgets even though their expressions were unchanged.

The fix preserves widget DOM when only earlier source positions change and
resolves number/answer source positions when they are used. The isolated
benchmark then measured 17.7 ms for early edits and 16.4 ms for end edits.
A browser regression also checks number replacement and answer expansion after
editing an earlier comment. These are measurements of this fixture on this
machine, not a claim about all devices or notebooks.

## Further refinement: safe examples and continuity

Both Luna agents repeated the updated flows in fresh contexts on 2026-10-26.
Desktop verified that inserting the discount example twice used `price_2` and
`price_3`, each returned 30, and the original price 12.50, quantity 4 and total 50
were unchanged. A function example used `f_2`, returned 46, and preserved the
user's `f(3) = 30`. Searches for “convert temperature” and “standard deviation”
both found their intended examples.

Phone verified the first guided edit to 48 and the “You've got it” confirmation.
Searching “how do I convert temperature” returned one example. Saving and sharing
then Back to examples preserved the query and restored visible input focus.
The agent checked Tab navigation through the help section and found no focus trap.
The temporary jump away from search was noted; the return control remained visible.

- [Desktop: existing values preserved](usability/desktop-safe-examples.png)
- [Phone: query retained after help](usability/mobile-example-navigation.png)

Additional regression coverage checks diagram interpolations and labels during
name changes, function-call casing, unused suffixes, and solving for an explicit
variable that already has a value in the notebook.
