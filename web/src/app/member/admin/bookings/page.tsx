'use client';

import { useCallback, useState } from 'react';
import { api } from '@/lib/member/api';
import { todayLocal } from '@/lib/member/dates';
import { BOOKING_MENUS, type AdminBooking } from '@/lib/member/booking';
import { AdminGate, BackLink } from '@/components/member/AdminGate';
import { STATUS_LABELS, dateLabel, rangeLabel } from '@/components/member/BookingPanel';
import { Button, Card, ConfirmButton, EmptyState, Field, Loading, Notice, PageTitle, inputClass, useAsync, useSubmit } from '@/components/member/ui';

/** ご予約（施術者だけ）：申し込みの承認・お断り、確定した予約、休みの日 */
export default function AdminBookingsPage() {
  return (
    <AdminGate>
      <Content />
    </AdminGate>
  );
}

function Content() {
  const load = useCallback(async () => {
    const [bookings, closures] = await Promise.all([api.adminListBookings(), api.adminListClosures()]);
    return { bookings, closures };
  }, []);
  const { data, error, loading, reload } = useAsync(load);

  return (
    <div className="space-y-6">
      <BackLink href="/member/admin">施術者メニュー</BackLink>
      <PageTitle eyebrow="For practitioner" title="ご予約" lead="会員からの申し込みを承認すると、ご予約が確定します。承認待ちの枠も、ほかの方は選べません。" />
      {loading ? <Loading /> : error || !data ? <Notice tone="error">{error ?? '読み込めませんでした。'}</Notice> : <Lists bookings={data.bookings} closures={data.closures} reload={reload} />}
    </div>
  );
}

function Lists({ bookings, closures, reload }: { bookings: AdminBooking[]; closures: { date: string; reason: string }[]; reload: () => void }) {
  const today = todayLocal();
  const pending = bookings.filter((b) => b.status === 'pending' && b.date >= today);
  const upcoming = bookings.filter((b) => b.status === 'confirmed' && b.date >= today);
  const rest = bookings.filter((b) => !pending.includes(b) && !upcoming.includes(b)).reverse();

  return (
    <>
      <Card>
        <h2 className="mb-4 text-base">承認待ち（{pending.length}件）</h2>
        {pending.length === 0 ? <EmptyState title="承認待ちの申し込みはありません" /> : <ul className="space-y-3">{pending.map((b) => <Pending key={b.id} b={b} reload={reload} />)}</ul>}
      </Card>

      <Card>
        <h2 className="mb-4 text-base">確定したご予約（{upcoming.length}件）</h2>
        {upcoming.length === 0 ? (
          <EmptyState title="確定したご予約はありません" />
        ) : (
          <ul className="space-y-3">
            {upcoming.map((b) => (
              <li key={b.id} className="rounded-xl border border-line p-3.5">
                <Row b={b} />
                <div className="mt-2">
                  <ConfirmButton label="取り消す（代表の都合）" confirmLabel="本当に取り消す" onConfirm={async () => { await api.adminCancelBooking(b.id, ''); reload(); }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Closures closures={closures} reload={reload} />

      {rest.length > 0 ? (
        <Card>
          <details>
            <summary className="cursor-pointer text-sm">過去・お断り・取り消し（{rest.length}件）</summary>
            <ul className="mt-3 space-y-2">
              {rest.map((b) => (
                <li key={b.id} className="text-xs leading-6 text-muted">
                  {dateLabel(b.date)} {rangeLabel(b)}　{b.memberName}　{STATUS_LABELS[b.status]}
                  {b.lateCancel ? '（当日のキャンセル：回数券1回分。カルテに「キャンセル（当日）」を記録してください）' : ''}
                </li>
              ))}
            </ul>
          </details>
        </Card>
      ) : null}
    </>
  );
}

function Row({ b }: { b: AdminBooking }) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm">{dateLabel(b.date)}　<span className="tnum">{rangeLabel(b)}</span></p>
        <span className="shrink-0 rounded-full bg-sand px-2.5 py-1 text-[11px] text-muted">{STATUS_LABELS[b.status]}</span>
      </div>
      <p className="mt-0.5 text-xs text-muted">{b.memberName}　{BOOKING_MENUS[b.menu].label}（{BOOKING_MENUS[b.menu].slotMinutes}分の枠）</p>
      {b.note ? <p className="mt-1.5 text-xs leading-6 whitespace-pre-wrap text-muted"><span className="mr-1 text-brass">ひとこと</span>{b.note}</p> : null}
    </>
  );
}

function Pending({ b, reload }: { b: AdminBooking; reload: () => void }) {
  const [adminNote, setAdminNote] = useState('');
  const run = useSubmit();
  const decide = async (approve: boolean) => {
    const ok = await run.run(() => api.adminDecideBooking(b.id, approve, adminNote), approve ? '承認しました' : 'お断りしました');
    if (ok) reload();
  };
  return (
    <li className="rounded-xl border border-line p-3.5">
      <Row b={b} />
      <div className="mt-3">
        <Field label="お客様へのひとこと（任意・お客様に表示）" htmlFor={`an-${b.id}`}>
          <input id={`an-${b.id}`} value={adminNote} maxLength={200} onChange={(e) => setAdminNote(e.target.value)} className={inputClass} placeholder="例：お待ちしています" />
        </Field>
      </div>
      {run.error ? <div className="mt-2"><Notice tone="error">{run.error}</Notice></div> : null}
      <div className="mt-3 flex gap-2">
        <Button disabled={run.busy} onClick={() => decide(true)} className="flex-1">承認する</Button>
        <ConfirmButton label="お断りする" confirmLabel="お断りする（確認）" variant="outline" onConfirm={() => decide(false)} />
      </div>
    </li>
  );
}

function Closures({ closures, reload }: { closures: { date: string; reason: string }[]; reload: () => void }) {
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const run = useSubmit();
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run.run(() => api.adminAddClosure(date, reason), '休みの日を追加しました');
    if (ok) { setDate(''); setReason(''); reload(); }
  };
  return (
    <Card>
      <h2 className="mb-1 text-base">休みの日</h2>
      <p className="mb-4 text-[11px] leading-5 text-muted">受付日（火・土・日）のうち、臨時でお休みにする日です。その日は、会員は予約できません（すでに入っている予約は、そのまま残ります）。</p>
      <ul className="mb-4 space-y-2">
        {closures.length === 0 ? <li className="text-xs text-muted">設定している休みの日はありません。</li> : null}
        {closures.map((c) => (
          <li key={c.date} className="flex items-center justify-between gap-3 text-sm">
            <span>{dateLabel(c.date)}{c.reason ? <span className="ml-2 text-xs text-muted">{c.reason}</span> : null}</span>
            <ConfirmButton label="外す" confirmLabel="休みを外す" onConfirm={async () => { await api.adminRemoveClosure(c.date); reload(); }} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="space-y-3" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <Field label="日付" htmlFor="cl-date"><input id="cl-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} /></Field>
          <Field label="理由（任意）" htmlFor="cl-reason"><input id="cl-reason" value={reason} maxLength={100} onChange={(e) => setReason(e.target.value)} className={inputClass} /></Field>
        </div>
        {run.error ? <Notice tone="error">{run.error}</Notice> : null}
        <Button type="submit" variant="outline" disabled={run.busy || !date} className="w-full">休みの日に追加</Button>
      </form>
    </Card>
  );
}
