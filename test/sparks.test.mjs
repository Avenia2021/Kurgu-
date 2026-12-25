// How new ideas are asked for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePosts, gather, gatherPosts, historyOf } from '../src/sparks.mjs';

const idea = (title, more) => ({ title, style: 'mizahi', line: 'x', seconds: 15, state: 'new', by: 'claude', ...more });
const lots = (text) => text.split('\n').filter((l) => l.startsWith('   - '));

test('each time others are drawn, none of them twice', () => {
  const sets = Array.from({ length: 8 }, () => lots(gather(3, [])).join('\n'));
  assert.equal(new Set(sets).size, 8);
  for (const s of sets) for (const at of [0, 1, 2]) { const parts = s.split('\n').map((l) => l.split(' / ')[at]); assert.equal(parts.length, 6); assert.equal(new Set(parts).size, 6); }
});
test('posts are thought up in the same two answers, as pictures', () => {
  assert.match(gatherPosts(3, []), /POSTS[\s\S]*store nothing yet[\s\S]*forbidden/);
  assert.match(gatherPosts(3, [idea('A', { kind: 'post', seconds: undefined })]), /- A: mizahi; x \(a post; left lying\)/);
  assert.notEqual(gatherPosts(3, []), gatherPosts(3, []));
  // Whom it is for comes before the list, or no idea has them in it.
  for (const text of [gather(3, []), gatherPosts(3, [])]) assert.match(text, /2\. [^\n]*who is to see this[^\n]*\n3\. Write a numbered list/);
  assert.match(choosePosts(3), /best 3[\s\S]*"kind":"post"/);
});
test('what became of the ideas before is told, and nothing when there are none', () => {
  assert.doesNotMatch(gather(3, []), /What there is already/);
  assert.deepEqual(historyOf([idea('A', { state: 'dropped' }), idea('B', { state: 'done', approvedAt: 'x', files: [{}], asked: ['sonu kısa'] }), idea('C', { state: 'done', by: 'loop', approvedAt: 'x', files: [{}] }), idea('D')]), [
    '- A: mizahi; x (15s; thrown away by the user)', '- B: mizahi; x (15s; chosen by the user; they wanted changed: sonu kısa)', '- C: mizahi; x (15s; made)', '- D: mizahi; x (15s; left lying)']);
  assert.match(gather(3, [idea('A')]), /What there is already[\s\S]*- A: /);
});
