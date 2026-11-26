import { useRecordingMode } from '@/hooks/useRecordingMode';
import { ModeLoading, UnifiedClosedScreen } from '@/components/production/UnifiedNotice';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Factory, CalendarDays, ChevronDown, AlertTriangle, Plus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { num, pct, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm, type Errors } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { Field, FieldGrid, NumberInput, Combobox, PlainSelect, DateField } from '@/components/form/fields';
import { useSubmit } from '@/components/form/useSubmit';
import { StatusBadge } from '@/components/common/ui';
import { SHIFTS, type DefectDisposition, type DefectType, type DowntimeReason, type Machine, type Product, type Production } from '@/types';

export type Entry = {
  ran: boolean;
  productId: string;
  operatorName: string;
  availableMachineTime: number | null;
  plannedProductionTime: number | null;
  totalDowntime: number | null;
  changeoverTime: number | null;
  idealCycleTime: number | null;
  totalUnitsProduced: number | null;
  scrapUnits: number | null;
  reworkUnits: number | null;
  /** Optional classification of the scrap / rework (absent in drafts saved before it existed). */
  defects?: DefectLine[];
  /** Optional downtime reasons (owner decision D9). */
  downtimes?: StopLine[];
  /** Optional changeover detail (owner decision D11). */
  changeovers?: ChangeLine[];
};

export type Activity = { description: string; minutes: number | null; kind: 'internal' | 'external' };
export type ChangeLine = { fromProductId: string; toProductId: string; internalMinutes: number | null; externalMinutes: number | null; activities: Activity[] };

export type StopLine = { reasonId: string; minutes: number | null };

export type DefectLine = { defectTypeId: string; disposition: DefectDisposition; quantity: number | null };

const lineSum = (lines: DefectLine[] | undefined, d: DefectDisposition) =>
  (lines ?? []).filter((l) => l.disposition === d).reduce((s, l) => s + (l.quantity ?? 0), 0);

export type Values = { productionDate: string; shift: string; entries: Record<string, Entry> };

