-- =============================================================================
-- TONEKA 会員ページからの予約：土・日の受付開始を 8:00 → 7:00 に変更
--
-- 使い方：005_booking.sql（と006）のあとに、SQL Editor へ貼って1回だけ実行してください。
-- 005 の request_booking を、受付時間だけ変えて上書きします（ほかの決まりは同じ）。
--   * 受付は 2027-01-01 から。毎週 火 14:00〜22:00／土・日 7:00〜22:00（水・月・木・金は休み）
-- 画面側の決まり（src/lib/member/booking.ts）も同じ内容にそろえてあります。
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

  -- 曜日ごとの受付時間（0=日 2=火 6=土）。土・日は 7:00 から（005 では 8:00 だった）
  case extract(dow from p_date)::int
    when 2 then open_t := time '14:00'; close_t := time '22:00';
    when 0 then open_t := time '07:00'; close_t := time '22:00';
    when 6 then open_t := time '07:00'; close_t := time '22:00';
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

revoke all on function public.request_booking(date, time, text, text) from public;
grant execute on function public.request_booking(date, time, text, text) to authenticated;
