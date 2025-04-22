import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

export function ProductionOverview() {
  const [productionData, setProductionData] = useState({
    goodUnits: 0,
    scrapUnits: 0,
    reworkUnits: 0,
    totalUnits: 0,
    yield: 0,
    productionRate: 0,
    handoffRate: 0,
    historicalData: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/latest');
        const data = response.data;
        
        // Calculate metrics
        const total = data.goodUnits + data.scrapUnits + data.reworkUnits;
        const yieldRate = (data.goodUnits / total) * 100;
        
        setProductionData({
          goodUnits: data.goodUnits,
          scrapUnits: data.scrapUnits,
          reworkUnits: data.reworkUnits,
          totalUnits: total,
          yield: yieldRate,
          productionRate: data.productionRate,
          handoffRate: data.handoffRate,
          historicalData: data.historicalData || []
        });
      } catch (error) {
        console.error('Error fetching production data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000); // Refresh every 5 minutes
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-4 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Good Units</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{productionData.goodUnits}</div>
            <Progress value={(productionData.goodUnits / productionData.totalUnits) * 100} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Scrap Units</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-500">{productionData.scrapUnits}</div>
            <Progress value={(productionData.scrapUnits / productionData.totalUnits) * 100} className="bg-red-200" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rework Units</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-500">{productionData.reworkUnits}</div>
            <Progress value={(productionData.reworkUnits / productionData.totalUnits) * 100} className="bg-yellow-200" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Yield Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-500">{productionData.yield.toFixed(1)}%</div>
            <Progress value={productionData.yield} className="bg-green-200" />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Production Trend</CardTitle>
        </CardHeader>
        <CardContent>
          <LineChart width={1000} height={300} data={productionData.historicalData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="timestamp" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="goodUnits" stroke="#10b981" name="Good Units" />
            <Line type="monotone" dataKey="scrapUnits" stroke="#ef4444" name="Scrap Units" />
            <Line type="monotone" dataKey="reworkUnits" stroke="#f59e0b" name="Rework Units" />
          </LineChart>
        </CardContent>
      </Card>
    </div>
  );
}