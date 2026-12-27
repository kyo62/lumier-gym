-- 009_stamp_card.sql
-- スタンプカード（2026-12-27 ぴんさん承認）
--   * 来店スタンプ: sessions status='attended' から自動算出。10個で1周
--   * セルフケアスタンプ: workout_logs + activity_logs の記録日。1日1個まで、
--     その日の23:59:59までに入力した分だけ（created_at の日本時間の日付 = logged_on）。
--     さかのぼり記録は数えない。30個で1周
--   * 回数券の消化: tickets の total/remain を進捗として返す
--   * 特典: 来店10個で選べる特典（回数券割引 8回券10%オフ/4回券5%オフ、
--     または＋10分トレーニング/整体ストレッチ）。セルフケア30個で＋10分。
--     スタンプも特典も期限なし
--   * 新規テーブルは「特典を受け取った記録」だけ。集計は既存記録から導出する

create table public.stamp_redemptions (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients (id) on delete cascade,
  lane         text not null check (lane in ('visit', 'selfcare')),
  cycle        integer not null check (cycle >= 1),
  reward_label text not null check (char_length(reward_label) between 1 and 60),
  redeemed_on  date not null default (now() at time zone 'Asia/Tokyo')::date,
  note         text check (char_length(note) <= 300),
  created_at   timestamptz not null default now(),
  unique (client_id, lane, cycle)
);
create index stamp_redemptions_client_idx on public.stamp_redemptions (client_id, lane);

revoke all on public.stamp_redemptions from anon, authenticated;
grant select, insert, update, delete on public.stamp_redemptions to authenticated;
alter table public.stamp_redemptions enable row level security;
create policy stamp_redemptions_admin_all on public.stamp_redemptions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 集計の本体（会員用・施術者用で共用。呼び出し側で本人確認をする）
create function public.stamp_totals(p_client uuid)
returns table (
  visit_total integer,
  selfcare_total integer,
  visit_redeemed integer,
  selfcare_redeemed integer,
  selfcare_days jsonb,
  tickets jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  with c as (select id, user_id from public.clients where id = p_client),
  days as (
    select distinct logged_on from (
      select logged_on, created_at from public.workout_logs
       where user_id = (select user_id from c)
      union all
      select logged_on, created_at from public.activity_logs
       where user_id = (select user_id from c)
    ) d
    where logged_on <= (now() at time zone 'Asia/Tokyo')::date
      and logged_on = (created_at at time zone 'Asia/Tokyo')::date
  )
  select
    (select count(*)::int from public.sessions s
      where s.client_id = (select id from c) and s.status = 'attended'),
    (select count(*)::int from days),
    (select count(*)::int from public.stamp_redemptions r
      where r.client_id = (select id from c) and r.lane = 'visit'),
    (select count(*)::int from public.stamp_redemptions r
      where r.client_id = (select id from c) and r.lane = 'selfcare'),
    coalesce((
      select jsonb_agg(to_char(logged_on, 'YYYY-MM-DD') order by logged_on desc)
        from (select logged_on from days order by logged_on desc limit 14) recent
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'kind', t.kind, 'label', t.label, 'total', t.total, 'remain', t.remain,
               'minutes', t.minutes, 'purchased_on', t.purchased_on, 'expires_on', t.expires_on)
             order by t.purchased_on desc, t.created_at desc)
        from public.tickets t
       where t.client_id = (select id from c)
    ), '[]'::jsonb)
  from c
$$;
revoke all on function public.stamp_totals(uuid) from public, anon, authenticated;

-- 会員用：自分の分だけ
create function public.my_stamps()
returns table (
  visit_total integer,
  selfcare_total integer,
  visit_redeemed integer,
  selfcare_redeemed integer,
  selfcare_days jsonb,
  tickets jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select * from public.stamp_totals(
    (select id from public.clients where user_id = auth.uid())
  )
$$;

-- 施術者用：指定したお客様の分
create function public.admin_stamps(p_client uuid)
returns table (
  visit_total integer,
  selfcare_total integer,
  visit_redeemed integer,
  selfcare_redeemed integer,
  selfcare_days jsonb,
  tickets jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'この操作を行う権限がありません。';
  end if;
  return query select * from public.stamp_totals(p_client);
end;
$$;

-- 施術者用：特典を渡した（使用済みに）記録する。貯まっていない周は記録できない
create function public.redeem_stamp(p_client uuid, p_lane text, p_reward_label text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer;
  v_redeemed integer;
  v_cycle integer := case when p_lane = 'visit' then 10 when p_lane = 'selfcare' then 30 end;
begin
  if not public.is_admin() then
    raise exception 'この操作を行う権限がありません。';
  end if;
  if v_cycle is null then
    raise exception 'スタンプの種類が正しくありません。';
  end if;
  select case when p_lane = 'visit' then visit_total else selfcare_total end,
         case when p_lane = 'visit' then visit_redeemed else selfcare_redeemed end
    into v_total, v_redeemed
    from public.stamp_totals(p_client);
  if v_total is null then
    raise exception 'カルテが見つかりません。';
  end if;
  if v_total / v_cycle <= v_redeemed then
    raise exception 'まだ特典が貯まっていません。';
  end if;
  insert into public.stamp_redemptions (client_id, lane, cycle, reward_label)
  values (p_client, p_lane, v_redeemed + 1, p_reward_label);
end;
$$;

revoke all on function public.my_stamps(), public.admin_stamps(uuid),
  public.redeem_stamp(uuid, text, text) from public;
grant execute on function public.my_stamps(), public.admin_stamps(uuid),
  public.redeem_stamp(uuid, text, text) to authenticated;
