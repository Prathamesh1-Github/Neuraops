import { useEffect, useState } from 'react';
import axios from 'axios';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Card,
  CardHeader,
  CardContent,
  CardDescription,
} from '@/components/ui/card';
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { 
  Loader2, 
  Users, 
  Clock, 
  TrendingUp,
  CheckCircle2,
  Package,
  CalendarCheck
} from 'lucide-react';

interface Order {
  _id: string;
  productId: { _id: string; productName: string } | null;
  customerId: { _id: string; customerName: string } | null;
  quantityOrdered: number;
  quantityDelivered: number;
  deliveryDate: string;
  orderCompletionDate?: string; // 👈 add this
  status: 'In Progress' | 'Completed';
  orderDate: string;
  __v: number;
}


interface StatCard {
  title: string;
  value: number | string;
  icon: React.ReactNode;
  description: string;
  trend?: {
    value: string;
    positive: boolean;
  };
}

const CompletedOrdersPage = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const { toast } = useToast();

  const calculateAverageDeliveryTime = () => {
    const completed = orders.filter(order => order.status === 'Completed' && order.orderCompletionDate);
    if (completed.length === 0) return 0;
  
    const deliveryTimes = completed.map(order => {
      const orderDate = new Date(order.orderDate);
      const completionDate = new Date(order.orderCompletionDate!);
      return completionDate.getTime() - orderDate.getTime();
    });
  
    const averageMs = deliveryTimes.reduce((acc, time) => acc + time, 0) / completed.length;
    return Math.round(averageMs / (1000 * 60 * 60 * 24));
  };


  const calculateOnTimeDeliveryRate = () => {
    const completed = orders.filter(order => order.status === 'Completed' && order.orderCompletionDate);
    if (completed.length === 0) return '0.0%';
  
    const onTime = completed.filter(order => 
      new Date(order.orderCompletionDate!) <= new Date(order.deliveryDate)
    );
  
    return `${((onTime.length / completed.length) * 100).toFixed(1)}%`;
  };
  
  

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

  // const stats: StatCard[] = [
  //   {
  //     title: 'Completed Orders',
  //     value: orders.length,
  //     icon: <CheckCircle2 className="w-6 h-6 text-emerald-500" />,
  //     description: 'Total completed orders',
  //     trend: {
  //       value: '+12.5%',
  //       positive: true
  //     }
  //   },
  //   {
  //     title: 'Unique Customers',
  //     value: new Set(orders.map(order => order.customerId?._id)).size,
  //     icon: <Users className="w-6 h-6 text-blue-500" />,
  //     description: 'Active customers served',
  //     trend: {
  //       value: '+5.2%',
  //       positive: true
  //     }
  //   },
  //   {
  //     title: 'Avg. Delivery Time',
  //     value: `${calculateAverageDeliveryTime()} days`,
  //     icon: <Clock className="w-6 h-6 text-amber-500" />,
  //     description: 'Order to delivery',
  //     trend: {
  //       value: '-8.3%',
  //       positive: true
  //     }
  //   },
  //   {
  //     title: 'Success Rate',
  //     value: `${((orders.filter(order => order.status === 'Completed').length / orders.length) * 100).toFixed(1)}%`,
  //     icon: <TrendingUp className="w-6 h-6 text-indigo-500" />,
  //     description: 'On-time delivery rate',
  //     trend: {
  //       value: '+3.7%',
  //       positive: true
  //     }
  //   }
  // ];

  const stats: StatCard[] = [
    {
      title: 'Completed Orders',
      value: orders.length,
      icon: <CheckCircle2 className="w-6 h-6 text-emerald-500" />,
      description: 'Total completed orders',
      trend: {
        value: '+12.5%',
        positive: true
      }
    },
    {
      title: 'Unique Customers',
      value: new Set(orders.map(order => order.customerId?._id)).size,
      icon: <Users className="w-6 h-6 text-blue-500" />,
      description: 'Active customers served',
      trend: {
        value: '+5.2%',
        positive: true
      }
    },
    {
      title: 'Avg. Delivery Time',
      value: `${calculateAverageDeliveryTime()} days`,
      icon: <Clock className="w-6 h-6 text-amber-500" />,
      description: 'Order to completion',
      trend: {
        value: '-8.3%',
        positive: true
      }
    },
    {
      title: 'On-Time Delivery Rate',
      value: calculateOnTimeDeliveryRate(),
      icon: <TrendingUp className="w-6 h-6 text-indigo-500" />,
      description: 'Completed before deadline',
      trend: {
        value: '+3.7%',
        positive: true
      }
    }
  ];
  

  return (
    <div className="p-6 w-screen mx-auto space-y-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Completed Orders</h1>
          <p className="text-muted-foreground">Track and manage your completed order history</p>
        </div>
        <Badge variant="outline" className="px-4 py-2">
          <CalendarCheck className="w-4 h-4 mr-2" />
          {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </Badge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, index) => (
          <Card key={index} className="relative overflow-hidden">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-lg bg-background/10">
                  {stat.icon}
                </div>
                {stat.trend && (
                  <Badge variant={stat.trend.positive ? 'default' : 'destructive'} className="px-2 py-1">
                    {stat.trend.value}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-1">
                <h2 className="text-3xl font-bold">{stat.value}</h2>
                <p className="text-sm text-muted-foreground">{stat.description}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <ScrollArea className="h-[600px] rounded-lg border bg-card">
        {loading ? (
          <div className="flex justify-center items-center h-full">
            <Loader2 className="animate-spin text-primary h-8 w-8" />
          </div>
        ) : (
          <AnimatePresence>
            <div className="p-4 space-y-4">
              {orders.map((order, index) => (
                <motion.div
                  key={order._id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 20 }}
                  transition={{ delay: index * 0.05 }}
                >
                  <Card className="overflow-hidden hover:shadow-lg transition-shadow duration-200">
                    <CardContent className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center space-x-4">
                          <div className="p-2 rounded-full bg-primary/10">
                            <Package className="w-5 h-5 text-primary" />
                          </div>
                          <div>
                            <h3 className="font-semibold text-lg">{order.productId?.productName}</h3>
                            <p className="text-sm text-muted-foreground">{order.customerId?.customerName}</p>
                          </div>
                        </div>
                        <Badge variant="outline" className={order.status === 'Completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : ''}>
                          {order.status}
                        </Badge>
                      </div>
                      
                      <div className="space-y-4">
                        <div className="flex justify-between text-sm">
                          <div className="flex justify-between text-sm gap-x-10">
                            <div className="space-y-1">
                              <p className="text-muted-foreground">Order Date</p>
                              <p className="font-medium">{new Date(order.orderDate).toLocaleDateString()}</p>
                            </div>
                            <div className="space-y-1">
                              <p className="text-muted-foreground">Delivery Date</p>
                              <p className="font-medium">{new Date(order.deliveryDate).toLocaleDateString()}</p>
                            </div>
                            <div className="space-y-1">
                              <p className="text-muted-foreground">Completion Date</p>
                              <p className="font-medium">{order.orderCompletionDate ? new Date(order.orderCompletionDate).toLocaleDateString() : '-'}</p>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <p className="text-muted-foreground">Quantity</p>
                            <p className="font-medium">{order.quantityDelivered}/{order.quantityOrdered}</p>
                          </div>
                        </div>
                        
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span>Delivery Progress</span>
                            <span className="font-medium">{Math.round((order.quantityDelivered / order.quantityOrdered) * 100)}%</span>
                          </div>
                          <Progress value={(order.quantityDelivered / order.quantityOrdered) * 100} className="h-2" />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))}
            </div>
          </AnimatePresence>
        )}
      </ScrollArea>
    </div>
  );
};

export default CompletedOrdersPage;
