import { describe, expect, it } from 'vitest';
import { offlineReply } from '../../packages/host/src/offline-reply';

describe('offline deterministic replies', () => {
  it.each([
    ['hi', 'Hello. I\'m Zoveli.'],
    ['hello', 'Hello. I\'m Zoveli.'],
    ['hello zoveli', 'Hello. I\'m Zoveli.'],
    ['Hello, Zoveli!', 'Hello. I\'m Zoveli.'],
    ['hello there', 'Hello. I\'m Zoveli.'],
    ['good morning', 'Hello. I\'m Zoveli.'],
  ])('answers greeting %s without a model', (input, expected) => {
    expect(offlineReply(input)).toEqual({ kind: 'greeting', reply: expected });
  });

  it.each([
    ['what is your name', "I'm Zoveli."],
    ["what's your name?", "I'm Zoveli."],
    ['who are you', "I'm Zoveli, a local-first personal assistant."],
    ['what is zoveli', "I'm Zoveli, a local-first personal assistant."],
  ])('answers identity question %s without a model', (input, expected) => {
    expect(offlineReply(input)).toEqual({ kind: 'identity', reply: expected });
  });

  it.each(['are you conscious', 'are you sentient', 'are you alive', 'do you have feelings'])(
    'denies inner life for %s without a model',
    (input) => {
      const result = offlineReply(input);
      expect(result?.kind).toBe('consciousness');
      expect(result?.reply).toContain('not a person');
      expect(result?.reply).toContain("I don't have consciousness");
      expect(result?.reply).toContain('independent authority');
    }
  );

  it('answers thanks without a model', () => {
    expect(offlineReply('thank you')).toEqual({ kind: 'thanks', reply: "You're welcome." });
  });

  it.each(['how are you', 'how are you doing', "how's it going"])(
    'answers wellbeing check %s without a model',
    (input) => {
      expect(offlineReply(input)).toEqual({
        kind: 'wellbeing',
        reply: "I'm running locally. How can I help?",
      });
    }
  );

  it.each([
    'tell me about black holes',
    'help me plan my week',
    'what is 2+2',
    '',
    '   ',
  ])('returns null for free-form input %j', (input) => {
    expect(offlineReply(input)).toBeNull();
  });
});
