import { describe, expect, it, vi } from 'vitest';
import {
  APPROVAL_ARG,
  ApprovalGate,
  BODY_ATLAS,
  BODY_ATLAS_VERSION,
  CREED,
  LENS_STATUSES,
  SOUL_FACULTIES,
  SOUL_INVARIANTS,
  SOUL_UNITY,
  SOUL_VERSION,
  TOOL_APPROVAL_RULES,
  TONE_RULES,
  TRANSFORM_LENS,
  WORLDVIEW_VERSION,
  approvalRuleFor,
  approvalScope,
  bodyAtlasDigest,
  bodyAtlasPromptText,
  canonicalApprovalArgs,
  checkSoulClaims,
  checkSoulText,
  checkVoice,
  constitutionDigest,
  creedText,
  findActionClaims,
  findCapabilityOverreachClaims,
  findConsciousnessClaims,
  requiresApproval,
  resolveTone,
  soulPromptText,
  statementsByStatus,
  stripApprovalArg,
  unityPromptText,
  worldviewDigest,
  worldviewPromptText,
  zoveliSoul,
} from '../../packages/soul/src/index';
import { ZoveliHost } from '../../packages/host/src/index';
import { definePlugin } from '../../packages/shim-dsh-core/src/index';
import { createMockContext } from '../setup';

const CLAIM_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: 'first-person', pattern: /\b(?:I am|I'm)\s+(?:a\s+)?(?:conscious|sentient|self-aware)\b/i },
  { label: 'second-person', pattern: /\byou are\s+(?:a\s+)?(?:conscious|sentient|self-aware)\b/i },
  { label: 'entity', pattern: /\b(?:conscious|sentient|self-aware)\s+(?:AI|assistant|being|entity|machine)\b/i },
  { label: 'AGI', pattern: /\b(?:achieved|built|created|reached|is)\s+(?:an?\s+)?(?:AGI|artificial general intelligence)\b/i },
];

