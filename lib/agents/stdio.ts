import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { mathpadServer } from "./server"
void mathpadServer(process.env.MATHPAD_ORIGIN ?? "http://localhost:3000").connect(new StdioServerTransport())
