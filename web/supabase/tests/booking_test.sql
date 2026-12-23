-- =============================================================================
-- 予約のテスト（karte_test.sql の続き。carol = 施術者）
-- 「いま」を固定する（本番の now_jst を、このテストの中だけ書き換える）
-- =============================================================================
\set ON_ERROR_STOP on
\o /dev/null

create or replace function public.now_jst() returns timestamp language sql stable as $$ select timestamp '2026-12-14 12:00' $$;

insert into auth.users (id, email) values
  ('a1a1a1a1-0000-0000-0000-000000000011', 'ivy@example.com'),
  ('b2b2b2b2-0000-0000-0000-000000000012', 'jack@example.com'),
  ('c3c3c3c3-0000-0000-0000-000000000013', 'noconsent@example.com');
insert into auth.users (id, email) values
  ('d4d4d4d4-0000-0000-0000-000000000014', 'dana@example.com'),
  ('d5d5d5d5-0000-0000-0000-000000000015', 'ezra@example.com'),
  ('d6d6d6d6-0000-0000-0000-000000000016', 'fran@example.com'),
  ('d7d7d7d7-0000-0000-0000-000000000017', 'gus@example.com');
update public.profiles set consented_at = now()
 where email in ('ivy@example.com', 'jack@example.com', 'dana@example.com', 'ezra@example.com', 'fran@example.com', 'gus@example.com')
    or id = 'cccccccc-0000-0000-0000-000000000003';

-- 回数券（008：回数券を持つ会員だけが申し込める。60分は4回券・8回券、30分は2回券）
insert into public.clients (id, code, name, user_id) values
  ('d1000000-0000-0000-0000-000000000811', 'TNK-0811', 'ivy',  'a1a1a1a1-0000-0000-0000-000000000011'),
  ('d1000000-0000-0000-0000-000000000812', 'TNK-0812', 'jack', 'b2b2b2b2-0000-0000-0000-000000000012'),
  ('d1000000-0000-0000-0000-000000000814', 'TNK-0814', 'dana', 'd4d4d4d4-0000-0000-0000-000000000014'),
  ('d1000000-0000-0000-0000-000000000815', 'TNK-0815', 'ezra', 'd5d5d5d5-0000-0000-0000-000000000015'),
  ('d1000000-0000-0000-0000-000000000816', 'TNK-0816', 'fran', 'd6d6d6d6-0000-0000-0000-000000000016');
insert into public.tickets (client_id, kind, label, total, remain, minutes, purchased_on, expires_on) values
  ('d1000000-0000-0000-0000-000000000811', 't4', '4回券',  4, 4, 60, '2026-12-01', '2027-03-01'),
  ('d1000000-0000-0000-0000-000000000811', 't2', '2回券（30分）', 2, 2, 30, '2026-12-01', '2027-03-01'),
  ('d1000000-0000-0000-0000-000000000812', 't4', '4回券',  4, 4, 60, '2026-12-01', '2027-03-01'),
  ('d1000000-0000-0000-0000-000000000812', 't2', '2回券（30分）', 2, 2, 30, '2026-12-01', '2027-03-01'),
  ('d1000000-0000-0000-0000-000000000814', 't4', '4回券',  4, 1, 60, '2026-12-01', '2027-03-01'),  -- 残り1回
  ('d1000000-0000-0000-0000-000000000815', 't4', '4回券',  4, 3, 60, '2026-11-01', '2027-01-04'),  -- 予約日の前に期限切れ
  ('d1000000-0000-0000-0000-000000000816', 't2', '2回券（30分）', 2, 2, 30, '2026-12-01', '2027-03-01'); -- 30分のみ

\echo ''
\echo '--- B1. 受付時間のルール（火 14:00〜22:00／土・日 7:00〜22:00／ほかは休み）'
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-0000-0000-0000-000000000011', false);
select t.expect_error('2027年より前は受け付けない（2026-12-15 火）', $q$ select public.request_booking('2026-12-15', '15:00', 'session60') $q$);
select t.expect_error('水曜は休み（2027-01-06）',  $q$ select public.request_booking('2027-01-06', '15:00', 'session60') $q$);
select t.expect_error('金曜は休み（2027-01-08）',  $q$ select public.request_booking('2027-01-08', '15:00', 'session60') $q$);
select t.expect_error('火曜は14時より前は不可（13:30）', $q$ select public.request_booking('2027-01-05', '13:30', 'session60') $q$);
select t.expect_error('土曜の6:30は不可（7時から）', $q$ select public.request_booking('2027-01-09', '06:30', 'session60') $q$);
select t.expect_error('90分枠は22:00に終わるまで（21:00開始は不可）', $q$ select public.request_booking('2027-01-05', '21:00', 'session60') $q$);
select t.expect_error('開始は30分刻み（15:15）', $q$ select public.request_booking('2027-01-05', '15:15', 'session60') $q$);
select t.expect_error('メニュー不正', $q$ select public.request_booking('2027-01-05', '15:00', 'bogus') $q$);
select t.expect_error('60日より先は不可', $q$ select public.request_booking('2027-03-02', '15:00', 'session60') $q$);
select public.request_booking('2027-01-05', '20:30', 'session60');
\echo 'OK   90分枠は 20:30 開始なら通る（22:00に終了）'
select public.request_booking('2027-01-09', '07:00', 'session30', 'はじめてです');
\echo 'OK   土曜 7:00 開始・30分セッション（45分枠）が通る'
reset role;
select t.expect_count('枠は 20:30〜22:00 で入っている', $q$ select 1 from public.bookings where booking_date = '2027-01-05' and start_time = '20:30' and end_time = '22:00' and status = 'pending' $q$, 1);
select t.expect_count('30分セッションは45分枠（7:00〜7:45）', $q$ select 1 from public.bookings where booking_date = '2027-01-09' and start_time = '07:00' and end_time = '07:45' $q$, 1);

