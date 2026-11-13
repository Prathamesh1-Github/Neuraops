import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/toaster';
import { AppLayout } from '@/components/layout/AppLayout';
import { EmptyState } from '@/components/common/ui';
import { Button } from '@/components/ui/button';

import Dashboard from '@/pages/Dashboard';
import LinksPage from '@/pages/LinksPage';
import InventoryPage from '@/pages/InventoryPage';
import ProductionPage from '@/pages/ProductionPage';
import CustomerInsightsPage from '@/pages/CustomerInsightsPage';
import { ProductsPage, MaterialsPage, SuppliersPage, BusinessCustomersPage, MachinesPage, ManualJobsPage, StockIntakePage } from '@/pages/MasterPages';
import { OrdersListPage, OrderDetailPage } from '@/pages/OrdersPages';
import { FinancialDashboard, LedgerManagement, InvoicesPage, InvoiceDetails } from '@/pages/FinancePages';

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
      description="The link may be old. Use the search (press /) or go back to the dashboard."
      action={<Button asChild><Link to="/">Go to dashboard</Link></Button>}
    />
  );
}

export default function App() {
  return (
    <ThemeProvider defaultTheme="light" storageKey="neuraops-theme">
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="links" element={<LinksPage />} />

            {/* Sales */}
            <Route path="ordermanagement" element={<OrderManagementPage />} />
            <Route path="orderupdate" element={<OrderUpdatePage />} />
            <Route path="in-progressorders" element={<OrdersListPage key="open" mode="open" />} />
            <Route path="completedorders" element={<OrdersListPage key="closed" mode="closed" />} />
            <Route path="orders/:orderId" element={<OrderDetailPage />} />
            <Route path="customerinsights" element={<CustomerInsightsPage />} />

            {/* Production */}
            <Route path="production-entry" element={<ProductionInputForm />} />
            <Route path="productproduction-entry" element={<ProductProductionInputForm />} />
            <Route path="production" element={<ProductionPage />} />

            {/* Inventory */}
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="rawmaterialstock-entry" element={<RawMaterialStockInputForm />} />
            <Route path="stock-intake" element={<StockIntakePage />} />
            <Route path="rawmaterial" element={<MaterialsPage key="raw" kind="raw" />} />
            <Route path="rawmaterial-entry" element={<RawMaterialInputForm key="raw-new" />} />
            <Route path="rawmaterial-entry/:id" element={<RawMaterialInputForm key="raw-edit" />} />
            <Route path="packaging" element={<MaterialsPage key="pack" kind="packaging" />} />
            <Route path="packaginrawmaterial-entry" element={<PackagingRawMaterialForm key="pack-new" />} />
            <Route path="packaginrawmaterial-entry/:id" element={<PackagingRawMaterialForm key="pack-edit" />} />

            {/* Masters */}
            <Route path="products" element={<ProductsPage />} />
            <Route path="product-entry" element={<ProductDetailsInputForm key="new" />} />
            <Route path="product-entry/:id" element={<ProductDetailsInputForm key="edit" />} />
            <Route path="machines" element={<MachinesPage />} />
            <Route path="machine-entry" element={<MachineInputForm key="new" />} />
            <Route path="machine-entry/:id" element={<MachineInputForm key="edit" />} />
            <Route path="manualjobs" element={<ManualJobsPage />} />
            <Route path="manualjob-entry" element={<ManualJobInputForm key="new" />} />
            <Route path="manualjob-entry/:id" element={<ManualJobInputForm key="edit" />} />
            <Route path="businesscustomers" element={<BusinessCustomersPage />} />
            <Route path="businesscustomer-entry" element={<BusinessCustomerInputForm key="new" />} />
            <Route path="businesscustomer-entry/:id" element={<BusinessCustomerInputForm key="edit" />} />
            <Route path="suppliers" element={<SuppliersPage />} />
            <Route path="supplier-entry" element={<SupplierInputForm key="new" />} />
            <Route path="supplier-entry/:id" element={<SupplierInputForm key="edit" />} />

            {/* Finance */}
            <Route path="financialdashboard" element={<FinancialDashboard />} />
            <Route path="ledgermanagement" element={<LedgerManagement />} />
            <Route path="invoices" element={<InvoicesPage />} />
            <Route path="invoicedetails/:id" element={<InvoiceDetails />} />
            <Route path="finance" element={<FinanceForm />} />

            {/* Old URLs */}
            <Route path="data-entry" element={<Navigate to="/production-entry" replace />} />
            <Route path="y" element={<Navigate to="/production" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
        <Toaster />
      </BrowserRouter>
    </ThemeProvider>
  );
}
