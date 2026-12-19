'use client';

import { useCallback, useMemo, useState } from 'react';
import { api } from '@/lib/member/api';
import { formatDateJa, todayLocal } from '@/lib/member/dates';
import {
  BOOKING_MENUS, BOOKING_OPEN_FROM, HORIZON_DAYS, addDays, availableStarts, jstNow, openDates, slotStates, toHM, toMinutes,
  type Booking, type BookingMenu, type BookingStatus,
} from '@/lib/member/booking';
import { Button, Card, ConfirmButton, EmptyState, Field, Loading, Notice, inputClass, useAsync, useSubmit } from './ui';

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending: '承認待ち',
  confirmed: '確定',
  declined: 'お断り',
  cancelled: '取り消し',
};

/** 「1月5日（火）」 */
export const dateLabel = (d: string) => formatDateJa(d);
/** 「14:00〜15:30」 */
export const rangeLabel = (b: Pick<Booking, 'startTime' | 'endTime'>) => `${b.startTime}〜${b.endTime}`;

/** 会員の予約画面の中身：新しく申し込む／自分の予約 */
export function BookingPanel() {
  const load = useCallback(async () => {
    const t = jstNow().date;
    const [mine, busy] = await Promise.all([api.listMyBookings(), api.listBusy(t, addDays(t, HORIZON_DAYS))]);
    return { mine, busy };
  }, []);
  const { data, error, loading, reload } = useAsync(load);

  if (loading) return <Loading />;
  if (error || !data) return <Notice tone="error">{error ?? '読み込めませんでした。'}</Notice>;
  return (
    <>
      <NewBooking busy={data.busy} reload={reload} />
      <MyBookings list={data.mine} reload={reload} />
    </>
  );
}

