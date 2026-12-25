# What MathPad understands

A notebook is plain lines. Each line is one of:

| Line                        | Meaning                                                   |
| --------------------------- | --------------------------------------------------------- |
| `# Title`                   | Heading. The first `# ` line names the notebook.          |
| `## Section`                | Section heading                                           |
| `// anything`               | A note — ignored by the math                              |
| `The answer should be = 42` | An unmarked note, including a word-only phrase before `=` |
| `x = 5`                     | Give a name a value (no answer shown)                     |
| `x * 2 =>`                  | Show the answer after `=>`                                |
| `total = a + b =>`          | Assign **and** show                                       |
| `f(x) = x^2 + 1`            | Define a function                                         |

Lines run top to bottom: a name must be defined above the line that uses it.
Anything MathPad can't do confidently is shown as an error with a hint — it
never guesses.

Without `=>`, a line of at least two words is a note, including when the words
come before a single `=`. Conversion and natural-language math forms remain
math. Lines with math symbols or mixed text and numbers are not automatically
notes; start those with `//` when you want a note. Use `=>` to explicitly ask
for a calculation. Assignment names remain single words, regardless of spaces
before `=`. Inside a multiline function, use `//` for notes so that its
expressions remain part of the function.

A calculation without `=>` offers a **Show answer** button (or **Solve** for an
equation). Pressing it adds the arrow. A trailing `=`, as in `x + 1 =`, becomes
`=>`. Nothing is added to your text until you press it.

A displayed `≈` marks a rounded decimal or a root found by numerical
search. For example, `1/4 =>` shows `0.25` with equality, while `1/3 =>`
shows `≈ 0.3333`. Open the working to see the exact form when available.
Copied answers, LaTeX, Markdown, and printed working carry the approximation
mark. Numerical searches may miss other roots, as indicated next to the answer.

## Formatting text

The formatting toolbar (and Google Docs shortcuts) writes plain text into the
line, so Source view, share links and exports keep it:

| Write         | Shows              | Shortcut                            |
| ------------- | ------------------ | ----------------------------------- |
| `**words**`   | **bold**           | ⌘/Ctrl B                            |
| `*words*`     | _italic_           | ⌘/Ctrl I                            |
| `` `words` `` | `code`             | ⌘/Ctrl E                            |
| `-> words <-` | centered line      | ⌘/Ctrl Shift E                      |
| `-> words ->` | right-aligned line | ⌘/Ctrl Shift R                      |
| `# `, `## `   | title, heading     | ⌘/Ctrl Alt 1, 2 (0 for normal text) |
| `- words`     | bullet             | ⌘/Ctrl Shift 8                      |
| `// words`    | note               | ⌘/Ctrl /                            |

Arrows go after any `#`, `##`, `//` or `- ` (`# -> Lab report <-`) and are
hidden except on the line you're editing. Bold, italic, code and alignment
apply to text lines only — a calculation is never rewritten. Stars between
letters or digits stay multiplication: `2*x*3` is never italic.

## Numbers and operators

`+ - * /`, `^` (power, right-associative: `2^3^2 = 512`), `%` modulo when spaced
(`17 % 5`), `mod`, `!` factorial (`5!`), brackets, implicit multiplication
(`2x`, `3(4 + 1)`), scientific notation (`6.02e23`). `-2^2` is `-4`, like on paper.
Bars are absolute value: `|2 - 9|` is `7`. A tight fraction before a name is a
coefficient, so `1/2 m v^2` means `(1/2) * m * v^2`.

In the rendered notebook, **Fractions** in the View or ⋯ menu lets you
choose **Automatic**, **Inline**, or **Stacked**. Automatic keeps short
divisions such as `1 / 4` on one line on small screens. It stacks expressions
with more structure. Your choice only changes how the editor draws division.
The written expression and its value stay the same.

## Decimal point or comma

MathPad follows your language: `3.5` in point countries, `3,5` in comma
countries (switch any time with the `3.5` / `3,5` button at the bottom of the
notebook list).

In **comma mode**, a comma between two digits is a decimal (`12,50`), and `;`
separates list items and arguments: `[7,5; 8; 9,25]`, `round(x; 2)`. A comma
followed by a space still separates (`[1, 2]`). Answers group digits with a
thin space — `12 345,5` — so they can't be misread. A point always works as a
decimal too.

