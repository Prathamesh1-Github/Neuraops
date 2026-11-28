# NeuraOps: The Business Owner's Guide

**For:** owners and managers of plastics manufacturing businesses: PET preforms, caps and closures, bottles and containers.
**Describes:** the initial controlled release of NeuraOps, as it stands on 28 November 2026.
**Shorter version:** [NEURAOPS_EXECUTIVE_OVERVIEW.md](NEURAOPS_EXECUTIVE_OVERVIEW.md) (a 5 to 10 minute read).

> **How to read this guide.** You do not need any software knowledge. Every term is explained the first time it appears, and there is a glossary at the end. When a feature is limited or not yet available, the guide says so plainly. Nothing in this guide describes a feature you cannot use today unless it is clearly labelled as future work.

**Contents**

1. [What NeuraOps is, and why a factory needs it](#1-what-neuraops-is-and-why-a-factory-needs-it)
2. [The complete application, module by module](#2-the-complete-application-module-by-module)
3. [A day in the factory with NeuraOps](#3-a-day-in-the-factory-with-neuraops)
4. [Your factory at a glance](#4-your-factory-at-a-glance)
5. [Who does what: employee roles](#5-who-does-what-employee-roles)
6. [What your business gains](#6-what-your-business-gains)
7. [How the modules work together](#7-how-the-modules-work-together)
8. [What NeuraOps can do today, and what is coming next](#8-what-neuraops-can-do-today-and-what-is-coming-next)
9. [Owner questions, answered with NeuraOps](#9-owner-questions-answered-with-neuraops)
10. [Glossary](#10-glossary)

---

## 1. What NeuraOps is, and why a factory needs it

### What is NeuraOps?

NeuraOps is a business management system built for plastics injection-moulding factories. It keeps the records of your plant in one place: machines, production, raw materials, packaging, finished goods, customers, orders, deliveries, money owed to you and money you owe. Your managers and supervisors enter what happens on the floor and in the office, and NeuraOps does the calculations and shows you the results.

Imagine you own a factory making PET preforms. Every evening you want to know:

- how many preforms were produced today, and how many were rejected;
- which machines ran well, which stopped, and why;
- how much resin and masterbatch was used, and how much is left;
- how many finished preforms are in the warehouse;
- which customer orders are still pending, and which are late;
- how much money customers owe you, and how much is overdue.

In most plants these answers live in different places: the shift register, the stores ledger, a sales spreadsheet, the accountant's books, and the production manager's memory. NeuraOps brings these records together, so you can check your business from one system instead of collecting answers from five people.

### What problems it solves

| Without a connected system | With NeuraOps |
|---|---|
| Production is written in a shift register and typed into a spreadsheet later, if at all. | Supervisors record each shift once, and NeuraOps calculates machine efficiency (OEE) immediately. |
| Raw material stock is counted occasionally; nobody knows exactly where it went. | Every receipt, use in production, delivery and correction is recorded as a stock movement, and each item has a stock card showing its full history. |
| Finished goods figures in the warehouse and in sales do not agree. | Production adds finished goods to stock, and deliveries take them out, in the same record. Sales can see what is actually available. |
| Late orders are discovered when the customer calls. | Open orders, promised dates and late deliveries are listed on the dashboard. |
| Money owed by customers is tracked in a separate book and is often out of date. | Each delivery creates the amount the customer owes, and each payment reduces it. Overdue amounts are flagged. |
| Machine breakdowns are discussed but not measured. | Breakdowns are reported, repaired, approved and released in NeuraOps, and the time between failures and time to repair are measured per machine. |

### What changes when a factory starts using it

- **One entry, many uses.** A shift supervisor records a shift once. That single record feeds the machine's efficiency figures, the production reports, the stock of finished goods (through the product entry or the run entry, see section 2) and the owner's dashboard.
- **The numbers are calculated by the system, not by people.** Efficiency, stock balances, order totals, GST on orders, amounts owed and monthly profit are worked out by NeuraOps using the same rules every time. Forms show the result while you type, so mistakes are caught before saving.
- **Every important change leaves a trail.** Who changed what, and when, is recorded in an audit log that cannot be edited afterwards.
- **People see only what their job needs.** An operator sees the production screens; the accountant sees ledgers and finance; you see everything. This is controlled by roles (section 5).

### How it helps management decide

NeuraOps does not make decisions for you. It puts reliable, current figures in front of you, so that your decisions rest on records instead of guesses. For example: a machine's efficiency has fallen for a week, a raw material will run out before the supplier can deliver, or one customer's payments are always late. NeuraOps shows these patterns in its dashboard, reports and its Operations Intelligence module, using fixed and documented rules. **No artificial intelligence is involved**: every flag can be traced back to the records that caused it.

---

## 2. The complete application, module by module

NeuraOps is organised into **modules**: groups of screens for one area of the business. Your company uses the modules it has been approved for by the NeuraOps team (see *Module entitlement* in the glossary).

Each module below answers seven questions: what it is, why you need it, who uses it, what they can do, what the owner learns from it, how it connects, and whether it is available in this release.

The status labels used throughout this guide:

| Label | Meaning |
|---|---|
| Available | Built, tested and switched on in this release. |
| Available with limitations | Switched on, with a known gap you should plan around. The gap is described. |
| Pilot companies only | Built and tested, and switched on only for a company the NeuraOps team has moved to the new production recording (explained under *Production recording*). |
| Withheld in this release | Built, but deliberately switched off until a known problem is fixed. |
| Under construction | Designed or listed, not yet built. If you open its link, NeuraOps shows an "Under construction" page. |
| Not available | Not part of this release. |

### 2.1 Company management

| | |
|---|---|
| **What it is** | The setup of your company inside NeuraOps: company profile, GST number, invoice numbering, logo, the modules your company uses, and the audit log. |
| **Why you need it** | Many companies use the same NeuraOps service. Each company's records are kept completely separate from every other company's. Your company's settings decide how your documents are numbered and which parts of NeuraOps your people can use. |
| **Who uses it** | Your Company Admin (usually the owner or a trusted manager). |
| **What they can do** | Edit the company profile, GST details, invoice prefix and financial year; request additional modules; see the audit log of who changed what. |
| **What the owner gets** | Control over the company's setup, and a permanent record of important changes. |
| **Connections** | Invoice numbering and GST details are used by Sales. Module approvals decide which menus everyone sees. |
| **Status** | Available |

**Two levels of administrator.** The NeuraOps team runs a separate **Super Admin** portal. The Super Admin creates your company in NeuraOps, invites your first Company Admin, approves your module requests, and, when agreed with you, moves your company to the new production recording. **The Super Admin never sees your orders, stock or finances.** Inside your company, your **Company Admin** is in charge.

### 2.2 Employees and users

| | |
|---|---|
| **What it is** | The list of people who can sign in to your company's NeuraOps. |
| **Why you need it** | Each person signs in with their own account, so every record shows who made it. |
| **Who uses it** | Company Admin. |
| **What they can do** | Invite employees by email, give each one a role, change roles, deactivate people who leave, and resend invitations. |
| **What the owner gets** | A clear list of who has access, and the assurance that ex-employees can be switched off at once. |
| **Connections** | Roles decide what each person can see and do in every other module. |
| **Status** | Available |

### 2.3 Roles and permissions

| | |
|---|---|
| **What it is** | The rules for what each person may see and do: for example, "may record production" or "may record customer payments". |
| **Why you need it** | An operator should not be able to change a customer's payment; a salesperson should not be able to change a bill of materials. |
| **Who uses it** | Company Admin sets them up; everyone is governed by them. |
| **What they can do** | Use the nine ready-made roles (section 5), adjust them, or create your own (for example a "Quality Inspector" role). |
| **What the owner gets** | Accountability: people can only do what their job requires. |
| **Connections** | Applies to every screen and every action. NeuraOps checks permissions on its server for every request, so hiding a button is never the only protection. |
| **Status** | Available |

### 2.4 Management dashboard

| | |
|---|---|
| **What it is** | The first screen after signing in: a summary of production, inventory, sales and finance, with alerts and suggestions. |
| **Why you need it** | It answers "how is the business doing right now?" in one place. |
| **Who uses it** | Owner, managers. Each person sees only the sections for modules they can access. |
| **What they can do** | Read the figures and follow links to the detail behind each one. |
| **What the owner gets** | Machine efficiency, output and scrap, stock health, open and late orders, money owed, and monthly profit. See section 4 for every figure. |
| **Connections** | Reads from production, inventory, sales, ledgers, maintenance and monthly finance. |
| **Status** | Available |

### 2.5 Machine management

| | |
|---|---|
| **What it is** | The list of your moulding machines and their details: capacity, cycle times, number of cavities, maintenance interval and current status. |
| **Why you need it** | Machine details are the base for efficiency calculations, capacity planning and maintenance alerts. |
| **Who uses it** | Production Manager maintains it; operators and maintenance staff view it. |
| **What they can do** | Add, edit and remove machines; set the maintenance interval. A machine's status changes when maintenance releases it after repair. |
| **What the owner gets** | Each machine's efficiency, downtime and maintenance history in the reports and dashboard. |
| **Connections** | Production records, maintenance jobs, efficiency (OEE) and capacity reports all refer to machines. |
| **Status** | Available. A machine's hourly running cost and a history of its status changes are not recorded yet. |

### 2.6 Production

Production is the heart of NeuraOps. It covers what was made, on which machine, in which shift, how well the machine ran, and what it consumed.

**Production recording.** NeuraOps offers two ways to record production. Your company uses one of them at a time; the NeuraOps team switches a company only by agreement, and every switch is recorded with a reason.

| Recording mode | How production is recorded | Status |
|---|---|---|
| **Standard** (two daily entries) | The supervisor makes a **machine daily entry** for each machine and shift (times, output, scrap, stops), which calculates efficiency. Separately, a **product daily entry** records units made per product, which uses up raw materials and adds finished goods to stock. | Available. Every company starts here. |
| **Pilot** (new run entry) | A single **production run entry** records one machine making one product in a shift: machine time, efficiency, materials used and finished stock, all together. Production orders, authorised corrections and pilot readiness checks are switched on. | Pilot companies only |
| **Unified** | Run entry only. The old machine daily entry closes for machine-made products. A company moves here only after at least 10 production days in pilot, all readiness checks passing, and sign-off by its Production Manager. | Pilot companies only (after sign-off) |

> **Why two modes exist.** In the standard mode the same output is entered twice (once for the machine, once for stock), and the two entries can disagree. NeuraOps shows such disagreements in the quality report and data-quality checks. The run entry removes the double entry. Because it changes how the floor works, it is introduced company by company, with a trial period first.

**Production daily entries** (standard mode)

| | |
|---|---|
| **What it is** | The machine daily entry and the product daily entry described above. |
| **Why you need it** | Without a shift record there is no efficiency figure, no stock update and no production report. |
| **Who uses it** | Production Operators and supervisors record; the Production Manager reviews. |
| **What they can do** | Record planned time, run time, stops (with a reason), changeovers (from which product to which, and for how long), good units, scrap (with defect type, for example short shot, flash or sink mark) and rework. Record units made per product, which uses the bill of materials to take raw materials and components out of stock and add finished goods. |
| **What the owner gets** | Output, scrap, efficiency (OEE) by machine, day and shift; materials consumed. |
| **Connections** | Machines (efficiency), Products and BOM (materials consumed), Inventory (stock up and down), Reports, Operations Intelligence. |
| **Status** | Available |

Safeguards built in: only one entry per machine, day, shift and product; no more than 24 hours of planned time per machine per day; a product entry is refused if it would make any material's stock negative. Deleting a product entry puts its materials back into stock, and the deletion is recorded in the audit log. A saved machine daily entry cannot be edited on screen; delete and re-enter it.

**Production records**: the history of every entry, the efficiency trend and a machine-by-machine comparison. Available.

**Defect types and downtime reasons**: your own lists of defects (short shot, flash, sink mark, and so on) and reasons for stops (breakdown, no material, mould change, and so on). Operators pick from these lists, which makes the loss reports meaningful. Available.

### 2.7 Production orders

| | |
|---|---|
| **What it is** | An instruction to make a quantity of a product by a date, with progress tracked as runs are recorded against it. |
| **Why you need it** | It tells the floor what to make and lets management see how far each job is. |
| **Who uses it** | Production Manager creates and releases orders; operators record runs against them. |
| **What they can do** | Create, release, complete, close and cancel orders; see good units still to make, overdue orders and over-production. Producing more than ordered needs an authorised person and a reason. |
| **What the owner gets** | A production order progress report and a dashboard panel: orders taking runs, planned, units still to make, overdue, over-produced. |
| **Connections** | Production run entry; reports. |
| **Status** | Pilot companies only. Orders are created by hand: NeuraOps does not yet create them from sales orders, check material availability when releasing them, or assign machines and moulds. |

### 2.8 Production recording and corrections (run entry)

| | |
|---|---|
| **What it is** | The single production run entry described under *Production recording*, plus authorised corrections. |
| **Why you need it** | One record per run means machine output and stock always agree. |
| **Who uses it** | Operators and supervisors record runs; the Production Manager authorises corrections and signs off the pilot. |
| **What they can do** | Record a date and shift, one card per machine, several product runs per machine, with time, output, defects, stops and changeovers. Before saving, NeuraOps shows the stock impact and refuses a save that would cause a shortage. A saved run is corrected, never deleted: the original is kept as history, the stock is reversed and re-posted, and the correction is audited. |
| **What the owner gets** | Production and stock figures that come from the same record; a readiness page with eight checks before the move to unified recording. |
| **Connections** | Machines, Products and BOM, Inventory, Production orders, Reports. |
| **Status** | Pilot companies only |

### 2.9 Inventory management

| | |
|---|---|
| **What it is** | The stock of everything you hold: raw materials, packaging materials and finished goods. |
| **Why you need it** | Stock is money sitting on the floor. Running out stops machines; holding too much ties up cash. |
| **Who uses it** | Inventory Manager (stores); Production and Sales view it. |
| **What they can do** | See every item's stock, reorder point and safety stock; see days of cover and suggested order quantities; open an item's stock card; record a counted quantity with a reason; check that balances agree with their recorded movements. |
| **What the owner gets** | Stock value (materials and finished goods), items at reorder point or below safety stock, days of cover. |
| **Connections** | Goods receipt adds stock; production uses materials and adds finished goods; deliveries remove finished goods and packaging. |
| **Status** | Available. There are no separate warehouses or locations, no batch or lot tracking and no count sheets for a full physical stock-take. |

**Raw materials.** Resins (PET, HDPE, PP), masterbatches and additives, each with a stock unit, price, reorder point, safety stock, supplier lead time and minimum order quantity. Available. Quantities must be recorded in the unit the material is stocked in; NeuraOps does not convert between units.

**Packaging materials.** Cartons, bags and films, and which products each one packs. Deliveries use packaging in whole packages. Available.

**Finished goods.** The stock of each product, increased by production and reduced by deliveries. Available.

**Stock cards.** Click any item to see its stock card: every receipt, issue to production, delivery and adjustment, in date order, with the running balance. A stock count is recorded here: the counted quantity becomes the balance, and the difference is recorded with your reason and in the audit log. Available.

**Stock reconciliation.** NeuraOps checks that each item's balance equals the total of its recorded movements, and warns you on the Inventory screen and the Data quality page if they do not agree. Available. If a real difference is found, it cannot yet be corrected inside NeuraOps; a design for that correction is waiting for approval.

> **The stock ledger cannot be rewritten.** Every stock movement is permanent. A mistake is corrected by a new, explained movement, never by changing history. That is what makes the stock card trustworthy.

### 2.10 Suppliers and goods receipt

| | |
|---|---|
| **What it is** | Your suppliers (with GST details and credit days) and the goods received note (GRN) you record when material arrives. |
| **Why you need it** | Receiving material should increase stock and record what you owe the supplier, in one step. |
| **Who uses it** | Inventory Manager or Purchase Manager. |
| **What they can do** | Record a receipt: stock goes up, the material's last purchase price updates, and an amount payable to the supplier opens, due after the supplier's credit days. |
| **What the owner gets** | Supplier payables, purchase spend, supplier performance and purchase price changes in the reports. |
| **Connections** | Inventory, Ledgers (supplier payables), Reports, product costing (purchase price). |
| **Status** | Suppliers: Available. Goods receipt: **Available with limitations.** A receipt cannot be cancelled and there is no purchase return. If a receipt is entered wrongly, correct the stock with a count on the stock card and settle the payable with the supplier. There are no purchase orders yet. |

### 2.11 Products and bill of materials

| | |
|---|---|
| **What it is** | Your products (preforms, caps, bottles, containers) and, for each one, its bill of materials (BOM): the materials and components needed per unit, the machines that make it, manual jobs such as packing, and its cost. |
| **Why you need it** | The BOM lets NeuraOps calculate what production consumes and what each product costs. |
| **Who uses it** | Production Manager. |
| **What they can do** | Add products and SKUs, define the BOM (including multi-level: a bottle that uses a preform and a cap), and see the cost per unit: material, component, labour, machine and overhead. A change in a material's price re-costs every product that uses it, at every level. |
| **What the owner gets** | Standard cost per unit for every product. |
| **Connections** | Production (consumption), Inventory, Reports (cost sheet, profitability). |
| **Status** | Available. Costs are standard costs; packaging is not yet included in product cost; there are no BOM versions; HSN codes are not stored. |

### 2.12 Customers

| | |
|---|---|
| **What it is** | Your business customers with GST, FSSAI and CIN details and payment terms. |
| **Who uses it** | Sales Manager. |
| **What the owner gets** | Customer insights: who buys the most, who is ordering more or less, customers with no order in the last 60 days, and each customer's order history. |
| **Connections** | Sales orders, deliveries, ledgers. |
| **Status** | Available |

### 2.13 Sales orders

| | |
|---|---|
| **What it is** | A customer's order: product, quantity, price, GST, promised delivery date and any advance received. |
| **Who uses it** | Sales Manager. |
| **What they can do** | Book an order; NeuraOps numbers it, calculates GST and totals, opens the customer's ledger for it, and records an advance if received. Orders can be cancelled by authorised people. |
| **What the owner gets** | Orders in progress with due dates and balances; completed orders; value of the open order book. |
| **Connections** | Deliveries, finished goods stock, ledgers, reports. |
| **Status** | Available. **One product per order**: an order for three products is entered as three orders. |

### 2.14 Deliveries

| | |
|---|---|
| **What it is** | The record of goods dispatched against an order. |
| **What they can do** | Record a delivery after reviewing it. Finished goods and packaging (in whole packages) leave stock, and an invoice record is raised with your invoice number series. A delivery charge goes on the final delivery. |
| **What the owner gets** | Delivered versus pending quantities; late deliveries; on-time delivery in the reports. |
| **Status** | Available. A delivery cannot be undone; reverse it with a credit note for the money and a stock count for the goods. Delivery challans and e-way bills are not produced. |

### 2.15 Invoicing

| | |
|---|---|
| **What it is** | The tax invoice screens: the list of invoices, invoice detail and the printed GST tax invoice. |
| **Status** | **Withheld in this release.** NeuraOps currently prints every invoice as an intra-state invoice (CGST + SGST). It does not yet handle IGST for customers in other states, place of supply or HSN codes, and a printed invoice shows today's company and customer details rather than those at the time of issue. Because a tax invoice is a legal document that leaves your factory, these screens stay switched off until the GST correction is approved and built. If you open the link, you see an "Under construction" page. |
| **What still works** | Each delivery still creates its invoice record and invoice number in the background, so **amounts owed by customers stay correct**. Your legal tax invoice must, for now, come from your existing billing or accounting process. |

### 2.16 Payments and receipts

| | |
|---|---|
| **What it is** | Money received from customers, credit notes, and payments made to suppliers. |
| **Who uses it** | Sales Manager (customer receipts and credit notes), Accountant (ledgers). |
| **What they can do** | Record a payment or credit note against an order; NeuraOps updates the order and the customer's ledger together. When an order is fully settled, its invoices are marked paid. Record supplier payments in the supplier ledger. |
| **What the owner gets** | Receivables: money invoiced and not yet paid, with ageing (how many days past due). Customer advances and the undelivered value of open orders are shown separately, so they are never confused with money owed. |
| **Status** | Available. A fully cancelled, unpaid order currently shows the label "Fully Paid"; the amount is correct, only the label is misleading. A decision on this label is pending. |

### 2.17 Finance

| | |
|---|---|
| **What it is** | Three screens: the **financial dashboard** (receivables, payables, ageing, and how each month performed), **ledgers** (each customer's and supplier's balance, where payments are recorded), and **monthly finance** (the month-end profit and loss). |
| **Who uses it** | Accountant; owner. |
| **What they can do** | At month end, enter the month's costs. "Fill from system data" pre-fills revenue, volumes, material cost, inventory and cash flow from NeuraOps records. NeuraOps then calculates cost of goods sold, gross and net profit, break-even volume and revenue, inventory turnover and cash flow. |
| **What the owner gets** | Monthly revenue, margin, net profit, break-even, cash in and out, and the net position (what customers owe you minus what you owe suppliers). |
| **Status** | Available. The monthly profit and loss is prepared from figures you confirm; NeuraOps is not a full accounting system (no general ledger, no GST returns, no Tally export). |

### 2.18 Maintenance

| | |
|---|---|
| **What it is** | Breakdown reports and maintenance requests from the floor, maintenance jobs, approval of completed work, and release of the machine after inspection. |
| **Who uses it** | Operators report problems; the Maintenance team plans and does the jobs; the Production Manager approves completed work and releases the machine. |
| **What they can do** | Report a problem; plan, start, complete or cancel a job; approve the completed work (which updates the machine's maintenance dates); release the machine after an inspection, which marks it running again. |
| **What the owner gets** | MTBF (average time between failures) and MTTR (average time to repair) measured for each machine; maintenance due and overdue alerts on the dashboard. |
| **Status** | Available (your company needs the Machines module too). Preventive maintenance plans that create jobs automatically, checklists and spare parts are not yet included; create preventive jobs by hand, and use the due-date alert to see what is due. |

### 2.19 TPM (Total Productive Maintenance)

TPM is a way of running a plant so that machines are always ready: operators and maintenance share responsibility for avoiding breakdowns, defects and losses.

NeuraOps does not have a separate TPM module. It records the building blocks TPM relies on: maintenance jobs with measured MTBF and MTTR, stops with reasons, changeovers, efficiency (OEE) and 5S audits. The *Framework readiness* page in Operations Intelligence shows TPM as **partly supported** by your data. A TPM view that sets losses by reason against maintenance history is not built yet.

### 2.20 5S audits

| | |
|---|---|
| **What it is** | 5S is a workplace-organisation method: Sort, Set in order, Shine, Standardise, Sustain. A 5S audit scores an area of the plant on each of the five. |
| **Who uses it** | Supervisors, the improvement team. |
| **What they can do** | Audit an area against a standard checklist (each item scored 0 to 4, or N/A), add your own checklist items, and see each area's trend. |
| **What the owner gets** | A score per pillar and overall, by area, over time. |
| **Status** | Available, as part of Operations Intelligence. |

### 2.21 Downtime

Downtime is time a machine was meant to run but did not. Operators record each stop and its reason on the machine entry (or the run entry). NeuraOps adds it up in the **Machine downtime analysis** report, ranks it in the **Pareto** view, and raises a problem in Operations Intelligence when downtime rises above its normal level. Available.

### 2.22 Changeovers

A changeover is the time taken to switch a machine from one product to another, for example from a 25 g preform mould to an 18 g one. Operators can record from which product, to which product, and the minutes spent with the machine stopped (internal) and running (external). The **SMED** page shows changeovers by machine and product switch, and ranks each against the best time your plant has already achieved for that switch. Available.

### 2.23 Reports

| | |
|---|---|
| **What it is** | 25 built manufacturing reports, a page of KPI definitions (the formula behind every figure) and a Data quality page that checks the records the reports rely on. |
| **Who uses it** | Managers and the owner. Each report needs view access to the modules it reads; cost and margin figures need an extra "financial figures" permission. |
| **What they can do** | Open a report, filter it, and export it as a spreadsheet file (CSV). |
| **Status** | Available: the 25 built reports, all checked against the underlying records. A further 30 catalogued reports are **Under construction**; they are listed separately as "Planned" and are not shown with the available ones. |

The 25 available reports:

| Area | Reports |
|---|---|
| Overview | Executive manufacturing overview |
| Production | Production achievement · Production efficiency · Production loss analysis · Production scheduling and capacity analysis · Production order progress (pilot companies) · Shift performance |
| Machines | Machine performance and comparison · Machine downtime analysis |
| Quality | Quality performance and rejection Pareto |
| Inventory | Inventory valuation and movement · Raw material consumption and variance · Inventory ageing and expiry · Stock reorder and replenishment · Inventory optimisation · Material requirements (MRP) |
| Purchasing | Procurement spend analysis · Supplier scorecard · Purchase price variance |
| Cost and profit | Product cost sheet (standard versus actual) · Product profitability · Customer profitability · Cost leakage analysis |
| Sales | Sales performance · Order fulfilment and demand versus supply |

Examples of reports still under construction: mould reports, process parameter reports, energy reports, batch traceability, machine hour rate, plant performance scorecard, management exception report, workforce productivity, forecasting and scenario analysis.

### 2.24 Operations Intelligence

| | |
|---|---|
| **What it is** | A module that reads your records, finds operational problems using fixed rules, ranks them, and helps your team run improvement projects to fix them. |
| **Why you need it** | Problems that build up slowly (a machine drifting below its usual efficiency, scrap creeping up, a material being used faster than the BOM says) are easy to miss in daily work. |
| **Who uses it** | Production, inventory and sales managers; the improvement team; the approver (by default the Company Admin). |
| **What they can do** | See detected problems with their evidence and priority; validate or dismiss each one with a reason; start an improvement project (PDCA, DMAIC or A3) with a baseline, target, causes, actions, approval, a check measurement and a decision; set KPI targets; use Pareto, scrap control charts and defect check sheets, FMEA, Poka-Yoke, SMED and 5S. |
| **What the owner gets** | A ranked list of real problems, each backed by records, and measured results of each improvement. |
| **Status** | Available. Your company requests it and the NeuraOps team approves it. Detection runs when someone opens or runs it; there is no automatic overnight check or email alert yet. |

The 18 detection rules: OEE drop · Scrap rate increase · Scrap above defect tolerance · Downtime increase · Cycle time slower than standard · Changeover time increase · Material usage above BOM · Raw material stock-out risk · Excess or non-moving material · Finished goods short for orders due soon · Orders past their promised date · On-time delivery drop · Purchase price increase · Customer quality claims · Machine overloaded by the open order book · Material short for open orders · KPI off its target · Improvement regression (a fixed problem coming back).

> **A detected problem is a candidate, not a verdict.** A person reviews it and confirms or dismisses it. A cause is marked "verified" only by a person, with evidence. Benefits are counted only when confirmed by records; estimates stay labelled as estimates.

### 2.25 Audit log

Every consequential action (cancellations, credit notes, stock corrections, deletions that reverse stock, changes to master data, payments, receipts, deliveries, finance entries) is recorded with who did it and when. The log can be read but never edited. Available, under *Company › Audit log*.

---

## 3. A day in the factory with NeuraOps

This walkthrough follows a made-up PET preform plant we will call **Riverside Preforms**. It has six injection-moulding machines making 18 g and 25 g preforms and 28 mm caps, two shifts a day, and about forty business customers. All names and numbers are examples.

Riverside uses the **standard recording mode** (two daily entries), which is how every company starts. Where the pilot run entry would change a step, this is noted.

### Morning

**The owner checks the dashboard.** Before the morning meeting, the owner opens NeuraOps. The dashboard shows yesterday's efficiency (OEE · latest day), output and scrap for the last 14 days, any machine below the 85% efficiency target with its biggest loss, raw materials at reorder point, late deliveries and overdue customer payments. The *Insights* tab turns these into short suggestions, for example "Order PET resin now: 6 days of cover left, and the supplier needs 10 days."

**The production manager reviews the day's requirements.** *Orders in progress* lists open customer orders with due dates and quantities still to deliver. The *Order fulfilment* and *Capacity analysis* reports show which orders the finished stock already covers, and whether the open order book overloads any machine.
*In pilot mode*, the manager also creates or releases production orders for the day. *Not yet supported:* NeuraOps does not create production orders from sales orders automatically, and has no machine schedule.

**The inventory team checks raw material.** The *Stock overview* shows each resin, masterbatch and packaging item with its stock, days of cover and reorder status. The *Material requirements (MRP)* report compares what open orders need with what is in stock. When a resin truck arrives, the stores records a goods receipt: stock goes up and a payable to the supplier opens.

**Operators start their shift.** Operators work as usual; supervisors record the shift in NeuraOps at the end of the shift (or during it).

### During production

**Production quantities are recorded.** For each machine and shift, the supervisor makes a machine daily entry: planned time, stops with reasons, changeovers, good units, scrap with defect types, and rework. NeuraOps calculates availability, performance, quality and OEE straight away. The supervisor then makes a product daily entry for the units made of each product.
*In pilot mode* this is one run entry instead of two.

**Raw material consumption is tracked.** The product daily entry uses each product's bill of materials to take resin, masterbatch and components out of stock. If the entry would make any material's stock negative, it is refused, which flags a missing goods receipt or a wrong figure on the spot. Actual material use can be compared with the BOM in the *Raw material consumption and variance* report.

**Finished goods stock is updated.** The same product entry adds good units to finished goods stock. Sales can now see them as available.

**Downtime and maintenance are recorded.** When a machine stops for a fault, the operator reports it under *Maintenance*. The maintenance team plans and does the job; the production manager approves the completed work and releases the machine after an inspection. MTBF and MTTR for that machine update.

### When a customer places an order

1. **Customer details** are already in *Customers*, with GST number and payment terms (a new customer is added once).
2. **A sales order is created** under *New order*: one product, quantity, price, delivery date and any advance. NeuraOps numbers it and calculates GST and the total.
3. **The delivery is recorded** under *Deliveries & payments* when goods leave. After a review step, finished goods and cartons leave stock, and an invoice record is raised for the delivered quantity.
4. **The amount owed is created.** From that delivery, the customer owes the invoiced amount, due according to their payment terms. NeuraOps shows it as a **receivable**. An advance is shown separately, and so is the value of the order not yet delivered.
5. **The payment is recorded** when the money arrives. The order, the customer ledger and the invoice status all update together. When the order is fully paid, its invoices are marked paid.

> **Today's limitation:** the printed GST tax invoice is withheld in this release (section 2.15). The receivable is correct, but the legal invoice your customer receives must come from your existing billing process for now.

### At the end of the day

- **Management reviews production** in *Production records* (each entry, the OEE trend, machine comparison) and the *Production achievement* and *Shift performance* reports.
- **Stock is reconciled.** The Inventory screen warns if any item's balance does not match its movements. When the stores does a physical count of an item, the counted quantity is recorded on its stock card with a reason.
- **Machine performance is evaluated** in *Machine performance and comparison* and *Machine downtime analysis*: which machine lost the most time, and why.
- **Pending orders and payments are reviewed**: *Orders in progress*, late deliveries on the dashboard, and the *Financial dashboard* for overdue customer payments.
- **Reports help find issues.** *Production loss analysis*, *Quality performance and rejection Pareto* and the Operations Intelligence problem list point to the biggest losses.

### How well each step is supported today

| Step | Support today |
|---|---|
| Owner's dashboard check | Fully supported |
| Reviewing open orders and their due dates | Fully supported |
| Creating production orders | Pilot companies only, and created by hand |
| Machine schedule / allocation to machines and moulds | Not available |
| Raw material availability check | Supported through stock overview, days of cover and the MRP report; there is no automatic check when releasing a production order |
| Receiving material (goods receipt) | Supported, with the limitation that a receipt cannot be reversed |
| Recording production, efficiency and scrap | Fully supported (two entries in standard mode, one in pilot mode) |
| Raw material consumption | Fully supported through the bill of materials |
| Finished goods into stock | Fully supported |
| Breakdowns and repairs | Fully supported; preventive maintenance plans are not automatic |
| Sales order, delivery, payment | Fully supported; one product per order |
| Printed GST tax invoice | Withheld in this release |
| Receivables and overdue payments | Fully supported |
| End-of-day stock reconciliation | Supported per item; no full stock-take sheets |

---

## 4. Your factory at a glance

This section explains the figures you see on the dashboard and in the main reports. All of them are calculated by NeuraOps from your own records, using the same formula everywhere; the *KPI definitions* page shows each formula.

> The dashboard illustrations in the online version of this guide use **example figures only**. They are not taken from any company.

The dashboard has up to five tabs: **Production**, **Inventory**, **Sales & orders**, **Financial** and **Insights**. You see a tab only if your company has the module and your role can view it.

### Production

| Figure | What it means | Why you should care | High or low could mean | Action you might take |
|---|---|---|---|---|
| **OEE** (overall equipment effectiveness) | Of the time a machine was planned to run, the share that produced good parts at full speed. It is Availability × Performance × Quality. | The single best measure of how well your machines are used. | Low: stops, slow cycles or scrap. The dashboard names the biggest of the three. Machines below 85% are flagged. | Open the machine's entries; look at its downtime reasons and scrap. |
| **Availability** | Run time ÷ planned time. | Shows time lost to stops and changeovers. | Low: breakdowns, material shortages, long changeovers. | Check *Machine downtime analysis* and *SMED*. |
| **Performance** | Actual output ÷ what the machine should make at its ideal cycle time in the time it ran. | Shows slow running. | Low: cycles slower than standard, minor stops. | Check cycle times; Operations Intelligence flags slow cycles. |
| **Quality** | Good units ÷ total units. | Shows scrap. | Low: process or mould problems. | Check the rejection Pareto and defect check sheet. |
| **Production rate** | Units made per machine running hour on the latest day, compared with the day before. | A quick check of output speed across the plant. | A drop with the same product mix: slow cycles or minor stops. | Check *Production efficiency* by machine. |
| **Units produced by day** | Good units and scrap by day, all machines, for the last 14 days. | Shows whether output meets demand. | A falling trend with steady demand means orders will go late. | Compare with open orders and capacity. |
| **Downtime** | Hours lost to stops, by machine and reason. | Lost hours are lost output. | High: a recurring fault or a supply problem. | Report it to maintenance; review the top reasons. |
| **Cost per unit** | Production cost ÷ net units for the latest month in monthly finance (before the first month is entered, the weighted standard product cost). | Shows whether you make money on each piece. | Rising: material prices, scrap or idle time. | Compare with the product cost sheet. |

> **Note on quality:** in this release, units that were reworked count as good in the OEE quality figure. *First-pass yield*, the share that was good the first time, is shown beside OEE so you can see the difference. A decision on making OEE stricter is pending.

**Machines panel**: each machine's status and 14-day OEE. **Maintenance**: MTBF and MTTR per machine (on the Maintenance screens), and dashboard alerts when maintenance is due or overdue. A short MTBF means frequent failures; a long MTTR means repairs take too long, often because of spares or manpower.

### Inventory

| Figure | What it means | Why you should care | High or low could mean | Action you might take |
|---|---|---|---|---|
| **Stock value** | Materials and finished goods, at their unit cost. | Cash tied up on the floor. | High: overstocking or slow-moving goods. | Check *Inventory ageing* and *Excess stock* problems. |
| **Inventory health** | The share of stock items above their reorder point. | One number for the state of your stores. | Below 100%: some items need ordering. | Open *Needs attention* on the Inventory tab. |
| **Healthy / Reorder / Critical** | How many items are above reorder point, at it, or below safety stock. | Critical items can stop machines. | Many in Reorder or Critical. | Order now; check supplier lead times. |
| **Days of cover** | Stock ÷ average daily use over the last 30 days. | How long you can run before an item runs out. | Fewer days than the supplier's lead time means a stock-out is likely. | Place the order; the dashboard suggests the quantity. |
| **Economic order quantity** | The order size that balances ordering cost against holding cost (using ₹2,000 per order and 20% yearly holding cost). | Avoids ordering too often or too much. | n/a | Use it as a guide when ordering. |
| **Stock movements** | Every receipt, use, delivery and adjustment, on each item's stock card. | Explains where stock went. | Large adjustments mean recording gaps. | Ask why; check the audit log. |

### Sales and orders

| Figure | What it means | Why you should care | High or low could mean | Action you might take |
|---|---|---|---|---|
| **Invoiced this month** | Value delivered and invoiced this month, before GST. | Your sales for the month. | Low against orders: production or dispatch is behind. | Compare with *Open orders*. |
| **Open orders** | Orders not yet fully delivered, and the value still to deliver. | Your order book. | High with low stock: you may miss dates. | Check finished goods cover and capacity. |
| **Late deliveries** | Orders past their promised date. | Late orders cost customers. | Any number above zero needs attention. | Dispatch available stock, or agree a new date. |
| **Next deliveries** | The upcoming promised deliveries. | Plan dispatch. | n/a | Check stock for each. |
| **On-time delivery** | Share of orders delivered by the promised date (in reports). | Customer reliability. | Falling: capacity, stock or planning problems. | Operations Intelligence flags a drop. |

### Money

| Figure | What it means | Why you should care | High or low could mean | Action you might take |
|---|---|---|---|---|
| **Receivable** | Money invoiced and not yet paid by customers. Advances and the undelivered part of orders are shown separately. | Cash you are owed. | High or growing: slow payers. | Check ageing; follow up overdue customers. |
| **Overdue payments** | Invoiced amounts past their due date, by days late. | Risk of bad debt. | Any long-overdue amount. | Call the customer; review their terms. |
| **Payable** | What you owe suppliers. | Cash you will need. | High: check due dates. | Plan payments. |
| **Net position today** | Receivable minus payable. | A quick picture of working capital. | Negative: you owe more than you are owed. | Review collections and purchases. |
| **Revenue, gross margin, net profit** | From the monthly finance entry. | Whether the month made money. | A net margin below 5% is flagged in Insights. | Review the production cost breakdown. |
| **Break-even** | Units (and revenue) needed each month to cover fixed costs. | How safe your volume is. | Sales close to break-even: little room for a bad month. | Raise volume, price or cut fixed cost. |
| **Inventory turnover** | Cost of goods sold ÷ average inventory. | How fast stock turns into sales. | Low: too much stock. | Reduce slow-moving stock. |
| **Cash in, cash out, net cash flow** | Money received and paid in the month. | Liquidity. | Negative flow for several months. | Review collections and spending. |

### Operational trends

Most reports show trends over a period you choose. Operations Intelligence goes further: each rule compares the last 14 days with the machine's or product's own normal level, and raises a problem only when the change is clear. KPI targets let you set your own goals (for example OEE, scrap rate, downtime share, on-time delivery); NeuraOps then flags any KPI that is off target.

---

## 5. Who does what: employee roles

### The two kinds of administrator

| | NeuraOps Super Admin | Your Company Admin |
|---|---|---|
| **Who** | The NeuraOps team. | The owner, or a person the owner trusts. |
| **Manages** | The NeuraOps service: creates companies, invites each company's first admin, approves module requests, moves a company to the pilot or unified production recording when agreed. | Your company: settings, employees, roles, module requests, audit log, and every module your company has. |
| **Sees your business data?** | **No.** Never sees your orders, stock or finance. | Yes, all of it. |

### The nine ready-made roles

| Role | Typical person | Can do | Cannot do (unless you change the role) |
|---|---|---|---|
| **Company Admin** | Owner, director | Everything in the company. | n/a |
| **Production Manager** | Plant or production head | Machines, products and BOM, all production (including corrections, production orders and pilot sign-off), maintenance including approval and release; view inventory, reports and Operations Intelligence; export reports; manage detected problems. | Sales, finance, employees. |
| **Production Operator** | Shift supervisor, machine operator | Record machine and product daily entries (or runs); report machine problems; view machines, products, stock and production. | Edit or delete saved entries, see reports or money. |
| **Maintenance** | Maintenance technician | Report, plan, start and complete maintenance jobs; view machines and production. | Approve its own completed work or release a machine. |
| **Inventory Manager** | Stores in-charge | Materials and stock, stock counts, goods receipt, suppliers, all reports; manage detected problems. | Sales, finance. |
| **Sales Manager** | Sales head | Customers, sales orders, deliveries, payments, credit notes, cancellations; view stock and reports. | Change production or stock directly. |
| **Purchase Manager** | Purchase officer | Suppliers and goods receipt; view stock, ledgers and reports. | Sales, production. |
| **Accountant** | Accounts | Ledgers, invoicing, monthly finance, all reports including cost and margin; view sales, purchases, stock and production. | Change production or stock. |
| **Viewer** | Auditor, partner | Read everything the company has. | Change anything. |

You can change any of these roles, or create new ones, under *Company › Roles & permissions*.

### How permissions protect the business

A person can use a feature only when **all four** of these are true:

1. your company is active in NeuraOps;
2. the module is switched on in this release;
3. your company has been approved for that module;
4. the person's role includes that permission.

NeuraOps checks all four on its server for every single action, not only in the menus. An operator who types the address of the payments screen into the browser is still refused. Five wrong passwords in a row lock the account for a while.

---

## 6. What your business gains

These are the benefits the system supports. How much each one is worth depends on how consistently your team records the data; NeuraOps does not guarantee any saving.

### Better production visibility
**Supported by:** machine daily entries (or run entries) with OEE calculated immediately; the OEE trend and machine comparison; production, efficiency, loss and shift reports.
**In practice:** you know yesterday's output and efficiency for every machine on the morning it matters, instead of at month end.

### Better inventory control
**Supported by:** the permanent stock ledger and stock cards; automatic stock movements from goods receipt, production and deliveries; reorder points, safety stock, days of cover; balance-versus-movement checks; counted adjustments with reasons.
**In practice:** when the stores says a resin is short, you can see every movement that led there.

### Reduced manual data entry
**Supported by:** one recording that updates several things at once (a product entry uses materials and adds finished goods; a delivery reduces stock and creates the receivable); "Fill from system data" for month-end finance; forms that calculate while you type and save drafts automatically. In pilot mode, one run entry replaces two daily entries.

### Improved machine utilisation
**Supported by:** OEE split into availability, performance and quality; downtime by reason; changeover times by product switch (SMED); capacity analysis against the open order book.

### Better maintenance tracking
**Supported by:** breakdown reports from the floor; maintenance jobs with approval and release; MTBF and MTTR per machine; maintenance due alerts.

### Order and delivery visibility
**Supported by:** orders in progress with due dates and balances; next deliveries; late deliveries; order fulfilment report; on-time delivery tracking.

### Financial visibility
**Supported by:** receivables (invoiced and unpaid) with ageing; customer advances and unbilled order value kept separate; supplier payables; the monthly profit and loss, break-even and cash flow; product and customer profitability reports.

### Accountability across departments
**Supported by:** each person's own account; role-based permissions; every record showing who created it; an audit log that cannot be edited; maintenance work approved by someone other than the person who did it.

### Faster management decisions
**Supported by:** the dashboard and its Insights tab; 25 reports with consistent formulas; Operations Intelligence problems ranked by priority, each with its evidence.

### Better operational discipline
**Supported by:** rules NeuraOps enforces: no negative stock, no duplicate shift entries, no more than 24 planned hours a day, stock changes only through recorded movements, corrections that keep the original, improvement projects that move stage by stage with a measured result.

---

## 7. How the modules work together

### The business lifecycle, as supported today

<!-- figure: lifecycle -->
```mermaid
flowchart LR
    A[Customer order] --> B[Production order<br/>pilot companies only]
    B --> D[Production]
    A -. standard mode:<br/>planned outside NeuraOps .-> D
    G[Goods receipt] --> R[Raw material stock]
    R --> D
    D --> F[Finished goods stock]
    F --> E[Delivery]
    E --> I[Invoice record and receivable]
    I --> P[Payment]
    P --> L[Ledgers and monthly finance]
```

| Step | What NeuraOps does | Status |
|---|---|---|
| Customer order | Records the order, GST and total; opens the customer's ledger. | Available (one product per order) |
| Production order | Records what to make by when; tracks runs against it. | Pilot companies only, created by hand |
| Raw material availability | Shows stock, days of cover and material needed for open orders (MRP report). | Available as information; no automatic check |
| Goods receipt | Adds material to stock; opens the supplier payable. | Available with limitations |
| Production | Records output and efficiency; uses materials through the BOM. | Available |
| Finished goods | Adds good units to stock. | Available |
| Delivery | Removes finished goods and packaging; raises the invoice record. | Available |
| Invoice | Invoice record and number created; printed tax invoice withheld. | Withheld in this release (screens) |
| Payment | Reduces the receivable; marks invoices paid when settled. | Available |

### What information moves between departments

<!-- figure: departments -->
```mermaid
flowchart TB
    Stores[Stores / Inventory] -- material in stock --> Prod[Production]
    Prod -- finished goods --> Stores
    Prod -- breakdown reports --> Maint[Maintenance]
    Maint -- machine released --> Prod
    Sales -- open orders and due dates --> Prod
    Stores -- available finished goods --> Sales
    Sales -- deliveries and receipts --> Accounts
    Stores -- goods receipts and payables --> Accounts
    Prod & Stores & Sales & Accounts & Maint --> Mgmt[Management dashboard and reports]
```

| From | To | What moves | Example |
|---|---|---|---|
| Stores | Production | Raw material stock and its days of cover | PET resin has 6 days of cover; the 25 g preform run can go ahead. |
| Production | Stores | Finished goods added by each product entry or run | 120,000 good 25 g preforms added to stock after the night shift. |
| Production | Maintenance | Breakdown reports and stops with reasons | Machine 4 reported for a hydraulic leak. |
| Maintenance | Production | Machine released after inspection; updated maintenance dates | Machine 4 running again at 14:30. |
| Sales | Production | Open orders, quantities and promised dates | 300,000 caps due to a customer on Friday. |
| Stores | Sales | Finished goods available to deliver | 280,000 caps in stock; a part delivery is possible. |
| Sales | Accounts | Deliveries (invoice records), payments, credit notes | Delivery of 280,000 caps creates the amount owed. |
| Stores | Accounts | Goods receipts and supplier payables | Resin receipt creates a payable due in 30 days. |
| Everyone | Management | All of the above | Dashboard, reports, Operations Intelligence. |

**Dependencies to remember**

- Production needs **machines** and **products with a bill of materials** set up first.
- Material consumption is only correct if the **BOM** is correct.
- Finished goods available to Sales depend on production being **recorded promptly**.
- The receivable depends on **deliveries** being recorded; payments must be recorded to clear it.
- Monthly profit is only as good as the **month-end figures** confirmed in monthly finance.

---

## 8. What NeuraOps can do today, and what is coming next

This section reflects the release scope approved on 28 November 2026. "Built" and "available to your company" are not the same thing: a feature can be finished and tested but held back until it is safe for real use, or until your company has agreed to a trial.

### Available and verified

These modules are switched on, and their workflows have been tested end to end against a real database.

| Module | Status |
|---|---|
| Company settings, employees, roles and permissions, audit log | Available |
| Management dashboard | Available |
| Machines | Available |
| Production daily entries, production records, defect types, downtime reasons, changeovers | Available |
| Maintenance (breakdowns, jobs, approval, release, MTBF and MTTR) | Available |
| Products and bill of materials, with standard costing | Available |
| Inventory: raw materials, packaging, finished goods, stock cards, counts, reconciliation | Available |
| Suppliers | Available |
| Customers | Available |
| Sales orders, deliveries, payments and credit notes | Available |
| Customer and supplier ledgers, financial dashboard | Available |
| Monthly finance (profit and loss, break-even, cash flow) | Available |
| 25 reports, KPI definitions, data quality checks | Available |
| Operations Intelligence (problems, improvement projects, KPI targets, Pareto, quality charts, FMEA, Poka-Yoke, SMED, 5S) | Available |

### Available with limitations

| Feature | Limitation | What to do meanwhile |
|---|---|---|
| Goods receipt | A receipt cannot be cancelled; no purchase returns. | Correct stock with a count on the stock card; settle the payable with the supplier. |
| Production run entry, production orders, corrections, pilot readiness | Pilot companies only. Production orders are created by hand, with no material check or machine allocation. | Companies on the standard mode keep the two daily entries. |
| Sales orders | One product per order. | Enter one order per product. |
| Deliveries | Cannot be undone; sales returns do not bring goods back into stock. | Credit note for the money; stock count for the goods. |
| Machine daily entry (standard mode) | Cannot be edited on screen once saved. | Delete and re-enter. |
| Standard mode | The same output is entered twice and can disagree. | The quality report and data-quality checks show disagreements. |
| OEE | Reworked units count as good. | Read first-pass yield beside OEE. |
| Cancelled orders | A fully cancelled, unpaid order shows "Fully Paid" (the amounts are correct). | Read the order's status, not only the payment label. |
| Product costing | Standard costs; packaging not included. | Use the purchase price variance and cost leakage reports. |
| Monthly finance | Prepared from figures you confirm; no general ledger or GST returns. | Keep your accounting system for statutory books. |
| Stock reconciliation | A confirmed difference cannot be corrected inside NeuraOps. | Report it; it is corrected outside the app with a backup. |
| Maintenance | No automatic preventive plans, checklists or spare parts. | Create preventive jobs by hand; watch the due-date alert. |
| Inventory | No warehouses or locations, batches, or stock-take sheets; no unit conversion. | Record in the stocked unit; count item by item. |
| Operations Intelligence and alerts | Run when opened; no overnight run, no email or SMS alerts. | Open the dashboard and problem list daily. |
| Sign-in security | No two-step sign-in (MFA) yet. | Use strong passwords; deactivate leavers at once. |

### Withheld in this release

| Feature | Why | What still works |
|---|---|---|
| Invoicing screens (invoice list, detail, printed GST tax invoice) | Every invoice is printed as intra-state (CGST + SGST): no IGST, place of supply or HSN; a reprint shows today's details, not those at issue; freight is added after tax. A tax invoice is a legal document, so it stays off until corrected. | Deliveries still create invoice records and numbers; receivables and payments are correct. |

### Under construction

| Feature | What you see today |
|---|---|
| 30 catalogued reports (for example mould, process parameter, energy, batch traceability, machine hour rate, plant scorecard, management exceptions, workforce productivity, forecasting) | Listed as "Planned"; opening one shows the "Under construction" page. |
| GST-correct invoicing (IGST, place of supply, HSN, details frozen at issue) | Designed; waiting for approval of the tax decisions. |
| In-app correction of a confirmed stock ledger difference | Designed; waiting for approval. |

### Planned for future releases

These are on the NeuraOps roadmap. **No dates have been approved**, and several depend on decisions or on the production-recording rollout first.

- GST-correct tax invoices.
- Mould management (moulds as their own records, with cavities and maintenance).
- Production planning upgrade: production orders from demand, material check at release, machine and mould allocation.
- Production scheduling.
- Purchase orders, goods receipt reversal and purchase returns.
- Quality inspection, hold and release of material and goods.
- Batch and lot traceability.
- Preventive maintenance plans and spare parts.
- Shift master.
- Multi-product sales orders, quotations and sales returns to stock.
- Costing upgrade (average cost, machine hour rate, packaging).
- Accounting export or general ledger.
- Scheduled detection and delivered alerts.
- Process parameters and energy monitoring.
- Two-step sign-in (MFA).

### Not available in the current release

You cannot do these in NeuraOps today. Keep your current method (usually a register or spreadsheet) for them.

- Print a GST tax invoice.
- Manage moulds as separate records (a machine stores only its number of cavities).
- Raise purchase orders or requisitions; reverse a goods receipt; return goods to a supplier.
- Inspect or quarantine incoming material or finished goods.
- Schedule machines; record process parameters or energy readings.
- Trace a batch or lot from resin to customer.
- Bring returned goods back into stock through a sales return.
- Book several products on one sales order; make quotations.
- File GST returns or keep a general ledger.
- Import master data in bulk.

---

## 9. Owner questions, answered with NeuraOps

### "Production is lower than expected. What should I check?"

1. **Dashboard › Production**: the OEE by day and units produced by day show when the drop started.
2. **Machines panel**: which machine's 14-day OEE fell. The Insights tab names its biggest loss: availability, performance or quality.
3. If **availability** fell: *Machine downtime analysis* shows the stop reasons; *Maintenance* shows open breakdowns; *SMED* shows whether changeovers got longer.
4. If **performance** fell: *Production efficiency* compares cycle times; Operations Intelligence raises "Cycle time slower than standard".
5. If **quality** fell: *Quality performance and rejection Pareto* and the defect check sheet show which defects increased.
6. **Production achievement** and **Shift performance** show whether the drop is in one shift or across the day.

### "Raw material stock is decreasing faster than expected. Where should I look?"

1. **Stock overview › the material › stock card**: every movement in date order. Look for large issues or adjustments.
2. **Raw material consumption and variance**: actual use against what the BOM says production should have used.
3. **Operations Intelligence**: "Material usage above BOM" is raised when use exceeds the BOM by more than the set tolerance.
4. **Scrap**: higher scrap uses more resin per good part; check the quality report.
5. **Audit log**: who made stock adjustments, and their reasons.
6. If the BOM itself is wrong (for example the preform weight was entered as 23 g instead of 25 g), correct it in *Products*.

### "A machine is frequently stopping. How can NeuraOps help?"

1. **Machine downtime analysis** and the **Pareto** view: the stop reasons for that machine, ranked by time lost.
2. **Maintenance**: its breakdown history, MTBF (how often it fails) and MTTR (how long repairs take).
3. **Operations Intelligence**: "Downtime increase" compares recent downtime with the machine's normal level. Validate the problem and start an improvement project with a baseline, target and actions, then measure the result.
4. **FMEA** and **5 Whys**: record the failure mode and work back to a cause your team can act on.

### "Customers have outstanding payments. Where can I monitor them?"

1. **Dashboard › Sales & orders**: the *Receivable* tile (invoiced, not yet paid).
2. **Financial dashboard**: receivables by customer and ageing by days past due.
3. **Ledgers**: each customer's balance, every invoice record and payment; record a payment here when it arrives.
4. **Dashboard alerts and Insights**: overdue customer payments are listed by name.
5. **Customer profitability**: whether a slow-paying customer is also a profitable one.

### "A customer order is delayed. How can I identify the issue?"

1. **Orders in progress**: the order's due date, quantity delivered and quantity still owed.
2. **Stock overview**: is there finished stock of that product? If yes, it is a dispatch issue; record the delivery.
3. If not, **Order fulfilment and demand versus supply**: how much is needed against stock across all open orders.
4. **Capacity analysis**: whether the machines that make the product are overloaded by the order book.
5. **Material requirements (MRP)**: whether a raw material shortage is holding production back.
6. **Machine performance** and **Maintenance**: whether the machine making it has been down.
7. In pilot mode, **Production order progress** shows how far the matching production order is.

---

## 10. Glossary

| Term | Meaning |
|---|---|
| **OEE** (overall equipment effectiveness) | How much of a machine's planned time produced good parts at full speed. Availability × Performance × Quality. 100% means no stops, no slow cycles and no scrap. |
| **Availability** | The share of planned time the machine actually ran. |
| **Performance** | How fast the machine ran compared with its ideal cycle time. |
| **First-pass yield** | The share of parts that were good the first time, without rework. |
| **Downtime** | Time a machine was planned to run but stood still: breakdowns, no material, waiting for an operator, changeovers. |
| **Changeover** | Switching a machine from one product or mould to another. Internal time stops the machine; external time is preparation done while it still runs. |
| **SMED** | A method for shortening changeovers, mainly by moving work from internal to external time. |
| **BOM** (bill of materials) | The list of materials and components needed to make one unit of a product. For a bottle: a preform, a cap and a label. |
| **Raw material** | What you buy to make products: PET, HDPE or PP resin, masterbatch, additives. |
| **Packaging material** | Cartons, bags and films used to pack finished goods. |
| **Finished goods** | Products ready to sell: preforms, caps, bottles, containers. |
| **Stock ledger** | The permanent list of every stock movement: receipts, issues to production, deliveries and adjustments. It cannot be edited; mistakes are corrected with new, explained movements. |
| **Stock card** | One item's page of the stock ledger, with its running balance. |
| **Stock reconciliation** | Checking that stock figures agree: each item's balance with the total of its movements, and the system figure with a physical count. |
| **Reorder point** | The stock level at which you should order more. |
| **Safety stock** | A reserve kept for delays or unexpected demand. Below it, an item is "Critical". |
| **Days of cover** | How many days current stock will last at the recent rate of use. |
| **Goods receipt (GRN)** | The record made when material arrives from a supplier. |
| **Production order** | An instruction to make a quantity of a product by a date. |
| **Production run** | One machine making one product during one shift. In pilot mode, it is recorded as one entry. |
| **Recording mode** | How your company records production: standard (two daily entries), pilot or unified (run entry). |
| **Scrap** | Parts rejected and not sold. Recorded with a defect type, for example short shot, flash or sink mark. |
| **Rework** | Defective parts corrected so they can be sold. |
| **MTBF** (mean time between failures) | The average running time between two breakdowns of a machine. Longer is better. |
| **MTTR** (mean time to repair) | The average time to repair a machine after a breakdown. Shorter is better. |
| **TPM** (total productive maintenance) | A plant-wide approach in which operators and maintenance work together to prevent breakdowns, defects and losses. |
| **5S** | Sort, Set in order, Shine, Standardise, Sustain: a method for an organised, clean, safe workplace. |
| **Pareto** | Ranking causes by size to find the few that cause most of the loss. |
| **FMEA** | Failure mode and effects analysis: listing how a process can fail, rating each failure by severity, occurrence and detection, and acting on the riskiest. |
| **Poka-Yoke** | Mistake-proofing: a device or method that makes an error impossible, or shows it immediately. |
| **PDCA, DMAIC, A3** | Step-by-step methods for improvement projects: Plan-Do-Check-Act; Define-Measure-Analyse-Improve-Control; and a one-page A3 problem report. |
| **Receivable** | Money a customer has been invoiced for and has not yet paid. Advances and undelivered order value are not receivables. |
| **Payable** | Money you owe a supplier. |
| **Customer advance** | Money received before delivery. |
| **Credit note** | A document that reduces what a customer owes, for example for a price correction or a return. |
| **Ageing** | Grouping unpaid amounts by how many days they are past due. |
| **Inventory valuation** | The money value of stock: quantity × unit cost. Materials are valued at their price; finished goods at their standard production cost. |
| **Inventory turnover** | Cost of goods sold ÷ average inventory: how many times stock is used up and replaced. |
| **Break-even** | The sales volume at which income exactly covers costs. |
| **Standard cost** | The expected cost of a unit, built from its BOM, labour, machine and overhead rates. |
| **Tenant** | One company inside the shared NeuraOps service. Each tenant's data is sealed off from every other tenant's. |
| **Module** | A part of NeuraOps for one business area, such as Inventory or Sales. |
| **Module entitlement** | Your company's approval to use a module, granted by the NeuraOps team on request. |
| **Role / permission** | A role is a job profile (for example Production Operator). Permissions are the individual actions it allows. |
| **Audit log** | A permanent record of who changed what and when. |
| **Super Admin** | The NeuraOps team's administrator. Manages companies and module approvals; never sees your business data. |
| **Company Admin** | Your company's administrator: settings, employees, roles and modules. |
| **KPI** | Key performance indicator: a figure you watch to judge performance, such as OEE or on-time delivery. |

---

*This guide describes the initial controlled release of NeuraOps as of 28 November 2026. It is based on the release scope, the module status records and the application itself. Planned features are listed without dates because none have been approved.*
