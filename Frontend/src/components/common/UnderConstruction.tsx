import { Link } from 'react-router-dom';
import { Construction, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/common/ui';
import { cn } from '@/lib/utils';

/**
 * The one page for functionality this release of NeuraOps does not offer: a module the server marks as not
 * released, or a catalogued report that is not built. The server refuses the same requests; this page only
 * explains, so a typed URL never lands on a broken or half-working screen.
 *
 * `expected` is shown only when an approved date exists. Never pass an estimate.
 */
export function UnderConstruction({
  name,
  planned,
  expected,
  icon: Icon = Construction,
  className,
}: {
  name: string;
  planned?: string | null;
  expected?: string | null;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <section
      aria-labelledby="under-construction-title"
      data-testid="under-construction"
      className={cn('mx-auto mt-12 max-w-xl rounded-lg border bg-card p-8 text-center shadow-sm', className)}
    >
      <Icon className="mx-auto h-9 w-9 text-muted-foreground/70" aria-hidden />
      <StatusBadge status="Under construction" tone="muted" className="mt-4" />
      <h1 id="under-construction-title" className="mt-3 text-lg font-semibold">{name}</h1>
      {planned && <p className="mt-2 text-sm text-muted-foreground">{planned}</p>}
      <p className="mt-4 text-sm">
        {name} is not available in the current release of NeuraOps. Nothing you have recorded is affected.
      </p>
      {expected && <p className="mt-2 text-sm text-muted-foreground">Expected: {expected}</p>}
      <Button asChild className="mt-6">
        <Link to="/">Back to Dashboard</Link>
      </Button>
    </section>
  );
}
