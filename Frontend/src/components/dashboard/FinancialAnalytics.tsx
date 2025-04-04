import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Progress } from '../ui/progress';
import { Separator } from '../ui/separator';
import { Badge } from '../ui/badge';
import { ArrowUp, ArrowDown, CheckCircle2 } from 'lucide-react';
import { calculateFinanceMetrics } from '../../lib/calculateMetrics';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';

interface FinanceData {
  rawMaterialCost: number;
  laborCost: number;
  overheadCosts: number;
  packagingCost: number;
  shippingLogisticsCost: number;
  utilityCost: number;
  machineMaintenanceCost: number;
  machineDepreciationCost: number;
  marketingAdvertisingExpense: number;
  totalProductionVolume: number;
  totalFixedCost: number;
  totalVariableCost: number;
  breakevenPoint: number;
  variableCostPerUnit: number;
  sellingPricePerUnit: number;
  currentProductionVolume: number;
  totalRawMaterialCost: number;
  finishedGoodsInventoryValue: number;
  leadTimeForMaterialProcurement: number;
  averageMonthlySalesVolume: number;
  warehousingStorageCost: number;
  costOfGoodsSold: number;
  averageInventoryValue: number;
  monthlyInflow: number;
  previousMonthInflow: number;
  monthlyOutflow: number;
  previousMonthOutflow: number;
  upcomingPayments: { name: string; amount: number; dueInDays: number }[];
  costReductionSuggestions: { area: string; description: string; savingPerUnit: number; impact: string }[];
}

