import { url, type TestApp } from './app';

export const day = (offset: number, hour = 10): string => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

export interface Plant {
  resinId: string;
  cartonId: string;
  preformId: string;
  capId: string;
  bottleId: string;
  jobId: string;
  customerId: string;
  advanceCustomerId: string;
}

/** A small plant built through the API: resin → preform; cap; bottle = preform + cap; carton packaging. */
export async function buildPlant(t: TestApp): Promise<Plant> {
  const post = async (path: string, body: object, key: string) => {
    const res = await t.api().post(url(path)).send(body);
    if (res.status !== 201) throw new Error(`${path} → ${res.status} ${JSON.stringify(res.body)}`);
    return res.body[key]._id as string;
  };
  await post(
    '/suppliers',
    {
      supplierName: 'Resin Co',
      contactPerson: 'R',
      phoneNumber: '1',
      email: 'r@resin.example',
      address: 'A',
      gstNumber: 'G1',
      paymentTerms: 'Net 30',
    },
    'supplier',
  );
  await post(
    '/suppliers',
    {
      supplierName: 'Box Co',
      contactPerson: 'B',
      phoneNumber: '2',
      email: 'b@box.example',
      address: 'B',
      gstNumber: 'G2',
      paymentTerms: 'COD',
    },
    'supplier',
  );
  const resinId = await post(
    '/rawmaterial',
    {
      rawMaterialName: 'PET resin',
      rawMaterialCode: 'RM-PET',
      category: 'Resin',
      purchaseUOM: 'Kg',
      leadTime: 7,
      minimumOrderQuantity: 100,
      pricePerUnit: 100,
      currentStockLevel: 1000,
      reorderPoint: 300,
      safetyStockLevel: 100,
    },
    'rawMaterial',
  );
  await post(
    '/rawmaterial',
    {
      rawMaterialName: 'HDPE resin',
      rawMaterialCode: 'RM-HDPE',
      category: 'Resin',
      purchaseUOM: 'Kg',
      leadTime: 5,
      minimumOrderQuantity: 100,
      pricePerUnit: 80,
      currentStockLevel: 500,
    },
    'rawMaterial',
  );
  const cartonId = await post(
    '/packaging-materials',
    {
      rawMaterialName: 'Carton',
      rawMaterialCode: 'PK-CTN',
      category: 'Box',
      purchaseUOM: 'Pieces',
      leadTime: 2,
      minimumOrderQuantity: 10,
      pricePerUnit: 50,
      currentStockLevel: 10,
    },
    'material',
  );
  await post(
    '/machine',
    {
      machineId: 'IMM-1',
      machineName: 'Preform press',
      machineType: 'Injection',
      manufacturer: 'M',
      modelNumber: '1',
      machineLocation: 'A',
      voltagePhase: '415',
      coolingSystemType: 'Water',
      lastMaintenanceDate: day(-30),
      nextScheduledMaintenanceDate: day(3),
      maintenanceFrequency: 'Monthly',
      supplierContact: 'S',
      idealCycleTime: 0.25,
      availableMachineTime: 22,
    },
    'machine',
  );
  const jobId = await post(
    '/manualjob',
    {
      jobName: 'Inspection',
      department: 'QC',
      jobType: 'Quality Check',
      expectedTimePerUnit: 0.01,
      costType: 'Hourly',
    },
    'job',
  );
  const base = {
    productCategory: 'Part',
    batchSize: 1000,
    productWeight: 10,
    minimumStockLevel: 0,
    reorderPoint: 0,
    leadTime: 1,
    profitMargin: 20,
  };
  const preformId = await post(
    '/product',
    {
      ...base,
      productId: 'PF',
      productName: 'Preform',
      productSKU: 'SKU-PF',
      sellingPrice: 4,
      rawMaterials: [{ rawMaterialId: 'RM-PET', quantity: 0.025 }],
      machines: [{ machineId: 'IMM-1', cycleTime: 0.25 }],
      manualJobs: [{ jobId }],
      laborCost: 0.1,
      currentStock: 0,
    },
    'product',
  );
  const capId = await post(
    '/product',
    {
      ...base,
      productId: 'CAP',
      productName: 'Cap',
      productSKU: 'SKU-CAP',
      sellingPrice: 0.5,
      rawMaterials: [{ rawMaterialId: 'RM-HDPE', quantity: 0.002 }],
      currentStock: 10000,
    },
    'product',
  );
  const bottleId = await post(
    '/product',
    {
      ...base,
      productId: 'BTL',
      productName: 'Bottle',
      productSKU: 'SKU-BTL',
      sellingPrice: 6,
      components: [
        { productId: preformId, quantity: 1 },
        { productId: capId, quantity: 1 },
      ],
      machineCost: 0.2,
      currentStock: 0,
    },
    'product',
  );
  await t
    .api()
    .put(url(`/packaging-materials/${cartonId}`))
    .send({ productsUsedFor: [{ productId: bottleId, unitsPerPackage: 100 }] })
    .expect(200);
  const customerId = await post(
    '/businessCustomer',
    {
      customerName: 'Bottler',
      contactPerson: 'C',
      phoneNumber: '9',
      email: 'c@bottler.example',
      companyAddress: 'X',
      gstNumber: 'GC',
      preferredPaymentTerms: 'Net 15',
      creditOfPayment: 'Within 15 Days',
      orderFrequency: 'Monthly',
    },
    'customer',
  );
  const advanceCustomerId = await post(
    '/businessCustomer',
    {
      customerName: 'Prepay',
      contactPerson: 'P',
      phoneNumber: '8',
      email: 'p@prepay.example',
      companyAddress: 'Y',
      gstNumber: 'GP',
      preferredPaymentTerms: 'Advance Payment',
      creditOfPayment: 'In Advance',
      orderFrequency: 'Weekly',
    },
    'customer',
  );
  return { resinId, cartonId, preformId, capId, bottleId, jobId, customerId, advanceCustomerId };
}
