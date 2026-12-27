import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityComment, ActivityInput, ActivityKind, ActivityLog, AdminActivity, AdminClient, AdminClientInput, AdminSession, SessionRecordInput, BodyInput, BodyLog,
  MealInput, MealLog, MealType, MemberApi, MemberLogs, MemberSummary, Me, MySession, MyStamps, MyStatus,
  Video, VideoInput, VideoProvider, VideoVisibility, WorkoutInput, WorkoutLog,
} from './types.ts';
import { memberEmail, normalizeMemberNo, passwordProblem, randomMemberNo } from './inputs.ts';
import { recordSession, removeSession, type KarteStore } from './karteService.ts';
import { ticketFromInput, type Ticket } from './karteRules.ts';
import type { AdminBooking, Booking, BookingMenu, BookingStatus, BusySlot } from './booking.ts';
import { todayLocal } from './dates.ts';

/**
 * 本番用のデータ層（Supabase）。
 *
 * アクセス制御はここではなく、データベース側（supabase/migrations の RLS）が本体。
 * ブラウザに置く anon キーは公開されて構わない設計で、
 * RLS がなければ誰でも読めてしまう。だから、テーブルを作るときは必ず
 * 001_member_area.sql を先に実行すること。
 */

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let clientPromise: Promise<SupabaseClient> | null = null;

/** ブラウザでだけ、初めて必要になったときに読み込む（静的書き出しでも安全） */
function getClient(): Promise<SupabaseClient> {
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // ログインはコード入力で行うので、URL からのセッション取得は使わない
        detectSessionInUrl: false,
      },
    })
  );
  return clientPromise;
}

/* ---- エラーをやさしい日本語にする ---------------------------------------- */

type SbError = { message?: string; code?: string; status?: number } | null;

function friendly(error: NonNullable<SbError>): string {
  if (error.code === '42501') return 'この操作を行う権限がありません。';
  if (error.code === 'PGRST301' || /jwt/i.test(error.message ?? ''))
    return 'ログインの有効期限が切れました。もう一度ログインしてください。';
  if (error.code === '23514') return '入力内容が範囲外です。内容を確認してください。';
  return '保存できませんでした。通信状況をご確認のうえ、もう一度お試しください。';
}

function unwrap<T>({ data, error }: { data: T | null; error: SbError }): T {
  if (error) {
    console.error('[member]', error);
    throw new Error(friendly(error));
  }
  return data as T;
}
function check({ error }: { error: SbError }) {
  if (error) {
    console.error('[member]', error);
    throw new Error(friendly(error));
  }
}

/** 予約の関数が返す、日本語のメッセージ（データベース側で書いたもの）をそのまま見せる。想定外のものは、やさしい文に */
function bookingMessage(error: NonNullable<SbError>): string {
  const m = error.message ?? '';
  if (/[ぁ-んァ-ヶ一-龠]/.test(m) && !/permission|policy/i.test(m)) return m;
  console.error('[member]', error);
  return friendly(error);
}

async function sessionUserId(sb: SupabaseClient): Promise<string> {
  const { data } = await sb.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('ログインしてください。');
  return id;
}

