// API Types
export interface Product {
    _id: string;
    productId: string;
    productName: string;
    productCategory: string;
    productSKU: string;
    productVariant?: string;
    sellingPrice: number;
    batchSize: number;
    productWeight: number;
    currentStock: number;
    minimumStockLevel: number;
    reorderPoint: number;
    rawMaterials: {
      rawMaterialId: string;
      quantity: number;
    }[];
    machines: {
      machineId: string;
      cycleTime: number;
    }[];
  }
  
  export interface Production {
    _id: string;
    plannedProductionTime: number;
    actualProductionTime: number;
    totalUnitsProduced: number;
    goodUnitsProduced: number;
    goodUnitsWithoutRework: number;
    scrapUnits: number;
    idealCycleTime: number;
    totalDowntime: number;
    totalTimeTaken: number;
    changeoverTime: number;
    actualMachineRunTime: number;
    availableMachineTime: number;
    maxProductionCapacity: number;
    machineId: string;
    createdAt: string;
  }
  
  export interface ProductProduction {
    _id: string;
    totalUnitsProduced: number;
    goodUnitsProduced: number;
    goodUnitsWithoutRework: number;
    scrapUnits: number;
    productId: string;
    actualMaterialUsed: Record<string, number>;
    estimatedMaterialUsed: Record<string, number>;
    createdAt: string;
  }
  
  // API Response Types
  export interface ApiResponse<T> {
    data: T;
    message?: string;
    error?: string;
  }