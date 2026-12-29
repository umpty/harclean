import { expect, test } from 'vitest';
import { installed, ownBlob, policy } from '../../src/trusted.ts';

test('accepts a blob of the own origin and nothing else', () => {
  const rules = ownBlob('http://a.test');
  expect(rules.createScriptURL('blob:http://a.test/1234')).toBe('blob:http://a.test/1234');
  expect(() => rules.createScriptURL('blob:http://b.test/1234')).toThrow(TypeError);
  expect(() => rules.createScriptURL('https://a.test/work.js')).toThrow(TypeError);
  expect(() => rules.createScriptURL('data:text/javascript,1')).toThrow(TypeError);
});

test('a browser without trusted types has no policy to install', () => {
  expect(policy(undefined, 'http://a.test')).toBeUndefined();
  expect(installed === undefined || typeof installed.createScriptURL === 'function').toBe(true);
});
