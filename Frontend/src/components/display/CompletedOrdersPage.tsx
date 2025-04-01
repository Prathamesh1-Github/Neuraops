import { useEffect, useState } from 'react';
import axios from 'axios';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Card,
  CardHeader,
  CardContent,
  CardDescription,
} from '@/components/ui/card';
import {
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
} from '@/components/ui/table';
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { 
  Loader2, 
  PackageCheck, 
  Users, 
  Clock, 
  TrendingUp,
  Calendar,
  CheckCircle2
} from 'lucide-react';

interface Order {
  _id: string;
  productId: { _id: string; productName: string } | null;
  customerId: { _id: string; customerName: string } | null;
  quantityOrdered: number;
  quantityDelivered: number;
  deliveryDate: string;
  status: 'In Progress' | 'Completed';
  orderDate: string;
  __v: number;
}

interface StatCard {
  title: string;
  value: number | string;
  icon: React.ReactNode;
  description: string;
}

const CompletedOrdersPage = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const { toast } = useToast();

  // Function to calculate average delivery time
  const calculateAverageDeliveryTime = () => {
    if (orders.length === 0) return 0;
    
    const deliveryTimes = orders.map(order => {
      const orderDate = new Date(order.orderDate);
      const deliveryDate = new Date(order.deliveryDate);
      return deliveryDate.getTime() - orderDate.getTime();
    });
    
    const averageMs = deliveryTimes.reduce((acc, time) => acc + time, 0) / orders.length;
    return Math.round(averageMs / (1000 * 60 * 60 * 24)); // Returns in days
  };

  // Function to fetch completed orders
  const fetchCompletedOrders = async () => {
    try {
      const response = await axios.get('http://localhost:3000/api/v1/orders/completed');
      setOrders(response.data.orders);
    } catch (error) {
      console.error('Error fetching completed orders:', error);
      toast({ description: 'Failed to fetch completed orders.', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCompletedOrders();
  }, []);

  // Statistics Cards Data
  const stats: StatCard[] = [
    {
      title: 'Completed Orders',
      value: orders.length,
      icon: <CheckCircle2 />,
      description: 'Total number of orders that are marked as completed.',
    },
    {
      title: 'Unique Customers Served',
      value: new Set(orders.map(order => order.customerId?._id)).size,
      icon: <Users />,
      description: 'Number of unique customers who have received completed orders.',
    },
    {
      title: 'Average Delivery Time (Days)',
      value: calculateAverageDeliveryTime(),
      icon: <Clock />,
      description: 'Average time taken from order placement to delivery in days.',
    },
    {
      title: 'Delivery Success Rate',
      value: `${((orders.filter(order => order.status === 'Completed').length / orders.length) * 100).toFixed(2)}%`,
      icon: <TrendingUp />,
      description: 'Percentage of orders successfully delivered on time.',
    }
  ];

  return (
    <div className="space-y-6">
      {/* Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, index) => (
          <Card key={index} className="p-6 shadow-md rounded-lg">
            <CardHeader className="flex items-center gap-4">
              <div className="text-xl">{stat.icon}</div>
              <div className="flex flex-col">
                <h3 className="text-lg font-semibold">{stat.title}</h3>
                <CardDescription className="text-sm text-gray-500">{stat.description}</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col justify-center items-center">
              <span className="text-2xl font-semibold">{stat.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Orders Table with Infinite Scroll */}
      <ScrollArea className="h-[600px] space-y-4">
        {loading ? (
          <div className="flex justify-center items-center">
            <Loader2 className="animate-spin text-gray-600 h-8 w-8" />
          </div>
        ) : (
          <AnimatePresence>
            {orders.map((order, index) => (
              <motion.div
                key={order._id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 20 }}
                transition={{ delay: index * 0.05 }}
              >
                <Card className="p-4 mb-4 shadow-md rounded-lg hover:shadow-lg">
                  <CardHeader className="flex-row items-center justify-between">
                    <h4 className="text-lg font-semibold">{order.productId?.productName}</h4>
                    <Badge variant="outline" className="text-green-600 border-green-600">
                      {order.status}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <p className="text-sm text-gray-600">Customer: {order.customerId?.customerName}</p>
                    <div className="flex justify-between">
                      <span className="text-sm text-gray-500">Order Date: {new Date(order.orderDate).toLocaleDateString()}</span>
                      <span className="text-sm text-gray-500">Delivery Date: {new Date(order.deliveryDate).toLocaleDateString()}</span>
                    </div>
                    <Progress value={(order.quantityDelivered / order.quantityOrdered) * 100} className="w-full mt-2" />
                    <div className="flex justify-between text-sm text-gray-500">
                      <span>{order.quantityDelivered} of {order.quantityOrdered} delivered</span>
                      <span>{order.status === 'Completed' ? 'Completed' : 'In Progress'}</span>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </ScrollArea>
    </div>
  );
};

export default CompletedOrdersPage;
