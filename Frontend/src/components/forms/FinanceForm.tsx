import { useState, useEffect, ChangeEvent, FormEvent } from 'react';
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
    totalRevenue: number;
    netProfit: number;
    profitMargin: number;
    breakevenPoint: number;
    productionEfficiency: number;
    totalInventoryCost: number;
    supplyChainEfficiency: number;
}

const fieldGroups = {
    revenueProfitability: [
        { label: "Total Revenue (₹)", key: "totalRevenue", type: "number" },
        { label: "Net Profit (₹)", key: "netProfit", type: "number" },
        { label: "Profit Margin (%)", key: "profitMargin", type: "number" }
    ],
    breakevenAnalysis: [
        { label: "Breakeven Point (units)", key: "breakevenPoint", type: "number" },
        { label: "Production Efficiency (%)", key: "productionEfficiency", type: "number" }
    ],
    inventorySupplyChain: [
        { label: "Total Inventory Cost (₹)", key: "totalInventoryCost", type: "number" },
        { label: "Supply Chain Efficiency (%)", key: "supplyChainEfficiency", type: "number" }
    ]
};

export function FinanceForm() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [formData, setFormData] = useState<RevenueForm>({
        totalRevenue: 0,
        netProfit: 0,
        profitMargin: 0,
        breakevenPoint: 0,
        productionEfficiency: 0,
        totalInventoryCost: 0,
        supplyChainEfficiency: 0,
    });

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: string) => {
        if (key in formData) {
            setFormData((prev) => ({
                ...prev,
                [key]: e.target.type === "number" ? Number(e.target.value) : e.target.value
            }));
        }
    };
    

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await axios.post('http://localhost:3000/api/v1/revenue', formData);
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
                <Tabs defaultValue="revenueProfitability" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-3">
                        {Object.keys(fieldGroups).map(tabKey => (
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
                                            <Input type={type} value={formData[key]} onChange={(e) => handleInputChange(e, key)} />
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
