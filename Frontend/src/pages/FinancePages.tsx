import { useState } from 'react';
import { Link, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { Landmark, BookOpen, FileText, Printer, ArrowLeft, Loader2, CalendarRange, IndianRupee } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { api, errorMessage } from '@/lib/api';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/hooks/use-toast';
import { date, inr, inr2, inrCompact, inrUnit, num, pct, periodLabel, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { KpiTile, Panel, StatusBadge, Meter, LoadingState, ErrorState, EmptyState } from '@/components/common/ui';
import { NumberInput, PlainSelect, Field } from '@/components/form/fields';
import { axisProps, gridProps, ChartTooltip, ChartLegend, SERIES } from '@/components/charts/kit';
import { PAYMENT_MODES, type FinanceRecord, type Invoice, type PurchaseLedger, type SalesLedger } from '@/types';

interface Overview {
  receivable: number; payable: number; netPosition: number; overdueReceivable: number; overduePayable: number; totalInvoiced: number; invoiceCount: number; openOrderValue: number;
  /** Received ahead of delivery (owed back as goods or a refund). */ customerAdvances?: number;
  receivableAging: Record<string, number>; payableAging: Record<string, number>;
  monthly: { period: string; invoiced: number; received: number; paid: number; purchased: number }[];
  topDebtors: { ledgerId: string; customerName: string; balance: number; dueDate: string }[];
}

const AGING = [['current', 'Not yet due'], ['1-30', '1–30 days late'], ['31-60', '31–60 days late'], ['60+', 'Over 60 days late']] as const;

/* ===================================================================== */
/* Financial dashboard                                                   */
/* ===================================================================== */

export function FinancialDashboard() {
  const navigate = useNavigate();
  const ov = useFetch<Overview>('/financial/overview');
  const records = useFetch<FinanceRecord[]>('/finance', (r) => r.records);
  if (ov.loading && !ov.data) return <LoadingState className="h-[60vh]" />;
  if (ov.error || !ov.data) return <ErrorState message={ov.error ?? 'No data'} onRetry={ov.reload} className="mx-auto mt-10 max-w-lg" />;
  const d = ov.data;

  const recCols: Column<FinanceRecord>[] = [
    { key: 'p', header: 'Month', value: (r) => r.period, cell: (r) => <span className="font-medium">{periodLabel(r.period)}</span> },
    { key: 'rev', header: 'Revenue', align: 'right', value: (r) => r.totalRevenue, cell: (r) => inr(r.totalRevenue) },
    { key: 'cogs', header: 'COGS', align: 'right', value: (r) => r.costOfGoodsSold, cell: (r) => inr(r.costOfGoodsSold), hideOnMobile: true },
    { key: 'gp', header: 'Gross margin', align: 'right', value: (r) => r.grossProfitMargin, cell: (r) => pct(r.grossProfitMargin) },
    { key: 'np', header: 'Net profit', align: 'right', value: (r) => r.netProfit, cell: (r) => <span className={cn(r.netProfit < 0 ? 'text-destructive' : 'text-success', 'font-medium')}>{inr(r.netProfit)}</span> },
    { key: 'cpu', header: 'Cost / unit', align: 'right', value: (r) => r.costPerUnit, cell: (r) => inrUnit(r.costPerUnit), hideOnMobile: true },
    { key: 'bep', header: 'Break-even', align: 'right', value: (r) => r.breakevenPoint, cell: (r) => (r.breakevenPoint ? `${num(r.breakevenPoint)} u` : '—'), hideOnMobile: true },
    { key: 'cash', header: 'Net cash', align: 'right', value: (r) => r.netCashFlow, cell: (r) => inr(r.netCashFlow) },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader title="Financial dashboard" description="What customers owe, what you owe suppliers, and how each month performed." icon={Landmark}
        actions={<><Button variant="outline" asChild><Link to="/ledgermanagement"><BookOpen className="mr-1.5 h-4 w-4" />Ledgers</Link></Button><Button asChild><Link to="/finance"><CalendarRange className="mr-1.5 h-4 w-4" />Monthly finance</Link></Button></>} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Receivable" value={inrCompact(d.receivable)} footer={<span><span className={cn(d.overdueReceivable > 0 && 'text-destructive')}>{inrCompact(d.overdueReceivable)} overdue</span>{d.customerAdvances ? ` · ${inrCompact(d.customerAdvances)} advances held` : ''}</span>} to="/ledgermanagement" />
        <KpiTile label="Payable" value={inrCompact(d.payable)} footer={<span className={cn(d.overduePayable > 0 && 'text-warning')}>{inrCompact(d.overduePayable)} overdue</span>} to="/ledgermanagement?tab=purchase" />
        <KpiTile label="Net position" value={inrCompact(d.netPosition)} footer="Receivable − payable" />
        <KpiTile label="Open order book" value={inrCompact(d.openOrderValue)} footer={`${num(d.invoiceCount)} invoices · ${inrCompact(d.totalInvoiced)} billed to date`} to="/in-progressorders" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Sales: invoiced and received" description="Last 6 months · invoiced ex-GST, received incl. GST" className="lg:col-span-2">
          <ChartLegend items={[{ label: 'Invoiced', color: SERIES[0] }, { label: 'Received', color: SERIES[1] }, { label: 'Paid to suppliers', color: SERIES[2] }]} />
          <div className="h-[260px]">
            <ResponsiveContainer>
              <BarChart data={d.monthly} barGap={2} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="period" {...axisProps} tickFormatter={(p) => periodLabel(p).split(' ')[0].slice(0, 3)} />
                <YAxis {...axisProps} tickFormatter={inrCompact} width={64} />
                <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormat={periodLabel} format={(v) => inr(v)} />} />
                <Bar isAnimationActive={false} dataKey="invoiced" name="Invoiced" fill={SERIES[0]} radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="received" name="Received" fill={SERIES[1]} radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="paid" name="Paid to suppliers" fill={SERIES[2]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Largest balances" description="Customers" bodyClassName="p-0">
          {d.topDebtors.length === 0 ? <EmptyState title="Nobody owes anything" /> : (
            <ul className="divide-y">
              {d.topDebtors.map((t) => {
                const late = new Date(t.dueDate) < new Date(new Date().setHours(0, 0, 0, 0));
                return (
                  <li key={t.ledgerId} className="flex items-center justify-between px-4 py-3">
                    <div><div className="text-sm font-medium">{t.customerName}</div><div className={cn('text-xs', late ? 'text-destructive' : 'text-muted-foreground')}>{late ? 'Overdue since' : 'Due'} {date(t.dueDate)}</div></div>
                    <span className="figure text-base">{inr(t.balance)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {([['Receivables ageing', d.receivableAging, d.receivable], ['Payables ageing', d.payableAging, d.payable]] as const).map(([title, ag, total]) => (
          <Panel key={title} title={title} description="By days past the due date">
            <div className="space-y-3">
              {AGING.map(([k, label], i) => (
                <div key={k}>
                  <div className="flex justify-between text-sm"><span>{label}</span><span className="tabular-nums">{inr(ag[k] ?? 0)} <span className="text-xs text-muted-foreground">{total ? (((ag[k] ?? 0) / total) * 100).toFixed(0) : 0}%</span></span></div>
                  <Meter value={ag[k] ?? 0} max={total || 1} tone={i === 0 ? 'good' : i === 1 ? 'warn' : 'bad'} className="mt-1" />
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>

      <div>
        <h2 className="mb-3 text-[15px] font-semibold">Monthly results</h2>
        <DataTable rows={records.data} loading={records.loading} error={records.error} onRetry={records.reload} columns={recCols} rowKey={(r) => r._id} onRowClick={(r) => navigate(`/finance?period=${r.period}`)} exportName="monthly-finance" initialSort={{ key: 'p', dir: 'desc' }}
          empty={<EmptyState title="No months recorded" action={<Button asChild><Link to="/finance">Add monthly finance</Link></Button>} />} />
      </div>
    </div>
  );
}

/* ===================================================================== */
/* Payment dialog                                                        */
/* ===================================================================== */

function PaymentDialog({ open, onOpenChange, title, description, max, url, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; max: number; url: string; onDone: () => void;
}) {
  const { toast } = useToast();
  const [amount, setAmount] = useState<number | null>(null);
  const [mode, setMode] = useState('NEFT');
  const [ref, setRef] = useState('');
  const [when, setWhen] = useState(today());
  const [busy, setBusy] = useState(false);
  const err = amount !== null && (amount <= 0 ? 'Enter an amount above 0' : amount > max + 0.5 ? `More than the balance of ${inr2(max)}` : undefined);

  const save = async () => {
    if (!amount || err) return;
    setBusy(true);
    try {
      const { data } = await api.put(url, { payment: { amount, mode, transactionId: ref, date: when } });
      toast({ title: 'Payment recorded', description: data.message });
      onOpenChange(false);
      setAmount(null);
      setRef('');
      onDone();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not recorded', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" required error={err || undefined} hint={<button type="button" className="text-primary hover:underline" onClick={() => setAmount(Math.round(max * 100) / 100)}>Full balance {inr2(max)}</button>}>
            <NumberInput value={amount} onChange={setAmount} prefix="₹" invalid={!!err} />
          </Field>
          <Field label="Date" required><Input type="date" value={when} max={today()} onChange={(e) => setWhen(e.target.value)} /></Field>
          <Field label="Mode" required><PlainSelect value={mode} onChange={setMode} options={[...PAYMENT_MODES]} /></Field>
          <Field label="UTR / cheque no."><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={busy || !amount || !!err}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Record payment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ===================================================================== */
/* Ledgers                                                               */
/* ===================================================================== */

export function LedgerManagement() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'purchase' ? 'purchase' : 'sales';
  const [showAll, setShowAll] = useState(false);
  const sales = useFetch<SalesLedger[]>(showAll ? '/financial/sales-ledger' : '/financial/sales-ledger/active', (r) => r.ledgers);
  const purchases = useFetch<PurchaseLedger[]>('/financial/purchase-ledger', (r) => r.ledgers);
  const [paySales, setPaySales] = useState<SalesLedger | null>(null);
  const [payPurchase, setPayPurchase] = useState<PurchaseLedger | null>(null);
  const today0 = new Date().setHours(0, 0, 0, 0);
  const purchaseRows = (purchases.data ?? []).filter((p) => showAll || p.balance > 0.5);

  const salesCols: Column<SalesLedger>[] = [
    { key: 'cust', header: 'Customer', value: (l) => l.customerName, cell: (l) => (<div><div className="font-medium">{l.customerName}</div><div className="text-xs text-muted-foreground">{l.orderInfo?.orderNumber} · {l.orderInfo?.productName}</div></div>) },
    { key: 'deliv', header: 'Delivered', value: (l) => l.orderInfo?.quantityDelivered, cell: (l) => <span className="text-sm tabular-nums">{num(l.orderInfo?.quantityDelivered)} / {num(l.orderInfo?.quantityOrdered)}</span>, hideOnMobile: true },
    { key: 'total', header: 'Order value', align: 'right', value: (l) => l.totalAmount, cell: (l) => inr2(l.totalAmount) },
    { key: 'recv', header: 'Received', align: 'right', value: (l) => l.totalReceived, cell: (l) => inr2(l.totalReceived), hideOnMobile: true },
    { key: 'cred', header: 'Credits', align: 'right', value: (l) => l.totalAdjusted, cell: (l) => (l.totalAdjusted ? inr2(l.totalAdjusted) : '—'), hideOnMobile: true },
    { key: 'bal', header: 'Balance', align: 'right', value: (l) => l.balance, cell: (l) => <span className="font-semibold">{inr2(l.balance)}</span> },
    {
      key: 'billed', header: 'Billed, unpaid', align: 'right', value: (l) => l.orderInfo?.totalIngoOutgo,
      cell: (l) => { const v = l.orderInfo?.totalIngoOutgo ?? 0; return <span className={cn('tabular-nums', v > 0.5 ? '' : 'text-muted-foreground')}>{v > 0.5 ? inr2(v) : v < -0.5 ? `${inr2(-v)} ahead` : '—'}</span>; },
      hideOnMobile: true,
    },
    { key: 'due', header: 'Due', value: (l) => l.dueDate, cell: (l) => <span className={cn(l.balance > 0.5 && new Date(l.dueDate).getTime() < today0 && 'font-medium text-destructive')}>{date(l.dueDate)}</span> },
    { key: 'st', header: 'Status', value: (l) => l.status, cell: (l) => <StatusBadge status={l.status} /> },
    { key: 'act', header: '', cell: (l) => (l.balance > 0.5 ? <Button size="sm" variant="outline" className="h-7" onClick={(e) => { e.stopPropagation(); setPaySales(l); }}>Receive</Button> : null) },
  ];

  const purchaseCols: Column<PurchaseLedger>[] = [
    { key: 'sup', header: 'Supplier', value: (l) => l.supplier.name, cell: (l) => (<div><div className="font-medium">{l.supplier.name}</div><div className="text-xs text-muted-foreground">{l.purchaseRef}{l.supplierInvoiceNumber ? ` · inv ${l.supplierInvoiceNumber}` : ''}</div></div>) },
    { key: 'item', header: 'Material', value: (l) => l.items[0]?.materialName, cell: (l) => <span className="text-sm">{l.items.map((i) => `${i.materialName} × ${num(i.quantity, 2)}`).join(', ')}</span>, hideOnMobile: true },
    { key: 'date', header: 'Received', value: (l) => l.purchaseDate, cell: (l) => date(l.purchaseDate), hideOnMobile: true },
    { key: 'total', header: 'Amount', align: 'right', value: (l) => l.totalAmount, cell: (l) => inr2(l.totalAmount) },
    { key: 'paid', header: 'Paid', align: 'right', value: (l) => l.totalPaid, cell: (l) => inr2(l.totalPaid), hideOnMobile: true },
    { key: 'bal', header: 'Balance', align: 'right', value: (l) => l.balance, cell: (l) => <span className="font-semibold">{inr2(l.balance)}</span> },
    { key: 'due', header: 'Due', value: (l) => l.dueDate, cell: (l) => <span className={cn(l.balance > 0.5 && new Date(l.dueDate).getTime() < today0 && 'font-medium text-destructive')}>{date(l.dueDate)}</span> },
    { key: 'st', header: 'Status', value: (l) => l.status, cell: (l) => <StatusBadge status={l.status} /> },
    { key: 'act', header: '', cell: (l) => (l.balance > 0.5 ? <Button size="sm" variant="outline" className="h-7" onClick={(e) => { e.stopPropagation(); setPayPurchase(l); }}>Pay</Button> : null) },
  ];

  const sRows = sales.data ?? [];
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader title="Ledgers" description="Customer receivables (one per order) and supplier payables (one per stock intake). Record money in or out here." icon={BookOpen}
        actions={<label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />Include settled</label>} />
      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Customers owe" value={inr(sRows.reduce((s, l) => s + Math.max(l.balance, 0), 0))} />
        <KpiTile label="Of which overdue" value={inr(sRows.filter((l) => new Date(l.dueDate).getTime() < today0).reduce((s, l) => s + Math.max(l.balance, 0), 0))} />
        <KpiTile label="You owe suppliers" value={inr((purchases.data ?? []).reduce((s, l) => s + Math.max(l.balance, 0), 0))} />
        <KpiTile label="Due in 7 days" value={inr((purchases.data ?? []).filter((l) => l.balance > 0.5 && new Date(l.dueDate).getTime() <= today0 + 7 * 86400000).reduce((s, l) => s + l.balance, 0))} footer="Supplier payments" />
      </div>
      <Tabs value={tab} onValueChange={(t) => setParams(t === 'purchase' ? { tab: 'purchase' } : {})}>
        <TabsList>
          <TabsTrigger value="sales">Sales ledger (customers)</TabsTrigger>
          <TabsTrigger value="purchase">Purchase ledger (suppliers)</TabsTrigger>
        </TabsList>
        <TabsContent value="sales" className="mt-4">
          <DataTable rows={sales.data} loading={sales.loading} error={sales.error} onRetry={sales.reload} columns={salesCols} rowKey={(l) => l._id} exportName="sales-ledger" initialSort={{ key: 'due', dir: 'asc' }} empty={<EmptyState icon={IndianRupee} title="No balances outstanding" />} />
        </TabsContent>
        <TabsContent value="purchase" className="mt-4">
          <DataTable rows={purchaseRows} loading={purchases.loading} error={purchases.error} onRetry={purchases.reload} columns={purchaseCols} rowKey={(l) => l._id} exportName="purchase-ledger" initialSort={{ key: 'due', dir: 'asc' }} empty={<EmptyState icon={IndianRupee} title="Nothing owed to suppliers" />} />
        </TabsContent>
      </Tabs>

      {paySales && (
        <PaymentDialog open onOpenChange={(o) => !o && setPaySales(null)} title={`Receive payment — ${paySales.customerName}`} description={`${paySales.orderInfo?.orderNumber} · balance ${inr2(paySales.balance)}. Recorded on both the order and the ledger.`}
          max={paySales.balance} url={`/financial/sales-ledger/${paySales._id}`} onDone={sales.reload} />
      )}
      {payPurchase && (
        <PaymentDialog open onOpenChange={(o) => !o && setPayPurchase(null)} title={`Pay ${payPurchase.supplier.name}`} description={`${payPurchase.purchaseRef} · balance ${inr2(payPurchase.balance)}`}
          max={payPurchase.balance} url={`/financial/purchase-ledger/${payPurchase._id}`} onDone={purchases.reload} />
      )}
    </div>
  );
}

/* ===================================================================== */
/* Invoices                                                              */
/* ===================================================================== */

export function InvoicesPage() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch<Invoice[]>('/financial/invoice', (r) => r.invoices);
  const cols: Column<Invoice>[] = [
    { key: 'no', header: 'Invoice', value: (i) => i.invoiceNumber, cell: (i) => (<div><div className="font-medium">{i.invoiceNumber}</div><div className="text-xs text-muted-foreground">{i.type} · {i.order?.orderNumber}</div></div>) },
    { key: 'date', header: 'Date', value: (i) => i.issueDate, cell: (i) => date(i.issueDate) },
    { key: 'cust', header: 'Customer', value: (i) => i.customer?.customerName, cell: (i) => i.customer?.customerName },
    { key: 'prod', header: 'Product', value: (i) => i.items[0]?.product?.productName, cell: (i) => <span className="text-sm">{i.items.map((x) => `${x.product?.productName} × ${num(x.quantity)}`).join(', ')}</span>, hideOnMobile: true },
    { key: 'sub', header: 'Taxable', align: 'right', value: (i) => i.subtotal, cell: (i) => inr2(i.subtotal), hideOnMobile: true },
    { key: 'tax', header: 'GST', align: 'right', value: (i) => i.tax, cell: (i) => inr2(i.tax), hideOnMobile: true },
    { key: 'tot', header: 'Total', align: 'right', value: (i) => i.totalAmount, cell: (i) => <span className="font-medium">{inr2(i.totalAmount)}</span> },
    { key: 'due', header: 'Due', value: (i) => i.dueDate, cell: (i) => date(i.dueDate), hideOnMobile: true },
    { key: 'st', header: 'Status', value: (i) => i.status, cell: (i) => <StatusBadge status={i.status} /> },
  ];
  const rows = data ?? [];
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Invoices" description="Tax invoices raised automatically on each delivery." icon={FileText} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiTile label="Invoices" value={num(rows.length)} />
        <KpiTile label="Billed (incl. GST)" value={inr(rows.reduce((s, i) => s + i.totalAmount, 0))} />
        <KpiTile label="GST collected" value={inr(rows.reduce((s, i) => s + i.tax, 0))} />
      </div>
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={cols} rowKey={(i) => i._id} onRowClick={(i) => navigate(`/invoicedetails/${i._id}`)} exportName="invoices" initialSort={{ key: 'date', dir: 'desc' }} empty={<EmptyState title="No invoices yet" description="Invoices appear when you record a delivery." />} />
    </div>
  );
}

const words = (n: number): string => {
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x: number) => (x < 20 ? a[x] : `${b[Math.floor(x / 10)]}${x % 10 ? ` ${a[x % 10]}` : ''}`);
  const three = (x: number) => (x >= 100 ? `${a[Math.floor(x / 100)]} Hundred${x % 100 ? ` ${two(x % 100)}` : ''}` : two(x));
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const cr = Math.floor(n / 1e7); n %= 1e7;
  const lk = Math.floor(n / 1e5); n %= 1e5;
  const th = Math.floor(n / 1e3); n %= 1e3;
  if (cr) parts.push(`${words(cr)} Crore`);
  if (lk) parts.push(`${two(lk)} Lakh`);
  if (th) parts.push(`${two(th)} Thousand`);
  if (n) parts.push(three(n));
  return parts.join(' ');
};

export function InvoiceDetails() {
  const { id } = useParams();
  const { data: inv, loading, error, reload } = useFetch<Invoice>(`/financial/invoice/${id}`, (r) => r.invoice);
  // The seller block shows the signed-in company (each company's invoices carry its own details).
  const seller = useAuth().company?.company;
  if (loading && !inv) return <LoadingState />;
  if (error || !inv) return <ErrorState message={error ?? 'Invoice not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;
  const rupees = Math.floor(inv.totalAmount);
  const paise = Math.round((inv.totalAmount - rupees) * 100);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link to="/invoices" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Invoices</Link>
        <div className="flex gap-2">
          {inv.order && <Button variant="outline" asChild><Link to={`/orders/${inv.order._id}`}>View order</Link></Button>}
          <Button onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / save PDF</Button>
        </div>
      </div>
      <article className="rounded-lg border bg-card p-6 shadow-sm print:border-0 print:p-0 print:shadow-none sm:p-8">
        <header className="flex flex-col justify-between gap-4 border-b pb-5 sm:flex-row">
          <div className="flex items-start gap-3">
            {seller?.logo && <img src={seller.logo} alt="" className="h-12 max-w-[120px] object-contain" />}
            <div>
              <div className="font-display text-2xl font-bold text-primary">{seller?.legalName || seller?.name}</div>
              <div className="text-sm text-muted-foreground">
                {[seller?.address, seller?.city, seller?.state, seller?.postalCode].filter(Boolean).join(', ')}
              </div>
              {seller?.gstin && <div className="text-sm">GSTIN {seller.gstin}</div>}
              <div className="text-xs text-muted-foreground">{[seller?.phone, seller?.email].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
          <div className="sm:text-right">
            <div className="font-display text-xl font-semibold">Tax invoice</div>
            <div className="text-sm">{inv.invoiceNumber}</div>
            <div className="mt-1"><StatusBadge status={inv.status} /></div>
          </div>
        </header>
        <div className="grid gap-6 border-b py-5 sm:grid-cols-2">
          <div>
            <div className="text-xs text-muted-foreground">Bill to</div>
            <div className="font-medium">{inv.customer?.customerName}</div>
            <div className="text-sm text-muted-foreground">{inv.customer?.companyAddress}</div>
            <div className="mt-1 text-sm">GSTIN {inv.customer?.gstNumber}</div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:text-right">
            <dt className="text-muted-foreground">Invoice date</dt><dd>{date(inv.issueDate)}</dd>
            <dt className="text-muted-foreground">Due date</dt><dd>{date(inv.dueDate)}</dd>
            <dt className="text-muted-foreground">Order</dt><dd>{inv.order?.orderNumber}</dd>
            <dt className="text-muted-foreground">Type</dt><dd>{inv.type === 'Final' ? 'Final delivery' : 'Part delivery'}</dd>
          </dl>
        </div>
        <table className="mt-5 w-full text-sm">
          <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="pb-2 font-medium">Item</th><th className="pb-2 text-right font-medium">Qty</th><th className="pb-2 text-right font-medium">Rate</th><th className="pb-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            {inv.items.map((it, i) => (
              <tr key={i} className="border-b"><td className="py-2.5"><div className="font-medium">{it.product?.productName}</div><div className="text-xs text-muted-foreground">{it.product?.productSKU}</div></td><td className="py-2.5 text-right tabular-nums">{num(it.quantity)}</td><td className="py-2.5 text-right tabular-nums">{inrUnit(it.unitPrice)}</td><td className="py-2.5 text-right tabular-nums">{inr2(it.totalPrice)}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 ml-auto w-full max-w-xs space-y-1.5 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Taxable value</span><span className="tabular-nums">{inr2(inv.subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">CGST {inv.taxRate / 2}%</span><span className="tabular-nums">{inr2(inv.tax / 2)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">SGST {inv.taxRate / 2}%</span><span className="tabular-nums">{inr2(inv.tax / 2)}</span></div>
          {inv.deliveryCost > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Freight</span><span className="tabular-nums">{inr2(inv.deliveryCost)}</span></div>}
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{inr2(inv.totalAmount)}</span></div>
        </div>
        <p className="mt-4 text-sm">Amount in words: <span className="font-medium">Rupees {words(rupees)}{paise ? ` and ${words(paise)} Paise` : ''} only</span></p>
        <p className="mt-6 text-xs text-muted-foreground">Payment due within {inv.order?.paymentTerms?.creditPeriod ?? 0} days of delivery. Intra-state supply — GST split equally between CGST and SGST.</p>
        {seller?.invoiceTerms && <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{seller.invoiceTerms}</p>}
      </article>
    </div>
  );
}
