import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

export function ShiftProductivity() {
  const [shiftData, setShiftData] = useState({
    avgUnitsPerWorker: 0,
    targetAchievement: 0,
    shiftPerformance: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/shift');
        setShiftData(response.data);
      } catch (error) {
        console.error('Error fetching shift data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <h3 className="font-medium mb-2">Avg Units per Worker</h3>
          <div className="text-2xl font-bold text-blue-500">
            {shiftData.avgUnitsPerWorker.toFixed(1)}
          </div>
        </div>

        <div>
          <h3 className="font-medium mb-2">Target Achievement</h3>
          <div className="text-2xl font-bold text-green-500">
            {shiftData.targetAchievement.toFixed(1)}%
          </div>
          <Progress value={shiftData.targetAchievement} className="mt-2" />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Shift Performance</CardTitle>
        </CardHeader>
        <CardContent>
          <BarChart width={400} height={200} data={shiftData.shiftPerformance}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="shift" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Bar dataKey="actual" fill="#3b82f6" name="Actual Units" />
            <Bar dataKey="target" fill="#10b981" name="Target Units" />
          </BarChart>
        </CardContent>
      </Card>
    </div>
  );
}