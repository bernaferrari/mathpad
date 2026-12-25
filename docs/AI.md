# Using MathPad with AI assistants

MathPad runs calculations locally, returns errors with line numbers and turns plain text into an editable notebook. Use Node 22 or newer. In a checkout, install dependencies with `pnpm install` and run `pnpm build:agents`. This creates three npm packages in `build/`. Their names are proposed package names. Use the local builds until published.

## Command line

Run `pnpm mathpad` from the checkout or install the CLI from the local package with `npm install -g ./build/cli` and use `mathpad`.

```sh
pnpm mathpad eval '5 km in miles' --json
pnpm mathpad explain 'solve("2x + 3 = 11")'
pnpm mathpad examples physics
pnpm mathpad docs average
printf '# Trip\ndistance = 420 km\ndistance / 6 hr =>\n' > trip.mathpad
pnpm mathpad run trip.mathpad --json
pnpm mathpad check trip.mathpad
pnpm mathpad explain - < trip.mathpad
pnpm mathpad share trip.mathpad --origin http://localhost:3000
```

Use `-` for stdin and `--` before a negative expression. All commands accept `--json`. Exit code 0 means success, 1 means notebook errors and 2 means a usage, output limit or I/O failure. With JSON, check `valid` and `errors`. A line without an answer arrow can be a note or a definition. `hints` lists calculations that are missing `=>` and names that could be a unit or a variable. Check the expected answer count.

Start the app with `pnpm dev` to open localhost links. For a shared deployment, set `MATHPAD_ORIGIN` or pass `--origin`. Links encode **all notebook text** in the URL fragment. Anyone with the link can read it. Local images are separate. The CLI and both MCP servers withhold links on math errors.

## Local MCP

Use this stdio configuration after building. Replace the path with the absolute path of your checkout. Rebuild after source changes. For development from the repository root use `pnpm --silent mcp`.

```json
{
  "mcpServers": {
    "mathpad": {
      "command": "node",
      "args": ["/absolute/path/to/mathpad/build/mcp/index.js"],
      "env": { "MATHPAD_ORIGIN": "http://localhost:3000" }
    }
  }
}
```

| Tool               | Input                                                         |
| ------------------ | ------------------------------------------------------------- |
| `evaluate`         | Either `{"expression":"2+3"}` or `{"source":"x = 3\nx^2 =>"}` |
| `explain`          | Same input, with working steps in the response                |
| `create_notebook`  | `{"source":"# Speed\n420 km / 6 hr =>"}`                      |
| `search_reference` | `{"query":"average"}`                                         |

Read `mathpad://docs/language.md`, `examples.md`, `functions.json` and `units.json` under the same resource prefix. MCP accepts expressions up to 4,096 characters and notebooks up to 32,000. Tool results include JSON in structured content and text.

## Remote MCP

Set a private, randomly generated `MATHPAD_MCP_TOKEN` and the canonical HTTPS `SITE_URL` in your server environment. Restart the Next.js server. Connect a client that supports Streamable HTTP and custom headers to `https://your-host/mcp` with `Authorization: Bearer <token>`. Never put the token in a URL. The endpoint is disabled when the token is unset. It accepts stateless POST requests up to 128 KiB. Use a trusted client and limit traffic at your deployment boundary.

Remote calls send notebook source to that server. Use local MCP for private data. Neither server reads browser storage. Calculations involving dates or randomness can change when a link is opened.

## SDK

Install the built package from a local path with `npm install /absolute/path/to/mathpad/build/core`. It exports ESM and TypeScript declarations.

```ts
import { evaluateNotebook, createShareLink } from "@mathpad/core"

const source = "# Trip\ndistance = 420 km\ndistance / 6 hr =>"
const result = evaluateNotebook(source, { explain: true })
if (result.valid) {
  console.log(result.answers, await createShareLink(source, "http://localhost:3000"))
} else {
  console.error(result.errors)
}
```

Use `evaluateExpression("5 km in miles")` for a single calculation. Notebook lines are numbered from 1. Use decimal points. Answers include `value`, `display`, `precision`, optional units, notices and exact metadata. Prefer `exactInteger` for large integers. An unqualified display alone does not prove exactness. The SDK link encoder accepts raw text so validate it first.

## Browser and skill

Open `/agents` for setup and downloadable references, or start with `/llms.txt` and `/llms-full.txt`. Install the repository's `skills/mathpad` directory in your agent’s skills folder. The skill works with MCP or the CLI.

In an editor with WebMCP support, `read_mathpad` requests all text from the active notebook and `insert_mathpad` proposes up to 12 lines and 500 characters at the caret. Each operation asks for approval. Insertions use the normal editor undo and autosave flow. Browsers without WebMCP retain the standard editor.
