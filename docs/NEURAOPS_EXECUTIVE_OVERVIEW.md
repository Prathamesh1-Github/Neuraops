# NeuraOps: Executive Overview

**For:** owners of plastics manufacturing businesses (PET preforms, caps and closures, bottles, containers).
**Reading time:** 5 to 10 minutes. The full guide is [NEURAOPS_BUSINESS_OWNER_GUIDE.md](NEURAOPS_BUSINESS_OWNER_GUIDE.md).
**Describes:** the initial controlled release, as of 28 November 2026.

## What NeuraOps is

NeuraOps is a business management system for injection-moulding factories. It keeps your plant's records in one place: machines, production, raw materials, packaging, finished goods, customers, orders, deliveries, and the money owed to you and by you. Your team records what happens; NeuraOps does the calculations and shows you the results.

Think of a PET preform plant. At the end of the day the owner wants to know how many preforms were made and rejected, which machines stopped and why, how much resin was used and how much is left, which orders are late, and how much customers owe. Today those answers sit in a shift register, a stores book, a sales spreadsheet and the accountant's books. NeuraOps brings them together.

## The problems it solves

- **Production you can't see until month end.** Each shift is recorded once, and machine efficiency (OEE) is calculated immediately.
- **Stock that doesn't add up.** Every receipt, use in production, delivery and correction is a permanent stock movement, and every item has a stock card with its full history.
- **Late orders discovered by the customer.** Open orders, promised dates and late deliveries are on the dashboard.
- **Money owed tracked separately.** Each delivery creates what the customer owes; each payment reduces it; overdue amounts are flagged.
- **Breakdowns that are talked about but not measured.** Breakdowns are reported, repaired, approved and released, and each machine's time between failures and time to repair are measured.

## Main capabilities

| Area | What you can do | Status |
|---|---|---|
| Company, employees, roles | Your own company space, employee accounts, nine ready-made roles, an audit log nobody can edit | Available |
| Dashboard | Production, inventory, sales and finance figures with alerts and suggestions | Available |
| Machines and maintenance | Machine list; breakdown reports, maintenance jobs, approval, release; MTBF and MTTR | Available |
| Production | Shift entries per machine with OEE, stops, changeovers, scrap by defect type; product entries that use materials and add finished goods | Available |
| New production run entry, production orders | One entry per run for time and stock together; production orders created by hand | Pilot companies only |
| Products and BOM | Products, multi-level bills of materials, standard cost per unit | Available |
| Inventory | Raw materials, packaging, finished goods, stock cards, counts, reconciliation, reorder alerts | Available |
| Goods receipt | Material in, stock up, supplier payable opened | Available with limitations (cannot be reversed) |
| Sales | Customers, orders (one product each), deliveries, payments, credit notes | Available |
| Invoicing screens | Printed GST tax invoice | Withheld in this release |
| Finance | Receivables, payables, ageing, monthly profit and loss, break-even, cash flow | Available |
| Reports | 25 manufacturing reports with documented formulas, exportable | Available (30 more under construction) |
| Operations Intelligence | 18 fixed rules that find problems in your records; improvement projects; KPI targets; Pareto, quality charts, FMEA, Poka-Yoke, SMED, 5S | Available (on request) |

## How a factory uses it

```text
Morning      Owner checks the dashboard: yesterday's OEE, output, scrap, stock alerts, late orders, overdue payments.
             Production manager reviews open orders; stores checks days of cover and records material receipts.
During shift Supervisors record each machine's shift: time, stops, changeovers, good parts, scrap.
             Product entries use resin and masterbatch through the BOM and add finished preforms to stock.
             Breakdowns are reported to maintenance; repairs are approved and the machine released.
Orders       Sales books the order, records the delivery (stock out, amount owed created) and the payment.
End of day   Management reviews production, machine losses, stock warnings, pending orders and payments.
```

## What management can monitor

- **Machines:** OEE (availability × performance × quality), downtime by reason, changeover times, MTBF and MTTR.
- **Production:** good units and scrap by day, machine and shift; production rate.
- **Stock:** stock value, items at reorder point or below safety stock, days of cover, every movement.
- **Orders:** open order book, next deliveries, late deliveries, on-time delivery.
- **Money:** receivables (invoiced, unpaid) and ageing, payables, net position, monthly revenue, margin, profit, break-even and cash flow.
- **Problems:** detected issues such as an OEE drop, rising scrap, material use above the BOM or a stock-out risk, each with its evidence and priority.

Every figure is calculated from your own records with a published formula. No artificial intelligence is used.

## Who does what

The **NeuraOps team (Super Admin)** sets up your company and approves modules; it never sees your orders, stock or money. Your **Company Admin** runs your company's setup and employees. Ready-made roles cover the **Production Manager, Production Operator, Maintenance, Inventory Manager, Sales Manager, Purchase Manager, Accountant** and a read-only **Viewer**. NeuraOps checks every action against the person's role on its server, not just in the menus.

## Current release scope

**Available today:** everything marked Available above.

**Available with limitations:**
- Goods receipt cannot be reversed and there are no purchase returns.
- Sales orders carry one product each.
- Deliveries cannot be undone.
- Reworked parts count as good in OEE (first-pass yield is shown beside it).
- Costing uses standard costs.
- Monthly profit and loss is prepared from figures you confirm; NeuraOps is not your statutory accounting system.

**Withheld:** the invoicing screens and printed GST tax invoice. Invoices currently print as intra-state only (no IGST, place of supply or HSN), so they stay off until corrected. Deliveries still create invoice records, so amounts owed stay correct. Your legal tax invoice comes from your existing billing process for now.

**Pilot only:** the new single production run entry, production orders and corrections. They are switched on company by company by agreement, after a trial period.

**Not available:** moulds as separate records, purchase orders, quality inspection and quarantine, machine scheduling, batch traceability, process parameters, energy readings, multi-product orders, GST returns.

## Future direction

The roadmap includes:
- GST-correct tax invoices;
- mould management;
- production planning from demand, and scheduling;
- purchase orders with receipt reversal and returns;
- quality inspection;
- batch traceability;
- preventive maintenance plans;
- multi-product orders;
- a costing upgrade;
- scheduled alerts;
- two-step sign-in.

**No dates have been approved**, and several items depend on business decisions or on the production-recording rollout first.
