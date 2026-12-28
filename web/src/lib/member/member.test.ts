import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { todayLocal, isValidDateString, formatDateJa, daysBetween, toDateString } from './dates.ts';
import { parseVideoInput, embedUrl, directVideoUrl } from './video.ts';
import { parseBodyForm, parseMealForm, parseWorkoutForm, parseActivityForm, parseComment, normalizeCode, isPlausibleEmail, normalizeMemberNo, memberEmail, memberNoFromEmail, passwordProblem, randomMemberNo } from './inputs.ts';
import { bodySeries, latestChange, yRange, groupByDate } from './stats.ts';
import type { BodyLog } from './types.ts';
import { availableStarts, slotStates, hoursFor, jstNow, menuTicketState, openDates, ticketProblem, validateRequest, isLateCancel, addDays, toHM, type BusySlot, type TicketLike } from './booking.ts';
import {
  applySession, revertSession, newTicket, pickTicket, ticketUsable, ticketExpired, daysLeft, expiringSoon, usableCount, ticketFromInput, TICKET_KINDS,
  type Ticket,
} from './karteRules.ts';
import { addMonthsString, endOfMonthString } from './dates.ts';

/* -------------------------------------------------------------------------- */
describe('dates', () => {
  test('todayLocal は UTC ではなく端末のローカル日付（日本の朝9時前でも「今日」）', () => {
    // 2026-01-01 08:00（ローカル）。toISOString だと UTC に直されて前日になりうる
    assert.equal(todayLocal(new Date(2026, 0, 1, 8, 0)), '2026-01-01');
    assert.equal(toDateString(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
  });
  test('実在しない日付を弾く', () => {
    assert.equal(isValidDateString('2026-02-30'), false);
    assert.equal(isValidDateString('2026-13-01'), false);
    assert.equal(isValidDateString('2026-1-5'), false);
    assert.equal(isValidDateString('2028-02-29'), true);
    assert.equal(isValidDateString('2027-02-29'), false);
  });
  test('formatDateJa', () => {
    assert.equal(formatDateJa('2026-10-03'), '10月3日（土）');
    assert.equal(formatDateJa('2027-03-14'), '3月14日（日）');
    assert.equal(formatDateJa('でたらめ'), 'でたらめ');
  });
  test('daysBetween', () => {
    assert.equal(daysBetween('2026-10-01', '2026-10-08'), 7);
    assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  });
});

/* -------------------------------------------------------------------------- */
describe('video', () => {
  test('YouTube の各形式のURLから動画IDを取り出す', () => {
    const id = 'dQw4w9WgXcQ';
    for (const url of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtube.com/watch?v=${id}&t=30s`,
      `https://m.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}`,
      `https://youtu.be/${id}?si=abc`,
      `https://www.youtube.com/embed/${id}`,
      `https://www.youtube.com/shorts/${id}`,
      `youtube.com/watch?v=${id}`, // https を付け忘れても読める
    ]) {
      assert.deepEqual(parseVideoInput(url), { provider: 'youtube', videoRef: id }, url);
    }
  });
  test('YouTube のIDが不正なら null', () => {
    assert.equal(parseVideoInput('https://www.youtube.com/watch?v=short'), null);
    assert.equal(parseVideoInput('https://www.youtube.com/watch?v="><script>'), null);
  });
  test('Vimeo（限定公開のハッシュ付きも）', () => {
    assert.deepEqual(parseVideoInput('https://vimeo.com/123456789'), { provider: 'vimeo', videoRef: '123456789' });
    assert.deepEqual(parseVideoInput('https://vimeo.com/123456789/abcdef1234'), { provider: 'vimeo', videoRef: '123456789/abcdef1234' });
    assert.deepEqual(parseVideoInput('https://player.vimeo.com/video/123456789?h=abcdef1234'), { provider: 'vimeo', videoRef: '123456789/abcdef1234' });
  });
  test('直接の動画ファイルは https のみ', () => {
    assert.deepEqual(parseVideoInput('https://example.com/a.mp4'), { provider: 'url', videoRef: 'https://example.com/a.mp4' });
    assert.equal(parseVideoInput('http://example.com/a.mp4'), null);
    assert.equal(parseVideoInput('javascript:alert(1)'), null);
    assert.equal(parseVideoInput('ftp://example.com/a.mp4'), null);
    assert.equal(parseVideoInput(''), null);
    assert.equal(parseVideoInput('   '), null);
  });
  test('embedUrl：形式が正しいときだけ埋め込みURLを返す', () => {
    assert.equal(
      embedUrl('youtube', 'dQw4w9WgXcQ'),
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1'
    );
    assert.equal(embedUrl('vimeo', '123456789/abcdef1234'), 'https://player.vimeo.com/video/123456789?h=abcdef1234');
    assert.equal(embedUrl('vimeo', '123456789'), 'https://player.vimeo.com/video/123456789');
    // DB に不正な値が入っていても、iframe には入れない
    assert.equal(embedUrl('youtube', '"><script>alert(1)</script>'), null);
    assert.equal(embedUrl('youtube', 'abc'), null);
    assert.equal(embedUrl('vimeo', '12/../etc'), null);
    assert.equal(embedUrl('url', 'https://example.com/a.mp4'), null);
  });
  test('directVideoUrl', () => {
    assert.equal(directVideoUrl('https://example.com/a.mp4'), 'https://example.com/a.mp4');
    assert.equal(directVideoUrl('javascript:alert(1)'), null);
    assert.equal(directVideoUrl('http://example.com/a.mp4'), null);
  });
});

/* -------------------------------------------------------------------------- */
describe('inputs', () => {
  const body = { loggedOn: '2026-10-03', weightKg: '', bodyFatPct: '', muscleKg: '', note: '' };

  test('体組成：どれか1つは必須', () => {
    const r = parseBodyForm(body);
    assert.equal(r.ok, false);
  });
  test('体組成：全角の数字と小数点を受け付ける', () => {
    const r = parseBodyForm({ ...body, weightKg: '５２．４', bodyFatPct: '24.1' });
    assert.ok(r.ok);
    assert.equal(r.value.weightKg, 52.4);
    assert.equal(r.value.bodyFatPct, 24.1);
    assert.equal(r.value.muscleKg, null);
  });
  test('体組成：範囲外・数字でない値を弾く（DBの制約と同じ範囲）', () => {
    assert.equal(parseBodyForm({ ...body, weightKg: '500' }).ok, false);
    assert.equal(parseBodyForm({ ...body, weightKg: '19.9' }).ok, false);
    assert.equal(parseBodyForm({ ...body, bodyFatPct: '95' }).ok, false);
    assert.equal(parseBodyForm({ ...body, muscleKg: '4' }).ok, false);
    assert.equal(parseBodyForm({ ...body, weightKg: 'abc' }).ok, false);
    assert.equal(parseBodyForm({ ...body, weightKg: '5 2' }).ok, false);
    assert.equal(parseBodyForm({ ...body, weightKg: '20' }).ok, true);
    assert.equal(parseBodyForm({ ...body, weightKg: '300' }).ok, true);
  });
  test('体組成：日付とメモの検証', () => {
    assert.equal(parseBodyForm({ ...body, weightKg: '50', loggedOn: '2026-02-30' }).ok, false);
    assert.equal(parseBodyForm({ ...body, weightKg: '50', note: 'あ'.repeat(501) }).ok, false);
    assert.equal(parseBodyForm({ ...body, weightKg: '50', note: 'あ'.repeat(500) }).ok, true);
  });
  test('食事', () => {
    const f = { loggedOn: '2026-10-03', mealType: 'lunch', content: 'おにぎり', note: '' };
    assert.ok(parseMealForm(f).ok);
    assert.equal(parseMealForm({ ...f, content: '   ' }).ok, false);
    assert.equal(parseMealForm({ ...f, mealType: 'brunch' }).ok, false);
    assert.equal(parseMealForm({ ...f, content: 'あ'.repeat(501) }).ok, false);
  });
  test('トレーニング：回数・セット数は整数', () => {
    const f = { loggedOn: '2026-10-03', exercise: 'スクワット', weightKg: '20', reps: '10', sets: '3', note: '' };
    const ok = parseWorkoutForm(f);
    assert.ok(ok.ok);
    assert.equal(ok.value.reps, 10);
    assert.equal(parseWorkoutForm({ ...f, reps: '10.5' }).ok, false);
    assert.equal(parseWorkoutForm({ ...f, reps: '0' }).ok, false);
    assert.equal(parseWorkoutForm({ ...f, exercise: '' }).ok, false);
    // 重さは空欄でも、自重の種目として保存できる
    const bodyweight = parseWorkoutForm({ ...f, weightKg: '' });
    assert.ok(bodyweight.ok);
    assert.equal(bodyweight.value.weightKg, null);
  });
  test('自主トレ：種類は決まったものだけ・時間は任意の整数', () => {
    const ok = parseActivityForm({ loggedOn: '2026-10-03', kind: 'walk', minutes: '３０', note: ' 駅まで ' });
    assert.ok(ok.ok);
    if (ok.ok) assert.deepEqual(ok.value, { loggedOn: '2026-10-03', kind: 'walk', minutes: 30, note: '駅まで' });
    const noMinutes = parseActivityForm({ loggedOn: '2026-10-03', kind: 'stretch', minutes: '', note: '' });
    assert.ok(noMinutes.ok && noMinutes.value.minutes === null);
    assert.equal(parseActivityForm({ loggedOn: '2026-10-03', kind: 'swim', minutes: '', note: '' }).ok, false);
    assert.equal(parseActivityForm({ loggedOn: '2026-10-03', kind: 'walk', minutes: '0', note: '' }).ok, false);
    assert.equal(parseActivityForm({ loggedOn: '2026-10-03', kind: 'walk', minutes: '601', note: '' }).ok, false);
    assert.equal(parseActivityForm({ loggedOn: '2026-10-03', kind: 'walk', minutes: '1.5', note: '' }).ok, false);
    assert.equal(parseActivityForm({ loggedOn: '2026-02-30', kind: 'walk', minutes: '', note: '' }).ok, false);
    assert.equal(parseActivityForm({ loggedOn: '2026-10-03', kind: 'walk', minutes: '', note: 'あ'.repeat(1001) }).ok, false);
  });

  test('施術者のコメント：空は不可・500文字まで', () => {
    assert.equal(parseComment('   ').ok, false);
    assert.equal(parseComment('あ'.repeat(501)).ok, false);
    assert.ok(parseComment(' いい調子です ').ok);
  });

  test('ログイン用コードとメール', () => {
    assert.equal(normalizeCode('123456'), '123456');
    assert.equal(normalizeCode(' 123 456 '), '123456');
    assert.equal(normalizeCode('１２３４５６'), '123456');
    assert.equal(normalizeCode('12345'), null);
    assert.equal(normalizeCode('abcdef'), null);
    assert.equal(normalizeCode('12345678'), '12345678'); // 桁数は Supabase の設定で変わる
    assert.equal(isPlausibleEmail('a@b.co'), true);
    assert.equal(isPlausibleEmail('a@b'), false);
    assert.equal(isPlausibleEmail('a b@c.jp'), false);
  });
});

/* -------------------------------------------------------------------------- */
describe('会員番号ログイン', () => {
  test('会員番号：全角・小文字・ハイフンなし・数字だけも、TNK-0001 の形にそろえる', () => {
    for (const v of ['TNK-0001', 'tnk-0001', 'TNK0001', ' tnk - 0001 ', 'ＴＮＫ－０００１', '0001', '０００１']) assert.equal(normalizeMemberNo(v), 'TNK-0001', v);
    assert.equal(normalizeMemberNo('TNK-12345'), 'TNK-12345');
    assert.equal(normalizeMemberNo('TNK-482913'), 'TNK-482913', 'ランダム6桁の新しい番号');
    assert.equal(normalizeMemberNo('482913'), 'TNK-482913', '数字だけでもよい');
    for (const v of ['', 'TNK-', 'TNK-12', '12', 'ABC-0001', 'TNK-00a1', 'a@b.co']) assert.equal(normalizeMemberNo(v), null, v);
  });

  test('ログイン名：会員番号 ⇄ メールアドレスの形（実在しないドメイン）', () => {
    assert.equal(memberEmail('TNK-0001'), 'tnk-0001@member.toneka.jp');
    assert.equal(memberNoFromEmail('tnk-0001@member.toneka.jp'), 'TNK-0001');
    assert.equal(memberNoFromEmail('TNK-0123@Member.Toneka.jp'), 'TNK-0123');
    assert.equal(memberNoFromEmail('info@toneka.jp'), null);
    assert.equal(memberNoFromEmail('tnk-0001@example.com'), null);
  });

  test('新規発行：ランダム6桁（先頭ゼロなし）で、既存と重なったら引き直す', () => {
    assert.equal(randomMemberNo([], () => 0), 'TNK-100000');
    assert.equal(randomMemberNo([], () => 0.999999), 'TNK-999999');
    assert.match(randomMemberNo(['TNK-0001', 'TNK-0002']), /^TNK-[1-9]\d{5}$/);
    // 1回目が既存と重なったら、2回目を採用する
    const draws = [0, 0.5];
    assert.equal(randomMemberNo(['TNK-100000'], () => draws.shift() ?? 0), 'TNK-550000');
    // 何度引いても重なるなら、エラーにする（無限に回さない）
    assert.throws(() => randomMemberNo(['TNK-100000'], () => 0, 3), /会員番号を作れませんでした/);
  });

  test('パスワード：8文字以上・72文字以内', () => {
    assert.equal(passwordProblem('1234567'), 'パスワードは8文字以上にしてください。');
    assert.equal(passwordProblem('12345678'), null);
    assert.match(passwordProblem('a'.repeat(73)) ?? '', /72文字/);
  });
});

/* -------------------------------------------------------------------------- */
describe('karteRules（回数券・キャンセル・期限）', () => {
  const T = '2026-11-10';
  const t = (id: string, o: Partial<Ticket> = {}): Ticket => ({ ...newTicket(id, 't4', '2026-11-01'), ...o });

  test('日付：月末をはみ出さない／月末日', () => {
    assert.equal(addMonthsString('2026-01-31', 1), '2026-02-28');
    assert.equal(addMonthsString('2026-12-15', 2), '2027-02-15');
    assert.equal(endOfMonthString('2026-02-10'), '2026-02-28');
  });

  test('券の種類：HPの料金・回数・期限（2回券30分2か月／4回券3か月／8回券4か月）', () => {
    const t2 = newTicket('a', 't2', '2026-11-10');
    assert.deepEqual([t2.label, t2.total, t2.minutes, t2.expiresOn], ['2回券（30分）', 2, 30, '2027-01-10']);
    const t4 = newTicket('b', 't4', '2026-11-10');
    assert.deepEqual([t4.total, t4.minutes, t4.expiresOn], [4, 60, '2027-02-10']);
    const t8 = newTicket('c', 't8', '2026-11-10');
    assert.deepEqual([t8.total, t8.minutes, t8.expiresOn], [8, 60, '2027-03-10']);
    assert.deepEqual([TICKET_KINDS.t2.price, TICKET_KINDS.t4.price, TICKET_KINDS.t8.price], [9400, 35200, 65600]);
  });

  test('「その他の券」は名前・回数・期限を手入力。種類つきの券は自動', () => {
    const o = ticketFromInput('x', { kind: 'other', label: ' ストレッチ4回券 ', total: 4, remain: 3, purchasedOn: T, expiresOn: '2027-01-31' });
    assert.deepEqual([o.label, o.total, o.remain, o.expiresOn], ['ストレッチ4回券', 4, 3, '2027-01-31']);
    const a = ticketFromInput('y', { kind: 't8', label: '', total: 0, remain: 0, purchasedOn: T, expiresOn: null });
    assert.deepEqual([a.total, a.remain, a.expiresOn], [8, 8, '2027-03-10']);
  });

  test('使える券：残りがあり、期限の日までは使える。期限の翌日からは使えない', () => {
    assert.equal(ticketUsable(t('a', { expiresOn: '2026-11-10' }), T), true);
    assert.equal(ticketUsable(t('a', { expiresOn: '2026-11-09' }), T), false);
    assert.equal(ticketExpired(t('a', { expiresOn: '2026-11-09' }), T), true);
    assert.equal(ticketUsable(t('a', { remain: 0 }), T), false);
    assert.equal(ticketExpired(t('a', { remain: 0, expiresOn: '2026-11-09' }), T), false, '残りがなければ「期限切れ」として扱わない');
    assert.equal(ticketUsable(t('a', { expiresOn: null }), T), true, '期限なしの券');
  });

  test('複数の券：期限の近い券から使う。期限切れ・残りなしは飛ばす', () => {
    const tickets = [
      t('late', { expiresOn: '2027-02-01' }),
      t('soon', { expiresOn: '2026-12-01' }),
      t('gone', { expiresOn: '2026-11-05' }), // 期限切れ
      t('empty', { expiresOn: '2026-11-20', remain: 0 }),
    ];
    assert.equal(pickTicket(tickets, T)?.id, 'soon');
    const r = applySession(tickets, 'regular60', T);
    assert.deepEqual([r.consumed, r.ticketId, r.changed.map((x) => [x.id, x.remain])], [1, 'soon', [['soon', 3]]]);
    assert.equal(pickTicket(tickets, T, { preferId: 'late' })?.id, 'late', '指定した券を使える');
    assert.equal(pickTicket(tickets, T, { preferId: 'gone' })?.id, 'soon', '期限切れの券は指定しても使えない');
  });

  test('30分と60分：2回券は30分、4回券・8回券は60分。長さの合う券だけを使う', () => {
    const tickets = [newTicket('s', 't2', '2026-11-01'), newTicket('f', 't4', '2026-11-01')];
    assert.equal(applySession(tickets, 'regular30', T).ticketId, 's');
    assert.equal(applySession(tickets, 'regular60', T).ticketId, 'f');
    const only60 = applySession([newTicket('f', 't4', '2026-11-01')], 'regular30', T);
    assert.equal(only60.consumed, 0);
    assert.match(only60.note, /30分の回数券がありません/);
  });

  test('使える券がなければ、回数は減らさずに記録だけ', () => {
    const r = applySession([t('a', { remain: 0 })], 'regular60', T);
    assert.deepEqual([r.consumed, r.changed.length], [0, 0]);
  });

  test('単発：初回体験3,300／都度ビジター10,000（回数は減らさない）', () => {
    const tr = applySession([t('a')], 'trial', T);
    assert.deepEqual([tr.amount, tr.consumed], [3300, 0]);
    assert.equal(applySession([t('a')], 'visitor', T).amount, 10000);
  });

  test('キャンセル：前日までは回数を減らさない／当日・無断は回数券でも1回分を消化／免除できる', () => {
    const tickets = [t('a')];
    assert.equal(applySession(tickets, 'cancel_free', T).consumed, 0);
    const same = applySession(tickets, 'cancel_same', T);
    assert.deepEqual([same.consumed, same.ticketId, same.changed[0].remain], [1, 'a', 3]);
    const ns = applySession(tickets, 'noshow', T);
    assert.deepEqual([ns.consumed, ns.changed[0].remain], [1, 3]);
    assert.match(ns.note, /無断キャンセル/);
    assert.equal(applySession(tickets, 'noshow', T, { waive: true }).consumed, 0);
    assert.equal(applySession(tickets, 'cancel_same', T, { waive: true }).consumed, 0);
    const none = applySession([], 'cancel_same', T);
    assert.deepEqual([none.consumed, none.changed.length], [0, 0]);
  });

  test('オンライン・ストレッチは「その他の券」から。なければ記録だけ', () => {
    const other = ticketFromInput('o', { kind: 'other', label: 'ストレッチ4回券', total: 4, remain: 4, purchasedOn: T, expiresOn: '2027-01-31' });
    const r = applySession([t('a'), other], 'stretch', T);
    assert.deepEqual([r.ticketId, r.changed[0].remain], ['o', 3]);
    const none = applySession([t('a')], 'online', T);
    assert.deepEqual([none.consumed, none.changed.length], [0, 0]);
    assert.match(none.note, /その他の券/);
  });

  test('記録を消すと、使った券の回数が元に戻る（上限は回数まで。券が消えていれば何もしない）', () => {
    const tickets = [t('a', { remain: 2 })];
    assert.equal(revertSession(tickets, { consumed: 1, ticketId: 'a' })[0].remain, 3);
    assert.equal(revertSession([t('a', { remain: 4 })], { consumed: 1, ticketId: 'a' })[0].remain, 4);
    assert.deepEqual(revertSession(tickets, { consumed: 1, ticketId: 'zzz' }), []);
    assert.deepEqual(revertSession(tickets, { consumed: 0, ticketId: 'a' }), []);
    assert.deepEqual(revertSession(tickets, { consumed: 1, ticketId: null }), []);
  });

  test('期限が近い券：14日以内。会員への案内と、カルテの「お声がけの目安」に使う', () => {
    const tickets = [
      t('near', { expiresOn: '2026-11-24' }),   // あと14日
      t('far', { expiresOn: '2026-11-25' }),    // あと15日
      t('expired', { expiresOn: '2026-11-09' }),
      t('none', { expiresOn: null }),
    ];
    assert.equal(daysLeft(tickets[0], T), 14);
    assert.deepEqual(expiringSoon(tickets, T).map((x) => x.id), ['near']);
    assert.equal(daysLeft(tickets[2], T), null);
    assert.equal(daysLeft(tickets[3], T), null);
    assert.equal(usableCount(tickets, T), 12, '使える残りの合計（期限切れは入れない）');
  });
});

/* -------------------------------------------------------------------------- */
describe('booking（予約の決まり）', () => {
  const NOW = new Date('2026-12-14T03:00:00Z'); // 日本時間 2026-12-14（月）12:00
  const none: BusySlot[] = [];

  test('日本時間の「いま」：端末のタイムゾーンに左右されない', () => {
    assert.deepEqual(jstNow(new Date('2026-12-14T15:30:00Z')), { date: '2026-12-15', minutes: 30 }); // 日本は翌日0:30
    assert.deepEqual(jstNow(NOW), { date: '2026-12-14', minutes: 720 });
  });

  test('受付時間：火 14〜22／土・日 7〜22／ほかは休み', () => {
    assert.deepEqual(hoursFor('2027-01-12'), { start: 840, end: 1320 }); // 火
    assert.deepEqual(hoursFor('2027-01-30'), { start: 420, end: 1320 }); // 土
    assert.deepEqual(hoursFor('2027-01-10'), { start: 420, end: 1320 }); // 日
    for (const d of ['2027-01-04', '2027-01-06', '2027-01-07', '2027-01-29']) assert.equal(hoursFor(d), null, d); // 月・水・木・金
  });

  test('年末年始の特別営業日時：曜日ルールより優先し、お休みの日は null', () => {
    assert.deepEqual(hoursFor('2026-12-27'), { start: 840, end: 1260 }); // 日 14:00〜21:00
    assert.equal(hoursFor('2026-12-28'), null); // 月 お休み
    assert.deepEqual(hoursFor('2026-12-29'), { start: 420, end: 1020 }); // 火 7:00〜17:00
    assert.deepEqual(hoursFor('2026-12-30'), { start: 780, end: 1020 }); // 水 13:00〜17:00（通常は休み）
    assert.equal(hoursFor('2026-12-31'), null); // 木 お休み
    assert.equal(hoursFor('2027-01-01'), null); // 金 お休み
    assert.deepEqual(hoursFor('2027-01-02'), { start: 720, end: 1320 }); // 土 12:00〜22:00
    assert.deepEqual(hoursFor('2027-01-03'), { start: 420, end: 1320 }); // 日 7:00〜22:00
    // 空き枠も特別日時どおり：12/27 は14:00開始、12/30（水）も出る、12/31・1/1 は出ない
    assert.equal(availableStarts('2026-12-27', 'session60', none, NOW)[0], '14:00');
    assert.equal(availableStarts('2026-12-27', 'session60', none, NOW).at(-1), '19:30'); // 90分枠が21:00に終わる
    assert.equal(availableStarts('2026-12-30', 'session60', none, NOW)[0], '13:00');
    assert.deepEqual(availableStarts('2026-12-31', 'session60', none, NOW), []);
    assert.deepEqual(availableStarts('2027-01-01', 'session60', none, NOW), []);
    assert.equal(availableStarts('2027-01-02', 'session60', none, NOW)[0], '12:00');
    // 受付日の一覧に 12/27 が入り、お休みの日は入らない
    const dates = openDates(NOW);
    assert.ok(dates.includes('2026-12-27'));
    for (const d of ['2026-12-28', '2026-12-31', '2027-01-01']) assert.ok(!dates.includes(d), d);
    for (const d of ['2026-12-29', '2026-12-30', '2027-01-02', '2027-01-03']) assert.ok(dates.includes(d), d);
  });

  test('2027年1月の特別営業日時と、1/3 11:00〜12:00の埋まり', () => {
    assert.deepEqual(hoursFor('2027-01-05'), { start: 840, end: 960 }); // 火 14:00〜16:00のみ
    for (const d of ['2027-01-12', '2027-01-19', '2027-01-26']) assert.deepEqual(hoursFor(d), { start: 840, end: 1320 }, d); // 他の火曜
    assert.deepEqual(hoursFor('2027-01-09'), { start: 420, end: 900 }); // 土 7:00〜15:00
    assert.deepEqual(hoursFor('2027-01-16'), { start: 420, end: 900 }); // 土 7:00〜15:00
    assert.equal(hoursFor('2027-01-23'), null); // 土 お休み
    assert.deepEqual(hoursFor('2027-01-30'), { start: 420, end: 1320 }); // 土 7:00〜22:00
    assert.equal(hoursFor('2027-01-24'), null); // 日 お休み
    for (const d of ['2027-01-03', '2027-01-10', '2027-01-17', '2027-01-31']) assert.deepEqual(hoursFor(d), { start: 420, end: 1320 }, d); // 他の日曜
    // 空き枠も特別日時どおり
    assert.deepEqual(availableStarts('2027-01-05', 'session60', none, NOW), ['14:00', '14:30']); // 90分枠が16:00までに終わる
    assert.equal(availableStarts('2027-01-09', 'session60', none, NOW).at(-1), '13:30');
    assert.deepEqual(availableStarts('2027-01-23', 'session60', none, NOW), []);
    assert.deepEqual(availableStarts('2027-01-24', 'session60', none, NOW), []);
    // 1/3 11:00〜12:00 は埋まっている（重なる開始は出ず、ぴったり続く12:00は出る）
    const jan3 = availableStarts('2027-01-03', 'session60', none, NOW);
    for (const t of ['10:00', '10:30', '11:00', '11:30']) assert.ok(!jan3.includes(t), t);
    assert.ok(jan3.includes('09:30') && jan3.includes('12:00'), 'ぴったり続く時間は空き');
    const slots = slotStates('2027-01-03', 'session60', none, NOW);
    assert.equal(slots.find((x) => x.start === '11:00')?.state, 'busy');
    assert.equal(slots.find((x) => x.start === '12:00')?.state, 'free');
    assert.match(validateRequest({ date: '2027-01-03', startTime: '11:00', menu: 'session60', note: '' }, none, 0, NOW) ?? '', /すでに埋まって/);
    // 受付日の一覧に休みの日は入らない
    const dates = openDates(NOW);
    for (const d of ['2027-01-23', '2027-01-24']) assert.ok(!dates.includes(d), d);
    for (const d of ['2027-01-05', '2027-01-09', '2027-01-16', '2027-01-30']) assert.ok(dates.includes(d), d);
  });

  test('空き枠：90分枠は20:30開始が最後（22:00に終わる）。30分刻み', () => {
    const tue = availableStarts('2027-01-12', 'session60', none, NOW);
    assert.equal(tue[0], '14:00');
    assert.equal(tue.at(-1), '20:30');
    assert.equal(tue.length, 14); // 14:00〜20:30 を30分刻み
    const sat = availableStarts('2027-01-30', 'session60', none, NOW);
    assert.equal(sat[0], '07:00');
    assert.equal(sat.at(-1), '20:30');
  });

  test('空き枠：30分券は15分刻み。45分枠は21:15開始が最後（22:00に終わる）', () => {
    const sat = availableStarts('2027-01-30', 'session30', none, NOW);
    assert.deepEqual(sat.slice(0, 5), ['07:00', '07:15', '07:30', '07:45', '08:00']);
    assert.equal(sat.at(-1), '21:15');
    assert.ok(!sat.includes('21:30'));
    // 60分券は0分・30分のみ（15分・45分開始は出ない）
    const sat60 = availableStarts('2027-01-30', 'session60', none, NOW);
    assert.ok(!sat60.some((x) => x.endsWith(':15') || x.endsWith(':45')));
  });

  test('空き枠：30分券は前の45分枠の直後（7:45）から選べる', () => {
    const busy: BusySlot[] = [{ date: '2027-01-30', start: '07:00', end: '07:45' }];
    const s = availableStarts('2027-01-30', 'session30', busy, NOW);
    assert.ok(!s.includes('07:30'), '07:30〜08:15 は重なる');
    assert.ok(s.includes('07:45'), 'ぴったり続く時間は空き');
  });

  test('空き枠：2027年より前・休みの曜日・60日より先は出ない', () => {
    assert.deepEqual(availableStarts('2026-12-15', 'session60', none, NOW), []);
    assert.deepEqual(availableStarts('2027-01-06', 'session60', none, NOW), []);
    assert.deepEqual(availableStarts('2027-03-02', 'session60', none, NOW), []);
  });

  test('空き枠：埋まっている時間と重なる開始は出ない。ぴったり続く時間は出る', () => {
    const busy: BusySlot[] = [{ date: '2027-01-12', start: '18:00', end: '19:30' }];
    const s = availableStarts('2027-01-12', 'session60', busy, NOW);
    assert.ok(!s.includes('17:00') && !s.includes('17:30') && !s.includes('18:00') && !s.includes('19:00'), '重なる'); // 17:00〜18:30 は 18:00 と重なる
    assert.ok(s.includes('16:30'), '16:30〜18:00 は 18:00 ちょうどに終わるので可');
    assert.ok(s.includes('19:30'), '19:30 開始は前の枠の終了とぴったり');
    const other = availableStarts('2027-01-30', 'session60', busy, NOW);
    assert.equal(other[0], '07:00', '別の日には影響しない');
  });

  test('空き枠：休みの日（1日ぜんぶ埋まり）は出ない', () => {
    assert.deepEqual(availableStarts('2027-01-12', 'session60', [{ date: '2027-01-12', start: '00:00', end: '23:59' }], NOW), []);
  });

  test('開始の3時間前まで：直前の枠は出ない', () => {
    const now = new Date('2027-01-12T03:00:00Z'); // 2027-01-12（火）12:00 JST
    const s = availableStarts('2027-01-12', 'session60', none, now);
    assert.equal(s[0], '15:00', '12:00 の3時間後 = 15:00 から');
    const nextMorning = new Date('2027-01-29T14:00:00Z'); // 2027-01-29（金）23:00 JST
    assert.ok(availableStarts('2027-01-30', 'session60', none, nextMorning).includes('07:00'), '前夜23時から、翌朝7時までは8時間あるので選べる');
    const early = new Date('2027-01-29T21:00:00Z'); // 2027-01-30（土）6:00 JST
    assert.ok(!availableStarts('2027-01-30', 'session60', none, early).includes('07:00'), '6時の時点では、7時は3時間前を過ぎている');
    const late = new Date('2027-01-30T00:00:00Z'); // 2027-01-30（土）9:00 JST
    assert.equal(availableStarts('2027-01-30', 'session60', none, late)[0], '12:00');
  });

  test('時間割表：受付時間内の開始を全部出し、空き／埋まり／3時間前過ぎを分ける', () => {
    const busy: BusySlot[] = [{ date: '2027-01-30', start: '07:00', end: '08:30' }];
    const slots = slotStates('2027-01-30', 'session60', busy, NOW); // 土 7:00〜20:30開始
    assert.equal(slots[0].start, '07:00');
    assert.equal(slots.at(-1)?.start, '20:30');
    assert.equal(slots.length, 28);
    assert.equal(slots.find((s) => s.start === '07:00')?.state, 'busy');
    assert.equal(slots.find((s) => s.start === '08:00')?.state, 'busy', '08:00〜09:30 は 07:00〜08:30 と重なる');
    assert.equal(slots.find((s) => s.start === '08:30')?.state, 'free', 'ぴったり続く時間は空き');
    // availableStarts と一致する
    assert.deepEqual(slots.filter((s) => s.state === 'free').map((s) => s.start), availableStarts('2027-01-30', 'session60', busy, NOW));
    const early = new Date('2027-01-29T21:00:00Z'); // 2027-01-30（土）6:00 JST
    const morning = slotStates('2027-01-30', 'session60', busy, early);
    assert.equal(morning.find((s) => s.start === '07:00')?.state, 'past', '3時間前を過ぎた時間は past（埋まりより優先）');
    assert.equal(morning.find((s) => s.start === '09:00')?.state, 'free', '6:00 の3時間後 = 9:00 から空き');
    assert.deepEqual(slotStates('2027-01-06', 'session60', none, NOW), [], '休みの曜日は空');
  });

  test('申し込みの確認：問題なければ null、あればお客様向けのメッセージ', () => {
    const ok = { date: '2027-01-12', startTime: '15:00', menu: 'session60' as const, note: '' };
    assert.equal(validateRequest(ok, none, 0, NOW), null);
    assert.match(validateRequest({ ...ok, date: '2026-12-15' }, none, 0, NOW) ?? '', /2026年12月27日から/);
    assert.match(validateRequest({ ...ok, date: '2027-01-06' }, none, 0, NOW) ?? '', /お休み/);
    assert.match(validateRequest({ ...ok, startTime: '13:30' }, none, 0, NOW) ?? '', /受付時間の外/);
    assert.match(validateRequest({ ...ok, startTime: '21:00' }, none, 0, NOW) ?? '', /受付時間の外/);
    assert.match(validateRequest(ok, [{ date: '2027-01-12', start: '14:30', end: '16:00' }], 0, NOW) ?? '', /すでに埋まって/);
    assert.match(validateRequest(ok, none, 3, NOW) ?? '', /3件/);
    assert.match(validateRequest(ok, [{ date: '2027-01-12', start: '00:00', end: '23:59' }], 0, NOW) ?? '', /お休み/);
    const near = new Date('2027-01-12T04:30:00Z'); // 13:30 JST
    assert.match(validateRequest(ok, none, 0, near) ?? '', /3時間前/);
  });

  test('受付日の一覧：休みの曜日・設定した休みの日は含まない。60日先まで', () => {
    const dates = openDates(NOW, ['2027-01-12']);
    assert.equal(dates[0], '2026-12-27'); // 受付開始日（年末年始の特別営業）
    assert.ok(!dates.includes('2027-01-12'));
    assert.ok(dates.every((d) => hoursFor(d) !== null));
    assert.ok(dates.at(-1)! <= addDays('2026-12-14', 60));
  });

  test('キャンセル：前日23:59までは通常／当日になると late', () => {
    assert.equal(isLateCancel('2027-01-09', new Date('2027-01-08T14:59:00Z')), false); // 前日 23:59 JST
    assert.equal(isLateCancel('2027-01-09', new Date('2027-01-08T15:00:00Z')), true);  // 当日 0:00 JST
    assert.equal(toHM(1290), '21:30');
  });

  test('回数券：30分券のみ／60分券のみ／両方／なしで選べるメニューが決まる', () => {
    const today = '2027-01-01';
    const t30: TicketLike = { minutes: 30, remain: 2, expiresOn: '2027-03-01' };
    const t60: TicketLike = { minutes: 60, remain: 4, expiresOn: '2027-04-01' };
    // 30分券のみ
    assert.equal(menuTicketState([t30], 'session30', [], today).canBook, true);
    assert.equal(menuTicketState([t30], 'session60', [], today).hasTicket, false);
    assert.match(ticketProblem([t30], 'session60', '2027-01-05', [], today) ?? '', /60分の回数券/);
    // 60分券のみ（30分枠は取れない）
    assert.equal(menuTicketState([t60], 'session60', [], today).canBook, true);
    assert.equal(menuTicketState([t60], 'session30', [], today).hasTicket, false);
    assert.match(ticketProblem([t60], 'session30', '2027-01-05', [], today) ?? '', /30分の回数券/);
    // 両方
    assert.equal(menuTicketState([t30, t60], 'session30', [], today).canBook, true);
    assert.equal(menuTicketState([t30, t60], 'session60', [], today).canBook, true);
    // なし（体験・新規は使えない）
    assert.equal(menuTicketState([], 'session60', [], today).hasTicket, false);
    assert.match(ticketProblem([], 'session60', '2027-01-05', [], today) ?? '', /公式LINE/);
  });

  test('回数券：期限切れ・予約日より前に切れる券・残り不足は申し込めない', () => {
    const today = '2027-01-01';
    const expired: TicketLike = { minutes: 60, remain: 3, expiresOn: '2026-12-31' };
    assert.equal(menuTicketState([expired], 'session60', [], today).hasTicket, false);
    const soon: TicketLike = { minutes: 60, remain: 3, expiresOn: '2027-01-04' };
    assert.equal(ticketProblem([soon], 'session60', '2027-01-02', [], today), null, '期限内の予約日は可');
    assert.match(ticketProblem([soon], 'session60', '2027-01-05', [], today) ?? '', /回数券がありません/, '予約日より前に切れる');
    const one: TicketLike = { minutes: 60, remain: 1, expiresOn: null };
    const booked = [{ menu: 'session60' as const, status: 'pending' as const, date: '2027-01-09' }];
    assert.equal(menuTicketState([one], 'session60', booked, today).canBook, false, '残り1回で先の予約1件');
    assert.match(ticketProblem([one], 'session60', '2027-01-16', booked, today) ?? '', /残り（1回）/);
    const cancelled = [{ menu: 'session60' as const, status: 'cancelled' as const, date: '2027-01-09' }];
    assert.equal(menuTicketState([one], 'session60', cancelled, today).canBook, true, '取り消しは数えない');
    const otherMenu = [{ menu: 'session30' as const, status: 'confirmed' as const, date: '2027-01-09' }];
    assert.equal(menuTicketState([one], 'session60', otherMenu, today).canBook, true, '別の長さの予約は数えない');
  });
});

/* -------------------------------------------------------------------------- */
describe('stats', () => {
  const log = (loggedOn: string, weightKg: number | null, id = loggedOn): BodyLog => ({
    id, loggedOn, weightKg, bodyFatPct: null, muscleKg: null, note: '',
  });

  test('bodySeries：古い順・値のない日は除外', () => {
    const logs = [log('2026-10-03', 55), log('2026-10-02', null), log('2026-10-01', 56)];
    assert.deepEqual(bodySeries(logs, 'weightKg'), [
      { date: '2026-10-01', value: 56 },
      { date: '2026-10-03', value: 55 },
    ]);
  });
  test('bodySeries：同じ日に複数あれば、新しい入力（先に出てくる方）を採用', () => {
    const logs = [log('2026-10-03', 55, 'new'), log('2026-10-03', 99, 'old')];
    assert.deepEqual(bodySeries(logs, 'weightKg'), [{ date: '2026-10-03', value: 55 }]);
  });
  test('latestChange', () => {
    assert.equal(latestChange([]), null);
    assert.deepEqual(latestChange([{ date: '2026-10-01', value: 56 }]), { latest: { date: '2026-10-01', value: 56 }, diff: null });
    const c = latestChange([{ date: '2026-10-01', value: 56.4 }, { date: '2026-10-08', value: 55.7 }]);
    assert.equal(c?.diff, -0.7); // 浮動小数点の誤差（-0.70000001）を出さない
  });
  test('yRange：値が1つでも全部同じでも、線が潰れない', () => {
    const one = yRange([55]);
    assert.ok(one.max > one.min);
    const same = yRange([55, 55, 55]);
    assert.ok(same.max > same.min);
    const many = yRange([50, 60]);
    assert.ok(many.min < 50 && many.max > 60);
    assert.deepEqual(yRange([]), { min: 0, max: 1 });
  });
  test('groupByDate：新しい日が先、日の中の順は保つ', () => {
    const items = [
      { loggedOn: '2026-10-01', n: 1 }, { loggedOn: '2026-10-03', n: 2 }, { loggedOn: '2026-10-03', n: 3 },
    ];
    const g = groupByDate(items);
    assert.deepEqual(g.map((x) => x.date), ['2026-10-03', '2026-10-01']);
    assert.deepEqual(g[0].items.map((x) => x.n), [2, 3]);
  });
});

/* -------------------------------------------------------------------------- */
/* デモ用データ層：本番（RLS）と同じ振る舞いになっているかを確かめる            */
/* -------------------------------------------------------------------------- */
describe('demoApi（本番のアクセス制御と同じ振る舞い）', async () => {
  // localStorage の代わり
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;

  const { demoApi: api, resetDemoData, DEMO_CODE } = await import('./demoApi.ts');
  const today = '2026-10-03';
  const login = async (email: string) => {
    await api.verifyCode(email, DEMO_CODE);
  };

  beforeEach(() => {
    store.clear();
    resetDemoData();
  });

  test('コードが違えばログインできない', async () => {
    await assert.rejects(() => api.verifyCode('a@example.com', '000000'));
    assert.equal(await api.getMe(), null);
  });

  test('同意するまで、記録は書き込めない', async () => {
    await login('alice@example.com');
    await assert.rejects(() => api.addBody({ loggedOn: today, weightKg: 50, bodyFatPct: null, muscleKg: null, note: '' }));
    await assert.rejects(() => api.addMeal({ loggedOn: today, mealType: 'lunch', content: 'x', note: '' }));
    await assert.rejects(() => api.addWorkout({ loggedOn: today, exercise: 'x', weightKg: null, reps: null, sets: null, note: '' }));
    await api.consent();
    await api.addBody({ loggedOn: today, weightKg: 50, bodyFatPct: null, muscleKg: null, note: '' });
    assert.equal((await api.listBody()).length, 1);
  });

  test('会員は自分の記録しか見えない・消せない', async () => {
    await login('alice@example.com');
    await api.consent();
    await api.addBody({ loggedOn: today, weightKg: 50, bodyFatPct: null, muscleKg: null, note: '' });
    const aliceLogId = (await api.listBody())[0].id;
    await api.signOut();

    await login('bob@example.com');
    await api.consent();
    assert.equal((await api.listBody()).length, 0, 'bob に alice の記録は見えない');
    await api.deleteBody(aliceLogId); // 他人の記録を消そうとしても何も起きない
    await api.signOut();

    await login('alice@example.com');
    assert.equal((await api.listBody()).length, 1, 'alice の記録は残っている');
  });

  test('会員は管理者の操作ができない', async () => {
    await login('alice@example.com');
    await assert.rejects(() => api.adminListMembers());
    await assert.rejects(() => api.adminListVideos());
    await assert.rejects(() => api.adminGetMemberLogs('demo-member-1'));
    await assert.rejects(() =>
      api.adminSaveVideo({ title: 'x', description: '', category: '', provider: 'youtube', videoRef: 'dQw4w9WgXcQ', visibility: 'all', published: true, sortOrder: 0 })
    );
    await assert.rejects(() => api.adminDeleteVideo('demo-video-1'));
    await assert.rejects(() => api.adminSetAssignments('demo-video-1', ['x']));
  });

  test('施術者は会員の記録を読める（サンプル会員の分）', async () => {
    await login('admin@example.com');
    const members = await api.adminListMembers();
    assert.ok(members.length >= 2);
    assert.ok(members.every((m) => m.email !== 'admin@example.com'), '管理者は会員一覧に出ない');
    const logs = await api.adminGetMemberLogs('demo-member-1');
    assert.ok(logs.body.length > 0);
  });

  test('動画：非公開は見えない／割り当て型は割り当てられた人だけ', async () => {
    await login('alice@example.com'); // デモでは、新規会員に「割り当て型」の動画が1本つく
    const titles = (await api.listVideos()).map((v) => v.title);
    assert.ok(titles.includes('呼吸のリセット（3分）'));
    assert.ok(titles.includes('肩まわりのストレッチ'), '自分に割り当てられた動画');
    assert.ok(!titles.some((t) => t.includes('下書き')), '非公開は見えない');
    await api.signOut();

    // 施術者が割り当てを外すと、alice からは見えなくなる
    await login('admin@example.com');
    await api.adminSetAssignments('demo-video-2', []);
    await api.signOut();
    await login('alice@example.com');
    assert.ok(!(await api.listVideos()).some((v) => v.id === 'demo-video-2'));
    assert.equal(await api.getVideo('demo-video-2'), null);
  });

  test('施術者が動画を登録・更新・削除できる。割り当ても保存される', async () => {
    await login('admin@example.com');
    const saved = await api.adminSaveVideo({
      title: '新しい動画', description: '説明', category: '呼吸', provider: 'youtube',
      videoRef: 'dQw4w9WgXcQ', visibility: 'assigned', published: true, sortOrder: 5,
    });
    assert.ok(saved.id);
    await api.adminSetAssignments(saved.id, ['demo-member-1', 'demo-member-1', 'demo-member-2']);
    assert.deepEqual((await api.adminGetAssignments(saved.id)).sort(), ['demo-member-1', 'demo-member-2']);

    const updated = await api.adminSaveVideo({ ...saved, title: '題名を変更' });
    assert.equal(updated.id, saved.id);
    assert.equal((await api.adminListVideos()).find((v) => v.id === saved.id)?.title, '題名を変更');

    await api.adminDeleteVideo(saved.id);
    assert.ok(!(await api.adminListVideos()).some((v) => v.id === saved.id));
    assert.deepEqual(await api.adminGetAssignments(saved.id), [], '割り当ても一緒に消える');
  });

  test('施術者も、会員画面では会員と同じ見え方（下書きは出ない）', async () => {
    await login('admin@example.com');
    assert.ok(!(await api.listVideos()).some((v) => v.title.includes('下書き')));
    assert.ok((await api.adminListVideos()).some((v) => v.title.includes('下書き')));
  });

  test('自分の記録をすべて削除できる（アカウントは残る）', async () => {
    await login('alice@example.com');
    await api.consent();
    await api.addBody({ loggedOn: today, weightKg: 50, bodyFatPct: null, muscleKg: null, note: '' });
    await api.addMeal({ loggedOn: today, mealType: 'lunch', content: 'x', note: '' });
    await api.addWorkout({ loggedOn: today, exercise: 'x', weightKg: null, reps: null, sets: null, note: '' });
    await api.deleteAllMyLogs();
    assert.equal((await api.listBody()).length + (await api.listMeals()).length + (await api.listWorkouts()).length, 0);
    assert.ok(await api.getMe());
  });

  test('ログインしていなければ、何も読めない', async () => {
    await assert.rejects(() => api.listBody());
    await assert.rejects(() => api.listVideos());
  });

  test('自主トレ：記録→施術者がコメント→会員が読む。会員は他人のコメントを見られず、コメントを書けない', async () => {
    await login('alice@example.com');
    await assert.rejects(() => api.addActivity({ loggedOn: today, kind: 'walk', minutes: 30, note: '' }), '同意前は書けない');
    await api.consent();
    await api.addActivity({ loggedOn: today, kind: 'walk', minutes: 30, note: '駅まで歩いた' });
    const [log] = await api.listActivities();
    assert.equal(log.comments.length, 0);
    await assert.rejects(() => api.adminAddComment(log.id, 'x'), '会員はコメントを書けない');
    await assert.rejects(() => api.adminListActivities());
    await api.signOut();

    await login('admin@example.com');
    const all = await api.adminListActivities();
    assert.equal(all.length, 1);
    assert.equal(all[0].memberName, 'alice@example.com');
    await api.adminAddComment(log.id, 'いい歩き方でしたね');
    await api.signOut();

    await login('bob@example.com');
    await api.consent();
    assert.equal((await api.listActivities()).length, 0, 'bob に alice の記録・コメントは見えない');
    await api.signOut();

    await login('alice@example.com');
    const mine = await api.listActivities();
    assert.equal(mine[0].comments.length, 1);
    assert.equal(mine[0].comments[0].seenAt, null, '最初は新着');
    await api.markCommentsSeen();
    assert.ok((await api.listActivities())[0].comments[0].seenAt, '読んだことになる');
  });

  test('自主トレを削除すると、コメントも消える。他人の記録は消せない', async () => {
    await login('alice@example.com');
    await api.consent();
    await api.addActivity({ loggedOn: today, kind: 'stretch', minutes: null, note: '' });
    const id = (await api.listActivities())[0].id;
    await api.signOut();
    await login('admin@example.com');
    await api.adminAddComment(id, 'こんにちは');
    await api.signOut();
    await login('bob@example.com');
    await api.deleteActivity(id);
    await api.signOut();
    await login('alice@example.com');
    assert.equal((await api.listActivities()).length, 1, '他人は消せない');
    await api.deleteActivity(id);
    assert.equal((await api.listActivities()).length, 0);
  });

  test('カルテ：デモの会員には、見せてよい項目だけが返る', async () => {
    await login('alice@example.com');
    const status = await api.getMyStatus();
    assert.ok(status && status.tickets.length >= 1);
    assert.ok(status.tickets.every((x) => x.remain > 0 && (!x.expiresOn || x.expiresOn >= today)), '使える券だけが会員に返る');
    assert.ok(!('posture' in status) && !('internalNote' in status) && !('referrer' in status));
    assert.ok((await api.listMySessions()).length >= 1);
  });

  test('自分の記録をすべて削除すると、自主トレとコメントも消える', async () => {
    await login('alice@example.com');
    await api.consent();
    await api.addActivity({ loggedOn: today, kind: 'run', minutes: 20, note: '' });
    await api.deleteAllMyLogs();
    assert.equal((await api.listActivities()).length, 0);
  });

  test('カルテ：施術者が入力→会員に見せる項目だけが、ひもづけた会員に見える', async () => {
    await login('carol@example.com'); // 会員（admin で始まらない）
    await assert.rejects(() => api.adminListClients(), '会員はカルテ一覧を開けない');
    await assert.rejects(() => api.adminRecordSession('demo-client-1', { sessionDate: today, choice: 'regular60', menu: '', homecare: '', condition: '', share: true, waive: false }));
    await api.signOut();

    await login('admin@example.com');
    const clients = await api.adminListClients();
    assert.ok(clients.length >= 2);
    const created = await api.adminSaveClient({
      name: '新規 太郎', kana: '', gender: '男性', phone: '', email: '', referrer: '紹介者A', hobby: '',
      targetLabel: '', targetDate: null, nextVisitOn: null, nextVisitTime: '', consentOn: today, purpose: '肩の張り', goal: '', intakeBody: '', posture: '秘密の見立て',
      homework: '呼吸を朝晩', internalNote: '内部メモ',
    });
    assert.match(created.code, /^TNK-[1-9]\d{5}$/, '新規コードはランダム6桁（先頭ゼロなし）');
    const msg = await api.adminRecordSession(created.id, { sessionDate: today, choice: 'regular60', menu: '券なし', homecare: '', condition: '内部', share: false, waive: false });
    assert.match(msg, /使える60分の回数券がありません/, '券がなければ、回数は減らさない');
    await api.adminAddTicket(created.id, { kind: 't4', label: '', total: 0, remain: 0, purchasedOn: today, expiresOn: null });
    const bought = (await api.adminListClients()).find((c) => c.id === created.id)?.tickets ?? [];
    assert.deepEqual([bought.length, bought[0].remain, bought[0].total], [1, 4, 4]);
    assert.match(await api.adminRecordSession(created.id, { sessionDate: today, choice: 'regular60', menu: 'ストレッチ', homecare: '呼吸', condition: '内部', share: true, waive: false }), /1回使いました/);
    const remainOf = async () => (await api.adminListClients()).find((c) => c.id === created.id)?.tickets[0].remain;
    assert.equal(await remainOf(), 3);
    const used = (await api.adminListSessions(created.id)).find((x) => x.consumed === 1);
    assert.ok(used);
    await api.adminDeleteSession(used.id);
    assert.equal(await remainOf(), 4, '記録を消すと回数が戻る');
    await api.adminRecordSession(created.id, { sessionDate: today, choice: 'regular60', menu: '2回目', homecare: '', condition: '', share: false, waive: false });
    await api.adminRecordSession(created.id, { sessionDate: today, choice: 'regular60', menu: '3回目（共有）', homecare: '', condition: '', share: true, waive: false });
    await assert.rejects(() => api.adminLinkClient(created.id, 'nobody@example.com'));
    await api.signOut();

    await login('dave@example.com');
    await api.signOut();
    await login('admin@example.com');
    // デモでは、新しい会員にサンプルのカルテが自動でひもづくので、先に外してからひもづけ直す
    const sample = (await api.adminListClients()).find((c) => c.email === 'dave@example.com');
    assert.ok(sample);
    await assert.rejects(() => api.adminLinkClient(created.id, 'dave@example.com'), '1人の会員を2つのカルテにひもづけない');
    await api.adminDeleteClient(sample.id);
    await api.adminLinkClient(created.id, 'dave@example.com');
    await api.signOut();

    await login('dave@example.com');
    const mine = await api.getMyStatus();
    assert.ok(mine && mine.name === '新規 太郎' && mine.homework === '呼吸を朝晩' && mine.tickets.reduce((n, x) => n + x.remain, 0) === 2);
    assert.ok(!JSON.stringify(mine).includes('秘密の見立て') && !JSON.stringify(mine).includes('内部メモ') && !JSON.stringify(mine).includes('紹介者A'));
    const sessions = await api.listMySessions();
    assert.deepEqual(sessions.map((x) => x.menu), ['3回目（共有）'], '共有をオフにした記録と、内部の状態メモは見えない');
  });

  test('予約：会員が申し込む→施術者が承認／お断り→会員が取り消す。二重予約と休みの日は止まる', async () => {
    const t = jstNow();
    const dates = openDates(new Date(), []);
    const d = dates.find((x) => x > addDays(t.date, 2) && availableStarts(x, 'session60', []).length >= 4);
    assert.ok(d, '申し込める日がある');
    const starts = availableStarts(d, 'session60', []);

    await login('erin@example.com');
    await api.consent();
    await assert.rejects(() => api.adminListBookings(), '会員は、予約の管理画面を開けない');
    const id = await api.requestBooking({ date: d, startTime: starts[0], menu: 'session60', note: 'はじめてです' });
    const mine = await api.listMyBookings();
    assert.deepEqual(mine.map((b) => [b.id, b.status, b.startTime]), [[id, 'pending', starts[0]]]);
    assert.equal(mine[0].endTime, toHM(Number(starts[0].slice(0, 2)) * 60 + Number(starts[0].slice(3)) + 90));
    const busy = await api.listBusy(d, d);
    assert.equal(busy.length, 1);
    assert.deepEqual(Object.keys(busy[0]).sort(), ['date', 'end', 'start'], '埋まっている時間に、会員・メモは含まれない');
    await assert.rejects(() => api.requestBooking({ date: d, startTime: starts[0], menu: 'session60', note: '' }), /埋まって/);
    await api.signOut();

    await login('frank@example.com');
    await api.consent();
    assert.equal((await api.listMyBookings()).length, 0, '他人の予約は見えない');
    await assert.rejects(() => api.requestBooking({ date: d, startTime: starts[0], menu: 'session30', note: '' }), /埋まって/, '承認待ちの枠も、ほかの方は選べない');
    await assert.rejects(() => api.adminDecideBooking(id, true, ''), 'frank は承認できない');
    await assert.rejects(() => api.cancelMyBooking(id), /見つかりません/, '他人の予約は取り消せない');
    await api.signOut();

    await login('admin@example.com');
    const all = await api.adminListBookings();
    assert.ok(all.some((b) => b.id === id && b.status === 'pending' && b.memberName.length > 0));
    await api.adminDecideBooking(id, true, 'お待ちしています');
    await assert.rejects(() => api.adminDecideBooking(id, true, ''), /承認待ち/, '二重には承認できない');
    await api.adminAddClosure(dates.find((x) => x !== d)!, '臨時休業');
    assert.equal((await api.adminListClosures()).length, 1);
    await api.signOut();

    await login('erin@example.com');
    const confirmed = (await api.listMyBookings())[0];
    assert.deepEqual([confirmed.status, confirmed.adminNote], ['confirmed', 'お待ちしています']);
    const late = await api.cancelMyBooking(id);
    assert.equal(late, false, '前日までのキャンセルは、回数を使わない');
    assert.equal((await api.listMyBookings())[0].status, 'cancelled');
    assert.equal((await api.listBusy(d, d)).length, 0, '取り消すと、枠が空く');
    await api.signOut();

    await login('admin@example.com');
    const closedDay = (await api.adminListClosures())[0].date;
    await api.signOut();
    await login('erin@example.com');
    await assert.rejects(() => api.requestBooking({ date: closedDay, startTime: '15:00', menu: 'session60', note: '' }), /お休み|受付時間/);
  });

  test('会員番号ログイン：会員番号＋パスワードで入れる。違うパスワード・形の違う番号は入れない。パスワード変更の確認', async () => {
    await assert.rejects(() => api.signInWithMemberNo('TNK-0001', 'wrong-password'), /会員番号かパスワードが違います/);
    await assert.rejects(() => api.signInWithMemberNo('abc', DEMO_CODE), /会員番号を確認/);
    await api.signInWithMemberNo('tnk0042', DEMO_CODE);
    const me = await api.getMe();
    assert.ok(me && me.email === 'tnk-0042@member.toneka.jp' && !me.isAdmin);
    await assert.rejects(() => api.changePassword('short'), /8文字以上/);
    await api.changePassword('long-enough-password');
    await api.signOut();
    assert.equal(await api.getMe(), null);
    await assert.rejects(() => api.changePassword('long-enough-password'), /ログインしてください/);
  });
});

