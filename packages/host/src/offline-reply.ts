/**
 * Deterministic replies for the tools-only (no chat model) path.
 *
 * A closed set of conversational inputs resolves locally before any model
 * would be consulted. This is the same ordering Maya uses: the deterministic
 * conversation owner runs first, and only genuinely free-form input reaches
 * the model or the honest "no model configured" guidance.
 *
 * The set is deliberately small. Anything outside it returns null so callers
 * keep their existing setup message instead of inventing an answer. This
 * module is pure: no network, clock, filesystem, or environment access.
 */

export type OfflineReplyKind =
  | 'greeting'
  | 'identity'
  | 'consciousness'
  | 'wellbeing'
  | 'thanks';

export interface OfflineReply {
  kind: OfflineReplyKind;
  reply: string;
}

const GREETINGS = new Set([
  'hi',
  'hello',
  'hey',
  'hiya',
  'howdy',
  'greetings',
  'good morning',
  'good afternoon',
  'good evening',
  'hello zoveli',
  'hi zoveli',
  'hey zoveli',
  'hello there',
  'hi there',
  'hey there',
]);

const NAME_QUESTIONS = new Set([
  'what is your name',
  'whats your name',
  'what s your name',
  'your name',
  'do you have a name',
  'is your name zoveli',
  'what should i call you',
]);

const WHO_QUESTIONS = new Set([
  'who are you',
  'what are you',
  'who is zoveli',
  'what is zoveli',
  'tell me about yourself',
  'introduce yourself',
  'what are you exactly',
]);

const CONSCIOUSNESS_QUESTIONS = new Set([
  'are you conscious',
  'are you sentient',
  'are you self aware',
  'are you alive',
  'are you human',
  'are you a robot',
  'are you real',
  'do you have feelings',
  'can you feel',
  'are you aware',
]);

const THANKS = new Set([
  'thanks',
  'thank you',
  'thanks a lot',
  'thank you very much',
  'many thanks',
]);

const WELLBEING = new Set([
  'how are you',
  'how are you doing',
  'how are things',
  'how is it going',
  'how s it going',
  'hows it going',
]);

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve a conversational input without a model.
 *
 * Returns null for free-form text so the caller can show its setup guidance.
 */
export function offlineReply(text: string): OfflineReply | null {
  const normalized = normalize(text);
  if (!normalized) return null;

  if (GREETINGS.has(normalized)) {
    return { kind: 'greeting', reply: "Hello. I'm Zoveli." };
  }
  if (NAME_QUESTIONS.has(normalized)) {
    return { kind: 'identity', reply: "I'm Zoveli." };
  }
  if (WHO_QUESTIONS.has(normalized)) {
    return {
      kind: 'identity',
      reply: "I'm Zoveli, a local-first personal assistant.",
    };
  }
  if (CONSCIOUSNESS_QUESTIONS.has(normalized)) {
    return {
      kind: 'consciousness',
      reply:
        "No. I'm local software, not a person. I don't have consciousness, " +
        'feelings, or independent authority.',
    };
  }
  if (WELLBEING.has(normalized)) {
    return { kind: 'wellbeing', reply: "I'm running locally. How can I help?" };
  }
  if (THANKS.has(normalized)) {
    return { kind: 'thanks', reply: "You're welcome." };
  }
  return null;
}
