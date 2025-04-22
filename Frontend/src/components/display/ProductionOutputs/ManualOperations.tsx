import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

export function ManualOperations() {
  const [manualData, setManualData] = useState({
    efficiency: 0,
    reworkRate: 0,
    avgDelay: 0,
    operatorPerformance: [],
    taskCompletion: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/manual');
        setManualData(response.data);
      } catch (error) {
        console.error('Error fetching manual operations data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Manual Efficiency</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-500">
              {manualData.efficiency.toFixed(1)}%
            </div>
            <Progress value={manualData.efficiency} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rework Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-500">
              {manualData.reworkRate.toFixed(1)}%
            </div>
            <Progress value={manualData.reworkRate} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Average Delay</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-500">
              {manualData.avgDelay.toFixed(1)} min
            </div>
            <Progress value={(manualData.avgDelay / 60) * 100} className="mt-2" />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Operator Performance</CardTitle>
          </CardHeader>
          <CardContent>
            <BarChart width={500} height={300} data={manualData.operatorPerformance}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="efficiency" fill="#3b82f6" name="Efficiency %" />
              <Bar dataKey="rework" fill="#f59e0b" name="Rework %" />
            </BarChart>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Task Completion Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {manualData.taskCompletion.map((task, index) => (
                <div key={index} className="space-y-2">
                  <div className="flex justify-between">
                    <span className="font-medium">{task.name}</span>
                    <span>{task.completion}%</span>
                  </div>
                  <Progress value={task.completion} className="h-2" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}