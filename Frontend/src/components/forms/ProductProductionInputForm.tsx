import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from "@/components/ui/accordion";
import {
    Card,
    CardHeader,
    CardTitle,
    CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Save, Package2, Calculator } from "lucide-react";

export const productionFormSchema = z.object({
    totalUnitsProduced: z.number().min(0, "Must be a positive number"),
    goodUnitsProduced: z.number().min(0, "Must be a positive number"),
    goodUnitsWithoutRework: z.number().min(0, "Must be a positive number"),
    scrapUnits: z.number().min(0, "Must be a positive number")
});

type ProductionFormValues = z.infer<typeof productionFormSchema>;

interface ProductData {
    _id: string;
    productName: string;
    uom: string;
}

interface FormData {
    [key: string]: number | null;
    productId?: string;
    estimatedMaterialUsed?: { [key: string]: number };
    actualMaterialUsed?: { [key: string]: number };
}

const fieldMappings: { label: string; key: keyof FormData; icon: any }[] = [
    { label: "Total Quantity Produced", key: "totalUnitsProduced", icon: Package2 },
    { label: "Good Quantity Produced", key: "goodUnitsProduced", icon: Package2 },
    { label: "Good Quantity Without Rework", key: "goodUnitsWithoutRework", icon: Package2 },
    { label: "Scrap Quantity", key: "scrapUnits", icon: Package2 }
];

