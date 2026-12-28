import { daysBetween, parseDateString, toDateString } from './dates.ts';

/**
 * 予約の決まり（代表の決定・2026-12-14、土日の開始は7:00に変更）。データベース側（supabase/migrations/005_booking.sql＋007_booking_weekend7.sql＋008_booking_ticket.sql＋010_booking_year_end.sql＋011_booking_january.sql＋012_booking_15min.sql）にも同じ決まりがあり、
 * こちらは画面で「空いている枠」を出すためのもの。どちらかを変えるときは、両方を直す。
 *
 * ・受付は 2026-12-27 から。火 14:00〜22:00／土・日 7:00〜22:00。水・月・木・金は休み
 * ・年末年始（2026-12-27〜2027-01-03）と2027年1月の特別営業日時は曜日ルールより優先する（下の SPECIAL_HOURS）
 * ・60分のセッションは90分枠、30分のセッションは45分枠。枠は22:00までに終わるものだけ
 * ・開始は60分券が0分・30分のみ、30分券が15分刻み（2026-12-28 代表決定）。開始の3時間前まで。60日先まで
 */

export type BookingMenu = 'session60' | 'session30';
export type BookingStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled';

export const BOOKING_MENUS: Record<BookingMenu, { label: string; minutes: number; slotMinutes: number }> = {
  session60: { label: '60分のセッション', minutes: 60, slotMinutes: 90 },
  session30: { label: '30分のセッション', minutes: 30, slotMinutes: 45 },
};

export const BOOKING_OPEN_FROM = '2026-12-27';
/** 開始時刻の刻み（分）。60分券は0分・30分のみ、30分券は15分刻み */
export const startStepMinutes = (menu: BookingMenu): number => (menu === 'session30' ? 15 : 30);
export const LEAD_MINUTES = 180;
export const HORIZON_DAYS = 60;
export const MAX_ACTIVE_BOOKINGS = 3;

/** 曜日（0=日）ごとの受付時間（分）。ない曜日は休み */
const WEEKLY: Record<number, { start: number; end: number }> = {
  0: { start: 7 * 60, end: 22 * 60 },
  2: { start: 14 * 60, end: 22 * 60 },
  6: { start: 7 * 60, end: 22 * 60 },
};

/** 年末年始・2027年1月の特別営業日時（2026-12-27 代表決定）。曜日ルールより優先。null はお休み */
const SPECIAL_HOURS: Record<string, { start: number; end: number } | null> = {
  '2026-12-27': { start: 14 * 60, end: 21 * 60 }, // 日
  '2026-12-28': null, // 月 お休み
  '2026-12-29': { start: 7 * 60, end: 17 * 60 }, // 火
  '2026-12-30': { start: 13 * 60, end: 17 * 60 }, // 水
  '2026-12-31': null, // 木 お休み
  '2027-01-01': null, // 金 お休み
  '2027-01-02': { start: 12 * 60, end: 22 * 60 }, // 土
  '2027-01-03': { start: 7 * 60, end: 22 * 60 }, // 日
  // 2027年1月（月・水・木・金は通常どおりお休み）
  '2027-01-05': { start: 14 * 60, end: 16 * 60 }, // 火 14:00〜16:00のみ
  '2027-01-09': { start: 7 * 60, end: 15 * 60 }, // 土
  '2027-01-16': { start: 7 * 60, end: 15 * 60 }, // 土
  '2027-01-23': null, // 土 お休み
  '2027-01-24': null, // 日 お休み
};

/** 既に予約が入っていて埋まっている時間（お客様名は含まない。2026-12-27 代表決定） */
const SPECIAL_BUSY: BusySlot[] = [
  { date: '2027-01-03', start: '11:00', end: '12:00' },
];

export const WEEKDAY_LABELS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

export type Booking = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  menu: BookingMenu;
  status: BookingStatus;
  /** 会員からのひとこと */
  note: string;
  /** 代表からのひとこと（会員に見える） */
  adminNote: string;
  /** 当日のキャンセル（回数を使う扱い） */
  lateCancel: boolean;
};
export type AdminBooking = Booking & { userId: string; memberName: string };
/** 埋まっている時間（誰の予約かは含まない） */
export type BusySlot = { date: string; start: string; end: string };
export type BookingRequestInput = { date: string; startTime: string; menu: BookingMenu; note: string };
export type Closure = { date: string; reason: string };

