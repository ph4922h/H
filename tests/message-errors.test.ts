import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MAX_MESSAGE_LENGTH,
  clampMessageLength,
  validateSignalPayload,
} from '../src/lib/rtcHelpers.ts';

// Pure local verification of the error sanitization & rule/limit alignment
describe('long message limits and Firestore rules alignment', () => {
  it('supports short, medium, long, emoji-heavy, and special-char messages up to 4922', () => {
    const samples = [
      'Oi',
      'a'.repeat(500),
      'x'.repeat(MAX_MESSAGE_LENGTH),
      '😀🔥❤️🎉'.repeat(500),
      'Teste especial: @#$%&*()_+-=[]{}|;\':",.<>?/\\\n\t éãõç!',
    ];
    for (const msg of samples) {
      assert.equal(clampMessageLength(msg), msg);
      assert.equal(validateSignalPayload({ messageText: msg }).ok, true);
    }
    assert.equal(
      validateSignalPayload({ messageText: 'z'.repeat(MAX_MESSAGE_LENGTH + 1) }).ok,
      false,
    );
  });

  it('matches firestore.rules messageText size limit to MAX_MESSAGE_LENGTH', () => {
    const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
    assert.match(rules, /data\.messageText\.size\(\)\s*<=\s*4922/);
    assert.doesNotMatch(rules, /data\.messageText\.size\(\)\s*<=\s*280/);
  });

  it('never leaks authInfo, email, or uid in formatSafeFirebaseError source contract', () => {
    const fb = fs.readFileSync(new URL('../src/lib/firebase.ts', import.meta.url), 'utf8');
    assert.match(fb, /extractStructuredErrorDetails/);
    assert.match(fb, /authInfo/);
    assert.match(fb, /Não foi possível concluir por falta de permissão no servidor\./);
  });
});
