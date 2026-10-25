# What MathPad understands

A notebook is plain lines. Each line is one of:

| Line | Meaning |
|---|---|
| `# Title` | Heading. The first `# ` line names the notebook. |
| `## Section` | Section heading |
| `// anything` | A note — ignored by the math |
| `x = 5` | Give a name a value (no answer shown) |
| `x * 2 =>` | Show the answer after `=>` |
| `total = a + b =>` | Assign **and** show |
| `f(x) = x^2 + 1` | Define a function |

Lines run top to bottom: a name must be defined above the line that uses it.
Anything MathPad can't do confidently is shown as an error with a hint — it
never guesses.

## Numbers and operators

`+ - * /`, `^` (power, right-associative: `2^3^2 = 512`), `%` modulo when spaced
(`17 % 5`), `mod`, `!` factorial (`5!`), brackets, implicit multiplication
(`2x`, `3(4 + 1)`), scientific notation (`6.02e23`). `-2^2` is `-4`, like on paper.

## Decimal point or comma

MathPad follows your language: `3.5` in point countries, `3,5` in comma
countries (switch any time with the `3.5` / `3,5` button at the bottom of the
notebook list).

In **comma mode**, a comma between two digits is a decimal (`12,50`), and `;`
separates list items and arguments: `[7,5; 8; 9,25]`, `round(x; 2)`. A comma
followed by a space still separates (`[1, 2]`). Answers group digits with a
thin space — `12 345,5` — so they can't be misread. A point always works as a
decimal too.

## Percent

`20% of 150`, `150 + 10%` (= 165), `price * (1 - 25%)`.

## Units

Write a unit after a number (`5 km`, `3 hours`) and convert with `in` or `to`:

```
5 km in miles =>
(2 km + 300 m) in m =>
100 km / 2 hr =>
68 F in C =>
```

Length (m, km, cm, mm, mi, ft, in, yd), mass (kg, g, lb, oz), time (s, min,
hr, day, week, month, year), temperature (C, F, K), volume (L, mL, gal), speed
(m/s, km/h, mph, knot), angles (deg, rad) and currency (usd, eur, gbp, jpy, brl —
approximate rates). Plurals and full names work (`miles`, `hours`, `kilograms`).
Adding different kinds of unit (`5 km + 3 kg`) is an error.

## Functions

Math: `sqrt cbrt nthroot abs round floor ceil exp ln log sin cos tan asin acos atan`
(radians; `sin(30 deg)` for degrees). Lists: `[1, 2, 3]`, `sum mean median mode
stdev variance min max len sort`. Calculus: `deriv(f, x)`, `integrate(f, a, b)`.
Algebra: `solve("2x + 3 = 11")`, `solve("x^2 - 9 = 0")` (both roots).
Dates: `today + 3 days`.

## Suggestions and Greek letters

Start typing a word and MathPad suggests functions, units, constants and the
names you've defined — by spelling or by meaning (`average` finds `mean`,
`root` finds `sqrt`). Each shows a live example. ↑↓ to choose, Enter or Tab to
insert, Esc to close, or just keep typing. After a number or `in`, units come
first.

Greek names are shown as symbols: `theta = 30` displays as θ = 30. The text
stays plain, so you can type it on any keyboard; the name you're editing shows
as typed.

## Diagrams

Write any Mermaid diagram in a fenced block (the same syntax GitHub and
Obsidian use). It's drawn when the caret is elsewhere; click it to edit, with a
live preview underneath.

````
```mermaid
pie title Monthly spending
  "Rent" : ${rent}
  "Food" : ${food}
```
````

`${…}` takes any expression from your notebook — `${rent}`, `${left / 2}` — and
fills in its current value, so dragging a number redraws the chart. Diagram
lines are never evaluated as math. In comma-decimal mode, diagram text is left
exactly as you wrote it.

## Images

An image is a line of its own: `![caption](local:…)` for pictures added to
this notebook, or `![caption](https://…)` for web images. Paste, drop, or use
the image button (on phones it offers the camera). Pictures are stored on your
device and resized to a sensible size; web images load only after you click,
so a shared notebook can't track who opens it. Share links can't carry photos
— back up instead.

## Evaluation limits

Calculations run locally. `fetch(...)` and remote `read_csv(...)` requests are
unsupported; they report an error without contacting a server. `read_csv(...)`
can still read CSV text pasted into its argument. Define constants as notebook
variables (`gravity = 9.81`); `const(...)` and `unit(...)` cannot change vocabulary
shared by other notebooks. Share links contain at most
1 MB of notebook data; use a text download or backup for larger notebooks.

An assignment with an error clears that variable for the lines below it. For
example, after `x = 5` followed by `x = missing`, `x * 2 =>` reports an undefined
variable instead of quietly showing an answer based on the old value of `x`.

## Backups

The shield at the bottom of the notebook list backs up every notebook and
image to one `.json` file, and imports backups or `.md`/`.txt` files — or drop
them anywhere on the page. Importing never overwrites: notebooks already here
are skipped and changed ones are kept as copies.

## Show your work

Click any answer to unfold the steps: the formula, the formula with values
plugged in, and the result. Calls to your own functions are expanded through
their definition. **Copy LaTeX** under the steps copies them as an `aligned`
block for Overleaf or a lab report. **Print** (⌘P) unfolds every answer, so a printed or PDF
notebook shows the working.

## Solving, step by step

Unfold the answer to `solve("…")` to see the algebra the way it's written on
the board: for `2x + 3 = 11` — subtract 3, divide by 2, x = 4. Quadratics go
standard form → a, b, c → discriminant → formula. Values you've defined above
can appear in the equation (`solve("a*x + 1 = 7")`). Equations MathPad can't
explain honestly (e.g. `x^3 = 8`) still get their answer, just without steps.

## Mini graphs and typos

Every function with one input (`f(x) = x^2 - 4`) shows a small graph of its
shape at the end of the line; click it for the full graph. If you misspell a
name, the error suggests the closest one — "Did you mean speed?" — with a
button that fixes the line.

## Drag to explore

Any number you typed is underlined: drag it left or right and every answer that
depends on it updates (Shift = 10× steps, Alt = finer).
