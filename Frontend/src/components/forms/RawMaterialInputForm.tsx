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

interface RawMaterialForm {
    rawMaterialName: string;
    rawMaterialCode: string;
    category: string;
    preferredSuppliers: string;
    supplierPartNumber: string;
    purchaseUOM: string;
    leadTime: number;
    minimumOrderQuantity: number;
    pricePerUnit: number;
    lastPurchasePrice: number;
    stockLocation: string;
    currentStockLevel: number;
    reorderPoint: number;
    safetyStockLevel: number;
    shelfLife: string;
    storageConditions: string;
    scrapWastageRate: number;
    qualityStandards: string;
    msds: boolean;
    testingRequirements: string;
}

const fieldGroups = {
    materialDetails: [
        { label: "Material Name", key: "rawMaterialName", type: "string" },
        { label: "Material Code", key: "rawMaterialCode", type: "string" },
        { label: "Category", key: "category", type: "string" }
    ],
    stockInformation: [
        { label: "Stock Location", key: "stockLocation", type: "string" },
        { label: "Current Stock Level", key: "currentStockLevel", type: "number" },
        { label: "Reorder Point", key: "reorderPoint", type: "number" },
        { label: "Safety Stock Level", key: "safetyStockLevel", type: "number" },
        { label: "Shelf Life", key: "shelfLife", type: "string" },
        { label: "Storage Conditions", key: "storageConditions", type: "string" }
    ],
    procurementDetails: [
        { label: "Preferred Suppliers", key: "preferredSuppliers", type: "string" },
        { label: "Supplier Part Number", key: "supplierPartNumber", type: "string" },
        { label: "Purchase UOM", key: "purchaseUOM", type: "string" },
        { label: "Lead Time (Days)", key: "leadTime", type: "number" },
        { label: "Minimum Order Quantity", key: "minimumOrderQuantity", type: "number" },
        { label: "Price Per Unit", key: "pricePerUnit", type: "number" },
        { label: "Last Purchase Price", key: "lastPurchasePrice", type: "number" }
    ],
    qualityDetails: [
        { label: "qualityStandards", key: "qualityStandards", type: "string" },
        { label: "testingRequirements", key: "testingRequirements", type: "boolean" },
        { label: "msds", key: "msds", type: "String" }
    ],
};

export function RawMaterialInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [formData, setFormData] = useState<RawMaterialForm>({
        rawMaterialName: '',
        rawMaterialCode: '',
        category: '',
        preferredSuppliers: '',
        supplierPartNumber: '',
        purchaseUOM: '',
        leadTime: 0,
        minimumOrderQuantity: 0,
        pricePerUnit: 0,
        lastPurchasePrice: 0,
        stockLocation: '',
        currentStockLevel: 0,
        reorderPoint: 0,
        safetyStockLevel: 0,
        shelfLife: '',
        storageConditions: '',
        scrapWastageRate: 0,
        qualityStandards: '',
        msds: false,
        testingRequirements: ''
    });

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof RawMaterialForm) => {
        const { value, type } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === "number" ? (value ? Number(value) : 0) : value
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await axios.post('http://localhost:3000/api/v1/rawmaterial', formData);
            toast({ title: "Data saved successfully", description: "Raw material data stored." });
            navigate('/');
        } catch (error) {
            toast({ title: "Error saving data", description: "Please try again.", variant: "destructive" });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Raw Material Entry</h1>
                <Button variant="outline" onClick={() => navigate('/')}> <ArrowLeft className="mr-2 h-4 w-4" /> Back </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="materialDetails" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-4">
                        <TabsTrigger value="materialDetails">Material Details</TabsTrigger>
                        <TabsTrigger value="stockInformation">Stock Info</TabsTrigger>
                        <TabsTrigger value="procurementDetails">Procurement</TabsTrigger>
                        <TabsTrigger value="qualityDetails">qualityDetails</TabsTrigger>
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
                    <Button type="submit"> <Save className="mr-2 h-4 w-4" /> Save </Button>
                </CardFooter>
            </form>
        </div>
    );
}
