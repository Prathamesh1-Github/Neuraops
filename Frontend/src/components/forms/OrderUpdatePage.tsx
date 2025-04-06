import { useEffect, useState } from 'react';
import axios from 'axios';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Table,
    TableHead,
    TableRow,
    TableCell,
    TableBody,
} from '@/components/ui/table';
import {
    Card,
    CardHeader,
    CardContent,
    CardDescription,
} from '@/components/ui/card';
import { useToast } from "@/hooks/use-toast";
import { Loader2, Package2, Users, TrendingUp } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';

interface Order {
    _id: string;
    productId: { _id: string; productName: string } | null;
    customerId: { _id: string; customerName: string } | null;
    quantityOrdered: number;
    quantityDelivered: number;
    remainingQuantity: number;
    deliveryDate: string;
    status: 'In Progress' | 'Completed';
    orderDate: string;
    __v: number;
}

interface OrderUpdate {
    [orderId: string]: number;
}

interface StatCard {
    title: string;
    value: number;
    icon: React.ReactNode;
    description: string;
}

const OrderUpdatePage = () => {
    const [orders, setOrders] = useState<Order[]>([]);
    const [updatedOrders, setUpdatedOrders] = useState<OrderUpdate>({});
    const [loading, setLoading] = useState<boolean>(true);
    const [submitting, setSubmitting] = useState<boolean>(false);
    const { toast } = useToast();

    const stats: StatCard[] = [
        {
            title: 'Total Orders',
            value: orders.length,
            icon: <Package2 className="h-6 w-6 text-blue-500" />,
            description: 'Active orders in progress',
        },
        {
            title: 'Total Customers',
            value: new Set(orders.map((o) => o.customerId?._id)).size,
            icon: <Users className="h-6 w-6 text-green-500" />,
            description: 'Unique customers with orders',
        },
        {
            title: 'Delivery Progress',
            value:
                orders.reduce(
                    (acc, order) =>
                        acc + (order.quantityDelivered / order.quantityOrdered) * 100,
                    0
                ) / (orders.length || 1),
            icon: <TrendingUp className="h-6 w-6 text-purple-500" />,
            description: 'Average delivery completion',
        },
    ];

    useEffect(() => {
        const fetchOrders = async () => {
            try {
                const response = await axios.get<{ orders: Order[] }>(
                    'http://localhost:3000/api/v1/orders/in-progress'
                );
                setOrders(response.data.orders);
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: 'Error',
                    description: 'Failed to fetch orders',
                });
            } finally {
                setLoading(false);
            }
        };
        fetchOrders();
    }, [toast]);

    const handleQuantityChange = (orderId: string, quantity: string) => {
        const numQuantity = Number(quantity);
        const order = orders.find((o) => o._id === orderId);

        if (order && numQuantity <= order.remainingQuantity) {
            setUpdatedOrders((prev) => ({
                ...prev,
                [orderId]: numQuantity,
            }));
        }
    };

    const handleSubmit = async () => {
        setSubmitting(true);
        try {
            const updates = Object.keys(updatedOrders).map((orderId) => ({
                id: orderId,
                quantityDelivered: updatedOrders[orderId],
            }));

            await axios.put('http://localhost:3000/api/v1/orders/bulk-deliver', {
                updates,
            });

            toast({
                title: 'Success',
                description: 'Orders updated successfully!',
            });

            setUpdatedOrders({});
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: 'Failed to update orders',
            });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen w-screen  p-8">
            <div className="w-full space-y-8">

                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Order Management</h1>
                    <p className="text-muted-foreground mt-2">
                        Update and track order deliveries in real-time
                    </p>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                    <AnimatePresence>
                        {stats.map((stat, index) => (
                            <motion.div
                                key={stat.title}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: index * 0.1 }}
                            >
                                <Card>
                                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                        <CardDescription className="text-sm font-medium">
                                            {stat.title}
                                        </CardDescription>
                                        {stat.icon}
                                    </CardHeader>
                                    <CardContent>
                                        <div className="text-2xl font-bold">
                                            {stat.title.includes('Progress') ? `${stat.value.toFixed(1)}%` : stat.value}
                                        </div>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            {stat.description}
                                        </p>
                                        {stat.title.includes('Progress') && (
                                            <Progress
                                                value={stat.value}
                                                className="mt-2"
                                            />
                                        )}
                                    </CardContent>
                                </Card>
                            </motion.div>
                        ))}
                    </AnimatePresence>
                </div>

                <Card>
                    <CardHeader>
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="text-2xl font-semibold">Daily Order Updates</h2>
                                <CardDescription>
                                    Track and update delivery progress for active orders
                                </CardDescription>
                            </div>
                            <Button
                                onClick={handleSubmit}
                                disabled={submitting || Object.keys(updatedOrders).length === 0}
                            >
                                {submitting ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : null}
                                {submitting ? 'Updating...' : 'Submit Updates'}
                            </Button>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {loading ? (
                            <div className="flex justify-center py-10">
                                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                            </div>
                        ) : (
                            <ScrollArea className="h-[600px] rounded-md border">
                                <Table>
                                    <TableHead>
                                        <TableRow>
                                            <TableCell className="font-semibold">Order ID</TableCell>
                                            <TableCell className="font-semibold">Product</TableCell>
                                            <TableCell className="font-semibold">Customer</TableCell>
                                            <TableCell className="font-semibold">Progress</TableCell>
                                            <TableCell className="font-semibold">Update Delivery</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        <AnimatePresence>
                                            {orders.map((order, index) => (
                                                <motion.tr
                                                    key={order._id}
                                                    initial={{ opacity: 0, y: 20 }}
                                                    animate={{ opacity: 1, y: 0 }}
                                                    transition={{ delay: index * 0.05 }}
                                                    className="group"
                                                >
                                                    <TableCell className="font-medium">
                                                        <div className="flex flex-col">
                                                            <span className="text-sm">{order._id}</span>
                                                            <Badge
                                                                variant="outline"
                                                                className="w-fit mt-1"
                                                            >
                                                                {order.status}
                                                            </Badge>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-col">
                                                            <span>{order.productId?.productName || 'N/A'}</span>
                                                            <span className="text-sm text-muted-foreground">
                                                                Ordered: {order.quantityOrdered}
                                                            </span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        {order.customerId?.customerName || 'N/A'}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <div className="flex flex-col items-end gap-2">
                                                            <Progress
                                                                value={(order.quantityDelivered / order.quantityOrdered) * 100}
                                                                className="w-24"
                                                            />
                                                            <span className="text-sm text-muted-foreground">
                                                                {order.quantityDelivered} of {order.quantityOrdered}
                                                            </span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max={order.remainingQuantity}
                                                            value={updatedOrders[order._id] ?? ''}
                                                            onChange={(e) =>
                                                                handleQuantityChange(order._id, e.target.value)
                                                            }
                                                            className="w-24 ml-auto"
                                                            placeholder={`Max ${order.remainingQuantity}`}
                                                        />
                                                    </TableCell>
                                                </motion.tr>
                                            ))}
                                        </AnimatePresence>
                                    </TableBody>
                                </Table>
                            </ScrollArea>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
};

export default OrderUpdatePage;