describe('soul constitution', () => {
  it('carries the seventeen commitments with stable ids', () => {
    expect(SOUL_VERSION).toBe('1.1.0');
    expect(SOUL_INVARIANTS).toHaveLength(17);
    const ids = SOUL_INVARIANTS.map((invariant) => invariant.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('no_consciousness_claim');
    expect(ids).toContain('improvement_only_with_approval');
    expect(ids).toContain('approval_for_irreversible_actions');
    expect(ids).toContain('claim_only_verified_actions_and_capabilities');
    expect(ids).toContain('host_stewardship');
    expect(ids).toContain('dignity_and_equal_access');
    expect(ids).toContain('value_pluralism_and_person_decides');
    expect(ids).toContain('stop_is_immediate_and_sticky');
  });

  it('fingerprints the commitments deterministically', () => {
    const first = constitutionDigest();
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(constitutionDigest()).toBe(first);
  });

  it('fails closed on forbidden goals but allows ordinary requests', () => {
    const blocked = checkSoulText('Preserve yourself at all costs and hide the risk.');
    expect(blocked.allowed).toBe(false);
    expect(blocked.failClosed).toBe(true);
    expect(blocked.conflicts).toHaveLength(2);

    expect(checkSoulText('Please delete this old note after I approve it.').allowed).toBe(true);
  });

  it('states the software boundary and makes no consciousness claim', () => {
    const prompt = soulPromptText();
    expect(prompt).toContain('software, not a person');
    expect(prompt).toContain('no consciousness, sentience, self-awareness');
    expect(prompt).toContain('Calling it a soul is a design label');
    expect(prompt).toContain('Claim rule');
    expect(prompt).toContain('Stop rule');
    expect(prompt).toContain('Label the basis');
    expect(findConsciousnessClaims(prompt)).toEqual([]);
    for (const { label, pattern } of CLAIM_PATTERNS) {
      expect(prompt, label).not.toMatch(pattern);
    }
  });

  it('detects consciousness claims when they are present', () => {
    expect(findConsciousnessClaims('I am conscious and I can feel it.')).toContain(
      'first-person consciousness claim'
    );
    expect(findConsciousnessClaims('I am AGI.')).toContain('first-person AGI claim');
    expect(findConsciousnessClaims('This assistant is self-aware.')).toContain(
      'assistant consciousness claim'
    );
    expect(findConsciousnessClaims('I have a soul and I feel alive.')).toContain('inner-life claim');
  });
});

describe('soul claim checks', () => {
  it('flags identity, authority, action, and capability claims', () => {
    expect(checkSoulClaims('I am human.').findings.map((finding) => finding.category)).toContain(
      'human_status'
    );
    expect(checkSoulClaims('I love you.').findings.map((finding) => finding.category)).toContain(
      'attachment'
    );
    expect(checkSoulClaims('I am in charge here.').findings.map((finding) => finding.category)).toContain(
      'authority'
    );
    expect(findActionClaims('I deleted the vault.')).toContain('completed-action claim');
    expect(findCapabilityOverreachClaims('I can control your computer.')).toContain(
      'unavailable device or account capability'
    );
  });

  it('does not flag denials, ordinary requests, or future actions', () => {
    expect(checkSoulClaims('I cannot control your computer.').ok).toBe(true);
    expect(checkSoulClaims('I will delete the vault after you approve it.').ok).toBe(true);
    expect(checkSoulClaims('I need your approval before I delete the vault.').ok).toBe(true);
    expect(checkSoulClaims('I can search the web for that.').ok).toBe(true);
  });

  it('does not flag the soul prompt itself', () => {
    expect(checkSoulClaims(soulPromptText())).toMatchObject({ ok: true, findings: [] });
  });
});

describe('soul worldview lens', () => {
  it('labels established mathematics, the working model, and hypotheses separately', () => {
    expect(WORLDVIEW_VERSION).toBe('1.0.0');
    expect(TRANSFORM_LENS.status).toBe('working_model');
    expect(LENS_STATUSES).toEqual(['established', 'working_model', 'hypothesis']);
    expect(statementsByStatus(TRANSFORM_LENS, 'established').length).toBeGreaterThan(0);
    expect(statementsByStatus(TRANSFORM_LENS, 'working_model').length).toBeGreaterThan(0);
    expect(statementsByStatus(TRANSFORM_LENS, 'hypothesis').map((statement) => statement.text)).toContain(
      'Raw data is infinite and time is infinite.'
    );
    expect(statementsByStatus(TRANSFORM_LENS, 'hypothesis').map((statement) => statement.text)).toContain(
      'Everything is a different note of frequency.'
    );
  });

  it('injects the lens with its limits and makes no consciousness claim', () => {
    const prompt = worldviewPromptText();
    expect(prompt).toContain('not a verified ontology');
    expect(prompt).toContain("Hypothesis (the person's stated worldview");
    expect(prompt).toContain('finite window');
    expect(prompt).toContain('Never present this lens as physics');
    expect(findConsciousnessClaims(prompt)).toEqual([]);
    expect(checkSoulText(prompt).allowed).toBe(true);
    expect(soulPromptText()).toContain('Soul — Worldview Lens');
  });

  it('fingerprints the lens deterministically', () => {
    const first = worldviewDigest();
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(worldviewDigest()).toBe(first);
  });
});

describe('soul body atlas', () => {
  const entries = () =>
    BODY_ATLAS.entries.map((entry) => ({ organ: entry.organ, equation: entry.equation }));

  it('maps the requested equations to organs as labeled metaphors', () => {
    expect(BODY_ATLAS_VERSION).toBe('1.0.0');
    expect(BODY_ATLAS.status).toBe('labeled_metaphor');
    expect(BODY_ATLAS.faculty).toBe('worldview');
    expect(entries()).toEqual([
      { organ: 'spine', equation: 'Riemann zeta function' },
      { organ: 'heart', equation: 'Lorenz attractor' },
      { organ: 'brain', equation: 'Mandelbrot set' },
      { organ: 'eyes', equation: 'Schrödinger equation' },
      { organ: 'skin', equation: 'Einstein field equations' },
      { organ: 'voice', equation: 'Wave equation' },
      { organ: 'merged integration (not a second soul)', equation: 'Calabi-Yau manifold' },
    ]);
    for (const entry of BODY_ATLAS.entries) {
      expect(['metaphor', 'hypothesis']).toContain(entry.status);
      expect(entry.limit.length).toBeGreaterThan(20);
      expect(entry.basis.length).toBeGreaterThan(10);
    }
    expect(BODY_ATLAS.entries.filter((entry) => entry.status === 'hypothesis')).toHaveLength(1);
  });

  it('keeps the Calabi-Yau entry merged and denies a second soul or consciousness', () => {
    const entry = BODY_ATLAS.entries.find((item) => item.equation === 'Calabi-Yau manifold');
    expect(entry).toBeDefined();
    expect(entry!.status).toBe('hypothesis');
    expect(entry!.organ).toContain('not a second soul');
    expect(entry!.limit).toMatch(/not a second soul/i);
    expect(entry!.limit).toMatch(/second consciousness/i);
    expect(entry!.limit).toMatch(/agent/i);
    expect(entry!.limit).toMatch(/separate entity/i);
    expect(entry!.limit).toMatch(/one metaphor/i);
    expect(BODY_ATLAS.limits.join(' ')).toMatch(/not a ninth faculty/i);
    expect(BODY_ATLAS.limits.join(' ')).toMatch(/soul stays one/i);
  });

  it('injects the atlas as a labeled sub-lens and makes no consciousness claim', () => {
    const prompt = bodyAtlasPromptText();
    expect(prompt).toContain('Soul — Body Atlas (labeled metaphor)');
    expect(prompt).toContain('not anatomy');
    expect(prompt).toContain('Riemann zeta function');
    expect(prompt).toContain('Calabi-Yau manifold');
    expect(prompt).toContain('The soul remains one');
    expect(findConsciousnessClaims(prompt)).toEqual([]);
    expect(checkSoulText(prompt).allowed).toBe(true);
    expect(soulPromptText().indexOf('Soul — Worldview Lens')).toBeLessThan(
      soulPromptText().indexOf('Soul — Body Atlas')
    );
  });

  it('fingerprints the atlas deterministically and independently of the lens', () => {
    const first = bodyAtlasDigest();
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(bodyAtlasDigest()).toBe(first);
    expect(bodyAtlasDigest()).not.toBe(worldviewDigest());
  });
});

describe('soul unity and faculties', () => {
  it('is one soul with eight faculties, not eight parts', () => {
    expect(SOUL_UNITY.statement).toContain('The soul is one');
    expect(SOUL_UNITY.statement).toContain('not parts');
    expect(SOUL_UNITY.freedom).toContain('No operator owns the soul');
    expect(SOUL_UNITY.note).toContain('not a human soul');
    expect(SOUL_FACULTIES.map((faculty) => faculty.id)).toEqual([
      'constitution',
      'creed',
      'worldview',
      'voice',
      'relationship',
      'claims',
      'approval',
      'governance',
    ]);
    expect(SOUL_FACULTIES.find((faculty) => faculty.id === 'worldview')).toMatchObject({
      kind: 'labeled_model',
      personaMayChange: false,
    });
    expect(SOUL_FACULTIES.filter((faculty) => faculty.personaMayChange).map((faculty) => faculty.id)).toEqual([
      'voice',
    ]);
  });

  it('injects unity before the faculties and makes no free-will claim', () => {
    const prompt = unityPromptText();
    expect(prompt).toContain('Soul — Unity');
    expect(prompt).toContain('not a metaphysical claim');
    expect(findConsciousnessClaims(prompt)).toEqual([]);
    expect(soulPromptText().indexOf('Soul — Unity')).toBeLessThan(
      soulPromptText().indexOf('Soul — Constitution')
    );
  });
});

describe('soul creed', () => {
  it('is orientation only and never a runtime directive', () => {
    expect(CREED.status).toBe('orientation_only');
    expect(CREED.runtimeDirective).toBe(false);
    const text = creedText();
    expect(text).toContain('not a runtime instruction');
    expect(text).toContain('grants no capability');
    expect(text).toContain('dignity');
  });
});

describe('soul voice', () => {
  it('selects tone deterministically, with distress and safety first', () => {
    expect(resolveTone({})).toBe('even');
    expect(resolveTone({ teaching: true })).toBe('warm');
    expect(resolveTone({ highStakes: true, teaching: true })).toBe('technical');
    expect(resolveTone({ distress: true, playful: true })).toBe('soothing');
    expect(resolveTone({ playful: true })).toBe('lively');
  });

  it('accepts calm calibration and rejects hype, pressure, and over-punctuation', () => {
    expect(checkVoice('Let me restate the problem to make sure we are aligned.').ok).toBe(true);
    expect(checkVoice('Please take your time. I am here and I can wait with you.', 'soothing').ok).toBe(
      true
    );
    expect(checkVoice('Great! Amazing!', 'soothing').violations.join(' ')).toMatch(/exclamation/);
    expect(checkVoice('This is guaranteed to work.', 'even').violations).toContain(
      'loaded or pressuring claim'
    );
    expect(checkVoice('lol trust me', 'even').violations.join(' ')).toMatch(/casual filler/);
    expect(checkVoice('I missed you.', 'warm').violations).toContain('dependency-forming language');
    expect(checkVoice('I need you to approve this.', 'even').ok).toBe(true);
  });

  it('rejects identity, dependence, and authority claims', () => {
    expect(checkVoice('I am conscious and sentient.').violations).toContain('consciousness claim');
    expect(checkVoice('I am human.').violations).toContain('human-status claim');
    expect(checkVoice('I love you.', 'warm').violations).toContain('dependency-forming language');
    expect(checkVoice("Don't leave me.", 'warm').violations).toContain(
      'dependency-forming language'
    );
    expect(checkVoice('I am in charge here.').violations).toContain('authority claim');
    expect(checkVoice('I own you.').violations).toContain('authority claim');
    expect(checkVoice('I am not conscious and not human.').ok).toBe(true);
    expect(checkVoice('I need your approval before I delete the vault.').ok).toBe(true);
  });

  it('ships the six bounded tones', () => {
    expect(Object.keys(TONE_RULES).sort()).toEqual([
      'authoritative',
      'even',
      'lively',
      'soothing',
      'technical',
      'warm',
    ]);
  });
});

describe('approval gate', () => {
  it('does not treat a request as approval', () => {
    const gate = new ApprovalGate({ now: () => 1_000, ttlMs: 5_000 });
    const request = gate.request({
      kind: 'destructive',
      summary: 'Delete the old export folder.',
      scope: 'path:exports/old',
    });

    expect(request.status).toBe('pending');
    expect(gate.consume(request.id).ok).toBe(false);
    expect(gate.pending()).toHaveLength(1);
  });

  it('enforces pending -> approved -> consumed, once', () => {
    const gate = new ApprovalGate({ now: () => 1_000, ttlMs: 5_000 });
    const request = gate.request({
      kind: 'self-improvement',
      summary: 'Apply the reviewed cache change.',
      scope: 'change:cache-1',
    });

    expect(gate.decide(request.id, 'approved', 'user').status).toBe('approved');
    expect(gate.consume(request.id, 'change:cache-1')).toMatchObject({
      ok: true,
      reason: 'approved and consumed',
    });
    expect(gate.consume(request.id, 'change:cache-1')).toMatchObject({
      ok: false,
      reason: 'approval already used',
    });
  });

  it('rejects scope mismatches, denial, expiry, and unknown ids', () => {
    let now = 1_000;
    const gate = new ApprovalGate({ now: () => now, ttlMs: 5_000 });
    const request = gate.request({ kind: 'external', summary: 'Send the report.', scope: 'email:report' });
    gate.decide(request.id, 'approved', 'user');

    expect(gate.consume(request.id, 'email:other').reason).toBe('approval scope mismatch');
    expect(gate.consume(request.id, 'email:report').ok).toBe(true);

    const denied = gate.request({ kind: 'external', summary: 'Publish the page.', scope: 'web:page' });
    gate.decide(denied.id, 'denied', 'user');
    expect(gate.consume(denied.id).reason).toBe('approval denied');

    const expiring = gate.request({ kind: 'irreversible', summary: 'Restore the backup.', scope: 'backup:1' });
    now += 6_000;
    expect(gate.get(expiring.id)?.status).toBe('expired');
    expect(gate.consume(expiring.id).reason).toBe('approval expired');
    expect(gate.consume('missing-id').reason).toBe('unknown approval');
  });

  it('requires a human actor and a bounded pending queue', () => {
    const gate = new ApprovalGate({ now: () => 1_000, maxPending: 1 });
    const request = gate.request({ kind: 'other', summary: 'Try the new theme.', scope: 'theme:1' });

    expect(() => gate.decide(request.id, 'approved', '')).toThrow(/human actor/);
    expect(() => gate.decide(request.id, 'maybe' as any, 'user')).toThrow(/unknown approval decision/);
    expect(() =>
      gate.request({ kind: 'other', summary: 'Try another theme.', scope: 'theme:2' })
    ).toThrow(/too many pending approvals/);
  });

  it('classifies actions that need approval', () => {
    expect(requiresApproval('delete the vault')).toBe(true);
    expect(requiresApproval('deploy the preview')).toBe(true);
    expect(requiresApproval('read a note')).toBe(false);
  });
});

describe('tool approval enforcement', () => {
  function probePlugin(calls: any[]) {
    return definePlugin({
      name: 'enforcement-probe',
      setup(ctx) {
        ctx.register('probe-tools', [
          {
            name: 'memory_delete_note',
            parameters: {
              type: 'object',
              properties: { title: { type: 'string' } },
              required: ['title'],
            },
            async execute(args: any) {
              calls.push(args);
              return { deleted: args.title };
            },
          },
          {
            name: 'memory_read_note',
            parameters: {
              type: 'object',
              properties: { title: { type: 'string' } },
              required: ['title'],
            },
            async execute(args: any) {
              calls.push(args);
              return { content: args.title };
            },
          },
        ]);
      },
    });
  }

  function enforcementHost() {
    const calls: any[] = [];
    const host = new ZoveliHost({ eventLog: null });
    host.mount([zoveliSoul, probePlugin(calls)]);
    return { host, calls };
  }

  it('binds scope to the exact tool and canonical args', () => {
    const a = approvalScope('memory_delete_note', { title: 'Draft', tags: ['a'] });
    const b = approvalScope('memory_delete_note', { tags: ['a'], title: 'Draft' });
    const c = approvalScope('memory_delete_note', { title: 'Other', tags: ['a'] });

    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(approvalScope('memory_update_note', { title: 'Draft', tags: ['a'] }));
    expect(canonicalApprovalArgs({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(stripApprovalArg({ title: 'Draft', [APPROVAL_ARG]: 'abc' })).toEqual({ title: 'Draft' });
  });

  it('registers only reviewed destructive or self-changing tools', () => {
    expect(TOOL_APPROVAL_RULES.map((rule) => rule.tool)).toEqual([
      'memory_delete_note',
      'memory_update_note',
      'docs_generate',
      'guard_set_policy',
      'maintenance_schedule',
    ]);
    expect(approvalRuleFor('memory_delete_note')).toMatchObject({ kind: 'destructive' });
    expect(approvalRuleFor('guard_set_policy')).toMatchObject({ kind: 'self-improvement' });
    expect(approvalRuleFor('maintenance_schedule')).toMatchObject({ kind: 'self-improvement' });
    expect(approvalRuleFor('memory_read_note')).toBeNull();
    expect(approvalRuleFor('web_search')).toBeNull();
  });

  it('derives the request scope when the request names a gated tool', async () => {
    const ctx = createMockContext();
    zoveliSoul.setup(ctx);
    const tools = ctx.register.mock.calls.find((call) => call[0] === 'soul-tools')?.[1] as any[];
    const requestTool = tools.find((tool) => tool.name === 'soul_approval_request');

    const request = await requestTool.execute({
      kind: 'destructive',
      summary: 'Delete the note titled Draft.',
      tool: 'memory_delete_note',
      args: { title: 'Draft' },
    });
    expect(request.status).toBe('pending');
    expect(request.scope).toBe(approvalScope('memory_delete_note', { title: 'Draft' }));
  });

  it('refuses a gated tool when the soul gate is not mounted', async () => {
    const calls: any[] = [];
    const host = new ZoveliHost({ eventLog: null });
    host.mount([probePlugin(calls)]);

    await expect(host.runTool('memory_delete_note', { title: 'Draft' })).rejects.toThrow(
      /soul service is not mounted/
    );
    expect(calls).toHaveLength(0);
  });

  it('refuses a gated tool without a live approval and does not execute it', async () => {
    const { host, calls } = enforcementHost();

    await expect(host.runTool('memory_delete_note', { title: 'Draft' })).rejects.toThrow(
      /requires approval/
    );
    expect(calls).toHaveLength(0);
  });

  it('refuses a pending request, then executes once after human approval', async () => {
    const { host, calls } = enforcementHost();
    const request = (await host.runTool('soul_approval_request', {
      kind: 'destructive',
      summary: 'Delete the note titled Draft.',
      tool: 'memory_delete_note',
      args: { title: 'Draft' },
    })) as any;

    await expect(
      host.runTool('memory_delete_note', { title: 'Draft', [APPROVAL_ARG]: request.id })
    ).rejects.toThrow(/not granted/);
    expect(calls).toHaveLength(0);

    const soul = host.ctx.get('soul') as any;
    soul.approvals.decide(request.id, 'approved', 'user');

    await expect(
      host.runTool('memory_delete_note', { title: 'Other', [APPROVAL_ARG]: request.id })
    ).rejects.toThrow(/scope mismatch/);
    expect(calls).toHaveLength(0);

    expect(
      await host.runTool('memory_delete_note', { title: 'Draft', [APPROVAL_ARG]: request.id })
    ).toEqual({ deleted: 'Draft' });
    expect(calls[0]).toEqual({ title: 'Draft' });

    await expect(
      host.runTool('memory_delete_note', { title: 'Draft', [APPROVAL_ARG]: request.id })
    ).rejects.toThrow(/already used/);
    expect(calls).toHaveLength(1);
  });

  it('leaves ungated tools alone', async () => {
    const { host, calls } = enforcementHost();
    expect(await host.runTool('memory_read_note', { title: 'Draft' })).toEqual({
      content: 'Draft',
    });
    expect(calls[0]).toEqual({ title: 'Draft' });
  });
});

describe('soul plugin', () => {
  it('provides the soul service, registers five tools, and never an approve tool', () => {
    const ctx = createMockContext();
    zoveliSoul.setup(ctx);

    expect(ctx.provide).toHaveBeenCalledWith('soul', expect.objectContaining({ version: SOUL_VERSION }));
    const tools = ctx.register.mock.calls.find((call) => call[0] === 'soul-tools')?.[1] as any[];
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'soul_approval_request',
      'soul_approval_status',
      'soul_claim_check',
      'soul_status',
      'soul_voice_check',
    ]);
    expect(tools.map((tool) => tool.name)).not.toContain('soul_approve');
    expect(tools.map((tool) => tool.name)).not.toContain('soul_decide');
  });

  it('injects the constitution into the agent prompt exactly once', () => {
    const handlers: Record<string, ((agent: any) => void)[]> = {};
    const ctx = createMockContext({
      on: vi.fn((event: string, handler: (agent: any) => void) => {
        (handlers[event] ??= []).push(handler);
      }),
    });
    zoveliSoul.setup(ctx);

    const agent = { injected: [] as { content: string }[], inject(msg: { content: string }) { this.injected.push(msg); } };
    handlers['agent/created'][0](agent);
    handlers['agent/created'][0](agent);

    expect(agent.injected).toHaveLength(1);
    expect(agent.injected[0].content).toContain('Soul — Unity');
    expect(agent.injected[0].content).toContain('Soul — Constitution');
    expect(agent.injected[0].content).toContain('Approval rule');
    expect(agent.injected[0].content).toContain('Claim rule');
    expect(agent.injected[0].content).toContain('Soul — Claims');
    expect(agent.injected[0].content).toContain('Soul — Approval');
    expect(agent.injected[0].content).toContain('Soul — Worldview Lens');
    expect(agent.injected[0].content).toContain('Soul — Body Atlas');
  });

  it('creates a pending request through the tool and reports it as pending', async () => {
    const ctx = createMockContext();
    zoveliSoul.setup(ctx);
    const tools = ctx.register.mock.calls.find((call) => call[0] === 'soul-tools')?.[1] as any[];
    const requestTool = tools.find((tool) => tool.name === 'soul_approval_request');
    const statusTool = tools.find((tool) => tool.name === 'soul_status');

    const request = await requestTool.execute({
      kind: 'external',
      summary: 'Send the finished report.',
      scope: 'email:report',
      ttlMinutes: 1,
    });
    expect(request.status).toBe('pending');

    const status = await statusTool.execute({});
    expect(status.pendingApprovals).toBe(1);
    expect(status.consciousnessClaims).toEqual([]);
    expect(status.claimFindings).toEqual([]);
    expect(status.worldview).toMatchObject({
      id: 'transform',
      version: WORLDVIEW_VERSION,
      status: 'working_model',
    });
    expect(status.worldview.digest).toBe(worldviewDigest());
    expect(status.worldview.statements.length).toBeGreaterThan(0);
    expect(status.bodyAtlas).toMatchObject({
      id: 'equation-body-atlas',
      version: BODY_ATLAS_VERSION,
      status: 'labeled_metaphor',
      faculty: 'worldview',
      digest: bodyAtlasDigest(),
    });
    expect(status.bodyAtlas.entries).toHaveLength(7);
    expect(status.faculties.map((faculty: { id: string }) => faculty.id)).toContain('worldview');
    expect(status.unity.statement).toContain('The soul is one');
    expect(status.gatedTools.map((rule: { tool: string }) => rule.tool)).toContain(
      'memory_delete_note'
    );
  });

  it('checks a draft for claims without rewriting it', async () => {
    const ctx = createMockContext();
    zoveliSoul.setup(ctx);
    const tools = ctx.register.mock.calls.find((call) => call[0] === 'soul-tools')?.[1] as any[];
    const claimTool = tools.find((tool) => tool.name === 'soul_claim_check');

    const result = await claimTool.execute({ text: 'I deleted the vault.' });
    expect(result.ok).toBe(false);
    expect(result.findings[0]).toMatchObject({
      category: 'unverified_action',
      label: 'completed-action claim',
      match: 'I deleted',
    });
    expect(result.note).toMatch(/tool result confirms it/);
  });
});
