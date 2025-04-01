import { useState, ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { ArrowLeft, Save } from 'lucide-react';

interface RevenueForm {
    rawMaterialCost: number;
    laborCost: number;
    overheadCosts: number;
    packagingCost: number;
    shippingLogisticsCost: number;
    utilityCost: number;
    machineMaintenanceCost: number;
    machineDepreciationCost: number;
    marketingAdvertisingExpense: number;
    totalProductionVolume: number;
    totalFixedCost: number;
    totalVariableCost: number;
    breakevenPoint: number;
    variableCostPerUnit: number;
    sellingPricePerUnit: number;
    currentProductionVolume: number;
    totalRawMaterialCost: number;
    finishedGoodsInventoryValue: number;
    leadTimeForMaterialProcurement: number;
    averageMonthlySalesVolume: number;
    warehousingStorageCost: number;
    costOfGoodsSold: number;
    averageInventoryValue: number;
}

interface Field {
    label?: string ;
    key?: keyof RevenueForm;
    type?: string;
}

interface FieldGroups {
    costExpenses: Field[];
    breakevenAnalysis: Field[];
    inventorySupplyChain: Field[];
}

const fieldGroups: FieldGroups = {
    costExpenses: [
        { label: "Raw Material Cost (₹)", key: "rawMaterialCost", type: "number" },
        { label: "Labor Cost (₹)", key: "laborCost", type: "number" },
        { label: "Overhead Costs (₹)", key: "overheadCosts", type: "number" },
        { label: "Packaging Cost (₹)", key: "packagingCost", type: "number" },
        { label: "Shipping & Logistics Cost (₹)", key: "shippingLogisticsCost", type: "number" },
        { label: "Utility Cost (₹)", key: "utilityCost", type: "number" },
        { label: "Machine Maintenance Cost (₹)", key: "machineMaintenanceCost", type: "number" },
        { label: "Machine Depreciation Cost (₹)", key: "machineDepreciationCost", type: "number" },
        { label: "Marketing & Advertising Expense (₹)", key: "marketingAdvertisingExpense", type: "number" },
        { label: "Total Production Volume", key: "totalProductionVolume", type: "number" },
        { label: "Total Fixed Cost (₹)", key: "totalFixedCost", type: "number" },
        { label: "Total Variable Cost (₹)", key: "totalVariableCost", type: "number" }
    ],
    breakevenAnalysis: [
        { label: "Breakeven Point (units)", key: "breakevenPoint", type: "number" },
        { label: "Variable Cost per Unit (₹)", key: "variableCostPerUnit", type: "number" },
        { label: "Selling Price per Unit (₹)", key: "sellingPricePerUnit", type: "number" },
        { label: "Current Production Volume", key: "currentProductionVolume", type: "number" }
    ],
    inventorySupplyChain: [
        { label: "Total Raw Material Cost (₹)", key: "totalRawMaterialCost", type: "number" },
        { label: "Finished Goods Inventory Value (₹)", key: "finishedGoodsInventoryValue", type: "number" },
        { label: "Lead Time for Material Procurement (days)", key: "leadTimeForMaterialProcurement", type: "number" },
        { label: "Average Monthly Sales Volume", key: "averageMonthlySalesVolume", type: "number" },
        { label: "Warehousing & Storage Cost (₹)", key: "warehousingStorageCost", type: "number" },
        { label: "Cost of Goods Sold (₹)", key: "costOfGoodsSold", type: "number" },
        { label: "Average Inventory Value (₹)", key: "averageInventoryValue", type: "number" }
    ]
};

export function FinanceForm() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [formData, setFormData] = useState<RevenueForm>({} as RevenueForm);

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof RevenueForm) => {
        const { value, type } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === "number" ? (value ? Number(value) : 0) : value
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await axios.post('http://localhost:3000/api/v1/finance', formData);
            toast({ title: "Data saved successfully", description: "Revenue details stored." });
            navigate('/');
        } catch (error) {
            toast({ title: "Error saving data", description: "Please try again.", variant: "destructive" });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Revenue & Profitability</h1>
                <Button variant="outline" onClick={() => navigate('/')}> <ArrowLeft className="mr-2 h-4 w-4" /> Back </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="costExpenses" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-3">
                        {Object.keys(fieldGroups).map((tabKey) => (
                            <TabsTrigger key={tabKey} value={tabKey}>{tabKey.replace(/([A-Z])/g, ' $1').trim()}</TabsTrigger>
                        ))}
                    </TabsList>
                    {Object.entries(fieldGroups).map(([tabKey, fields]) => (
                        <TabsContent key={tabKey} value={tabKey}>
                            <Card>
                                <CardHeader><CardTitle>{tabKey.replace(/([A-Z])/g, ' $1').trim()}</CardTitle></CardHeader>
                                <CardContent className="grid grid-cols-2 gap-4">
                                    {fields.map(({ label, key, type }) => (
                                        <div key={key}>
                                            <Label>{label}</Label>
                                            <Input type={type} value={formData[key] || ''} onChange={(e) => handleInputChange(e, key)} />
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        </TabsContent>
                    ))}
                </Tabs>
                <CardFooter className="flex justify-between mt-6">
                    <Button variant="outline" onClick={() => navigate('/')}>Cancel</Button>
                    <Button type="submit"> <Save className="mr-2 h-4 w-4" /> Save Data </Button>
                </CardFooter>
            </form>
        </div>
    );
}
