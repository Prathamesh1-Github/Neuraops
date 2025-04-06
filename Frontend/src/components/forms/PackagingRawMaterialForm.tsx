import { useState, useEffect, ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { ArrowLeft, Save, Trash2 } from 'lucide-react';

interface PackagingRawMaterialForm {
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
    qualityStandards: string;
    msds: string;
    testingRequirements: boolean;
    productsUsedFor: { productId: string; productName: string; unitsPerPackage: number }[];
}

interface Product {
    _id: string;
    productName: string;
}

const fieldGroups = {
    materialDetails: [
        { label: "Material Name", key: "rawMaterialName", type: "string" },
        { label: "Material Code", key: "rawMaterialCode", type: "string" },
        { label: "Category", key: "category", type: "string" },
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
        { label: "Quality Standards", key: "qualityStandards", type: "string" },
        { label: "Testing Requirements", key: "testingRequirements", type: "boolean" },
        { label: "MSDS", key: "msds", type: "string" }
    ],
};

export function PackagingRawMaterialForm() {
    const navigate = useNavigate();
    const { toast } = useToast();

    const [products, setProducts] = useState<Product[]>([]);
    const [selectedProduct, setSelectedProduct] = useState<string>('');
    const [unitsPerPackage, setUnitsPerPackage] = useState<number>(1);

    const [formData, setFormData] = useState<PackagingRawMaterialForm>({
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
        qualityStandards: '',
        msds: '',
        testingRequirements: false,
        productsUsedFor: [],
    });

    useEffect(() => {
        const fetchProducts = async () => {
            try {
                const res = await axios.get('http://localhost:3000/api/v1/product');
                const productList = res.data.products.map((p: any) => ({
                    _id: p._id,
                    productName: p.productName
                }));
                setProducts(productList);
            } catch (err) {
                console.error('Failed to fetch products', err);
            }
        };
        fetchProducts();
    }, []);

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof PackagingRawMaterialForm) => {
        const { value, type, checked } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === 'number' ? Number(value) : type === 'checkbox' ? checked : value
        }));
    };

    const handleProductAdd = () => {
        if (!selectedProduct) return;
        const selected = products.find(p => p._id === selectedProduct);
        if (!selected) return;

        setFormData((prev) => ({
            ...prev,
            productsUsedFor: [
                ...prev.productsUsedFor,
                {
                    productId: selectedProduct,
                    productName: selected.productName,
                    unitsPerPackage
                }
            ]
        }));

        setSelectedProduct('');
        setUnitsPerPackage(1);
    };

    const handleProductRemove = (index: number) => {
        setFormData((prev) => ({
            ...prev,
            productsUsedFor: prev.productsUsedFor.filter((_, i) => i !== index)
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            const payload = {
                ...formData,
                productsUsedFor: formData.productsUsedFor.map(({ productId, unitsPerPackage }) => ({
                    productId,
                    unitsPerPackage
                }))
            };
            console.log(payload);
            await axios.post('http://localhost:3000/api/v1/packaging-materials', payload);
            toast({ title: "Saved!", description: "Packaging material added." });
            navigate('/');
        } catch (error) {
            toast({ title: "Failed", description: "Error saving data", variant: "destructive" });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Packaging Material Entry</h1>
                <Button variant="outline" onClick={() => navigate('/')}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="materialDetails" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-4">
                        {Object.keys(fieldGroups).map((tab) => (
                            <TabsTrigger key={tab} value={tab}>
                                {tab.replace(/([A-Z])/g, ' $1')}
                            </TabsTrigger>
                        ))}
                        <TabsTrigger value="productMapping">Product Mapping</TabsTrigger>
                    </TabsList>

                    {Object.entries(fieldGroups).map(([tabKey, fields]) => (
                        <TabsContent key={tabKey} value={tabKey}>
                            <Card>
                                <CardHeader>
                                    <CardTitle>{tabKey.replace(/([A-Z])/g, ' $1').trim()}</CardTitle>
                                </CardHeader>
                                <CardContent className="grid grid-cols-2 gap-4">
                                    {fields.map(({ label, key, type }) => (
                                        <div key={key}>
                                            <Label>{label}</Label>
                                            <Input
                                                type={type === 'boolean' ? 'checkbox' : type}
                                                value={type === 'boolean' ? undefined : (formData as any)[key]}
                                                checked={type === 'boolean' ? (formData as any)[key] : undefined}
                                                onChange={(e) => handleInputChange(e, key as keyof PackagingRawMaterialForm)}
                                            />
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        </TabsContent>
                    ))}

                    {/* Product Mapping Tab */}
                    <TabsContent value="productMapping">
                        <Card>
                            <CardHeader>
                                <CardTitle>Product Mapping</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Select Product</Label>
                                <select
                                    className="border rounded p-2 w-full"
                                    value={selectedProduct}
                                    onChange={(e) => setSelectedProduct(e.target.value)}
                                >
                                    <option value="">Choose a product</option>
                                    {products.map((product) => (
                                        <option key={product._id} value={product._id}>
                                            {product.productName}
                                        </option>
                                    ))}
                                </select>

                                <Label>Units Per Package</Label>
                                <Input
                                    type="number"
                                    value={unitsPerPackage}
                                    onChange={(e) => setUnitsPerPackage(Number(e.target.value))}
                                />

                                <Button type="button" onClick={handleProductAdd}>Add Product</Button>

                                {formData.productsUsedFor.length > 0 && (
                                    <div className="mt-4 p-4 border rounded-lg">
                                        <h2 className="font-semibold mb-2">Mapped Products</h2>
                                        {formData.productsUsedFor.map((item, index) => (
                                            <div key={index} className="flex justify-between items-center p-2 border rounded">
                                                <span>{item.productName} - {item.unitsPerPackage} units</span>
                                                <Button
                                                    size="icon"
                                                    variant="destructive"
                                                    onClick={() => handleProductRemove(index)}
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </TabsContent>
                </Tabs>

                <CardFooter className="flex justify-between mt-6">
                    <Button variant="outline" onClick={() => navigate('/')}>Cancel</Button>
                    <Button type="submit">
                        <Save className="mr-2 h-4 w-4" /> Save
                    </Button>
                </CardFooter>
            </form>
        </div>
    );
}
