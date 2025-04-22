import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ChevronRight } from "lucide-react";

function ERPStyleLinkGrid() {
    const sections = [
        {
            title: "Orders",
            links: [
                { name: "Order Management", path: "/ordermanagement" },
                { name: "Update Orders", path: "/orderupdate" },
                { name: "Orders In Progress", path: "/in-progressorders" },
                { name: "Completed Orders", path: "/completedorders" },
                { name: "Customer Insights", path: "/customerinsights" },
            ],
        },
        {
            title: "Manufacturing",
            links: [
                { name: "Production Entry", path: "/production-entry" },
                { name: "Product Production", path: "/productproduction-entry" },
                { name: "Machine Entry", path: "/machine-entry" },
                { name: "Machine Details", path: "/machines" },
            ],
        },
        {
            title: "Products",
            links: [
                { name: "Product Entry", path: "/product-entry" },
                { name: "Product List", path: "/products" },
            ],
        },
        {
            title: "Raw Materials",
            links: [
                { name: "Raw Material Entry", path: "/rawmaterial-entry" },
                { name: "Raw Material Stock Entry", path: "/rawmaterialstock-entry" },
                { name: "Packaging Material Entry", path: "/packaginrawmaterial-entry" },
                { name: "Raw Material List", path: "/rawmaterial" },
            ],
        },
        {
            title: "Suppliers",
            links: [
                { name: "Add Supplier", path: "/supplier-entry" },
                { name: "Supplier List", path: "/suppliers" },
            ],
        },
        {
            title: "Business Customers",
            links: [
                { name: "Add Business Customer", path: "/businesscustomer-entry" },
                { name: "Customer List", path: "/businesscustomers" },
            ],
        },
        {
            title: "Finance",
            links: [
                { name: "Finance Entry", path: "/finance" },
            ],
        },
        {
            title: "Utilities",
            links: [
                { name: "Data Entry", path: "/data-entry" },
            ],
        },
        {
            title: "Ledger & Invoicing",
            links: [
                { name: "Financial Dashboard", path: "/financialdashboard" },
                { name: "Ledger Management", path: "/ledgermanagement" },
            ],
        },
        {
            title: "Production Outputs", // ✅ NEW SECTION
            links: [
                { name: "Production Overview", path: "/production-overview" },
                { name: "Machine Performance", path: "/machine-performance" },
                { name: "Manual Operations", path: "/manual-operations" },
                { name: "Defect Analysis", path: "/defect-analysis" },
                { name: "OEE Analysis", path: "/oee-analysis" },
                { name: "Production Costing", path: "/production-costing" },
                { name: "Shift Productivity", path: "/shift-productivity" },
                { name: "Maintenance Log", path: "/maintenance-log" },
                { name: "Inventory Consumption", path: "/inventory-consumption" },
                { name: "Order Dispatch", path: "/order-dispatch" },
            ],
        },

    ];

    return (
        <div className="min-h-screen w-screen">
            <div className="max-w-7xl mx-auto">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {sections.map((section) => (
                        <Card key={section.title} className="border-0 shadow-sm hover:shadow-md transition-shadow duration-200">
                            <CardContent className="p-6">
                                <h3 className="text-lg font-semibold text-gray-100 mb-4 border-b pb-2">
                                    {section.title}
                                </h3>
                                <ul className="space-y-2">
                                    {section.links.map((link) => (
                                        <li key={link.name} className="group">
                                            <Link
                                                to={link.path}
                                                className="flex items-center text-sm text-gray-400 hover:text-blue-600 transition-colors duration-150"
                                            >
                                                <ChevronRight className="h-4 w-4 opacity-0 group-hover:opacity-100 transition-opacity duration-150 mr-1" />
                                                <span>{link.name}</span>
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            </div>
        </div>
    );
}

export default ERPStyleLinkGrid;