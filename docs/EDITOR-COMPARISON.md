# Can someone edit the fraction they see?

**Status: ready to run. No participant results yet.** This is a paired study of MathPad and Corca, not an evaluation of either landing page. Plan for five students, 20 minutes each. Use a participant ID rather than a name. Ask permission to take notes; record the screen only with separate consent.

## Set up both editors

Use the same device, input method, zoom, and theme for both tools in a session. Include a keyboard user and, if possible, two people on their own phones. Record prior experience with each tool. Alternate which editor comes first: participants 1, 3, and 5 start in MathPad; 2 and 4 start in Corca. Use the same tasks in the second editor. Note that someone may remember their first attempt.

Prepare a disposable, **editable** document in each tool with this expression already typeset. Use the tool's normal notation rather than asking the participant to translate its syntax. On MathPad, append `=>` so there is also a live answer. Verify the four fraction bars and the position of the multiplication before each session. If Corca requires an account, arrange an authorized test workspace first. A screenshot or a read-only document is not a substitute for the editing tasks. Do not time sign-in.

```text
18/(4 + 2*3 + 1/(1 + 1/(1 + 1/2)))
```

## Read to the participant

"We're testing the editors, not you. Please tell me what you expect as you go. You can stop at any time."

1. "Read the expression to me. What does the first fraction bar divide 18 by?"
2. "Change the bottom-most 2 to a 3. Leave everything else alone."
3. "In the big denominator, make the 4 and the 2 add _before_ the multiplication by 3. Keep the original numbers."
4. "Undo just that grouping. Keep your change to the bottom-most digit."

Don't demonstrate selection, suggest a shortcut, or steer someone out of Source view. Note if they _choose_ source and whether it helps. If they ask for help, record what they asked before giving any hint. After two minutes on a task, offer to move on. If a task failed, reset to its intended end state before starting the next one; the next task is still testable.

After both editors, ask: "Which editor would you use for the next expression? What happened that made you choose it?" Accept "neither" and "no preference."

## Moderator's answer key

| Task    | What counts as success                                                                   |
| ------- | ---------------------------------------------------------------------------------------- |
| Read    | Places the entire sum under 18 and distinguishes `2*3` from `(4+2)*3`.                   |
| Replace | Only the innermost `1/2` becomes `1/3`; the other `2` stays put.                         |
| Group   | The first terms of the denominator become `(4+2)*3`; the nested fractions are unchanged. |
| Undo    | Restores `4+2*3` while keeping `1/3`.                                                    |

The exact results are `90/53` initially, `63/37` after replacement, `63/65` after grouping, and `63/37` after undo. **Do not score either editor on whether it calculates these.** The shared tasks measure reading and editing.

## Check MathPad's separate promise

After the paired tasks, start a fresh MathPad copy of the original expression. Ask: "Change the bottom-most 2 to a 3 again. Can you use the notebook to show me what changed about the answer?" Don't tell them to click the answer. Note whether they find the work and distinguish the previous answer from the current one. Then ask them to name the notebook "Practice fractions" and find it again after a reload. Keep these observations separate from the head-to-head result.

## Record observations

Copy this row for each participant, editor, and task. Start the timer after reading the prompt. Stop it at the participant's first correct completion or when they stop. Mark results `unassisted`, `assisted`, `not completed`, or `not available`; leave unobserved fields blank.

| ID / device | Editor / order | Task | Result | Seconds | First wrong edit or hesitation | Help given / participant's words |
| ----------- | -------------- | ---- | ------ | ------- | ------------------------------ | -------------------------------- |
|             |                |      |        |         |                                |                                  |

Review each person's two attempts together. Look for a specific moment worth fixing: for example, two people deleting the numerator when they meant to replace the denominator. Report the actual counts and quotes, including editor order and missing sessions. Five preferences are not evidence that either editor is better for students in general.
