#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createProxy } from './proxy.js';

const server = createProxy(
  process.env.AIPICTUREEDITOR_API_KEY,
  process.env.AIPICTUREEDITOR_MCP_URL
);
await server.connect(new StdioServerTransport());
