/**
 * スタンプカードの計算（画面とデモで共通）。
 * 本番の集計は Supabase 側の my_stamps() が行い、ここは表示用の計算だけ。
 */

export const VISIT_CYCLE = 10;
export const SELFCARE_CYCLE = 30;

export type StampLane = 'visit' | 'selfcare';

export const VISIT_REWARDS = [
  '回数券の割引（8回券10%オフ／4回券5%オフ）',
  '＋10分トレーニング',
  '＋10分整体ストレッチ',
] as const;
export const SELFCARE_REWARDS = ['＋10分トレーニング', '＋10分整体ストレッチ'] as const;

export type LaneProgress = {
  /** 累計スタンプ */
  total: number;
  /** 受け取れる特典の数（未受け取り） */
  pending: number;
  /** 今のカードに押されている数（0〜cycle。特典が貯まっていれば満タン） */
  inCycle: number;
  /** 次の特典まであと何個か（特典が貯まっていれば 0） */
  remaining: number;
};

export function laneProgress(total: number, redeemed: number, cycle: number): LaneProgress {
  const earned = Math.floor(total / cycle);
  const pending = Math.max(0, earned - redeemed);
  const inCycle = pending > 0 ? cycle : total - redeemed * cycle;
  return { total, pending, inCycle, remaining: pending > 0 ? 0 : cycle - inCycle };
}

/** ISO日時を日本時間の日付（yyyy-mm-dd）にする */
export function jstDateOf(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * セルフケアスタンプになる日を数える。
 * その日の23:59:59までに入力した記録だけ（created_at の日本時間の日付と loggedOn が同じ日）。
 * さかのぼり・未来日の記録は数えない。1日1個まで。
 */
export function selfcareDays(
  logs: { loggedOn: string; createdAt: string }[],
  today: string,
): string[] {
  const days = new Set<string>();
  for (const l of logs) {
    if (l.loggedOn <= today && jstDateOf(l.createdAt) === l.loggedOn) days.add(l.loggedOn);
  }
  return [...days].sort();
}
