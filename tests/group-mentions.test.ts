import { expect, test } from 'bun:test';
import { mentionedBotIds } from '../src/core/mentions';

const members = [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Alpha' }, { id: 'c', name: '研究小组' }];

test('a longer name does not mention a shorter prefix', () => {
  expect(mentionedBotIds('@Alpha please check', members)).toEqual(['b']);
  expect(mentionedBotIds('cc @Al', members)).toEqual(['a']);
});

test('mentions match by id and tolerate punctuation', () => {
  expect(mentionedBotIds('@b, 看看这个', members)).toEqual(['b']);
  expect(mentionedBotIds('hi @Al, @于', members)).toEqual(['a']);
});

test('CJK names match without a following space', () => {
  expect(mentionedBotIds('@研究小组明天开会', members)).toEqual(['c']);
});

test('plain text without @ mentions nobody', () => {
  expect(mentionedBotIds('Alpha is fine', members)).toEqual([]);
  expect(mentionedBotIds('email a@b.com', members)).toEqual([]);
});
