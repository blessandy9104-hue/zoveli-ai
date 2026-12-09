/**
 * Zoveli soul plugin.
 *
 * A constructed continuity layer: constitution, creed, worldview lens, claims,
 * voice, and an explicit approval gate. It is design policy for a piece of
 * software, not a claim of consciousness. The plugin never grants approval on
 * its own; only a human surface can decide a request.
 */
import { definePlugin, PLUGIN_API_VERSION, type Tool } from '@deepseek-ai/dsh-core';
import {
  SOUL_VERSION,
  SOUL_INVARIANTS,
  SOUL_BOUNDARIES,
  constitutionDigest,
  constitutionPromptText,
  findConsciousnessClaims,
} from './constitution.js';
import { CREED, creedText } from './creed.js';
import {
  DEFAULT_TONE,
  TONE_RULES,
  checkVoice,
  type SoulTone,
} from './voice.js';
import { ApprovalGate, APPROVAL_KINDS, requiresApproval, type ApprovalKind } from './approval.js';
import {
  TOOL_APPROVAL_RULES,
  approvalPromptText,
  approvalScope,
  type ToolApprovalRule,
} from './enforcement.js';
import { checkSoulClaims, claimPromptText } from './claims.js';
import {
  TRANSFORM_LENS,
  WORLDVIEW_VERSION,
  worldviewDigest,
  worldviewPromptText,
  type LensStatus,
  type WorldviewLens,
} from './worldview.js';
import {
  BODY_ATLAS,
  BODY_ATLAS_VERSION,
  bodyAtlasDigest,
  bodyAtlasPromptText,
  type BodyAtlas,
  type BodyAtlasEntry,
  type BodyAtlasStatus,
} from './body.js';
import {
  SOUL_FACULTIES,
  SOUL_UNITY,
  unityPromptText,
  type SoulFaculty,
} from './architecture.js';

export {
  SOUL_VERSION,
  SOUL_INVARIANTS,
  SOUL_BOUNDARIES,
  checkSoulText,
  constitutionDigest,
  constitutionPromptText,
  findConsciousnessClaims,
} from './constitution.js';
export { CREED, creedText } from './creed.js';
export {
  DEFAULT_TONE,
  TONE_RULES,
  VOICE_EXAMPLES,
  checkVoice,
  resolveTone,
} from './voice.js';
export type { SoulTone, ToneContext, VoiceCheck } from './voice.js';
export {
  checkSoulClaims,
  findActionClaims,
  findAttachmentClaims,
  findAuthorityClaims,
  findCapabilityOverreachClaims,
  findHumanStatusClaims,
} from './claims.js';
export type { ClaimCategory, ClaimFinding, SoulClaimCheck } from './claims.js';
export {
  LENS_STATUSES,
  TRANSFORM_LENS,
  WORLDVIEW_VERSION,
  statementsByStatus,
  worldviewDigest,
  worldviewPromptText,
} from './worldview.js';
export type { LensStatement, LensStatus, WorldviewLens } from './worldview.js';
export {
  BODY_ATLAS,
  BODY_ATLAS_VERSION,
  bodyAtlasDigest,
  bodyAtlasPromptText,
} from './body.js';
export type { BodyAtlas, BodyAtlasEntry, BodyAtlasStatus } from './body.js';
export { SOUL_FACULTIES, SOUL_UNITY, unityPromptText } from './architecture.js';
export type { SoulFaculty, SoulFacultyKind } from './architecture.js';
export { ApprovalGate, APPROVAL_KINDS, requiresApproval } from './approval.js';
export type {
  ApprovalInput,
  ApprovalKind,
  ApprovalRequest,
  ApprovalStatus,
  ConsumeResult,
} from './approval.js';
export {
  APPROVAL_ARG,
  TOOL_APPROVAL_RULES,
  approvalPromptText,
  approvalRuleFor,
  approvalScope,
  canonicalApprovalArgs,
  stripApprovalArg,
} from './enforcement.js';
export type { ToolApprovalRule } from './enforcement.js';

