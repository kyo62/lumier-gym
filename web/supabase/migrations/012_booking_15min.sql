-- =============================================================================
-- TONEKA 会員ページからの予約：30分券は15分刻みで開始できる（2026-12-28 代表決定）
--
-- 使い方：011_booking_january.sql のあとに、SQL Editor へ貼って1回だけ実行してください。
-- 011 の request_booking を上書きします（営業日時・回数券チェックなど、ほかの決まりは同じ）。
--   * 60分券（90分枠）：開始は0分・30分のみ（これまで通り）
--   * 30分券（45分枠）：開始は15分刻み（0/15/30/45分）。前の45分枠の直後から選べる
-- 画面側の決まり（src/lib/member/booking.ts の startStepMinutes）も同じ内容です。
-- booking_busy は変更なしのため、このファイルには含めません。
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

  if extract(second from p_start) <> 0
     or (p_menu = 'session60' and extract(minute from p_start)::int not in (0, 30))
     or (p_menu = 'session30' and extract(minute from p_start)::int not in (0, 15, 30, 45)) then
    raise exception '開始時刻は、60分のセッションは0分・30分、30分のセッションは15分ごとに選んでください';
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