/* ---- 行 → 画面用の型 ------------------------------------------------------ */

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const toBody = (r: Row): BodyLog => ({
  id: str(r.id), loggedOn: str(r.logged_on), weightKg: num(r.weight_kg),
  bodyFatPct: num(r.body_fat_pct), muscleKg: num(r.muscle_kg), note: str(r.note),
});
const toMeal = (r: Row): MealLog => ({
  id: str(r.id), loggedOn: str(r.logged_on), mealType: str(r.meal_type) as MealType,
  content: str(r.content), note: str(r.note),
});
const toWorkout = (r: Row): WorkoutLog => ({
  id: str(r.id), loggedOn: str(r.logged_on), exercise: str(r.exercise),
  weightKg: num(r.weight_kg), reps: num(r.reps), sets: num(r.sets), note: str(r.note),
});
const toComment = (r: Row): ActivityComment => ({
  id: str(r.id), body: str(r.body), createdAt: str(r.created_at),
  seenAt: typeof r.seen_at === 'string' ? r.seen_at : null,
});
const toActivity = (r: Row): ActivityLog => ({
  id: str(r.id), loggedOn: str(r.logged_on), kind: str(r.kind) as ActivityKind,
  minutes: num(r.minutes), note: str(r.note),
  comments: (Array.isArray(r.activity_comments) ? (r.activity_comments as Row[]) : [])
    .map(toComment)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)),
});
const dateOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const toTicket = (r: Row): Ticket => ({
  id: str(r.id), kind: (['t2', 't4', 't8'].includes(str(r.kind)) ? str(r.kind) : 'other') as Ticket['kind'], label: str(r.label),
  total: Number(r.total ?? 0), remain: Number(r.remain ?? 0), minutes: Number(r.minutes) === 30 ? 30 : 60,
  purchasedOn: str(r.purchased_on), expiresOn: dateOrNull(r.expires_on),
});
const toTickets = (v: unknown): Ticket[] =>
  (Array.isArray(v) ? (v as Row[]) : []).map(toTicket).sort((a, b) => ((a.expiresOn ?? '9999') < (b.expiresOn ?? '9999') ? -1 : 1));
const toStatus = (r: Row): MyStatus => ({
  name: str(r.name), tickets: toTickets(r.tickets),
  targetLabel: str(r.target_label), targetDate: dateOrNull(r.target_date),
  nextVisitOn: dateOrNull(r.next_visit_on), nextVisitTime: str(r.next_visit_time).slice(0, 5), homework: str(r.homework),
  purpose: str(r.purpose), goal: str(r.goal), hobby: str(r.hobby), intakeBody: str(r.intake_body),
});
const toStamps = (r: Row): MyStamps => ({
  visitTotal: Number(r.visit_total ?? 0),
  selfcareTotal: Number(r.selfcare_total ?? 0),
  visitRedeemed: Number(r.visit_redeemed ?? 0),
  selfcareRedeemed: Number(r.selfcare_redeemed ?? 0),
  selfcareDays: (Array.isArray(r.selfcare_days) ? r.selfcare_days : []).map((d) => str(d)),
  tickets: (Array.isArray(r.tickets) ? (r.tickets as Row[]) : []).map(toTicket),
});
const toClient = (r: Row): AdminClient => ({
  id: str(r.id), code: str(r.code), userId: typeof r.user_id === 'string' ? r.user_id : null,
  name: str(r.name), kana: str(r.kana), gender: str(r.gender), phone: str(r.phone), email: str(r.email),
  referrer: str(r.referrer), hobby: str(r.hobby), tickets: toTickets(r.tickets),
  targetLabel: str(r.target_label), targetDate: dateOrNull(r.target_date),
  nextVisitOn: dateOrNull(r.next_visit_on), nextVisitTime: str(r.next_visit_time).slice(0, 5), consentOn: dateOrNull(r.consent_on),
  purpose: str(r.purpose), goal: str(r.goal), intakeBody: str(r.intake_body),
  posture: str(r.posture), homework: str(r.homework), internalNote: str(r.internal_note),
});
const clientRow = (i: AdminClientInput) => ({
  name: i.name, kana: orNull(i.kana), gender: orNull(i.gender), phone: orNull(i.phone), email: orNull(i.email),
  referrer: orNull(i.referrer), hobby: orNull(i.hobby),
  target_label: orNull(i.targetLabel), target_date: i.targetDate,
  next_visit_on: i.nextVisitOn, next_visit_time: orNull(i.nextVisitTime), consent_on: i.consentOn,
  purpose: orNull(i.purpose), goal: orNull(i.goal), intake_body: orNull(i.intakeBody),
  posture: orNull(i.posture), homework: orNull(i.homework), internal_note: orNull(i.internalNote),
});
const toAdminSession = (r: Row): AdminSession => ({
  id: str(r.id), clientId: str(r.client_id), sessionDate: str(r.session_date), type: str(r.type), status: str(r.status),
  consumed: Number(r.consumed ?? 0),
  consumedTicketId: typeof r.consumed_ticket === 'string' ? r.consumed_ticket : null,
  fee: Number(r.fee ?? 0), amount: Number(r.amount ?? 0), condition: str(r.condition), menu: str(r.menu),
  homecare: str(r.homecare), share: r.share !== false, note: str(r.note),
});
const hm = (v: unknown): string => str(v).slice(0, 5);
const toBooking = (r: Row): Booking => ({
  id: str(r.id), date: str(r.booking_date), startTime: hm(r.start_time), endTime: hm(r.end_time),
  menu: str(r.menu) as BookingMenu, status: str(r.status) as BookingStatus,
  note: str(r.note), adminNote: str(r.admin_note), lateCancel: r.late_cancel === true,
});
const toAdminBooking = (r: Row): AdminBooking => {
  const p = (r.profiles ?? {}) as Row;
  return { ...toBooking(r), userId: str(r.user_id), memberName: str(p.display_name) || str(p.email) || '（不明）' };
};
const toMySession = (r: Row): MySession => ({
  sessionDate: str(r.session_date), type: str(r.type), menu: str(r.menu), homecare: str(r.homecare),
});
const toVideo = (r: Row): Video => ({
  id: str(r.id), title: str(r.title), description: str(r.description), category: str(r.category),
  provider: str(r.provider) as VideoProvider, videoRef: str(r.video_ref),
  visibility: str(r.visibility) as VideoVisibility, published: r.published === true,
  sortOrder: Number(r.sort_order ?? 0), createdAt: str(r.created_at),
});

