-- =============================================================================
-- TONEKA 会員ページからの予約（2026-12-14）
--
-- 使い方：004_next_visit.sql のあとに、SQL Editor へ貼って1回だけ実行してください。
--
-- 決まっていること（代表の決定）
--   * 受付は 2027-01-01 から。毎週 火 14:00〜22:00／土・日 8:00〜22:00（水・月・木・金は休み）
--   * 60分のセッションは90分枠、30分のセッションは45分枠。枠は22:00までに終わるものだけ
--   * 開始は30分刻み。開始の3時間前まで申し込める。会員全員が申し込める
--   * 会員が空き枠を選ぶと「承認待ち」。代表が承認すると確定（承認待ちも、その枠をふさぐ）
--   * 前日23:59までのキャンセルは回数を減らさない。当日のキャンセルは late_cancel = true を残す
-- 守っていること
--   * 会員は、予約テーブルを直接は書けない。申し込み・キャンセルは、下の関数だけを通す
--   * 会員が見られるのは、自分の予約と、「埋まっている時間」（誰の予約かは分からない）だけ
--   * 二重予約は、データベース側で止める（承認待ち・確定の枠と重なる申し込みは受け付けない）
-- =============================================================================

create table public.bookings (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  booking_date date not null,
  start_time   time not null,
  end_time     time not null,
  menu         text not null check (menu in ('session60', 'session30')),
  status       text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'cancelled')),
  note         text check (char_length(note) <= 200),          -- 会員からのひとこと
  admin_note   text check (char_length(admin_note) <= 200),    -- 代表からのひとこと（会員に見える）
  late_cancel  boolean not null default false,                  -- 当日のキャンセル（回数を使う扱い）
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  cancelled_at timestamptz,
  check (end_time > start_time)
);
create index bookings_date_idx on public.bookings (booking_date, start_time);
create index bookings_user_idx on public.bookings (user_id, booking_date desc);

create table public.booking_closures (
  closed_on date primary key,
  reason    text check (char_length(reason) <= 100)
);

revoke all on public.bookings, public.booking_closures from anon, authenticated;
grant select on public.bookings to authenticated;
grant select, insert, update, delete on public.booking_closures to authenticated;
alter table public.bookings enable row level security;
alter table public.booking_closures enable row level security;

create policy bookings_select on public.bookings
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy booking_closures_admin on public.booking_closures
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 日本時間の「いま」
create function public.now_jst() returns timestamp
language sql stable as $$ select now() at time zone 'Asia/Tokyo' $$;

