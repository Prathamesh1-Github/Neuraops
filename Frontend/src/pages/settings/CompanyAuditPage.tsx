import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { AuditColumns, FilterSelect, ServerTable } from '@/components/admin/kit';
import { dateTime } from '@/lib/format';

export interface AuditRow {
  id: string;
  createdAt: string;
  actorEmail: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  companyName?: string | null;
}

export const AUDIT_FILTERS = [
  { value: '', label: 'All activity' },
  { value: 'auth.', label: 'Sign-ins' },
  { value: 'employee.', label: 'Employees' },
  { value: 'invitation.', label: 'Invitations' },
  { value: 'role.', label: 'Roles' },
  { value: 'module.', label: 'Modules' },
  { value: 'company.', label: 'Company' },
];

/** The company's own audit trail (nothing from other companies). */
export function CompanyAuditPage() {
  const [action, setAction] = useState('');
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Audit log" description="Sign-ins, invitations, role and permission changes, module decisions and settings changes. Records cannot be edited or deleted." icon={ScrollText} />
      <ServerTable<AuditRow>
        endpoint="/company/audit-logs"
        params={{ action: action || undefined }}
        rowKey={(r) => r.id}
        searchPlaceholder="Search action or person"
        filters={<FilterSelect label="Activity type" value={action} onChange={setAction} options={AUDIT_FILTERS} />}
        columns={AuditColumns<AuditRow>(false, dateTime)}
      />
    </div>
  );
}
