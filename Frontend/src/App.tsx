import { useState } from 'react';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/toaster';
import Dashboard from '@/components/Dashboard';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';
import { cn } from '@/lib/utils';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { DataEntryForm } from './components/DataEntryForm';
import { MachineInputForm } from './components/forms/MachineInputForm';
import { ProductionInputForm } from './components/forms/ProductionInputForm';
import { RawMaterialInputForm } from './components/forms/RawMaterialInputForm';
import { MachineDetailsView } from './components/display/MachineDetailsView';
import { ProductDetailsInputForm } from './components/forms/ProductDetailsInputForm';
import { RawMaterialStockInputForm } from './components/forms/RawMaterialStockInputForm';
import { SupplierInputForm } from './components/forms/SupplierInputForm';
import { BusinessCustomerInputForm } from './components/forms/BusinessCustomerInputForm';
import { OrderManagementPage } from './components/forms/OrderManagementPage';
import OrderUpdatePage from './components/forms/OrderUpdatePage';
import { ProductProductionInputForm } from './components/forms/ProductProductionInputForm';
import CompletedOrdersPage from './components/display/CompletedOrdersPage';
import { FinanceForm } from "./components/forms/FinanceForm";
import OrdersInProgress from './components/display/OrdersInProgress';
import OrderDetail from './components/display/OrderDetail';
import CustomerInsights from './components/display/CustomerInsights/CustomerInsights';
import { BusinessCustomersPage } from './components/display/BusinessCustomerPage';
import { ProductsPage } from './components/display/ProductPage';
import { SuppliersPage } from './components/display/SupplierPage';
import { RawMaterialPage } from './components/display/RawMaterialPage';
import { PackagingRawMaterialForm } from './components/forms/PackagingRawMaterialForm';
import ERPStyleLinkGrid from './components/display/ERPStyleLinkGrid';
import FinancialDashboard from './components/Financial/FinancialDashboard';
import InvoiceDetails from './components/Financial/InvoiceDetails';
import LedgerManagement from './components/Financial/LedgerManagement';
import { ManualJobInputForm } from './components/forms/ManualJobInputForm';
import MainProduction from './components/display/Production/MainProduction';

function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <ThemeProvider defaultTheme="system" storageKey="neuraops-theme">
      <Router>
        <div className="min-h-screen bg-background">
          <div className="flex h-screen overflow-hidden">
            <Sidebar open={sidebarOpen} onOpenChange={setSidebarOpen} />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <Header
                sidebarOpen={sidebarOpen}
                setSidebarOpen={setSidebarOpen}
              />
              <main
                className={cn(
                  "flex-1 overflow-y-auto p-4 md:p-6",
                  !sidebarOpen && "md:ml-16"
                )}
              >
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/data-entry" element={<DataEntryForm />} />
                  <Route path="/machine-entry" element={<MachineInputForm />} />
                  <Route path="/machines" element={<MachineDetailsView />} />
                  <Route
                    path="/production-entry"
                    element={<ProductionInputForm />}
                  />
                  <Route
                    path="/productproduction-entry"
                    element={<ProductProductionInputForm />}
                  />
                  <Route
                    path="/rawmaterial-entry"
                    element={<RawMaterialInputForm />}
                  />
                  <Route
                    path="/packaginrawmaterial-entry"
                    element={<PackagingRawMaterialForm />}
                  />
                  <Route
                    path="/product-entry"
                    element={<ProductDetailsInputForm />}
                  />
                  <Route
                    path="/rawmaterialstock-entry"
                    element={<RawMaterialStockInputForm />}
                  />
                  <Route
                    path="/supplier-entry"
                    element={<SupplierInputForm />}
                  />
                  <Route
                    path="/businesscustomer-entry"
                    element={<BusinessCustomerInputForm />}
                  />
                  <Route
                    path="/ordermanagement"
                    element={<OrderManagementPage />}
                  />
                  <Route path="/orderupdate" element={<OrderUpdatePage />} />
                  <Route path="/finance" element={<FinanceForm />} />
                  <Route path="/completedorders" element={<CompletedOrdersPage />} />

                  <Route path="/in-progressorders" element={<OrdersInProgress />} />
                  <Route path="/orders/:orderId" element={<OrderDetail />} />
                  <Route path="/customerinsights" element={<CustomerInsights />} />
                  <Route path="/businesscustomers" element={<BusinessCustomersPage/>} />
                  <Route path="/products" element={<ProductsPage />} />
                  <Route path="/suppliers" element={<SuppliersPage/>} />
                  <Route path="/rawmaterial" element={<RawMaterialPage/>} />
                  <Route path="/links" element={<ERPStyleLinkGrid/>} />

                  <Route path="/financialdashboard" element={<FinancialDashboard/>} />
                  <Route path="/invoicedetails/:id" element={<InvoiceDetails />} />
                  <Route path="/ledgermanagement" element={<LedgerManagement/>} />

                  <Route path="/manualjob-entry" element={<ManualJobInputForm />} />
                  <Route path="/y" element={<MainProduction />} />
                </Routes>
              </main>
            </div>
          </div>
        </div>
        <Toaster />
      </Router>
    </ThemeProvider>
  );
}

export default App;
