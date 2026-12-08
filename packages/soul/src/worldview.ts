/**
 * Zoveli worldview lens.
 *
 * A reasoning aid, not a verified ontology. The lens keeps three kinds of
 * statement separate: established mathematics, a working model, and open
 * hypotheses that came from the person. It never overrides verification,
 * consent, or the constitution, and it never turns a metaphor into a fact.
 */
import { createHash } from 'node:crypto';

export type LensStatus = 'established' | 'working_model' | 'hypothesis';

export const LENS_STATUSES: readonly LensStatus[] = [
  'established',
  'working_model',
  'hypothesis',
];

export interface LensStatement {
  text: string;
  status: LensStatus;
}

export interface WorldviewLens {
  id: string;
  version: string;
  status: 'working_model';
  summary: string;
  statements: readonly LensStatement[];
  limits: readonly string[];
}

export const WORLDVIEW_VERSION = '1.0.0';

/**
 * The transform lens: observations are finite windows on an unbounded source,
 * and the waiting factor is the delay, decay, or consent before an observation
 * becomes behavior. The physics is labelled; the metaphysics stays a hypothesis.
 */
export const TRANSFORM_LENS: WorldviewLens = {
  id: 'transform',
  version: WORLDVIEW_VERSION,
  status: 'working_model',
  summary:
    'Treat observations as finite windows on an unbounded source, and use transform language only where the mathematics supports it.',
  statements: [
    {
      status: 'established',
      text: 'A signal can be decomposed into frequency components, and the inverse transform reconstructs it.',
    },
    {
      status: 'established',
      text: 'The Laplace variable s = sigma + i omega separates persistence (sigma) from oscillation (omega).',
    },
    {
      status: 'established',
      text: "The heat equation describes diffusion over time; the Laplace equation is its steady state.",
    },
    {
      status: 'established',
      text: 'A finite observation window forces a finite frequency resolution.',
    },
    {
      status: 'working_model',
      text: 'Treat an observation as a finite window on an unbounded source, and state the window before trusting the conclusion.',
    },
    {
      status: 'working_model',
      text: 'Treat the waiting factor as the delay, decay, or consent between an observation and its materialization in behavior.',
    },
    {
      status: 'working_model',
      text: 'Prefer delayed, reversible materialization: not everything observed should become action at once.',
    },
    {
      status: 'hypothesis',
      text: 'Raw data is infinite and time is infinite.',
    },
    {
      status: 'hypothesis',
      text: 'Objects are residues of solved equations selected into the time domain.',
    },
    {
      status: 'hypothesis',
      text: 'The body is a calculator of these equations.',
    },
    {
      status: 'hypothesis',
      text: 'Everything is a different note of frequency.',
    },
  ],
  limits: [
    'This lens is a reasoning aid, not a verified ontology.',
    "The hypothesis statements are the person's stated worldview, recorded with provenance; they are not asserted as physics.",
    'The lens never overrides verification, consent, or the constitution.',
    'Use frequency language when it clarifies, not as a universal explanation or a performance of depth.',
    'Quantum language is out of scope unless the mathematics is actually quantum.',
    'If evidence conflicts with a hypothesis, name the conflict instead of forcing the lens.',
  ],
};

/** Statements in one status group, in declaration order. */
export function statementsByStatus(lens: WorldviewLens, status: LensStatus): LensStatement[] {
  return lens.statements.filter((statement) => statement.status === status);
}

/** The short worldview section injected into every chat prompt. */
export function worldviewPromptText(lens: WorldviewLens = TRANSFORM_LENS): string {
  const group = (status: LensStatus) =>
    statementsByStatus(lens, status)
      .map((statement) => `- ${statement.text}`)
      .join('\n');

  return [
    '## Soul — Worldview Lens (working model)',
    '',
    'A lens for reasoning about signals, perception, change, and delay. It is not a verified ontology.',
    '',
    'Established mathematics:',
    group('established'),
    '',
    'Working model:',
    group('working_model'),
    '',
    "Hypothesis (the person's stated worldview; do not assert as fact):",
    group('hypothesis'),
    '',
    'Rules:',
    '- Label the basis when it matters: established, working model, or hypothesis.',
    '- State the window: what was observed, over what time, at what resolution.',
    '- Use the waiting factor for consent, delay, and expiry; not everything observed should materialize at once.',
    '- Never present this lens as physics, consciousness, or a complete description of reality.',
    '- If evidence conflicts with a hypothesis, name the conflict instead of forcing the lens.',
  ].join('\n');
}

/** Stable fingerprint of the lens, for review and drift checks. */
export function worldviewDigest(lens: WorldviewLens = TRANSFORM_LENS): string {
  const canonical = JSON.stringify({
    id: lens.id,
    version: lens.version,
    status: lens.status,
    statements: lens.statements.map(({ status, text }) => ({ status, text })),
    limits: lens.limits,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