export function FinancialAnalytics() {
  const [financeData, setFinanceData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [timeframe, setTimeframe] = useState('monthly');

  useEffect(() => {
    fetchFinanceData();
  }, []);

  const fetchFinanceData = async () => {
    try {
      const response = await fetch('http://localhost:3000/api/v1/finance');
      const data = await response.json();
      setFinanceData(data.Finances[0]); // Get the latest record
      setLoading(false);
    } catch (error) {
      console.error('Error fetching finance data:', error);
      setLoading(false);
    }
  };

  if (loading || !financeData) {
    return <div>Loading...</div>;
  }

  const metrics = calculateFinanceMetrics(financeData);
  const costBreakdown = [
    { 
      category: "Raw Materials", 
      cost: (financeData.rawMaterialCost / financeData.totalProductionVolume).toFixed(2),
      percent: (financeData.rawMaterialCost / financeData.totalVariableCost * 100).toFixed(1)
    },
    { 
      category: "Labor", 
      cost: (financeData.laborCost / financeData.totalProductionVolume).toFixed(2),
      percent: (financeData.laborCost / financeData.totalVariableCost * 100).toFixed(1)
    },
    { 
      category: "Overhead", 
      cost: (financeData.overheadCosts / financeData.totalProductionVolume).toFixed(2),
      percent: (financeData.overheadCosts / financeData.totalVariableCost * 100).toFixed(1)
    },
    { 
      category: "Packaging", 
      cost: (financeData.packagingCost / financeData.totalProductionVolume).toFixed(2),
      percent: (financeData.packagingCost / financeData.totalVariableCost * 100).toFixed(1)
    },
    { 
      category: "Shipping", 
      cost: (financeData.shippingLogisticsCost / financeData.totalProductionVolume).toFixed(2),
      percent: (financeData.shippingLogisticsCost / financeData.totalVariableCost * 100).toFixed(1)
    }
  ];

  const inflowChange = ((financeData.monthlyInflow - financeData.previousMonthInflow) / financeData.previousMonthInflow * 100).toFixed(1);
  const outflowChange = ((financeData.monthlyOutflow - financeData.previousMonthOutflow) / financeData.previousMonthOutflow * 100).toFixed(1);

  // Generate dynamic chart data based on the finance metrics
  const generateChartData = () => {
    const monthlyData = [
      { month: 'Current', costs: financeData.totalVariableCost, revenue: financeData.monthlyInflow, profit: financeData.monthlyInflow - financeData.monthlyOutflow },
      { month: 'Previous', costs: financeData.totalVariableCost * 0.95, revenue: financeData.previousMonthInflow, profit: financeData.previousMonthInflow - financeData.previousMonthOutflow },
    ];

    const quarterlyData = monthlyData.map(item => ({
      quarter: item.month,
      costs: item.costs * 3,
      revenue: item.revenue * 3,
      profit: item.profit * 3
    }));

    const yearlyData = monthlyData.map(item => ({
      year: item.month,
      costs: item.costs * 12,
      revenue: item.revenue * 12,
      profit: item.profit * 12
    }));

    return {
      monthly: monthlyData,
      quarterly: quarterlyData,
      yearly: yearlyData
    };
  };

  const chartData = generateChartData();
  const data = chartData[timeframe as keyof typeof chartData];
  const xAxisKey = timeframe === 'monthly' ? 'month' : 
                   timeframe === 'quarterly' ? 'quarter' : 'year';

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card className="col-span-2">
          <CardHeader>
            <CardTitle>Financial Performance</CardTitle>
            <CardDescription>Cost and revenue metrics over time</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-sm text-muted-foreground">Gross Profit Margin</div>
                <div className="text-2xl font-bold">{metrics.grossProfitMargin.toFixed(1)}%</div>
                <Progress value={metrics.grossProfitMargin} className="mt-2" />
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Net Profit Margin</div>
                <div className="text-2xl font-bold">{metrics.netProfitMargin.toFixed(1)}%</div>
                <Progress value={metrics.netProfitMargin} className="mt-2" />
              </div>
            </div>

            {/* Dynamic Financial Chart */}
            <div className="mt-6">
              <Tabs defaultValue="monthly" onValueChange={setTimeframe} className="w-full">
                <div className="flex items-center justify-between">
                  <TabsList>
                    <TabsTrigger value="monthly">Monthly</TabsTrigger>
                    <TabsTrigger value="quarterly">Quarterly</TabsTrigger>
                    <TabsTrigger value="yearly">Yearly</TabsTrigger>
                  </TabsList>
                </div>
                
                <TabsContent value={timeframe} className="mt-2">
                  <ResponsiveContainer width="100%" height={250}>
                    <LineChart
                      data={data}
                      margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                      <XAxis 
                        dataKey={xAxisKey}
                        tick={{ fontSize: 12 }} 
                        tickLine={false}
                        axisLine={false}
                        className="text-muted-foreground"
                      />
                      <YAxis 
                        tick={{ fontSize: 12 }} 
                        tickLine={false}
                        axisLine={false}
                        className="text-muted-foreground"
                        tickFormatter={(value) => `$${value / 1000}k`}
                      />
                      <Tooltip 
                        contentStyle={{ 
                          backgroundColor: 'hsl(var(--popover))',
                          borderColor: 'hsl(var(--border))',
                          borderRadius: 'var(--radius)',
                          fontSize: '12px',
                          color: 'hsl(var(--popover-foreground))'
                        }}
                        formatter={(value) => [formatCurrency(value as number), '']}
                      />
                      <Legend />
                      <Line 
                        type="monotone" 
                        dataKey="revenue" 
                        stroke="hsl(var(--chart-1))" 
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        activeDot={{ r: 5 }}
                        name="Revenue"
                      />
                      <Line 
                        type="monotone" 
                        dataKey="costs" 
                        stroke="hsl(var(--chart-3))" 
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        activeDot={{ r: 5 }}
                        name="Costs"
                      />
                      <Line 
                        type="monotone" 
                        dataKey="profit" 
                        stroke="hsl(var(--chart-2))" 
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        activeDot={{ r: 5 }}
                        name="Profit"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </TabsContent>
              </Tabs>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cost Breakdown</CardTitle>
            <CardDescription>Manufacturing cost analysis</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {costBreakdown.map((cost, i) => (
                <div key={i}>
                  <div className="flex items-center justify-between">
                    <div className="font-medium">{cost.category}</div>
                    <div className="text-sm font-medium">${cost.cost}</div>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-sm">
                    <Progress value={parseFloat(cost.percent)} className="h-2 flex-1" />
                    <span className="ml-2 text-xs text-muted-foreground">{cost.percent}%</span>
                  </div>
                  {i < costBreakdown.length - 1 && <Separator className="my-2" />}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Break-even Analysis</CardTitle>
            <CardDescription>Production volume vs. profitability</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-sm text-muted-foreground">Break-even Point</div>
                  <div className="text-2xl font-bold">{Math.round(metrics.breakEvenVolume).toLocaleString()}</div>
                  <div className="text-xs text-muted-foreground">units/month</div>
                </div>
                <div>
                  <div className="text-sm text-muted-foreground">Current Production</div>
                  <div className="text-2xl font-bold">{financeData.currentProductionVolume.toLocaleString()}</div>
                  <div className="text-xs text-muted-foreground">units/month</div>
                </div>
              </div>
              <Separator />
              <div>
                <div className="mb-2 text-sm font-medium">Profitability Status</div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  <div className="text-sm">
                    Production is <span className="font-medium text-emerald-500">
                      {((financeData.currentProductionVolume / metrics.breakEvenVolume - 1) * 100).toFixed(1)}%
                    </span> above break-even
                  </div>
                </div>
                <Progress 
                  value={(financeData.currentProductionVolume / metrics.breakEvenVolume) * 100} 
                  max={200} 
                  className="mt-3 h-2" 
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cash Flow</CardTitle>
            <CardDescription>30-day cash flow projection</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-sm text-muted-foreground">Inflow (30d)</div>
                  <div className="text-2xl font-bold">${(financeData.monthlyInflow / 1000).toFixed(1)}k</div>
                  <div className="flex items-center text-xs text-emerald-500">
                    <ArrowUp className="mr-1 h-3 w-3" />
                    {inflowChange}% vs. last month
                  </div>
                </div>
                <div>
                  <div className="text-sm text-muted-foreground">Outflow (30d)</div>
                  <div className="text-2xl font-bold">${(financeData.monthlyOutflow / 1000).toFixed(1)}k</div>
                  <div className="flex items-center text-xs text-red-500">
                    <ArrowUp className="mr-1 h-3 w-3" />
                    {outflowChange}% vs. last month
                  </div>
                </div>
              </div>
              <Separator />
              <div>
                <div className="mb-2 text-sm font-medium">Upcoming Payments</div>
                <div className="space-y-2">
                  {financeData.upcomingPayments.map((payment, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <div className="text-sm">{payment.name}</div>
                      <div className="flex items-center space-x-2">
                        <div className="text-sm font-medium">${payment.amount.toLocaleString()}</div>
                        <div className="text-xs text-muted-foreground">In {payment.dueInDays} days</div>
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
            <CardTitle>Cost Reduction</CardTitle>
            <CardDescription>AI-suggested optimization opportunities</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {financeData.costReductionSuggestions.map((item, i) => (
                <div key={i}>
                  <div className="flex items-center justify-between">
                    <div className="font-medium">{item.area}</div>
                    <Badge 
                      variant="outline" 
                      className={
                        item.impact === "High" 
                          ? "bg-emerald-500/10 text-emerald-500" 
                          : "bg-amber-500/10 text-amber-500"
                      }
                    >
                      {item.impact}
                    </Badge>
                  </div>
                  <div className="mt-1 text-sm text-muted-foreground">
                    {item.description}
                  </div>
                  <div className="mt-1 text-sm font-medium text-emerald-500">
                    Potential savings: ${item.savingPerUnit}/unit
                  </div>
                  {i < financeData.costReductionSuggestions.length - 1 && <Separator className="my-3" />}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}