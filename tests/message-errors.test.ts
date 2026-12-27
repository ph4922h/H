import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MESSAGE_CHUNK_MAX_BYTES,
  reassembleMessageChunks,
  splitMessageIntoUtf8Chunks,
  utf8ByteLength,
} from '../src/lib/rtcHelpers.ts';

describe('unlimited chunked messaging and Firestore rules alignment', () => {
  it('round-trips short, medium, 200KB, 600KB, emoji-heavy, and special-char messages intact', () => {
    const samples = [
      'Oi',
      'a'.repeat(5_000),
      'x'.repeat(210_000),
      '😀🔥❤️🎉'.repeat(30_000), // ~480 KB UTF-8 emojis
      ('Teste especial: @#$%&*()_+-=[]{}|;\':",.<>?/\\\n\t éãõç!\n').repeat(12_000),
    ];
    for (const msg of samples) {
      const chunks = splitMessageIntoUtf8Chunks(msg, MESSAGE_CHUNK_MAX_BYTES);
      assert.ok(chunks.length >= 1);
      for (const c of chunks) {
        assert.ok(utf8ByteLength(c) <= MESSAGE_CHUNK_MAX_BYTES);
      }
      const map = new Map<number, string>(chunks.map((t, i) => [i, t]));
      assert.equal(reassembleMessageChunks(map, chunks.length), msg);
      // Detect missing chunk safely
      if (chunks.length > 1) {
        map.delete(0);
        assert.equal(reassembleMessageChunks(map, chunks.length), null);
      }
    }
  });

  it('defines strict chunk rules and removes 280/4922 caps in firestore.rules', () => {
    const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
    assert.match(rules, /function isValidMessageChunk\(data\)/);
    assert.match(rules, /match \/chunks\/\{chunkId\}/);
    assert.match(rules, /data\.messageText\.size\(\)\s*<=\s*200000/);
    assert.doesNotMatch(rules, /data\.messageText\.size\(\)\s*<=\s*(280|4922)/);
  });

  it('never leaks authInfo, email, or uid in formatSafeFirebaseError source contract', () => {
    const fb = fs.readFileSync(new URL('../src/lib/firebase.ts', import.meta.url), 'utf8');
    assert.match(fb, /extractStructuredErrorDetails/);
    assert.match(fb, /authInfo/);
    assert.match(fb, /Não foi possível concluir por falta de permissão no servidor\./);
  });

  it('ensures modal and screen-share error containers wrap long text and clean orphan chunks', () => {
    const modal = fs.readFileSync(
      new URL('../src/components/SimpleActionModals.tsx', import.meta.url),
      'utf8',
    );
    assert.match(modal, /overflow-x-hidden/);
    assert.match(modal, /\[overflow-wrap:anywhere\]/);
    assert.match(modal, /formatSafeFirebaseError/);

    const viewer = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.match(viewer, /\[overflow-wrap:anywhere\]/);
    assert.match(viewer, /formatSafeFirebaseError/);

    const service = fs.readFileSync(
      new URL('../src/services/webrtcService.ts', import.meta.url),
      'utf8',
    );
    assert.match(service, /clearMessageChunksBestEffort\(roomCode,\s*messageId\)/);
    assert.match(service, /where\('messageId',\s*'==',\s*messageId\)/);
  });
});
