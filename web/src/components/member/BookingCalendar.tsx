'use client';

import { useMemo, useState } from 'react';
import { parseDateString } from '@/lib/member/dates';
import {
  BOOKING_MENUS, BOOKING_OPEN_FROM, HORIZON_DAYS, addDays, hoursFor, jstNow, slotStates, toHM, toMinutes,
  type BookingMenu, type BusySlot,
} from '@/lib/member/booking';

/**
 * 日付先行の予約UI（2026-12-28 代表決定。テスト版 toneka-booking-date-first-sample.html の本番実装）。
 * 月カレンダーで日付を選ぶ → その日の空き時間一覧 → 時間を選ぶ → 下部バーで申し込む。
 * 開始時刻は60分券が0分・30分のみ、30分券が15分刻み（booking.ts / DB 012 と一致）。
 * 枠の長さはメニューで決まる（60分=90分枠、30分=45分枠）。
 */

const DOW = ['日', '月', '火', '水', '木', '金', '土'];

export type CalendarSelection = { date: string; start: string } | null;

const monthKey = (date: string) => date.slice(0, 7); // YYYY-MM
const addMonths = (key: string, n: number): string => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function BookingCalendar({
  menu, busy, selection, onSelect, blockedReason = null,
}: {
  menu: BookingMenu;
  busy: BusySlot[];
  selection: CalendarSelection;
  onSelect: (sel: CalendarSelection) => void;
  /** 回数券の残り不足など、申し込めない理由。あるときは確定ボタンを無効にする */
  blockedReason?: string | null;
}) {
  const today = jstNow().date;
  const firstDate = today < BOOKING_OPEN_FROM ? BOOKING_OPEN_FROM : today;
  const lastDate = addDays(today, HORIZON_DAYS);
  const slot = BOOKING_MENUS[menu].slotMinutes;

  const closedDates = useMemo(
    () => new Set(busy.filter((b) => b.start === '00:00' && b.end >= '23:59').map((b) => b.date)),
    [busy],
  );
  const isOpenDay = (d: string) => d >= firstDate && d <= lastDate && !!hoursFor(d) && !closedDates.has(d);
  const freeCount = (d: string) => slotStates(d, menu, busy).filter((s) => s.state === 'free').length;

  // 最初に選んでおく日：今日以降で最初に空きのある受付日
  const initialDate = useMemo(() => {
    for (let i = 0; i <= HORIZON_DAYS; i++) {
      const d = addDays(firstDate, i);
      if (d > lastDate) break;
      if (isOpenDay(d) && freeCount(d) > 0) return d;
    }
    return firstDate;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, busy]);

  const [pickedDate, setPickedDate] = useState<string>(initialDate);
  const [month, setMonth] = useState<string>(monthKey(initialDate));
  // メニューや空き状況が変わって選択日が受付外になったら、最初の空き日に寄せる
  const date = isOpenDay(pickedDate) ? pickedDate : initialDate;
  const shownMonth = month >= monthKey(firstDate) && month <= monthKey(lastDate) ? month : monthKey(date);

  const [y, m] = shownMonth.split('-').map(Number);
  const firstDow = new Date(y, m - 1, 1).getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${shownMonth}-${String(i + 1).padStart(2, '0')}`),
  ];

  const times = slotStates(date, menu, busy);
  const selStartMin = selection ? toMinutes(selection.start) : 0;
  const selOk = !!selection && selection.date === date &&
    times.some((t) => t.start === selection.start && t.state === 'free');

  const pickDate = (d: string) => {
    setPickedDate(d);
    onSelect(null);
  };

  return (
    // 下部バー（fixed）の高さ分の余白を確保し、説明文が隠れないようにする
    <div className="min-w-0 max-w-full pb-44">
      <div className="mb-2 flex items-center justify-between" role="group" aria-label="月の移動">
        <button type="button" disabled={shownMonth <= monthKey(firstDate)}
          onClick={() => setMonth(addMonths(shownMonth, -1))}
          className="rounded-xl border border-line bg-surface px-4 py-2 text-sm text-ink disabled:opacity-40" aria-label="前の月">＜</button>
        <p className="text-sm font-bold">{y}年{m}月</p>
        <button type="button" disabled={shownMonth >= monthKey(lastDate)}
          onClick={() => setMonth(addMonths(shownMonth, 1))}
          className="rounded-xl border border-line bg-surface px-4 py-2 text-sm text-ink disabled:opacity-40" aria-label="次の月">＞</button>
      </div>

      <div className="grid grid-cols-7 gap-1" role="group" aria-label="日付を選ぶ">
        {DOW.map((w, i) => (
          <div key={w} className={`py-1 text-center text-[11px] ${i === 0 ? 'text-[#c0504d]' : i === 6 ? 'text-[#4d6dc0]' : 'text-muted'}`}>{w}</div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={`x${i}`} />;
          const open = isOpenDay(d);
          const free = open ? freeCount(d) : 0;
          const selectable = open && free > 0;
          const selected = d === date;
          return (
            <button key={d} type="button" disabled={!selectable} onClick={() => pickDate(d)}
              aria-pressed={selected}
              aria-label={`${Number(d.slice(5, 7))}月${Number(d.slice(8))}日${open ? (free > 0 ? ` 空き${free}枠` : ' 空きなし') : ' お休み'}`}
              className={`rounded-xl border py-2 text-center leading-tight transition-colors disabled:cursor-not-allowed ${
                selected
                  ? 'border-[#234237] bg-[#234237] text-white'
                  : selectable
                    ? 'border-line bg-surface text-ink'
                    : 'border-transparent bg-sand/60 text-muted opacity-55'
              }`}>
              <span className={`tnum block text-sm ${d === today && !selected ? 'font-bold text-brass' : ''}`}>{Number(d.slice(8))}</span>
              <span className="block text-[10px]" aria-hidden>
                {!open ? '休' : free === 0 ? '×' : free <= 3 ? '△' : '○'}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-center text-[11px] text-muted">○ 空きあり　△ 残りわずか　× 空きなし　休 お休み</p>

      <h3 className="mt-5 mb-2 text-sm font-bold">
        {Number(date.slice(5, 7))}月{Number(date.slice(8))}日（{DOW[parseDateString(date).getDay()]}）の空き時間
        <span className="ml-2 text-[11px] font-normal text-muted">
          {BOOKING_MENUS[menu].label}・{slot}分の枠
          {menu === 'session30' ? '・15分刻みで選べます' : ''}
        </span>
      </h3>
      {times.length === 0 ? (
        <p className="text-sm text-muted">この日は受付がありません。別の日を選んでください。</p>
      ) : (
        <div className="space-y-1.5" role="group" aria-label="時間を選ぶ">
          {[...new Set(times.map((t) => t.start.slice(0, 2)))].map((hh) => (
            <div key={hh} className="flex items-center gap-2">
              <span className="tnum w-10 shrink-0 text-right text-xs font-bold text-muted">{Number(hh)}時</span>
              <div className="flex flex-wrap gap-1.5">
                {times.filter((t) => t.start.startsWith(hh)).map((t) => {
                  const selected = selection?.date === date && selection.start === t.start;
                  return (
                    <button key={t.start} type="button" disabled={t.state !== 'free'}
                      onClick={() => onSelect({ date, start: t.start })}
                      aria-pressed={selected}
                      aria-label={`${t.start}開始${t.state === 'busy' ? ' 予約済み' : t.state === 'past' ? ' 受付終了' : ''}`}
                      className={`tnum rounded-full border px-3.5 py-2 text-sm transition-colors disabled:cursor-not-allowed ${
                        selected
                          ? 'border-[#234237] bg-[#234237] font-bold text-white'
                          : t.state === 'free'
                            ? 'border-brass bg-surface text-ink'
                            : 'border-line bg-sand/60 text-muted line-through opacity-60'
                      }`}>
                      {t.start}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-5 text-muted">
        打ち消し線の時間は、予約済みか、開始の3時間前を過ぎています。枠の長さはメニューで決まります（60分＝90分の枠、30分＝45分の枠）。
      </p>

      {/* 時間を選んだときだけ表示：下部タブナビ（h-16＋safe-area）のすぐ上に fixed で固定。
          main（max-w-xl・px-5）と幅を揃える。form 内の DOM のままなので送信は壊れない */}
      {selection ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20">
          <div className="mx-auto w-full max-w-xl px-5">
            <div className="pointer-events-auto rounded-xl bg-[#234237] px-4 py-3.5 text-center text-white shadow-lg">
              <div className="tnum text-lg font-bold">
                {Number(selection.date.split('-')[1])}/{Number(selection.date.split('-')[2])}（{DOW[parseDateString(selection.date).getDay()]}） {selection.start}〜{toHM(selStartMin + slot)}
              </div>
              <div className={`mt-1 min-h-5 text-xs ${blockedReason || !selOk ? 'font-bold text-[#ffd9a8]' : 'opacity-90'}`}
                role={blockedReason || !selOk ? 'alert' : undefined}>
                {blockedReason
                  ?? (selOk
                    ? `${BOOKING_MENUS[menu].label}・${slot}分の枠です。下のボタンでお申し込みください。`
                    : 'その時間は選べなくなりました。別の時間を選んでください。')}
              </div>
              <button type="submit" disabled={!selOk || !!blockedReason}
                className="mt-2.5 block w-full rounded-[10px] bg-brass px-4 py-3.5 text-base font-bold text-white disabled:bg-[#6d7a70] disabled:text-[#cfd6cf]">
                この時間で予約する
              </button>
              <button type="button" onClick={() => onSelect(null)}
                className="mx-auto mt-2 block rounded-full border border-white/55 px-5 py-1.5 text-[13px] text-white">
                選択を消す
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
