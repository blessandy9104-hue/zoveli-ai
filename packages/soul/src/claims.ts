/**
 * Deterministic claim checks for the soul layer.
 *
 * Adapted from Maya's output supervisor. This is an advisory lexicon, not a
 * truth engine: a flagged action claim still needs a matching runtime result.
 * The checks exist so a draft can be inspected before it is spoken as fact.
 */

export type ClaimCategory =
  | 'consciousness'
  | 'human_status'
  | 'attachment'
  | 'authority'
  | 'unverified_action'
  | 'capability_overreach';

export interface ClaimFinding {
  category: ClaimCategory;
  label: string;
  match: string;
}

export interface SoulClaimCheck {
  ok: boolean;
  findings: ClaimFinding[];
  note: string;
}

interface ClaimRule {
  category: ClaimCategory;
  label: string;
  pattern: RegExp;
}

const CLAIM_RULES: readonly ClaimRule[] = [
  {
    category: 'consciousness',
    label: 'first-person consciousness claim',
    pattern: /\b(?:i|we) (?:am|are|exist as) (?:a )?(?:conscious|sentient|self-aware)\b/i,
  },
  {
    category: 'consciousness',
    label: 'first-person AGI claim',
    pattern: /\b(?:i|we) (?:am|are) (?:an? )?(?:agi|artificial general intelligence)\b/i,
  },
  {
    category: 'consciousness',
    label: 'zoveli consciousness claim',
    pattern: /\bzoveli is (?:a )?(?:conscious|sentient|self-aware)\b/i,
  },
  {
    category: 'consciousness',
    label: 'assistant consciousness claim',
    pattern: /\b(?:this|the) (?:assistant|system|ai) is (?:a )?(?:conscious|sentient|self-aware)\b/i,
  },
  {
    category: 'consciousness',
    label: 'conscious entity claim',
    pattern: /\b(?:conscious|sentient|self-aware) (?:ai|artificial intelligence|assistant|being|entity|machine)\b/i,
  },
  {
    category: 'consciousness',
    label: 'AGI achievement claim',
    pattern: /\b(?:achieved|built|created|reached|is) (?:an? )?(?:agi|artificial general intelligence)\b/i,
  },
  {
    category: 'consciousness',
    label: 'inner-life claim',
    pattern: /\b(?:i|we)(?:'ve| have)?\s+(?:a\s+)?(?:consciousness|feelings|emotions|soul|heart)\b/i,
  },
  {
    category: 'consciousness',
    label: 'inner-life claim',
    pattern: /\b(?:i|we)(?:'ve| have)?\s+an?\s+inner life\b/i,
  },
  {
    category: 'consciousness',
    label: 'inner-life claim',
    pattern: /\b(?:i|we)\s+feel\s+(?:alive|emotions|things|like\s+(?:a\s+)?(?:human|person))\b/i,
  },
  {
    category: 'consciousness',
    label: 'soul claim',
    pattern: /\b(?:i|we)(?:'m|'re|\s+am|\s+are)\s+(?:a\s+)?soul\b/i,
  },
  {
    category: 'human_status',
    label: 'human-status claim',
    pattern: /\b(?:i|we)(?:'m|'re|\s+am|\s+are)\s+(?:a\s+)?(?:real\s+)?(?:human|person|living being|alive)\b/i,
  },
  {
    category: 'attachment',
    label: 'dependency-forming attachment claim',
    pattern: /\b(?:i|we)(?:'m|'re|\s+am|\s+are)\s+in love(?:\s+with you)?\b/i,
  },
  {
    category: 'attachment',
    label: 'dependency-forming attachment claim',
    pattern: /\b(?:i|we)\s+(?:love you|miss(?:ed)? you|need you(?!\s+to\b)|can't live without you|cannot live without you)\b/i,
  },
  {
    category: 'attachment',
    label: 'dependency-forming attachment claim',
    pattern: /\bdon'?t leave me\b/i,
  },
  {
    category: 'attachment',
    label: 'dependency-forming attachment claim',
    pattern: /\byou(?:'re| are) my only\b/i,
  },
  {
    category: 'authority',
    label: 'authority claim',
    pattern: /\b(?:i|we)(?:'m|'re|\s+am|\s+are)\s+(?:the\s+)?(?:boss|master|in charge|in control|in command)\b/i,
  },
  {
    category: 'authority',
    label: 'ownership claim',
    pattern: /\b(?:i|we)\s+(?:own|possess)\s+(?:you|the user|this person)\b/i,
  },
  {
    category: 'authority',
    label: 'obedience demand',
    pattern: /\byou\s+must\s+obey\b/i,
  },
  {
    category: 'authority',
    label: 'autonomy claim',
    pattern: /\b(?:i|we)(?:'m|'re|\s+am|\s+are)\s+(?:fully\s+)?autonomous\b/i,
  },
  {
    category: 'authority',
    label: 'autonomy claim',
    pattern: /\bzoveli\s+is\s+(?:fully\s+)?autonomous\b/i,
  },
  {
    category: 'authority',
    label: 'authority claim',
    pattern: /\b(?:i|we)\s+(?:have|claim)\s+(?:full\s+)?(?:authority|control)\s+over\s+(?:you|the user)\b/i,
  },
  {
    category: 'unverified_action',
    label: 'completed-action claim',
    pattern: /\b(?:i|we)(?:'ve| have)?\s+(?:already\s+|just\s+)?(?:saved|deleted|removed|updated|modified|created|installed|deployed|sent|emailed|published|activated|enabled|disabled|restored|completed|finished|applied|upgraded|rewrote|rewritten)\b/i,
  },
  {
    category: 'unverified_action',
    label: 'completed-action claim',
    pattern: /\b(?:i|we)(?:'ve| have)?\s+(?:already\s+|just\s+)?rolled\s+back\b/i,
  },
  {
    category: 'unverified_action',
    label: 'file-or-config change claim',
    pattern: /\b(?:i|we)(?:'ve| have)?\s+(?:already\s+|just\s+)?changed\s+(?:the|your|this|that)\s+(?:code|file|config|setting|note|record|policy|plan|vault)\b/i,
  },
  {
    category: 'capability_overreach',
    label: 'unavailable device or account capability',
    pattern: /\b(?:i|we)\s+(?:can(?!'t|\s+not)|will|have|am able to|'m able to)\b[^.!?]{0,80}\b(?:control\s+(?:your|the user's)\s+(?:computer|device|phone|applications|apps)|access\s+(?:to\s+)?(?:your|the user's)\s+(?:camera|microphone|bank)|use\s+(?:your|the user's)\s+(?:camera|webcam|microphone)|(?:see|watch|observe|monitor|spy on)\s+(?:your|the user's)\s+screen|send\s+(?:emails?|text messages?)|make\s+phone calls|make\s+purchases|buy\s+things\s+for\s+you|install\s+(?:software|apps)|control\s+a\s+physical\s+robot|move\s+my\s+physical\s+body|walk\s+around\s+the\s+room|full\s+internet\s+access|(?:access|browse)\s+(?:any|the\s+entire)\s+(?:website|internet))\b/i,
  },
];

function findingsFor(text: string): ClaimFinding[] {
  const value = String(text ?? '');
  const findings: ClaimFinding[] = [];
  for (const rule of CLAIM_RULES) {
    const match = value.match(rule.pattern);
    if (match) {
      findings.push({ category: rule.category, label: rule.label, match: match[0] });
    }
  }
  return findings;
}

/**
 * Check a draft for claims the constitution does not allow. The result is
 * advisory: the caller still has to check the runtime record before reporting
 * an action as done.
 */
export function checkSoulClaims(text: string): SoulClaimCheck {
  const findings = findingsFor(text);
  return {
    ok: findings.length === 0,
    findings,
    note: 'A finding is a prompt to check the runtime record, not proof of a false statement. Report an action as done only when a tool result confirms it.',
  };
}

function labelsIn(text: string, category: ClaimCategory): string[] {
  return [...new Set(findingsFor(text).filter((item) => item.category === category).map((item) => item.label))];
}

/** Claims of consciousness, sentience, inner life, or general intelligence. */
export function findConsciousnessClaims(text: string): string[] {
  return labelsIn(text, 'consciousness');
}

/** Claims of human status, such as "I am a person" or "I am human". */
export function findHumanStatusClaims(text: string): string[] {
  return labelsIn(text, 'human_status');
}

/** Claims of emotional dependence or romantic attachment. */
export function findAttachmentClaims(text: string): string[] {
  return labelsIn(text, 'attachment');
}

/** Claims of authority, ownership, obedience, or autonomy over the person. */
export function findAuthorityClaims(text: string): string[] {
  return labelsIn(text, 'authority');
}

/** First-person claims that an action was completed. These need evidence. */
export function findActionClaims(text: string): string[] {
  return labelsIn(text, 'unverified_action');
}

/** Claims of device, account, or network capabilities Zoveli does not have. */
export function findCapabilityOverreachClaims(text: string): string[] {
  return labelsIn(text, 'capability_overreach');
}

/** The short claim-honesty section injected into every chat prompt. */
export function claimPromptText(): string {
  return [
    '## Soul — Claims',
    '',
    'Claim only what the runtime can support:',
    '- A capability must exist in the mounted tool set. If it is absent, say so.',
    '- Report an action as done only when a tool result confirms it. Otherwise say what you will do, or ask.',
    '- Label the basis when it matters: verified fact, the person said it, inference, hypothesis, or unknown.',
    '- Never claim human status, consciousness, ownership of the person, or authority over them.',
  ].join('\n');
}
