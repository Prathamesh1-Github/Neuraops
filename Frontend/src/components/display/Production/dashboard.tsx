import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Production, ProductProduction } from './productionType';
import { fetchProductions, fetchProductProductions } from './productionApi';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

export function Dashboard() {
  const [productions, setProductions] = useState<Production[]>([]);
  const [productProductions, setProductProductions] = useState<ProductProduction[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      const [productionsData, productProductionsData] = await Promise.all([
        fetchProductions(),
        fetchProductProductions(),
      ]);
      setProductions(productionsData.productions);
      setProductProductions(productProductionsData.productions);
    };
    fetchData();
  }, []);

  const productionMetrics = {
    totalUnits: productions.reduce((acc, curr) => acc + curr.totalUnitsProduced, 0),
    goodUnits: productions.reduce((acc, curr) => acc + curr.goodUnitsProduced, 0),
    scrapUnits: productions.reduce((acc, curr) => acc + curr.scrapUnits, 0),
    efficiency: productions.length
      ? (productions.reduce((acc, curr) => acc + curr.goodUnitsProduced, 0) /
          productions.reduce((acc, curr) => acc + curr.totalUnitsProduced, 0)) *
        100
      : 0,
  };

  return (
    <div className="space-y-6 w-screen">
      <h1 className="text-3xl font-bold">Production Dashboard</h1>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Units</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{productionMetrics.totalUnits}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Good Units</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{productionMetrics.goodUnits}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Scrap Units</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{productionMetrics.scrapUnits}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Efficiency</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {productionMetrics.efficiency.toFixed(2)}%
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="col-span-4">
        <CardHeader>
          <CardTitle>Production Trend</CardTitle>
        </CardHeader>
        <CardContent className="h-[400px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={productions}
              margin={{
                top: 5,
                right: 10,
                left: 10,
                bottom: 0,
              }}
            >
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                dataKey="createdAt"
                tickFormatter={(value) => new Date(value).toLocaleDateString()}
              />
              <YAxis />
              <Tooltip />
              <Line
                type="monotone"
                dataKey="goodUnitsProduced"
                stroke="#2563eb"
                strokeWidth={2}
                name="Good Units"
              />
              <Line
                type="monotone"
                dataKey="scrapUnits"
                stroke="#dc2626"
                strokeWidth={2}
                name="Scrap Units"
              />
            </LineChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}