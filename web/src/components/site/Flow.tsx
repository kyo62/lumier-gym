import { Container, SectionHeading } from './primitives';
import { Reveal } from './Reveal';
import { flow, sections } from '@/config/site';

export function Flow() {
  return (
    <section id="flow" className="scroll-mt-20 border-t border-line bg-sand py-20 sm:py-28">
      <Container>
        <Reveal>
          <SectionHeading
            eyebrow={sections.flow.eyebrow}
            title={sections.flow.title}
            lead={sections.flow.lead}
          />
        </Reveal>

        <ol className="mx-auto mt-16 max-w-2xl">
          {flow.map((step, i) => (
            <li key={step.title} className="relative flex gap-6 pb-10 last:pb-0 sm:gap-8">
              {/* 縦のガイドライン（最後の項目には引かない） */}
              {i < flow.length - 1 ? (
                <span aria-hidden className="absolute top-10 bottom-0 left-[19px] w-px bg-line" />
              ) : null}
              <span className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface font-serif text-xs text-brass tnum">
                {i + 1}
              </span>
              <Reveal delay={i * 70} className="flex-1 pt-1.5">
                <h3 className="text-base">{step.title}</h3><img src={step.image} alt={step.imageAlt} className="mt-4 aspect-[16/10] w-full rounded-lg object-cover" />
                <p className="mt-3 whitespace-pre-line text-sm leading-7 text-muted [text-wrap:pretty]">{step.body}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
