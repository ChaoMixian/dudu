import { expect, test } from 'bun:test';
import { COMPOSER_MAX_HEIGHT, COMPOSER_MIN_HEIGHT, COMPOSER_START, growComposer } from '../src/web/lib/composer-grow';

const BASELINE = 38;

test('composer grows to the measured height while it holds text', () => {
  const grown = growComposer(COMPOSER_START, 'nihao', 60, 60, BASELINE);
  expect(grown.height).toBe(60);
  expect(grown.stacked).toBe(true);
});

test('composer keeps its grown shape when an IME candidate shortens the text', () => {
  const typing = growComposer(COMPOSER_START, 'nihaonihaonihao', 60, 60, BASELINE);
  const picked = growComposer(typing, '你好', BASELINE, BASELINE, BASELINE);
  expect(picked).toEqual(typing);
});

test('composer only collapses back after the field is cleared', () => {
  const typing = growComposer(COMPOSER_START, 'nihaonihaonihao', 60, 60, BASELINE);
  const shorter = growComposer(typing, '好的', BASELINE, BASELINE, BASELINE);
  expect(shorter.stacked).toBe(true);
  expect(growComposer(shorter, '', BASELINE, BASELINE, BASELINE)).toEqual(COMPOSER_START);
});

test('composer stays grown across IME rounds until cleared', () => {
  let state = COMPOSER_START;
  for (const text of ['ni', 'nihaonihaonihao', '你', '你好世界啊', 'hao', '好']) {
    state = growComposer(state, text, text.length > 10 ? 60 : BASELINE, text.length > 10 ? 60 : BASELINE, BASELINE);
  }
  expect(state.stacked).toBe(true);
});

test('composer clamps to the max height and honours explicit newlines', () => {
  const tall = growComposer(COMPOSER_START, 'line\n'.repeat(40), 400, 400, BASELINE);
  expect(tall.height).toBe(COMPOSER_MAX_HEIGHT);
  const narrow = growComposer(COMPOSER_START, 'a\nb', COMPOSER_MIN_HEIGHT, COMPOSER_MIN_HEIGHT, BASELINE);
  expect(narrow.stacked).toBe(true);
});
