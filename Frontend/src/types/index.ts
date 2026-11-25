// Shapes returned by the API. Kept in step with Backend/models/*.js.

export const PAYMENT_MODES = ['UPI', 'NEFT', 'RTGS', 'Bank Transfer', 'Cash', 'Cheque'] as const;
export const UOMS = ['Kg', 'Liters', 'Meters', 'Pieces', 'Rolls', 'Boxes', 'Other'] as const;
export const PAYMENT_TERMS = ['Advance Payment', 'COD', 'Net 15', 'Net 30', 'Net 45', 'Net 60'] as const;
export const TERM_DAYS: Record<string, number> = { 'Advance Payment': 0, COD: 0, 'Net 15': 15, 'Net 30': 30, 'Net 45': 45, 'Net 60': 60 };
export const SHIFTS = ['General', 'Day', 'Night'] as const;
export const MACHINE_STATUS = ['Running', 'Idle', 'Under Maintenance', 'Breakdown'] as const;

export type PaymentMode = (typeof PAYMENT_MODES)[number];

interface Doc {
  _id: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Supplier extends Doc {
  supplierName: string;
  contactPerson: string;
  phoneNumber: string;
  email: string;
  address: string;
  gstNumber: string;
  paymentTerms: string;
  creditDays: number;
  materialsSupplied: string[];
}

export interface Customer extends Doc {
  customerName: string;
  contactPerson: string;
  phoneNumber: string;
  email: string;
  companyAddress: string;
  gstNumber: string;
  fssaiNumber?: string;
  cinNumber?: string;
  preferredPaymentTerms: string;
  creditOfPayment: string;
  creditDays: number;
  orderFrequency: string;
  productsOrdered: { productId: string; productName: string; averageQuantity: number }[];
}

export interface Material extends Doc {
  rawMaterialName: string;
  rawMaterialCode: string;
  category: string;
  preferredSuppliers: string[];
  supplierPartNumber?: string;
  purchaseUOM: string;
  leadTime: number;
  minimumOrderQuantity: number;
  pricePerUnit: number;
  lastPurchasePrice?: number;
  stockLocation?: string;
  currentStockLevel: number;
  reorderPoint: number;
  safetyStockLevel: number;
  shelfLife?: string;
  storageConditions?: string;
  scrapWastageRate?: number;
  qualityStandards: string[];
  testingRequirements: boolean;
  msds?: string;
  stockValue?: number;
  stockStatus?: 'Healthy' | 'Reorder' | 'Critical';
  productsUsedFor?: { productId: { _id: string; productName: string; productId?: string } | string; unitsPerPackage: number }[];
}

export interface Machine extends Doc {
  machineId: string;
  machineName: string;
  machineType: string;
  manufacturer: string;
  modelNumber: string;
  yearOfManufacture?: number;
  machineLocation: string;
  status: string;
  powerRequirement?: number;
  voltagePhase: string;
  operatingPressure?: number;
  numberOfCavities?: number;
  idealCycleTime?: number;
  maxProductionCapacity?: number;
  availableMachineTime?: number;
  chillerRequirement?: number;
  compressedAirRequirement?: number;
  coolingSystemType: string;
  lastMaintenanceDate: string;
  nextScheduledMaintenanceDate: string;
  maintenanceFrequency: string;
  mtbf?: number;
  mttr?: number;
  supplierContact: string;
  oee?: number;
  machineDowntime?: number;
  unplannedDowntime?: number;
  predictiveMaintenanceSystem: boolean;
  initialMachineCost?: number;
  annualMaintenanceCost?: number;
  energyConsumptionPerUnit?: number;
  totalEnergyCostPerMonth?: number;
  materialCostPerUnit?: number;
  additionalNotes?: string;
}

export interface ManualJob extends Doc {
  jobName: string;
  department: string;
  jobType: string;
  jobDescription?: string;
  expectedTimePerUnit: number;
  rawMaterials: { rawMaterialId: string; rawMaterialName: string }[];
  toolRequirement: string[];
  costType: string;
  costRate?: number;
}

export interface Product extends Doc {
  productId: string;
  productName: string;
  productCategory: string;
  productSKU: string;
  productVariant?: string;
  sellingPrice: number;
  batchSize: number;
  productWeight: number;
  rawMaterials: { rawMaterialId: string; quantity: number }[];
  components: { productId: { _id: string; productName: string; productId: string; totalProductionCost: number; currentStock: number } | string; quantity: number }[];
  machines: { machineId: string; cycleTime: number }[];
  manualJobs: { jobId: { _id: string; jobName: string; expectedTimePerUnit: number } | string; expectedTimePerUnit?: number }[];
  productionWorkflow: { type: 'machine' | 'manual'; refId: string; stepName?: string; order: number }[];
  cycleTime: number;
  totalMaterialCost: number;
  laborCost: number;
  machineCost: number;
  overheadCost: number;
  totalProductionCost: number;
  profitMargin: number;
  finalSellingPrice: number;
  actualMargin?: number;
  stockValue?: number;
  currentStock: number;
  minimumStockLevel: number;
  reorderPoint: number;
  leadTime: number;
  qualityCheckRequired: boolean;
  inspectionCriteria?: string;
  defectTolerance?: number;
}

export interface Production extends Doc {
  machineId: string;
  productId?: { _id: string; productName: string; productId: string } | string | null;
  productionDate: string;
  shift: string;
  operatorName?: string;
  availableMachineTime: number;
  plannedProductionTime: number;
  totalDowntime: number;
  changeoverTime: number;
  idealCycleTime: number;
  totalUnitsProduced: number;
  scrapUnits: number;
  reworkUnits: number;
  actualMachineRunTime: number;
  goodUnitsProduced: number;
  goodUnitsWithoutRework: number;
  maxProductionCapacity: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  /** Optional defect lines classifying some of the scrap / rework (Operations Intelligence phase 3). */
  defects?: ProductionDefect[];
  downtimes?: ProductionDowntime[];
  changeovers?: Array<{ fromProductId: string; fromProduct: string; toProductId: string; toProduct: string; totalMinutes: number; internalMinutes: number; externalMinutes: number; activities: Array<{ description: string; minutes: number; kind: 'internal' | 'external' }> }>;
  /** D8: how the entry was saved; `run_entry` runs are never deleted, only corrected. */
  recordedVia?: 'machine_entry' | 'run_entry';
  /** D8 slice 4: the linked stock record (only linked runs can be corrected). */
  productEntryId?: string;
  /** D8 slice 4: set on a record replaced by a correction (shown only with "Show corrected originals"). */
  supersededAt?: string;
  supersededById?: string;
  /** D8 slice 4: the record this one replaced through a correction. */
  correctedFromId?: string;
  /** D8 slice 5: the production order the run was saved against. */
  productionOrderId?: string;
  productionOrderNumber?: string;
}

export interface DefectType extends Doc {
  code: string;
  name: string;
  category?: string;
  description?: string;
  active: boolean;
  usedOnLines?: number;
}

export type DefectDisposition = 'Scrap' | 'Rework';

export interface DowntimeReason extends Doc {
  code: string;
  name: string;
  planned: boolean;
  standard: boolean;
  description?: string;
  active: boolean;
  usedOnLines?: number;
}

export interface ProductionDowntime {
  reasonId: string;
  code: string;
  name: string;
  planned: boolean;
  minutes: number;
  note?: string;
}

export interface ProductionDefect {
  defectTypeId: string;
  code: string;
  name: string;
  disposition: DefectDisposition;
  quantity: number;
}

export interface ProductProduction extends Doc {
  productId: { _id: string; productName: string; productId: string; productCategory?: string } | null;
  /** D8: the machine entry this stock record is linked to, and how that run was saved. */
  productionId?: string;
  recordedVia?: 'machine_entry' | 'run_entry';
  machineId?: string;
  productionDate: string;
  shift: string;
  totalUnitsProduced: number;
  scrapUnits: number;
  reworkUnits: number;
  goodUnitsProduced: number;
  goodUnitsWithoutRework: number;
  estimatedMaterialUsed: Record<string, number>;
  actualMaterialUsed: Record<string, number>;
  componentsConsumed: Record<string, number>;
  materialCost: number;
  notes?: string;
  /** D8 slice 4: correction history (see Production). */
  supersededAt?: string;
  supersededById?: string;
  correctedFromId?: string;
}

export interface Payment {
  _id?: string;
  amount: number;
  date: string;
  transactionId?: string;
  mode: string;
  notes?: string;
}

export interface CreditNote {
  _id?: string;
  amount: number;
  reason: string;
  date: string;
  status: string;
  notes?: string;
}

export interface Order extends Doc {
  orderNumber: string;
  customerId: { _id: string; customerName: string; contactPerson?: string; phoneNumber?: string; email?: string; gstNumber?: string; companyAddress?: string } | null;
  productId: { _id: string; productName: string; productId?: string; currentStock?: number } | null;
  salesLedger?: string | SalesLedger;
  quantityOrdered: number;
  quantityDelivered: number;
  remainingQuantity: number;
  orderDate: string;
  deliveryDate: string;
  sellingPrice: number;
  gstRate: number;
  deliveryCost: number;
  orderCompletionDate?: string;
  status: 'In Progress' | 'Completed' | 'Partially Cancelled' | 'Fully Cancelled';
  deliveries: { _id: string; date: string; quantity: number; invoice?: string }[];
  advancePayment?: { amount: number; date?: string; transactionId?: string; mode?: string };
  payments: Payment[];
  creditNotes: CreditNote[];
  financialStatus: string;
  paymentTerms: { creditPeriod: number; advanceRequired: boolean; advancePercentage: number };
  notes?: string;
  // virtuals
  subtotal: number;
  taxAmount: number;
  totalOrderValue: number;
  totalPaidAmount: number;
  totalCredits: number;
  pendingAmount: number;
  deliveredValue: number;
  paymentDueDate?: string;
  isDeliveryOverdue?: boolean;
}

export interface SalesLedger extends Doc {
  order: Order | string;
  customer: { _id: string; customerName: string } | string;
  totalAmount: number;
  receivedPayments: Payment[];
  adjustments: { amount: number; reason?: string; date: string; notes?: string }[];
  status: string;
  dueDate: string;
  totalReceived: number;
  totalAdjusted: number;
  balance: number;
  customerName?: string;
  orderInfo?: {
    orderNumber: string;
    productName?: string;
    quantityOrdered: number;
    quantityDelivered: number;
    status: string;
    deliveredValue: number;
    advance: number;
    totalReceived: number;
    totalOrderValue: number;
    creditNotes: number;
    overallBalance: number;
    totalIngoOutgo: number;
  };
}

export interface PurchaseLedger extends Doc {
  purchaseRef: string;
  supplier: { name: string; contactPerson?: string; phone?: string; email?: string; gstNumber?: string };
  supplierInvoiceNumber?: string;
  totalAmount: number;
  paidPayments: Payment[];
  status: string;
  purchaseDate: string;
  dueDate: string;
  items: { materialCode: string; materialName: string; quantity: number; unitPrice: number; totalPrice: number }[];
  totalPaid: number;
  balance: number;
}

export interface Invoice extends Doc {
  invoiceNumber: string;
  order: { _id: string; orderNumber: string; quantityOrdered: number; quantityDelivered: number; status: string; paymentTerms?: { creditPeriod: number }; gstRate?: number } | null;
  customer: Customer | null;
  type: 'Partial' | 'Final';
  items: { product: { _id: string; productName: string; productId?: string; productSKU?: string } | null; quantity: number; unitPrice: number; totalPrice: number }[];
  subtotal: number;
  taxRate: number;
  tax: number;
  deliveryCost: number;
  totalAmount: number;
  status: string;
  issueDate: string;
  dueDate: string;
  notes?: string;
}

export interface StockIntake extends Doc {
  grnNumber: string;
  materialType: 'raw' | 'packaging';
  rawMaterialId: string;
  materialName: string;
  batchNumber: string;
  dateReceived: string;
  expiryDate?: string;
  quantityReceived: number;
  unitOfMeasurement: string;
  pricePerUnit: number;
  gstRate: number;
  totalCost: number;
  taxAmount: number;
  grandTotal: number;
  stockLocation: string;
  supplierName: string;
  supplierInvoiceNumber?: string;
}

export interface FinanceRecord extends Doc {
  period: string;
  rawMaterialCost: number;
  packagingCost: number;
  laborCost: number;
  utilityCost: number;
  shippingLogisticsCost: number;
  overheadCosts: number;
  machineMaintenanceCost: number;
  machineDepreciationCost: number;
  marketingAdvertisingExpense: number;
  warehousingStorageCost: number;
  otherFixedCost: number;
  totalRevenue: number;
  totalProductionVolume: number;
  unitsSold: number;
  openingInventoryValue: number;
  closingInventoryValue: number;
  leadTimeForMaterialProcurement: number;
  monthlyInflow: number;
  monthlyOutflow: number;
  upcomingPayments: { name: string; amount: number; dueInDays: number }[];
  costReductionSuggestions: { area: string; savingPerUnit: number; impact: 'High' | 'Medium' | 'Low'; description: string }[];
  totalVariableCost: number;
  totalFixedCost: number;
  productionCost: number;
  costOfGoodsSold: number;
  operatingExpenses: number;
  grossProfit: number;
  netProfit: number;
  grossProfitMargin: number;
  netProfitMargin: number;
  variableCostPerUnit: number;
  sellingPricePerUnit: number;
  costPerUnit: number;
  breakevenPoint: number;
  breakevenRevenue: number;
  averageInventoryValue: number;
  inventoryTurnover: number;
  netCashFlow: number;
  previous?: FinanceRecord | null;
}

export interface OeeAggregate {
  entries: number;
  plannedMinutes: number;
  availableMinutes: number;
  runMinutes: number;
  downtimeMinutes: number;
  changeoverMinutes: number;
  totalUnits: number;
  goodUnits: number;
  scrapUnits: number;
  reworkUnits: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  defectRate: number;
  reworkRate: number;
  firstPassYield: number;
  capacityUtilization: number;
  utilization: number;
  unitsPerHour: number;
}

export interface InventoryRow {
  _id: string;
  type: 'raw' | 'packaging' | 'product';
  code: string;
  name: string;
  category: string;
  uom: string;
  currentStock: number;
  reorderPoint: number;
  safetyStock: number;
  unitCost: number;
  stockValue: number;
  leadTime: number;
  minimumOrderQuantity?: number;
  avgDailyUsage: number;
  daysOfCover: number | null;
  suggestedReorderPoint: number | null;
  eoq: number | null;
  batchSize?: number;
  status: 'Healthy' | 'Reorder' | 'Critical';
}