const NEWEST_FIRST = { ascending: false } as const;
const LIMIT = 1000;

async function listLogs<T>(table: string, map: (r: Row) => T, userId?: string): Promise<T[]> {
  const sb = await getClient();
  let q = sb.from(table).select('*');
  if (userId) q = q.eq('user_id', userId);
  const rows = unwrap(await q.order('logged_on', NEWEST_FIRST).order('created_at', NEWEST_FIRST).limit(LIMIT));
  return (rows as Row[]).map(map);
}

/** セッション記録の保存先（Supabase）。計算は karteService.ts */
const supabaseKarteStore: KarteStore = {
  async getClient(id) {
    const sb = await getClient();
    const row = unwrap(await sb.from('clients').select('*, tickets(*)').eq('id', id).maybeSingle()) as Row | null;
    if (!row) throw new Error('カルテが見つかりません。');
    return toClient(row);
  },
  async saveTickets(changed) {
    const sb = await getClient();
    for (const t of changed) check(await sb.from('tickets').update({ remain: t.remain }).eq('id', t.id));
  },
  async insertSession(r) {
    const sb = await getClient();
    check(await sb.from('sessions').insert({
      client_id: r.clientId, session_date: r.sessionDate, type: r.type, status: r.status,
      consumed: r.consumed, consumed_ticket: r.consumedTicketId, fee: r.fee, amount: r.amount,
      condition: orNull(r.condition), menu: orNull(r.menu), homecare: orNull(r.homecare), share: r.share, note: orNull(r.note),
    }));
  },
  async getSession(id) {
    const sb = await getClient();
    const row = unwrap(await sb.from('sessions').select('*').eq('id', id).maybeSingle()) as Row | null;
    return row ? toAdminSession(row) : null;
  },
  async deleteSession(id) {
    const sb = await getClient();
    check(await sb.from('sessions').delete().eq('id', id));
  },
};

/** 「空文字」ではなく null を保存する（DB の制約と、表示の両方でその方が扱いやすい） */
const orNull = (s: string) => (s === '' ? null : s);

/* ---- 実装 ----------------------------------------------------------------- */