Switching to comma mode writes matrix rows as nested lists. For example,
`[1, 2; 3, 4]` becomes `[[1; 2]; [3; 4]]` and keeps its two rows.

Saved notebooks, new share links, and backups retain their number grammar.
Opening them with another number style converts the syntax while preserving
values. Switching the number style also converts the open notebook.

Subtracting two temperatures in the same scale gives a difference. For example,
`(30 C - 20 C) in F` gives `18 Δ°F`. A difference uses the scale factor without
the offset for absolute temperatures. Use `deltaC`, `deltaF`, or `deltaK` to
enter a difference directly.

## Percent

`20% of 150`, `150 + 10%` (= 165), `price * (1 - 25%)`, `50 is what % of 200`,
`half of 80`.

## Units

Write a unit after a number (`5 km`, `3 hours`) and convert with `in` or `to`:

```
5 km in miles =>
(2 km + 300 m) in m =>
100 km / 2 hr =>
68 F in C =>
```

Mixed measures read as one amount: `5 ft 10 in`, `1 hour 30 min`.

A unit written after a number is always the unit, even when a variable has the
same name. After `m = 70 kg`, `9.81 m/s^2` is still metres per second squared.
Alone or after an operator, the name is your variable: `m * g`, `2 * m`. MathPad
shows a notice beside the line when a name could have meant either. With no
space, a coefficient reads as your variable: `5m` is `5 * m` once `m` is defined.

Conversion applies to the arithmetic on its left. For example, `2 m + 30 cm in mm`
gives `2300 mm`. You can keep calculating after a conversion. `1 m in cm * 2`
gives `200 cm`, and `1 m in cm == 100 cm` is true. A compound target such as
`m/s` stays together. Use parentheses when multiplying by another unit,
as in `(1 m in cm) * 2 cm`.

The abbreviation `in` also means inches. `1 ft in in` and `1 ft in inches`
both give 12 inches. To start with inches, write `5 in in cm` or `5 inches in cm`.

Length (m, km, cm, mm, mi, ft, in, yd), mass (kg, g, lb, oz), time (s, min,
hr, day, week, month, year), temperature (C, F, K), volume (L, mL, gal), speed
(m/s, km/h, mph, knot), angles (deg, rad) and currency (usd, eur, gbp, jpy, brl —
approximate rates). Plurals and full names work (`miles`, `hours`, `kilograms`).
Unit symbols are case-sensitive. For example, `mL` means millilitres and
`ML` means megalitres. Spelled-out names such as `millilitres` can use either case.
Adding different kinds of unit (`5 km + 3 kg`) is an error.

## Functions

Math: `sqrt cbrt nthroot abs round floor ceil exp ln log sin cos tan asin acos atan`
(radians; `sin(30 deg)` for degrees). Lists: `[1, 2, 3]`, `sum mean median mode
stdev variance min max len sort`. Whole numbers: `gcd lcm isprime primefactors`.
Calculus: `deriv(f, x)`, `integrate(f, a, b)`, `f'(3)`, `f''(3)`.
`stdev` and `variance` describe a whole population. For a sample, use `stdevs`
and `vars`, which divide by n − 1.
If several values tie for most frequent, `mode` returns all of them in order.

Odd roots of negative numbers are real, as on paper: `(-8)^(1/3)` is `−2` and
`(-8)^(2/3)` is `4`. Even roots of negative numbers are complex: `sqrt(-4)` and
`(-4)^(1/2)` are `2i`.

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

Unused local photos are reclaimed when the app opens with no other MathPad
editing session active. Open tabs and imports protect their photos, including
photos retained for undo. Cleanup requires the browser's Web Locks API and is
skipped if notebook storage cannot be read safely.

An image is a line of its own: `![caption](local:…)` for pictures added to
this notebook, or `![caption](https://…)` for web images. Paste, drop, or use
the image button (on phones it offers the camera). Pictures are stored on your
device and resized to a sensible size; web images load only after you click,
so a shared notebook can't track who opens it. Share links can't carry photos
— back up instead. A photo absent from a share or backup is marked
`![caption](missing:id)` so it cannot be mistaken for a different photo on
the receiving device. Restore the original notebook from a complete backup,
or edit the source to reconnect a photo you recognize.
New local photos must be PNG, JPEG, GIF, or WebP, at most 20 MB, 16
megapixels, and 16,384 pixels per side. These limits let MathPad inspect dimensions before decoding on a
phone. Unsupported, oversized, or damaged photos in older backups are retained
in later backups and reported as unverified; they are not displayed locally.

