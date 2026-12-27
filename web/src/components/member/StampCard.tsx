'use client';

import { useCallback } from 'react';
import { api } from '@/lib/member/api';
import { formatDateJa, todayLocal } from '@/lib/member/dates';
import { SELFCARE_CYCLE, VISIT_CYCLE, laneProgress } from '@/lib/member/stamps';
import { Card, useAsync } from './ui';

/** TONEKA の T（ロゴ d2-logo.svg のシンボル部分）。スタンプの印に使う */
function TMark({ filled, size = 34 }: { filled: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-56 -52 112 112"
      aria-hidden
      className={filled ? '' : 'opacity-25 grayscale'}
    >
      <circle cx="0" cy="-40" r="6.2" fill="#A88958" />
      <path
        d="M-50,-38 C-28,-23 -9,-23 -2.5,-12 L-2.5,50 L-16,50 C-9,47.5 -7.5,42 -7.5,33 L-7.5,-12 C-13,-19 -30,-19 -50,-31.5 Z"
        fill="#A88958"
      />
      <path
        d="M50,-38 C28,-23 9,-23 2.5,-12 L2.5,50 L16,50 C9,47.5 7.5,42 7.5,33 L7.5,-12 C13,-19 30,-19 50,-31.5 Z"
        fill="#2B2927"
      />
    </svg>
  );
}

function StampRow({ inCycle, cycle, size }: { inCycle: number; cycle: number; size: number }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label={`${cycle}個中${inCycle}個`}>
      {Array.from({ length: cycle }, (_, i) => (
        <span
          key={i}
          className={`grid place-items-center rounded-full border ${i < inCycle ? 'border-brass/50 bg-brass-soft/50' : 'border-line'}`}
          style={{ width: size + 10, height: size + 10 }}
        >
          <TMark filled={i < inCycle} size={size} />
        </span>
      ))}
    </div>
  );
}

/** スタンプカード：来店・セルフケア・回数券の進み具合と、紹介のご案内 */
export function StampCard() {
  const load = useCallback(() => api.getMyStamps(), []);
  const { data: loaded, loading } = useAsync(load);
  if (loading) return null;
  // カルテがまだない会員（施術者の確認用アカウントなど）にも、0個のカードを表示する
  const data = loaded ?? { visitTotal: 0, selfcareTotal: 0, visitRedeemed: 0, selfcareRedeemed: 0, selfcareDays: [], tickets: [] };

  const visit = laneProgress(data.visitTotal, data.visitRedeemed, VISIT_CYCLE);
  const selfcare = laneProgress(data.selfcareTotal, data.selfcareRedeemed, SELFCARE_CYCLE);
  const today = todayLocal();
  const recordedToday = data.selfcareDays.includes(today);

  return (
    <Card>
      <p className="text-[11px] tracking-[0.3em] text-brass uppercase">Stamp Card</p>
      <h2 className="mt-2 text-base">整いスタンプ</h2>
      <p className="mt-1 text-xs leading-6 text-muted">スタンプも特典も、期限はありません。</p>

      <div className="mt-5">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-sm">来店スタンプ</h3>
          <p className="tnum text-xs text-muted">
            {visit.inCycle} / {VISIT_CYCLE}（累計 {visit.total} 回）
          </p>
        </div>
        <StampRow inCycle={visit.inCycle} cycle={VISIT_CYCLE} size={26} />
        {visit.pending > 0 ? (
          <p className="mt-2 rounded-xl bg-brass-soft/60 px-4 py-2 text-sm">
            特典を受け取れます（{visit.pending} 回分）。回数券の割引（8回券10%オフ／4回券5%オフ）か、
            ＋10分のトレーニング／整体ストレッチから選べます。次回来店時にお声がけください。
          </p>
        ) : (
          <p className="mt-2 text-xs leading-6 text-muted">
            あと {visit.remaining} 回で特典（回数券の割引、または＋10分トレーニング／整体ストレッチ）
          </p>
        )}
      </div>

      <div className="mt-6 border-t border-line pt-5">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-sm">セルフケアスタンプ</h3>
          <p className="tnum text-xs text-muted">
            {selfcare.inCycle} / {SELFCARE_CYCLE}（累計 {selfcare.total} 日）
          </p>
        </div>
        <StampRow inCycle={selfcare.inCycle} cycle={SELFCARE_CYCLE} size={16} />
        {selfcare.pending > 0 ? (
          <p className="mt-2 rounded-xl bg-brass-soft/60 px-4 py-2 text-sm">
            特典を受け取れます（{selfcare.pending} 回分）。＋10分のトレーニング／整体ストレッチです。
            次回来店時にお声がけください。
          </p>
        ) : (
          <p className="mt-2 text-xs leading-6 text-muted">
            あと {selfcare.remaining} 日で＋10分の特典。自主トレ・活動の記録を、その日のうちに入力すると1日1個貯まります。
            {recordedToday ? '今日の分は記録済みです。' : '今日の分はまだです。'}
          </p>
        )}
      </div>

      {data.tickets.length > 0 ? (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="mb-3 text-sm">回数券の進み具合</h3>
          <ul className="space-y-3">
            {data.tickets.map((t) => {
              const used = t.total - t.remain;
              return (
                <li key={t.id}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm">{t.label}</p>
                    <p className="tnum shrink-0 text-xs text-muted">
                      {used} / {t.total} 回・残り {t.remain} 回
                      {t.expiresOn ? `・${formatDateJa(t.expiresOn)}まで` : ''}
                    </p>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1" aria-hidden>
                    {Array.from({ length: t.total }, (_, i) => (
                      <span
                        key={i}
                        className={`size-2.5 rounded-full ${i < used ? 'bg-brass' : 'border border-line'}`}
                      />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="mt-6 border-t border-line pt-5">
        <h3 className="mb-2 text-sm">ご紹介について</h3>
        <p className="text-xs leading-6 text-muted">
          ご紹介いただいた方は、初回体験を無料で受けられます。
          その方が4回券以上をご購入されたら、ご紹介くださった方も1回半額でパーソナルを受けられます。
          大切な方に、ぜひお声がけください。
        </p>
      </div>
    </Card>
  );
}
