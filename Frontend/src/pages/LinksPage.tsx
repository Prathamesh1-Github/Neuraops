import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, LayoutGrid, Plus, ArrowRight } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState } from '@/components/common/ui';
import { visibleNav, visibleCreatePages } from '@/lib/navigation';
import { useAuth } from '@/lib/auth';
import { useRunEntryEnabled } from '@/hooks/useRecordingMode';

/** Daily tasks first — the screens people open every shift. */
const DAILY = ['/production-entry', '/productproduction-entry', '/orderupdate', '/rawmaterialstock-entry', '/ordermanagement'];

export default function LinksPage() {
  const { can } = useAuth();
  const runEntry = useRunEntryEnabled();
  const NAV = visibleNav(can, { runEntry });
  const CREATE_PAGES = visibleCreatePages(can);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const match = (t: string, d: string, k?: string) => !query || `${t} ${d} ${k ?? ''}`.toLowerCase().includes(query);

  const groups = useMemo(
    () => NAV.filter((g) => g.title !== 'Overview' || !query).map((g) => ({ ...g, items: g.items.filter((i) => i.path !== '/links' && match(i.title, i.description, `${g.title} ${i.keywords}`)) })).filter((g) => g.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query]
  );
  const creates = CREATE_PAGES.filter((c) => match(c.title, c.description, c.keywords));
  const daily = NAV.flatMap((g) => g.items).filter((i) => DAILY.includes(i.path) && match(i.title, i.description, i.keywords)).sort((a, b) => DAILY.indexOf(a.path) - DAILY.indexOf(b.path));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="All modules" description="Every screen in NeuraOps. Press / or ⌘K anywhere to jump straight to one." icon={LayoutGrid} />
      <div className="relative mb-6 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a screen — e.g. GRN, OEE, invoice" className="h-11 pl-9 text-base" />
      </div>

      {daily.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold">Daily work</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {daily.map((i) => (
              <Link key={i.path} to={i.path} className="group flex flex-col gap-2 rounded-lg border bg-primary p-4 text-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5 focus-visible:-translate-y-0.5">
                <i.icon className="h-5 w-5 opacity-90" />
                <span className="font-medium leading-tight">{i.title}</span>
                <span className="text-xs leading-snug opacity-80">{i.description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <section key={g.title} className="rounded-lg border bg-card shadow-sm">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">{g.title}</h2>
            <ul className="p-1.5">
              {g.items.map((i) => (
                <li key={i.path} className="group relative">
                  <Link to={i.path} className="flex items-start gap-3 rounded-md px-2.5 py-2 hover:bg-accent focus-visible:bg-accent">
                    <i.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-sm font-medium">{i.title}<ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-60" /></span>
                      <span className="block text-xs text-muted-foreground">{i.description}</span>
                    </span>
                  </Link>
                  {i.createPath && (
                    <Link to={i.createPath} aria-label={`Add to ${i.title}`} className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-background hover:text-primary group-hover:opacity-100 focus-visible:opacity-100">
                      <Plus className="h-4 w-4" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {creates.length > 0 && (
          <section className="rounded-lg border border-dashed bg-card/60">
            <h2 className="border-b border-dashed px-4 py-3 text-sm font-semibold">Add master data</h2>
            <ul className="p-1.5">
              {creates.map((c) => (
                <li key={c.path}>
                  <Link to={c.path} className="flex items-center gap-3 rounded-md px-2.5 py-2 text-sm hover:bg-accent">
                    <Plus className="h-4 w-4 text-primary" />{c.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {!groups.length && !creates.length && !daily.length && <EmptyState title="No screen matches that" description="Try a shorter word, like “order” or “stock”." />}
    </div>
  );
}
