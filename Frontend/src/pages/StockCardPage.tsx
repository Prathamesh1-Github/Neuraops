import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardCheck, ScrollText, ShieldCheck, ShieldAlert } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { dateTime, inr, num } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { ErrorState, KpiTile, LoadingState } from '@/components/common/ui';
import { Field, NumberInput } from '@/components/form/fields';

interface Movement {
  _id: string;
  movementType: string;
  label: string;
  quantity: number;
  balanceAfter: number;
  unitValue: number | null;
  referenceType: string | null;
  referenceId: string | null;
  referenceNumber: string | null;
  reason: string | null;
  occurredAt: string;
  createdAt: string;
  createdByEmail: string | null;
}

interface StockCard {
  item: { type: 'raw' | 'packaging' | 'product'; _id: string; code: string; name: string; uom: string; currentStock: number; ledgerBalance: number; reconciled: boolean; stockValue: number };
  movements: Movement[];
}

const TYPE_LABEL = { raw: 'Raw material', packaging: 'Packaging', product: 'Product' } as const;

/** Where a movement's source document can be opened (only screens the user can open in this release). */
function referenceLink(m: Movement, can: (permission: string) => boolean): string | null {
  if (m.referenceType === 'Invoice' && m.referenceId) return can('invoicing.view') ? `/invoicedetails/${m.referenceId}` : null;
  if (m.referenceType === 'GRN') return can('grn.view') ? '/stock-intake' : null;
  if (m.referenceType === 'ProductProduction') return '/production';
  return null;
}

/** Stock card: every movement of one item, newest first, and the physical-count adjustment. */
export default function StockCardPage() {
  const { type = '', id = '' } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const { data, loading, error, reload } = useFetch<StockCard>(`/inventory/movements?itemType=${type}&itemId=${id}`);
  const [counting, setCounting] = useState(false);
  const [counted, setCounted] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? 'Item not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;
  const { item, movements } = data;
  const integer = item.type === 'product';
  const change = counted === null ? null : counted - item.currentStock;

  const openCount = () => {
    setCounted(item.currentStock);
    setReason('');
    setErrors({});
    setCounting(true);
  };
  const saveCount = async () => {
    const e: Record<string, string> = {};
    if (counted === null || counted < 0) e.countedQuantity = 'Enter the quantity you counted';
    else if (integer && !Number.isInteger(counted)) e.countedQuantity = 'Products are counted in whole units';
    if (reason.trim().length < 3) e.reason = 'Say why the stock differs';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const { data: r } = await api.post('/inventory/adjustments', { itemType: item.type, itemId: item._id, countedQuantity: counted, reason: reason.trim() });
      toast({ title: 'Stock count saved', description: r.message });
      setCounting(false);
      reload();
    } catch (err) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<Movement>[] = [
    { key: 'date', header: 'Date', value: (m) => m.occurredAt, cell: (m) => <div><div className="tabular-nums">{dateTime(m.occurredAt)}</div>{m.createdByEmail && <div className="text-xs text-muted-foreground">{m.createdByEmail}</div>}</div> },
    { key: 'type', header: 'Movement', value: (m) => m.label, cell: (m) => <span className="font-medium">{m.label}</span> },
    {
      key: 'ref', header: 'Reference', value: (m) => `${m.referenceNumber ?? ''} ${m.reason ?? ''}`,
      cell: (m) => {
        const to = referenceLink(m, can);
        return (
          <div className="min-w-[160px]">
            {m.referenceNumber && (to ? <Link to={to} className="font-medium text-primary hover:underline">{m.referenceNumber}</Link> : <span className="font-medium">{m.referenceNumber}</span>)}
            {m.reason && <div className="text-xs text-muted-foreground">{m.reason}</div>}
          </div>
        );
      },
    },
    { key: 'qty', header: `In / out (${item.uom})`, align: 'right', value: (m) => m.quantity, cell: (m) => <span className={cn('font-medium tabular-nums', m.quantity < 0 ? 'text-destructive' : 'text-success')}>{m.quantity > 0 ? '+' : ''}{num(m.quantity, integer ? 0 : 3)}</span> },
    { key: 'bal', header: 'Balance', align: 'right', value: (m) => m.balanceAfter, cell: (m) => <span className="tabular-nums">{num(m.balanceAfter, integer ? 0 : 3)}</span> },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={item.name}
        description={`${TYPE_LABEL[item.type]} · ${item.code} · stock card: every receipt, issue, delivery and adjustment.`}
        icon={ScrollText}
        actions={<>
          <Button variant="outline" asChild><Link to="/inventory"><ArrowLeft className="mr-1.5 h-4 w-4" />Stock overview</Link></Button>
          {can('inventory.edit') && <Button onClick={openCount}><ClipboardCheck className="mr-1.5 h-4 w-4" />Record a count</Button>}
        </>}
      />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiTile label="In stock" value={`${num(item.currentStock, integer ? 0 : 2)} ${item.uom}`} footer={inr(item.stockValue)} />
        <KpiTile label="Movements" value={num(movements.length)} footer={movements.length >= 300 ? 'Latest 300 shown' : 'All shown'} />
        <KpiTile
          label="Ledger check"
          value={item.reconciled ? 'Reconciled' : 'Does not reconcile'}
          icon={item.reconciled ? ShieldCheck : ShieldAlert}
          footer={item.reconciled ? 'Balance = sum of movements' : `Movements add up to ${num(item.ledgerBalance, 3)}; record a count to correct it`}
        />
      </div>
      <DataTable rows={movements} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(m) => m._id} exportName={`stock-card-${item.code}`} pageSize={30} searchPlaceholder="Search reference or reason…" />

      <Dialog open={counting} onOpenChange={(o) => !saving && setCounting(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record a count — {item.name}</DialogTitle>
            <DialogDescription>The counted quantity becomes the stock balance. The difference is recorded on this stock card with your reason.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label={`Counted quantity (${item.uom})`} required error={errors.countedQuantity}>
              <NumberInput value={counted} onChange={setCounted} integer={integer} suffix={item.uom} invalid={!!errors.countedQuantity} aria-label="Counted quantity" />
            </Field>
            <Field label="Reason" required error={errors.reason} hint="e.g. Monthly count, bin B3; damaged bags written off">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason} maxLength={300} />
            </Field>
            {change !== null && Number.isFinite(change) && (
              <p className="text-sm">
                System shows <b>{num(item.currentStock, integer ? 0 : 3)}</b>. Adjustment:{' '}
                <b className={cn(change < 0 ? 'text-destructive' : change > 0 ? 'text-success' : '')}>{change > 0 ? '+' : ''}{num(change, integer ? 0 : 3)} {item.uom}</b>
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCounting(false)} disabled={saving}>Cancel</Button>
            <Button onClick={saveCount} disabled={saving}>{saving ? 'Saving…' : 'Save count'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
