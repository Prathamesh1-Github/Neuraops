import { useEffect, useState } from 'react';
import axios from 'axios';
import {
Card,
CardContent,
CardDescription,
CardHeader,
CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import {
ArrowUp,
ArrowDown,
Clock,
} from 'lucide-react';
import { SalesChart } from '../charts/SalesChart';

interface OrderStatusMetrics {
ordersByStatus: {
    _id: string;
    count: number;
    orders: any[];
}[];
metrics: {
    avgProcessingTime: string;
    percentageChange: string;
};
}

interface CustomerInsights {
activeCustomers: number;
avgOrderValue: number;
topCustomers: {
    customerName: string;
    totalOrders: number;
    totalQuantity: number;
}[];
}

interface SalesPipeline {
pipelineMetrics: {
    _id: string;
    count: number;
    totalQuantity: number;
}[];
totalPipelineValue: number;
}

export function SalesAndOrder() {
const [orderMetrics, setOrderMetrics] = useState<OrderStatusMetrics | null>(null);
const [customerInsights, setCustomerInsights] = useState<CustomerInsights | null>(null);
const [salesPipeline, setSalesPipeline] = useState<SalesPipeline | null>(null);
const [loading, setLoading] = useState(true);

useEffect(() => {
    const fetchDashboardData = async () => {
    try {
        const [metricsRes, insightsRes, pipelineRes] = await Promise.all([
        axios.get('http://localhost:3000/api/v1/orders/status-metrics'),
        axios.get('http://localhost:3000/api/v1/orders/customer-insights'),
        axios.get('http://localhost:3000/api/v1/orders/sales-pipeline')
        ]);

        setOrderMetrics(metricsRes.data);
        setCustomerInsights(insightsRes.data);
        setSalesPipeline(pipelineRes.data);
    } catch (error) {
        console.error('Error fetching dashboard data:', error);
    } finally {
        setLoading(false);
    }
    };

    fetchDashboardData();
}, []);

if (loading) {
    return <div>Loading...</div>;
}

const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    }).format(value);
};

return (
    <>
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card className="col-span-2">
            <CardHeader>
            <CardTitle>Sales Performance</CardTitle>
            <CardDescription>
                Order volume and revenue trends
            </CardDescription>
            </CardHeader>
            <CardContent className="h-[300px]">
            <SalesChart />
            </CardContent>
        </Card>
        <Card>
        <CardHeader>
            <CardTitle>Order Status</CardTitle>
            <CardDescription>Current order processing status</CardDescription>
        </CardHeader>
        <CardContent>
            <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
                <div>
                <div className="text-sm text-muted-foreground">New Orders</div>
                <div className="text-2xl font-bold">
                    {orderMetrics?.ordersByStatus.find(s => s._id === 'In Progress')?.count || 0}
                </div>
                <div className="flex items-center text-xs text-emerald-500">
                    <ArrowUp className="mr-1 h-3 w-3" />
                    {orderMetrics?.metrics.percentageChange}% vs. yesterday
                </div>
                </div>
                <div>
                <div className="text-sm text-muted-foreground">Processing</div>
                <div className="text-2xl font-bold">
                    {orderMetrics?.ordersByStatus.find(s => s._id === 'In Progress')?.count || 0}
                </div>
                <div className="flex items-center text-xs text-amber-500">
                    <Clock className="mr-1 h-3 w-3" />
                    Avg. {orderMetrics?.metrics.avgProcessingTime} days
                </div>
                </div>
            </div>
            <Separator />
            <div>
                <div className="mb-2 text-sm font-medium">Order Pipeline</div>
                <div className="space-y-2">
                {orderMetrics?.ordersByStatus.map((status, i) => {
                    const total = orderMetrics.ordersByStatus.reduce((acc, curr) => acc + curr.count, 0);
                    const percent = (status.count / total) * 100;
                    return (
                    <div key={i} className="grid grid-cols-3 gap-2">
                        <div className="text-sm">{status._id}</div>
                        <div className="text-sm">{status.count}</div>
                        <div className="flex items-center gap-2">
                        <Progress value={percent} className="h-2" />
                        <span className="text-xs">{percent.toFixed(1)}%</span>
                        </div>
                    </div>
                    );
                })}
                </div>
            </div>
            </div>
        </CardContent>
        </Card>

        <Card>
        <CardHeader>
            <CardTitle>Customer Insights</CardTitle>
            <CardDescription>Key customer metrics and analysis</CardDescription>
        </CardHeader>
        <CardContent>
            <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
                <div>
                <div className="text-sm text-muted-foreground">Active Customers</div>
                <div className="text-2xl font-bold">{customerInsights?.activeCustomers}</div>
                </div>
                <div>
                <div className="text-sm text-muted-foreground">Avg. Order Value</div>
                <div className="text-2xl font-bold">
                    {formatCurrency(customerInsights?.avgOrderValue || 0)}
                </div>
                </div>
            </div>
            <Separator />
            <div>
                <div className="mb-2 text-sm font-medium">Top Customers</div>
                <div className="space-y-2">
                {customerInsights?.topCustomers.map((customer, i) => (
                    <div key={i} className="flex items-center justify-between">
                    <div className="text-sm">{customer.customerName}</div>
                    <div className="flex items-center space-x-2">
                        <div className="text-sm font-medium">
                        {formatCurrency(customer.totalQuantity * 100)}
                        </div>
                    </div>
                    </div>
                ))}
                </div>
            </div>
            </div>
        </CardContent>
        </Card>

        <Card>
        <CardHeader>
            <CardTitle>Sales Pipeline</CardTitle>
            <CardDescription>Conversion metrics and opportunities</CardDescription>
        </CardHeader>
        <CardContent>
            <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div>
                <div className="text-sm text-muted-foreground">Pipeline Value</div>
                <div className="text-2xl font-bold">
                    {formatCurrency(salesPipeline?.totalPipelineValue || 0)}
                </div>
                </div>
            </div>
            <Separator />
            <div>
                <div className="mb-2 text-sm font-medium">Status Distribution</div>
                <div className="space-y-2">
                {salesPipeline?.pipelineMetrics.map((metric, i) => {
                    const value = metric.totalQuantity * 100;
                    return (
                    <div key={i} className="grid grid-cols-3 gap-2">
                        <div className="text-sm">{metric._id}</div>
                        <div className="text-sm">{metric.count}</div>
                        <div className="text-sm">{formatCurrency(value)}</div>
                    </div>
                    );
                })}
                </div>
            </div>
            </div>
        </CardContent>
        </Card>
    </div>
    </>
);
}