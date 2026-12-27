-- =============================================================================
-- TONEKA 会員ページからの予約：2027年1月の営業日時（2026-12-27 代表決定）
--
-- 使い方：010_booking_year_end.sql のあとに、SQL Editor へ貼って1回だけ実行してください。
-- 010 の request_booking を上書きします（回数券チェックなど、ほかの決まりは同じ）。
--   * 1月は月・水・木・金は毎週お休み（通常ルールどおり）
--   * 火曜：1/5 は 14:00〜16:00 のみ、他（1/12・19・26）は 14:00〜22:00
--   * 土曜：1/9・1/16 は 7:00〜15:00、1/23 はお休み、1/30 は 7:00〜22:00
--   * 日曜：1/24 はお休み、他（1/3・10・17・31）は 7:00〜22:00
--   * 1/3 11:00〜12:00 は既に予約が入っているため埋まっている扱い
--     （booking_busy でも返し、request_booking でも重なりを弾く。お客様名は含まない）
-- 画面側の決まり（src/lib/member/booking.ts の SPECIAL_HOURS / SPECIAL_BUSY）も同じ内容です。
-- =============================================================================

create or replace function public.request_booking(p_date date, p_start time, p_menu text, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  slot interval;
  menu_minutes int;
  open_t time;
  close_t time;
  p_end time;
  new_id uuid;
  ticket_remain int;
  booked_count int;
begin
  if uid is null then raise exception 'ログインしてください'; end if;
  if not public.has_consented() then raise exception '先に、ご利用への同意が必要です'; end if;
  if p_menu = 'session60' then slot := interval '90 minutes'; menu_minutes := 60;
  elsif p_menu = 'session30' then slot := interval '45 minutes'; menu_minutes := 30;
  else raise exception 'メニューを選んでください'; end if;

  if p_date < date '2026-12-27' then raise exception 'ご予約の受付は、2026年12月27日からです'; end if;
  if p_date > public.now_jst()::date + 60 then raise exception 'ご予約は、60日先までです'; end if;

  -- 年末年始の特別営業日時（曜日ルールより優先）。それ以外は曜日ごとの受付時間（0=日 2=火 6=土）
  case p_date
    when date '2026-12-27' then open_t := time '14:00'; close_t := time '21:00';
    when date '2026-12-28' then raise exception 'その日は、お休みです';
    when date '2026-12-29' then open_t := time '07:00'; close_t := time '17:00';
    when date '2026-12-30' then open_t := time '13:00'; close_t := time '17:00';
    when date '2026-12-31' then raise exception 'その日は、お休みです';
    when date '2027-01-01' then raise exception 'その日は、お休みです';
    when date '2027-01-02' then open_t := time '12:00'; close_t := time '22:00';
    when date '2027-01-03' then open_t := time '07:00'; close_t := time '22:00';
    when date '2027-01-05' then open_t := time '14:00'; close_t := time '16:00';
    when date '2027-01-09' then open_t := time '07:00'; close_t := time '15:00';
    when date '2027-01-16' then open_t := time '07:00'; close_t := time '15:00';
    when date '2027-01-23' then raise exception 'その日は、お休みです';
    when date '2027-01-24' then raise exception 'その日は、お休みです';
    else
      case extract(dow from p_date)::int
        when 2 then open_t := time '14:00'; close_t := time '22:00';
        when 0 then open_t := time '07:00'; close_t := time '22:00';
        when 6 then open_t := time '07:00'; close_t := time '22:00';
        else raise exception 'その日は、お休みです';
      end case;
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

  -- 回数券のチェック（施術者は免除：代表自身のテスト予約のため）
  if not public.is_admin() then
    select coalesce(sum(t.remain), 0) into ticket_remain
      from public.tickets t
      join public.clients c on c.id = t.client_id
     where c.user_id = uid
       and t.minutes = menu_minutes
       and t.remain > 0
       and (t.expires_on is null or t.expires_on >= p_date);
    if ticket_remain = 0 then
      raise exception 'このメニューの回数券がありません。ご予約は、%分の回数券をお持ちの方がご利用いただけます。体験のご希望は公式LINEからご相談ください', menu_minutes;
    end if;
    select count(*) into booked_count
      from public.bookings b
     where b.user_id = uid and b.menu = p_menu
       and b.status in ('pending', 'confirmed')
       and b.booking_date >= public.now_jst()::date;
    if ticket_remain <= booked_count then
      raise exception '回数券の残り（%回）分のご予約が入っています。日程が過ぎてから、次のご予約をお取りください', ticket_remain;
    end if;
  end if;

  -- 既に予約が入っている時間（1/3 11:00〜12:00）と重なる申し込みは受けない
  if p_date = date '2027-01-03' and p_start < time '12:00' and p_end > time '11:00' then
    raise exception 'その時間は、すでに埋まっています';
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

revoke all on function public.request_booking(date, time, text, text) from public;
grant execute on function public.request_booking(date, time, text, text) to authenticated;

-- 埋まっている時間（誰の予約かは返さない）。休みの日は1日ぜんぶ、1/3 11:00〜12:00 も埋まっている扱い
create or replace function public.booking_busy(p_from date, p_to date)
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
  union all
  select date '2027-01-03', time '11:00', time '12:00'
   where date '2027-01-03' between p_from and p_to
$$;

revoke all on function public.booking_busy(date, date) from public;
grant execute on function public.booking_busy(date, date) to authenticated;
