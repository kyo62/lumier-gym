-- =============================================================================
-- 会員番号でのログイン：カルテとログインアカウントを、自動でひもづける（2026-12-15）
--
-- 使い方：005_booking.sql のあとに、SQL Editor へ貼って1回だけ実行してください。
--
-- しくみ
--   * 会員は、会員番号（カルテの code。例 TNK-0001）とパスワードでログインする。
--     ログインアカウントのメールアドレスは、会員番号から作った名前（例 tnk-0001@member.toneka.jp）。
--     このアドレスは実在せず、メールは送らない。
--   * その名前のアカウントを作ると（または、同じ番号のカルテを作ると）、カルテと自動でひもづく
--   * ひもづけは、まだ誰ともひもづいていないカルテにだけ行う（すでにあるひもづけは書き換えない）
-- =============================================================================

-- アカウントの名前（メールアドレス）が会員番号の形なら、同じ番号のカルテに、ひもづける
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;

  if new.email ~* '^tnk-[0-9]{4,}@member\.toneka\.jp$' then
    update public.clients
       set user_id = new.id
     where code = upper(split_part(new.email, '@', 1))
       and user_id is null
       and not exists (select 1 from public.clients c2 where c2.user_id = new.id);
  end if;
  return new;
end;
$$;

-- カルテを作ったとき、同じ番号のアカウントがすでにあれば、ひもづける
create function public.link_client_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare u uuid;
begin
  if new.user_id is null then
    select id into u from auth.users
     where lower(email) = lower(new.code) || '@member.toneka.jp'
       and not exists (select 1 from public.clients c2 where c2.user_id = auth.users.id);
    if u is not null then
      new.user_id := u;
    end if;
  end if;
  return new;
end;
$$;

create trigger clients_link_on_insert
  before insert on public.clients
  for each row execute function public.link_client_on_insert();
