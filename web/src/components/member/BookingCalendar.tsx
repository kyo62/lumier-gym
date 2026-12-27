'use client';

import { useMemo, useRef, useState } from 'react';
import { daysBetween, parseDateString } from '@/lib/member/dates';
import {
  BOOKING_MENUS, BOOKING_OPEN_FROM, HORIZON_DAYS, SLOT_STEP_MINUTES, addDays, hoursFor, jstNow, slotStates, toHM, toMinutes,
  type BookingMenu, type BusySlot,
} from '@/lib/member/booking';

/**
 * カレンダー型の予約UI（見本 ~/workspace/toneka/booking-calendar-sample の実装版）。
 * 週表示（日付・曜日が列、左に時間軸）、赤い枠＝受付時間、黄色＝予約済み。
 * 操作：通常スワイプはスクロール／ダブルタップ＆スライドで枠選択／開始・終了の2タップ／
 * 長押しなぞり／「見る・選ぶ」切替／トリプルタップで選択クリア。
 *
 * 選択できるのは「開始時刻」だけ。枠の長さはメニューで決まる（60分=90分枠、30分=45分枠）ため、
 * なぞった範囲の先頭を開始時刻とし、選択枠はその長さで表示する（DB側ルールと一致）。
 */

const DAY_START = 7 * 60;
const DAY_END = 22 * 60;
const ROWS = (DAY_END - DAY_START) / SLOT_STEP_MINUTES; // 30
const ROW_H = 28;
const DOW = ['日', '月', '火', '水', '木', '金', '土'];
const LONG_PRESS_MS = 300;
const MOVE_CANCEL_PX = 12;
const TAP_GAP_MS = 450;
const TAP_DIST_PX = 48;
const DOUBLE_TAP_MS = 350;

export type CalendarSelection = { date: string; start: string } | null;

type CellRef = { col: number; row: number };

