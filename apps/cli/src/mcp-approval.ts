/**
 * MCP approval surface.
 *
 * A gated tool must never run just because an MCP client asked for it. When the
 * client supports elicitation, this module asks the person directly, records
 * their decision in the soul approval gate, and retries with a single-use
 * approval id. When the client does not support elicitation, the call fails
 * closed with instructions for the desktop or CLI human surfaces.
 *
 * The model can request approval; it can never grant it.
 */
import { gatedRule, type ToolApprovalRule, type ZoveliHost } from '@zoveli/host';
import type { ElicitRequestFormParams, ElicitResult } from '@modelcontextprotocol/sdk/types.js';

export const MCP_APPROVAL_ACTOR = 'mcp-user';

/** A failure with a message that is safe and useful to show the MCP client. */
export class McpApprovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpApprovalError';
  }
}

export interface ElicitationClient {
  getClientCapabilities?: () => { elicitation?: unknown } | undefined;
  elicitInput: (params: ElicitRequestFormParams) => Promise<ElicitResult>;
}

interface SoulApprovals {
  decide: (id: string, decision: 'approved' | 'denied', decidedBy: string) => unknown;
}

interface PendingRequest {
  id: string;
  summary: string;
  scope: string;
}

const APPROVAL_ARG = '__approval';

function hasApprovalId(args: Record<string, unknown>): boolean {
  const id = args[APPROVAL_ARG];
  return typeof id === 'string' && id.trim() !== '';
}

function stripApprovalId(args: Record<string, unknown>): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...args };
  delete rest[APPROVAL_ARG];
  return rest;
}

function safeError(error: unknown, limit = 200): string {
  const text = error instanceof Error ? error.message : String(error);
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function boundedArgs(args: Record<string, unknown>, limit = 800): string {
  let text: string;
  try {
    text = JSON.stringify(args);
  } catch {
    text = String(args);
  }
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1)}…`;
}

function soulApprovals(host: ZoveliHost): SoulApprovals | null {
  const soul = host.ctx.get?.('soul') as { approvals?: SoulApprovals } | undefined;
  return soul?.approvals ?? null;
}

function unsupportedMessage(name: string, rule: ToolApprovalRule): string {
  return (
    `Tool "${name}" ${rule.reason} and requires explicit human approval. ` +
    'This MCP client does not support elicitation prompts, so the approval cannot be collected here. ' +
    'Ask the person to approve in the desktop Approvals panel or the CLI (/approvals, /approve <id>), ' +
    'or call soul_approval_request with this tool and the exact args, then retry with "__approval": "<id>".'
  );
}

async function createApprovalRequest(
  host: ZoveliHost,
  name: string,
  rule: ToolApprovalRule,
  cleanArgs: Record<string, unknown>
): Promise<PendingRequest> {
  try {
    const request = (await host.runTool('soul_approval_request', {
      kind: rule.kind,
      summary: `Approve ${name}: ${rule.reason}.`,
      tool: name,
      args: cleanArgs,
    })) as PendingRequest;
    if (!request || typeof request.id !== 'string' || !request.id) {
      throw new Error('the approval gate did not return an id');
    }
    return request;
  } catch (error) {
    throw new McpApprovalError(
      `Tool "${name}" ${rule.reason} and the soul approval gate is unavailable ` +
        `(${safeError(error)}). Nothing ran; this tool stays refused.`
    );
  }
}

function recordDecision(
  host: ZoveliHost,
  id: string,
  decision: 'approved' | 'denied'
): void {
  const approvals = soulApprovals(host);
  if (!approvals) {
    throw new McpApprovalError(
      'The soul approval gate disappeared before the decision could be recorded. Nothing ran.'
    );
  }
  approvals.decide(id, decision, MCP_APPROVAL_ACTOR);
}

/**
 * Run a tool, collecting explicit human approval through MCP elicitation when
 * the tool is gated. Throws `McpApprovalError` with a client-safe message when
 * approval is unavailable, declined, or cancelled.
 */
export async function runToolWithApproval(
  host: ZoveliHost,
  client: ElicitationClient,
  name: string,
  args: Record<string, unknown> = {}
): Promise<unknown> {
  const rule = gatedRule(name);
  if (!rule) return host.runTool(name, args);

  // A caller that already holds an approval id is passed to the host gate,
  // which validates scope, expiry, and single use. It is never trusted here.
  if (hasApprovalId(args)) return host.runTool(name, args);

  const capabilities = client.getClientCapabilities?.();
  if (!capabilities?.elicitation) {
    throw new McpApprovalError(unsupportedMessage(name, rule));
  }

  const cleanArgs = stripApprovalId(args);
  const request = await createApprovalRequest(host, name, rule, cleanArgs);
  const message = [
    'Zoveli needs your explicit approval before this gated tool can run.',
    '',
    `Tool: ${name}`,
    `Risk: ${rule.reason}`,
    `Arguments: ${boundedArgs(cleanArgs)}`,
    '',
    'Approve this exact call? It runs once and the approval is consumed.',
  ].join('\n');

  let result: Awaited<ReturnType<ElicitationClient['elicitInput']>>;
  try {
    result = await client.elicitInput({
      mode: 'form',
      message,
      requestedSchema: {
        type: 'object',
        properties: {
          approve: {
            type: 'boolean',
            title: 'Approve this exact call',
            description: `Run ${name} once with the arguments shown above.`,
            default: false,
          },
        },
        required: ['approve'],
      },
    });
  } catch (error) {
    try {
      recordDecision(host, request.id, 'denied');
    } catch {
      // The request expires on its own; never let cleanup hide the refusal.
    }
    throw new McpApprovalError(
      `The approval prompt failed (${safeError(error)}). Nothing ran. ` +
        'Ask the person to approve in the desktop Approvals panel or the CLI (/approvals).'
    );
  }

  if (result.action !== 'accept' || result.content?.approve !== true) {
    const verb = result.action === 'cancel' ? 'cancelled' : 'declined';
    try {
      recordDecision(host, request.id, 'denied');
    } catch {
      // Expiry is still a refusal.
    }
    throw new McpApprovalError(
      `The person ${verb} approval for "${name}". Nothing ran. ` +
        'Ask again only if they want the action to happen.'
    );
  }

  try {
    recordDecision(host, request.id, 'approved');
  } catch (error) {
    throw new McpApprovalError(
      `Could not record the approval (${safeError(error)}). Nothing ran.`
    );
  }

  return host.runTool(name, { ...cleanArgs, [APPROVAL_ARG]: request.id });
}