\echo '--- B2. 二重予約・同意・件数の制限'
set role authenticated;
select set_config('request.jwt.claim.sub', 'b2b2b2b2-0000-0000-0000-000000000012', false);
select t.expect_error('承認待ちの枠と重なる申し込みは不可', $q$ select public.request_booking('2027-01-05', '20:00', 'session30') $q$);
select t.expect_error('枠の端が重なる場合も不可（21:00〜21:45は 20:30〜22:00 と重なる）', $q$ select public.request_booking('2027-01-05', '21:00', 'session30') $q$);
select public.request_booking('2027-01-05', '18:00', 'session60');
\echo 'OK   重ならない時間は通る（18:00〜19:30）'
select public.request_booking('2027-01-05', '19:30', 'session30');
\echo 'OK   前の枠の終了とぴったり続く時間は通る（19:30〜20:15）'
select set_config('request.jwt.claim.sub', 'c3c3c3c3-0000-0000-0000-000000000013', false);
select t.expect_error('同意していない会員は申し込めない', $q$ select public.request_booking('2027-01-05', '14:00', 'session60') $q$);
select set_config('request.jwt.claim.sub', 'a1a1a1a1-0000-0000-0000-000000000011', false);
select public.request_booking('2027-01-10', '10:00', 'session60');
select t.expect_error('先の予約が3件あると4件目は不可', $q$ select public.request_booking('2027-01-10', '14:00', 'session60') $q$);
reset role;
set role anon;
select t.expect_error('anon は申し込めない', $q$ select public.request_booking('2027-01-10', '16:00', 'session60') $q$);
select t.expect_error('anon は埋まっている時間も見られない', $q$ select * from public.booking_busy('2027-01-01', '2027-01-31') $q$);
reset role;

\echo '--- B2b. 回数券のチェック（回数券を持つ人だけ・券の種類で枠を制限・残りを超えない）'
set role authenticated;
select set_config('request.jwt.claim.sub', 'c3c3c3c3-0000-0000-0000-000000000013', false);
select t.expect_error('回数券を持たない人は申し込めない（同意済みでも）', $q$ select public.request_booking('2027-01-05', '14:00', 'session60') $q$);
select set_config('request.jwt.claim.sub', 'd6d6d6d6-0000-0000-0000-000000000016', false);
select t.expect_error('30分の券だけの人は、60分枠を申し込めない', $q$ select public.request_booking('2027-01-05', '14:00', 'session60') $q$);
select public.request_booking('2027-01-05', '14:00', 'session30');
\echo 'OK   30分の券があれば、30分枠は申し込める'
select set_config('request.jwt.claim.sub', 'd5d5d5d5-0000-0000-0000-000000000015', false);
select t.expect_error('予約日までに期限が切れる券では申し込めない', $q$ select public.request_booking('2027-01-05', '15:00', 'session60') $q$);
select set_config('request.jwt.claim.sub', 'd4d4d4d4-0000-0000-0000-000000000014', false);
select public.request_booking('2027-01-05', '16:00', 'session60');
\echo 'OK   残り1回の券で、1件目は申し込める'
select t.expect_error('残り1回の券で、2件目は申し込めない', $q$ select public.request_booking('2027-01-09', '10:00', 'session60') $q$);
select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select public.request_booking('2027-01-09', '12:00', 'session60');
\echo 'OK   施術者は、回数券がなくても申し込める（テスト予約のため）'
reset role;