export const supabaseApi: MemberApi = {
  mode: 'supabase',

  async getMe() {
    const sb = await getClient();
    const { data } = await sb.auth.getSession();
    const session = data.session;
    if (!session) return null;
    const row = unwrap(
      await sb.from('profiles').select('id, email, display_name, is_admin, consented_at').eq('id', session.user.id).maybeSingle()
    ) as Row | null;
    if (!row) throw new Error('アカウントの準備ができていません。サロンにご連絡ください。');
    const me: Me = {
      id: str(row.id),
      email: str(row.email) || session.user.email || '',
      displayName: str(row.display_name),
      isAdmin: row.is_admin === true,
      consentedAt: typeof row.consented_at === 'string' ? row.consented_at : null,
    };
    return me;
  },

  async requestCode(email) {
    const sb = await getClient();
    const { error } = await sb.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      // 会員は施術者が作成する。ここで勝手にアカウントを作らせない
      options: { shouldCreateUser: false },
    });
    if (!error) return;
    if (error.status === 429 || /rate limit/i.test(error.message)) {
      throw new Error('メールの送信回数が上限に達しました。しばらくしてからお試しください。');
    }
    // 未登録のメールアドレスであることは、画面に出さない（会員かどうかが分かってしまうため）
    if (/signups? not allowed|user.*not found/i.test(error.message)) return;
    console.error('[member]', error);
    throw new Error('コードを送れませんでした。通信状況をご確認のうえ、もう一度お試しください。');
  },

  async verifyCode(email, code) {
    const sb = await getClient();
    const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code, type: 'email' });
    if (error) throw new Error('コードが正しくないか、有効期限が切れています。');
  },

  async signInWithMemberNo(memberNo, password) {
    const sb = await getClient();
    const no = normalizeMemberNo(memberNo);
    if (!no) throw new Error('会員番号を確認してください（例：TNK-123456）。');
    const { error } = await sb.auth.signInWithPassword({ email: memberEmail(no), password });
    if (error) {
      console.error('[member]', error);
      throw new Error(error.status === 429 ? '試行回数が多すぎます。しばらくしてから、もう一度お試しください。' : '会員番号かパスワードが違います。');
    }
  },

  async changePassword(newPassword) {
    const problem = passwordProblem(newPassword);
    if (problem) throw new Error(problem);
    const sb = await getClient();
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) {
      console.error('[member]', error);
      throw new Error('パスワードを変更できませんでした。ログインし直してから、もう一度お試しください。');
    }
  },

  async signOut() {
    const sb = await getClient();
    await sb.auth.signOut();
  },

  onAuthChange(callback) {
    let cancelled = false;
    let unsubscribe = () => {};
    void getClient().then((sb) => {
      if (cancelled) return;
      const { data } = sb.auth.onAuthStateChange((event) => {
        // 起動時と定期更新では、再取得しない
        if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
        // コールバックの中で Supabase を呼ぶと詰まることがあるため、1拍おく
        setTimeout(callback, 0);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  },

  async consent() {
    const sb = await getClient();
    const id = await sessionUserId(sb);
    check(await sb.from('profiles').update({ consented_at: new Date().toISOString() }).eq('id', id));
  },

  async withdrawConsent() {
    const sb = await getClient();
    const id = await sessionUserId(sb);
    check(await sb.from('profiles').update({ consented_at: null }).eq('id', id));
  },

  async updateDisplayName(name) {
    const sb = await getClient();
    const id = await sessionUserId(sb);
    check(await sb.from('profiles').update({ display_name: orNull(name) }).eq('id', id));
  },

  /* --- 体組成 --- */
  listBody: () => listLogs('body_logs', toBody),
  async addBody(i: BodyInput) {
    const sb = await getClient();
    check(await sb.from('body_logs').insert({
      logged_on: i.loggedOn, weight_kg: i.weightKg, body_fat_pct: i.bodyFatPct,
      muscle_kg: i.muscleKg, note: orNull(i.note),
    }));
  },
  async deleteBody(id) {
    const sb = await getClient();
    check(await sb.from('body_logs').delete().eq('id', id));
  },

  /* --- 食事 --- */
  listMeals: () => listLogs('meal_logs', toMeal),
  async addMeal(i: MealInput) {
    const sb = await getClient();
    check(await sb.from('meal_logs').insert({
      logged_on: i.loggedOn, meal_type: i.mealType, content: i.content, note: orNull(i.note),
    }));
  },
  async deleteMeal(id) {
    const sb = await getClient();
    check(await sb.from('meal_logs').delete().eq('id', id));
  },

  /* --- トレーニング --- */
  listWorkouts: () => listLogs('workout_logs', toWorkout),
  async addWorkout(i: WorkoutInput) {
    const sb = await getClient();
    check(await sb.from('workout_logs').insert({
      logged_on: i.loggedOn, exercise: i.exercise, weight_kg: i.weightKg,
      reps: i.reps, sets: i.sets, note: orNull(i.note),
    }));
  },
  async deleteWorkout(id) {
    const sb = await getClient();
    check(await sb.from('workout_logs').delete().eq('id', id));
  },

  async deleteAllMyLogs() {
    const sb = await getClient();
    const id = await sessionUserId(sb);
    // 施術者にも他人の記録は見えるが、削除できるのは自分のものだけ（RLS）。念のため user_id も指定する
    for (const table of ['body_logs', 'meal_logs', 'workout_logs', 'activity_logs']) {
      check(await sb.from(table).delete().eq('user_id', id));
    }
  },

  /* --- 自主トレとコメント／カルテ --- */
  async listActivities() {
    const sb = await getClient();
    const rows = unwrap(
      await sb.from('activity_logs').select('*, activity_comments(*)').order('logged_on', NEWEST_FIRST).order('created_at', NEWEST_FIRST).limit(LIMIT)
    ) as Row[];
    return rows.map(toActivity);
  },
  async addActivity(i: ActivityInput) {
    const sb = await getClient();
    check(await sb.from('activity_logs').insert({
      logged_on: i.loggedOn, kind: i.kind, minutes: i.minutes, note: orNull(i.note),
    }));
  },
  async deleteActivity(id) {
    const sb = await getClient();
    check(await sb.from('activity_logs').delete().eq('id', id));
  },
  async markCommentsSeen() {
    const sb = await getClient();
    check(await sb.from('activity_comments').update({ seen_at: new Date().toISOString() }).is('seen_at', null));
  },
  async getMyStatus() {
    const sb = await getClient();
    const rows = unwrap(await sb.rpc('my_status')) as Row[];
    return rows.length > 0 ? toStatus(rows[0]) : null;
  },
  async listMySessions() {
    const sb = await getClient();
    return (unwrap(await sb.rpc('my_sessions')) as Row[]).map(toMySession);
  },
  async getMyStamps() {
    const sb = await getClient();
    const rows = unwrap(await sb.rpc('my_stamps')) as Row[];
    return rows.length > 0 ? toStamps(rows[0]) : null;
  },

  /* --- 動画 --- */
  async listVideos() {
    const sb = await getClient();
    const id = await sessionUserId(sb);
    const rows = unwrap(
      await sb.from('videos').select('*').eq('published', true).order('sort_order').order('created_at', NEWEST_FIRST)
    ) as Row[];
    const mine = new Set(
      (unwrap(await sb.from('video_assignments').select('video_id').eq('user_id', id)) as Row[]).map((r) => str(r.video_id))
    );
    // 施術者にはすべての動画が見えるが、会員画面では会員と同じ見え方にそろえる
    return rows.map(toVideo).filter((v) => v.visibility === 'all' || mine.has(v.id));
  },
  async getVideo(id) {
    return (await supabaseApi.listVideos()).find((v) => v.id === id) ?? null;
  },

  /* --- 施術者 --- */
  async adminListVideos() {
    const sb = await getClient();
    const rows = unwrap(await sb.from('videos').select('*').order('sort_order').order('created_at', NEWEST_FIRST)) as Row[];
    return rows.map(toVideo);
  },
  async adminSaveVideo(input: VideoInput) {
    const sb = await getClient();
    const payload = {
      title: input.title, description: orNull(input.description), category: orNull(input.category),
      provider: input.provider, video_ref: input.videoRef, visibility: input.visibility,
      published: input.published, sort_order: input.sortOrder,
    };
    const query = input.id
      ? sb.from('videos').update(payload).eq('id', input.id)
      : sb.from('videos').insert(payload);
    return toVideo(unwrap(await query.select().single()) as Row);
  },
  async adminDeleteVideo(id) {
    const sb = await getClient();
    check(await sb.from('videos').delete().eq('id', id));
  },
  async adminGetAssignments(videoId) {
    const sb = await getClient();
    const rows = unwrap(await sb.from('video_assignments').select('user_id').eq('video_id', videoId)) as Row[];
    return rows.map((r) => str(r.user_id));
  },
  async adminSetAssignments(videoId, userIds) {
    const sb = await getClient();
    const want = new Set(userIds);
    const have = new Set(await supabaseApi.adminGetAssignments(videoId));
    const remove = [...have].filter((u) => !want.has(u));
    const add = [...want].filter((u) => !have.has(u));
    if (remove.length) check(await sb.from('video_assignments').delete().eq('video_id', videoId).in('user_id', remove));
    if (add.length) check(await sb.from('video_assignments').insert(add.map((user_id) => ({ video_id: videoId, user_id }))));
  },
  async adminListMembers() {
    const sb = await getClient();
    const rows = unwrap(
      await sb.from('profiles').select('id, email, display_name, consented_at').eq('is_admin', false).order('email')
    ) as Row[];
    const list: MemberSummary[] = rows.map((r) => ({
      id: str(r.id), email: str(r.email), displayName: str(r.display_name),
      consentedAt: typeof r.consented_at === 'string' ? r.consented_at : null,
    }));
    return list;
  },
  async adminListActivities() {
    const sb = await getClient();
    const rows = unwrap(
      await sb.from('activity_logs').select('*, activity_comments(*)').order('logged_on', NEWEST_FIRST).order('created_at', NEWEST_FIRST).limit(200)
    ) as Row[];
    const members = new Map((await supabaseApi.adminListMembers()).map((m) => [m.id, m.displayName || m.email]));
    const list: AdminActivity[] = rows.map((r) => ({
      ...toActivity(r), userId: str(r.user_id), memberName: members.get(str(r.user_id)) ?? '（不明）',
    }));
    return list;
  },
  async adminAddComment(logId, body) {
    const sb = await getClient();
    check(await sb.from('activity_comments').insert({ log_id: logId, body }));
  },
  /* --- カルテ --- */
  async adminListClients() {
    const sb = await getClient();
    return (unwrap(await sb.from('clients').select('*, tickets(*)').order('code')) as Row[]).map(toClient);
  },
  async adminSaveClient(input: AdminClientInput) {
    const sb = await getClient();
    if (!input.name.trim()) throw new Error('お名前を入力してください。');
    if (input.id) {
      return toClient(unwrap(await sb.from('clients').update(clientRow(input)).eq('id', input.id).select('*, tickets(*)').single()) as Row);
    }
    // コードはランダムな6桁（連番だと会員数が分かってしまうため。同時に作って重なったら DB の一意制約で止まる）
    const codes = (unwrap(await sb.from('clients').select('code')) as Row[]).map((r) => str(r.code));
    const code = randomMemberNo(codes);
    return toClient(unwrap(await sb.from('clients').insert({ ...clientRow(input), code }).select('*, tickets(*)').single()) as Row);
  },
  async adminDeleteClient(id) {
    const sb = await getClient();
    check(await sb.from('clients').delete().eq('id', id));
  },
  async adminListSessions(clientId) {
    const sb = await getClient();
    const rows = unwrap(
      await sb.from('sessions').select('*').eq('client_id', clientId).order('session_date', NEWEST_FIRST).order('created_at', NEWEST_FIRST)
    ) as Row[];
    return rows.map(toAdminSession);
  },
  adminRecordSession: (clientId: string, input: SessionRecordInput) =>
    recordSession(supabaseKarteStore, clientId, input, todayLocal()),
  adminDeleteSession: (sessionId) => removeSession(supabaseKarteStore, sessionId),
  async adminAddTicket(clientId, input) {
    const sb = await getClient();
    const t = ticketFromInput('', input);
    check(await sb.from('tickets').insert({
      client_id: clientId, kind: t.kind, label: t.label, total: t.total, remain: t.remain,
      minutes: t.minutes, purchased_on: t.purchasedOn, expires_on: t.expiresOn,
    }));
  },
  async adminUpdateTicket(t) {
    const sb = await getClient();
    check(await sb.from('tickets').update({
      label: t.label, total: t.total, remain: t.remain, purchased_on: t.purchasedOn, expires_on: t.expiresOn,
    }).eq('id', t.id));
  },
  async adminDeleteTicket(ticketId) {
    const sb = await getClient();
    check(await sb.from('tickets').delete().eq('id', ticketId));
  },
  async adminLinkClient(clientId, email) {
    const sb = await getClient();
    check(await sb.rpc('link_client', { p_client: clientId, p_email: email.trim() }));
  },
  async adminGetStamps(clientId) {
    const sb = await getClient();
    const rows = unwrap(await sb.rpc('admin_stamps', { p_client: clientId })) as Row[];
    return rows.length > 0 ? toStamps(rows[0]) : null;
  },
  async adminRedeemStamp(clientId, lane, rewardLabel) {
    const sb = await getClient();
    const { error } = await sb.rpc('redeem_stamp', {
      p_client: clientId, p_lane: lane, p_reward_label: rewardLabel,
    });
    if (error) throw new Error(bookingMessage(error));
  },
  /* --- 予約 --- */
  async listMyBookings() {
    const sb = await getClient();
    const rows = unwrap(await sb.from('bookings').select('*').order('booking_date', NEWEST_FIRST).order('start_time', NEWEST_FIRST)) as Row[];
    return rows.map(toBooking);
  },
  async listBusy(from, to) {
    const sb = await getClient();
    const rows = unwrap(await sb.rpc('booking_busy', { p_from: from, p_to: to })) as Row[];
    const list: BusySlot[] = rows.map((r) => ({ date: str(r.booking_date), start: hm(r.start_time), end: str(r.end_time).slice(0, 8) >= '23:59:59' ? '23:59' : hm(r.end_time) }));
    return list;
  },
  async requestBooking(input) {
    const sb = await getClient();
    const { data, error } = await sb.rpc('request_booking', { p_date: input.date, p_start: input.startTime, p_menu: input.menu, p_note: input.note });
    if (error) throw new Error(bookingMessage(error));
    return str(data);
  },
  async cancelMyBooking(id) {
    const sb = await getClient();
    const { data, error } = await sb.rpc('cancel_booking', { p_id: id });
    if (error) throw new Error(bookingMessage(error));
    return data === true;
  },
  async adminListBookings() {
    const sb = await getClient();
    const rows = unwrap(
      await sb.from('bookings').select('*, profiles(display_name, email)').order('booking_date', { ascending: true }).order('start_time', { ascending: true }).limit(500)
    ) as Row[];
    return rows.map(toAdminBooking);
  },
  async adminDecideBooking(id, approve, adminNote) {
    const sb = await getClient();
    const { error } = await sb.rpc('decide_booking', { p_id: id, p_approve: approve, p_admin_note: adminNote });
    if (error) throw new Error(bookingMessage(error));
  },
  async adminCancelBooking(id, adminNote) {
    const sb = await getClient();
    const { error } = await sb.rpc('admin_cancel_booking', { p_id: id, p_admin_note: adminNote });
    if (error) throw new Error(bookingMessage(error));
  },
  async adminListClosures() {
    const sb = await getClient();
    const rows = unwrap(await sb.from('booking_closures').select('*').order('closed_on')) as Row[];
    return rows.map((r) => ({ date: str(r.closed_on), reason: str(r.reason) }));
  },
  async adminAddClosure(date, reason) {
    const sb = await getClient();
    check(await sb.from('booking_closures').upsert({ closed_on: date, reason: orNull(reason) }));
  },
  async adminRemoveClosure(date) {
    const sb = await getClient();
    check(await sb.from('booking_closures').delete().eq('closed_on', date));
  },
  async adminGetMemberLogs(userId) {
    const [body, meals, workouts] = await Promise.all([
      listLogs('body_logs', toBody, userId),
      listLogs('meal_logs', toMeal, userId),
      listLogs('workout_logs', toWorkout, userId),
    ]);
    const logs: MemberLogs = { body, meals, workouts };
    return logs;
  },
};