/** Same maths as Backend/models/Production.js — shown live so supervisors can sanity-check. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with the production run entry (D8)
export function calcOee(e: Partial<Entry>) {
  const planned = e.plannedProductionTime ?? 0;
  const run = Math.max(planned - (e.totalDowntime ?? 0) - (e.changeoverTime ?? 0), 0);
  const total = e.totalUnitsProduced ?? 0;
  const good = Math.max(total - (e.scrapUnits ?? 0), 0);
  const ideal = e.idealCycleTime ?? 0;
  const availability = planned > 0 ? run / planned : 0;
  const performance = run > 0 && ideal > 0 ? Math.min((ideal * total) / (run * 60), 1) : 0;
  const rawPerformance = run > 0 && ideal > 0 ? (ideal * total) / (run * 60) : 0;
  const quality = total > 0 ? good / total : 0;
  return {
    run, good, firstPass: Math.max(good - (e.reworkUnits ?? 0), 0),
    capacity: ideal > 0 ? Math.floor((planned * 60) / ideal) : 0,
    availability: availability * 100, performance: performance * 100, quality: quality * 100,
    oee: availability * performance * quality * 100, overSpeed: rawPerformance > 1.02,
  };
}

// eslint-disable-next-line react-refresh/only-export-components -- shared with the production run entry (D8)
export const oeeTone = (v: number) => (v >= 85 ? 'text-success' : v >= 65 ? 'text-foreground' : 'text-destructive');

// eslint-disable-next-line react-refresh/only-export-components -- shared with the production run entry (D8)
export const shiftMinutes = (shift: string, m?: Machine) => (shift === 'General' ? Math.min(Math.round((m?.availableMachineTime ?? 8) * 60), 1440) : 720);

// eslint-disable-next-line react-refresh/only-export-components -- shared with the production run entry (D8)
export function blankEntry(m: Machine, shift: string, productId: string): Entry {
  const available = shiftMinutes(shift, m);
  return {
    ran: m.status === 'Running',
    productId,
    operatorName: '',
    availableMachineTime: available,
    plannedProductionTime: Math.max(available - 30, 0),
    totalDowntime: null,
    changeoverTime: 0,
    idealCycleTime: m.idealCycleTime ?? null,
    totalUnitsProduced: null,
    scrapUnits: null,
    reworkUnits: 0,
    defects: [],
    downtimes: [],
    changeovers: [],
  };
}

/** Machine-entry rules, keyed `<entry key>.<field>`; also used per run by the production run entry (D8). */
// eslint-disable-next-line react-refresh/only-export-components -- shared with the production run entry (D8)
export const validate = (v: Values): Errors => {
  const e: Errors = {};
  const ran = Object.entries(v.entries).filter(([, x]) => x.ran);
  if (!v.productionDate) e.productionDate = 'Choose the production date';
  else if (v.productionDate > today()) e.productionDate = 'Production date cannot be in the future';
  if (!ran.length) e.entries = 'Switch on at least one machine that ran this shift';
  for (const [id, x] of ran) {
    const k = (f: string) => `${id}.${f}`;
    const need = (f: keyof Entry, label: string) => {
      if (x[f] === null || x[f] === undefined || x[f] === '') e[k(f)] = `${label} is required`;
    };
    need('availableMachineTime', 'Available time');
    need('plannedProductionTime', 'Planned time');
    need('totalDowntime', 'Downtime');
    need('totalUnitsProduced', 'Units produced');
    need('scrapUnits', 'Scrap');
    if (!(Number(x.idealCycleTime) > 0)) e[k('idealCycleTime')] = 'Ideal cycle time must be above 0';
    if ((x.plannedProductionTime ?? 0) > (x.availableMachineTime ?? 0)) e[k('plannedProductionTime')] = 'Cannot exceed available time';
    if ((x.totalDowntime ?? 0) + (x.changeoverTime ?? 0) > (x.plannedProductionTime ?? 0)) e[k('totalDowntime')] = 'Downtime + changeover exceed planned time';
    if ((x.scrapUnits ?? 0) > (x.totalUnitsProduced ?? 0)) e[k('scrapUnits')] = 'Scrap cannot exceed units produced';
    if ((x.reworkUnits ?? 0) > (x.totalUnitsProduced ?? 0) - (x.scrapUnits ?? 0)) e[k('reworkUnits')] = 'Rework cannot exceed good units';
    // Defect lines only classify units already counted as scrap or rework (same rule as the server).
    const seen = new Set<string>();
    (x.defects ?? []).forEach((l, i) => {
      if (!l.defectTypeId) e[k(`defects.${i}`)] = 'Choose a defect type';
      else if (!((l.quantity ?? 0) > 0)) e[k(`defects.${i}`)] = 'Enter how many units';
      else if (seen.has(`${l.defectTypeId}:${l.disposition}`)) e[k(`defects.${i}`)] = 'Listed twice';
      seen.add(`${l.defectTypeId}:${l.disposition}`);
    });
    const scrapLines = lineSum(x.defects, 'Scrap');
    const reworkLines = lineSum(x.defects, 'Rework');
    if (scrapLines > (x.scrapUnits ?? 0)) e[k('defects')] = `Scrap defects add up to ${scrapLines}, more than the ${x.scrapUnits ?? 0} scrap units`;
    else if (reworkLines > (x.reworkUnits ?? 0)) e[k('defects')] = `Rework defects add up to ${reworkLines}, more than the ${x.reworkUnits ?? 0} reworked units`;
    // Downtime reasons only explain minutes already recorded as downtime or changeover (same rule as the server).
    const seenReason = new Set<string>();
    (x.downtimes ?? []).forEach((l, i) => {
      if (!l.reasonId) e[k(`downtimes.${i}`)] = 'Choose a reason';
      else if (!((l.minutes ?? 0) > 0)) e[k(`downtimes.${i}`)] = 'Enter the minutes';
      else if (seenReason.has(l.reasonId)) e[k(`downtimes.${i}`)] = 'Listed twice';
      seenReason.add(l.reasonId);
    });
    const stopMinutes = (x.downtimes ?? []).reduce((s, l) => s + (l.minutes ?? 0), 0);
    const stopped = (x.totalDowntime ?? 0) + (x.changeoverTime ?? 0);
    if (stopMinutes > stopped) e[k('downtimes')] = `Reasons add up to ${stopMinutes} minutes, more than the ${stopped} minutes of downtime and changeover`;
    // Changeover detail: internal minutes fit in the changeover time; activities add up (same rules as the server).
    (x.changeovers ?? []).forEach((c, i) => {
      const total = (c.internalMinutes ?? 0) + (c.externalMinutes ?? 0);
      if (!c.fromProductId || !c.toProductId) e[k(`changeovers.${i}`)] = 'Choose both products';
      else if (c.fromProductId === c.toProductId) e[k(`changeovers.${i}`)] = 'A changeover goes to a different product';
      else if (!(total > 0)) e[k(`changeovers.${i}`)] = 'Enter internal and/or external minutes';
      else if (c.activities.some((a) => !a.description.trim() || !((a.minutes ?? 0) > 0))) e[k(`changeovers.${i}`)] = 'Each activity needs a description and minutes';
      else if (c.activities.length) {
        const sumOf = (kind: Activity['kind']) => c.activities.filter((a) => a.kind === kind).reduce((t, a) => t + (a.minutes ?? 0), 0);
        if (sumOf('internal') !== (c.internalMinutes ?? 0)) e[k(`changeovers.${i}`)] = `Internal activities add up to ${sumOf('internal')}, not ${c.internalMinutes ?? 0} minutes`;
        else if (sumOf('external') !== (c.externalMinutes ?? 0)) e[k(`changeovers.${i}`)] = `External activities add up to ${sumOf('external')}, not ${c.externalMinutes ?? 0} minutes`;
      }
    });
    const internalAll = (x.changeovers ?? []).reduce((t, c) => t + (c.internalMinutes ?? 0), 0);
    if (internalAll > (x.changeoverTime ?? 0)) e[k('changeovers')] = `Internal changeover minutes add up to ${internalAll}, more than the ${x.changeoverTime ?? 0} minutes of changeover`;
  }
  return e;
};

