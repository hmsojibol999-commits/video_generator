#!/usr/bin/env node
import "./log.js"; // must be first: keeps stdout clean for the MCP protocol
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ensureDirs } from "./config.js";
import { queue } from "./queue.js";
import { registerTools } from "./tools.js";

ensureDirs();
const server = new McpServer({ name: "docuvideo", version: "1.0.0" });
registerTools(server);
queue.init();
await server.connect(new StdioServerTransport());
console.error("docuvideo MCP server running on stdio");