export function ProductProductionInputForm() {
    const [finishedProducts, setFinishedProducts] = useState<ProductData[]>([]);
    const [semiFinishedProducts, setSemiFinishedProducts] = useState<ProductData[]>([]);
    const [formData, setFormData] = useState<{ [key: string]: FormData }>({});
    const [estimatedUsage, setEstimatedUsage] = useState<{ [key: string]: number }>({});
    const [actualUsage, setActualUsage] = useState<{ [key: string]: number }>({});
    const [estimatedSemiFinishedUsage, setEstimatedSemiFinishedUsage] = useState<{ [key: string]: number }>({});
    const [actualSemiFinishedUsage, setActualSemiFinishedUsage] = useState<{ [key: string]: number }>({});
    const { toast } = useToast();

    useEffect(() => {
        const fetchData = async () => {
            try {
                const [finishedRes, semiRes] = await Promise.all([
                    axios.get("http://localhost:3000/api/v1/product/with-machines"),
                    axios.get("http://localhost:3000/api/v1/semifinished/with-machines")
                ]);

                setFinishedProducts(finishedRes.data.products);
                setSemiFinishedProducts(semiRes.data.products);

                const combined = [...finishedRes.data.products, ...semiRes.data.products];
                const initialFormData: { [key: string]: FormData } = {};
                combined.forEach((product: ProductData) => {
                    initialFormData[product._id] = fieldMappings.reduce((acc, field) => ({
                        ...acc,
                        [field.key]: null
                    }), {});
                    initialFormData[product._id].productId = product._id;
                });
                setFormData(initialFormData);
            } catch (error) {
                toast({
                    title: "Error",
                    description: "Failed to fetch product data",
                    variant: "destructive"
                });
            }
        };

        fetchData();
    }, []);

    const handleInputChange = (productId: string, key: keyof FormData, value: string) => {
        const numValue = value === '' ? null : Number(value);
        setFormData((prev) => ({
            ...prev,
            [productId]: {
                ...prev[productId],
                [key]: numValue
            }
        }));
    };

    const handleCalculate = async () => {
        try {
            const { data } = await axios.post(
                'http://localhost:3000/api/v1/productproduction/estimated',
                Object.values(formData)
            );

            // Filter out zero values for raw materials
            const filteredMaterialUsage = Object.entries(data.estimatedMaterialUsage)
                .reduce((acc, [key, value]) => {
                    if (value > 0) acc[key] = value;
                    return acc;
                }, {} as { [key: string]: number });

            // Filter out zero values for semi-finished products
            const filteredSemiFinishedUsage = Object.entries(data.estimatedSemiFinishedUsage)
                .reduce((acc, [key, value]) => {
                    if (value > 0) acc[key] = value;
                    return acc;
                }, {} as { [key: string]: number });

            setEstimatedUsage(filteredMaterialUsage);
            setActualUsage(filteredMaterialUsage);
            setEstimatedSemiFinishedUsage(filteredSemiFinishedUsage);
            setActualSemiFinishedUsage(filteredSemiFinishedUsage);

            toast({
                title: "Success",
                description: "Estimated usage calculated successfully",
            });
        } catch {
            toast({
                title: "Error",
                description: "Failed to calculate estimated usage",
                variant: "destructive"
            });
        }
    };

    const handleActualUsageChange = (matId: string, value: string) => {
        setActualUsage(prev => ({
            ...prev,
            [matId]: Number(value) || 0
        }));
    };

    const handleActualSemiFinishedUsageChange = (productId: string, value: string) => {
        setActualSemiFinishedUsage(prev => ({
            ...prev,
            [productId]: Number(value) || 0
        }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            Object.entries(formData).forEach(([_, data]) => {
                productionFormSchema.parse(data);
            });
    
            const allProducts = [...finishedProducts, ...semiFinishedProducts];
    
            await Promise.all(allProducts.map(product => {
                const isSemiFinished = semiFinishedProducts.some(p => p._id === product._id);
    
                const form = {
                    ...formData[product._id],
                    productType: isSemiFinished ? 'SemiFinishedProduct' : 'Product',
                    estimatedMaterialUsed: estimatedUsage,
                    actualMaterialUsed: actualUsage
                };
    
                return axios.post(`http://localhost:3000/api/v1/productproduction/`, form);
            }));
    
            toast({
                title: "Success",
                description: "Production data saved successfully",
            });
        } catch (error) {
            toast({
                title: "Error",
                description: error instanceof z.ZodError
                    ? "Validation error. Check your inputs."
                    : "Failed to save production data",
                variant: "destructive"
            });
        }
    };
    

    const renderProductAccordion = (title: string, products: ProductData[]) => (
        <div>
            <h2 className="text-xl font-bold mb-4">{title}</h2>
            <Accordion type="single" collapsible className="space-y-4">
                {products.map(product => (
                    <AccordionItem key={product._id} value={product._id}>
                        <AccordionTrigger className="px-4">
                            <div className="flex items-center gap-2">
                                <Package2 className="h-5 w-5" />
                                <span className="font-semibold">{product.productName}</span>
                            </div>
                        </AccordionTrigger>
                        <AccordionContent>
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-lg">Production Metrics</CardTitle>
                                </CardHeader>
                                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {fieldMappings.map(({ label, key, icon: Icon }) => (
                                        <div key={key} className="space-y-2">
                                            <Label className="flex items-center gap-2">
                                                <Icon className="h-4 w-4" />
                                                {label} ({product.uom})
                                            </Label>
                                            <Input
                                                type="number"
                                                min="0"
                                                value={formData[product._id]?.[key] ?? ''}
                                                onChange={(e) => handleInputChange(product._id, key, e.target.value)}
                                            />
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        </AccordionContent>
                    </AccordionItem>
                ))}
            </Accordion>
        </div>
    );

    return (
        <div className="container mx-auto py-8 space-y-8 w-screen">
            <div className="flex items-center justify-between">
                <div className="space-y-1">
                    <h1 className="text-3xl font-bold tracking-tight">Production Data Entry</h1>
                    <p className="text-muted-foreground">Record production for semi-finished and finished products</p>
                </div>
                <Button onClick={handleCalculate} className="gap-2">
                    <Calculator className="h-4 w-4" />
                    Calculate Estimated Usage
                </Button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-10">
                {renderProductAccordion("Semi-Finished Products", semiFinishedProducts)}
                {renderProductAccordion("Finished Products", finishedProducts)}

                {Object.keys(estimatedUsage).length > 0 && (
                    <Card>
                        <CardHeader>
                            <CardTitle>Material Usage Estimation</CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Raw Materials Section */}
                            <div className="col-span-2">
                                <h3 className="text-lg font-semibold mb-4">Raw Materials</h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {Object.entries(estimatedUsage).map(([matId, qty]) => (
                                        <div key={matId} className="space-y-2">
                                            <Label className="flex items-center gap-2">
                                                <Package2 className="h-4 w-4" />
                                                {matId} (Raw Material)
                                            </Label>
                                            <div className="space-y-1">
                                                <p className="text-sm text-muted-foreground">Estimated: {qty} units</p>
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    placeholder="Enter actual usage"
                                                    value={actualUsage[matId] || ''}
                                                    onChange={(e) => handleActualUsageChange(matId, e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Semi-Finished Products Section */}
                            {Object.keys(estimatedSemiFinishedUsage).length > 0 && (
                                <div className="col-span-2">
                                    <h3 className="text-lg font-semibold mb-4">Semi-Finished Products</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {Object.entries(estimatedSemiFinishedUsage).map(([productId, qty]) => (
                                            <div key={productId} className="space-y-2">
                                                <Label className="flex items-center gap-2">
                                                    <Package2 className="h-4 w-4" />
                                                    {productId} (Semi-Finished)
                                                </Label>
                                                <div className="space-y-1">
                                                    <p className="text-sm text-muted-foreground">Estimated: {qty} units</p>
                                                    <Input
                                                        type="number"
                                                        min="0"
                                                        placeholder="Enter actual usage"
                                                        value={actualSemiFinishedUsage[productId] || ''}
                                                        onChange={(e) => handleActualSemiFinishedUsageChange(productId, e.target.value)}
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}

                <div className="flex justify-between pt-6">
                    <Link to="/">
                        <Button variant="outline" className="gap-2">
                            <ArrowLeft className="h-4 w-4" />
                            Back
                        </Button>
                    </Link>
                    <Button type="submit" className="gap-2">
                        <Save className="h-4 w-4" />
                        Save Production Data
                    </Button>
                </div>
            </form>
        </div>
    );
}
