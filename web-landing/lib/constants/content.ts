/*
 * Product copy. Claims are kept to what the Napsoroq ERP does today
 * (see NEURAOPS_CURRENT_PROJECT_STATUS.md at the repo root): no live
 * machine telemetry, purchase orders, inspections or MRP are promised.
 * Every number on the page is illustrative and labelled as such.
 */

export type StageKey =
  | "order"
  | "planning"
  | "material"
  | "production"
  | "quality"
  | "inventory"
  | "dispatch"
  | "finance"
  | "intelligence";

export const LIFECYCLE: {
  key: StageKey;
  title: string;
  text: string;
  handoff: string;
}[] = [
  {
    key: "order",
    title: "Customer order",
    text: "Orders carry the customer, product, quantity, GST rate, credit period and any advance received.",
    handoff: "Quantity · due date · price",
  },
  {
    key: "planning",
    title: "Planning",
    text: "The bill of materials shows what each order needs; capacity and replenishment reports show what is short.",
    handoff: "Material needs · machine load",
  },
  {
    key: "material",
    title: "Material",
    text: "Goods receipts add resin, masterbatch and packaging to stock with supplier, batch and price, and open the payable.",
    handoff: "Batch · unit price · payable",
  },
  {
    key: "production",
    title: "Production",
    text: "Machine entries record run time, output and scrap per shift. Product entries consume the BOM and add finished goods.",
    handoff: "Good units · material used",
  },
  {
    key: "quality",
    title: "Quality",
    text: "Scrap and rework are counted against every machine and shift, feeding quality rate and first-pass yield.",
    handoff: "Scrap · rework · yield",
  },
  {
    key: "inventory",
    title: "Inventory",
    text: "Every stock change is written to an append-only movement ledger. Balances always equal the sum of their movements.",
    handoff: "Balance · stock card",
  },
  {
    key: "dispatch",
    title: "Dispatch",
    text: "Deliveries consume finished goods and packaging under row locks, so the last units can only ship once.",
    handoff: "Delivered qty · packages",
  },
  {
    key: "finance",
    title: "Finance",
    text: "Each delivery raises a numbered tax invoice. Payments and credit notes update the order and its ledger together.",
    handoff: "Invoice · receivable",
  },
  {
    key: "intelligence",
    title: "Intelligence",
    text: "Management reports, KPIs and data-quality checks are built from the same records the floor and office keep.",
    handoff: "Reports · KPIs · alerts",
  },
];

/** Layers of the platform stack, bottom to top. Shared by the hero object and the layered platform section. */
export const PLATFORM_LAYERS = [
  { key: "master", name: "Master Data", code: "L1" },
  { key: "inventory", name: "Inventory", code: "L2" },
  { key: "production", name: "Production", code: "L3" },
  { key: "quality", name: "Quality", code: "L4" },
  { key: "sales", name: "Sales & Dispatch", code: "L5" },
  { key: "finance", name: "Finance", code: "L6" },
  { key: "intelligence", name: "Intelligence", code: "L7" },
] as const;

export type LayerKey = (typeof PLATFORM_LAYERS)[number]["key"];

export const CAPABILITIES: {
  verb: string;
  layer: LayerKey;
  related: LayerKey[];
  summary: string;
  points: string[];
}[] = [
  {
    verb: "Manage",
    layer: "master",
    related: ["inventory"],
    summary:
      "One source for products, SKUs, multi-level BOMs, raw and packaging materials, machines, customers and suppliers.",
    points: [
      "Bottle = preform + cap: component BOMs re-cost every level above them",
      "Raw material and packaging stock with reorder and safety levels",
      "Opening stock recorded as a movement, not typed over a balance",
    ],
  },
  {
    verb: "Produce",
    layer: "production",
    related: ["inventory"],
    summary:
      "Record what each machine ran, per shift, and what each product entry consumed and produced.",
    points: [
      "BOM materials and components consumed in the same transaction as output",
      "Negative stock refused; deleting an entry reverses every movement",
      "Duplicate shift entries and days over 24 hours are rejected",
    ],
  },
  {
    verb: "Monitor",
    layer: "quality",
    related: ["production"],
    summary:
      "Availability, performance and quality per machine and shift, with scrap and rework kept visible rather than averaged away.",
    points: [
      "OEE built from sums of time and units, not averages of percentages",
      "Scrap and rework counted on machine and product entries",
      "Dashboard alerts for low stock, late deliveries and maintenance due",
    ],
  },
  {
    verb: "Analyze",
    layer: "intelligence",
    related: ["finance", "sales"],
    summary:
      "Management reports built from operational records: production, quality, inventory, customers, suppliers and margins.",
    points: [
      "Reports reconciled against the transactions they summarise",
      "KPI registry with definitions and data-quality checks",
      "CSV export protected against spreadsheet formula injection",
    ],
  },
  {
    verb: "Optimize",
    layer: "finance",
    related: ["sales", "intelligence"],
    summary:
      "Close the loop from dispatch to cash: invoices, receivables on what was actually invoiced, payables and monthly P&L.",
    points: [
      "Receivables counted on invoiced value, advances kept separate",
      "Supplier payables opened by goods receipt with their credit days",
      "Monthly P&L pre-filled from system data",
    ],
  },
];

export const OUTCOMES = [
  {
    q: "What is running right now?",
    title: "Know the floor",
    text: "Each machine's shift entry shows what it ran, for how long and how much came off it, so the morning meeting starts from the same numbers.",
  },
  {
    q: "Where did the resin go?",
    title: "Understand consumption",
    text: "Product entries consume their bill of materials, so the gap between what a product should use and what stock says becomes visible.",
  },
  {
    q: "Which machine is losing time?",
    title: "Track machine performance",
    text: "Availability, performance and quality per machine and shift point at the press, the product or the shift that needs attention.",
  },
  {
    q: "Why is scrap climbing?",
    title: "Find quality problems",
    text: "Scrap and rework are recorded where they happen and reported by machine, product and shift instead of disappearing into totals.",
  },
  {
    q: "Can we ship this order?",
    title: "Control finished goods",
    text: "Finished-goods and packaging stock are checked under lock at dispatch, and each delivery raises its invoice.",
  },
  {
    q: "Are we actually making money?",
    title: "See financial performance",
    text: "Receivables, payables and a monthly P&L come from the same orders, receipts and deliveries the factory recorded.",
  },
] as const;
