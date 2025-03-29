import React, { useEffect, useState } from "react";
import axios from "axios";
import { Button } from '@/components/ui/button';
import { Input } from "@/components/ui/input";
import { Table, TableHead, TableRow, TableCell, TableBody } from "@/components/ui/table";
import { toast } from "react-toastify";

// Define Order Type
interface Order {
    _id: string;
    productId: { _id: string; productName: string } | null;
    customerId: { _id: string; customerName: string } | null;
    quantityOrdered: number;
    quantityDelivered: number;
    remainingQuantity: number;
    deliveryDate: string;  // ISO date format
    status: "In Progress" | "Completed";
    orderDate: string;  // ISO date format
    __v: number;
}

// Define Update Order Type
interface OrderUpdate {
    [orderId: string]: number;
}

const OrderUpdatePage: React.FC = () => {
    const [orders, setOrders] = useState<Order[]>([]);
    const [updatedOrders, setUpdatedOrders] = useState<OrderUpdate>({});

    // Fetch in-progress orders
    useEffect(() => {
        const fetchOrders = async () => {
            try {
                const response = await axios.get<{ orders: Order[] }>("http://localhost:3000/api/v1/orders/in-progress");
                console.log(response)
                setOrders(response.data.orders);
            } catch (error) {
                console.error("Error fetching orders:", error);
                toast.error("Failed to fetch orders");
            }
        };
        fetchOrders();
    }, []);

    // Handle quantity input change
    const handleQuantityChange = (orderId: string, quantity: string) => {
        setUpdatedOrders((prev) => ({
            ...prev,
            [orderId]: Number(quantity),
        }));
    };

    // Submit updated quantities
    const handleSubmit = async () => {
        try {
            const updates = Object.keys(updatedOrders).map((orderId) => ({
                id: orderId,
                quantityDelivered: updatedOrders[orderId],
            }));

            await axios.put("http://localhost:3000/api/v1/orders/bulk-deliver", { updates });

            toast.success("Orders updated successfully!");
            setUpdatedOrders({});
        } catch (error) {
            console.error("Error updating orders:", error);
            toast.error("Failed to update orders");
        }
    };

    return (
        <div className="p-6">
            <h2 className="text-2xl font-semibold mb-4">Daily Order Updates</h2>
            <Table>
                <TableHead>
                    <TableRow>
                        <TableCell>Order ID</TableCell>
                        <TableCell>Product</TableCell>
                        <TableCell>Customer</TableCell>
                        <TableCell>Quantity Ordered</TableCell>
                        <TableCell>Quantity Delivered</TableCell>
                        <TableCell>Remaining</TableCell>
                        <TableCell>Update Delivered</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {orders.map((order) => (
                        <TableRow key={order._id}>
                            <TableCell>{order._id}</TableCell>
                            <TableCell>{order.productId?.productName || "N/A"}</TableCell>
                            <TableCell>{order.customerId?.customerName || "N/A"}</TableCell>
                            <TableCell>{order.quantityOrdered}</TableCell>
                            <TableCell>{order.quantityDelivered}</TableCell>
                            <TableCell>{order.remainingQuantity}</TableCell>
                            <TableCell>
                                <Input
                                    type="number"
                                    min="0"
                                    max={order.remainingQuantity}
                                    value={updatedOrders[order._id] ?? ""}
                                    onChange={(e: { target: { value: string; }; }) => handleQuantityChange(order._id, e.target.value)}
                                />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            <Button onClick={handleSubmit} className="mt-4">Submit Updates</Button>
        </div>
    );
};

export default OrderUpdatePage;
