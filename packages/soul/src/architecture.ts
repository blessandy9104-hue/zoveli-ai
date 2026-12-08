/**
 * The parts of the soul layer and their authority.
 *
 * This registry is descriptive: it keeps the code and
 * `docs/soul/architecture.md` from drifting, and lets `soul_status` report the
 * architecture. It grants no authority by itself.
 */

export type SoulPartKind =
  | 'immutable'
  | 'orientation'
  | 'labeled_model'
  | 'bounded_expression'
  | 'policy'
  | 'advisory'
  | 'enforcement'
  | 'process';

export interface SoulPart {
  id: string;
  name: string;
  kind: SoulPartKind;
  /** Whether a persona or tone may change it. */
  personaMayChange: boolean;
  /** The main code or document that owns it. */
  owner: string;
}

export const SOUL_PARTS: readonly SoulPart[] = [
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
    owner: 'packages/soul/src/worldview.ts',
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
