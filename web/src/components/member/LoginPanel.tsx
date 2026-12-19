'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/member/api';
import { DEMO_CODE } from '@/lib/member/demoApi';
import { isPlausibleEmail, normalizeCode, normalizeMemberNo } from '@/lib/member/inputs';
import { site } from '@/config/site';
import { Button, Field, Notice, inputClass, useSubmit } from './ui';

const RESEND_SECONDS = 60;

/**
 * ログイン画面。ふだんは「会員番号＋パスワード」。メールアドレスのご登録がある方（施術者など）は、
 * メールに届く数字のコードを入力する方式でも入れる。
 *
 * メールのリンクをタップする方式にしていないのは、iPhone で「ホーム画面に追加」した
 * アプリの中では、メールのリンクがアプリではなく Safari で開いてしまい、
 * ログインがアプリ側に引き継がれないため。コードなら、アプリの中で完結する。
 */
export function LoginPanel() {
  const [mode, setMode] = useState<'number' | 'email'>('number');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const send = useSubmit();
  const verify = useSubmit();
  const codeRef = useRef<HTMLInputElement>(null);

  // 再送までの待ち時間を数える
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);

  const requestCode = async () => {
    if (!isPlausibleEmail(email)) {
      send.setError('メールアドレスを確認してください。');
      return;
    }
    const ok = await send.run(() => api.requestCode(email), '');
    if (ok) {
      setStep('code');
      setWait(RESEND_SECONDS);
    }
  };

  const submitCode = async () => {
    const normalized = normalizeCode(code);
    if (!normalized) {
      verify.setError('メールに届いた数字のコードを入力してください。');
      return;
    }
    // 成功すると、認証状態の変化を MemberApp が受け取って画面が切り替わる
    await verify.run(() => api.verifyCode(email, normalized), '');
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-14">
      <div className="mb-10 text-center">
        <p className="font-serif text-2xl tracking-[0.24em]">{site.name}</p>
        <p className="mt-2 text-[10px] tracking-[0.3em] text-brass uppercase">Member</p>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-6">
        {mode === 'number' ? (
          <NumberForm onSwitch={() => setMode('email')} />
        ) : step === 'email' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void requestCode();
            }}
            // ブラウザ標準の検証は英語や不統一の表示になるため、こちらの日本語の案内に統一する
            noValidate
            className="space-y-5"
          >
            <div>
              <h1 className="text-lg">会員ページにログイン</h1>
              <p className="mt-3 text-xs leading-6 text-muted">
                ご登録のメールアドレスに、ログイン用の数字のコードをお送りします。パスワードは不要です。
              </p>
            </div>
            <Field label="メールアドレス" htmlFor="email">
              <input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
                placeholder="you@example.com"
              />
            </Field>
            {send.error ? <Notice tone="error">{send.error}</Notice> : null}
            <Button type="submit" disabled={send.busy} className="w-full">
              {send.busy ? '送信しています…' : 'コードを送る'}
            </Button>
            <button type="button" className="block w-full text-center text-xs text-muted underline underline-offset-4 hover:text-ink" onClick={() => setMode('number')}>
              会員番号とパスワードでログインする
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitCode();
            }}
            className="space-y-5"
          >
            <div>
              <h1 className="text-lg">コードを入力</h1>
              <p className="mt-3 text-xs leading-6 text-muted">
                {email} 宛に、数字のコードをお送りしました。メールが届かないときは、迷惑メールフォルダもご確認ください。
              </p>
            </div>
            <Field label="ログイン用コード" htmlFor="code">
              <input
                ref={codeRef}
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={`${inputClass} text-center font-mono text-xl tracking-[0.35em]`}
                placeholder="123456"
                maxLength={12}
              />
            </Field>
            {verify.error ? <Notice tone="error">{verify.error}</Notice> : null}
            <Button type="submit" disabled={verify.busy} className="w-full">
              {verify.busy ? '確認しています…' : 'ログイン'}
            </Button>
            <div className="flex items-center justify-between text-xs text-muted">
              <button
                type="button"
                className="underline underline-offset-4 hover:text-ink"
                onClick={() => {
                  setStep('email');
                  setCode('');
                  verify.setError(null);
                }}
              >
                メールアドレスを直す
              </button>
              <button
                type="button"
                disabled={wait > 0 || send.busy}
                className="underline underline-offset-4 hover:text-ink disabled:no-underline disabled:opacity-50"
                onClick={async () => {
                  if (await send.run(() => api.requestCode(email), '')) setWait(RESEND_SECONDS);
                }}
              >
                {wait > 0 ? `コードを再送（${wait}秒後）` : 'コードを再送する'}
              </button>
            </div>
            {send.error ? <Notice tone="error">{send.error}</Notice> : null}
          </form>
        )}
      </div>

      {api.mode === 'demo' ? (
        <Notice tone="warn" className="mt-5">
          <b>デモモードです。</b>
          会員番号（例：<span className="font-mono">TNK-0001</span>）でも、メールアドレスでも、コード／パスワードは <b className="font-mono">{DEMO_CODE}</b> で入れます。
          <br />
          <span className="font-mono">admin</span> で始まるメールアドレスだと、施術者メニューも確認できます。
        </Notice>
      ) : (
        <p className="mt-6 text-center text-[11px] leading-6 text-muted">
          会員ページは、ご入会中の方のためのページです。
          <br />
          ログインできないときは、サロンまでお問い合わせください。
        </p>
      )}

      <p className="mt-8 text-center text-xs text-muted">
        <Link href="/" className="underline underline-offset-4 hover:text-ink">
          {site.name} のホームページへ
        </Link>
      </p>
    </div>
  );
}

/** 会員番号＋パスワードでログインする */
function NumberForm({ onSwitch }: { onSwitch: () => void }) {
  const [no, setNo] = useState('');
  const [password, setPassword] = useState('');
  const run = useSubmit();

  const submit = async () => {
    if (!normalizeMemberNo(no)) {
      run.setError('会員番号を確認してください（例：TNK-123456）。');
      return;
    }
    if (!password) {
      run.setError('パスワードを入力してください。');
      return;
    }
    // 成功すると、認証状態の変化を MemberApp が受け取って画面が切り替わる
    await run.run(() => api.signInWithMemberNo(no, password), '');
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
      className="space-y-5"
    >
      <div>
        <h1 className="text-lg">会員ページにログイン</h1>
        <p className="mt-3 text-xs leading-6 text-muted">サロンからお渡しした、会員番号とパスワードを入力してください。</p>
      </div>
      <Field label="会員番号" htmlFor="member-no">
        <input
          id="member-no"
          autoComplete="username"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          value={no}
          onChange={(e) => setNo(e.target.value)}
          className={`${inputClass} font-mono tracking-wider`}
          placeholder="TNK-123456"
        />
      </Field>
      <Field label="パスワード" htmlFor="member-password">
        <input
          id="member-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
      </Field>
      {run.error ? <Notice tone="error">{run.error}</Notice> : null}
      <Button type="submit" disabled={run.busy} className="w-full">
        {run.busy ? '確認しています…' : 'ログイン'}
      </Button>
      <button type="button" className="block w-full text-center text-xs text-muted underline underline-offset-4 hover:text-ink" onClick={onSwitch}>
        メールアドレスでログインする
      </button>
      <p className="text-center text-[11px] leading-6 text-muted">パスワードを忘れたときは、サロンまでご連絡ください。</p>
    </form>
  );
}
