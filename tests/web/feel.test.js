// Run with: node --test "tests/web/*.test.js"
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { feel, TOUCHES } from '../../web/shared/feel.js';

const length = (touch) => [touch].flat().reduce((a, b) => a + b);

test('texture stays out of the way of news, and news comes whatever is going on', () => {
  const felt = [];
  let now = 0;
  let allowed = true;
  mock.method(performance, 'now', () => now);
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate: (touch) => { if (allowed) felt.push(touch); return allowed; } }, configurable: true });
  const feels = (touch, at) => { now = at; felt.length = 0; feel(touch); return felt.length === 1 && felt[0] === (TOUCHES[touch] ?? touch); };

  assert.ok(feels('tick', 1000));
  assert.ok(!feels('tick', 1010), 'too soon after the last to tell them apart');
  assert.ok(feels('tick', 1080));
  assert.ok(feels('good', 1081), 'news cuts in');
  assert.ok(!feels('tap', 1081 + length(TOUCHES.good)), 'and a tap waits for it');
  assert.ok(feels('wrong', 1100), 'but the next news does not');
  assert.ok(feels('tap', 1400));
  assert.ok(feels([0, 200, 10], 2000), 'a pattern of its own');
  assert.ok(!feels('tick', 2100));

  allowed = false;
  feels('win', 3000);
  allowed = true;
  assert.ok(feels('tick', 3010), "one that wasn't let through isn't waited for");
  mock.restoreAll();
});

test('the more often something comes, the lighter it is', () => {
  const { tick, tap, ...news } = TOUCHES;
  assert.ok(tick < tap);
  for (const [name, touch] of Object.entries(news)) assert.ok(length(touch) > tap * 2, name);
});
