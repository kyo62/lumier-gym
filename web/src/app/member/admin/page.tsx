'use client';

import Link from 'next/link';
import { ArrowRight, CalendarCheck, ClipboardList, MessageCircle, Users, Video } from 'lucide-react';
import { useMember } from '@/components/member/MemberApp';
import { Card, EmptyState, Notice, PageTitle } from '@/components/member/ui';

export default function AdminIndexPage() {
  const { me } = useMember();
  if (!me.isAdmin) return <EmptyState title="このページは、施術者だけが開けます" />;

  const items = [
    { href: '/member/admin/bookings', icon: CalendarCheck, title: 'ご予約', body: '会員からの予約の申し込みを、承認・お断りします。確定した予約の一覧と、休みの日の設定もここです。' },
    { href: '/member/admin/clients', icon: ClipboardList, title: 'カルテ', body: 'お客様のカルテと、セッションの記録を入力します。回数券の回数は、自動で計算されます（期限の近い券から使います）。' },
    { href: '/member/admin/activity', icon: MessageCircle, title: 'パーソナルへのコメント', body: '会員が記録したパーソナルに、コメントを送ります。コメントがまだない記録だけを、一覧できます。' },
    { href: '/member/admin/videos', icon: Video, title: '動画の管理', body: '復習用の動画を登録します。全員に見せるか、選んだ会員だけに見せるかを決められます。' },
    { href: '/member/admin/members', icon: Users, title: '会員の記録', body: '会員が入力した体組成・食事・自主トレ・パーソナルを、閲覧できます（閲覧のみ）。' },
  ];

  return (
    <div className="space-y-6">
      <PageTitle eyebrow="For practitioner" title="施術者メニュー" />
      <ul className="space-y-3">
        {items.map(({ href, icon: Icon, title, body }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-brass">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brass-soft text-brass" aria-hidden>
                <Icon size={22} strokeWidth={1.5} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm">{title}</span>
                <span className="mt-1 block text-xs leading-6 text-muted">{body}</span>
              </span>
              <ArrowRight size={16} className="shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>

      <Card>
        <h2 className="mb-3 text-base">会員を追加するには</h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-7 text-muted">
          <li>「カルテ」で、お客様のカルテを作ります。<b>会員番号</b>（TNK-123456 の形）が自動で付きます。</li>
          <li>Supabase の管理画面で、Authentication → Users → Add user → Create new user。メールに、カルテに表示される<b>ログイン名</b>（例：tnk-123456@member.toneka.jp）、パスワードに初期パスワード（8文字以上）を入れ、「Auto Confirm User」にチェックします。</li>
          <li>作ると、そのカルテに<b>自動でひもづきます</b>。お客様に、<b>会員番号と初期パスワード</b>をお伝えください。</li>
        </ol>
        <p className="mt-2 text-[11px] leading-6 text-muted">パスワードを忘れたお客様の再設定の手順は、リポジトリの 02_Engineer/会員番号ログイン.md をご覧ください（アカウントを削除すると、会員が入力した記録も消えるので、先にそちらの方法を試してください）。メールアドレスで作った会員（コードでログイン）は、これまでどおり使えます。</p>
      </Card>

      <Notice tone="warn">
        会員の記録は、ご本人の同意のもとで閲覧しています。セッションの準備など、目的の範囲で確認するようにしてください。
        書き換えや削除はできない仕組みになっています。
      </Notice>
    </div>
  );
}
