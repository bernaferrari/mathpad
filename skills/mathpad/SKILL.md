---
name: mathpad
description: Write, check, explain and share editable MathPad notebooks for math exercises, unit conversions or what-if calculations. Use when the user requests MathPad or an interactive math notebook.
---

# MathPad

Use the MathPad MCP tools or the CLI (`pnpm mathpad` in a checkout, `mathpad` when installed). Prefer local execution for private inputs. Remote MCP receives the submitted source.

- Look up unfamiliar syntax with `search_reference` or `mathpad docs <keyword>`. For worked starter notebooks use `mathpad examples physics` or the resource `mathpad://docs/examples.md`.
- Start with a heading and adjustable inputs. Define each name above its first use. Use decimal points, explicit units and `//` for explanations. End requested answers with `=>` and leave the right side empty.
- Run the complete source through `evaluate` with `source` or pipe it to `mathpad run - --json`. Check the answer count and units as well as errors. A valid note can silently produce no answer. Correct errors using the one-based line numbers and rerun.
- Use `explain` with `expression` for a single calculation or `source` for dependent lines. Keep approximation marks and numerical search notices. Prefer exact metadata over rounded display values.
- For an editable link use `create_notebook` or `mathpad share - --origin <site>`. Anyone with the link can recover all source, including comments. Keep private details out of shared examples. A localhost link only works where the app is running. When no reachable site is configured, provide the verified source for import.

```text
# Average speed
distance = 420 km
duration = 6 hr
// Change duration to try another journey.
distance / duration =>
```