## Evaluation limits

Calculations update incrementally. Editing a value recalculates expressions
that depend on it, including through other variables or notebook functions;
independent supported expressions reuse their previous results. Moving the
caret or expanding an answer does not recalculate the notebook. Some dynamic
expressions, including solvers, calculus, clock-based calculations and opaque
function calls, recalculate conservatively when the notebook changes.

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

### Importing CSV data

Choose **Import** from the shield menu or search for **CSV** in the command
menu. A `.csv` file opens as a new notebook with its source data, a ten-row
preview expression, and count, mean, minimum and maximum calculations for the
first numeric column. Change the name in `data.col("column name")` to select
another measurement. Empty cells are excluded from these statistics.
Expand a dataframe answer to inspect its table: up to ten rows and ten columns,
with long cell text shortened and visible counts. Calculations still use the
complete data, and the original CSV stays in the notebook.

Use a header row with unique, nonempty names, at least two columns and one
data row. Comma, semicolon and tab delimiters are detected. Quoted commas and
multiline cells are supported. The import limit is 80 KB; heavily escaped
data may need a smaller selection to fit the expression limit. CSV numbers
use decimal points regardless of the notebook's decimal display preference.
No data is uploaded, and existing notebooks are preserved.

## Show your work

Click any answer to unfold the steps: the formula, the formula with values
plugged in, and the result. Calls to your own functions are expanded through
their definition. For example, `150 + 10%` unfolds to `150 + (150 × 0.1)`,
then `150 + 15`, then `165`. Each successive discount uses the reduced price.
Try `1/2 + 1/3` to see the common denominator, or `sqrt(3^2 + 4^2)` to
see the squares evaluated first.

The working can show sorted values, means, variance and standard deviation.
Long lists use subtotals or a formula referring to the column. Conversions
show scale factors, temperature offsets and the reference rates for currencies.
When a step would require rounding an intermediate value or repeating a
calculation with side effects, the notebook can skip it and show the original
expression and result.

**Copy LaTeX** under the steps copies them as an `aligned`
block for Overleaf or a lab report. **Print** (⌘P) unfolds every answer, so a printed or PDF
notebook shows the working.

## Solving, step by step

Unfold the answer to `solve("…")` to see the algebra the way it's written on
the board: for `2x + 3 = 11` — subtract 3, divide by 2, x = 4. Quadratics go
standard form → a, b, c → discriminant → formula. Values you've defined above
can appear in the equation (`solve("a*x + 1 = 7")`). For `solve("x^3 = 8")`, the working
shows the cube root and an interval containing exactly one real solution.

You can quote the equation and the target independently. For example,
`solve("x^2 = 9", x)`, `solve(x^2 = 9, "x")` and `solve(x^2 = 9, x)` all
return both roots, even if you gave `x` a value earlier. When rearranging
a formula, check the conditions beside the answer. For example, dividing
both sides of `a*x = b` by `a` requires `a ≠ 0`.

Solve several equations together with `solve([x + y = 5, x - y = 1])`. Solve an
inequality by writing it with `=>`: `2x + 1 > 5 =>` gives `x > 2`, and
`solve(x^2 - 4 < 0)` gives `−2 < x < 2`. Inequalities can use powers, fractions
and absolute values. If the variable already has a value, `x > 3 =>` tests it
and answers true or false.

For a formula with parameters, choose the variable you want to isolate.
Try `solve((x-a)*(x-b)*(x-c)=0, x)` to see the zero-product rule.
For `solve(sin(2*x-1)=a, x)`, the answer gives families of solutions.
The integer in each formula counts full turns. Check the conditions for
each branch before substituting parameter values. Symbolic solving stops
if it cannot resolve a branch or exceeds 40 inversion steps or 64 branches.

## Mini graphs and typos

Every function with one input (`f(x) = x^2 - 4`) shows a small graph of its
shape at the end of the line; click it for the full graph. If you misspell a
name, the error suggests the closest one — "Did you mean speed?" — with a
button that fixes the line.

## Drag to explore

Any number you typed is underlined: drag it left or right and every answer that
depends on it updates (Shift = 10× steps, Alt = finer).

