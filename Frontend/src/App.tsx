import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/toaster';
import { AppLayout } from '@/components/layout/AppLayout';
import { EmptyState } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { AuthProvider } from '@/lib/auth';
import { Allowed, CompanyHome, FullScreenLoader, PublicOnly, RequireCompany, RequirePlatform } from '@/components/auth/guards';

import Dashboard from '@/pages/Dashboard';
import LinksPage from '@/pages/LinksPage';
import InventoryPage from '@/pages/InventoryPage';
import StockCardPage from '@/pages/StockCardPage';
import ProductionPage from '@/pages/ProductionPage';
import CustomerInsightsPage from '@/pages/CustomerInsightsPage';
import ReportsHome from '@/pages/intelligence/ReportsHome';
import ReportView from '@/pages/intelligence/ReportView';
import KpiRegistryPage from '@/pages/intelligence/KpiRegistryPage';
import DataQualityPage from '@/pages/intelligence/DataQualityPage';
import OperationsHome from '@/pages/operations/OperationsHome';
import ProblemsPage from '@/pages/operations/ProblemsPage';
import ProblemDetailPage from '@/pages/operations/ProblemDetailPage';
import ProjectsPage from '@/pages/operations/ProjectsPage';
import ProjectDetailPage from '@/pages/operations/ProjectDetailPage';
import ParetoPage from '@/pages/operations/ParetoPage';
import FrameworksPage from '@/pages/operations/FrameworksPage';
import OperationsSettingsPage from '@/pages/operations/SettingsPage';
import TargetsPage from '@/pages/operations/TargetsPage';
import QualityPage from '@/pages/operations/QualityPage';
import FmeaPage from '@/pages/operations/FmeaPage';
import FmeaDetailPage from '@/pages/operations/FmeaDetailPage';
import OnePagerPage from '@/pages/operations/OnePagerPage';
import PokaYokePage from '@/pages/operations/PokaYokePage';
import SmedPage from '@/pages/operations/SmedPage';
import FiveSPage, { FiveSAuditForm, FiveSAuditPage } from '@/pages/operations/FiveSPage';
import PokaYokeDetailPage from '@/pages/operations/PokaYokeDetailPage';
import DefectTypesPage from '@/pages/DefectTypesPage';
import DowntimeReasonsPage from '@/pages/DowntimeReasonsPage';
import RunLinksPage from '@/pages/RunLinksPage';
import PilotReadinessPage from '@/pages/PilotReadinessPage';
import ProductionRunEntryPage from '@/pages/ProductionRunEntryPage';
import MaintenancePage from '@/pages/maintenance/MaintenancePage';
import MaintenanceJobPage from '@/pages/maintenance/MaintenanceJobPage';
import ProductionOrdersPage from '@/pages/production-orders/ProductionOrdersPage';
import ProductionOrderPage from '@/pages/production-orders/ProductionOrderPage';
import { ProductsPage, MaterialsPage, SuppliersPage, BusinessCustomersPage, MachinesPage, ManualJobsPage, StockIntakePage } from '@/pages/MasterPages';
import { OrdersListPage, OrderDetailPage } from '@/pages/OrdersPages';
import { FinancialDashboard, LedgerManagement, InvoicesPage, InvoiceDetails } from '@/pages/FinancePages';
import {
  AcceptInvitationPage, AcceptInvitationStart, ForgotPasswordPage, LoginPage, ResetPasswordPage, VerifyEmailPage,
} from '@/pages/auth/AuthPages';
import { AccountPage } from '@/pages/settings/AccountPage';
import { CompanySettingsPage } from '@/pages/settings/CompanySettingsPage';
import { ModulesPage } from '@/pages/settings/ModulesPage';
import { EmployeesPage } from '@/pages/settings/EmployeesPage';
import { RolesPage } from '@/pages/settings/RolesPage';
import { CompanyAuditPage } from '@/pages/settings/CompanyAuditPage';
import { OnboardingPage } from '@/pages/settings/OnboardingPage';
// Super Admin portal: loaded only when a Super Admin opens it (not part of the company ERP bundle).
const named = <M extends Record<string, unknown>, K extends keyof M>(load: () => Promise<M>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] as ComponentType })));
const PlatformLayout = named(() => import('@/pages/platform/PlatformLayout'), 'PlatformLayout');
const PlatformDashboard = named(() => import('@/pages/platform/PlatformDashboard'), 'PlatformDashboard');
const CompaniesPage = named(() => import('@/pages/platform/CompaniesPages'), 'CompaniesPage');
const NewCompanyPage = named(() => import('@/pages/platform/CompaniesPages'), 'NewCompanyPage');
const CompanyDetailPage = named(() => import('@/pages/platform/CompanyDetailPage'), 'CompanyDetailPage');
const CompanyModulesPage = named(() => import('@/pages/platform/CompanyModulesPage'), 'CompanyModulesPage');
const ModuleCatalogPage = named(() => import('@/pages/platform/ModulePages'), 'ModuleCatalogPage');
const ModuleRequestsPage = named(() => import('@/pages/platform/ModulePages'), 'ModuleRequestsPage');
const PlatformAuditPage = named(() => import('@/pages/platform/PlatformAdminPages'), 'PlatformAuditPage');
const PlatformEmailsPage = named(() => import('@/pages/platform/PlatformAdminPages'), 'PlatformEmailsPage');
const PlatformInvitationsPage = named(() => import('@/pages/platform/PlatformAdminPages'), 'PlatformInvitationsPage');
const PlatformSettingsPage = named(() => import('@/pages/platform/PlatformAdminPages'), 'PlatformSettingsPage');

