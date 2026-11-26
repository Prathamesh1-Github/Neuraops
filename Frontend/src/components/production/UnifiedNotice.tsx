import { Link } from 'react-router-dom';
import { ClipboardPen, Lock, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, LoadingState } from '@/components/common/ui';

/**
 * D8 slice 7: a legacy production entry screen of a company in unified mode. Production is recorded with the
 * production run entry; the records saved with this screen stay in Production records. The API refuses the writes too.
 */
export function UnifiedClosedScreen({ title, icon, what }: { title: string; icon: LucideIcon; what: string }) {
  return (
    <div className="mx-auto max-w-3xl" id="unified-closed">
      <PageHeader title={title} icon={icon} />
      <EmptyState
        icon={Lock}
        title="Recorded with the production run entry"
        description={`This company records production with the unified production run entry. ${what} Earlier entries stay in Production records; wrong figures on a linked run are fixed with an authorised correction.`}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild><Link to="/production-runs"><ClipboardPen className="mr-1.5 h-4 w-4" />Production run entry</Link></Button>
            <Button variant="outline" asChild><Link to="/production">Production records</Link></Button>
          </div>
        }
      />
    </div>
  );
}

/** Shown while the recording mode loads, so a closed screen never flashes its form. */
export function ModeLoading() {
  return <LoadingState />;
}

/** Banner on the product daily entry in unified mode: only products not made on a machine are listed. */
export function UnifiedProductNotice({ hidden }: { hidden: number }) {
  return (
    <div className="mb-4 flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm" id="unified-product-notice">
      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div>
        <span className="font-medium">Unified production recording.</span>{' '}
        {hidden} machine-made product{hidden === 1 ? ' is' : 's are'} recorded with the{' '}
        <Link to="/production-runs" className="text-primary hover:underline">production run entry</Link> and not listed here. This entry is for products made without a machine (assembly, packing, manual work).
      </div>
    </div>
  );
}
