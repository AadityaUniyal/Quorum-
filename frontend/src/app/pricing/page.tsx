import React from 'react';
import type { Metadata } from 'next';
import { ArrowUpRight, Plus } from 'lucide-react';
import { SiteNav } from '@/components/marketing/SiteNav';
import { Closing } from '@/components/marketing/Closing';
import { AuthDialog } from '@/components/marketing/AuthDialog';
import { EVAL_URL } from '@/components/marketing/Results';
import { SignupButton } from '@/components/pricing/SignupButton';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Quorum is free while it is in preview, and open source under the MIT licence so you can run it on your own servers.',
  alternates: { canonical: '/pricing' },
};

const REPO = 'https://github.com/AadityaUniyal/Quorum-';
const DEPLOY_URL = `${REPO}/blob/main/DEPLOY.md`;
const LICENSE_URL = `${REPO}/blob/main/LICENSE`;

/** Only features that exist in this repository. Keep in step with the backend before adding a line. */
const FEATURES = [
  { title: 'PDFs, images and Word files', body: 'Upload invoices and receipts as PDF, PNG, JPEG, TIFF or DOCX. Scans and photos are read with OCR.' },
  { title: 'Every value located on the page', body: 'Each extracted field points back to where it is printed, drawn over the original page.' },
  { title: 'Arithmetic re-checked', body: 'Subtotal, tax and total are recomputed from the document, and contradictions are flagged.' },
  {
    title: 'Calibrated confidence, per field',
    body: 'Fields it can stand behind are accepted; everything else goes to a review queue for a person.',
  },
  { title: 'Search', body: 'Find documents by what they say, not just by file name.' },
  { title: 'Audit trail', body: 'Uploads, checks, approvals and corrections are recorded with who did them and when.' },
  { title: 'Roles', body: 'Admin, operator, reviewer and viewer, each with its own permissions.' },
  { title: 'Two-factor sign-in', body: 'Optional authenticator-app (TOTP) codes on every account.' },
];

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: 'Will it stay free?',
    a: (
      <>
        Quorum has no billing system and nothing on this site asks for payment details. The hosted preview is a portfolio
        deployment on free-tier hosting, so it may be reset or taken down. Self-hosting does not depend on it.
      </>
    ),
  },
  {
    q: 'Where does my data go?',
    a: (
      <>
        Self-hosted, files, extracted fields and the audit trail live in your own PostgreSQL database. Document text leaves
        your servers only if you configure a Gemini or Groq API key, in which case it is sent to that provider for
        extraction; without a key Quorum uses its built-in rule-based extractor. On the hosted preview, data is stored in
        the preview&rsquo;s database, so do not upload anything confidential there.
      </>
    ),
  },
  {
    q: 'How accurate is it?',
    a: (
      <>
        On 326 held-out real receipts (ICDAR-2019 SROIE), it removed 45.3% of human field checks while staying at least
        98.6% precise on the fields it accepted on its own. Company names were right 60.4% of the time, so they always go
        to a person. These are Malaysian receipts; other documents need their own validation.{' '}
        <a href={EVAL_URL} target="_blank" rel="noreferrer" className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
          Read how it was measured
        </a>
        .
      </>
    ),
  },
  {
    q: 'Can I modify it or use it commercially?',
    a: (
      <>
        Yes. The{' '}
        <a href={LICENSE_URL} target="_blank" rel="noreferrer" className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
          MIT licence
        </a>{' '}
        allows use, modification and redistribution, commercial included, as long as the copyright and licence notice are
        kept. It comes without any warranty.
      </>
    ),
  },
  {
    q: 'Is there support or an uptime guarantee?',
    a: (
      <>
        No. There is no paid support and no SLA. Bugs and questions go to{' '}
        <a href={`${REPO}/issues`} target="_blank" rel="noreferrer" className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
          GitHub issues
        </a>
        .
      </>
    ),
  },
];

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-[15px] leading-relaxed text-zinc-300">
      <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500" aria-hidden />
      <span>{children}</span>
    </li>
  );
}

