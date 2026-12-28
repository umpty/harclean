import { expect, test } from 'vitest';
import { policy, trusted } from '../../src/trusted.ts';

test('the policy of the browser keeps the address', () => {
  expect(String(trusted.createScriptURL('./work.js'))).toBe('./work.js');
});

test('a browser without trusted types gets the address as it is', () => {
  expect(policy(undefined).createScriptURL('./work.js')).toBe('./work.js');
});
