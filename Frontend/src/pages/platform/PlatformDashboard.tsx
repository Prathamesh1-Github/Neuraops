import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Building2, Inbox, LayoutDashboard, Mail, PackageCheck, Plus, Users } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, KpiTile, LoadingState, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { ChartLegend, ChartTooltip, SERIES, axisProps, gridProps } from '@/components/charts/kit';
import { Pill, actionLabel } from '@/components/admin/kit';
import { useFetch } from '@/hooks/useFetch';
import { dateTime, date } from '@/lib/format';
import { COMPANY_STATUS_TONE, titleCase, type CompanyStatus } from '@/lib/session';

interface Dashboard {
  companies: { total: number; active: number; suspended: number; invited: number; onboarding: number; archived: number };
  users: { total: number; active: number };
  pendingInvitations: number;
  pendingModuleRequests: number;
  approvedEntitlements: number;
  charts: {
    companyGrowth: Array<{ month: string; created: number; total: number }>;
    userGrowth: Array<{ month: string; created: number; total: number }>;
    statusBreakdown: Array<{ status: CompanyStatus; count: number }>;
    modulePopularity: Array<{ key: string; name: string; approved: number; pending: number }>;
    approvalTrend: Array<{ month: string; approved: number; rejected: number }>;
  };
  recentCompanies: Array<{ id: string; name: string; status: CompanyStatus; city: string | null; state: string | null; createdAt: string }>;
  recentActivity: Array<{ id: string; action: string; actorEmail: string | null; actorRole: string; createdAt: string; company: { id: string; name: string } | null }>;
}

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
const monthLong = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** Single-series monthly bars (one axis, no legend: the title names the series). */
function MonthlyBars({ data, name }: { data: Array<{ month: string; created: number }>; name: string }) {
  return (
    <div className="h-48" role="img" aria-label={`${name} per month, last 12 months: ${data.map((d) => `${monthLong(d.month)} ${d.created}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -24, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="month" tickFormatter={monthLabel} {...axisProps} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} {...axisProps} width={44} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormat={monthLong} />} />
          <Bar dataKey="created" name={name} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Platform overview. Every number comes from the database (no operational company data). */
export function PlatformDashboard() {
  const { data, loading, error, reload } = useFetch<Dashboard>('/platform/dashboard');
  if (loading && !data) return <LoadingState className="mt-16" />;
  if (error || !data) return <ErrorState className="mt-16" message={error ?? 'No data'} onRetry={reload} />;
  const c = data.charts;
  const thisMonth = c.companyGrowth.at(-1);
  const maxModule = Math.max(1, ...c.modulePopularity.map((m) => m.approved + m.pending));

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Platform overview"
        description="Companies, users and module entitlements across NeuraOps."
        icon={LayoutDashboard}
        actions={
          <Button asChild>
            <Link to="/super-admin/companies/new"><Plus className="mr-2 h-4 w-4" />New company</Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Companies" value={data.companies.total} icon={Building2} to="/super-admin/companies" footer={`${data.companies.active} active · ${thisMonth?.created ?? 0} new this month`} />
        <KpiTile label="Users" value={data.users.total} icon={Users} footer={`${data.users.active} active`} />
        <KpiTile label="Pending module requests" value={data.pendingModuleRequests} icon={Inbox} to="/super-admin/module-requests" footer={`${data.approvedEntitlements} modules approved in total`} />
        <KpiTile label="Pending invitations" value={data.pendingInvitations} icon={Mail} to="/super-admin/invitations" footer="Not yet accepted, not expired" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Companies by status" className="lg:col-span-1">
          <ul className="space-y-2.5">
            {c.statusBreakdown.map((s) => (
              <li key={s.status} className="flex items-center justify-between gap-3 text-sm">
                <Link to={`/super-admin/companies?status=${s.status}`} className="hover:underline">
                  <Pill label={titleCase(s.status)} tone={COMPANY_STATUS_TONE[s.status]} />
                </Link>
                <span className="font-medium tabular-nums">{s.count}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="New companies per month" description={`${data.companies.total} in total`} className="lg:col-span-2">
          <MonthlyBars data={c.companyGrowth} name="New companies" />
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="New users per month" description={`${data.users.total} company users in total`}>
          <MonthlyBars data={c.userGrowth} name="New users" />
        </Panel>
        <Panel title="Module decisions per month">
          <ChartLegend items={[{ label: 'Approved', color: SERIES[0] }, { label: 'Rejected', color: SERIES[1] }]} />
          <div className="h-[168px]" role="img" aria-label={`Module requests approved and rejected per month: ${c.approvalTrend.map((d) => `${monthLong(d.month)} ${d.approved} approved, ${d.rejected} rejected`).join('; ')}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.approvalTrend} margin={{ top: 4, right: 4, left: -24, bottom: 0 }} barCategoryGap="24%" barGap={2}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="month" tickFormatter={monthLabel} {...axisProps} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} {...axisProps} width={44} />
                <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormat={monthLong} />} />
                <Bar dataKey="approved" name="Approved" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={16} />
                <Bar dataKey="rejected" name="Rejected" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Module popularity" description="Companies with each module approved (pending in brackets)" actions={<Link to="/super-admin/modules" className="text-xs font-medium text-primary hover:underline">Catalogue</Link>}>
          <ul className="space-y-2.5">
            {c.modulePopularity.map((m) => (
              <li key={m.key} className="text-sm" title={`${m.name}: ${m.approved} approved, ${m.pending} pending`}>
                <div className="mb-1 flex justify-between gap-2">
                  <span className="truncate">{m.name}</span>
                  <span className="tabular-nums text-muted-foreground">
                    <span className="font-medium text-foreground">{m.approved}</span>
                    {m.pending > 0 && ` (${m.pending})`}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: `${(m.approved / maxModule) * 100}%`, background: SERIES[0] }} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Recently registered" actions={<Link to="/super-admin/companies" className="text-xs font-medium text-primary hover:underline">All companies</Link>}>
          {data.recentCompanies.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No companies yet.</p>
          ) : (
            <ul className="divide-y">
              {data.recentCompanies.map((co) => (
                <li key={co.id}>
                  <Link to={`/super-admin/companies/${co.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-primary">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{co.name}</span>
                      <span className="block text-xs text-muted-foreground">{[co.city, co.state].filter(Boolean).join(', ') || '—'} · {date(co.createdAt)}</span>
                    </span>
                    <Pill label={titleCase(co.status)} tone={COMPANY_STATUS_TONE[co.status]} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent activity" actions={<Link to="/super-admin/audit-logs" className="text-xs font-medium text-primary hover:underline">Audit log</Link>}>
          <ul className="space-y-3">
            {data.recentActivity.map((a) => (
              <li key={a.id} className="text-sm">
                <div className="font-medium">{actionLabel(a.action)}</div>
                <div className="text-xs text-muted-foreground">
                  {a.actorEmail ?? 'System'}
                  {a.company ? ` · ${a.company.name}` : ''} · {dateTime(a.createdAt)}
                </div>
              </li>
            ))}
            {data.recentActivity.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No activity yet.</li>}
          </ul>
        </Panel>
      </div>
      <p className="mt-6 flex items-center gap-1.5 text-xs text-muted-foreground">
        <PackageCheck className="h-3.5 w-3.5" /> Super Admins see tenant administration only — never a company’s orders, stock or finance.
      </p>
    </div>
  );
}
