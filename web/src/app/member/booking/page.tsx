'use client';

import { CalendarCheck } from 'lucide-react';
import { booking } from '@/config/site';
import { BookingPanel } from '@/components/member/BookingPanel';
import { Card, PageTitle } from '@/components/member/ui';
import { ReserveButton } from '@/components/site/primitives';

/**
 * 会員ページからの予約。空き枠を選んで申し込み、代表が承認すると確定する（決まりは lib/member/booking.ts）。
 * 開始の3時間を過ぎたご予約や、変更のご相談は、LINE へ（ReserveButton が、LINE・メールを切り替える）。
 */
export default function BookingPage() {
  return (
    <div className="space-y-6">
      <PageTitle eyebrow="Reservation" title="ご予約" lead="空いている日時を選んで、お申し込みください。" />

      <BookingPanel />

      <Card className="text-center">
        <span className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-brass-soft text-brass" aria-hidden>
          <CalendarCheck size={26} strokeWidth={1.5} />
        </span>
        <p className="mb-6 text-sm leading-7">開始の3時間を過ぎたご予約や、変更のご相談は、LINEでお知らせください。</p>
        <ReserveButton className="w-full">LINEで相談する</ReserveButton>
      </Card>

      <Card>
        <h2 className="mb-3 text-base">キャンセル・変更について</h2>
        <p className="text-sm leading-7 text-muted">{booking.cancelPolicy}</p>
      </Card>

      <Card>
        <h2 className="mb-4 text-base">回数券について</h2>
        <ul className="space-y-4">
          {booking.support.map((s) => (
            <li key={s.title} className="text-sm leading-7">
              <p className="font-medium">{s.title}</p>
              <p className="text-muted">{s.body}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
