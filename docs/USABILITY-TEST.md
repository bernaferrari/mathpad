# MathPad first-use study

Status: human protocol ready; independent Luna agent walkthroughs and retests
completed. See [the agent review](USABILITY-AGENT-REVIEW.md) for observed results. No human
participant sessions have been conducted or reported. Browser checks and agent
walkthroughs verify workflows and reveal usability concerns; they do not establish
that first-time human users understand the product.

For the paired MathPad/Corca study, use [Can someone edit the fraction they see?](./EDITOR-COMPARISON.md).
It covers reading, replacing a nested denominator, grouping terms, and undoing the edit in each editor.

## Audience and setup

Recruit five adult students who have never used MathPad. Include at least
two phone sessions and one participant who mainly uses a keyboard. Allow
15–20 minutes per person. Ask them to bring a calculation they do in class
or everyday life, and use invented values if it contains personal data.
Use a fresh browser profile and the participant's preferred decimal setting.
Ask permission before recording. Anonymous written notes are sufficient.

Opening script: “We're testing the app, not you. Please say what you expect to
happen and what you're looking for. I'll mostly watch. You can stop at any time.”
Do not explain `=>`, direct users to Examples, or demonstrate the interface first.
Do not give hints until the participant asks or two minutes have passed. Record
any hint verbatim and count that task as assisted.

## Tasks

1. **First answer.** “Use MathPad to work out something from your own notes.”
   If they need a task, give them “Four tickets cost 12.50 each.”
   Observe whether they leave the welcome example, how they ask for their
   first answer, and whether they can repeat that action on another line.
2. **Change an input.** “Change one input and tell me how it affects your
   answer.” For the fallback task, change four tickets to five. Ask them to
   explain the result and find the working.
3. **Discover a feature:** “Find how many miles are in five kilometres.”
   Success: finds an example or writes a supported conversion; can explain
   whether choosing the example changes the current notebook or replaces it.
4. **Recover from a mistake:** “Calculate `squrt(81)` and get it working.”
   Success: notices the error, corrects it or uses the suggested fix, sees 9.
5. **Understand answers.** Ask the participant to evaluate `1/4`, `1/3`,
   `sqrt(2)`, and `solve("exp(x) - 2 = 0")`. Ask what the results mean and
   which they would write as an equality. Ask them to copy one answer and
   explain whether it still means the same thing after pasting.
6. **Keep work:** “Keep a copy you could restore after losing this browser's data.”
   Success: downloads a backup. Ask what happens if they clear site data, open
   the app on another device, or send a share link containing a local photo.
   If time allows, import that backup into a second disposable browser profile.

Avoid teaching through task wording. Record the first attempted path, abandoned
paths, unexpected actions, and the participant's own words.

## Measures and decision rules

| Measure                        | Target before calling onboarding intuitive                                     |
| ------------------------------ | ------------------------------------------------------------------------------ |
| First correct answer           | At least 4/5 unassisted within 90 seconds                                      |
| Update the input               | At least 4/5 unassisted within 60 seconds                                      |
| Find a conversion              | At least 4/5 unassisted within 90 seconds                                      |
| Recover from the typo          | At least 4/5 unassisted within 60 seconds                                      |
| Understand storage and sharing | All 5 can describe browser-only saving after exploring help                    |
| Interpret answer precision     | At least 4/5 can explain the rounded decimal and what numerical search implies |
| Complete a backup              | At least 4/5 unassisted within 90 seconds                                      |

After each task ask, “How easy was that, from 1 (very difficult) to 7 (very easy)?”
At the end ask: “What did you expect to work differently?”, “What would you use
this for?”, and “What would stop you trusting an answer?”

Five sessions reveal problems, not statistically reliable population estimates.
Treat the targets as release decisions for this iteration, not marketing claims.

## Physical phone check

In a fresh notebook on the phone, use its onscreen keyboard to type `1/4`
and show the answer. Tap the rendered denominator, replace it with `5`,
and undo once. Expect the displayed answer to move from 0.25 to 0.2 and
back to 0.25. Record whether the keyboard stays available, the edited part
stays visible, the caret lands on the intended term, and one undo restores
the original expression. Repeat with the phone held in landscape. Record
the device, OS, browser and keyboard used.

A physical smoke test on a Galaxy S25 using Chrome and Microsoft SwiftKey
completed the 0.25 → 0.2 → 0.25 sequence in portrait and landscape. The
software keyboard stayed open. In landscape, it left 72 CSS pixels, so
MathPad now keeps the calculation and the Undo and Show answer controls
in that space. This was an operator check.

## Observation worksheet

Copy one row per participant and task. Leave unobserved fields blank.

| Participant ID / device | Task | Seconds | Unassisted / assisted / failed | Ease 1–7 | First path / quote | Hint supplied | Issue severity |
| ----------------------- | ---- | ------- | ------------------------------ | -------- | ------------------ | ------------- | -------------- |
|                         |      |         |                                |          |                    |               |                |

Severity: critical = lost work or misleading result; major = blocked or requires
help; minor = hesitation but self-recovery. Link each finding to a specific
observation. Fix critical issues before any further recruitment, then retest.
Prioritize repeated major issues before adding features.

## Current evidence

Automated coverage checks the first calculation, example search and insertion,
help, backup access, desktop and mobile layouts, keyboard operation, and axe
accessibility rules. These are implementation checks. Participant ease scores,
completion times, observations, and study conclusions remain uncollected.
