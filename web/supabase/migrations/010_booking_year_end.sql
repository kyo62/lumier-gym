-- =============================================================================
-- TONEKA 会員ページからの予約：年末年始の特別営業日時（2026-12-27 代表決定）
--
-- 使い方：009_stamp_card.sql のあとに、SQL Editor へ貼って1回だけ実行してください。
-- 008 の request_booking を上書きします（回数券チェックなど、ほかの決まりは同じ）。
--   * 受付開始を 2027-01-01 から 2026-12-27 に変更
--   * 年末年始は特別営業日時が曜日ルールより優先：
--     12/27(日) 14:00〜21:00／12/28(月) 休み／12/29(火) 7:00〜17:00／
--     12/30(水) 13:00〜17:00／12/31(木) 休み／1/1(金) 休み／
--     1/2(土) 12:00〜22:00／1/3(日) 7:00〜22:00
-- 画面側の決まり（src/lib/member/booking.ts の SPECIAL_HOURS）も同じ内容です。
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
