/**
 * Event-based commentary tests (Category 6). Pure logic from src/game/commentary.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PHRASES,
  PRIORITY,
  createPhraseMemory,
  createSpeechState,
  decideSpeech,
  eventToCommentary,
  fill,
  minGapFor,
  pickLine,
} from '../src/game/commentary.ts';

const ctx = {
  home: 'Crimson FC',
  away: 'Azure United',
  teamNames: ['Crimson FC', 'Azure United'],
  scoreHome: 2,
  scoreAway: 1,
};

test('every category has an original phrase bank of at least two lines', () => {
  for (const [cat, bank] of Object.entries(PHRASES)) {
    assert.ok(bank.length >= 2, `${cat} has ${bank.length} lines`);
    assert.ok(PRIORITY[cat] !== undefined, `${cat} has a priority`);
  }
});

test('fill replaces every placeholder and never leaves braces behind', () => {
  const out = fill('{team} lead {hs}-{as} at {home} v {away}', {
    team: 'X',
    hs: 2,
    as: 1,
    home: 'H',
    away: 'A',
  });
  assert.equal(out, 'X lead 2-1 at H v A');
  for (const bank of Object.values(PHRASES)) {
    for (const line of bank) {
      const filled = fill(line, { team: 'T', home: 'H', away: 'A', hs: 0, as: 0 });
      assert.ok(!/[{}]/.test(filled), `unfilled placeholder in: ${line}`);
    }
  }
});

test('anti-repeat: the same category does not repeat the last three lines', () => {
  const mem = createPhraseMemory();
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const recent = [];
  for (let i = 0; i < 200; i++) {
    const line = pickLine(mem, 'save', {}, rand);
    assert.ok(!recent.slice(-3).includes(line), `repeated within window: ${line}`);
    recent.push(line);
  }
});

test('pickLine still returns a line when every candidate is recent (small banks)', () => {
  const mem = createPhraseMemory();
  const line = pickLine(mem, 'tackle', {}, () => 0);
  assert.equal(line, PHRASES.tackle[0]);
  // Bank has one line, so it repeats by necessity; must not throw or be empty
  assert.ok(pickLine(mem, 'tackle', {}, () => 0).length > 0);
});

test('goal events name the scoring team and the live score', () => {
  const pick = eventToCommentary({ type: 'goal', team: 1 }, ctx);
  assert.equal(pick.cat, 'goal');
  assert.equal(pick.vars.team, 'Azure United');
  assert.equal(pick.vars.hs, 2);
  assert.equal(pick.vars.as, 1);
});

test('events map to the right commentary categories', () => {
  const cat = (ev) => eventToCommentary(ev, ctx)?.cat ?? null;
  assert.equal(cat({ type: 'save' }), 'save');
  assert.equal(cat({ type: 'post' }), 'post');
  assert.equal(cat({ type: 'gasp' }), 'miss');
  assert.equal(cat({ type: 'perfectShoot' }), 'perfect');
  assert.equal(cat({ type: 'card' }), 'card');
  assert.equal(cat({ type: 'whistleHalf' }), 'half');
  assert.equal(cat({ type: 'whistleFull' }), 'full');
});

test('routine events stay silent in commentary (no chatter on every pass or kick)', () => {
  for (const type of ['kick', 'pass', 'bounce', 'click', 'win', 'whistle', 'net']) {
    assert.equal(eventToCommentary({ type }, ctx), null, type);
  }
  // Weak shots are not called; strong shots are
  assert.equal(eventToCommentary({ type: 'shoot', power: 0.3 }, ctx), null);
  assert.equal(eventToCommentary({ type: 'shoot', power: 0.9 }, ctx)?.cat, 'shot');
});

test('priority ordering: goals outrank key moments, which outrank minor ones', () => {
  assert.ok(PRIORITY.goal > PRIORITY.full);
  assert.ok(PRIORITY.full >= PRIORITY.kickoff);
  assert.ok(PRIORITY.save > PRIORITY.shot);
  assert.ok(PRIORITY.shot > PRIORITY.tackle);
});

test('a line never interrupts an equal or higher priority line that is still speaking', () => {
  const s = createSpeechState();
  assert.equal(decideSpeech(s, PRIORITY.goal, 0), 'speak');
  s.speakingUntil = 5;
  s.speakingPriority = PRIORITY.goal;
  s.lastSpokenAt = 0;
  assert.equal(decideSpeech(s, PRIORITY.save, 1), 'skip');
  assert.equal(decideSpeech(s, PRIORITY.goal, 1), 'skip');
});

test('a higher priority line may cut off a lower one', () => {
  const s = createSpeechState();
  s.speakingUntil = 5;
  s.speakingPriority = PRIORITY.tackle;
  s.lastSpokenAt = 0;
  assert.equal(decideSpeech(s, PRIORITY.goal, 1), 'speak');
});

test('minor lines respect the minimum gap; key moments do not', () => {
  assert.equal(minGapFor(4), 0);
  assert.equal(minGapFor(3), 0);
  assert.ok(minGapFor(0) > minGapFor(1));
  const s = createSpeechState();
  s.lastSpokenAt = 10;
  assert.equal(decideSpeech(s, PRIORITY.tackle, 11), 'skip');
  assert.equal(decideSpeech(s, PRIORITY.tackle, 10 + minGapFor(0) + 0.1), 'speak');
  assert.equal(decideSpeech(s, PRIORITY.full, 10.01), 'speak');
});
