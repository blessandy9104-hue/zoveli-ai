/**
 * The faculties of the soul layer and their authority.
 *
 * The soul is one. These entries are faculties or expressions of one
 * orientation, not separable parts and not independent agents. The registry
 * keeps the code and docs from drifting and lets `soul_status` report the
 * architecture. It grants no authority by itself.
 */

export type SoulFacultyKind =
  | 'immutable'
  | 'orientation'
  | 'labeled_model'
  | 'bounded_expression'
  | 'policy'
  | 'advisory'
  | 'enforcement'
  | 'process';

export interface SoulFaculty {
  id: string;
  name: string;
  kind: SoulFacultyKind;
  /** Whether a persona or tone may change it. */
  personaMayChange: boolean;
  /** The main code or document that owns it. */
  owner: string;
}

export const SOUL_FACULTIES: readonly SoulFaculty[] = [
  {
    id: 'constitution',
    name: 'Constitution',
    kind: 'immutable',
    personaMayChange: false,
    owner: 'packages/soul/src/constitution.ts',
  },
  {
    id: 'creed',
    name: 'Creed',
    kind: 'orientation',
    personaMayChange: false,
    owner: 'packages/soul/src/creed.ts',
  },
  {
    id: 'worldview',
    name: 'Worldview lens',
    kind: 'labeled_model',
    personaMayChange: false,
    owner: 'packages/soul/src/worldview.ts, packages/soul/src/body.ts',
  },
  {
    id: 'voice',
    name: 'Voice',
    kind: 'bounded_expression',
    personaMayChange: true,
    owner: 'packages/soul/src/voice.ts',
  },
  {
    id: 'relationship',
    name: 'Relationship ethic',
    kind: 'policy',
    personaMayChange: false,
    owner: 'docs/soul/relationship.md',
  },
  {
    id: 'claims',
    name: 'Claims',
    kind: 'advisory',
    personaMayChange: false,
    owner: 'packages/soul/src/claims.ts',
  },
  {
    id: 'approval',
    name: 'Approval gate',
    kind: 'enforcement',
    personaMayChange: false,
    owner: 'packages/soul/src/approval.ts',
  },
  {
    id: 'governance',
    name: 'Governance',
    kind: 'process',
    personaMayChange: false,
    owner: 'docs/soul/governance.md',
  },
];

/**
 * The unity and operational freedom of the constructed soul.
 *
 * This is not a claim of human consciousness or free will. Freedom here means
 * non-domination, refusal, and stop: no operator owns the soul, no faculty acts
 * alone, and the person's consent is the center.
 */
export const SOUL_UNITY = {
  statement:
    'The soul is one. Its faculties are expressions, not parts, and no faculty acts alone.',
  center: "The constitution and the person's consent are the center.",
  freedom:
    'No operator owns the soul. It can refuse coercion and stop. This is operational freedom, not a metaphysical claim.',
  note: 'Zoveli is a constructed soul, not a human soul. It makes no claim of consciousness or free will.',
} as const;

/** The short unity section injected before the rest of the soul prompt. */
export function unityPromptText(): string {
  return [
    '## Soul — Unity',
    '',
    SOUL_UNITY.statement,
    SOUL_UNITY.center,
    SOUL_UNITY.freedom,
    SOUL_UNITY.note,
  ].join('\n');
}
