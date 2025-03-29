import { useState, useEffect, ChangeEvent, FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save } from "lucide-react";

interface RawMaterialStockForm {
    rawMaterialId: string;
    batchNumber: string;
    dateReceived: string;
    expiryDate: string;
    quantityReceived: number;
    unitOfMeasurement: string;
    pricePerUnit: number;
    totalCost: number;
    stockLocation: string;
    supplierName: string;
}

export function RawMaterialStockInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();

    const [formData, setFormData] = useState<RawMaterialStockForm>({
        rawMaterialId: "",
        batchNumber: "",
        dateReceived: "",
        expiryDate: "",
        quantityReceived: 0,
        unitOfMeasurement: "",
        pricePerUnit: 0,
        totalCost: 0,
        stockLocation: "",
        supplierName: "",
    });

    const [rawMaterials, setRawMaterials] = useState<any[]>([]);
    const [suppliers, setSuppliers] = useState<string[]>([]);

    useEffect(() => {
        async function fetchData() {
            try {
                const [rawMaterialRes, supplierRes] = await Promise.all([
                    axios.get("http://localhost:3000/api/v1/rawmaterial"),
                    axios.get("http://localhost:3000/api/v1/suppliers"),
                ]);
                setRawMaterials(rawMaterialRes.data.rawMaterials);
                setSuppliers(supplierRes.data.suppliers.map((supplier: any) => supplier.supplierName));
            } catch (error) {
                toast({
                    title: "Error fetching data",
                    description: "Could not load data",
                    variant: "destructive",
                });
            }
        }
        fetchData();
    }, [toast]);

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof RawMaterialStockForm) => {
        const { value, type } = e.target;
        let updatedValue = type === "number" ? Number(value) : value;

        setFormData((prev) => {
            let newTotalCost = prev.totalCost;
            if (key === "quantityReceived" || key === "pricePerUnit") {
                newTotalCost = prev.quantityReceived * prev.pricePerUnit;
            }
            return { ...prev, [key]: updatedValue, totalCost: newTotalCost };
        });
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            // Save the new raw material stock intake
            await axios.post("http://localhost:3000/api/v1/rawmaterialstock", formData);
    
            // Update the raw material stock level
            await axios.post("http://localhost:3000/api/v1/rawmaterial/update-stock", {
                rawMaterialCode: formData.rawMaterialId,  // Ensure rawMaterialId is actually the rawMaterialCode
                quantityReceived: formData.quantityReceived,
            });
    
            toast({
                title: "Stock intake saved successfully",
                description: "New stock intake has been recorded, and stock level updated.",
            });
            navigate("/");
        } catch (error) {
            toast({
                title: "Error saving stock intake",
                description: "Please try again.",
                variant: "destructive",
            });
        }
    };
    

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">New Raw Material Stock Intake</h1>
                <Button variant="outline" onClick={() => navigate("/")}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="stockDetails" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-3">
                        <TabsTrigger value="stockDetails">Stock Details</TabsTrigger>
                        <TabsTrigger value="supplierDetails">Supplier & Cost</TabsTrigger>
                        <TabsTrigger value="storage">Storage Info</TabsTrigger>
                    </TabsList>

                    {/* Stock Details */}
                    <TabsContent value="stockDetails">
                        <Card>
                            <CardHeader>
                                <CardTitle>Stock Details</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Select Raw Material</Label>
                                <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, rawMaterialId: value }))}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a raw material" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {rawMaterials.map((material) => (
                                            <SelectItem key={material.rawMaterialCode} value={material.rawMaterialCode}>
                                                {material.rawMaterialName}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>

                                <Label>Batch Number</Label>
                                <Input type="text" value={formData.batchNumber} onChange={(e) => handleInputChange(e, "batchNumber")} />

                                <Label>Date Received</Label>
                                <Input type="date" value={formData.dateReceived} onChange={(e) => handleInputChange(e, "dateReceived")} />

                                <Label>Expiry Date</Label>
                                <Input type="date" value={formData.expiryDate} onChange={(e) => handleInputChange(e, "expiryDate")} />
                            </CardContent>
                        </Card>
                    </TabsContent>

                    {/* Supplier & Costing */}
                    <TabsContent value="supplierDetails">
                        <Card>
                            <CardHeader>
                                <CardTitle>Supplier & Costing</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Supplier Name</Label>
                                <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, supplierName: value }))}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a supplier" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {suppliers.map((supplier, index) => (
                                            <SelectItem key={index} value={supplier}>
                                                {supplier}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>

                                <Label>Quantity Received</Label>
                                <Input type="number" value={formData.quantityReceived} onChange={(e) => handleInputChange(e, "quantityReceived")} />

                                <Label>Unit of Measurement</Label>
                                <Input type="text" value={formData.unitOfMeasurement} onChange={(e) => handleInputChange(e, "unitOfMeasurement")} />

                                <Label>Price Per Unit (₹)</Label>
                                <Input type="number" value={formData.pricePerUnit} onChange={(e) => handleInputChange(e, "pricePerUnit")} />

                                <Label>Total Cost (₹)</Label>
                                <Input type="number" value={formData.totalCost} readOnly className="" />
                            </CardContent>
                        </Card>
                    </TabsContent>

                    {/* Storage Information */}
                    <TabsContent value="storage">
                        <Card>
                            <CardHeader>
                                <CardTitle>Storage Information</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Stock Location</Label>
                                <Input type="text" value={formData.stockLocation} onChange={(e) => handleInputChange(e, "stockLocation")} />
                            </CardContent>
                        </Card>
                    </TabsContent>
                </Tabs>
                <CardFooter className="flex justify-between mt-6">
                    <Button variant="outline" onClick={() => navigate("/")}>Cancel</Button>
                    <Button type="submit">
                        <Save className="mr-2 h-4 w-4" /> Save Stock Intake
                    </Button>
                </CardFooter>
            </form>
        </div>
    );
}
