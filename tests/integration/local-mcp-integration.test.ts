import { afterEach, describe, expect, it } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close().catch(() => {})));
});

function childEnv(): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return {
    ...env,
    ZOVELI_MEMORY_DB: join(tmpdir(), `zoveli-mcp-test-${process.pid}.db`),
    ZOVELI_MEMORY_EXPORT: '0',
    ZOVELI_MATHCORE_PREWARM: '0',
  };
}

describe('local stdio MCP server', () => {
  it('lists host tools and executes a safe tool', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['apps/cli/dist/mcp-bin.js'],
      env: childEnv(),
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const client = new Client({ name: 'zoveli-mcp-test', version: '1.0.0' });
    clients.push(client);
    await client.connect(transport);

    const listed = await client.listTools();
    expect(listed.tools.length).toBeGreaterThan(0);
    expect(listed.tools.some((tool) => tool.name === 'sysinfo_snapshot')).toBe(true);

    const result = await client.callTool({ name: 'sysinfo_snapshot', arguments: {} });
    expect(result.isError).not.toBe(true);
    expect(result.content[0]?.type).toBe('text');
    expect(stderr).not.toContain('SyntaxError');
  }, 60000);
});