-- 申し込み：会員が空き枠を選ぶ。承認待ちで入る。入った予約の id を返す
create function public.request_booking(p_date date, p_start time, p_menu text, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  slot interval;
  open_t time;
  close_t time;
  p_end time;
  new_id uuid;
begin
  if uid is null then raise exception 'ログインしてください'; end if;
  if not public.has_consented() then raise exception '先に、ご利用への同意が必要です'; end if;
  if p_menu = 'session60' then slot := interval '90 minutes';
  elsif p_menu = 'session30' then slot := interval '45 minutes';
  else raise exception 'メニューを選んでください'; end if;

  if p_date < date '2027-01-01' then raise exception 'ご予約の受付は、2027年1月からです'; end if;
  if p_date > public.now_jst()::date + 60 then raise exception 'ご予約は、60日先までです'; end if;

  -- 曜日ごとの受付時間（0=日 2=火 6=土）
  case extract(dow from p_date)::int
    when 2 then open_t := time '14:00'; close_t := time '22:00';
    when 0 then open_t := time '08:00'; close_t := time '22:00';
    when 6 then open_t := time '08:00'; close_t := time '22:00';
    else raise exception 'この曜日は、お休みです';
  end case;

  if extract(minute from p_start)::int not in (0, 30) or extract(second from p_start) <> 0 then
    raise exception '開始時刻は、30分ごとに選んでください';
  end if;
  p_end := p_start + slot;
  if p_start < open_t or p_end > close_t or p_end <= p_start then
    raise exception 'その時間は、受付時間の外です';
  end if;
  if (p_date + p_start) < public.now_jst() + interval '3 hours' then
    raise exception '開始の3時間前を過ぎています。LINEでご相談ください';
  end if;
  if exists (select 1 from public.booking_closures c where c.closed_on = p_date) then
    raise exception 'その日は、お休みです';
  end if;
  if (select count(*) from public.bookings b
       where b.user_id = uid and b.status in ('pending', 'confirmed') and b.booking_date >= public.now_jst()::date) >= 3 then
    raise exception '先のご予約が3件あります。日程が過ぎてから、次のご予約をお取りください';
  end if;

  -- 二重予約を止める（同時に申し込まれても、先に入った方だけが通る）
  perform pg_advisory_xact_lock(hashtext('bookings:' || p_date::text));
  if exists (select 1 from public.bookings b
              where b.booking_date = p_date and b.status in ('pending', 'confirmed')
                and b.start_time < p_end and b.end_time > p_start) then
    raise exception 'その時間は、すでに埋まっています';
  end if;

  insert into public.bookings (user_id, booking_date, start_time, end_time, menu, note)
  values (uid, p_date, p_start, p_end, p_menu, nullif(p_note, ''))
  returning id into new_id;
  return new_id;
end $$;

-- キャンセル：会員が自分の予約を取り消す。当日になってからは late_cancel を残す
create function public.cancel_booking(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_id and user_id = auth.uid();
  if not found then raise exception '予約が見つかりません'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'この予約は、取り消せません'; end if;
  if (b.booking_date + b.start_time) < public.now_jst() then raise exception '日時が過ぎた予約は、取り消せません'; end if;
  update public.bookings
     set status = 'cancelled', cancelled_at = now(),
         late_cancel = (public.now_jst() >= b.booking_date::timestamp and b.status = 'confirmed')
   where id = p_id;
  return (public.now_jst() >= b.booking_date::timestamp and b.status = 'confirmed');
end $$;

-- 承認・お断り（施術者だけ）
create function public.decide_booking(p_id uuid, p_approve boolean, p_admin_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.bookings
     set status = case when p_approve then 'confirmed' else 'declined' end,
         admin_note = nullif(p_admin_note, ''), decided_at = now()
   where id = p_id and status = 'pending';
  if not found then raise exception '承認待ちの予約が見つかりません'; end if;
end $$;

-- 確定した予約を、施術者が取り消す（会員のご都合ではないので、late_cancel は付けない）
create function public.admin_cancel_booking(p_id uuid, p_admin_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.bookings
     set status = 'cancelled', cancelled_at = now(), admin_note = nullif(p_admin_note, '')
   where id = p_id and status in ('pending', 'confirmed');
  if not found then raise exception '取り消せる予約が見つかりません'; end if;
end $$;

-- 埋まっている時間（誰の予約かは返さない）。休みの日は、1日ぜんぶ埋まっている扱い
create function public.booking_busy(p_from date, p_to date)
returns table (booking_date date, start_time time, end_time time)
language sql
stable
security definer
set search_path = public
as $$
  select b.booking_date, b.start_time, b.end_time
    from public.bookings b
   where b.status in ('pending', 'confirmed') and b.booking_date between p_from and p_to
  union all
  select c.closed_on, time '00:00', time '23:59:59'
    from public.booking_closures c
   where c.closed_on between p_from and p_to
$$;

revoke all on function public.request_booking(date, time, text, text), public.cancel_booking(uuid),
  public.decide_booking(uuid, boolean, text), public.admin_cancel_booking(uuid, text),
  public.booking_busy(date, date), public.now_jst() from public;
grant execute on function public.request_booking(date, time, text, text), public.cancel_booking(uuid),
  public.decide_booking(uuid, boolean, text), public.admin_cancel_booking(uuid, text),
  public.booking_busy(date, date), public.now_jst() to authenticated;
