'use client';

import { useState } from 'react';

import { FailedPollStrip } from '@/components/FailedPollStrip';
import { Freshness } from '@/components/Freshness';
import { ListHeader } from '@/components/ListHeader';
import { ListRow } from '@/components/ListRow';
import { OptionRow } from '@/components/OptionRow';
import { OwnerSquare } from '@/components/OwnerSquare';
import { avatarStyles } from '@/lib/owner';
import { RepoTag, RepoTagOverflow } from '@/components/RepoTag';
import { Sheet } from '@/components/Sheet';
import { STATE_LABEL, StateGlyph } from '@/components/StateGlyph';
import { Field } from '@/components/form/Field';
import { Footnote } from '@/components/form/Footnote';
import { PrimaryCta } from '@/components/form/PrimaryCta';
import { SecondaryCta } from '@/components/form/SecondaryCta';
import { SectionHeader } from '@/components/form/SectionHeader';
import { Select } from '@/components/form/Select';
import { TextInput } from '@/components/form/TextInput';
import { REPO_HUE_CLASS, type ItemState, type ListItem, type RepoHue } from '@/lib/design';

/*
 * Frame 0 — Foundations, reproduced against fixtures.
 *
 * This route is the review surface for the design system. It is a dev aid, not a product surface:
 * nothing here reads real data, and it is not served in production (`page.tsx`).
 */

const ROWS: ListItem[] = [
  {
    id: '1',
    title: 'Design the cockpit screens across all three phases',
    number: 1,
    repo: 'oparna',
    hue: 3,
    owner: { login: 'alice', initials: 'AL', avatar: null },
    url: '#',
  },
  {
    id: '2',
    title: 'Add a dark mode toggle to the settings page',
    number: 7,
    repo: 'widgets',
    hue: 6,
    owner: { login: 'bob', initials: 'BO', avatar: null },
    url: '#',
  },
];

const MERGED_PR: ListItem = {
  id: '3',
  title: 'Mirror issues and PRs straight from repos',
  number: 80,
  repo: 'oparna',
  hue: 3,
  owner: null,
  author: { login: 'alice', initials: 'AL', avatar: null },
  url: '#',
  kind: 'PullRequest',
  state: 'MERGED',
};

const LONG_ROW: ListItem = {
  id: '5',
  title:
    'A deliberately long title that has to wrap onto a second line without the repo name, dot or owner square giving up any of their position',
  number: 1234,
  repo: 'storefront-admin',
  hue: 4,
  owner: null,
  url: '#',
};

const REPOS: { name: string; hue: RepoHue }[] = [
  { name: 'dotfiles', hue: 1 },
  { name: 'api', hue: 2 },
  { name: 'oparna', hue: 3 },
  { name: 'storefront', hue: 4 },
  { name: 'notes', hue: 5 },
  { name: 'widgets', hue: 6 },
  { name: 'docs', hue: 7 },
  { name: 'tools', hue: 8 },
];

const SURFACES = [
  ['bg', '#0E1317', 'bg-bg'],
  ['surface', '#161E25', 'bg-surface'],
  ['surface-sunken', '#1B242C', 'bg-surface-sunken'],
  ['raised', '#26313A', 'bg-raised'],
  ['border', '#232E37', 'bg-border'],
  ['border-strong', '#2E3A44', 'bg-border-strong'],
] as const;

const INKS = [
  ['text', '#E6EDF3', 'bg-text'],
  ['text-dim', '#8896A4', 'bg-text-dim'],
  ['text-faint', '#5D6D7C', 'bg-text-faint'],
  ['accent', '#2DD4BF', 'bg-accent'],
  ['accent-soft', '#2DD4BF1F', 'bg-accent-soft'],
] as const;

const EXCEPTIONS = [
  ['st-neutral', '#A7B4C0', 'bg-st-neutral'],
  ['st-unknown', '#C4A0F5', 'bg-st-unknown'],
  ['st-offboard', '#FFB86B', 'bg-st-offboard'],
  ['p0', '#FF8B84', 'bg-p0'],
  ['p1', '#FFB86B', 'bg-p1'],
  ['p2', '#9FB3C8', 'bg-p2'],
] as const;

