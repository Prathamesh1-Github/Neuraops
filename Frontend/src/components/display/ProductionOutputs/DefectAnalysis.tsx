import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { PieChart, Pie, Cell, Legend, Tooltip } from 'recharts';

export function DefectAnalysis() {
  const [defectData, setDefectData] = useState({
    defectRate: 0,
    reworkRate: 0,
    firstPassYield: 0,
    defectTypes: [],
    defectTrend: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/defects');
        setDefectData(response.data);
      } catch (error) {
        console.error('Error fetching defect data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);

  const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#6366f1'];

  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Defect Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-500">
              {defectData.defectRate.toFixed(1)}%
            </div>
            <Progress value={defectData.defectRate} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rework Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-500">
              {defectData.reworkRate.toFixed(1)}%
            </div>
            <Progress value={defectData.reworkRate} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>First Pass Yield</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-500">
              {defectData.firstPassYield.toFixed(1)}%
            </div>
            <Progress value={defectData.firstPassYield} className="mt-2" />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Defect Distribution</CardTitle>
          </CardHeader>
          <CardContent className="flex justify-center">
            <PieChart width={400} height={300}>
              <Pie
                data={defectData.defectTypes}
                cx={200}
                cy={150}
                innerRadius={60}
                outerRadius={100}
                fill="#8884d8"
                paddingAngle={5}
                dataKey="value"
              >
                {defectData.defectTypes.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Defect Sources</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {defectData.defectTypes.slice(0, 5).map((defect, index) => (
                <div key={index} className="space-y-2">
                  <div className="flex justify-between">
                    <span className="font-medium">{defect.name}</span>
                    <span>{defect.percentage}%</span>
                  </div>
                  <Progress 
                    value={defect.percentage} 
                    className="h-2"
                    indicatorClassName={`bg-${COLORS[index].substring(1)}`}
                  />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}