import { useEffect, useState, ChangeEvent, FormEvent } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Save } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface ProductData {
    _id: string;
    productName: string;
}

interface FormData {
    [key: string]: number | null;
    productId?: string;
    estimatedMaterialUsed?: { [key: string]: number };
    actualMaterialUsed?: { [key: string]: number };
}

const fieldMappings: { label: string; key: keyof FormData }[] = [
    { label: "Total Units Produced (Units)", key: "totalUnitsProduced" },
    { label: "Good Units Produced (Units)", key: "goodUnitsProduced" },
    { label: "Good Units Without Rework (Units)", key: "goodUnitsWithoutRework" },
    { label: "Scrap Units (Units)", key: "scrapUnits" }
];

export function ProductProductionInputForm() {
    const [products, setProducts] = useState<ProductData[]>([]);
    const [formData, setFormData] = useState<{ [key: string]: FormData }>({});
    const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
    const [estimatedUsage, setEstimatedUsage] = useState<{ [key: string]: number }>({});
    const [actualUsage, setActualUsage] = useState<{ [key: string]: number }>({});
    const { toast } = useToast();

    useEffect(() => {
        axios.get('http://localhost:3000/api/v1/product')
            .then(response => {
                setProducts(response.data.products);
                const initialFormData: { [key: string]: FormData } = {};
                response.data.products.forEach((product: ProductData) => {
                    initialFormData[product._id] = fieldMappings.reduce((acc, field) => ({
                        ...acc,
                        [field.key]: null
                    }), {});
                    initialFormData[product._id].productId = product._id;
                });
                setFormData(initialFormData);
            })
            .catch(error => console.error('Error fetching products:', error));
    }, []);

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, productId: string, key: keyof FormData) => {
        const { value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [productId]: {
                ...prev[productId],
                [key]: Number(value) || 0
            }
        }));
    };

    const handleCalculate = async () => {
        try {
            const { data } = await axios.post('http://localhost:3000/api/v1/productproduction/estimated', 
                Object.values(formData)
            );
            setEstimatedUsage(data.estimatedMaterialUsage);
            toast({ title: "Estimated usage calculated" });
        } catch (err) {
            toast({ title: "Failed to calculate", variant: "destructive" });
        }
    };

    const handleActualUsageChange = (matId: string, value: string) => {
        setActualUsage(prev => ({
            ...prev,
            [matId]: Number(value) || 0
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await Promise.all(products.map(product => {
                const form = { ...formData[product._id] };
                form.estimatedMaterialUsed = estimatedUsage;
                form.actualMaterialUsed = actualUsage;
                return axios.post(`http://localhost:3000/api/v1/productproduction/`, form);
            }));

            toast({
                title: "Data saved successfully",
                description: "Production data for all products has been stored."
            });
        } catch (error) {
            toast({
                title: "Error saving data",
                description: "There was an issue saving the data. Please try again.",
                variant: "destructive"
            });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Product Production Data Entry</h1>
                    <p className="text-muted-foreground">Enter daily production metrics for each product</p>
                </div>
                <Button onClick={handleCalculate} type="button">Calculate Estimated Usage</Button>
            </div>
            <form onSubmit={handleSubmit}>
                {products.map((product, index) => (
                    <div key={index} className="space-y-6 border p-4 rounded-lg shadow-md mb-7">
                        <h2 
                            className="text-2xl font-semibold cursor-pointer" 
                            onClick={() => setExpandedProduct(expandedProduct === product._id ? null : product._id)}
                        >
                            Product {index + 1}: {product.productName || "Unnamed Product"}
                        </h2>

                        {expandedProduct === product._id && (
                            <Card key={product._id} className="mb-6">
                                <CardHeader>
                                    <CardTitle>{product.productName}</CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                        {fieldMappings.map(({ label, key }, index) => (
                                            <div key={index} className="space-y-2">
                                                <Label htmlFor={`${product._id}-${key}`}>{label}</Label>
                                                <Input 
                                                    id={`${product._id}-${key}`} 
                                                    type="number" 
                                                    value={formData[product._id]?.[key] ?? ''} 
                                                    onChange={(e) => handleInputChange(e, product._id, key)} 
                                                />
                                            </div>
                                        ))}
                                    </div>
                                </CardContent>
                            </Card>
                        )}
                    </div>
                ))}

                {Object.keys(estimatedUsage).length > 0 && (
                    <Card className="mt-8">
                        <CardHeader>
                            <CardTitle>Estimated Material Usage</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {Object.entries(estimatedUsage).map(([matId, qty]) => (
                                    <div key={matId} className="space-y-1">
                                        <Label>{matId} (Raw Material)</Label>
                                        <p>Estimated: {qty}</p>
                                        <Input 
                                            placeholder="Enter Actual Used"
                                            type="number"
                                            value={actualUsage[matId] || ''}
                                            onChange={(e) => handleActualUsageChange(matId, e.target.value)}
                                        />
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                )}

                <CardFooter className="flex justify-between mt-6">
                    <Link to="/">
                        <Button variant="outline"> <ArrowLeft className="mr-2 h-4 w-4" /> Back</Button>
                    </Link>
                    <Button type="submit"> <Save className="mr-2 h-4 w-4" /> Save Data </Button>
                </CardFooter>
            </form>
        </div>
    );
}