Quoted strings support escaped quotes, `\\` (a literal backslash), `\n`
(newline), `\r` (carriage return), and `\t` (tab). For example,
`read_csv("name,value\na,10\nb,20\n")` reads two data rows. Empty CSV lines
are skipped. Numeric dataframe summaries ignore blank or missing cells;
those cells do not count as zero. `head(n)` and `tail(n)` require a
nonnegative whole number, and zero returns no rows. Table rows must have
matching widths and header names must be unique.

Pipes accept notebook functions as well as built-ins: `3 | double` and
`3 | add(4)` mean `double(3)` and `add(3, 4)`. Function parameters must be
unique names. Dataframe row filtering accepts an expression, such as
`dataframe([["score"], [60], [90]]).filter(score >= 70)`. Unknown column
names report an error. Empty results retain their column names, and grouping
keeps numeric and text keys distinct.

Backup imports preserve both images if their IDs collide but their contents
differ. A photo whose original ID is absent is restored under an ID derived
from its contents, so it cannot silently fill another notebook's missing
photo. Imported notebooks are updated to refer to the restored image.
Backups include all notebook text and available images. Unavailable image IDs are listed in `missingImages` and reported after download; image references remain intact.
Unverifiable photo bytes are preserved and reported separately, so the backup
can still be used for recovery in another application.

Examples added from the panel choose unused names (`price_2`, `f_2`, and so on)
when a definition would collide with a value or function already in the notebook.
The preview shows the names that will be inserted. Solving examples specify a
target variable explicitly, so a previously defined `x` does not prevent solving
for `x` in the example.

Functions and variables take effect on their definition line and the lines below.
Redefining `f` never changes answers above the redefinition. Built-in function
names are reserved: `sin(x) = 0.5` is an equation, not a replacement for `sin`.
Multiline function expressions may continue with operators (`x` then `+ 2`),
but adjacent expressions on separate lines are rejected rather than multiplied.

Write currency explicitly, e.g. `price = 12.50 usd`; currency answers keep their
minor-unit digits (`62.50 USD`, or `62,50 USD` in comma mode). Bare numbers remain
ordinary numbers. Use underscores for grouped input (`sqrt(1_000)`); commas in
point mode separate arguments. Extra arguments are rejected.

Paper-style calls keep implicit products and powers in their argument. For
example, `sin 2x` means `sin(2*x)` and `sin x^2` means `sin(x^2)`.
An explicit operator or a following paper-style function ends the argument, so
`sin x * cos x` means `sin(x) * cos(x)`. Comparisons chain pairwise:
`3 > 2 > 1` is true. Two percentages add as fractions (`10% + 10% = 0.2`), while
`150 + 10%` increases 150 by ten percent. Matrix powers use matrix multiplication;
negative whole-number powers use the inverse. Unit names act as units after a
value (`5 m`); an undefined `m` in `m * 9.81` is reported as undefined.

Solving defaults to `x` when it appears, including when `x` already has a value;
other defined names remain coefficients. Use an explicit target to disambiguate.
Linear and quadratic coefficients come from the expression. Decimal literals
are checked exactly when rounding could change whether a quadratic has a
repeated root. For polynomials of degree 3 through 12 with supported exact
literal coefficients, MathPad uses Sturm’s theorem to count distinct real
roots, then narrows an interval around each one. A repeated root appears once.
A starting guess selects the closest root. The root count is exact even when
the displayed locations are rounded.

For equations that require numerical search, a notice warns when the search
could miss roots. Finding no roots in the search range leaves the question open.

Derivatives are numerical and must agree across several step sizes and from both
sides; corners and unstable estimates report an error.

Integration samples the function on independent grids and checks convergence;
it reports an error when those checks fail. Sampling cannot guarantee accuracy:
for example, all grids may miss a narrow peak. Split the interval around known
sharp features and integrate the pieces separately. List equality is structural (`[1,2] == [1,3]`
is false); ordering entire lists is unsupported—compare entries explicitly.
Changing the decimal convention recalculates the notebook. Copy/download/print
wait for answers belonging to the current text; an intervening edit cancels export.

Resource limits include 100,000 characters and 10,000 tokens per expression,
128 bracket levels, 100,000 expanded value entries, 1,000,000 result characters,
and 40,000 matrix cells. Notebooks accept up to 1,000,000 characters; text-file
imports accept up to 32 MB and new photos up to 20 MB. Larger JSON backups are
read incrementally, with a 32 MB limit per entry. Large result previews are
abbreviated. These limits complement the notebook's shared time/operation budget
and the worker deadline; browser storage still has its own capacity limit.