/** D8 slice 7: closed in unified mode (the run entry records machine production). */
export function ProductionInputForm() {
  const mode = useRecordingMode();
  if (mode === null) return <ModeLoading />;
  if (mode === 'unified') return <UnifiedClosedScreen title="Machine daily entry" icon={Factory} what="The machine daily entry is closed." />;
  return <MachineDailyEntry />;
}

function MachineDailyEntry() {
  const navigate = useNavigate();
  const machines = useFetch<Machine[]>('/machine', (r) => r.machines);
  const products = useFetch<Product[]>('/product', (r) => r.products);
  const defectTypes = useFetch<DefectType[]>('/defect-types', (r) => r.defectTypes);
  const activeDefects = (defectTypes.data ?? []).filter((t) => t.active);
  const downtimeReasons = useFetch<DowntimeReason[]>('/downtime-reasons', (r) => r.downtimeReasons);
  const form = useDraftForm<Values>({ key: 'machine-production:daily', initial: { productionDate: today(), shift: 'Day', entries: {} }, validate });
  const v = form.values;
  const existing = useFetch<Production[]>(v.productionDate ? `/production?from=${v.productionDate}&to=${v.productionDate}` : null, (r) => r.productions);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Products each machine can make (from product routes).
  const productsFor = useMemo(() => {
    const map: Record<string, Product[]> = {};
    for (const p of products.data ?? []) for (const m of p.machines ?? []) (map[m.machineId] ||= []).push(p);
    return map;
  }, [products.data]);

  // Make sure every machine has an entry (keeps drafted values).
  useEffect(() => {
    if (!machines.data || !products.data) return;
    const missing = machines.data.filter((m) => !v.entries[m.machineId]);
    if (!missing.length) return;
    if (!form.restored) {
      // Fresh form: pre-fill without marking it as edited (so no "restored draft" banner next time).
      form.hydrate({
        productionDate: today(),
        shift: 'Day',
        entries: Object.fromEntries(machines.data.map((m) => [m.machineId, blankEntry(m, 'Day', productsFor[m.machineId]?.[0]?._id ?? '')])),
      });
      return;
    }
    form.setValues((prev) => ({
      ...prev,
      entries: {
        ...prev.entries,
        ...Object.fromEntries(missing.map((m) => [m.machineId, blankEntry(m, prev.shift, productsFor[m.machineId]?.[0]?._id ?? '')])),
      },
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machines.data, products.data]);

  const setEntry = (id: string, patch: Partial<Entry>) => {
    form.setValues((prev) => ({ ...prev, entries: { ...prev.entries, [id]: { ...prev.entries[id], ...patch } } }));
    const keys = Object.keys(patch).map((f) => `${id}.${f}`);
    if ('defects' in patch || 'scrapUnits' in patch || 'reworkUnits' in patch) {
      keys.push(`${id}.defects`, ...Object.keys(form.errors).filter((x) => x.startsWith(`${id}.defects.`)));
    }
    if ('changeovers' in patch || 'changeoverTime' in patch) {
      keys.push(`${id}.changeovers`, ...Object.keys(form.errors).filter((x) => x.startsWith(`${id}.changeovers.`)));
    }
    if ('downtimes' in patch || 'totalDowntime' in patch || 'changeoverTime' in patch) {
      keys.push(`${id}.downtimes`, ...Object.keys(form.errors).filter((x) => x.startsWith(`${id}.downtimes.`)));
    }
    if (keys.some((k) => form.errors[k])) form.setErrors({ ...form.errors, ...Object.fromEntries(keys.map((k) => [k, undefined])) });
  };

  const changeShift = (shift: string) => {
    form.setValues((prev) => ({
      ...prev,
      shift,
      entries: Object.fromEntries(Object.entries(prev.entries).map(([id, e]) => {
        const m = machines.data?.find((x) => x.machineId === id);
        const available = shiftMinutes(shift, m);
        return [id, { ...e, availableMachineTime: available, plannedProductionTime: Math.min(e.plannedProductionTime ?? available - 30, available) }];
      })),
    }));
  };

  const alreadyRecorded = (id: string) => (existing.data ?? []).filter((p) => p.machineId === id && p.shift === v.shift);

  const ranEntries = Object.entries(v.entries).filter(([, e]) => e.ran);
  const totals = ranEntries.reduce(
    (a, [, e]) => {
      const c = calcOee(e);
      a.planned += e.plannedProductionTime ?? 0;
      a.run += c.run;
      a.ideal += (e.idealCycleTime ?? 0) * (e.totalUnitsProduced ?? 0);
      a.total += e.totalUnitsProduced ?? 0;
      a.good += c.good;
      return a;
    },
    { planned: 0, run: 0, ideal: 0, total: 0, good: 0 }
  );
  const A = totals.planned ? totals.run / totals.planned : 0;
  const P = totals.run ? Math.min(totals.ideal / (totals.run * 60), 1) : 0;
  const Q = totals.total ? totals.good / totals.total : 0;

  const submit = useSubmit(form, {
    save: async (vals) =>
      api.post('/production/batch', {
        entries: Object.entries(vals.entries)
          .filter(([, e]) => e.ran)
          .map(([machineId, e]) => ({
            machineId,
            productId: e.productId || undefined,
            productionDate: vals.productionDate,
            shift: vals.shift,
            operatorName: e.operatorName,
            availableMachineTime: e.availableMachineTime,
            plannedProductionTime: e.plannedProductionTime,
            totalDowntime: e.totalDowntime,
            changeoverTime: e.changeoverTime ?? 0,
            idealCycleTime: e.idealCycleTime,
            totalUnitsProduced: e.totalUnitsProduced,
            scrapUnits: e.scrapUnits,
            reworkUnits: e.reworkUnits ?? 0,
            defects: (e.defects ?? []).map((l) => ({ defectTypeId: l.defectTypeId, disposition: l.disposition, quantity: l.quantity })),
            downtimes: (e.downtimes ?? []).map((l) => ({ reasonId: l.reasonId, minutes: l.minutes })),
            changeovers: (e.changeovers ?? []).map((c) => ({
              fromProductId: c.fromProductId,
              toProductId: c.toProductId,
              internalMinutes: c.internalMinutes ?? 0,
              externalMinutes: c.externalMinutes ?? 0,
              totalMinutes: (c.internalMinutes ?? 0) + (c.externalMinutes ?? 0),
              activities: c.activities.map((a) => ({ description: a.description.trim(), minutes: a.minutes, kind: a.kind })),
            })),
          })),
      }).then((r) => r.data as { message: string }),
    success: (r) => ({ title: r.message, description: `Shift OEE ${pct(A * P * Q * 100)} — next, record what each product made.` }),
    onDone: () => navigate('/productproduction-entry'),
  });

  return (
    <FormShell
      title="Machine daily entry"
      description="Times in minutes, output in units. OEE = availability × performance × quality, calculated as you type."
      icon={Factory}
      loading={machines.loading || products.loading}
      draft={form}
      onSubmit={submit}
      submitLabel="Save shift"
      cancelTo="/production"
      sections={[
        { id: 'shift', title: 'Date & shift', complete: !!v.productionDate, hasError: !!form.errors.productionDate },
        ...(machines.data ?? []).map((m) => {
          const e = v.entries[m.machineId];
          const errs = Object.keys(form.errors).some((k) => k.startsWith(`${m.machineId}.`) && form.errors[k]);
          return { id: m.machineId, title: m.machineName, complete: !!e && (!e.ran || (e.totalUnitsProduced ?? 0) > 0), hasError: errs };
        }),
      ]}
      aside={
        <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <div className="text-xs text-muted-foreground">Shift OEE · {ranEntries.length} machine{ranEntries.length === 1 ? '' : 's'}</div>
          <div className={cn('figure text-[34px] leading-none', totals.total ? oeeTone(A * P * Q * 100) : 'text-muted-foreground')}>{totals.total ? pct(A * P * Q * 100) : '—'}</div>
          <div className="grid grid-cols-3 gap-1 pt-1 text-center text-xs">
            <div><div className="text-muted-foreground">Avail.</div><div className="font-semibold tabular-nums">{pct(A * 100, 0)}</div></div>
            <div><div className="text-muted-foreground">Perf.</div><div className="font-semibold tabular-nums">{pct(P * 100, 0)}</div></div>
            <div><div className="text-muted-foreground">Quality</div><div className="font-semibold tabular-nums">{pct(Q * 100, 1)}</div></div>
          </div>
          <div className="border-t pt-2 text-xs text-muted-foreground">{num(totals.total)} units · {num(totals.good)} good</div>
        </div>
      }
    >
      <FormSection id="shift" title="Date & shift" icon={CalendarDays}>
        <FieldGrid>
          <DateField form={form} name="productionDate" label="Production date" required max={today()} />
          <Field label="Shift" required>
            <PlainSelect value={v.shift} onChange={changeShift} options={[...SHIFTS].map((s) => ({ value: s, label: s === 'General' ? 'General (full day)' : `${s} shift (12 h)` }))} />
          </Field>
        </FieldGrid>
        {form.errors.entries && <p className="mt-3 text-xs font-medium text-destructive" data-field-error="true">{form.errors.entries}</p>}
      </FormSection>

      {(machines.data ?? []).map((m) => {
        const e = v.entries[m.machineId];
        if (!e) return null;
        const c = calcOee(e);
        const err = (f: string) => form.errors[`${m.machineId}.${f}`];
        const dup = alreadyRecorded(m.machineId);
        const expanded = open[m.machineId] ?? e.ran;
        const num_ = (f: keyof Entry, label: string, suffix: string, opts: { integer?: boolean; hint?: string } = {}) => (
          <Field label={label} error={err(f)} hint={opts.hint} required={f !== 'reworkUnits' && f !== 'changeoverTime'}>
            <NumberInput value={e[f] as number | null} onChange={(val) => setEntry(m.machineId, { [f]: val } as Partial<Entry>)} suffix={suffix} integer={opts.integer} invalid={!!err(f)} aria-label={label} />
          </Field>
        );
        return (
          <section key={m.machineId} id={`section-${m.machineId}`} className={cn('scroll-mt-4 rounded-lg border bg-card shadow-sm', !e.ran && 'bg-muted/30')}>
            <header className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <Switch checked={e.ran} onCheckedChange={(ran) => { setEntry(m.machineId, { ran }); setOpen((o) => ({ ...o, [m.machineId]: ran })); }} aria-label={`${m.machineName} ran this shift`} />
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen((o) => ({ ...o, [m.machineId]: !expanded }))}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{m.machineName}</span>
                    <span className="text-xs text-muted-foreground">{m.machineId}</span>
                    <StatusBadge status={m.status} />
                  </div>
                  <div className="text-xs text-muted-foreground">{e.ran ? `${m.machineType} · ideal ${m.idealCycleTime ?? '—'} s/unit` : 'Did not run this shift'}</div>
                </div>
                {e.ran && (
                  (e.totalUnitsProduced ?? 0) > 0
                    ? <span className={cn('figure ml-auto text-2xl', oeeTone(c.oee))} title="OEE">{pct(c.oee)}</span>
                    : <span className="ml-auto text-xs text-muted-foreground">Enter output to see OEE</span>
                )}
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180', !e.ran && 'ml-auto')} />
              </button>
            </header>
            {dup.length > 0 && (
              <div className="mx-5 mb-3 flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
                Already recorded for this date and shift ({num(dup.reduce((s, d) => s + d.totalUnitsProduced, 0))} units). The same product can't be entered twice for a shift — switch this machine off, or to correct the figures delete the entry on the Production page and enter it again.
              </div>
            )}
            {e.ran && expanded && (
              <div className="space-y-5 border-t px-5 py-5">
                <FieldGrid cols={3}>
                  <Field label="Product made">
                    <Combobox
                      value={e.productId}
                      onChange={(val) => setEntry(m.machineId, { productId: val })}
                      options={(productsFor[m.machineId]?.length ? productsFor[m.machineId] : products.data ?? []).map((p) => ({ value: p._id, label: p.productName, hint: p.productId }))}
                      placeholder="Choose product"
                    />
                  </Field>
                  <Field label="Operator">
                    <input
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      value={e.operatorName}
                      onChange={(ev) => setEntry(m.machineId, { operatorName: ev.target.value })}
                      placeholder="Name"
                    />
                  </Field>
                  {num_('idealCycleTime', 'Ideal time per unit', 'sec', { hint: 'From the machine master' })}
                </FieldGrid>

                <div>
                  <div className="mb-2 text-sm font-medium">Time <span className="font-normal text-muted-foreground">— minutes</span></div>
                  <FieldGrid cols={4}>
                    {num_('availableMachineTime', 'Available', 'min', { integer: true })}
                    {num_('plannedProductionTime', 'Planned production', 'min', { integer: true, hint: 'Available minus breaks' })}
                    {num_('totalDowntime', 'Breakdown / stops', 'min', { integer: true })}
                    {num_('changeoverTime', 'Mould / colour change', 'min', { integer: true })}
                  </FieldGrid>
                </div>

                {((e.changeoverTime ?? 0) > 0 || (e.changeovers ?? []).length > 0) && (
                  <ChangeLines
                    entry={e}
                    products={products.data ?? []}
                    errors={form.errors}
                    prefix={m.machineId}
                    onChange={(changeovers) => setEntry(m.machineId, { changeovers })}
                  />
                )}

                {(downtimeReasons.data ?? []).some((r) => r.active) && ((e.totalDowntime ?? 0) + (e.changeoverTime ?? 0) > 0 || (e.downtimes ?? []).length > 0) && (
                  <StopLines
                    entry={e}
                    reasons={downtimeReasons.data ?? []}
                    errors={form.errors}
                    prefix={m.machineId}
                    onChange={(downtimes) => setEntry(m.machineId, { downtimes })}
                  />
                )}

                <div>
                  <div className="mb-2 text-sm font-medium">Output <span className="font-normal text-muted-foreground">— units</span></div>
                  <FieldGrid cols={4}>
                    {num_('totalUnitsProduced', 'Total produced', 'units', { integer: true, hint: c.capacity ? `Ideal max ${num(c.capacity)}` : undefined })}
                    {num_('scrapUnits', 'Scrap / rejects', 'units', { integer: true })}
                    {num_('reworkUnits', 'Reworked', 'units', { integer: true, hint: 'Good after rework' })}
                    <div className="rounded-md border border-dashed bg-muted/40 px-3 py-2">
                      <div className="text-xs text-muted-foreground">Good units</div>
                      <div className="figure text-lg">{num(c.good)}</div>
                      <div className="text-[11px] text-muted-foreground">{num(c.firstPass)} right first time</div>
                    </div>
                  </FieldGrid>
                </div>

                {activeDefects.length > 0 && ((e.scrapUnits ?? 0) + (e.reworkUnits ?? 0) > 0 || (e.defects ?? []).length > 0) && (
                  <DefectLines
                    entry={e}
                    types={defectTypes.data ?? []}
                    errors={form.errors}
                    prefix={m.machineId}
                    onChange={(defects) => setEntry(m.machineId, { defects })}
                  />
                )}

                <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 p-3 text-center sm:grid-cols-5">
                  <Metric label="Run time" value={`${num(c.run)} min`} />
                  <Metric label="Availability" value={pct(c.availability)} sub="run ÷ planned" />
                  <Metric label="Performance" value={pct(c.performance)} sub="ideal × units ÷ run" />
                  <Metric label="Quality" value={pct(c.quality)} sub="good ÷ total" />
                  <Metric label="OEE" value={(e.totalUnitsProduced ?? 0) > 0 ? pct(c.oee) : '—'} sub="A × P × Q" tone={(e.totalUnitsProduced ?? 0) > 0 ? oeeTone(c.oee) : undefined} />
                </div>
                {c.overSpeed && (
                  <p className="flex items-center gap-1.5 text-xs text-warning">
                    <AlertTriangle className="h-3.5 w-3.5" /> Output is faster than the ideal cycle allows — check the units or the ideal cycle time. Performance is capped at 100%.
                  </p>
                )}
              </div>
            )}
          </section>
        );
      })}
    </FormShell>
  );
}

/** Optional changeover detail: what changed and how much of it stopped the machine (SMED). */
export function ChangeLines({ entry, products, errors, prefix, onChange }: {
  entry: Entry;
  products: Product[];
  errors: Record<string, string | undefined>;
  prefix: string;
  onChange: (lines: ChangeLine[]) => void;
}) {
  const lines = entry.changeovers ?? [];
  const set = (i: number, patch: Partial<ChangeLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const options = products.map((p) => ({ value: p._id, label: p.productName, hint: p.productId }));
  const internal = lines.reduce((t, c) => t + (c.internalMinutes ?? 0), 0);
  const err = errors[`${prefix}.changeovers`];
  return (
    <div data-field-error={err ? 'true' : undefined}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-medium">Changeover detail <span className="font-normal text-muted-foreground">— optional: internal = machine stopped, external = done while it runs</span></div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, { fromProductId: '', toProductId: entry.productId, internalMinutes: Math.max((entry.changeoverTime ?? 0) - internal, 0) || null, externalMinutes: null, activities: [] }])}>
          <Plus className="mr-1 h-3.5 w-3.5" />Add changeover
        </Button>
      </div>
      {lines.map((c, i) => (
        <div key={i} className="mb-2 rounded-md border p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_110px_110px_auto] sm:items-center">
            <Combobox value={c.fromProductId} onChange={(v) => set(i, { fromProductId: v })} options={options} placeholder="From product" />
            <Combobox value={c.toProductId} onChange={(v) => set(i, { toProductId: v })} options={options} placeholder="To product" />
            <NumberInput value={c.internalMinutes} onChange={(v) => set(i, { internalMinutes: v })} suffix="int." integer aria-label="Internal minutes (machine stopped)" />
            <NumberInput value={c.externalMinutes} onChange={(v) => set(i, { externalMinutes: v })} suffix="ext." integer aria-label="External minutes (machine running)" />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove changeover" onClick={() => onChange(lines.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
          </div>
          <div className="mt-2 space-y-1.5">
            {c.activities.map((a, j) => (
              <div key={j} className="grid grid-cols-[1fr_100px_130px_auto] items-center gap-2">
                <input className="h-8 rounded-md border border-input bg-transparent px-2 text-sm" value={a.description} placeholder="Activity" aria-label="Activity" onChange={(ev) => set(i, { activities: c.activities.map((x, n) => (n === j ? { ...x, description: ev.target.value } : x)) })} />
                <NumberInput value={a.minutes} onChange={(v) => set(i, { activities: c.activities.map((x, n) => (n === j ? { ...x, minutes: v } : x)) })} suffix="min" integer aria-label="Activity minutes" />
                <PlainSelect value={a.kind} onChange={(v) => set(i, { activities: c.activities.map((x, n) => (n === j ? { ...x, kind: v as Activity['kind'] } : x)) })} options={[{ value: 'internal', label: 'Internal' }, { value: 'external', label: 'External' }]} />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove activity" onClick={() => set(i, { activities: c.activities.filter((_, n) => n !== j) })}><X className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => set(i, { activities: [...c.activities, { description: '', minutes: null, kind: 'internal' }] })}>+ Add activity (optional)</button>
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">Total {(c.internalMinutes ?? 0) + (c.externalMinutes ?? 0)} min</div>
          {errors[`${prefix}.changeovers.${i}`] && <div className="mt-0.5 text-[11px] text-destructive">{errors[`${prefix}.changeovers.${i}`]}</div>}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{internal} of {entry.changeoverTime ?? 0} changeover minutes described as internal</p>
      {err && <p className="mt-1 text-xs font-medium text-destructive">{err}</p>}
    </div>
  );
}

/** Optional downtime reasons: why the machine stopped. Minutes not given a reason stay unclassified. */
export function StopLines({ entry, reasons, errors, prefix, onChange }: {
  entry: Entry;
  reasons: DowntimeReason[];
  errors: Record<string, string | undefined>;
  prefix: string;
  onChange: (lines: StopLine[]) => void;
}) {
  const lines = entry.downtimes ?? [];
  const set = (i: number, patch: Partial<StopLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const stopped = (entry.totalDowntime ?? 0) + (entry.changeoverTime ?? 0);
  const given = lines.reduce((s, l) => s + (l.minutes ?? 0), 0);
  const options = (current: string) =>
    reasons.filter((r) => r.active || r._id === current).map((r) => ({ value: r._id, label: r.name, hint: r.planned ? 'planned' : undefined }));
  const err = errors[`${prefix}.downtimes`];
  return (
    <div data-field-error={err ? 'true' : undefined}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-medium">Stops by reason <span className="font-normal text-muted-foreground">— optional: why the {stopped} minutes of downtime and changeover happened</span></div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, { reasonId: '', minutes: stopped > given ? stopped - given : null }])}>
          <Plus className="mr-1 h-3.5 w-3.5" />Add reason
        </Button>
      </div>
      {lines.length > 0 && (
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i}>
              <div className="grid grid-cols-[1fr_140px_auto] items-center gap-2">
                <Combobox value={l.reasonId} onChange={(v) => set(i, { reasonId: v })} options={options(l.reasonId)} placeholder="Reason" invalid={!!errors[`${prefix}.downtimes.${i}`]} />
                <NumberInput value={l.minutes} onChange={(v) => set(i, { minutes: v })} suffix="min" integer aria-label="Minutes for this reason" />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove reason" onClick={() => onChange(lines.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
              </div>
              {errors[`${prefix}.downtimes.${i}`] && <div className="mt-0.5 text-[11px] text-destructive">{errors[`${prefix}.downtimes.${i}`]}</div>}
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{num(given)} of {num(stopped)} minutes have a reason{stopped > given ? ` · ${num(stopped - given)} unclassified` : ''}</p>
      {err && <p className="mt-1 text-xs font-medium text-destructive">{err}</p>}
    </div>
  );
}

/** Optional defect lines: which defects the scrap and rework units had. The remainder stays "not classified". */
export function DefectLines({ entry, types, errors, prefix, onChange }: {
  entry: Entry;
  types: DefectType[];
  errors: Record<string, string | undefined>;
  prefix: string;
  onChange: (lines: DefectLine[]) => void;
}) {
  const lines = entry.defects ?? [];
  const set = (i: number, patch: Partial<DefectLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const scrap = entry.scrapUnits ?? 0;
  const rework = entry.reworkUnits ?? 0;
  const scrapLines = lineSum(lines, 'Scrap');
  const reworkLines = lineSum(lines, 'Rework');
  const options = (current: string) =>
    types.filter((t) => t.active || t._id === current).map((t) => ({ value: t._id, label: `${t.code} · ${t.name}`, hint: t.category }));
  const err = errors[`${prefix}.defects`];
  return (
    <div data-field-error={err ? 'true' : undefined}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-medium">Defects <span className="font-normal text-muted-foreground">— optional: what the scrap and rework were</span></div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, { defectTypeId: '', disposition: scrapLines < scrap || !rework ? 'Scrap' : 'Rework', quantity: null }])}>
          <Plus className="mr-1 h-3.5 w-3.5" />Add defect
        </Button>
      </div>
      {lines.length > 0 && (
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i}>
              <div className="grid grid-cols-[1fr_120px_130px_auto] items-center gap-2">
                <Combobox value={l.defectTypeId} onChange={(v) => set(i, { defectTypeId: v })} options={options(l.defectTypeId)} placeholder="Defect type" invalid={!!errors[`${prefix}.defects.${i}`]} />
                <PlainSelect value={l.disposition} onChange={(v) => set(i, { disposition: v as DefectDisposition })} options={['Scrap', 'Rework']} />
                <NumberInput value={l.quantity} onChange={(v) => set(i, { quantity: v })} suffix="units" integer aria-label="Units with this defect" />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove defect" onClick={() => onChange(lines.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
              </div>
              {errors[`${prefix}.defects.${i}`] && <div className="mt-0.5 text-[11px] text-destructive">{errors[`${prefix}.defects.${i}`]}</div>}
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Scrap: {num(scrapLines)} of {num(scrap)} classified{scrap > scrapLines ? ` · ${num(scrap - scrapLines)} not classified` : ''}
        {rework > 0 && <> · Rework: {num(reworkLines)} of {num(rework)} classified</>}
      </p>
      {err && <p className="mt-1 text-xs font-medium text-destructive">{err}</p>}
    </div>
  );
}

export function Metric({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn('figure text-lg', tone)}>{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

export default ProductionInputForm;