/** The complete soul section injected into every chat prompt. */
export function soulPromptText(): string {
  const voice = [
    '## Soul — Voice',
    '',
    `Default tone: ${DEFAULT_TONE}. Tones: ${Object.keys(TONE_RULES).join(', ')}.`,
    'Choose by context: distress -> soothing; high stakes or engineering -> technical; teaching -> warm; explicit play -> lively; otherwise even.',
    'Keep replies short: at most three sentences and four clauses. No slang, no hype, no pressure, no fake certainty.',
    'Never pretend a capability exists. If something is unavailable, say so in one line and offer the next real step.',
  ].join('\n');

  return [
    unityPromptText(),
    '',
    constitutionPromptText(),
    '',
    creedText(),
    '',
    worldviewPromptText(),
    '',
    bodyAtlasPromptText(),
    '',
    claimPromptText(),
    '',
    approvalPromptText(),
    '',
    voice,
  ].join('\n');
}

export interface WorldviewStatus {
  id: string;
  version: string;
  status: string;
  digest: string;
  statements: { status: LensStatus; text: string }[];
  limits: readonly string[];
}

function worldviewStatus(): WorldviewStatus {
  return {
    id: TRANSFORM_LENS.id,
    version: WORLDVIEW_VERSION,
    status: TRANSFORM_LENS.status,
    digest: worldviewDigest(),
    statements: TRANSFORM_LENS.statements.map(({ status, text }) => ({ status, text })),
    limits: TRANSFORM_LENS.limits,
  };
}

export interface BodyAtlasReport {
  id: string;
  version: string;
  status: string;
  faculty: string;
  digest: string;
  entries: BodyAtlasEntry[];
  limits: readonly string[];
}

function bodyAtlasStatus(): BodyAtlasReport {
  return {
    id: BODY_ATLAS.id,
    version: BODY_ATLAS_VERSION,
    status: BODY_ATLAS.status,
    faculty: BODY_ATLAS.faculty,
    digest: bodyAtlasDigest(),
    entries: BODY_ATLAS.entries.map((entry) => ({ ...entry })),
    limits: BODY_ATLAS.limits,
  };
}

function createSoulTools(approvals: ApprovalGate): Tool[] {
  const SoulStatus: Tool = {
    name: 'soul_status',
    description:
      'Show the constructed soul layer: constitution version and fingerprint, commitments, boundaries, creed status, worldview lens, labeled body atlas, gated tools, and pending approvals. Read-only.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    async execute() {
      return {
        version: SOUL_VERSION,
        digest: constitutionDigest(),
        invariants: SOUL_INVARIANTS.map(({ id, text }) => ({ id, text })),
        boundaries: SOUL_BOUNDARIES,
        creed: { status: CREED.status, runtimeDirective: CREED.runtimeDirective },
        faculties: SOUL_FACULTIES,
        unity: SOUL_UNITY,
        worldview: worldviewStatus(),
        bodyAtlas: bodyAtlasStatus(),
        gatedTools: TOOL_APPROVAL_RULES,
        pendingApprovals: approvals.pending().length,
        consciousnessClaims: findConsciousnessClaims(soulPromptText()),
        claimFindings: checkSoulClaims(soulPromptText()).findings,
      };
    },
  };

  const SoulClaimCheck: Tool = {
    name: 'soul_claim_check',
    description:
      'Check a draft reply for identity, human-status, attachment, authority, unverified-action, or capability claims that exceed the soul constitution. Advisory; it does not rewrite the text.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Draft reply to check.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    async execute(args: { text: string }) {
      return checkSoulClaims(args.text);
    },
  };

  const SoulVoiceCheck: Tool = {
    name: 'soul_voice_check',
    description:
      'Check a draft reply against the Zoveli voice rules for a chosen tone. Returns violations; it does not rewrite the text.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Draft reply to check.' },
        tone: {
          type: 'string',
          enum: Object.keys(TONE_RULES),
          description: 'Tone to check against; defaults to even.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    async execute(args: { text: string; tone?: SoulTone }) {
      return checkVoice(args.text, args.tone ?? DEFAULT_TONE);
    },
  };

  const SoulApprovalRequest: Tool = {
    name: 'soul_approval_request',
    description:
      'Ask the person to approve an irreversible, destructive, external, or self-improvement action. For a gated tool, pass the tool name and the exact args; the scope becomes a fingerprint of that call. This only creates a pending request; it never grants approval.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...APPROVAL_KINDS],
          description: 'Risk category of the action.',
        },
        summary: {
          type: 'string',
          description: 'One plain sentence describing exactly what will happen.',
        },
        tool: {
          type: 'string',
          description:
            'Gated tool name. When set, the approval is bound to the exact args provided here.',
        },
        args: {
          type: 'object',
          description: 'Exact arguments the gated tool will be called with.',
        },
        scope: {
          type: 'string',
          description:
            'Explicit scope for actions that are not tool calls. Omit when tool and args are set.',
        },
        ttlMinutes: {
          type: 'number',
          description: 'How long the request stays valid; defaults to 15 minutes.',
        },
      },
      required: ['kind', 'summary'],
      additionalProperties: false,
    },
    async execute(args: {
      kind: ApprovalKind;
      summary: string;
      tool?: string;
      args?: Record<string, unknown>;
      scope?: string;
      ttlMinutes?: number;
    }) {
      const tool = typeof args.tool === 'string' ? args.tool.trim() : '';
      let scope = typeof args.scope === 'string' ? args.scope.trim() : '';
      if (tool) scope = approvalScope(tool, args.args ?? {});
      if (!scope) {
        throw new Error(
          'approval scope is required: pass the gated tool name and its exact args, or an explicit scope'
        );
      }
      return approvals.request({
        kind: args.kind,
        summary: args.summary,
        scope,
        ttlMs: args.ttlMinutes === undefined ? undefined : Math.round(args.ttlMinutes * 60_000),
      });
    },
  };

  const SoulApprovalStatus: Tool = {
    name: 'soul_approval_status',
    description:
      'Show one approval request (pending, approved, denied, consumed, or expired). Never changes its state.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Approval request id.' } },
      required: ['id'],
      additionalProperties: false,
    },
    async execute(args: { id: string }) {
      const request = approvals.get(args.id);
      if (!request) throw new Error(`unknown approval: ${args.id}`);
      return request;
    },
  };

  return [SoulStatus, SoulVoiceCheck, SoulClaimCheck, SoulApprovalRequest, SoulApprovalStatus];
}