import { MachineInputForm } from '@/components/forms/MachineInputForm';
import { ProductionInputForm } from '@/components/forms/ProductionInputForm';
import { ProductProductionInputForm } from '@/components/forms/ProductProductionInputForm';
import { RawMaterialInputForm, PackagingRawMaterialForm } from '@/components/forms/MaterialForm';
import { ProductDetailsInputForm } from '@/components/forms/ProductDetailsInputForm';
import { RawMaterialStockInputForm } from '@/components/forms/RawMaterialStockInputForm';
import { SupplierInputForm } from '@/components/forms/SupplierInputForm';
import { BusinessCustomerInputForm } from '@/components/forms/BusinessCustomerInputForm';
import { OrderManagementPage } from '@/components/forms/OrderManagementPage';
import OrderUpdatePage from '@/components/forms/OrderUpdatePage';
import { FinanceForm } from '@/components/forms/FinanceForm';
import { ManualJobInputForm } from '@/components/forms/ManualJobInputForm';

function NotFound() {
  return (
    <EmptyState
      className="mt-16"
      title="This page doesn't exist"
      description="The link may be old. Use the search (press /) or go back to the start."
      action={<Button asChild><Link to="/">Go to start</Link></Button>}
    />
  );
}

/** ERP page that needs `permission` (module enabled for the company + role holds it). */
const P = (permission: string, page: ReactNode) => <Allowed permission={permission}>{page}</Allowed>;

