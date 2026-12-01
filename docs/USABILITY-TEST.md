# MathPad first-use study

Status: human protocol ready; independent Luna agent walkthroughs and retests
completed. See [the agent review](USABILITY-AGENT-REVIEW.md) for observed results. No human
participant sessions have been conducted or reported. Browser checks and agent
walkthroughs verify workflows and reveal usability concerns; they do not establish
that first-time human users understand the product.

For the paired MathPad/Corca study, use [Can someone edit the fraction they see?](./EDITOR-COMPARISON.md).
It covers reading, replacing a nested denominator, grouping terms, and undoing the edit in each editor.

## Audience and setup

Recruit five people who have never used MathPad: three students or people who
regularly calculate everyday quantities, and two occasional calculator users.
Include at least two phone sessions and one participant who mainly uses a keyboard.
Allow 15–20 minutes per person. Use a fresh browser profile, the participant's
preferred decimal setting, and invented data. Do not clear their normal browser's
site data. Ask permission before recording; written anonymous notes are sufficient.

Opening script: “We're testing the app, not you. Please say what you expect to
happen and what you're looking for. I'll mostly watch. You can stop at any time.”
Do not explain `=>`, direct users to Examples, or demonstrate the interface first.
Do not give hints until the participant asks or two minutes have passed. Record
any hint verbatim and count that task as assisted.

## Tasks

1. **First answer:** “Four tickets cost 12.50 each. Use this app to find the total.”
   Observe whether the person starts from the example, writes their own line,
   notices the answer, and understands what `=>` does. Ask what was saved.
2. **Change an input:** “Now you need five tickets. Update the total.”
   Success: 62.50, without calculating separately. Observe whether variable reuse
   and editable notation are discoverable. Ask how they would check the work.
3. **Discover a feature:** “Find how many miles are in five kilometres.”
   Success: finds an example or writes a supported conversion; can explain
   whether choosing the example changes the current notebook or replaces it.
4. **Recover from a mistake:** “Calculate `squrt(81)` and get it working.”
   Success: notices the error, corrects it or uses the suggested fix, sees 9.
5. **Understand limits:** “Would you use this for a current currency exchange
   quote? Find something in the app that helps you decide.”
   Success: discovers the fixed-rate limitation. Also ask whether every equation
   solver result is exact and whether it necessarily lists every solution.
6. **Keep work:** “Keep a copy you could restore after losing this browser's data.”
   Success: downloads a backup. Ask what happens if they clear site data, open
   the app on another device, or send a share link containing a local photo.
   If time allows, import that backup into a second disposable browser profile.

Avoid teaching through task wording. Record the first attempted path, abandoned
paths, unexpected actions, and the participant's own words.

## Measures and decision rules

| Measure | Target before calling onboarding intuitive |
| --- | --- |
| First correct answer | At least 4/5 unassisted within 90 seconds |
| Update the input | At least 4/5 unassisted within 60 seconds |
| Find a conversion | At least 4/5 unassisted within 90 seconds |
| Recover from the typo | At least 4/5 unassisted within 60 seconds |
| Understand storage and sharing | All 5 can describe browser-only saving after exploring help |
| Complete a backup | At least 4/5 unassisted within 90 seconds |

After each task ask, “How easy was that, from 1 (very difficult) to 7 (very easy)?”
At the end ask: “What did you expect to work differently?”, “What would you use
this for?”, and “What would stop you trusting an answer?”

Five sessions reveal problems, not statistically reliable population estimates.
Treat the targets as release decisions for this iteration, not marketing claims.

## Observation worksheet

Copy one row per participant and task. Leave unobserved fields blank.

| Participant ID / device | Task | Seconds | Unassisted / assisted / failed | Ease 1–7 | First path / quote | Hint supplied | Issue severity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

Severity: critical = lost work or misleading result; major = blocked or requires
help; minor = hesitation but self-recovery. Link each finding to a specific
observation. Fix critical issues before any further recruitment, then retest.
Prioritize repeated major issues before adding features.

## Current evidence

Automated coverage checks the first calculation, example search and insertion,
help, backup access, desktop and mobile layouts, keyboard operation, and axe
accessibility rules. These are implementation checks. Participant ease scores,
completion times, observations, and study conclusions remain uncollected.