function mondayOf(date: string): string {
  const dow = parseDateString(date).getDay();
  return addDays(date, -((dow + 6) % 7));
}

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
  const baseMonday = useMemo(() => mondayOf(today), [today]);
  const initialOffset = useMemo(() => {
    if (today >= BOOKING_OPEN_FROM) return 0;
    return Math.max(0, Math.round(daysBetween(baseMonday, mondayOf(BOOKING_OPEN_FROM)) / 7));
  }, [today, baseMonday]);
  const maxOffset = Math.ceil(HORIZON_DAYS / 7) + 1;
  const [weekOffset, setWeekOffset] = useState(initialOffset);
  const [mode, setMode] = useState<'view' | 'select'>('view');
  const [tapAnchor, setTapAnchor] = useState<(CellRef & { date: string }) | null>(null);
  const [pressing, setPressing] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);

  const monday = addDays(baseMonday, weekOffset * 7);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);
  const slot = BOOKING_MENUS[menu].slotMinutes;
  const closedDates = useMemo(
    () => new Set(busy.filter((b) => b.start === '00:00' && b.end >= '23:59').map((b) => b.date)),
    [busy],
  );

  const drag = useRef<{ col: number; anchorRow: number; moved: boolean } | null>(null);
  const press = useRef<{ id: number; col: number; row: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const down = useRef<{ id: number; col: number; row: number; x: number; y: number; time: number } | null>(null);
  const lastTapUp = useRef<{ time: number; x: number; y: number } | null>(null);
  const tapHistory = useRef<{ time: number; x: number; y: number }[]>([]);
  const potential = useRef<{ id: number; col: number; row: number; x: number; y: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const cellKey = (col: number, row: number) => `${col}-${row}`;
  const rowToMinutes = (row: number) => DAY_START + row * SLOT_STEP_MINUTES;

  const applyRange = (col: number, r1: number, r2: number) => {
    const startMin = rowToMinutes(Math.min(r1, r2));
    onSelect({ date: days[col], start: toHM(startMin) });
  };

  const clearSelection = () => {
    setTapAnchor(null);
    tapHistory.current = [];
    lastTapUp.current = null;
    potential.current = null;
    cancelPress();
    endDrag();
    onSelect(null);
  };

  const cancelPress = () => {
    if (press.current) {
      clearTimeout(press.current.timer);
      press.current = null;
    }
    setPressing(null);
  };
  const endDrag = () => {
    drag.current = null;
    setSelecting(false);
  };
  const startDrag = (col: number, row: number) => {
    setTapAnchor(null);
    drag.current = { col, anchorRow: row, moved: false };
    setSelecting(true);
    applyRange(col, row, row);
  };

  const cellFromEvent = (e: React.PointerEvent): CellRef | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const cell = el?.closest?.('[data-col]') as HTMLElement | null;
    if (!cell || cell.dataset.row === undefined) return null;
    return { col: Number(cell.dataset.col), row: Number(cell.dataset.row) };
  };

  const handleTap = (col: number, row: number) => {
    if (tapAnchor && tapAnchor.col === col && tapAnchor.date === days[col]) {
      const a = tapAnchor;
      setTapAnchor(null);
      applyRange(col, a.row, row);
    } else {
      setTapAnchor({ col, row, date: days[col] });
      applyRange(col, row, row);
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const cell = cellFromEvent(e);
    if (!cell) return;
    if (drag.current || press.current || potential.current) {
      // 2本目の指：選択・長押し判定をやめてスクロールに任せる
      cancelPress();
      endDrag();
      potential.current = null;
      lastTapUp.current = null;
      down.current = null;
      return;
    }
    down.current = { id: e.pointerId, col: cell.col, row: cell.row, x: e.clientX, y: e.clientY, time: Date.now() };
    if (mode === 'select') {
      e.preventDefault();
      startDrag(cell.col, cell.row);
      return;
    }
    if (
      lastTapUp.current &&
      Date.now() - lastTapUp.current.time <= DOUBLE_TAP_MS &&
      Math.hypot(e.clientX - lastTapUp.current.x, e.clientY - lastTapUp.current.y) <= TAP_DIST_PX
    ) {
      potential.current = { id: e.pointerId, col: cell.col, row: cell.row, x: e.clientX, y: e.clientY };
    }
    setPressing(cellKey(cell.col, cell.row));
    press.current = {
      id: e.pointerId, col: cell.col, row: cell.row, x: e.clientX, y: e.clientY,
      timer: setTimeout(() => {
        const p = press.current;
        press.current = null;
        setPressing(null);
        if (!p) return;
        navigator.vibrate?.(30);
        startDrag(p.col, p.row);
      }, LONG_PRESS_MS),
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (potential.current && e.pointerId === potential.current.id && !drag.current &&
        Math.hypot(e.clientX - potential.current.x, e.clientY - potential.current.y) > MOVE_CANCEL_PX) {
      if (Math.abs(e.clientX - potential.current.x) > Math.abs(e.clientY - potential.current.y)) {
        cancelPress();
        potential.current = null;
        lastTapUp.current = null;
        return;
      }
      const p = potential.current;
      cancelPress();
      navigator.vibrate?.(30);
      startDrag(p.col, p.row);
      const started = drag.current as { moved: boolean } | null;
      if (started) started.moved = true;
      lastTapUp.current = null;
      const c = cellFromEvent(e);
      if (c && c.col === p.col) applyRange(p.col, p.row, c.row);
      return;
    }
    if (press.current && e.pointerId === press.current.id) {
      if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > MOVE_CANCEL_PX) cancelPress();
      return;
    }
    if (!drag.current) return;
    e.preventDefault();
    if (down.current && e.pointerId === down.current.id &&
        Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) > MOVE_CANCEL_PX) {
      drag.current.moved = true;
    }
    const cell = cellFromEvent(e);
    if (!cell || cell.col !== drag.current.col) return;
    if (cell.row !== drag.current.anchorRow) drag.current.moved = true;
    applyRange(drag.current.col, drag.current.anchorRow, cell.row);
  };

  const registerTap = (x: number, y: number): boolean => {
    const now = Date.now();
    const last = tapHistory.current[tapHistory.current.length - 1];
    if (!last || now - last.time > TAP_GAP_MS || Math.hypot(x - last.x, y - last.y) > TAP_DIST_PX) {
      tapHistory.current = [{ time: now, x, y }];
      return false;
    }
    tapHistory.current.push({ time: now, x, y });
    return tapHistory.current.length >= 3;
  };

  const onPointerUp = (e: React.PointerEvent) => {
    cancelPress();
    const wasDrag = !!drag.current;
    const dragMoved = !!(drag.current && drag.current.moved);
    endDrag();
    potential.current = null;
    if (dragMoved) {
      lastTapUp.current = null;
      tapHistory.current = [];
    } else if (down.current && e.pointerId === down.current.id &&
        Date.now() - down.current.time < LONG_PRESS_MS &&
        Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) <= MOVE_CANCEL_PX) {
      if (registerTap(e.clientX, e.clientY)) {
        clearSelection();
        navigator.vibrate?.(30);
      } else {
        if (!wasDrag) handleTap(down.current.col, down.current.row);
        lastTapUp.current = { time: Date.now(), x: e.clientX, y: e.clientY };
      }
    } else {
      lastTapUp.current = null;
    }
    down.current = null;
  };

  const onPointerCancel = () => {
    cancelPress();
    endDrag();
    potential.current = null;
    lastTapUp.current = null;
    down.current = null;
  };

  // 選択の妥当性（既存ルールで判定）
  const selState = useMemo(() => {
    if (!selection) return null;
    if (tapAnchor) return { ok: false, pending: true, warn: '' };
    if (selection.date < BOOKING_OPEN_FROM) return { ok: false, pending: false, warn: 'ご予約の受付は、2026年12月27日からです。' };
    if (!hoursFor(selection.date) || closedDates.has(selection.date)) return { ok: false, pending: false, warn: 'この日はお休みです。受付のある日から選んでください。' };
    const found = slotStates(selection.date, menu, busy).find((s) => s.start === selection.start);
    if (!found) return { ok: false, pending: false, warn: `その開始時刻では${slot}分の枠が受付時間に収まりません。もう少し早い時間を選んでください。` };
    if (found.state === 'busy') return { ok: false, pending: false, warn: '予約済みの時間と重なっています。別の時間を選んでください。' };
    if (found.state === 'past') return { ok: false, pending: false, warn: '開始の3時間前を過ぎています。別の時間を選ぶか、LINEでご相談ください。' };
    return { ok: true, pending: false, warn: '' };
  }, [selection, tapAnchor, menu, busy, closedDates, slot]);

  const selCol = selection ? days.indexOf(selection.date) : -1;
  const selStartMin = selection ? toMinutes(selection.start) : 0;

  return (
    // 下部に常時表示の選択バー（fixed）の高さ分の余白を確保し、説明文が隠れないようにする
    <div className="min-w-0 max-w-full pb-56">
      <div className="mb-2 flex items-stretch justify-center" role="group" aria-label="週の移動">
        <button type="button" disabled={weekOffset <= 0} onClick={() => { setWeekOffset((w) => Math.max(0, w - 1)); setTapAnchor(null); }}
          className="rounded-l-xl border border-line bg-surface px-4 py-2 text-sm text-ink disabled:opacity-40" aria-label="前の週">＜</button>
        <button type="button" onClick={() => { setWeekOffset(initialOffset); setTapAnchor(null); scrollRef.current?.scrollTo({ left: 0 }); }}
          className="min-w-24 border-y border-line bg-surface px-4 py-2 text-sm font-bold text-ink">今日</button>
        <button type="button" disabled={weekOffset >= maxOffset} onClick={() => { setWeekOffset((w) => Math.min(maxOffset, w + 1)); setTapAnchor(null); }}
          className="rounded-r-xl border border-line bg-surface px-4 py-2 text-sm text-ink disabled:opacity-40" aria-label="次の週">＞</button>
      </div>

      <div className="mb-2 flex justify-center" role="group" aria-label="モード切替">
        {([['view', '見る'], ['select', '選ぶ']] as const).map(([m, label], i) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
            className={`border border-[#234237] px-6 py-2 text-sm font-bold ${i === 0 ? 'rounded-l-full' : 'rounded-r-full border-l-0'} ${mode === m ? 'bg-[#234237] text-white' : 'bg-surface text-[#234237]'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="mb-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-muted" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-5 rounded-sm border-2 border-[#d9534f] bg-surface" />赤い枠＝予約できる時間</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-5 rounded-sm border border-[#e8b93e] bg-[#ffe08a]" />黄色＝予約済み</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-5 rounded-sm border border-line bg-sand" />お休み・受付外</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-5 rounded-sm bg-[#234237]" />選択中（{slot}分の枠）</span>
      </div>

      <div ref={scrollRef} className="max-h-[68vh] min-w-0 max-w-full overflow-auto rounded-xl border border-line bg-surface shadow-sm">
        <div
          className={`grid ${selecting ? 'outline-2 -outline-offset-2 outline-brass' : ''}`}
          style={{ gridTemplateColumns: `44px repeat(7, minmax(76px, 1fr))`, minWidth: 44 + 7 * 76 }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onTouchMove={(e) => { if (drag.current || potential.current) e.preventDefault(); }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="sticky top-0 left-0 z-30 flex items-center justify-center bg-[#234237] py-2 text-sm text-white" aria-hidden>🕐</div>
          {days.map((d) => {
            const dow = parseDateString(d).getDay();
            const off = !hoursFor(d) || closedDates.has(d);
            const [, m, dd] = d.split('-').map(Number);
            return (
              <div key={d} className={`sticky top-0 z-20 py-2 text-center text-sm leading-tight text-white ${off ? 'bg-[#9a958a]' : 'bg-[#234237]'}`}>
                {m}/{dd} <span className="text-[11px] opacity-85">{DOW[dow]}</span>
                {off ? <span className="block text-[11px] opacity-85">お休み</span> : null}
              </div>
            );
          })}

          <div className="sticky left-0 z-10 border-r border-line bg-surface">
            {Array.from({ length: ROWS }, (_, r) => {
              const t = rowToMinutes(r);
              return (
                <div key={r} style={{ height: ROW_H }} className={`tnum border-b pr-1.5 pt-0.5 text-right text-[11px] ${t % 60 === 0 ? 'border-line font-semibold text-ink' : 'border-[#f0ead9] text-muted'}`}>
                  {t % 60 === 0 ? toHM(t) : ''}
                </div>
              );
            })}
          </div>

          {days.map((d, col) => {
            const hours = hoursFor(d);
            const closed = closedDates.has(d);
            const dayBusy = busy.filter((b) => b.date === d && !(b.start === '00:00' && b.end >= '23:59'));
            const pct = (min: number) => `${((min - DAY_START) / (DAY_END - DAY_START)) * 100}%`;
            const pctH = (from: number, to: number) => `${((to - from) / (DAY_END - DAY_START)) * 100}%`;
            return (
              <div key={d} className="relative border-r border-line last:border-r-0">
                {Array.from({ length: ROWS }, (_, r) => {
                  const t = rowToMinutes(r);
                  const open = !!hours && !closed && t >= hours.start && t < hours.end;
                  const inSel = col === selCol && t >= selStartMin && t < selStartMin + slot;
                  return (
                    <div
                      key={r}
                      data-col={col}
                      data-row={r}
                      role="button"
                      tabIndex={open ? 0 : -1}
                      aria-label={`${d} ${toHM(t)}${open ? '' : ' 受付外'}`}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleTap(col, r); } }}
                      style={{ height: ROW_H, touchAction: mode === 'select' ? 'none' : 'pan-x pan-y' }}
                      className={`select-none border-b [-webkit-touch-callout:none] ${t % 60 === 0 ? 'border-line' : 'border-[#f0ead9]'} ${
                        inSel ? 'bg-[#234237]' : open ? 'bg-surface' : 'bg-sand/70'
                      } ${pressing === cellKey(col, r) ? 'shadow-[inset_0_0_0_2px_var(--color-brass)]' : ''}`}
                    />
                  );
                })}
                {hours && !closed ? (
                  <>
                    <div aria-hidden className="pointer-events-none absolute right-[3px] left-[3px] z-[2] rounded-md border-[2.5px] border-[#d9534f]"
                      style={{ top: pct(hours.start), height: pctH(hours.start, hours.end) }} />
                    <div aria-hidden className="pointer-events-none absolute right-[5px] z-[3] rounded-sm bg-surface/85 px-1 py-px text-[10px] font-bold text-[#d9534f]"
                      style={{ top: `calc(${pct(hours.start)} + 3px)` }}>
                      受付 {toHM(hours.start)}〜{toHM(hours.end)}
                    </div>
                  </>
                ) : null}
                {dayBusy.map((b, i) => (
                  <div key={i} aria-hidden
                    className="pointer-events-none absolute right-[3px] left-[3px] z-[3] flex items-center justify-center rounded-md border-[1.5px] border-x-[5px] border-[#e8b93e] border-x-[#d9534f] bg-[#ffe08a] text-center text-[10px] font-bold text-[#7a5a12]"
                    style={{ top: pct(toMinutes(b.start)), height: pctH(toMinutes(b.start), toMinutes(b.end)) }}>
                    予約済み {b.start}〜{b.end}
                  </div>
                ))}
                {col === selCol ? (
                  <div aria-hidden className="pointer-events-none absolute right-[3px] left-[3px] z-[4] flex items-start justify-center rounded-md border-2 border-brass pt-1 text-[10px] font-bold text-white"
                    style={{ top: pct(selStartMin), height: pctH(selStartMin, selStartMin + slot) }}>
                    {toHM(selStartMin)}〜{toHM(selStartMin + slot)}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] leading-5 text-muted">
        {mode === 'select'
          ? '「選ぶ」モード：1本指でなぞるとそのまま時間を選択できます（スクロールは「見る」に戻してから）。'
          : '「見る」モード：1本指でそのままスクロールできます。枠の選択は、選びたい時間を2回タップして2回目は指を離さず上下にスライド（長押ししてなぞる、開始と終了を順にタップ、でも選べます）。'}
        選択を消すときは表を3回タップするか、下の「選択を消す」を押してください。
        枠の長さはメニューで決まります（60分＝90分の枠、30分＝45分の枠）。
      </p>

      {/* 時間を選んだときだけ表示：下部タブナビ（h-16＋safe-area）のすぐ上に fixed で固定。
          main（max-w-xl・px-5）と幅を揃える。form 内の DOM のままなので送信は壊れない */}
      {selection ? (
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20">
        <div className="mx-auto w-full max-w-xl px-5">
          <div className="pointer-events-auto rounded-xl bg-[#234237] px-4 py-3.5 text-center text-white shadow-lg">
        <div className="tnum text-lg font-bold">
          {selection
              ? `${Number(selection.date.split('-')[1])}/${Number(selection.date.split('-')[2])}（${DOW[parseDateString(selection.date).getDay()]}） ${selection.start}〜${toHM(selStartMin + slot)}`
              : '時間を選んでください'}
          </div>
          <div className={`mt-1 min-h-5 text-xs ${blockedReason || selState?.warn ? 'font-bold text-[#ffd9a8]' : 'opacity-90'}`} role={blockedReason || selState?.warn ? 'alert' : undefined}>
            {blockedReason
              ? blockedReason
              : !selection
              ? '火曜14:00〜22:00／土・日曜7:00〜22:00 が受付時間です'
              : tapAnchor
                ? `開始時刻を選びました。終了の目安をタップしてください（枠は${slot}分で固定です）。`
                : selState?.warn || `${BOOKING_MENUS[menu].label}・${slot}分の枠です。下のボタンでお申し込みください。`}
          </div>
          <button type="submit" disabled={!selState?.ok || !!blockedReason}
            className="mt-2.5 block w-full rounded-[10px] bg-brass px-4 py-3.5 text-base font-bold text-white disabled:bg-[#6d7a70] disabled:text-[#cfd6cf]">
            この時間で予約する
          </button>
              <button type="button" disabled={!selection} onClick={clearSelection}
                className="mx-auto mt-2 block rounded-full border border-white/55 px-5 py-1.5 text-[13px] text-white disabled:opacity-35">
              選択を消す
            </button>
          </div>
        </div>
      </div>
      ) : null}
    </div>
  );
}