const STATES: ItemState[] = ['open', 'draft', 'done', 'not_planned', 'merged', 'closed'];

function Section({
  title,
  blurb,
  children,
}: {
  title: string;
  blurb?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-[12px] border-t border-border pt-[20px]">
      <div>
        <h2 className="text-[11px] font-medium tracking-[0.7px] text-text-dim uppercase">{title}</h2>
        {blurb ? (
          <p className="mt-[4px] max-w-[560px] text-[12px] leading-[1.45] text-text-faint">
            {blurb}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Swatch({ name, hex, cls }: { name: string; hex: string; cls: string }) {
  return (
    <div className="flex flex-col gap-[5px]">
      <div className={`h-[42px] w-[86px] rounded-[6px] border border-border ${cls}`} />
      <div>
        <div className="text-[11px] font-medium text-text">{name}</div>
        <div className="font-mono text-[10px] text-text-faint">{hex}</div>
      </div>
    </div>
  );
}

/** A phone-width slab, so list components are judged at the width they were designed for. */
function Phone({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-[390px] max-w-full overflow-hidden rounded-[10px] border border-border">
      {children}
    </div>
  );
}

/**
 * A stand-in picture for the Owner specimens.
 *
 * Inline rather than fetched: this page must render with no network and no database, and the point
 * is to show the drawn shape, not a particular person.
 */
const SPECIMEN_OWNER = {
  login: 'alice',
  initials: 'AL',
  avatar:
    'data:image/svg+xml;base64,' +
    btoa(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
        '<rect width="64" height="64" fill="#2E3A44"/>' +
        '<circle cx="32" cy="25" r="12" fill="#8896A4"/>' +
        '<path d="M8 64c0-13 11-22 24-22s24 9 24 22z" fill="#8896A4"/>' +
        '</svg>',
    ),
};

export function Fixtures() {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <main className="mx-auto flex w-full max-w-[900px] flex-col gap-[28px] px-[20px] py-[32px]">
      <header>
        <h1 className="text-[28px] font-bold tracking-[-0.4px]">oparna — foundations</h1>
        <p className="mt-[6px] max-w-[620px] text-[12px] leading-[1.45] text-text-dim">
          Dark, dense, instrument-panel. Frame 0 reproduced against fixtures — open this beside{' '}
          <span className="font-mono">design/exports/00-foundations.png</span>. Colour identifies the
          repo and nothing else; teal is interaction; elevation is lightness, never shadow.
        </p>
      </header>

      <Section
        title="Surface & elevation"
        blurb="On dark a drop shadow separates nothing. Four steps: the app, the inset band, the sheet above it, and the raised segment of a segmented control. A sheet reads as in front because it is lighter than what it covers."
      >
        <div className="flex flex-wrap gap-[12px]">
          {SURFACES.map(([n, h, c]) => (
            <Swatch key={n} name={n} hex={h} cls={c} />
          ))}
        </div>
      </Section>

      <Section
        title="Text & accent"
        blurb="One accent, used for the current thing and for links out. Never for status."
      >
        <div className="flex flex-wrap gap-[12px]">
          {INKS.map(([n, h, c]) => (
            <Swatch key={n} name={n} hex={h} cls={c} />
          ))}
        </div>
      </Section>

      <Section
        title="Repo colour"
        blurb="Eight identity hues, one per repo — stored, or derived from its name. The only strong hue in a list — a dot on a row and on its repo chip."
      >
        <div className="flex flex-wrap gap-[12px]">
          {REPOS.map((r) => (
            <div key={r.name} className="flex flex-col gap-[6px]">
              <RepoTag name={r.name} hue={r.hue} />
              <div className="flex items-center gap-[6px] pl-[2px]">
                {/* Static map, not a template string — Tailwind's JIT cannot see a built class name. */}
                <span
                  className={`inline-block h-[6px] w-[6px] rounded-full ${REPO_HUE_CLASS[r.hue]}`}
                />
                <span className="font-mono text-[10px] text-text-dim">{r.name}</span>
              </div>
            </div>
          ))}
          <div className="flex items-end">
            <RepoTagOverflow count={3} />
          </div>
        </div>
      </Section>

      <Section
        title="Exception & priority"
        blurb="Purple is reserved for “we don’t recognise this”, amber for “this needs you”. Neither is ever the only signal — shape carries it too."
      >
        <div className="flex flex-wrap gap-[12px]">
          {EXCEPTIONS.map(([n, h, c]) => (
            <Swatch key={n} name={n} hex={h} cls={c} />
          ))}
        </div>
      </Section>

      <Section title="Type — Inter, with JetBrains Mono for machine strings">
        <div className="flex flex-col gap-[8px]">
          <div className="flex items-baseline justify-between gap-[16px]">
            <span className="text-[20px] font-bold tracking-[-0.2px]">Machine</span>
            <span className="text-[11px] text-text-faint">20 / 700 — screen title</span>
          </div>
          <div className="flex items-baseline justify-between gap-[16px]">
            <span className="text-[14px] leading-[1.35]">
              Design the cockpit screens across all three phases
            </span>
            <span className="shrink-0 text-[11px] text-text-faint">
              14 / 400 — list row title, the one thing you came to read
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-[16px]">
            <span className="text-[13px] font-medium">Everything · Close · Create issue</span>
            <span className="shrink-0 text-[11px] text-text-faint">13 / 500 — controls</span>
          </div>
          <div className="flex items-baseline justify-between gap-[16px]">
            <span className="font-mono text-[11px] text-text-dim">
              dotfiles#37 · as of 40s ago
            </span>
            <span className="shrink-0 text-[11px] text-text-faint">11 — eyebrow, meta</span>
          </div>
          <div className="flex items-baseline justify-between gap-[16px]">
            <span className="text-[10px] font-bold tracking-[1.3px] uppercase">In progress</span>
            <span className="shrink-0 text-[11px] text-text-faint">10 / 700 — group labels</span>
          </div>
        </div>
      </Section>

      <Section
        title="State — GitHub's own, separated by shape"
        blurb="Since #71 there is no board status: an item is open, or done / not planned, or — for a PR — merged or closed unmerged. Shape carries the meaning, so merged and closed never read alike without colour."
      >
        <div className="flex flex-wrap gap-x-[28px] gap-y-[10px]">
          {STATES.map((s) => (
            <div key={s} className="flex items-center gap-[7px]">
              <StateGlyph state={s} size={14} />
              <span className="text-[13px]">{STATE_LABEL[s]}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="The row"
        blurb="Two lines. The number rides at the end of the title inside the same text block, so the whole thing wraps as one paragraph — the cost is that the number can’t be tinted separately. Beneath: the repo as a dot plus a monospace name, and the owner as a two-letter square. A PR that is not plainly open says so — merged, closed or draft."
      >
        <Phone>
          {ROWS.map((r) => (
            <ListRow key={r.id} item={r} />
          ))}
          <ListRow item={MERGED_PR} context={{ showAuthor: true }} />
        </Phone>
        <p className="text-[11px] text-text-faint">
          Under width pressure the title wraps and nothing else gives — including an unassigned owner:
        </p>
        <Phone>
          <ListRow item={LONG_ROW} />
        </Phone>
      </Section>

      <Section
        title="Owner"
        blurb="The assignee, as their mirrored picture on the right of the row and an editable field in the issue; nothing at all when nobody is assigned. The two-letter square survives only as the fallback before a picture has been fetched. This is data about the item, not an account affordance — there is still no account menu, no user switcher and no tenancy anywhere in the app."
      >
        {/*
          A specimen picture, so the page that exists to show what components draw actually draws
          the primary path. The real one comes off the mirror as a data URI; this is a stand-in of
          the same shape, declared the same way — once, as a class the row references.
        */}
        <style dangerouslySetInnerHTML={{ __html: avatarStyles([SPECIMEN_OWNER]) }} />
        <div className="flex items-center gap-[20px]">
          <div className="flex items-center gap-[8px]">
            <OwnerSquare owner={SPECIMEN_OWNER} />
            <span className="text-[11px] text-text-faint">assigned, in a row</span>
          </div>
          <div className="flex items-center gap-[8px]">
            <OwnerSquare owner={SPECIMEN_OWNER} size="sheet" />
            <span className="text-[11px] text-text-faint">in the issue sheet</span>
          </div>
          <div className="flex items-center gap-[8px]">
            <OwnerSquare owner={{ login: 'alice', initials: 'AL', avatar: null }} />
            <span className="text-[11px] text-text-faint">assigned, not yet mirrored</span>
          </div>
          <div className="flex items-center gap-[8px]">
            <OwnerSquare owner={null} />
            <span className="text-[11px] text-text-faint">unassigned — draws nothing</span>
          </div>
        </div>
      </Section>

      <Section
        title="Freshness"
        blurb="The list is a mirror, so it always says how old it is. A failed poll never blanks or hides the list — it says so and keeps showing the last good read."
      >
        <div className="flex flex-col gap-[10px]">
          <Freshness freshness={{ state: 'fresh', label: 'as of 40s ago' }} />
          <Freshness freshness={{ state: 'stale', label: 'as of 6m ago' }} />
        </div>
        <Phone>
          <FailedPollStrip onRetry={() => undefined} />
        </Phone>
      </Section>

      <Section
        title="The shell"
        blurb="Four destinations. Issues and PRs are separate tabs, not a control inside one list — they are different lifecycles and the commission is explicit that they never mix. PRs carries a count because a PR waiting on you is the one thing in this app that is genuinely time-sensitive. Machine and Settings complete the set."
      >
        <Phone>
          <ListHeader title="Issues" freshness={{ state: 'fresh', label: 'as of 40s ago' }} />
        </Phone>
      </Section>

      <Section
        title="Sheet chrome"
        blurb="A sheet is lighter than what it covers and carries a 1px top edge — that is the whole elevation cue, with no shadow. Inputs invert it by sitting at the app background, so they read as recessed."
      >
        <div className="flex flex-col gap-[10px]">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="w-fit rounded-[7px] border border-border-strong px-[11px] py-[6px] text-[12px] font-semibold text-text-dim"
          >
            Open the sheet
          </button>
          <div className="relative h-[520px] w-[390px] max-w-full overflow-hidden rounded-[10px] border border-border bg-bg">
            <div className="p-[16px] text-[12px] text-text-faint">
              Content the sheet covers — note the sheet is lighter than this.
            </div>
            {sheetOpen ? (
              <Sheet title="New issue" onClose={() => setSheetOpen(false)} position="absolute">
                <SectionHeader>Where it goes</SectionHeader>
                <div className="flex flex-col gap-[14px] px-[16px] pt-[16px] pb-[4px]">
                  <Field label="Repo" caption="acme/dotfiles">
                    <Select value="dotfiles" />
                  </Field>
                  <Field label="Title">
                    <TextInput placeholder="Optional" defaultValue="Add a /feedback shortcut" />
                  </Field>
                </div>
                <Footnote>The repos oparna shows, most recently active first.</Footnote>
                <div className="flex flex-col gap-[9px] px-[16px] pt-[14px]">
                  <PrimaryCta label="Create issue" />
                  <SecondaryCta label="Open on GitHub" />
                </div>
              </Sheet>
            ) : null}
          </div>
        </div>
      </Section>

      <Section title="Option rows">
        <Phone>
          <OptionRow label="Open" glyph={<StateGlyph state="open" size={14} />} />
          <OptionRow label="Done" selected glyph={<StateGlyph state="done" size={14} />} />
          <OptionRow label="api-worker" multi />
          <OptionRow label="api-web" multi selected />
        </Phone>
      </Section>
    </main>
  );
}