export const toMinutes = (hm: string): number => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + (m || 0);
};
export const toHM = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export function addDays(date: string, n: number): string {
  const d = parseDateString(date);
  d.setDate(d.getDate() + n);
  return toDateString(d);
}

/** 日本時間の、いまの日付と時刻（分）。端末のタイムゾーンに左右されない */
export function jstNow(now: Date = new Date()): { date: string; minutes: number } {
  const j = new Date(now.getTime() + 9 * 3600_000);
  const date = `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, '0')}-${String(j.getUTCDate()).padStart(2, '0')}`;
  return { date, minutes: j.getUTCHours() * 60 + j.getUTCMinutes() };
}

/** その日の受付時間（分）。休みの日は null */
export function hoursFor(date: string): { start: number; end: number } | null {
  if (date in SPECIAL_HOURS) return SPECIAL_HOURS[date];
  return WEEKLY[parseDateString(date).getDay()] ?? null;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && aEnd > bStart;

/** 時間割表の1マス。free=空き（押せる）／busy=埋まっている／past=開始3時間前を過ぎた */
export type SlotState = { start: string; state: 'free' | 'busy' | 'past' };

/**
 * その日の受付時間内の開始時刻（60分券は30分刻み・30分券は15分刻み）を全部、状態つきで返す。
 * 判定は availableStarts と同じ：枠（60分=90分／30分=45分）が埋まっている時間と重なれば busy、
 * 開始3時間前を過ぎていれば past（重なっていても past を優先＝もう過ぎた時間としてグレーにする）。
 * 休みの曜日・受付開始前・60日より先は空。
 */
export function slotStates(date: string, menu: BookingMenu, busy: BusySlot[], now: Date = new Date()): SlotState[] {
  const hours = hoursFor(date);
  if (!hours || date < BOOKING_OPEN_FROM) return [];
  const t = jstNow(now);
  if (daysBetween(t.date, date) > HORIZON_DAYS) return [];
  const slot = BOOKING_MENUS[menu].slotMinutes;
  const dayBusy = [...busy, ...SPECIAL_BUSY].filter((b) => b.date === date).map((b) => [toMinutes(b.start), toMinutes(b.end)] as const);
  const out: SlotState[] = [];
  for (let m = hours.start; m + slot <= hours.end; m += startStepMinutes(menu)) {
    const fromNow = daysBetween(t.date, date) * 1440 + m - t.minutes;
    const state = fromNow < LEAD_MINUTES ? 'past' : dayBusy.some(([s, e]) => overlaps(m, m + slot, s, e)) ? 'busy' : 'free';
    out.push({ start: toHM(m), state });
  }
  return out;
}

/** 申し込める開始時刻（HH:mm）の一覧。埋まっている時間・過ぎた時間・開始3時間前を過ぎた時間は除く */
export function availableStarts(date: string, menu: BookingMenu, busy: BusySlot[], now: Date = new Date()): string[] {
  return slotStates(date, menu, busy, now).filter((s) => s.state === 'free').map((s) => s.start);
}

/** 受付している日（今日から先の、受付時間のある日）。休みの日は含まない */
export function openDates(now: Date = new Date(), closed: string[] = []): string[] {
  const t = jstNow(now);
  const out: string[] = [];
  for (let i = 0; i <= HORIZON_DAYS; i++) {
    const d = addDays(t.date, i);
    if (d >= BOOKING_OPEN_FROM && hoursFor(d) && !closed.includes(d)) out.push(d);
  }
  return out;
}

/** 申し込みの内容を確かめる。問題がなければ null、あればお客様向けのメッセージ */
export function validateRequest(
  input: BookingRequestInput,
  busy: BusySlot[],
  activeCount: number,
  now: Date = new Date(),
): string | null {
  if (!BOOKING_MENUS[input.menu]) return 'メニューを選んでください。';
  if (input.date < BOOKING_OPEN_FROM) return 'ご予約の受付は、2026年12月27日からです。';
  if (!hoursFor(input.date)) return 'その日は、お休みです。';
  if (activeCount >= MAX_ACTIVE_BOOKINGS) return '先のご予約が3件あります。日程が過ぎてから、次のご予約をお取りください。';
  const dayBusy = [...busy, ...SPECIAL_BUSY].filter((b) => b.date === input.date);
  if (dayBusy.some((b) => b.start === '00:00' && b.end >= '23:59')) return 'その日は、お休みです。';
  if (!availableStarts(input.date, input.menu, busy, now).includes(input.startTime)) {
    const slot = BOOKING_MENUS[input.menu].slotMinutes;
    const m = toMinutes(input.startTime);
    const t = jstNow(now);
    if (daysBetween(t.date, input.date) * 1440 + m - t.minutes < LEAD_MINUTES) return '開始の3時間前を過ぎています。LINEでご相談ください。';
    if (dayBusy.some((b) => overlaps(m, m + slot, toMinutes(b.start), toMinutes(b.end)))) return 'その時間は、すでに埋まっています。';
    return 'その時間は、受付時間の外です。';
  }
  return null;
}

/** 前日23:59までのキャンセルか（それ以降は、回数券1回分を使う扱い） */
export function isLateCancel(bookingDate: string, now: Date = new Date()): boolean {
  return jstNow(now).date >= bookingDate;
}

/* ---- 回数券との紐づけ（2026-12-19 代表決定。DB側は 008_booking_ticket.sql） ----
 * ・30分券の人は30分枠のみ、60分券の人は60分枠のみ。回数券がない人は予約できない
 * ・券の期限は予約日まで有効なものだけ数える。残り回数を超える先の予約はできない
 */

export type TicketLike = { minutes: number; remain: number; expiresOn: string | null };

export type MenuTicketState = {
  /** その長さの、期限内・残りありの券の残り合計（今日時点） */
  remain: number;
  /** その長さの先の予約（承認待ち・確定）の件数 */
  booked: number;
  /** 券を持っているか（残り・期限内） */
  hasTicket: boolean;
  /** 新しく申し込めるか（残り > 先の予約件数） */
  canBook: boolean;
  /** 申し込めない理由（canBook のときは null） */
  reason: string | null;
};

const usableFor = (t: TicketLike, minutes: number, onDate: string) =>
  t.minutes === minutes && t.remain > 0 && (!t.expiresOn || t.expiresOn >= onDate);

export function menuTicketState(
  tickets: TicketLike[],
  menu: BookingMenu,
  bookings: Pick<Booking, 'menu' | 'status' | 'date'>[],
  today: string,
): MenuTicketState {
  const minutes = BOOKING_MENUS[menu].minutes;
  const remain = tickets.filter((t) => usableFor(t, minutes, today)).reduce((n, t) => n + t.remain, 0);
  const booked = bookings.filter(
    (b) => b.menu === menu && (b.status === 'pending' || b.status === 'confirmed') && b.date >= today,
  ).length;
  const hasTicket = remain > 0;
  const canBook = remain > booked;
  const reason = !hasTicket
    ? `${minutes}分の回数券をお持ちの方がご予約いただけます。`
    : !canBook
      ? `回数券の残り（${remain}回）分のご予約が入っています。日程が過ぎてから、次のご予約をお取りください。`
      : null;
  return { remain, booked, hasTicket, canBook, reason };
}

/** 予約日を指定した券チェック。問題がなければ null（DB側 008 と同じ判定） */
export function ticketProblem(
  tickets: TicketLike[],
  menu: BookingMenu,
  date: string,
  bookings: Pick<Booking, 'menu' | 'status' | 'date'>[],
  today: string,
): string | null {
  const minutes = BOOKING_MENUS[menu].minutes;
  const remain = tickets.filter((t) => usableFor(t, minutes, date)).reduce((n, t) => n + t.remain, 0);
  if (remain === 0) {
    return `このメニューの回数券がありません。ご予約は、${minutes}分の回数券をお持ちの方がご利用いただけます。体験のご希望は公式LINEからご相談ください。`;
  }
  const booked = bookings.filter(
    (b) => b.menu === menu && (b.status === 'pending' || b.status === 'confirmed') && b.date >= today,
  ).length;
  if (remain <= booked) {
    return `回数券の残り（${remain}回）分のご予約が入っています。日程が過ぎてから、次のご予約をお取りください。`;
  }
  return null;
}
