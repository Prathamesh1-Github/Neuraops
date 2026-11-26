import { Injectable, Optional } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { MaterialTypes, Uoms } from '../../common/enums';
import { BadRequestError } from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { addDays } from '../../common/utils/dates';
import { round2, round4 } from '../../common/utils/math';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator } from '../../common/validation/record-validator';
import { lockPackagingMaterials, lockRawMaterialsByCode } from '../../database/locks';
import { nextNumber } from '../../database/numbering';
import { PrismaService, type Tx } from '../../database/prisma.service';
import {
  PURCHASE_LEDGER_INCLUDE,
  serializePurchaseLedger,
  serializeStockIntake,
} from '../ledgers/purchase-ledger.rules';
import { AuditService } from '../audit/audit.service';
import { recordMovements } from '../inventory/stock-ledger';
import type { StockIntakeDto } from './stock-intake.dto';

interface IntakeResult {
  grn: JsonObject;
  ledger: JsonObject;
  material: { rawMaterialName: string; currentStockLevel: number; purchaseUOM: string };
}

/** Validate a GRN and calculate its totals (legacy RawMaterialStock model rules). */
function validateGrn(d: StockIntakeDto) {
  const v = new RecordValidator(d);
  const data = {
    materialType: v.enumOrDefault('materialType', MaterialTypes, 'RAW'),
    rawMaterialId: v.requiredString('rawMaterialId', 'Material is required'),
    batchNumber: v.requiredString('batchNumber', 'Batch number is required'),
    dateReceived: v.requiredDate('dateReceived', 'Date received is required'),
    expiryDate: v.optionalDate('expiryDate'),
    quantityReceived: v.requiredNumber('quantityReceived', 'Quantity is required', {
      min: [0.001, 'Quantity must be greater than 0'],
    }),
    unitOfMeasurement: v.requiredEnum('unitOfMeasurement', Uoms, 'Unit is required'),
    pricePerUnit: v.requiredNumber('pricePerUnit', 'Price is required', { min: [0, 'Price cannot be negative'] }),
    gstRate: v.number('gstRate', 18, { min: 0, max: 28 }),
    stockLocation: v.requiredString('stockLocation', 'Stock location is required'),
    supplierName: v.requiredString('supplierName', 'Supplier is required'),
    supplierInvoiceNumber: v.optionalString('supplierInvoiceNumber'),
  };
  const totalCost = round2(data.quantityReceived * data.pricePerUnit);
  const taxAmount = round2((totalCost * (data.gstRate || 0)) / 100);
  if (data.expiryDate && d.dateReceived && data.expiryDate < d.dateReceived) {
    v.invalidate('expiryDate', 'Expiry date must be after the date received');
  }
  v.finish();
  return { ...data, totalCost, taxAmount, grandTotal: round2(totalCost + taxAmount) };
}

