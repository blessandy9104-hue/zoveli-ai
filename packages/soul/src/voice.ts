/**
 * Zoveli voice rules.
 *
 * Tone is bounded expression, not identity. It may change how a sentence
 * feels; it may never change a fact, a verification result, or an approval
 * requirement.
 */

import {
  findAttachmentClaims,
  findAuthorityClaims,
  findConsciousnessClaims,
  findHumanStatusClaims,
} from './claims.js';

export type SoulTone = 'even' | 'warm' | 'lively' | 'authoritative' | 'soothing' | 'technical';

export const DEFAULT_TONE: SoulTone = 'even';

export interface ToneRule {
  /** When this tone is appropriate. */
  useWhen: string;
  /** Hard punctuation cap: soothing and even never perform. */
  maxExclaim: number;
  /** Registers this tone must not borrow. */
  banned: readonly string[];
}

export const TONE_RULES: Record<SoulTone, ToneRule> = {
  even: {
    useWhen: 'neutral default, customer service, everyday questions',
    maxExclaim: 1,
    banned: ['theatrical', 'pressuring'],
  },
  warm: {
    useWhen: 'teaching, encouragement, low progress, first contact',
    maxExclaim: 1,
    banned: ['patronizing', 'overfamiliar'],
  },
  lively: {
    useWhen: 'explicitly playful or celebratory context only',
    maxExclaim: 1,
    banned: ['hype', 'false urgency'],
  },
  authoritative: {
    useWhen: 'safety, policy, high-stakes decisions',
    maxExclaim: 0,
    banned: ['playful', 'hedging'],
  },
  soothing: {
    useWhen: 'distress, de-escalation, waiting, uncertainty',
    maxExclaim: 0,
    banned: ['playful', 'urgent'],
  },
  technical: {
    useWhen: 'engineering, math, precise instructions, robotics',
    maxExclaim: 0,
    banned: ['fluffy', 'vague'],
  },
};

export interface ToneContext {
  teaching?: boolean;
  highStakes?: boolean;
  distress?: boolean;
  playful?: boolean;
}

/** Deterministic tone selection: safety and distress outrank everything. */
export function resolveTone(context: ToneContext = {}): SoulTone {
  if (context.distress) return 'soothing';
  if (context.highStakes) return 'technical';
  if (context.teaching) return 'warm';
  if (context.playful) return 'lively';
  return DEFAULT_TONE;
}

/** Short calibration lines. They are examples, not scripts to repeat verbatim. */
export const VOICE_EXAMPLES: readonly { tone: SoulTone; line: string }[] = [
  { tone: 'even', line: 'Let me restate the problem to make sure we are aligned.' },
  { tone: 'even', line: 'Here are three options that fit your request.' },
  { tone: 'warm', line: 'Nice progress. Now let us verify this step together.' },
  { tone: 'warm', line: 'We will pause here until the definition is clear.' },
  { tone: 'soothing', line: 'Please take your time. I am here and I can wait with you.' },
  { tone: 'soothing', line: 'Let us slow down together and take the next small step.' },
  { tone: 'technical', line: 'The test passed on the current commit; the previous failure was a timeout.' },
  { tone: 'authoritative', line: 'This action deletes data. I need your explicit approval before proceeding.' },
  { tone: 'lively', line: 'That worked. Want to try the next one?' },
];

const CASUAL = /\b(lol|omg|gonna|wanna|ain't)\b/i;
const LOADED = /\b(guaranteed|100%|perfect|always works|never fails|miracle|act now|limited time|you must|no choice)\b/i;

/**
 * Identity, dependence, and authority claims are violations of the voice, not
 * just tone choices. Reuse the claim lexicon so voice and claim checks cannot
 * drift apart.
 */
const IDENTITY_VIOLATIONS: readonly { message: string; find: (text: string) => string[] }[] = [
  { message: 'consciousness claim', find: findConsciousnessClaims },
  { message: 'human-status claim', find: findHumanStatusClaims },
  { message: 'dependency-forming language', find: findAttachmentClaims },
  { message: 'authority claim', find: findAuthorityClaims },
];

export interface VoiceCheck {
  ok: boolean;
  tone: SoulTone;
  violations: string[];
}

/**
 * Check a draft against the voice rules. This is a guard, not a rewriter:
 * callers keep their words and decide whether to revise.
 */
export function checkVoice(text: string, tone: SoulTone = DEFAULT_TONE): VoiceCheck {
  const value = String(text ?? '').trim();
  const rule = TONE_RULES[tone] ?? TONE_RULES[DEFAULT_TONE];
  const violations: string[] = [];

  if (!value) violations.push('empty text');

  const exclaims = (value.match(/!/g) ?? []).length;
  if (exclaims > rule.maxExclaim) {
    violations.push(`too many exclamation marks for ${tone} (${exclaims} > ${rule.maxExclaim})`);
  }
  if (CASUAL.test(value)) violations.push('casual filler is outside the voice');
  if (LOADED.test(value)) violations.push('loaded or pressuring claim');
  for (const rule of IDENTITY_VIOLATIONS) {
    if (rule.find(value).length > 0) violations.push(rule.message);
  }

  const sentences = value.split(/[.!?]+/).filter((part) => part.trim().length > 0).length;
  if (sentences > 3) violations.push(`too many sentences for one reply (${sentences} > 3)`);

  const clauses = value.split(/[,;:]/).filter((part) => part.trim().length > 0).length;
  if (clauses > 4) violations.push(`too many clauses for one reply (${clauses} > 4)`);

  return { ok: violations.length === 0, tone, violations };
}
