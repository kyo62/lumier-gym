import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jstDateOf, laneProgress, selfcareDays } from './stamps.ts';

test('laneProgress: 貯まる前・満タン・受け取り後', () => {
  assert.deepEqual(laneProgress(7, 0, 10), { total: 7, pending: 0, inCycle: 7, remaining: 3 });
  assert.deepEqual(laneProgress(10, 0, 10), { total: 10, pending: 1, inCycle: 10, remaining: 0 });
  assert.deepEqual(laneProgress(23, 1, 10), { total: 23, pending: 1, inCycle: 10, remaining: 0 });
  assert.deepEqual(laneProgress(23, 2, 10), { total: 23, pending: 0, inCycle: 3, remaining: 7 });
  assert.deepEqual(laneProgress(0, 0, 30), { total: 0, pending: 0, inCycle: 0, remaining: 30 });
});

test('jstDateOf: 日本時間の日付になる', () => {
  assert.equal(jstDateOf('2026-12-27T14:59:59.000Z'), '2026-12-27'); // JST 23:59:59
  assert.equal(jstDateOf('2026-12-27T15:00:00.000Z'), '2026-12-28'); // JST 翌日 0:00
});

test('selfcareDays: 当日入力だけ・1日1個・さかのぼりと未来日は数えない', () => {
  const logs = [
    { loggedOn: '2026-12-27', createdAt: '2026-12-27T14:59:59.000Z' }, // 当日 23:59:59 入力 → 数える
    { loggedOn: '2026-12-27', createdAt: '2026-12-27T01:00:00.000Z' }, // 同じ日2件目 → 1個のまま
    { loggedOn: '2026-12-26', createdAt: '2026-12-27T01:00:00.000Z' }, // さかのぼり → 数えない
    { loggedOn: '2026-12-28', createdAt: '2026-12-27T01:00:00.000Z' }, // 未来日 → 数えない
    { loggedOn: '2026-12-25', createdAt: '2026-12-25T03:00:00.000Z' }, // 当日入力 → 数える
  ];
  assert.deepEqual(selfcareDays(logs, '2026-12-27'), ['2026-12-25', '2026-12-27']);
});
