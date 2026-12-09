import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { mathcore } from '@zoveli/core/mathcore-mcp';
import { ZOVELI_VERSION } from '@zoveli/core/version';
import type { ZoveliHost } from '@zoveli/host';
import { McpApprovalError, runToolWithApproval } from './mcp-approval.js';

const MAX_RESULT_BYTES = 256 * 1024;

function inputSchema(parameters: unknown): Tool['inputSchema'] {
  if (
    parameters &&
    typeof parameters === 'object' &&
    !Array.isArray(parameters) &&
    (parameters as { type?: unknown }).type === 'object'
  ) {
    return parameters as Tool['inputSchema'];
  }
  return { type: 'object', properties: {}, additionalProperties: false };
}

function toolText(value: unknown): string {
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else {
    try {
      text = JSON.stringify(value ?? null, null, 2) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  if (Buffer.byteLength(text) <= MAX_RESULT_BYTES) return text;
  const suffix = '\n...[truncated]';
  return text.slice(0, Math.max(0, MAX_RESULT_BYTES - Buffer.byteLength(suffix))) + suffix;
}

function listTools(host: ZoveliHost): Tool[] {
  return host.tools().map((tool) => ({
    name: tool.name,
    description: tool.description ?? '',
    inputSchema: inputSchema(tool.parameters),
  }));
}

/**
 * Start a local stdio MCP server backed by the in-process Zoveli host.
 *
 * Unlike `scripts/zoveli-mcp-server.mjs`, this does not need the desktop
 * server on 127.0.0.1:8080. It mounts the same default plugins as the CLI,
 * exposes their tools, and keeps stdout reserved for JSON-RPC.
 */
export async function runMcpServer(): Promise<void> {
  // stdout is the MCP wire. Route plugin/console output to stderr so a stray
  // log line cannot corrupt the JSON-RPC stream.
  const originalLog = console.log;
  console.log = (...args: unknown[]) => console.error(...args);

  const { ZoveliHost: Host, resolvePlugins } = await import('@zoveli/host');
  const host = new Host();
  host.mount(resolvePlugins());

  const server = new Server(
    { name: 'zoveli-local', version: ZOVELI_VERSION },
    { capabilities: { tools: { listChanged: false } } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listTools(host) }));

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const { name, arguments: args } = request.params;
    try {
      const value = await runToolWithApproval(host, server, name, args ?? {});
      return {
        content: [{ type: 'text', text: toolText(value) }],
        isError: false,
      };
    } catch (error) {
      // Keep internals off the wire; the full message stays on stderr.
      console.error(
        `[zoveli-mcp] tool ${name} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (error instanceof McpApprovalError) {
        // Actionable approval guidance, not a generic failure.
        return {
          content: [{ type: 'text', text: error.message }],
          isError: true,
        };
      }
      return {
        content: [{ type: 'text', text: 'Tool execution failed.' }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    try {
      mathcore.stop();
    } catch {
      // already stopped
    }
    console.log = originalLog;
    void server.close().catch(() => {});
  };
  // Protocol.connect wraps this callback, so set it before connecting.
  transport.onclose = shutdown;
  const exitOnSignal = () => {
    shutdown();
    process.exit(0);
  };
  process.once('SIGINT', exitOnSignal);
  process.once('SIGTERM', exitOnSignal);

  await server.connect(transport);
}