export default function PricingPage() {
  return (
    <div className="bg-black text-white">
      <SiteNav />

      <section aria-labelledby="pricing-title" className="mx-auto max-w-6xl px-4 pb-20 pt-32 sm:px-6 sm:pb-28 sm:pt-40">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-[13px] font-medium tracking-wide text-[#2997ff]">Pricing</p>
          <h1
            id="pricing-title"
            className="text-balance mt-4 text-[clamp(2.75rem,7vw,5rem)] font-semibold leading-[1] tracking-[-0.03em]"
          >
            Free to use. Free to run yourself.
          </h1>
          <p className="text-pretty mx-auto mt-6 max-w-2xl text-[clamp(1.05rem,2vw,1.25rem)] leading-relaxed text-zinc-400">
            There are no paid plans. Use the hosted preview at no cost, or take the source and run your own copy. Quorum is
            open source under the MIT licence.
          </p>
        </div>

        <div className="mt-16 grid gap-4 lg:grid-cols-2">
          <article aria-labelledby="plan-hosted" className="flex flex-col rounded-3xl border border-white/[0.08] bg-[#0a0a0a] p-7 sm:p-9">
            <h2 id="plan-hosted" className="text-[15px] font-medium text-zinc-400">
              Hosted preview
            </h2>
            <p className="mt-3 text-[56px] font-semibold leading-none tracking-[-0.03em]">Free</p>
            <p className="mt-2 text-[15px] text-zinc-500">while Quorum is in preview · no card asked for</p>
            <ul className="mt-8 space-y-3">
              <Bullet>Create an account and start uploading. Everything listed below is included.</Bullet>
              <Bullet>
                Runs on free-tier hosting: the first request after a quiet spell can take 30 to 60 seconds, and large scans may
                be too much for it.
              </Bullet>
              <Bullet>Meant for trying Quorum on sample documents, not for confidential or customer data.</Bullet>
            </ul>
            <div className="mt-auto pt-10">
              <SignupButton />
            </div>
          </article>

          <article aria-labelledby="plan-self" className="flex flex-col rounded-3xl border border-white/[0.08] bg-[#0a0a0a] p-7 sm:p-9">
            <h2 id="plan-self" className="text-[15px] font-medium text-zinc-400">
              Self-hosted
            </h2>
            <p className="mt-3 text-[56px] font-semibold leading-none tracking-[-0.03em]">MIT</p>
            <p className="mt-2 text-[15px] text-zinc-500">open source · your servers, your database</p>
            <ul className="mt-8 space-y-3">
              <Bullet>The whole application: Next.js frontend, FastAPI backend, PostgreSQL schema and migrations.</Bullet>
              <Bullet>
                A Dockerfile and docker-compose file are included, and DEPLOY.md walks through a Vercel, Render and Neon setup
                step by step.
              </Bullet>
              <Bullet>Works without any API key using the built-in rule-based extractor; add a Gemini or Groq key if you want an LLM in the loop.</Bullet>
            </ul>
            <div className="mt-auto flex flex-col gap-3 pt-10 sm:flex-row">
              <a
                href={REPO}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center justify-center gap-1 rounded-full border border-white/15 px-6 text-[15px] text-white hover:bg-white/5"
              >
                View on GitHub <ArrowUpRight className="h-4 w-4" />
              </a>
              <a
                href={DEPLOY_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center justify-center gap-1 rounded-full px-4 text-[15px] text-[#2997ff] hover:underline"
              >
                Read DEPLOY.md <ArrowUpRight className="h-4 w-4" />
              </a>
            </div>
          </article>
        </div>
      </section>

      <section aria-labelledby="features-title" className="bg-[#f5f5f7] text-[#1d1d1f]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
          <div className="max-w-3xl">
            <p className="text-[13px] font-medium tracking-wide text-[#0066cc]">What you get</p>
            <h2
              id="features-title"
              className="text-balance mt-3 text-[clamp(2.25rem,5.5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.03em]"
            >
              The same software either way.
            </h2>
            <p className="text-pretty mt-5 text-[clamp(1.05rem,2vw,1.25rem)] leading-relaxed text-[#6e6e73]">
              Nothing is held back for a higher tier, because there isn&rsquo;t one.
            </p>
          </div>
          <dl className="mt-14 grid gap-px overflow-hidden rounded-3xl bg-black/[0.08] sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-white p-7">
                <dt className="text-[17px] font-medium leading-snug">{f.title}</dt>
                <dd className="mt-2 text-[14px] leading-relaxed text-[#6e6e73]">{f.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section aria-labelledby="faq-title" className="mx-auto max-w-3xl px-4 py-24 sm:px-6 sm:py-32">
        <h2 id="faq-title" className="text-balance text-[clamp(2rem,4.5vw,3rem)] font-semibold leading-[1.05] tracking-[-0.03em]">
          Questions
        </h2>
        <div className="mt-10 divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {FAQ.map((f) => (
            <details key={f.q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997ff] [&::-webkit-details-marker]:hidden">
                {f.q}
                <Plus className="h-5 w-5 shrink-0 text-zinc-500 transition-transform group-open:rotate-45" aria-hidden />
              </summary>
              <p className="text-pretty pb-6 pr-10 text-[15px] leading-relaxed text-zinc-400">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <Closing />
      <AuthDialog />
    </div>
  );
}
