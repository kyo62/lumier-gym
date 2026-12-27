'use client';

import { useCallback, useState } from 'react';
import { api } from '@/lib/member/api';
import { formatDateJa, todayLocal } from '@/lib/member/dates';
import {
  BOOKING_MENUS, BOOKING_OPEN_FROM, HORIZON_DAYS, addDays, jstNow, menuTicketState, ticketProblem, toHM, toMinutes,
  type Booking, type BookingMenu, type BookingStatus, type TicketLike,
} from '@/lib/member/booking';
import { BookingCalendar, type CalendarSelection } from './BookingCalendar';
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
    const [mine, busy, status, me] = await Promise.all([
      api.listMyBookings(), api.listBusy(t, addDays(t, HORIZON_DAYS)), api.getMyStatus(), api.getMe(),
    ]);
    return { mine, busy, tickets: status?.tickets ?? [], isAdmin: me?.isAdmin ?? false };
  }, []);
  const { data, error, loading, reload } = useAsync(load);

  if (loading) return <Loading />;
  if (error || !data) return <Notice tone="error">{error ?? '読み込めませんでした。'}</Notice>;
  return (
    <>
      <NewBooking busy={data.busy} mine={data.mine} tickets={data.tickets} isAdmin={data.isAdmin} reload={reload} />
      <MyBookings list={data.mine} reload={reload} />
    </>
  );
}

const LINE_URL = 'https://lin.ee/rVyfqRH';

function NewBooking({ busy, mine, tickets, isAdmin, reload }: {
  busy: { date: string; start: string; end: string }[];
  mine: Booking[];
  tickets: TicketLike[];
  isAdmin: boolean;
  reload: () => void;
}) {
  const today = jstNow().date;
  const states = {
    session60: menuTicketState(tickets, 'session60', mine, today),
    session30: menuTicketState(tickets, 'session30', mine, today),
  };
  const defaultMenu: BookingMenu = states.session60.canBook || !states.session30.hasTicket ? 'session60' : 'session30';
  const [menu, setMenu] = useState<BookingMenu>(defaultMenu);
  const [selection, setSelection] = useState<CalendarSelection>(null);
  const [note, setNote] = useState('');
  const submit = useSubmit();
  const [sent, setSent] = useState<{ date: string; range: string; menu: BookingMenu } | null>(null);

  const slot = BOOKING_MENUS[menu].slotMinutes;
  const notYet = jstNow().date < BOOKING_OPEN_FROM;
  // 施術者（代表）は券チェック免除（テスト予約のため。DB側 008 と同じ）
  const hasAnyTicket = states.session60.hasTicket || states.session30.hasTicket;
  const blockedReason = isAdmin
    ? null
    : selection
      ? ticketProblem(tickets, menu, selection.date, mine, today)
      : states[menu].reason;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selection) return;
    const { date, start } = selection;
    const ok = await submit.run(async () => {
      await api.requestBooking({ date, startTime: start, menu, note });
    }, '申し込みを受け付けました');
    if (ok) {
      setSent({ date, range: `${start}〜${toHM(toMinutes(start) + slot)}`, menu });
      setSelection(null);
      setNote('');
      reload();
    }
  };

  if (sent) {
    return (
      <Card className="text-center">
        <h2 className="mb-3 text-base">お申し込みを受け付けました</h2>
        <p className="tnum text-lg font-bold">{dateLabel(sent.date)}　{sent.range}</p>
        <p className="mt-1 text-sm text-muted">{BOOKING_MENUS[sent.menu].label}（{BOOKING_MENUS[sent.menu].slotMinutes}分の枠）</p>
        <p className="mx-auto mt-4 max-w-sm text-sm leading-7 text-muted">
          代表が承認すると、ご予約が確定します。確定のご連絡は、公式LINEからお送りします。
          承認の状況は、下の「ご予約の状況」でもご確認いただけます。
        </p>
        <div className="mt-6">
          <Button type="button" onClick={() => setSent(null)}>別の日時を予約する</Button>
        </div>
      </Card>
    );
  }

  if (!isAdmin && !hasAnyTicket) {
    return (
      <Card>
        <h2 className="mb-1 text-base">新しく予約する</h2>
        <p className="text-sm leading-7 text-muted">
          ご予約は回数券をお持ちの方がご利用いただけます。
          体験のご希望や、回数券についてのご相談は、公式LINEからお気軽にどうぞ。
        </p>
        <div className="mt-5">
          <a
            href={LINE_URL}
            target="_blank"
            rel="noreferrer"
            className="block rounded-[10px] bg-brass px-4 py-3.5 text-center text-base font-bold text-white"
          >
            公式LINEで相談する
          </a>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <h2 className="mb-1 text-base">新しく予約する</h2>
      <p className="mb-4 text-xs leading-6 text-muted">
        メニューと日時を選んで、お申し込みください。<b>代表が承認すると、ご予約が確定します。</b>確定のご連絡は公式LINEからお送りします。
      </p>
      {notYet ? <div className="mb-4"><Notice tone="warn">ご予約の受付は、2026年12月27日からです。カレンダーで空き状況をご覧いただけます。</Notice></div> : null}

      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <fieldset>
          <legend className="mb-2 text-[11px] tracking-wider text-muted">メニュー</legend>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(BOOKING_MENUS) as BookingMenu[]).map((k) => {
              const st = states[k];
              const selectable = isAdmin || st.hasTicket;
              return (
                <button
                  key={k}
                  type="button"
                  disabled={!selectable}
                  onClick={() => { setMenu(k); setSelection(null); }}
                  aria-pressed={menu === k}
                  className={`rounded-xl border px-3 py-3 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${menu === k ? 'border-brass bg-brass-soft/60' : 'border-line bg-surface'}`}
                >
                  {BOOKING_MENUS[k].label}
                  <span className="mt-0.5 block text-[11px] text-muted">
                    {BOOKING_MENUS[k].slotMinutes}分の枠
                    {isAdmin
                      ? ''
                      : st.hasTicket
                        ? `／回数券の残り ${st.remain}回${st.booked > 0 ? `（先のご予約 ${st.booked}件）` : ''}`
                        : `／${BOOKING_MENUS[k].minutes}分の回数券が必要です`}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-5 text-muted">お着替えや、お部屋を整える時間を含めて、枠をお取りします。</p>
        </fieldset>

        <Field label="ひとこと（任意）" htmlFor="b-note" hint="気になっていることなど、あればお書きください。">
          <textarea id="b-note" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </Field>

        {/* min-w-0: fieldset既定の最小幅でカレンダー(576px)がページ全体を横に広げるのを防ぐ */}
        <fieldset className="min-w-0">
          <legend className="mb-2 text-[11px] tracking-wider text-muted">日時（カレンダー）</legend>
          <BookingCalendar menu={menu} busy={busy} selection={selection} onSelect={setSelection} blockedReason={blockedReason} />
          <p className="mt-2 text-[11px] leading-5 text-muted">
            受付：火曜 14:00〜22:00／土・日曜 7:00〜22:00（月・水・木・金曜はお休みです）。開始の3時間前まで、{HORIZON_DAYS}日先までお選びいただけます。
          </p>
        </fieldset>

        {submit.error ? <Notice tone="error">{submit.error}</Notice> : null}
        {submit.busy ? <p className="text-center text-xs text-muted">送信しています…</p> : null}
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

