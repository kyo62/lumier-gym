# Supabase に「回数券」の SQL（003）を実行する：Claude in Chrome への依頼文

作成：2026-11-25　／　状態：未実施（代表がパソコンで実行する）

## 何をするのか
会員ページのカルテを回数券に作り直したので、Supabase のデータベースにも「回数券テーブル」を足す。
**これを実行するまで、本番の会員ページのカルテ（施術者の画面・お客様の画面）は動かない。**（デモモードは影響なし）

## 前提・注意
- 対象は、すでに作ってある Supabase プロジェクト `toneka-member`。
- 実行する SQL は `web/supabase/migrations/003_tickets.sql`。**1回だけ**実行する（2回目はエラーになる＝二重に実行されない）。
- この SQL は、`clients` テーブルの古い列（プラン・残り・繰越・ストレッチ回数券）を**削除**する。
  - すでにカルテを入れていた場合、残り回数は「その他の券」として**自動で引き継ぐ**（残りがあるものだけ）。
  - そのため、**Supabase が「破壊的な操作です」という確認を出すことがある。これは想定どおり**。ただし、押すのは代表自身が行う（下記）。
- ログイン・認証・確認ボタンの最終クリックは、代表が行う。service_role キー・データベースのパスワードには触れない。

## 依頼文（これを Claude in Chrome に貼る）

```
Supabase（https://supabase.com）の、プロジェクト「toneka-member」で、データベースの更新SQLを1つ実行する手伝いをしてください。
次の決まりを守ってください。
- ログイン・パスワードや認証コードの入力は、私（代表）が自分で行います。その画面が出たら、手を止めて「ここは私が入力してください」と伝えてください。
- 有料プランへの変更、「Upgrade」「Add payment」などは、押さないでください。
- データベースのパスワード、service_role（secret）キーは、画面に出ても、コピー・表示・書き出しをしないでください。
- SQLを実行する「Run」を押す直前に、必ず私に確認してください。実行後に「破壊的な操作」の確認が出たら、押さずに、その文面を私に見せてください。
- 各手順の最後に、やったことと、見えている画面の状況を、短く報告してください。迷ったら、止まって私に聞いてください。

手順
1. https://supabase.com/dashboard を開く。ログインが必要なら、私がします。プロジェクト「toneka-member」を開く。
2. 実行の前に、いまの状態を確認する。左メニュー「Table Editor」で、テーブル `clients` を開き、行（カルテ）が何件あるかを報告してください。（0件でも問題ありません。）
   あわせて、`tickets` というテーブルがまだ無いことを確認してください。すでにあれば、実行済みなので、ここで止まって報告してください。
3. 左メニュー「SQL Editor」を開き、新しいクエリ（New query）を作る。
4. 次のページを開いて、SQLの本文を全部コピーし、SQL Editor に貼る（公開リポジトリです）。
   https://github.com/kyo62/lumier-gym/blob/claude/posture-salon-launch-rxlgl5/web/supabase/migrations/003_tickets.sql
   （GitHub のページの右上にある「Copy raw file」のボタンが使えます。）
5. 貼ったSQLの先頭に「TONEKA カルテを「回数券」中心に作り直す」というコメントがあることを確認し、私に「実行してよいですか」と聞いてください。
6. 私が「OK」と言ったら「Run」を押す。
   - 「Success」が出たか、エラーが出たかを報告してください。エラーが出たら、そこで止まって、エラーの文面をそのまま私に見せてください（やり直しはしないでください）。
   - 「破壊的な操作を含みます」のような確認が出たら、押さずに文面を私に見せてください。私が押します。
7. 実行したあと、次を確認して報告してください。
   - Table Editor に `tickets` テーブルができていて、「RLS enabled」と出ている。
   - テーブル `clients` から、列 plan / remain / carry / carry_expire / stretch_remain / stretch_expire / ticket_count / ticket_date が無くなっている。
   - テーブル `sessions` に、列 consumed_ticket があり、consumed_from が無くなっている。
   - （手順2で clients に行があった場合）`tickets` に「移行前の残り（今月分）」「移行前の繰越」「ストレッチ回数券（移行前）」の行が入っている。
8. 最後に、ここまでやったことの一覧を報告してください。
```

## 実行したあとに、代表がやること
1. 会員ページ（施術者の画面）→ カルテを1件開いて、「回数券」の欄が出て、「回数券を追加」で券を足せることを確認する。
2. 動かなければ、エラーの文面をこの会話（Claude Code）に伝える。
3. （初回のみ）まだなら：自分の管理者アカウント作成と、`is_admin` の設定（`Supabase設定_Chrome依頼文.md` の末尾を参照）。

---

## 2026-12-09 追記：004 も実行する（次回のご予約日）
別の作業で `web/supabase/migrations/004_next_visit.sql`（カルテに「次回のご予約」の日付・時刻を持たせる）が追加された。**003 の実行が済んだあとに、同じ手順で 004 も1回だけ実行する**（実行順は 003 → 004）。
- SQL の場所：https://github.com/kyo62/lumier-gym/blob/claude/posture-salon-launch-rxlgl5/web/supabase/migrations/004_next_visit.sql
- 実行後の確認：`clients` に列 `next_visit_on` と `next_visit_time` がある。
- 実行前に、Supabase が「Paused」になっていないか確認する（止まっていたら「Restore project」）。

---

## 2026-12-14 追記：005（会員ページからの予約）も実行する
`web/supabase/migrations/005_booking.sql` が追加された。**004 の実行が済んだあとに、同じ手順で 005 も1回だけ実行する**（実行順は 003 → 004 → 005）。
- SQL の場所：https://github.com/kyo62/lumier-gym/blob/claude/posture-salon-launch-rxlgl5/web/supabase/migrations/005_booking.sql
- 実行後の確認：テーブル `bookings` と `booking_closures` ができていて、「RLS enabled」と出ている。
- 実行前に、Supabase が「Paused」になっていないか確認する。

---

## 2026-12-15 追記：006（会員番号でのログイン）も実行する
`web/supabase/migrations/006_member_no_link.sql` が追加された。**005 の実行が済んだあとに、同じ手順で 006 も1回だけ実行する**（実行順は 003 → 004 → 005 → 006）。
- SQL の場所：https://github.com/kyo62/lumier-gym/blob/claude/posture-salon-launch-rxlgl5/web/supabase/migrations/006_member_no_link.sql
- 内容：会員番号のログイン名（例 `tnk-0001@member.toneka.jp`）のアカウントを作ると、同じ番号のカルテに自動でひもづく。
- 実行後の確認：エラーなく「Success」が出る。
- Supabase の Authentication の設定で、**Email でのログイン（パスワード）が有効**であることを確認する（「Allow new users to sign up」はオフのまま）。
- 実行前に、Supabase が「Paused」になっていないか確認する。
