#!/usr/bin/env node

import { runMcpServer } from './mcp.js';

runMcpServer().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
