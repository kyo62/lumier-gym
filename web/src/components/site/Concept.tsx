import { Container, SectionHeading } from './primitives';
import { Reveal } from './Reveal';
import { concerns, brand, site, sections } from '@/config/site';

export function Concept() {
  return (
    <section id="concept" className="scroll-mt-20 border-t border-line bg-sand py-20 sm:py-28">
      <Container>
        <Reveal>
          <SectionHeading
            eyebrow={sections.concept.eyebrow}
            title={sections.concept.title}
            lead={sections.concept.lead}
          />
        </Reveal>

        {/* お悩みチェック */}
        <Reveal className="mx-auto mt-16 max-w-2xl rounded-lg border border-line bg-surface p-8 sm:p-10">
          <p className="text-center text-sm tracking-wider text-muted">{sections.concept.concernsTitle}</p>
          <ul className="mt-7 space-y-4">
            {concerns.map((concern) => (
              <li key={concern} className="flex items-start gap-3.5 text-sm leading-7 sm:text-[0.95rem]">
                <span
                  aria-hidden
                  className="mt-2.5 block size-1.5 shrink-0 rotate-45 border border-brass"
                />
                {concern}
              </li>
            ))}
          </ul>
        </Reveal>

        <div className="mx-auto mt-14 grid max-w-3xl grid-cols-2 gap-4 sm:gap-6">
          <figure className="overflow-hidden rounded-2xl border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/photos/session-wall.jpg" alt="壁を使って姿勢と身体の使い方を確認するセッション" className="aspect-[9/16] w-full object-cover" />
            <figcaption className="bg-surface px-4 py-3 text-[11px] leading-5 text-muted">姿勢と身体の使い方を、一緒に確認します。</figcaption>
          </figure>
          <figure className="overflow-hidden rounded-2xl border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/photos/session-check.jpg" alt="自分のペースで姿勢を整える練習の様子" className="aspect-[9/16] w-full object-cover" />
            <figcaption className="bg-surface px-4 py-3 text-[11px] leading-5 text-muted">自分で整えられるよう、練習を重ねます。</figcaption>
          </figure>
        </div>

        {/* 屋号の由来 */}
        <Reveal delay={100} className="mx-auto mt-14 max-w-xl text-center">
          <p className="text-[11px] tracking-[0.3em] text-brass uppercase">Name</p>
          <p className="mt-5 font-serif text-xl tracking-[0.1em]">
            {site.name}
            <span className="ml-3 text-xs tracking-[0.2em] text-muted">{site.nameKana}</span>
          </p>
          <p className="mt-4 font-serif text-base text-brass">{brand.originTitle}</p>
          <div className="mt-5 space-y-2 text-sm leading-8 text-muted">
            {brand.originBody.map((line) => (
              <p key={line} className="whitespace-pre-line">{line}</p>
            ))}
          </div>
          
        <img src="/brand/d2-logo.svg" alt="TONEKAのロゴ" className="mx-auto mt-8 h-12 w-auto" /><p className="mt-4 text-left text-sm leading-8 text-muted">{brand.logoMeaning}</p></Reveal>
      </Container>
    </section>
  );
}
