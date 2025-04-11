import { useEffect, useState } from 'react';
import { Production } from './productionType';
import { fetchFilteredProductions } from './productionApi';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Legend,
} from 'recharts';

export function Productions() {
  const [productions, setProductions] = useState<Production[]>([]);
  const [timeFilter, setTimeFilter] = useState('daily');
  const [averagedData, setAveragedData] = useState<any[]>([]);
  const [machineAverages, setMachineAverages] = useState<any[]>([]);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [productionsData, averagedResponse, machineAveragesResponse] = await Promise.all([
          fetchFilteredProductions(timeFilter),
          fetch(`http://localhost:3000/api/v1/production/average`).then(res => res.json()),
          fetch(`http://localhost:3000/api/v1/production/machineaverage`).then(res => res.json())
        ]);

        console.log("Fetched productions:", productionsData);
        console.log("Fetched averages:", averagedResponse);
        console.log("Fetched machine averages:", machineAveragesResponse);

        setProductions(productionsData?.productions || []);
        setAveragedData(averagedResponse?.productions || []);
        setMachineAverages(machineAveragesResponse || []);
      } catch (error) {
        console.error('Error loading production data:', error);
      }
    };

    loadData();
  }, [timeFilter]);

  const calculateEfficiency = (production: Production) => {
    if (!production.totalUnitsProduced) return "0.00";
    return ((production.goodUnitsProduced / production.totalUnitsProduced) * 100).toFixed(2);
  };

  return (
    <div className="space-y-6 w-screen px-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold">Productions</h1>
        <Select value={timeFilter} onValueChange={setTimeFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Select time period" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="daily">Daily</SelectItem>
            <SelectItem value="weekly">Weekly</SelectItem>
            <SelectItem value="monthly">Monthly</SelectItem>
            <SelectItem value="yearly">Yearly</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="records" className="space-y-4">
        <TabsList>
          <TabsTrigger value="records">Production Records</TabsTrigger>
          <TabsTrigger value="trends">Production Trends</TabsTrigger>
          <TabsTrigger value="machine">Machine Analysis</TabsTrigger>
          <TabsTrigger value="efficiency">Efficiency Metrics</TabsTrigger>
        </TabsList>

        <TabsContent value="records">
          <Card>
            <CardHeader>
              <CardTitle>Production Records</CardTitle>
            </CardHeader>
            <CardContent>
              {productions.length === 0 ? (
                <p className="text-muted">No production data available.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Machine ID</TableHead>
                      <TableHead>Total Units</TableHead>
                      <TableHead>Good Units</TableHead>
                      <TableHead>Scrap Units</TableHead>
                      <TableHead>Efficiency</TableHead>
                      <TableHead>Downtime (hrs)</TableHead>
                      <TableHead>Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {productions.map((production) => (
                      <TableRow key={production._id}>
                        <TableCell>{production.machineId}</TableCell>
                        <TableCell>{production.totalUnitsProduced}</TableCell>
                        <TableCell>{production.goodUnitsProduced}</TableCell>
                        <TableCell>{production.scrapUnits}</TableCell>
                        <TableCell>{calculateEfficiency(production)}%</TableCell>
                        <TableCell>{(production.totalDowntime / 60).toFixed(2)}</TableCell>
                        <TableCell>
                          {production.createdAt
                            ? new Date(production.createdAt).toLocaleDateString()
                            : 'N/A'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="trends">
          <Card>
            <CardHeader>
              <CardTitle>Production Trends Over Time</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[400px]">
                {productions.length === 0 ? (
                  <p className="text-muted">No data to display.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={productions}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis
                        dataKey="createdAt"
                        tickFormatter={(value) => new Date(value).toLocaleDateString()}
                      />
                      <YAxis />
                      <Tooltip
                        labelFormatter={(value) =>
                          new Date(value).toLocaleDateString()
                        }
                      />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="goodUnitsProduced"
                        stroke="#2563eb"
                        name="Good Units"
                      />
                      <Line
                        type="monotone"
                        dataKey="scrapUnits"
                        stroke="#dc2626"
                        name="Scrap Units"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="machine">
          <Card>
            <CardHeader>
              <CardTitle>Machine Performance Analysis</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[400px]">
                {machineAverages.length === 0 ? (
                  <p className="text-muted">No machine performance data available.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={machineAverages}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="machineId" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="goodUnitsProduced" fill="#2563eb" name="Avg Good Units" />
                      <Bar dataKey="scrapUnits" fill="#dc2626" name="Avg Scrap Units" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="efficiency">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Overall Equipment Effectiveness (OEE)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {machineAverages.map((machine) => {
                    const percentage = machine.availableMachineTime
                      ? ((machine.actualMachineRunTime / machine.availableMachineTime) * 100).toFixed(2)
                      : '0.00';
                    return (
                      <div key={machine.machineId} className="space-y-2">
                        <div className="flex justify-between">
                          <span>Machine {machine.machineId}</span>
                          <span className="font-bold">{percentage}%</span>
                        </div>
                        <div className="h-2 bg-gray-200 rounded-full">
                          <div
                            className="h-2 bg-blue-600 rounded-full"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Production Quality Rate</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {machineAverages.map((machine) => {
                    const rate = machine.totalUnitsProduced
                      ? ((machine.goodUnitsProduced / machine.totalUnitsProduced) * 100).toFixed(2)
                      : '0.00';
                    return (
                      <div key={machine.machineId} className="space-y-2">
                        <div className="flex justify-between">
                          <span>Machine {machine.machineId}</span>
                          <span className="font-bold">{rate}%</span>
                        </div>
                        <div className="h-2 bg-gray-200 rounded-full">
                          <div
                            className="h-2 bg-green-600 rounded-full"
                            style={{ width: `${rate}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}