export default function App() {
  return (
    <ThemeProvider defaultTheme="light" storageKey="neuraops-theme">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public: sign-in and account links from emails */}
            <Route path="/login" element={<PublicOnly><LoginPage portal="company" /></PublicOnly>} />
            <Route path="/super-admin/login" element={<PublicOnly><LoginPage portal="platform" /></PublicOnly>} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
            <Route path="/accept-invitation" element={<AcceptInvitationStart />} />
            <Route path="/accept-invitation/:token" element={<AcceptInvitationPage />} />
            <Route path="/verify-email/:token" element={<VerifyEmailPage />} />

            {/* Super Admin portal — its own layout, platform sessions only */}
            <Route path="/super-admin" element={<RequirePlatform><Suspense fallback={<FullScreenLoader />}><PlatformLayout /></Suspense></RequirePlatform>}>
              <Route index element={<PlatformDashboard />} />
              <Route path="companies" element={<CompaniesPage />} />
              <Route path="companies/new" element={<NewCompanyPage />} />
              <Route path="companies/:companyId" element={<CompanyDetailPage />} />
              <Route path="companies/:companyId/modules" element={<CompanyModulesPage />} />
              <Route path="modules" element={<ModuleCatalogPage />} />
              <Route path="module-requests" element={<ModuleRequestsPage />} />
              <Route path="invitations" element={<PlatformInvitationsPage />} />
              <Route path="audit-logs" element={<PlatformAuditPage />} />
              <Route path="emails" element={<PlatformEmailsPage />} />
              <Route path="settings" element={<PlatformSettingsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>

            {/* Company ERP */}
            <Route element={<RequireCompany allowOnboarding><AppLayout /></RequireCompany>}>
              <Route index element={<CompanyHome />} />
              <Route path="dashboard" element={P('dashboard.view', <Dashboard />)} />
              <Route path="links" element={<LinksPage />} />

              {/* Reports & Intelligence */}
              <Route path="reports" element={P('reports.view', <ReportsHome />)} />
              <Route path="reports/kpis" element={P('reports.view', <KpiRegistryPage />)} />
              <Route path="reports/data-quality" element={P('reports.view', <DataQualityPage />)} />
              <Route path="reports/:key" element={P('reports.view', <ReportView />)} />

              {/* Operations Intelligence */}
              <Route path="operations" element={P('operations.view', <OperationsHome />)} />
              <Route path="operations/problems" element={P('operations.view', <ProblemsPage />)} />
              <Route path="operations/problems/:id" element={P('operations.view', <ProblemDetailPage />)} />
              <Route path="operations/projects" element={P('operations.view', <ProjectsPage />)} />
              <Route path="operations/projects/:id" element={P('operations.view', <ProjectDetailPage />)} />
              <Route path="operations/projects/:id/one-pager" element={P('operations.view', <OnePagerPage />)} />
              <Route path="operations/pareto" element={P('operations.view', <ParetoPage />)} />
              <Route path="operations/quality" element={P('operations.view', <QualityPage />)} />
              <Route path="operations/fmea" element={P('operations.view', <FmeaPage />)} />
              <Route path="operations/fmea/:id" element={P('operations.view', <FmeaDetailPage />)} />
              <Route path="operations/poka-yoke" element={P('operations.view', <PokaYokePage />)} />
              <Route path="operations/smed" element={P('operations.view', <SmedPage />)} />
              <Route path="operations/5s" element={P('operations.view', <FiveSPage />)} />
              <Route path="operations/5s/new" element={P('operations.manage', <FiveSAuditForm />)} />
              <Route path="operations/5s/:id" element={P('operations.view', <FiveSAuditPage />)} />
              <Route path="operations/poka-yoke/:id" element={P('operations.view', <PokaYokeDetailPage />)} />
              <Route path="operations/frameworks" element={P('operations.view', <FrameworksPage />)} />
              <Route path="operations/settings" element={P('operations.view', <OperationsSettingsPage />)} />
              <Route path="operations/targets" element={P('operations.view', <TargetsPage />)} />
              <Route path="account" element={<AccountPage />} />
              <Route path="onboarding" element={<OnboardingPage />} />

              {/* Company administration */}
              <Route path="settings/company" element={P('settings.view', <CompanySettingsPage />)} />
              <Route path="settings/modules" element={P('settings.modules', <ModulesPage />)} />
              <Route path="settings/employees" element={P('employees.view', <EmployeesPage />)} />
              <Route path="settings/roles" element={P('employees.view', <RolesPage />)} />
              <Route path="settings/permissions" element={<Navigate to="/settings/roles" replace />} />
              <Route path="settings/audit" element={P('settings.audit', <CompanyAuditPage />)} />

              {/* Sales */}
              <Route path="ordermanagement" element={P('sales.create', <OrderManagementPage />)} />
              <Route path="orderupdate" element={P('sales.edit', <OrderUpdatePage />)} />
              <Route path="in-progressorders" element={P('sales.view', <OrdersListPage key="open" mode="open" />)} />
              <Route path="completedorders" element={P('sales.view', <OrdersListPage key="closed" mode="closed" />)} />
              <Route path="orders/:orderId" element={P('sales.view', <OrderDetailPage />)} />
              <Route path="customerinsights" element={P('sales.view', <CustomerInsightsPage />)} />

              {/* Production */}
              <Route path="production-runs" element={P('production.create', <ProductionRunEntryPage />)} />
              <Route path="production-orders" element={P('production.view', <ProductionOrdersPage />)} />
              <Route path="production-orders/:id" element={P('production.view', <ProductionOrderPage />)} />
              <Route path="production-entry" element={P('production.create', <ProductionInputForm />)} />
              <Route path="productproduction-entry" element={P('production.create', <ProductProductionInputForm />)} />
              <Route path="production" element={P('production.view', <ProductionPage />)} />
              <Route path="defect-types" element={P('production.view', <DefectTypesPage />)} />
              <Route path="downtime-reasons" element={P('production.view', <DowntimeReasonsPage />)} />
              <Route path="run-links" element={P('production.view', <RunLinksPage />)} />
              <Route path="production-readiness" element={P('production.view', <PilotReadinessPage />)} />
              <Route path="maintenance" element={P('maintenance.view', <MaintenancePage />)} />
              <Route path="maintenance/:id" element={P('maintenance.view', <MaintenanceJobPage />)} />

              {/* Inventory */}
              <Route path="inventory" element={P('inventory.view', <InventoryPage />)} />
              <Route path="inventory/:type/:id" element={P('inventory.view', <StockCardPage />)} />
              <Route path="rawmaterialstock-entry" element={P('grn.create', <RawMaterialStockInputForm />)} />
              <Route path="stock-intake" element={P('grn.view', <StockIntakePage />)} />
              <Route path="rawmaterial" element={P('inventory.view', <MaterialsPage key="raw" kind="raw" />)} />
              <Route path="rawmaterial-entry" element={P('inventory.create', <RawMaterialInputForm key="raw-new" />)} />
              <Route path="rawmaterial-entry/:id" element={P('inventory.edit', <RawMaterialInputForm key="raw-edit" />)} />
              <Route path="packaging" element={P('inventory.view', <MaterialsPage key="pack" kind="packaging" />)} />
              <Route path="packaginrawmaterial-entry" element={P('inventory.create', <PackagingRawMaterialForm key="pack-new" />)} />
              <Route path="packaginrawmaterial-entry/:id" element={P('inventory.edit', <PackagingRawMaterialForm key="pack-edit" />)} />

              {/* Masters */}
              <Route path="products" element={P('products.view', <ProductsPage />)} />
              <Route path="product-entry" element={P('products.create', <ProductDetailsInputForm key="new" />)} />
              <Route path="product-entry/:id" element={P('products.edit', <ProductDetailsInputForm key="edit" />)} />
              <Route path="machines" element={P('machines.view', <MachinesPage />)} />
              <Route path="machine-entry" element={P('machines.create', <MachineInputForm key="new" />)} />
              <Route path="machine-entry/:id" element={P('machines.edit', <MachineInputForm key="edit" />)} />
              <Route path="manualjobs" element={P('products.view', <ManualJobsPage />)} />
              <Route path="manualjob-entry" element={P('products.create', <ManualJobInputForm key="new" />)} />
              <Route path="manualjob-entry/:id" element={P('products.edit', <ManualJobInputForm key="edit" />)} />
              <Route path="businesscustomers" element={P('customers.view', <BusinessCustomersPage />)} />
              <Route path="businesscustomer-entry" element={P('customers.create', <BusinessCustomerInputForm key="new" />)} />
              <Route path="businesscustomer-entry/:id" element={P('customers.edit', <BusinessCustomerInputForm key="edit" />)} />
              <Route path="suppliers" element={P('suppliers.view', <SuppliersPage />)} />
              <Route path="supplier-entry" element={P('suppliers.create', <SupplierInputForm key="new" />)} />
              <Route path="supplier-entry/:id" element={P('suppliers.edit', <SupplierInputForm key="edit" />)} />

              {/* Finance */}
              <Route path="financialdashboard" element={P('ledgers.view', <FinancialDashboard />)} />
              <Route path="ledgermanagement" element={P('ledgers.view', <LedgerManagement />)} />
              <Route path="invoices" element={P('invoicing.view', <InvoicesPage />)} />
              <Route path="invoicedetails/:id" element={P('invoicing.view', <InvoiceDetails />)} />
              <Route path="finance" element={P('finance.view', <FinanceForm />)} />

              {/* Old URLs */}
              <Route path="data-entry" element={<Navigate to="/production-entry" replace />} />
              <Route path="y" element={<Navigate to="/production" replace />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          <Toaster />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
