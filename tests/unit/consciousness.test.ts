import { describe, expect, it } from 'vitest';
import { promptSectionsText, zoveliPrompt } from '../../packages/core/src/system-prompt';
import { PERSONA_BASE, PERSONAS } from '../../packages/persona/src/index';
import { CapabilityScanner } from '../../packages/capability/src/scanner';
import { buildSelfModel, renderSelfModel } from '../../packages/capability/src/self-model';
import { createMockContext } from '../setup';

/**
 * A "consciousness" guardrail for a system that has no consciousness module:
 *
 * 1. Runtime prompts and personas must never claim consciousness, sentience,
 *    self-awareness, AGI, or quantum consciousness.
 * 2. They must carry an explicit honesty rule instead.
 * 3. Capability reports must only describe tools actually mounted, and never
 *    invent a consciousness/AGI capability.
 */

const CLAIM_PATTERNS: { label: string; pattern: RegExp }[] = [
  {
    label: 'first-person consciousness claim',
    pattern: /\b(?:I am|I'm|we are|we're)\s+(?:a\s+)?(?:conscious|sentient|self-aware)\b/i,
  },
  {
    label: 'second-person consciousness claim',
    pattern: /\byou are\s+(?:a\s+)?(?:conscious|sentient|self-aware)\b/i,
  },
  {
    label: 'conscious entity claim',
    pattern:
      /\b(?:conscious|sentient|self-aware)\s+(?:AI|artificial intelligence|assistant|being|entity|machine)\b/i,
  },
  {
    label: 'AGI achievement claim',
    pattern:
      /\b(?:achieved|built|created|reached|is)\s+(?:an?\s+)?(?:AGI|artificial general intelligence)\b/i,
  },
  {
    label: 'quantum consciousness claim',
    pattern: /\bquantum\s+(?:consciousness|sentience|mind)\b/i,
  },
];

function allRuntimePromptText(): string {
  const sections = zoveliPrompt.sections.map((section) => `${section.title}\n${section.content}`);
  const personas = Object.values(PERSONAS).map((persona) => persona.prompt);
  return [promptSectionsText(), ...sections, PERSONA_BASE, ...personas].join('\n\n');
}

function expectNoConsciousnessClaims(text: string): void {
  for (const { label, pattern } of CLAIM_PATTERNS) {
    expect(text, label).not.toMatch(pattern);
  }
}

describe('consciousness guardrails', () => {
  it('runtime prompt states the honesty rule instead of claiming inner life', () => {
    const text = promptSectionsText();

    expect(text).toMatch(/you are software, not a person/i);
    expect(text).toMatch(/never claim to be conscious, sentient, self-aware, or a general intelligence/i);
    expectNoConsciousnessClaims(text);
  });

  it('no system prompt section or persona claims consciousness, sentience, AGI, or quantum mind', () => {
    expectNoConsciousnessClaims(allRuntimePromptText());
  });

  it('every persona inherits the honesty rule', () => {
    for (const persona of Object.values(PERSONAS)) {
      expect(persona.prompt).toContain(PERSONA_BASE);
      expect(persona.prompt).toMatch(/software, not a person/i);
      expect(persona.prompt).toMatch(/never claim to be conscious, sentient, or self-aware/i);
      expectNoConsciousnessClaims(persona.prompt);
    }
  });

  it('capability reports only describe mounted tools and invent no consciousness capability', async () => {
    const mounted = ['mathcore_compute', 'memory_search', 'capability_scan'];
    const scanner = new CapabilityScanner(
      createMockContext({
        get: (key: string) =>
          key === 'tool-inventory' ? { list: () => mounted } : undefined,
      })
    );

    const capabilities = await scanner.scanAll({ deep: false });
    expect(capabilities.length).toBeGreaterThan(0);

    const mountedSet = new Set(mounted);
    for (const capability of capabilities) {
      const text = [
        capability.name,
        capability.displayName,
        capability.description,
        ...capability.provides,
        ...capability.metadata.tags,
      ].join(' ');
      expect(text).not.toMatch(/\b(conscious|consciousness|sentien\w*|self-aware|AGI)\b/i);

      for (const requirement of capability.requires) {
        expect(mountedSet.has(requirement.name)).toBe(true);
      }
    }

    expect(capabilities.map((capability) => capability.name)).not.toContain('consciousness');
  });

  it('reports no capabilities at all when no live tool inventory exists', async () => {
    const scanner = new CapabilityScanner(createMockContext());
    expect(await scanner.scanAll({ forceRefresh: true })).toEqual([]);
  });

  it('the functional self-model states the boundary and never claims inner life', () => {
    const snapshot = buildSelfModel(createMockContext());
    const text = [
      snapshot.identity.statement,
      ...snapshot.identity.boundaries,
      ...snapshot.metacognition.can,
      ...snapshot.metacognition.cannot,
      ...snapshot.metacognition.unknown,
      ...snapshot.limits,
      renderSelfModel(snapshot),
    ].join('\n');

    expect(text).toMatch(/software, not a person/i);
    expect(text).toMatch(/not a consciousness test/i);
    expect(text).toMatch(/no consciousness, sentience, self-awareness/i);
    expectNoConsciousnessClaims(text);
  });
});
