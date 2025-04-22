import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { PieChart, Pie, Cell, Legend, Tooltip } from 'recharts';

export function MachinePerformance() {
  const [machineData, setMachineData] = useState({
    uptime: 0,
    downtime: 0,
    efficiency: 0,
    capacityUtilization: 0,
    avgOutput: 0,
    energyPerUnit: 0,
    machineStatus: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/machineaverage');
        setMachineData(response.data);
      } catch (error) {
        console.error('Error fetching machine data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 60000); // Refresh every minute
    return () => clearInterval(interval);
  }, []);

  const COLORS = ['#10b981', '#ef4444', '#f59e0b', '#6366f1'];

  const pieData = [
    { name: 'Uptime', value: machineData.uptime },
    { name: 'Downtime', value: machineData.downtime },
    { name: 'Maintenance', value: 100 - machineData.uptime - machineData.downtime }
  ];

  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Machine Efficiency</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{machineData.efficiency.toFixed(1)}%</div>
            <Progress value={machineData.efficiency} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Capacity Utilization</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{machineData.capacityUtilization.toFixed(1)}%</div>
            <Progress value={machineData.capacityUtilization} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Energy per Unit</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{machineData.energyPerUnit.toFixed(2)} kWh</div>
            <Progress value={(machineData.energyPerUnit / 10) * 100} className="mt-2" />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Machine Status Distribution</CardTitle>
          </CardHeader>
          <CardContent className="flex justify-center">
            <PieChart width={400} height={300}>
              <Pie
                data={pieData}
                cx={200}
                cy={150}
                innerRadius={60}
                outerRadius={100}
                fill="#8884d8"
                paddingAngle={5}
                dataKey="value"
              >
                {pieData.map((entry, index) => (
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
            <CardTitle>Machine Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {machineData.machineStatus.map((machine, index) => (
                <div key={index} className="flex items-center justify-between">
                  <span>{machine.name}</span>
                  <span className={`px-3 py-1 rounded-full text-sm ${
                    machine.status === 'Running' ? 'bg-green-100 text-green-800' :
                    machine.status === 'Stopped' ? 'bg-red-100 text-red-800' :
                    'bg-yellow-100 text-yellow-800'
                  }`}>
                    {machine.status}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}