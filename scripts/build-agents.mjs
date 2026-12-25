import { build } from "esbuild"
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
const read = (file) => readFileSync(file, "utf8")
const { version, dependencies } = JSON.parse(read("package.json"))
const external = ["@modelcontextprotocol/sdk", "zod"]
for (const name of ["core", "cli", "mcp"]) {
  const dir = "build/" + name
  mkdirSync(dir, { recursive: true })
  const sdk = name === "core"
  const bin = name === "cli" ? "mathpad" : "mathpad-mcp"
  const entry = name === "mcp" ? "stdio" : name
  await build({
    entryPoints: [`lib/agents/${entry}.ts`],
    outfile: dir + "/index.js",
    bundle: true,
    format: "esm",
    platform: sdk ? "browser" : "node",
    mainFields: ["module", "main"],
    target: "es2022",
    external: [...external, "papaparse"],
    define: { MATHPAD_LANGUAGE: JSON.stringify(read("docs/LANGUAGE.md")) },
    ...(!sdk && { banner: { js: "#!/usr/bin/env node" } }),
  })
  if (sdk) {
    execFileSync("tsc", ["--project", "scripts/tsconfig.agents.json"], { stdio: "inherit" })
    copyFileSync("build/types/lib/agents/core.d.ts", dir + "/index.d.ts")
  } else chmodSync(dir + "/index.js", 0o755)
  const manifest = {
    name: "@mathpad/" + name,
    version,
    type: "module",
    license: "MIT",
    engines: { node: ">=22" },
    publishConfig: { access: "public" },
    ...(sdk
      ? { types: "./index.d.ts", exports: { types: "./index.d.ts", import: "./index.js" } }
      : { bin: { [bin]: "./index.js" } }),
    dependencies: {
      papaparse: dependencies.papaparse,
      ...(name === "mcp" && Object.fromEntries(external.map((key) => [key, dependencies[key]]))),
    },
  }
  writeFileSync(dir + "/package.json", JSON.stringify(manifest, null, 2) + "\n")
  copyFileSync("LICENSE", dir + "/LICENSE")
  copyFileSync("docs/AI.md", dir + "/README.md")
}
