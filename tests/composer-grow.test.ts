import { expect, test } from 'bun:test';
import { COMPOSER_MAX_HEIGHT, COMPOSER_MIN_HEIGHT, COMPOSER_START, growComposer } from '../src/web/lib/composer-grow';

const BASELINE = 38;
const TWO_LINES = 60;
const THREE_LINES = 82;

test('composer grows to the measured height while it holds text', () => {
  const grown = growComposer(COMPOSER_START, 'nihao', TWO_LINES, TWO_LINES, BASELINE);
  expect(grown.height).toBe(TWO_LINES);
  expect(grown.stacked).toBe(true);
});

test('composer keeps two lines when an IME candidate shortens the text', () => {
  const typing = growComposer(COMPOSER_START, 'nihaonihaonihao', TWO_LINES, TWO_LINES, BASELINE);
  const picked = growComposer(typing, '你好', BASELINE, BASELINE, BASELINE);
  expect(picked).toEqual(typing);
});

test('multi-line heights still follow the content', () => {
  const two = growComposer(COMPOSER_START, 'nihaonihaonihao', TWO_LINES, TWO_LINES, BASELINE);
  const three = growComposer(two, 'a'.repeat(400), THREE_LINES, THREE_LINES, BASELINE);
  expect(three.height).toBe(THREE_LINES);
  expect(growComposer(three, 'nihaonihaonihao', TWO_LINES, TWO_LINES, BASELINE).height).toBe(TWO_LINES);
  expect(growComposer(three, '你好', BASELINE, BASELINE, BASELINE).height).toBe(TWO_LINES);
});

test('a later smaller multi-line reading lowers the floor', () => {
  const three = growComposer(COMPOSER_START, 'a'.repeat(400), THREE_LINES, THREE_LINES, BASELINE);
  expect(three.floor).toBe(THREE_LINES);
  const two = growComposer(three, 'a'.repeat(70), TWO_LINES, TWO_LINES, BASELINE);
  expect(two.height).toBe(TWO_LINES);
  expect(growComposer(two, '你好', BASELINE, BASELINE, BASELINE).height).toBe(TWO_LINES);
});

test('composer only collapses to one line after the field is cleared', () => {
  const typing = growComposer(COMPOSER_START, 'nihaonihaonihao', TWO_LINES, TWO_LINES, BASELINE);
  const shorter = growComposer(typing, '好的', BASELINE, BASELINE, BASELINE);
  expect(shorter.stacked).toBe(true);
  expect(growComposer(shorter, '', BASELINE, BASELINE, BASELINE)).toEqual(COMPOSER_START);
});

test('composer stays multi-line across IME rounds until cleared', () => {
  let state = COMPOSER_START;
  for (const text of ['ni', 'nihaonihaonihao', '你', '你好世界啊', 'hao', '好']) {
    const measured = text.length > 10 ? TWO_LINES : BASELINE;
    state = growComposer(state, text, measured, measured, BASELINE);
  }
  expect(state.stacked).toBe(true);
  expect(state.height).toBe(TWO_LINES);
});

test('composer clamps to the max height and honours explicit newlines', () => {
  const tall = growComposer(COMPOSER_START, 'line\n'.repeat(40), 400, 400, BASELINE);
  expect(tall.height).toBe(COMPOSER_MAX_HEIGHT);
  const narrow = growComposer(COMPOSER_START, 'a\nb', COMPOSER_MIN_HEIGHT, COMPOSER_MIN_HEIGHT, BASELINE);
  expect(narrow.stacked).toBe(true);
  expect(narrow.height).toBeGreaterThanOrEqual(COMPOSER_MIN_HEIGHT);
});
