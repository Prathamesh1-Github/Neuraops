import { useState, useEffect, ChangeEvent, FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
    Card,
    CardContent,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, Trash2 } from "lucide-react";

interface BusinessCustomerForm {
    customerName: string;
    contactPerson: string;
    phoneNumber: string;
    email: string;
    companyAddress: string;
    gstNumber: string;
    fssaiNumber: string;
    cinNumber: string;
    preferredPaymentTerms: string;
    creditOfPayment: string;
    orderFrequency: string;
    productsOrdered: { productId: string; productName: string; averageQuantity: number }[];
}


export function BusinessCustomerInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();
    
    const [formData, setFormData] = useState<BusinessCustomerForm>({
        customerName: "",
        contactPerson: "",
        phoneNumber: "",
        email: "",
        companyAddress: "",
        gstNumber: "",
        fssaiNumber: "",
        cinNumber: "",
        preferredPaymentTerms: "",
        creditOfPayment: "",
        orderFrequency: "",
        productsOrdered: [],
    });


    const [products, setProducts] = useState<any[]>([]);
    const [selectedProduct, setSelectedProduct] = useState<string>("");
    const [productQuantity, setProductQuantity] = useState<number>(1);

    useEffect(() => {
        async function fetchData() {
            try {
                const productRes = await axios.get("http://localhost:3000/api/v1/product");
                setProducts(productRes.data.products);
            } catch (error) {
                toast({
                    title: "Error fetching data",
                    description: "Could not load products",
                    variant: "destructive",
                });
            }
        }
        fetchData();
    }, [toast]);

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof BusinessCustomerForm) => {
        const { value, type } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === "number" ? (value ? Number(value) : 0) : value,
        }));
    };

    const handleProductAdd = () => {
        if (!selectedProduct) return;
        const productDetails = products.find((p) => p.productId === selectedProduct);
        setFormData((prev) => ({
            ...prev,
            productsOrdered: [
                ...prev.productsOrdered,
                { productId: selectedProduct, productName: productDetails.productName, averageQuantity: productQuantity },
            ],
        }));
        setSelectedProduct("");
        setProductQuantity(1);
    };

    const handleProductRemove = (index: number) => {
        setFormData((prev) => ({
            ...prev,
            productsOrdered: prev.productsOrdered.filter((_, i) => i !== index),
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await axios.post("http://localhost:3000/api/v1/businessCustomer", formData);
            toast({
                title: "Business Customer saved successfully",
                description: "Customer data has been stored.",
            });
            navigate("/");
        } catch (error) {
            toast({
                title: "Error saving customer",
                description: "Please try again.",
                variant: "destructive",
            });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Business Customer Entry</h1>
                <Button variant="outline" onClick={() => navigate("/")}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="customerDetails" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-3">
                        <TabsTrigger value="customerDetails">Customer Details</TabsTrigger>
                        <TabsTrigger value="orderPreferences">Order Preferences</TabsTrigger>
                    </TabsList>

                    {/* Customer Details */}
                    <TabsContent value="customerDetails">
                        <Card>
                            <CardHeader>
                                <CardTitle>Customer Information</CardTitle>
                            </CardHeader>
                            <CardContent className="grid grid-cols-2 gap-4">
                                <div>
                                    <Label>Customer Name</Label>
                                    <Input type="text" value={formData.customerName} onChange={(e) => handleInputChange(e, "customerName")} />
                                </div>
                                <div>
                                    <Label>Contact Person</Label>
                                    <Input type="text" value={formData.contactPerson} onChange={(e) => handleInputChange(e, "contactPerson")} />
                                </div>
                                <div>
                                    <Label>Phone Number</Label>
                                    <Input type="text" value={formData.phoneNumber} onChange={(e) => handleInputChange(e, "phoneNumber")} />
                                </div>
                                <div>
                                    <Label>Email</Label>
                                    <Input type="email" value={formData.email} onChange={(e) => handleInputChange(e, "email")} />
                                </div>
                                <div>
                                    <Label>Company Address</Label>
                                    <Input type="text" value={formData.companyAddress} onChange={(e) => handleInputChange(e, "companyAddress")} />
                                </div>
                                <div>
                                    <Label>GST Number</Label>
                                    <Input type="text" value={formData.gstNumber} onChange={(e) => handleInputChange(e, "gstNumber")} />
                                </div>
                                <div>
                                    <Label>FSSAI Number</Label>
                                    <Input type="text" value={formData.fssaiNumber} onChange={(e) => handleInputChange(e, "fssaiNumber")} />
                                </div>
                                <div>
                                    <Label>CIN Number</Label>
                                    <Input type="text" value={formData.cinNumber} onChange={(e) => handleInputChange(e, "cinNumber")} />
                                </div>
                                <div>
                                    <Label>Credit of Payment</Label>
                                    <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, creditOfPayment: value }))}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Select credit terms" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="In Advance">In Advance</SelectItem>
                                            <SelectItem value="Within 30 Days">Within 30 Days</SelectItem>
                                            <SelectItem value="Within 60 Days">Within 60 Days</SelectItem>
                                            <SelectItem value="Custom">Custom</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <Label>Preferred Payment Terms</Label>
                                    <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, preferredPaymentTerms: value }))}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Select payment terms" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="Net 30">Net 30</SelectItem>
                                            <SelectItem value="Net 60">Net 60</SelectItem>
                                            <SelectItem value="Advance Payment">Advance Payment</SelectItem>
                                            <SelectItem value="COD">Cash on Delivery</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <Label>Order Frequency</Label>
                                    <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, orderFrequency: value }))}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Select frequency" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="Daily">Daily</SelectItem>
                                            <SelectItem value="Weekly">Weekly</SelectItem>
                                            <SelectItem value="Monthly">Monthly</SelectItem>
                                            <SelectItem value="Quarterly">Quarterly</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    {/* Order Preferences */}
                    <TabsContent value="orderPreferences">
                        <Card>
                            <CardHeader>
                                <CardTitle>Order Preferences</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Select Product</Label>
                                <Select onValueChange={setSelectedProduct}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a product" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {products.map((product) => (
                                            <SelectItem key={product.productId} value={product.productId}>
                                                {product.productName}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>

                                <Label>Average Order Quantity</Label>
                                <Input type="number" value={productQuantity} onChange={(e) => setProductQuantity(Number(e.target.value))} />
                                <Button type="button" onClick={handleProductAdd}>Add Product</Button>

                                {formData.productsOrdered.length > 0 && (
                                    <div className="mt-4 p-4 border rounded-lg">
                                        <h2 className="font-semibold mb-2">Selected Products</h2>
                                        {formData.productsOrdered.map((product, index) => (
                                            <div key={index} className="flex justify-between items-center p-2 border rounded">
                                                <span>{product.productName} - {product.averageQuantity} units</span>
                                                <Button size="icon" variant="destructive" onClick={() => handleProductRemove(index)}>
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
                    <Button type="submit"><Save className="mr-2 h-4 w-4" /> Save Customer</Button>
                </CardFooter>
            </form>
        </div>
    );
}
