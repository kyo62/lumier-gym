-- =============================================================================
-- 会員番号ログインのテスト（booking_test.sql の続き。carol = 施術者）
-- =============================================================================
\set ON_ERROR_STOP on
\o /dev/null

\echo ''
\echo '--- M1. カルテが先にあり、あとから会員番号のアカウントを作ると、自動でひもづく'
set role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
insert into public.clients (id, code, name) values
  ('51515151-0000-0000-0000-000000000051', 'TNK-0051', '会員番号 先'),
  ('52525252-0000-0000-0000-000000000052', 'TNK-0052', '会員番号 後');
reset role;
insert into auth.users (id, email) values ('a5a5a5a5-0000-0000-0000-000000000051', 'tnk-0051@member.toneka.jp');
select t.expect_count('TNK-0051 のアカウントを作ると、TNK-0051 のカルテにひもづく',
  $q$ select 1 from public.clients where code = 'TNK-0051' and user_id = 'a5a5a5a5-0000-0000-0000-000000000051' $q$, 1);
select t.expect_count('ほかのカルテ（TNK-0052）には、ひもづかない',
  $q$ select 1 from public.clients where code = 'TNK-0052' and user_id is null $q$, 1);

\echo '--- M2. アカウントが先にあり、あとからカルテを作ると、自動でひもづく'
insert into auth.users (id, email) values ('a7a7a7a7-0000-0000-0000-000000000077', 'tnk-0077@member.toneka.jp');
insert into public.clients (id, code, name) values ('77777777-0000-0000-0000-000000000077', 'TNK-0077', '会員番号 アカウント先');
select t.expect_count('カルテを作ると、同じ番号のアカウントにひもづく',
  $q$ select 1 from public.clients where code = 'TNK-0077' and user_id = 'a7a7a7a7-0000-0000-0000-000000000077' $q$, 1);

\echo '--- M3. 会員は、ひもづいた自分のカルテだけを受け取る'
set role authenticated;
select set_config('request.jwt.claim.sub', 'a5a5a5a5-0000-0000-0000-000000000051', false);
select t.expect_count('TNK-0051 の会員の my_status は、自分の分だけ', $q$ select 1 from public.my_status() where name = '会員番号 先' $q$, 1);
select t.expect_count('ほかの人のカルテは見えない', 'select 1 from public.my_status()', 1);
reset role;

\echo '--- M4. すでにあるひもづけは、書き換えない／ふつうのメールのアカウントは対象外'
insert into auth.users (id, email) values ('a6a6a6a6-0000-0000-0000-000000000051', 'tnk-0051@member.toneka.jp');
select t.expect_count('同じ番号のアカウントを、もう1つ作っても、ひもづけは変わらない',
  $q$ select 1 from public.clients where code = 'TNK-0051' and user_id = 'a5a5a5a5-0000-0000-0000-000000000051' $q$, 1);
insert into auth.users (id, email) values ('a8a8a8a8-0000-0000-0000-000000000088', 'tnk-0052@example.com');
select t.expect_count('member.toneka.jp 以外のメールアドレスは、ひもづけの対象外',
  $q$ select 1 from public.clients where code = 'TNK-0052' and user_id is null $q$, 1);
insert into public.clients (code, name) values ('TNK-0099', '対応するアカウントなし');
select t.expect_count('対応するアカウントがなければ、ひもづけは空のまま',
  $q$ select 1 from public.clients where code = 'TNK-0099' and user_id is null $q$, 1);

\echo '--- M5. 会員番号のアカウントを消すと、ひもづけだけが外れる。作り直すと、また自動でひもづく'
delete from auth.users where id = 'a5a5a5a5-0000-0000-0000-000000000051';
select t.expect_count('アカウントを消しても、カルテは残り、ひもづけだけ外れる',
  $q$ select 1 from public.clients where code = 'TNK-0051' and user_id is null $q$, 1);
delete from auth.users where id = 'a6a6a6a6-0000-0000-0000-000000000051';
insert into auth.users (id, email) values ('a9a9a9a9-0000-0000-0000-000000000051', 'tnk-0051@member.toneka.jp');
select t.expect_count('同じ番号で作り直すと、もう一度ひもづく',
  $q$ select 1 from public.clients where code = 'TNK-0051' and user_id = 'a9a9a9a9-0000-0000-0000-000000000051' $q$, 1);

\o
\echo ''
\echo '=== 会員番号ログインのテストにも合格 ==='
