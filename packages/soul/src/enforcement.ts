/**
 * Tool-level approval enforcement.
 *
 * This is the bridge between the approval gate and real tool calls. The model
 * may ask for approval; the host consumes an approved request only for the
 * exact call the person saw. Scope is a fingerprint of the tool name and its
 * arguments, so a person who approved one note deletion cannot authorize a
 * different one.
 *
 * The registry is explicit on purpose: a tool is gated because it was reviewed,
 * not because its description happened to look dangerous.
 */
import { createHash } from 'node:crypto';
import type { ApprovalKind } from './approval.js';

export interface ToolApprovalRule {
  tool: string;
  kind: ApprovalKind;
  /** Why this tool is gated; shown in errors and docs. */
  reason: string;
}

/**
 * The default gate list. It covers actions that delete or overwrite user data,
 * write files, or change the assistant's own security posture. Reads, additive
 * writes, and reversible presentation changes are deliberately not listed.
 */
export const TOOL_APPROVAL_RULES: readonly ToolApprovalRule[] = [
  {
    tool: 'memory_delete_note',
    kind: 'destructive',
    reason: 'deletes a note from the knowledge store',
  },
  {
    tool: 'memory_update_note',
    kind: 'destructive',
    reason: 'overwrites or renames an existing note',
  },
  {
    tool: 'docs_generate',
    kind: 'destructive',
    reason: 'writes generated Markdown files to disk',
  },
  {
    tool: 'guard_set_policy',
    kind: 'self-improvement',
    reason: 'changes the assistant security policy',
  },
  {
    tool: 'maintenance_schedule',
    kind: 'self-improvement',
    reason: 'changes scheduled maintenance that runs tools automatically',
  },
];

export function approvalRuleFor(tool: string): ToolApprovalRule | null {
  return TOOL_APPROVAL_RULES.find((rule) => rule.tool === tool) ?? null;
}

/** The argument that carries the approval id into a gated tool call. */
export const APPROVAL_ARG = '__approval';

/** Canonical JSON: sorted object keys and stable separators. */
export function canonicalApprovalArgs(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalApprovalArgs).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalApprovalArgs(record[key])}`)
    .join(',')}}`;
}

/** Return args without the approval id; never mutate the caller's object. */
export function stripApprovalArg(args: unknown): Record<string, unknown> {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return {};
  const rest: Record<string, unknown> = { ...(args as Record<string, unknown>) };
  delete rest[APPROVAL_ARG];
  return rest;
}

/** Fingerprint of exactly what the person is approving. */
export function approvalScope(tool: string, args: unknown): string {
  const digest = createHash('sha256')
    .update(canonicalApprovalArgs(stripApprovalArg(args)), 'utf8')
    .digest('hex');
  return `tool:${tool}:${digest}`;
}

/** Short prompt section explaining the enforced approval flow. */
export function approvalPromptText(): string {
  return [
    '## Soul — Approval',
    '',
    'Some tools are gated. If a gated tool fails with "requires approval", call soul_approval_request with the tool name and the exact args, then wait for the person to approve or deny it.',
    'After approval, retry the same call with "__approval": "<id>". Never invent an id, grant your own approval, or reuse a consumed one.',
    'Approval is for the exact call the person saw; changing the args requires a new request.',
  ].join('\n');
}