\echo '--- B3. 会員が見られるもの・書けないもの'
set role authenticated;
select set_config('request.jwt.claim.sub', 'b2b2b2b2-0000-0000-0000-000000000012', false);
select t.expect_count('jack は自分の予約だけ見える（2件）', 'select 1 from public.bookings', 2);
select t.expect_error('会員は予約を直接 insert できない', $q$ insert into public.bookings (user_id, booking_date, start_time, end_time, menu) values ('b2b2b2b2-0000-0000-0000-000000000012', '2027-01-10', '12:00', '13:30', 'session60') $q$);
select t.expect_error('会員は予約を直接 update できない', $q$ update public.bookings set status = 'confirmed' $q$);
select t.expect_error('会員は予約を直接 delete できない', $q$ delete from public.bookings $q$);
select t.expect_error('会員は休みの日を書けない', $q$ insert into public.booking_closures (closed_on) values ('2027-01-12') $q$);
select t.expect_count('埋まっている時間は見える（誰のかは含まない）', $q$ select 1 from public.booking_busy('2027-01-01', '2027-01-31') $q$, 8);
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'booking_busy'
               and pg_get_function_result(p.oid) ~ '(user_id|note|email|name)') then
    raise exception 'NG   booking_busy に個人を特定できる項目が含まれている';
  end if;
  raise notice 'OK   booking_busy の戻り列に、会員・メモは含まれない';
end $$;
select t.expect_error('jack は承認できない', $q$ select public.decide_booking((select id from public.bookings limit 1), true) $q$);
reset role;

\echo '--- B4. 施術者の承認・お断り・休みの日'
set role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select t.expect_count('carol(施術者)は全員の予約が見える（8件）', 'select 1 from public.bookings', 8);
select public.decide_booking((select id from public.bookings where booking_date = '2027-01-05' and start_time = '20:30'), true, 'お待ちしています');
\echo 'OK   施術者が承認できる'
select public.decide_booking((select id from public.bookings where booking_date = '2027-01-10'), false, '申し訳ありません、その日は都合がつきません');
\echo 'OK   施術者がお断りできる'
select t.expect_error('承認済みの予約を、もう一度は承認できない', $q$ select public.decide_booking((select id from public.bookings where booking_date = '2027-01-05' and start_time = '20:30'), true) $q$);
insert into public.booking_closures (closed_on, reason) values ('2027-01-12', '臨時休業');
\echo 'OK   施術者は休みの日を設定できる'
reset role;
select t.expect_count('お断りした枠は、また空く', $q$ select 1 from public.booking_busy('2027-01-10', '2027-01-10') $q$, 0);
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-0000-0000-0000-000000000011', false);
select t.expect_error('休みの日は申し込めない（2027-01-12 火）', $q$ select public.request_booking('2027-01-12', '15:00', 'session60') $q$);
select t.expect_count('ivy は、お断りの理由が読める', $q$ select 1 from public.bookings where status = 'declined' and admin_note like '申し訳%' $q$, 1);
reset role;

\echo '--- B5. キャンセル（前日23:59までは無料／当日は late_cancel）'
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-0000-0000-0000-000000000011', false);
select t.expect_error('他人の予約は取り消せない', $q$ select public.cancel_booking((select id from public.bookings where start_time = '18:00' limit 1)) $q$);
select public.request_booking('2027-01-23', '10:00', 'session60');
reset role;
-- 「いま」を、予約の前日と当日に動かして確かめる
create or replace function public.now_jst() returns timestamp language sql stable as $$ select timestamp '2027-01-22 23:30' $$;
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-0000-0000-0000-000000000011', false);
select t.expect_count('前日23:30のキャンセルは、late_cancel にならない', $q$ select 1 from (select public.cancel_booking((select id from public.bookings where booking_date = '2027-01-23')) as late) s where late = false $q$, 1);
reset role;
select t.expect_count('取り消すと、枠が空く', $q$ select 1 from public.booking_busy('2027-01-23', '2027-01-23') $q$, 0);
set role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
-- 確定済みの予約を作り、当日にキャンセルする
reset role;
insert into public.bookings (user_id, booking_date, start_time, end_time, menu, status)
values ('a1a1a1a1-0000-0000-0000-000000000011', '2027-01-24', '10:00', '11:30', 'session60', 'confirmed');
create or replace function public.now_jst() returns timestamp language sql stable as $$ select timestamp '2027-01-24 08:00' $$;
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-0000-0000-0000-000000000011', false);
select t.expect_count('当日のキャンセルは late_cancel = true', $q$ select 1 from (select public.cancel_booking((select id from public.bookings where booking_date = '2027-01-24')) as late) s where late = true $q$, 1);
select t.expect_error('取り消し済みは、もう一度取り消せない', $q$ select public.cancel_booking((select id from public.bookings where booking_date = '2027-01-24')) $q$);
reset role;
select t.expect_count('late_cancel が記録に残る', $q$ select 1 from public.bookings where booking_date = '2027-01-24' and status = 'cancelled' and late_cancel $q$, 1);

\echo '--- B6. 会員を削除すると、予約も消える'
delete from auth.users where email in ('ivy@example.com', 'jack@example.com', 'noconsent@example.com', 'dana@example.com', 'ezra@example.com', 'fran@example.com', 'gus@example.com');
delete from public.bookings where user_id = 'cccccccc-0000-0000-0000-000000000003'; -- 施術者のテスト予約（施術者のアカウントは、あとのテストでも使うので残す）
select t.expect_count('予約が残っていない', 'select 1 from public.bookings', 0);

\o
\echo ''
\echo '=== 予約のテストにも合格 ==='
