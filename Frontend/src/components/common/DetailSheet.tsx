import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { DetailList } from './ui';

export interface DetailGroup {
  title: string;
  items: [ReactNode, ReactNode][];
}

/** Right-hand panel showing every field of a record, grouped, with an Edit button. */
export function DetailSheet({ open, onOpenChange, title, subtitle, editTo, groups, children }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  subtitle?: ReactNode;
  editTo?: string;
  groups: DetailGroup[];
  children?: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="pr-6 text-left">
          <SheetTitle className="font-display text-xl">{title}</SheetTitle>
          {subtitle && <SheetDescription asChild><div>{subtitle}</div></SheetDescription>}
        </SheetHeader>
        {editTo && (
          <Button asChild size="sm" variant="outline" className="mt-3">
            <Link to={editTo}><Pencil className="mr-2 h-3.5 w-3.5" /> Edit</Link>
          </Button>
        )}
        <div className="mt-5 space-y-6">
          {children}
          {groups.map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 border-b pb-1 text-sm font-semibold">{g.title}</h3>
              <DetailList items={g.items} />
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
