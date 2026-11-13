import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, History, Loader2, Save, AlertCircle, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';

export interface SectionMeta {
  id: string;
  title: string;
  /** Section has all its required fields filled. */
  complete?: boolean;
  /** Section contains a field with an error. */
  hasError?: boolean;
}

interface DraftState {
  savedAt: number | null;
  restored: boolean;
  dirty: boolean;
  submitting: boolean;
  discardDraft: () => void;
}

interface FormShellProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  sections: SectionMeta[];
  draft: DraftState;
  /** Return false when validation failed (the page scrolls to the first error). */
  onSubmit: () => Promise<boolean | void> | boolean | void;
  submitLabel: string;
  cancelTo?: string;
  /** Extra content in the right-hand column under the section list (totals, previews). */
  aside?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  loading?: boolean;
}

function useNow(interval = 20000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), interval);
    return () => window.clearInterval(t);
  }, [interval]);
  return now;
}

function ago(ts: number, now: number) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function scrollToFirstError() {
  window.setTimeout(() => {
    const el = document.querySelector('[data-field-error="true"]');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el.querySelector('input,button,textarea') as HTMLElement | null)?.focus({ preventScroll: true });
    }
  }, 50);
}

export function FormShell({
  title, description, icon, sections, draft, onSubmit, submitLabel, cancelTo, aside, headerActions, children, loading,
}: FormShellProps) {
  const navigate = useNavigate();
  const now = useNow();
  const [active, setActive] = useState(sections[0]?.id);
  const formRef = useRef<HTMLFormElement>(null);

  // Highlight the section in view.
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(`section-${s.id}`)).filter(Boolean) as HTMLElement[];
    if (!els.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id.replace('section-', ''));
      },
      { rootMargin: '-20% 0px -60% 0px' }
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [sections.map((s) => s.id).join(','), loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (draft.submitting) return;
    const ok = await onSubmit();
    if (ok === false) scrollToFirstError();
  };

  // Ctrl/⌘ + S saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const done = sections.filter((s) => s.complete).length;

  const jump = (id: string) => {
    document.getElementById(`section-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActive(id);
  };

  return (
    <div className="mx-auto w-full max-w-6xl pb-24">
      <PageHeader title={title} description={description} icon={icon} actions={headerActions} />

      {draft.restored && (
        <div className="mb-5 flex flex-col gap-3 rounded-lg border border-primary/30 bg-accent/60 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <History className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              We restored the entry you didn't finish{draft.savedAt ? ` (saved ${ago(draft.savedAt, now)})` : ''}. Carry on where you left off.
            </span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={draft.discardDraft}>
            Start over
          </Button>
        </div>
      )}

      {/* Mobile section chips */}
      {sections.length > 1 && (
        <div className="scrollbar-thin -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 lg:hidden">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => jump(s.id)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium',
                active === s.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground'
              )}
            >
              {s.hasError ? <AlertCircle className="h-3.5 w-3.5 text-destructive" /> : s.complete ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
              {s.title}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
        <form
          ref={formRef}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="min-w-0 space-y-5"
        >
          {loading ? (
            <div className="flex h-64 items-center justify-center rounded-lg border bg-card text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
            </div>
          ) : (
            children
          )}

          {/* Sticky action bar */}
          <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:mx-0 sm:rounded-lg sm:border sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                {draft.savedAt ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    Draft saved {ago(draft.savedAt, now)} — safe to leave and come back
                  </>
                ) : draft.dirty ? (
                  <>Saving draft…</>
                ) : (
                  <>Your entry is saved as a draft while you type</>
                )}
              </div>
              <div className="flex items-center gap-2">
                {cancelTo && (
                  <Button type="button" variant="ghost" onClick={() => navigate(cancelTo)}>
                    Cancel
                  </Button>
                )}
                <Button type="submit" disabled={draft.submitting || loading} className="min-w-[9rem]">
                  {draft.submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  {submitLabel}
                </Button>
              </div>
            </div>
          </div>
        </form>

        <aside className="hidden lg:block">
          <div className="sticky top-4 space-y-4">
            {sections.length > 1 && (
              <nav aria-label="Form sections" className="rounded-lg border bg-card p-3">
                <div className="mb-2 flex items-center justify-between px-1 text-xs text-muted-foreground">
                  <span>Sections</span>
                  <span className="tabular-nums">{done}/{sections.length} complete</span>
                </div>
                <ol className="space-y-0.5">
                  {sections.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => jump(s.id)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                          active === s.id ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        )}
                      >
                        {s.hasError ? (
                          <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                        ) : s.complete ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <Circle className="h-4 w-4 shrink-0 opacity-40" />
                        )}
                        <span className="truncate">{s.title}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            {aside}
            <p className="px-1 text-xs text-muted-foreground">
              Press <kbd className="rounded border bg-muted px-1 font-sans">Ctrl</kbd> + <kbd className="rounded border bg-muted px-1 font-sans">S</kbd> to save.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function FormSection({ id, title, description, icon: Icon, children, actions }: {
  id: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section id={`section-${id}`} className="scroll-mt-4 rounded-lg border bg-card shadow-sm">
      <header className="flex items-start justify-between gap-3 border-b px-5 py-3.5">
        <div className="flex items-start gap-3">
          {Icon && (
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
              <Icon className="h-4 w-4" />
            </span>
          )}
          <div>
            <h2 className="text-base font-semibold leading-tight">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
        {actions}
      </header>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
}