function NewBooking({ busy, reload }: { busy: { date: string; start: string; end: string }[]; reload: () => void }) {
  const [menu, setMenu] = useState<BookingMenu>('session60');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [note, setNote] = useState('');
  const submit = useSubmit();
  const [sent, setSent] = useState<string | null>(null);

  const closed = useMemo(() => busy.filter((b) => b.start === '00:00' && b.end >= '23:59').map((b) => b.date), [busy]);
  const dates = useMemo(() => openDates(new Date(), closed), [closed]);
  const slots = useMemo(() => (date ? slotStates(date, menu, busy) : []), [date, menu, busy]);
  const slot = BOOKING_MENUS[menu].slotMinutes;
  const notYet = jstNow().date < BOOKING_OPEN_FROM;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await submit.run(async () => {
      await api.requestBooking({ date, startTime: start, menu, note });
    }, '申し込みを受け付けました');
    if (ok) {
      setSent(`${dateLabel(date)} ${start}〜${toHM(toMinutes(start) + slot)}`);
      setDate('');
      setStart('');
      setNote('');
      reload();
    }
  };

  return (
    <Card>
      <h2 className="mb-1 text-base">新しく予約する</h2>
      <p className="mb-4 text-xs leading-6 text-muted">
        メニューと日時を選んで、お申し込みください。<b>代表が承認すると、ご予約が確定します。</b>承認の結果は、このページでご確認いただけます。
      </p>
      {notYet ? <div className="mb-4"><Notice tone="warn">ご予約の受付は、2027年1月1日からです。</Notice></div> : null}
      {sent ? <div className="mb-4"><Notice tone="success">{sent} で申し込みました。承認をお待ちください。</Notice></div> : null}

      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <fieldset>
          <legend className="mb-2 text-[11px] tracking-wider text-muted">メニュー</legend>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(BOOKING_MENUS) as BookingMenu[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => { setMenu(k); setStart(''); }}
                aria-pressed={menu === k}
                className={`rounded-xl border px-3 py-3 text-left text-sm transition-colors ${menu === k ? 'border-brass bg-brass-soft/60' : 'border-line bg-surface'}`}
              >
                {BOOKING_MENUS[k].label}
                <span className="mt-0.5 block text-[11px] text-muted">{BOOKING_MENUS[k].slotMinutes}分の枠</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-5 text-muted">お着替えや、お部屋を整える時間を含めて、枠をお取りします。</p>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-[11px] tracking-wider text-muted">日付</legend>
          {dates.length === 0 ? (
            <EmptyState title="いま選べる日がありません" body="2027年1月から、ご予約を受け付けます。" />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {dates.map((d) => {
                const free = availableStarts(d, menu, busy).length;
                return (
                  <li key={d}>
                    <button
                      type="button"
                      disabled={free === 0}
                      onClick={() => { setDate(d); setStart(''); }}
                      aria-pressed={date === d}
                      className={`min-h-11 rounded-xl border px-3 text-xs transition-colors disabled:opacity-40 ${date === d ? 'border-brass bg-brass-soft/60' : 'border-line bg-surface'}`}
                    >
                      {dateLabel(d)}
                      {free === 0 ? <span className="block text-[10px] text-muted">満席</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-[11px] leading-5 text-muted">
            受付：火曜 14:00〜22:00／土・日曜 7:00〜22:00（水・月・木・金曜はお休みです）。開始の3時間前まで、{HORIZON_DAYS}日先までお選びいただけます。
          </p>
        </fieldset>

        {date ? (
          <fieldset>
            <legend className="mb-2 text-[11px] tracking-wider text-muted">{dateLabel(date)} の開始時間（時間割表）</legend>
            <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted" aria-hidden>
              <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border border-line bg-surface" />空き（押せます）</span>
              <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border border-[#d8a7a0] bg-[#f3ddd9]" />埋まっています</span>
              <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border border-line bg-sand" />開始3時間前を過ぎた時間</span>
            </div>
            {slots.length === 0 ? (
              <p className="text-xs text-muted">この日の空きはありません。</p>
            ) : (
              <ul className="grid grid-cols-4 gap-2">
                {slots.map(({ start: s, state }) => (
                  <li key={s}>
                    <button
                      type="button"
                      disabled={state !== 'free'}
                      onClick={() => setStart(s)}
                      aria-pressed={start === s}
                      aria-label={state === 'busy' ? `${s} 埋まっています` : state === 'past' ? `${s} 開始3時間前を過ぎています` : `${s} 空き`}
                      className={`tnum min-h-11 w-full rounded-xl border px-1 py-1.5 text-sm transition-colors ${
                        state === 'busy'
                          ? 'cursor-not-allowed border-[#d8a7a0] bg-[#f3ddd9] text-[#8a4a42]'
                          : state === 'past'
                            ? 'cursor-not-allowed border-line bg-sand text-muted'
                            : start === s
                              ? 'border-brass bg-brass-soft/60'
                              : 'border-line bg-surface'
                      }`}
                    >
                      {s}
                      {state === 'busy' ? <span className="block text-[10px] leading-4">埋まっています</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {slots.length > 0 && slots.every((s) => s.state !== 'free') ? <p className="mt-2 text-xs text-muted">この日の空きはありません。</p> : null}
            {start ? <p className="mt-2 text-xs text-ink">{dateLabel(date)} {start}〜{toHM(toMinutes(start) + slot)}（{slot}分の枠）</p> : null}
          </fieldset>
        ) : null}

        <Field label="ひとこと（任意）" htmlFor="b-note" hint="気になっていることなど、あればお書きください。">
          <textarea id="b-note" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </Field>

        {submit.error ? <Notice tone="error">{submit.error}</Notice> : null}
        <Button type="submit" disabled={submit.busy || !date || !start} className="w-full">
          {submit.busy ? '送信しています…' : 'この内容で申し込む'}
        </Button>
      </form>
    </Card>
  );
}

function MyBookings({ list, reload }: { list: Booking[]; reload: () => void }) {
  const today = todayLocal();
  const run = useSubmit();
  const [msg, setMsg] = useState('');
  const active = list.filter((b) => (b.status === 'pending' || b.status === 'confirmed') && b.date >= today);
  const past = list.filter((b) => !active.includes(b));

  return (
    <Card>
      <h2 className="mb-4 text-base">ご予約の状況</h2>
      {msg ? <div className="mb-3"><Notice tone="success">{msg}</Notice></div> : null}
      {run.error ? <div className="mb-3"><Notice tone="error">{run.error}</Notice></div> : null}
      {active.length === 0 ? (
        <EmptyState title="これからのご予約はありません" />
      ) : (
        <ul className="space-y-3">
          {[...active].sort((a, b) => (a.date + a.startTime < b.date + b.startTime ? -1 : 1)).map((b) => (
            <li key={b.id} className="rounded-xl border border-line p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm">{dateLabel(b.date)}　<span className="tnum">{rangeLabel(b)}</span></p>
                  <p className="mt-0.5 text-[11px] text-muted">{BOOKING_MENUS[b.menu].label}（{BOOKING_MENUS[b.menu].slotMinutes}分の枠）</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] ${b.status === 'confirmed' ? 'bg-brass-soft text-ink' : 'bg-sand text-muted'}`}>{STATUS_LABELS[b.status]}</span>
              </div>
              {b.adminNote ? <p className="mt-2 text-xs leading-6 whitespace-pre-wrap text-muted"><span className="mr-1 text-brass">TONEKA より</span>{b.adminNote}</p> : null}
              <div className="mt-2">
                <ConfirmButton
                  label="取り消す"
                  confirmLabel={b.status === 'confirmed' && b.date <= jstNow().date ? '当日のため、回数券1回分をご利用の扱いです。取り消す' : '本当に取り消す'}
                  onConfirm={async () => {
                    setMsg('');
                    const ok = await run.run(async () => {
                      const late = await api.cancelMyBooking(b.id);
                      setMsg(late ? '取り消しました。当日のキャンセルのため、回数券1回分をご利用の扱いとなります。' : '取り消しました。回数券の回数は減りません。');
                    }, '');
                    if (ok) reload();
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-[11px] leading-5 text-muted">
        前日の23:59までのお取り消しは、回数券の回数は減りません。当日のお取り消しと、ご連絡のないご欠席は、回数券1回分をご利用の扱いとなります。
      </p>
      {past.length > 0 ? (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs text-muted">過去・取り消しのご予約（{past.length}件）</summary>
          <ul className="mt-3 space-y-2">
            {past.map((b) => (
              <li key={b.id} className="flex items-baseline justify-between gap-3 text-xs text-muted">
                <span>{dateLabel(b.date)} <span className="tnum">{rangeLabel(b)}</span></span>
                <span>{STATUS_LABELS[b.status]}{b.lateCancel ? '（当日）' : ''}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

