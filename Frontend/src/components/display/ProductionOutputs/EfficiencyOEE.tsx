import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

export function EfficiencyOEE() {
  const [oeeData, setOeeData] = useState({
    availability: 0,
    performance: 0,
    quality: 0,
    oee: 0,
    trend: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/oee');
        setOeeData(response.data);
      } catch (error) {
        console.error('Error fetching OEE data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-4 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>OEE</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-purple-500">
              {oeeData.oee.toFixed(1)}%
            </div>
            <Progress value={oeeData.oee} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Availability</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-500">
              {oeeData.availability.toFixed(1)}%
            </div>
            <Progress value={oeeData.availability} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Performance</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-500">
              {oeeData.performance.toFixed(1)}%
            </div>
            <Progress value={oeeData.performance} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quality</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-500">
              {oeeData.quality.toFixed(1)}%
            </div>
            <Progress value={oeeData.quality} className="mt-2" />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>OEE Trend</CardTitle>
        </CardHeader>
        <CardContent>
          <LineChart width={1000} height={300} data={oeeData.trend}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="timestamp" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="oee" stroke="#9333ea" name="OEE" />
            <Line type="monotone" dataKey="availability" stroke="#3b82f6" name="Availability" />
            <Line type="monotone" dataKey="performance" stroke="#10b981" name="Performance" />
            <Line type="monotone" dataKey="quality" stroke="#f59e0b" name="Quality" />
          </LineChart>
        </CardContent>
      </Card>
    </div>
  );
}