export interface SoulService {
  version: string;
  digest: string;
  invariants: readonly { id: string; text: string }[];
  boundaries: readonly string[];
  creed: typeof CREED;
  faculties: readonly SoulFaculty[];
  unity: typeof SOUL_UNITY;
  worldview: WorldviewLens;
  bodyAtlas: BodyAtlas;
  approvals: ApprovalGate;
  gatedTools: readonly ToolApprovalRule[];
  status: () => {
    version: string;
    digest: string;
    pending: number;
    consciousnessClaims: string[];
    claimFindings: { category: string; label: string; match: string }[];
    worldview: WorldviewStatus;
    bodyAtlas: BodyAtlasReport;
  };
  /** True when a plain-language action should ask for approval first. */
  requiresApproval: typeof requiresApproval;
}

export const zoveliSoul = definePlugin({
  name: 'zoveli-soul',
  apiVersion: PLUGIN_API_VERSION,
  description: 'Constructed soul layer: constitution, creed, worldview lens, voice, and explicit approvals',

  setup(ctx) {
    const approvals = new ApprovalGate();
    let injected = false;

    const service: SoulService = {
      version: SOUL_VERSION,
      digest: constitutionDigest(),
      invariants: SOUL_INVARIANTS,
      boundaries: SOUL_BOUNDARIES,
      creed: CREED,
      faculties: SOUL_FACULTIES,
      unity: SOUL_UNITY,
      worldview: TRANSFORM_LENS,
      bodyAtlas: BODY_ATLAS,
      approvals,
      gatedTools: TOOL_APPROVAL_RULES,
      status: () => ({
        version: SOUL_VERSION,
        digest: constitutionDigest(),
        pending: approvals.pending().length,
        consciousnessClaims: findConsciousnessClaims(soulPromptText()),
        claimFindings: checkSoulClaims(soulPromptText()).findings,
        worldview: worldviewStatus(),
        bodyAtlas: bodyAtlasStatus(),
      }),
      requiresApproval,
    };
    ctx.provide('soul', service);

    ctx.on('agent/created', (agent: { inject: (msg: { type: string; content: string }) => void }) => {
      if (injected) return;
      injected = true;
      agent.inject({ type: 'text', content: soulPromptText() });
    });

    ctx.register('soul-tools', createSoulTools(approvals));

    // Deliberately absent: an approve/deny tool. The model must never be able
    // to satisfy its own approval request; decisions come from a human surface.
  },
});

export default zoveliSoul;
