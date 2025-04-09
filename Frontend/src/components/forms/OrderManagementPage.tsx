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
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, CheckCircle, Minus, IndianRupee, CreditCard } from "lucide-react";

interface OrderForm {
    customerId: string;
    productId: string;
    quantityOrdered: number;
    quantityDelivered: number;
    remainingQuantity: number;
    orderDate: string;
    deliveryDate: string;
    status: "In Progress" | "Completed";
    sellingPrice: number;
    deliveryCost: number;
    paymentTerms: {
        creditPeriod: number;
        advanceRequired: boolean;
        advancePercentage: number;
    };
    advancePayment?: {
        amount: number;
        date: string;
        transactionId: string;
        mode: 'UPI' | 'NEFT' | 'RTGS' | 'Cash' | 'Cheque';
    };
}

export function OrderManagementPage() {
    const navigate = useNavigate();
    const { toast } = useToast();
    
    const [formData, setFormData] = useState<OrderForm>({
        customerId: "",
        productId: "",
        quantityOrdered: 0,
        quantityDelivered: 0,
        remainingQuantity: 0,
        orderDate: new Date().toISOString().split('T')[0],
        deliveryDate: "",
        status: "In Progress",
        sellingPrice: 0,
        deliveryCost: 0,
        paymentTerms: {
            creditPeriod: 0,
            advanceRequired: false,
            advancePercentage: 0
        }
    });

    const [isDeliveryByUs, setIsDeliveryByUs] = useState<"Yes" | "No">("No");
    const [customers, setCustomers] = useState<any[]>([]);
    const [products, setProducts] = useState<any[]>([]);
    const [showAdvancePayment, setShowAdvancePayment] = useState(false);

    useEffect(() => {
        async function fetchData() {
            try {
                const [customerRes, productRes] = await Promise.all([
                    axios.get("http://localhost:3000/api/v1/businessCustomer"),
                    axios.get("http://localhost:3000/api/v1/product"),
                ]);
                setCustomers(customerRes.data.customers);
                setProducts(productRes.data.products);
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

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof OrderForm) => {
        const { value, type } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === "number" ? (value ? Number(value) : 0) : value,
            remainingQuantity: key === "quantityOrdered" ? Number(value) : prev.remainingQuantity,
        }));
    };

    const handlePaymentTermsChange = (field: keyof typeof formData.paymentTerms, value: number | boolean) => {
        setFormData(prev => ({
            ...prev,
            paymentTerms: {
                ...prev.paymentTerms,
                [field]: value
            }
        }));

        if (field === 'advanceRequired') {
            setShowAdvancePayment(value as boolean);
        }
    };

    const handleAdvancePaymentChange = (field: keyof NonNullable<OrderForm['advancePayment']>, value: string) => {
        setFormData(prev => ({
            ...prev,
            advancePayment: {
                ...prev.advancePayment,
                [field]: field === 'amount' ? Number(value) : value
            }
        }));
    };

    const calculateTotalValue = () => {
        return formData.quantityOrdered * formData.sellingPrice + formData.deliveryCost;
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            // Calculate advance payment if required
            if (formData.paymentTerms.advanceRequired && formData.paymentTerms.advancePercentage > 0) {
                const totalValue = calculateTotalValue();
                const advanceAmount = (totalValue * formData.paymentTerms.advancePercentage) / 100;
                formData.advancePayment = {
                    ...formData.advancePayment!,
                    amount: advanceAmount,
                    date: new Date().toISOString()
                };
            }

            await axios.post("http://localhost:3000/api/v1/orders", formData);
            toast({ title: "Order saved successfully", description: "New order has been recorded." });
            navigate("/");
        } catch (error) {
            toast({
                title: "Error saving order",
                description: "Please try again.",
                variant: "destructive",
            });
        }
    };

    return (
        <div className="space-y-6 w-screen p-6">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Order Management</h1>
                <Button variant="outline" onClick={() => navigate("/")}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>

            <form onSubmit={handleSubmit}>
                <div className="space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>Basic Order Details</CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2 gap-4">
                            <div>
                                <Label>Select Customer</Label>
                                <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, customerId: value }))}>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Choose a customer" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {customers.map((customer) => (
                                            <SelectItem key={customer._id} value={customer._id}>
                                                {customer.customerName}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div>
                                <Label>Select Product</Label>
                                <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, productId: value }))}>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Choose a product" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {products.map((product) => (
                                            <SelectItem key={product._id} value={product._id}>
                                                {product.productName}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div>
                                <Label>Quantity Ordered</Label>
                                <Input 
                                    type="number" 
                                    value={formData.quantityOrdered} 
                                    onChange={(e) => handleInputChange(e, "quantityOrdered")} 
                                />
                            </div>

                            <div>
                                <Label>Delivery Date</Label>
                                <Input 
                                    type="date" 
                                    value={formData.deliveryDate} 
                                    onChange={(e) => handleInputChange(e, "deliveryDate")} 
                                />
                            </div>

                            <div>
                                <Label>Selling Price (per unit)</Label>
                                <Input
                                    type="number"
                                    value={formData.sellingPrice}
                                    onChange={(e) => handleInputChange(e, "sellingPrice")}
                                />
                            </div>

                            <div>
                                <Label>Total Value</Label>
                                <div className="flex items-center space-x-2 h-10 px-3 border rounded-md bg-muted">
                                    <IndianRupee className="h-4 w-4 text-muted-foreground" />
                                    <span>{calculateTotalValue().toLocaleString()}</span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Payment Terms</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="flex items-center justify-between">
                                <Label>Advance Payment Required</Label>
                                <Switch
                                    checked={formData.paymentTerms.advanceRequired}
                                    onCheckedChange={(checked) => handlePaymentTermsChange('advanceRequired', checked)}
                                />
                            </div>

                            {formData.paymentTerms.advanceRequired && (
                                <div className="space-y-4">
                                    <div>
                                        <Label>Advance Percentage</Label>
                                        <Input
                                            type="number"
                                            value={formData.paymentTerms.advancePercentage}
                                            onChange={(e) => handlePaymentTermsChange('advancePercentage', Number(e.target.value))}
                                            min="0"
                                            max="100"
                                        />
                                    </div>

                                    <div>
                                        <Label>Payment Mode</Label>
                                        <Select onValueChange={(value) => handleAdvancePaymentChange('mode', value)}>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select payment mode" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="UPI">UPI</SelectItem>
                                                <SelectItem value="NEFT">NEFT</SelectItem>
                                                <SelectItem value="RTGS">RTGS</SelectItem>
                                                <SelectItem value="Cash">Cash</SelectItem>
                                                <SelectItem value="Cheque">Cheque</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    <div>
                                        <Label>Transaction ID</Label>
                                        <Input
                                            type="text"
                                            onChange={(e) => handleAdvancePaymentChange('transactionId', e.target.value)}
                                        />
                                    </div>
                                </div>
                            )}

                            <div>
                                <Label>Credit Period (Days)</Label>
                                <Input
                                    type="number"
                                    value={formData.paymentTerms.creditPeriod}
                                    onChange={(e) => handlePaymentTermsChange('creditPeriod', Number(e.target.value))}
                                    min="0"
                                />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Delivery Details</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div>
                                <Label>Is Delivery By Us?</Label>
                                <Select defaultValue="No" onValueChange={setIsDeliveryByUs}>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Select an option" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="Yes">Yes</SelectItem>
                                        <SelectItem value="No">No</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            {isDeliveryByUs === "Yes" && (
                                <div>
                                    <Label>Delivery Cost</Label>
                                    <Input
                                        type="number"
                                        value={formData.deliveryCost}
                                        onChange={(e) => handleInputChange(e, "deliveryCost")}
                                    />
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <div className="flex justify-end">
                        <Button type="submit" className="w-full md:w-auto">
                            <Save className="mr-2 h-4 w-4" /> Create Order
                        </Button>
                    </div>
                </div>
            </form>
        </div>
    );
}