@Injectable()
export class StockIntakeService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /**
   * Record a goods-received note: add stock, update the last purchase price, and open a payable
   * in the purchase ledger (due after the supplier's credit days). All in the caller's transaction.
   */
  async record(tx: Tx, input: StockIntakeDto): Promise<IntakeResult> {
    const packaging = input.materialType === 'packaging';
    const code = String(input.rawMaterialId || '').toUpperCase();
    const material = packaging
      ? await tx.packagingMaterial.findFirst({ where: { rawMaterialCode: code } })
      : await tx.rawMaterial.findFirst({ where: { rawMaterialCode: code } });
    if (!material) throw new BadRequestError('Selected material does not exist');
    const supplier = input.supplierName
      ? await tx.supplier.findFirst({ where: { supplierName: input.supplierName } })
      : null;
    if (!supplier) throw new BadRequestError('Selected supplier does not exist');

    const received = new Date(input.dateReceived || Date.now());
    const prefix = `GRN-${received.getFullYear()}${String(received.getMonth() + 1).padStart(2, '0')}-`;
    const grnNumber = await nextNumber(tx, 'grn', prefix, 3);

    const grn = validateGrn({
      ...input,
      rawMaterialId: code,
      unitOfMeasurement: input.unitOfMeasurement || Uoms.toApi(material.purchaseUOM),
    });
    // Stock is held in the material's unit and there are no conversion factors, so a receipt in another
    // unit would be added as if it were the same (50 Boxes → +50 Kg). Refuse it instead.
    if (grn.unitOfMeasurement !== material.purchaseUOM) {
      throw new BadRequestError(
        `${material.rawMaterialName} is stocked in ${Uoms.toApi(material.purchaseUOM)}; enter the quantity received in ${Uoms.toApi(material.purchaseUOM)} (received in ${Uoms.toApi(grn.unitOfMeasurement)})`,
        { unitOfMeasurement: `Must be ${Uoms.toApi(material.purchaseUOM)}, the unit this material is stocked in` },
      );
    }

    if (packaging) await lockPackagingMaterials(tx, [material.id]);
    else await lockRawMaterialsByCode(tx, [code]);
    const fresh = packaging
      ? await tx.packagingMaterial.findUniqueOrThrow({ where: { id: material.id } })
      : await tx.rawMaterial.findUniqueOrThrow({ where: { id: material.id } });
    const stock = {
      currentStockLevel: round4(fresh.currentStockLevel + grn.quantityReceived),
      lastPurchasePrice: grn.pricePerUnit,
    };
    const updated = packaging
      ? await tx.packagingMaterial.update({ where: { id: material.id }, data: stock })
      : await tx.rawMaterial.update({ where: { id: material.id }, data: stock });

    const grnId = newObjectId();
    const ledgerId = newObjectId();
    const grnRow = await tx.stockIntake.create({
      data: { id: grnId, grnNumber, ...grn, materialName: material.rawMaterialName },
    });
    await recordMovements(tx, [
      {
        itemType: packaging ? 'PACKAGING' : 'RAW_MATERIAL',
        itemId: material.id,
        itemCode: code,
        itemName: material.rawMaterialName,
        movementType: 'RECEIPT',
        quantity: grn.quantityReceived,
        balanceAfter: updated.currentStockLevel,
        unitValue: grn.pricePerUnit,
        referenceType: 'GRN',
        referenceId: grnId,
        referenceNumber: grnNumber,
        reason: `${supplier.supplierName}, batch ${grn.batchNumber}`,
        occurredAt: received,
      },
    ]);
    const ledger = await tx.purchaseLedger.create({
      data: {
        id: ledgerId,
        purchaseRef: grnNumber,
        supplierId: supplier.id,
        supplierName: supplier.supplierName,
        supplierContactPerson: supplier.contactPerson,
        supplierPhone: supplier.phoneNumber,
        supplierEmail: supplier.email,
        supplierGstNumber: supplier.gstNumber,
        grnId,
        supplierInvoiceNumber: grnRow.supplierInvoiceNumber,
        totalAmount: grnRow.grandTotal,
        purchaseDate: received,
        dueDate: addDays(received, supplier.creditDays || 0),
        items: {
          create: [
            {
              materialCode: code,
              materialName: material.rawMaterialName,
              quantity: grnRow.quantityReceived,
              unitPrice: grnRow.pricePerUnit,
              totalPrice: grnRow.totalCost,
              position: 0,
            },
          ],
        },
      },
      include: PURCHASE_LEDGER_INCLUDE,
    });
    // A receipt adds stock, opens a payable and changes the last purchase price: audited together.
    await this.audit?.record(
      {
        action: 'grn.created',
        entityType: 'StockIntake',
        entityId: grnId,
        companyId: currentCompanyId() ?? null,
        metadata: {
          grnNumber,
          materialCode: code,
          materialName: material.rawMaterialName,
          supplierName: supplier.supplierName,
          batchNumber: grn.batchNumber,
          dateReceived: received,
          quantity: grn.quantityReceived,
          pricePerUnit: grn.pricePerUnit,
          totalCost: grnRow.totalCost,
          taxAmount: grnRow.taxAmount,
          grandTotal: grnRow.grandTotal,
          stockBefore: fresh.currentStockLevel,
          stockAfter: updated.currentStockLevel,
          lastPurchasePriceBefore: fresh.lastPurchasePrice,
          lastPurchasePriceAfter: grn.pricePerUnit,
          purchaseLedgerId: ledgerId,
        },
      },
      tx,
    );
    return {
      grn: serializeStockIntake({ ...grnRow, purchaseLedger: { id: ledgerId } }),
      ledger: serializePurchaseLedger(ledger),
      material: {
        rawMaterialName: updated.rawMaterialName,
        currentStockLevel: updated.currentStockLevel,
        purchaseUOM: Uoms.toApi(updated.purchaseUOM),
      },
    };
  }

  /** POST /rawmaterialstock */
  async create(input: StockIntakeDto): Promise<JsonObject> {
    const { grn, ledger, material } = await this.prisma.transaction((tx) => this.record(tx, input));
    return {
      message: `${String(grn.grnNumber)} recorded — ${material.rawMaterialName} stock is now ${material.currentStockLevel} ${material.purchaseUOM}`,
      stockEntry: grn,
      purchaseLedger: ledger,
    };
  }

  /** GET /rawmaterialstock — newest first. */
  async list(): Promise<JsonObject> {
    const rows = await this.prisma.stockIntake.findMany({
      include: { purchaseLedger: { select: { id: true } } },
      orderBy: [{ dateReceived: 'desc' }, { createdAt: 'desc' }],
    });
    return { stockEntries: rows.map(serializeStockIntake) };
  }
}
