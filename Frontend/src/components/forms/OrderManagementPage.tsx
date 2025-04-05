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
import { ArrowLeft, Save, CheckCircle, Minus } from "lucide-react";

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
        orderDate: "",
        deliveryDate: "",
        status: "In Progress",
        sellingPrice: 0,
        deliveryCost: 0,
    });

    const [isDeliveryByUs, setIsDeliveryByUs] = useState<"Yes" | "No">("No");
    const [customers, setCustomers] = useState<any[]>([]);
    const [products, setProducts] = useState<any[]>([]);
    const [orders, setOrders] = useState<any[]>([]);

    useEffect(() => {
        async function fetchData() {
            try {
                const [customerRes, productRes, orderRes] = await Promise.all([
                    axios.get("http://localhost:3000/api/v1/businessCustomer"),
                    axios.get("http://localhost:3000/api/v1/product"),
                    axios.get("http://localhost:3000/api/v1/orders"),
                ]);
                setCustomers(customerRes.data.customers);
                setProducts(productRes.data.products);
                setOrders(orderRes.data.orders);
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
        console.log(formData)
    };

    const handleDeliveryResponsibilityChange = (value: "Yes" | "No") => {
        setIsDeliveryByUs(value);
        setFormData((prev) => ({
            ...prev,
            deliveryCost: value === "Yes" ? prev.deliveryCost : 0,
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        console.log(formData)
        try {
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

    const handleDeliverPartial = async (orderId: string, deliveredQty: number) => {
        try {
            await axios.put(`http://localhost:3000/api/v1/orders/deliver/${orderId}`, { quantityDelivered: deliveredQty });
            toast({ title: "Partial delivery updated", description: `Delivered ${deliveredQty} items.` });
            setOrders((prev) =>
                prev.map((order) =>
                    order._id === orderId
                        ? {
                            ...order,
                            quantityDelivered: order.quantityDelivered + deliveredQty,
                            remainingQuantity: order.remainingQuantity - deliveredQty,
                        }
                        : order
                )
            );
        } catch (error) {
            toast({ title: "Error updating delivery", description: "Please try again.", variant: "destructive" });
        }
    };

    const handleMarkCompleted = async (orderId: string) => {
        try {
            await axios.put(`http://localhost:3000/api/v1/orders/complete/${orderId}`);
            toast({ title: "Order Completed", description: "Order marked as completed." });
            setOrders((prev) =>
                prev.map((order) =>
                    order._id === orderId ? { ...order, status: "Completed" } : order
                )
            );
        } catch (error) {
            toast({ title: "Error completing order", description: "Please try again.", variant: "destructive" });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Order Management</h1>
                <Button variant="outline" onClick={() => navigate("/")}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Card>
                    <CardHeader>
                        <CardTitle>Create New Order</CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-4">
                        <div>
                            <Label>Select Customer</Label>
                            <Select onValueChange={(value) => setFormData((prev) => ({ ...prev, customerId: value }))}>
                                <SelectTrigger className="w-full">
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
                                <SelectTrigger className="w-full">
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
                            <Input type="number" value={formData.quantityOrdered} onChange={(e) => handleInputChange(e, "quantityOrdered")} />
                        </div>

                        <div>
                            <Label>Delivery Date</Label>
                            <Input type="date" value={formData.deliveryDate} onChange={(e) => handleInputChange(e, "deliveryDate")} />
                        </div>

                        <div>
                            <Label>Selling Price</Label>
                            <Input
                                type="number"
                                value={formData.sellingPrice}
                                onChange={(e) => handleInputChange(e, "sellingPrice")}
                            />
                        </div>

                        <div>
                            <Label>Is Delivery By Us?</Label>
                            <Select defaultValue="No" onValueChange={handleDeliveryResponsibilityChange}>
                                <SelectTrigger className="w-full">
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
                    <CardFooter className="flex justify-between">
                        <Button type="submit">
                            <Save className="mr-2 h-4 w-4" /> Save Order
                        </Button>
                    </CardFooter>
                </Card>
            </form>
        </div>
    );
}
