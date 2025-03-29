import { act, useEffect, useState } from 'react';
// import { motion } from 'motion/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Brain,
  CheckCircle2,
  // ChevronDown,
  // ChevronUp,
  CircleDollarSign,
  Clock,
  Cog,
  LineChart,
  // Loader2,
  MessageSquare,
  Package,
  Percent,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
  Settings,
  Minus,
} from 'lucide-react';
import { ProductionChart } from '@/components/charts/ProductionChart';
import { InventoryChart } from '@/components/charts/InventoryChart';
import { FinancialChart } from '@/components/charts/FinancialChart';
import { SalesChart } from '@/components/charts/SalesChart';
// import { AIInsightsCard } from '@/components/cards/AIInsightsCard';
import { ChatAssistant } from '@/components/ChatAssistant';
import { NavLink } from 'react-router-dom';
import axios from 'axios';
import { Label } from 'recharts';
import { ReorderAlerts } from './cards/ReorderAlerts';


interface ProductionData {
  plannedProductionTime: number;
  actualProductionTime: number;
  totalUnitsProduced: number;
  goodUnitsProduced: number;
  goodUnitsWithoutRework: number;
  scrapUnits: number;
  idealCycleTime: number;
  totalDowntime: number;
  totalTimeTaken: number;
  changeoverTime: number;
  actualMachineRunTime: number;
  availableMachineTime: number;
  maxProductionCapacity: number;
}


interface MachineData {
  machineId: string;
  plannedProductionTime: number;
  actualProductionTime: number;
  totalUnitsProduced: number;
  goodUnitsProduced: number;
  goodUnitsWithoutRework: number;
  scrapUnits: number;
  idealCycleTime: number;
  totalDowntime: number;
  totalTimeTaken: number;
  changeoverTime: number;
  actualMachineRunTime: number;
  availableMachineTime: number;
  maxProductionCapacity: number;
}

interface MachineMetrics {
  machineId: string;
  defectRate: string;
  reworkRate: string;
  fpy: string;
  productionRate: string;
}

interface OverallMetrics {
  defectRate: string;
  reworkRate: string;
  fpy: string;
  productionRate: string;
}

// Define machine-specific efficiency metrics
interface MachineEfficiencyMetrics {
  machineId: string;
  oeeEfficiency: string;
  machineUtilizationEfficiency: string;
  productionEfficiency: string;
}

// Define overall efficiency metrics
interface OverallEfficiencyMetrics {
  oeeEfficiency: string;
  machineUtilizationEfficiency: string;
  productionEfficiency: string;
}

interface OverallEnergyMetrics {
  oeeEfficiency: string;
  machineUtilizationEfficiency: string;
  productionEfficiency: string;
}

interface MachineEnergyMetrics {
  machineId: string;
  machineName: string;
  energyConsumptionPerUnit: number;
  totalEnergyCostPerMonth: number;
}

interface ProductionEnergyMetrics {
  machineId: string;
  totalUnitsProduced: number;
  actualMachineRunTime: number;
}


export default function Dashboard() {

  const { toast } = useToast();
  const [showChat, setShowChat] = useState(false);

  const [data, setData] = useState<ProductionData[]>([]);

  const [oeeScore, setOeeScore] = useState<number | null>(null);
  const [prevOeeScore, setPrevOeeScore] = useState<number | null>(null);
  const [changeInOee, setChangeInOee] = useState<number | null>(null);

  const [productionRate, setProductionRate] = useState<number | null>(null);
  const [prevProductionRate, setPrevProductionRate] = useState<number | null>(null);
  const [changeInProductionRate, setChangeInProductionRate] = useState<number | null>(null);


  const getProductionData = async (): Promise<ProductionData[]> => {
    try {
      const response = await axios.get<{ productions: ProductionData[] }>('http://localhost:3000/api/v1/production/average');
  
      // ✅ Extract only the `productions` array
      return response.data.productions;
    } catch (error) {
      console.error("Error fetching production data:", error);
      throw error;
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getProductionData();
        console.log("Fetched Data:", result); // ✅ Debugging log
        setData(result);
      } catch (error) {
        console.error("Failed to fetch data");
      }
    };
    fetchData();
  }, []);



  const calculateMetrics = (index: number) => {
    if (data.length === 0 || index >= data.length) return { oee: 0, productionRate: 0 };

    const production = data[index]; // Use the provided index
    console.log(production);

    const {
      availableMachineTime,
      totalDowntime,
      actualMachineRunTime,
      idealCycleTime,
      goodUnitsProduced,
      totalUnitsProduced,
      totalTimeTaken,
    } = production;

  
    let oee = 0;
    let productionRate = 0;
  
    // ✅ Calculate OEE Score
    if (availableMachineTime > 0 && idealCycleTime > 0 && totalUnitsProduced > 0) {
      const availability = ((availableMachineTime - totalDowntime) / availableMachineTime) * 100;
      const performance = ((idealCycleTime * goodUnitsProduced) / actualMachineRunTime) * 100;
      const quality = (goodUnitsProduced / totalUnitsProduced) * 100;
      oee = (availability * performance * quality) / 10000;
    }
  
    // ✅ Calculate Production Rate
    if (totalTimeTaken > 0) {
      productionRate = (totalUnitsProduced / totalTimeTaken) * 60;
    }
  
    return { oee, productionRate };
  };

  // ✅ Function to calculate change in OEE
  const calculateChangeInOee = (oee: number | null, prevOee: number | null) => {
    if (prevOee === null || oee === null) return 0;
    return ((oee - prevOee) / prevOee) * 100; // Percentage change
  };

  // ✅ Function to calculate change in Production Rate
  const calculateChangeInProductionRate = (productionRate: number | null, prevProductionRate: number | null) => {
    if (prevProductionRate === null || productionRate === null) return 0;
    return ((productionRate - prevProductionRate) / prevProductionRate) * 100; // Percentage change
  };

  useEffect(() => {
    if (data.length > 0) {
      const { oee, productionRate } = calculateMetrics(0);
      setOeeScore(oee);
      setProductionRate(productionRate);

      const { oee: prevOee, productionRate: prevProductionRate } = calculateMetrics(1);
      setPrevOeeScore(prevOee);
      setPrevProductionRate(prevProductionRate)

      setChangeInOee(calculateChangeInOee(oeeScore, prevOeeScore));
      setChangeInProductionRate(calculateChangeInProductionRate(productionRate, prevProductionRate));

    }
  }, [data]); // Runs whenever `data` changes


  const [metrics, setMetrics] = useState<OverallMetrics | null>(null);
  const [selectedMetric, setSelectedMetric] = useState<keyof MachineMetrics>("defectRate"); // Default to defect rate
  const [machineMetrics, setMachineMetrics] = useState<MachineMetrics[]>([]);

  useEffect(() => {
    fetchMetrics();
  }, []);

  const fetchMetrics = async () => {
    try {
      const response = await axios.get<MachineData[]>("http://localhost:3000/api/v1/production/machineaverage");
      const data = response.data;

      let totalDefectRate = 0, totalReworkRate = 0, totalFPY = 0, totalProductionRate = 0;
      const machineData: MachineMetrics[] = data.map((machine) => {
        const defectRate = (machine.scrapUnits / machine.totalUnitsProduced) * 100;
        const reworkRate = ((machine.goodUnitsProduced - machine.goodUnitsWithoutRework) / machine.totalUnitsProduced) * 100;
        const fpy = (machine.goodUnitsWithoutRework / machine.totalUnitsProduced) * 100;
        const productionRate = (machine.totalUnitsProduced / machine.maxProductionCapacity) * 100;

        totalDefectRate += defectRate;
        totalReworkRate += reworkRate;
        totalFPY += fpy;
        totalProductionRate += productionRate;

        return {
          machineId: machine.machineId,
          defectRate: defectRate.toFixed(2),
          reworkRate: reworkRate.toFixed(2),
          fpy: fpy.toFixed(2),
          productionRate: productionRate.toFixed(2),
        };
      });

      setMetrics({
        defectRate: (totalDefectRate / data.length).toFixed(2),
        reworkRate: (totalReworkRate / data.length).toFixed(2),
        fpy: (totalFPY / data.length).toFixed(2),
        productionRate: (totalProductionRate / data.length).toFixed(2),
      });

      setMachineMetrics(machineData);
    } catch (error) {
      console.error("Error fetching machine data:", error);
    }
  };


  const [overallEfficiencyMetrics, setOverallEfficiencyMetrics] = useState<OverallEfficiencyMetrics | null>(null);
  const [selectedEfficiencyMetric, setSelectedEfficiencyMetric] = useState<keyof MachineEfficiencyMetrics>("oeeEfficiency"); // Default to OEE Efficiency
  const [machineEfficiencyMetrics, setMachineEfficiencyMetrics] = useState<MachineEfficiencyMetrics[]>([]);

  useEffect(() => {
    fetchEfficiencyMetrics();
  }, []);

  const fetchEfficiencyMetrics = async () => {
    try {
      const response = await axios.get<MachineData[]>("http://localhost:3000/api/v1/production/machineaverage");
      const data = response.data;

      let totalOEEEfficiency = 0, totalMachineUtilizationEfficiency = 0, totalProductionEfficiency = 0;
      const machineEfficiencyData: MachineEfficiencyMetrics[] = data.map((machine) => {
        const oeeEfficiency =
          (machine.actualProductionTime / machine.plannedProductionTime) *
          (machine.goodUnitsProduced / machine.totalUnitsProduced) *
          ((machine.totalUnitsProduced * machine.idealCycleTime) / machine.actualMachineRunTime) *
          100;

        const machineUtilizationEfficiency = (machine.actualMachineRunTime / machine.availableMachineTime) * 100;
        const productionEfficiency = ((machine.totalUnitsProduced * machine.idealCycleTime) / machine.totalTimeTaken) * 100;

        totalOEEEfficiency += oeeEfficiency;
        totalMachineUtilizationEfficiency += machineUtilizationEfficiency;
        totalProductionEfficiency += productionEfficiency;

        return {
          machineId: machine.machineId,
          oeeEfficiency: oeeEfficiency.toFixed(2),
          machineUtilizationEfficiency: machineUtilizationEfficiency.toFixed(2),
          productionEfficiency: productionEfficiency.toFixed(2),
        };
      });

      setOverallEfficiencyMetrics({
        oeeEfficiency: (totalOEEEfficiency / data.length).toFixed(2),
        machineUtilizationEfficiency: (totalMachineUtilizationEfficiency / data.length).toFixed(2),
        productionEfficiency: (totalProductionEfficiency / data.length).toFixed(2),
      });

      setMachineEfficiencyMetrics(machineEfficiencyData);
    } catch (error) {
      console.error("Error fetching efficiency data:", error);
    }
  };


  const [overallEnergyMetrics, setOverallEnergyMetrics] = useState<OverallEnergyMetrics | null>(null);
  const [selectedEnergyMetric, setSelectedEnergyMetric] = useState<keyof MachineEnergyMetrics>("oeeEfficiency"); // Default to OEE Efficiency
  const [machineEnergyMetrics, setMachineEnergyMetrics] = useState<MachineEnergyMetrics[]>([]);



  return (
    <div className="space-y-6 w-[1550px] overflow-x-hidden ">

      
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
          <p className="text-muted-foreground">
            Welcome back! Here's an overview of your manufacturing operations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9">
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" className="h-9">
            <NavLink to="/data-entry" className="flex items-center">
              <Settings className="mr-2 h-4 w-4" />
              Data Entry
            </NavLink>
          </Button>
          <Button size="sm" className="h-9">
            <Sparkles className="mr-2 h-4 w-4" />
            AI Insights
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">OEE Score</CardTitle>
          <Percent className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="flex items-center space-x-2">
            <div className="text-2xl font-bold">
              {oeeScore !== null && oeeScore !== undefined ? oeeScore.toFixed(1) : "Loading..."}%
            </div>
            <Badge variant="outline" className="text-xs">
              {changeInOee !== null && changeInOee !== 0 ? (
                changeInOee > 0 ? (
                  <ArrowUp className="mr-1 h-3 w-3 text-emerald-500" />
                ) : (
                  <ArrowDown className="mr-1 h-3 w-3 text-red-500" />
                )
              ) : (
                <Minus className="mr-1 h-3 w-3 text-gray-500" /> // Neutral icon
              )}
              {changeInOee ? changeInOee.toFixed(2) : "0"}%
            </Badge>
          </div>
          <Progress value={oeeScore || 0} className="mt-3 h-2" />
          <p className="text-xs text-muted-foreground mt-2">Target: 85%</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">Production Rate</CardTitle>
          <LineChart className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="flex items-center space-x-2">
            <div className="text-2xl font-bold">
              {productionRate ? productionRate.toFixed(1) : "Loading..."}
            </div>
            <div className="text-sm text-muted-foreground">units/hr</div>
            <Badge variant="outline" className="text-xs">
              {changeInProductionRate !== null && changeInProductionRate !== 0 ? (
                changeInProductionRate > 0 ? (
                  <ArrowUp className="mr-1 h-3 w-3 text-emerald-500" />
                ) : (
                  <ArrowDown className="mr-1 h-3 w-3 text-red-500" />
                )
              ) : (
                <Minus className="mr-1 h-3 w-3 text-gray-500" /> // Neutral icon
              )}
              {changeInProductionRate ? changeInProductionRate.toFixed(2) : "0"}%
            </Badge>
          </div>
          <Progress value={productionRate || 0} className="mt-3 h-2" />
          <p className="text-xs text-muted-foreground mt-2">Target: 200 units/hr</p>
        </CardContent>
      </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Inventory Status
            </CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="flex items-center space-x-2">
              <div className="text-2xl font-bold">92%</div>
              <Badge className="bg-amber-500 text-xs">
                <AlertTriangle className="mr-1 h-3 w-3" />
                3 Low
              </Badge>
            </div>
            <Progress value={92} className="mt-3 h-2" />
            <p className="text-xs text-muted-foreground mt-2">
              3 materials below reorder point
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Cost Per Unit
            </CardTitle>
            <CircleDollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="flex items-center space-x-2">
              <div className="text-2xl font-bold">$12.47</div>
              <Badge variant="outline" className="text-xs">
                <ArrowDown className="mr-1 h-3 w-3 text-emerald-500" />
                1.8%
              </Badge>
            </div>
            <Progress value={65} className="mt-3 h-2" />
            <p className="text-xs text-muted-foreground mt-2">
              Target: $10.00
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="production" className="space-y-4">
        <TabsList>
          <TabsTrigger value="production">Production</TabsTrigger>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
          <TabsTrigger value="financial">Financial</TabsTrigger>
          <TabsTrigger value="sales">Sales & Orders</TabsTrigger>
          <TabsTrigger value="ai" className="bg-primary/10 text-primary">
            <Zap className="mr-1 h-4 w-4" />
            AI Insights
          </TabsTrigger>
        </TabsList>
        
        <TabsContent value="production" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card className="col-span-2">
              <CardHeader>
                <CardTitle>Production Metrics</CardTitle>
                <CardDescription>
                  Real-time production data for the last 24 hours
                </CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ProductionChart />
              </CardContent>
            </Card>
            <Card className="col-span-1">
              <CardHeader>
                <CardTitle>Machine Status</CardTitle>
                <CardDescription>
                  Current status of production equipment
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[300px] pr-4">
                  {[
                    { name: "CNC Machine #1", status: "Running", uptime: "98.2%", alert: false },
                    { name: "Assembly Line A", status: "Running", uptime: "97.5%", alert: false },
                    { name: "Packaging Unit 3", status: "Idle", uptime: "76.4%", alert: true },
                    { name: "Quality Control", status: "Running", uptime: "99.1%", alert: false },
                    { name: "Injection Molder", status: "Maintenance", uptime: "82.3%", alert: true },
                    { name: "Laser Cutter", status: "Running", uptime: "95.7%", alert: false },
                  ].map((machine, i) => (
                    <div key={i} className="mb-4">
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{machine.name}</div>
                        <Badge 
                          variant={machine.status === "Running" ? "outline" : "secondary"}
                          className={machine.status === "Running" ? "bg-green-500/10 text-green-500" : 
                                    machine.status === "Idle" ? "bg-amber-500/10 text-amber-500" : 
                                    "bg-blue-500/10 text-blue-500"}
                        >
                          {machine.status}
                        </Badge>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-sm">
                        <div className="text-muted-foreground">Uptime: {machine.uptime}</div>
                        {machine.alert && (
                          <div className="flex items-center text-amber-500">
                            <AlertTriangle className="mr-1 h-3 w-3" />
                            <span className="text-xs">Needs attention</span>
                          </div>
                        )}
                      </div>
                      <Progress 
                        value={parseFloat(machine.uptime)} 
                        className={`mt-2 h-1.5 ${
                          parseFloat(machine.uptime) > 95 ? "bg-green-500/20" : 
                          parseFloat(machine.uptime) > 85 ? "bg-amber-500/20" : 
                          "bg-red-500/20"
                        }`} 
                      />
                      {i < 5 && <Separator className="my-3" />}
                    </div>
                  ))}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">

          <Card>
            <CardHeader>
              <CardTitle>Production Performance Metrics</CardTitle>
              <CardDescription>Overall production performance summary</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {/* Top Metrics Summary */}
                <div className="flex items-center justify-between">
                  {metrics && (
                    <>
                      {(["defectRate", "reworkRate", "fpy", "productionRate"] as const).map((metric) => (
                        <div
                          key={metric}
                          onClick={() => setSelectedMetric(metric)}
                          className={`cursor-pointer p-2 rounded-md transition ${
                            selectedMetric === metric ? "bg-white/10" : ""
                          } hover:bg-white/20`}
                        >
                          <div className="text-sm font-medium">
                            {metric === "defectRate" && "Defect Rate"}
                            {metric === "reworkRate" && "Rework Rate"}
                            {metric === "fpy" && "FPY Rate"}
                            {metric === "productionRate" && "Production Rate"}
                          </div>
                          <div className="text-2xl font-bold">{metrics[metric]}%</div>
                        </div>
                      ))}
                    </>
                  )}
                </div>

                <Separator />

                {/* Machine-Specific Metrics */}
                <div>
                  <div className="mb-2 text-sm font-medium">
                    {selectedMetric === "defectRate" && "Machine-Specific Defect Rate"}
                    {selectedMetric === "reworkRate" && "Machine-Specific Rework Rate"}
                    {selectedMetric === "fpy" && "Machine-Specific FPY Rate"}
                    {selectedMetric === "productionRate" && "Machine-Specific Production Rate"}
                  </div>
                  <div className="space-y-2">
                    {machineMetrics.map((machine) => (
                      <div key={machine.machineId} className="grid grid-cols-2 gap-2">
                        <div className="text-sm">{machine.machineId}</div>
                        <div className="flex items-center gap-2">
                          <Progress value={parseFloat(machine[selectedMetric])} className="h-2" />
                          <span className="text-xs">{machine[selectedMetric]}%</span>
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
          <CardTitle>Production Efficiency Metrics</CardTitle>
          <CardDescription>Overall production efficiency summary</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {/* Top Efficiency Summary */}
            <div className="flex items-center justify-between">
              {overallEfficiencyMetrics && (
                <>
                  {(["oeeEfficiency", "machineUtilizationEfficiency", "productionEfficiency"] as const).map((efficiencyMetric) => (
                    <div
                      key={efficiencyMetric}
                      onClick={() => setSelectedEfficiencyMetric(efficiencyMetric)}
                      className={`cursor-pointer p-2 rounded-md transition ${
                        selectedEfficiencyMetric === efficiencyMetric ? "bg-white/10" : ""
                      } hover:bg-white/20`}
                    >
                      <div className="text-sm font-medium">
                        {efficiencyMetric === "oeeEfficiency" && "OEE Efficiency"}
                        {efficiencyMetric === "machineUtilizationEfficiency" && "Machine Efficiency"}
                        {efficiencyMetric === "productionEfficiency" && "Production Efficiency"}
                      </div>
                      <div className="text-2xl font-bold">{overallEfficiencyMetrics[efficiencyMetric]}%</div>
                    </div>
                  ))}
                </>
              )}
            </div>

            <Separator />

            {/* Machine-Specific Efficiency Metrics */}
            <div>
              <div className="mb-2 text-sm font-medium">
                {selectedEfficiencyMetric === "oeeEfficiency" && "Machine-Specific OEE Efficiency"}
                {selectedEfficiencyMetric === "machineUtilizationEfficiency" && "Machine-Specific Utilization Efficiency"}
                {selectedEfficiencyMetric === "productionEfficiency" && "Machine-Specific Production Efficiency"}
              </div>
              <div className="space-y-2">
                {machineEfficiencyMetrics.map((machine) => (
                  <div key={machine.machineId} className="grid grid-cols-2 gap-2">
                    <div className="text-sm">{machine.machineId}</div>
                    <div className="flex items-center gap-2">
                      <Progress value={parseFloat(machine[selectedEfficiencyMetric])} className="h-2" />
                      <span className="text-xs">{machine[selectedEfficiencyMetric]}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>


          </div>
        </TabsContent>
        
        <TabsContent value="inventory" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card className="col-span-2">
              <CardHeader>
                <CardTitle>Inventory Levels</CardTitle>
                <CardDescription>
                  Current stock levels and material usage
                </CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
                <InventoryChart />
              </CardContent>
            </Card>
            {/* <Card>
              <CardHeader>
                <CardTitle>Reorder Alerts</CardTitle>
                <CardDescription>
                  Materials below threshold levels
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[300px] pr-4">
                  {[
                    { name: "Aluminum Sheet 3mm", level: 15, threshold: 20, urgent: true },
                    { name: "Plastic Resin Type B", level: 18, threshold: 25, urgent: true },
                    { name: "Circuit Board v2", level: 32, threshold: 40, urgent: false },
                    { name: "Steel Rod 10mm", level: 28, threshold: 30, urgent: false },
                    { name: "Packaging Material", level: 22, threshold: 30, urgent: false },
                  ].map((material, i) => (
                    <div key={i} className="mb-4">
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{material.name}</div>
                        <Badge 
                          variant={material.urgent ? "destructive" : "outline"}
                          className={ "bg-amber-500/10 text-amber-500"}
                        >
                          {material.urgent ? "Critical" : "Low"}
                        </Badge>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-sm">
                        <div className="text-muted-foreground">
                          {material.level} units (min: {material.threshold})
                        </div>
                        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs">
                          Order
                        </Button>
                      </div>
                      <Progress 
                        value={(material.level / material.threshold) * 100} 
                        className={`mt-2 h-1.5 ${
                          material.level < material.threshold * 0.5 ? "bg-red-500/20" : 
                          "bg-amber-500/20"
                        }`} 
                      />
                      {i < 4 && <Separator className="my-3" />}
                    </div>
                  ))}
                </ScrollArea>
              </CardContent>
            </Card> */}

            <ReorderAlerts />
          </div>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Material Usage</CardTitle>
                <CardDescription>
                  Consumption rates by material type
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { name: "Raw Materials", usage: 68, trend: "up", percent: 2.4 },
                    { name: "Components", usage: 42, trend: "down", percent: 1.2 },
                    { name: "Packaging", usage: 31, trend: "up", percent: 3.7 },
                  ].map((material, i) => (
                    <div key={i}>
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{material.name}</div>
                        <div className="flex items-center">
                          {material.trend === "up" ? (
                            <TrendingUp className="mr-1 h-4 w-4 text-emerald-500" />
                          ) : (
                            <TrendingDown className="mr-1 h-4 w-4 text-red-500" />
                          )}
                          <span className={`text-xs ${
                            material.trend === "up" ? "text-emerald-500" : "text-red-500"
                          }`}>
                            {material.percent}%
                          </span>
                        </div>
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {material.usage} units/day
                      </div>
                      <Progress value={material.usage} max={100} className="mt-2 h-2" />
                      {i < 2 && <Separator className="my-3" />}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader>
                <CardTitle>WIP Inventory</CardTitle>
                <CardDescription>
                  Work in progress by production stage
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { stage: "Initial Assembly", units: 42, value: "$8,400" },
                    { stage: "Component Integration", units: 28, value: "$14,000" },
                    { stage: "Quality Testing", units: 15, value: "$9,750" },
                    { stage: "Final Assembly", units: 23, value: "$18,400" },
                  ].map((wip, i) => (
                    <div key={i}>
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{wip.stage}</div>
                        <div className="text-sm font-medium">{wip.value}</div>
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {wip.units} units
                      </div>
                      <Progress value={wip.units} max={50} className="mt-2 h-2" />
                      {i < 3 && <Separator className="my-3" />}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader>
                <CardTitle>EOQ Analysis</CardTitle>
                <CardDescription>
                  Economic order quantity optimization
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { 
                      material: "Aluminum Sheet 3mm", 
                      current: 100, 
                      recommended: 150, 
                      savings: "$420" 
                    },
                    { 
                      material: "Plastic Resin Type B", 
                      current: 200, 
                      recommended: 175, 
                      savings: "$280" 
                    },
                    { 
                      material: "Circuit Board v2", 
                      current: 50, 
                      recommended: 75, 
                      savings: "$650" 
                    },
                  ].map((item, i) => (
                    <div key={i}>
                      <div className="font-medium">{item.material}</div>
                      <div className="mt-1 grid grid-cols-3 text-sm">
                        <div>
                          <div className="text-muted-foreground">Current</div>
                          <div>{item.current}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Optimal</div>
                          <div className="font-medium text-primary">{item.recommended}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Savings</div>
                          <div className="text-emerald-500">{item.savings}</div>
                        </div>
                      </div>
                      {i < 2 && <Separator className="my-3" />}
                    </div>
                  ))}
                  <Button variant="outline" size="sm" className="mt-2 w-full">
                    <Cog className="mr-2 h-4 w-4" />
                    Apply Optimizations
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        
        <TabsContent value="financial" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card className="col-span-2">
              <CardHeader>
                <CardTitle>Financial Performance</CardTitle>
                <CardDescription>
                  Cost and revenue metrics over time
                </CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
                <FinancialChart />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Cost Breakdown</CardTitle>
                <CardDescription>
                  Manufacturing cost analysis
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { category: "Raw Materials", cost: "$4.82", percent: 38.7 },
                    { category: "Labor", cost: "$3.65", percent: 29.3 },
                    { category: "Overhead", cost: "$2.10", percent: 16.8 },
                    { category: "Packaging", cost: "$1.20", percent: 9.6 },
                    { category: "Shipping", cost: "$0.70", percent: 5.6 },
                  ].map((cost, i) => (
                    <div key={i}>
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{cost.category}</div>
                        <div className="text-sm font-medium">{cost.cost}</div>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-sm">
                        <Progress value={cost.percent} className="h-2 flex-1" />
                        <span className="ml-2 text-xs text-muted-foreground">{cost.percent}%</span>
                      </div>
                      {i < 4 && <Separator className="my-2" />}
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
                <CardDescription>
                  Production volume vs. profitability
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm text-muted-foreground">Break-even Point</div>
                      <div className="text-2xl font-bold">4,250</div>
                      <div className="text-xs text-muted-foreground">units/month</div>
                    </div>
                    <div>
                      <div className="text-sm text-muted-foreground">Current Production</div>
                      <div className="text-2xl font-bold">5,120</div>
                      <div className="text-xs text-muted-foreground">units/month</div>
                    </div>
                  </div>
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Profitability Status</div>
                    <div className="flex items-center space-x-2">
                      <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                      <div className="text-sm">
                        Production is <span className="font-medium text-emerald-500">20.5%</span> above break-even
                      </div>
                    </div>
                    <Progress value={120.5} max={200} className="mt-3 h-2" />
                    <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                      <div>Break-even</div>
                      <div>Current</div>
                      <div>Target</div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader>
                <CardTitle>Cash Flow</CardTitle>
                <CardDescription>
                  30-day cash flow projection
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm text-muted-foreground">Inflow (30d)</div>
                      <div className="text-2xl font-bold">$128.5k</div>
                      <div className="flex items-center text-xs text-emerald-500">
                        <ArrowUp className="mr-1 h-3 w-3" />
                        8.2% vs. last month
                      </div>
                    </div>
                    <div>
                      <div className="text-sm text-muted-foreground">Outflow (30d)</div>
                      <div className="text-2xl font-bold">$104.2k</div>
                      <div className="flex items-center text-xs text-red-500">
                        <ArrowUp className="mr-1 h-3 w-3" />
                        5.7% vs. last month
                      </div>
                    </div>
                  </div>
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Upcoming Payments</div>
                    <div className="space-y-2">
                      {[
                        { name: "Supplier Payment", amount: "$42,800", due: "In 5 days" },
                        { name: "Equipment Lease", amount: "$8,500", due: "In 12 days" },
                        { name: "Utility Bills", amount: "$3,200", due: "In 18 days" },
                      ].map((payment, i) => (
                        <div key={i} className="flex items-center justify-between">
                          <div className="text-sm">{payment.name}</div>
                          <div className="flex items-center space-x-2">
                            <div className="text-sm font-medium">{payment.amount}</div>
                            <div className="text-xs text-muted-foreground">{payment.due}</div>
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
                <CardDescription>
                  AI-suggested optimization opportunities
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { 
                      area: "Material Substitution", 
                      saving: "$0.42/unit", 
                      impact: "High",
                      description: "Replace aluminum components with composite alternatives"
                    },
                    { 
                      area: "Process Optimization", 
                      saving: "$0.28/unit", 
                      impact: "Medium",
                      description: "Reduce cycle time in assembly stage by 12%"
                    },
                    { 
                      area: "Supplier Negotiation", 
                      saving: "$0.15/unit", 
                      impact: "Medium",
                      description: "Consolidate orders with Supplier B for volume discount"
                    },
                  ].map((item, i) => (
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
                        Potential savings: {item.saving}
                      </div>
                      {i < 2 && <Separator className="my-3" />}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        
        <TabsContent value="sales" className="space-y-4">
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
                <CardDescription>
                  Current order processing status
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm text-muted-foreground">New Orders</div>
                      <div className="text-2xl font-bold">24</div>
                      <div className="flex items-center text-xs text-emerald-500">
                        <ArrowUp className="mr-1 h-3 w-3" />
                        12% vs. yesterday
                      </div>
                    </div>
                    <div>
                      <div className="text-sm text-muted-foreground">Processing</div>
                      <div className="text-2xl font-bold">18</div>
                      <div className="flex items-center text-xs text-amber-500">
                        <Clock className="mr-1 h-3 w-3" />
                        Avg. 2.3 days
                      </div>
                    </div>
                  </div>
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Order Pipeline</div>
                    <div className="space-y-2">
                      {[
                        { stage: "New", count: 24, percent: 30 },
                        { stage: "Processing", count: 18, percent: 22.5 },
                        { stage: "Ready to Ship", count: 12, percent: 15 },
                        { stage: "Shipped", count: 26, percent: 32.5 },
                      ].map((stage, i) => (
                        <div key={i} className="grid grid-cols-3 gap-2">
                          <div className="text-sm">{stage.stage}</div>
                          <div className="text-sm">{stage.count}</div>
                          <div className="flex items-center gap-2">
                            <Progress value={stage.percent} className="h-2" />
                            <span className="text-xs">{stage.percent}%</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Sales Forecast</CardTitle>
                <CardDescription>
                  AI-powered 30-day projection
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm text-muted-foreground">Projected Revenue</div>
                      <div className="text-2xl font-bold">$248.5k</div>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      <ArrowUp className="mr-1 h-3 w-3 text-emerald-500" />
                      8.2%
                    </Badge>
                  </div>
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Product Line Forecast</div>
                    <div className="space-y-3">
                      {[
                        { name: "Product Line A", forecast: "$124.2k", growth: 12.5, positive: true },
                        { name: "Product Line B", forecast: "$86.8k", growth: 5.2, positive: true },
                        { name: "Product Line C", forecast: "$37.5k", growth: -2.1, positive: false },
                      ].map((product, i) => (
                        <div key={i}>
                          <div className="flex items-center justify-between">
                            <div className="font-medium">{product.name}</div>
                            <div className="text-sm font-medium">{product.forecast}</div>
                          </div>
                          <div className="mt-1 flex items-center text-xs">
                            {product.positive ? (
                              <ArrowUp className="mr-1 h-3 w-3 text-emerald-500" />
                            ) : (
                              <ArrowDown className="mr-1 h-3 w-3 text-red-500" />
                            )}
                            <span className={product.positive ? "text-emerald-500" : "text-red-500"}>
                              {product.growth}% vs. last month
                            </span>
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
                <CardTitle>Customer Insights</CardTitle>
                <CardDescription>
                  Key customer metrics and analysis
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm text-muted-foreground">Active Customers</div>
                      <div className="text-2xl font-bold">128</div>
                      <div className="flex items-center text-xs text-emerald-500">
                        <ArrowUp className="mr-1 h-3 w-3" />
                        4 new this month
                      </div>
                    </div>
                    <div>
                      <div className="text-sm text-muted-foreground">Avg. Order Value</div>
                      <div className="text-2xl font-bold">$4,280</div>
                      <div className="flex items-center text-xs text-emerald-500">
                        <ArrowUp className="mr-1 h-3 w-3" />
                        6.2% increase
                      </div>
                    </div>
                  </div>
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Top Customers</div>
                    <div className="space-y-2">
                      {[
                        { name: "Acme Industries", revenue: "$42.8k", growth: 15.2 },
                        { name: "TechCorp Solutions", revenue: "$38.5k", growth: 8.7 },
                        { name: "Global Manufacturing", revenue: "$27.2k", growth: 12.1 },
                      ].map((customer, i) => (
                        <div key={i} className="flex items-center justify-between">
                          <div className="text-sm">{customer.name}</div>
                          <div className="flex items-center space-x-2">
                            <div className="text-sm font-medium">{customer.revenue}</div>
                            <div className="flex items-center text-xs text-emerald-500">
                              <ArrowUp className="mr-1 h-3 w-3" />
                              {customer.growth}%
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
                <CardDescription>
                  Conversion metrics and opportunities
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm text-muted-foreground">Pipeline Value</div>
                      <div className="text-2xl font-bold">$1.24M</div>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      <ArrowUp className="mr-1 h-3 w-3 text-emerald-500" />
                      18.5%
                    </Badge>
                  </div>
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Conversion Funnel</div>
                    <div className="space-y-2">
                      {[
                        { stage: "Leads", count: 42, value: "$2.1M", rate: "—" },
                        { stage: "Qualified", count: 28, value: "$1.4M", rate: "66.7%" },
                        { stage: "Proposal", count: 15, value: "$750k", rate: "53.6%" },
                        { stage: "Negotiation", count: 8, value: "$400k", rate: "53.3%" },
                      ].map((stage, i) => (
                        <div key={i} className="grid grid-cols-4 gap-2">
                          <div className="text-sm">{stage.stage}</div>
                          <div className="text-sm">{stage.count}</div>
                          <div className="text-sm">{stage.value}</div>
                          <div className="text-sm">{stage.rate}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        
        <TabsContent value="ai" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card className="col-span-2">
              <CardHeader>
                <CardTitle>AI-Powered Insights</CardTitle>
                <CardDescription>
                  Actionable recommendations based on your data
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* <AIInsightsCard /> */}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Predictive Analytics</CardTitle>
                <CardDescription>
                  AI forecasts and trend analysis
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { 
                      title: "Demand Forecast", 
                      prediction: "15% increase in Product A demand expected next quarter",
                      confidence: 87,
                      action: "Increase production capacity by 10%"
                    },
                    { 
                      title: "Maintenance Prediction", 
                      prediction: "CNC Machine #1 likely to require maintenance within 2 weeks",
                      confidence: 92,
                      action: "Schedule preventive maintenance next week"
                    },
                    { 
                      title: "Inventory Optimization", 
                      prediction: "Current stock levels for Component B will lead to stockout in 18 days",
                      confidence: 84,
                      action: "Place order for 2,000 units this week"
                    },
                  ].map((insight, i) => (
                    <div key={i} className="rounded-lg border bg-card p-4">
                      <div className="flex items-center gap-2">
                        <Brain className="h-5 w-5 text-primary" />
                        <div className="font-medium">{insight.title}</div>
                      </div>
                      <div className="mt-2 text-sm">{insight.prediction}</div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="text-xs text-muted-foreground">
                          Confidence: {insight.confidence}%
                        </div>
                        <Badge variant="outline" className="bg-primary/10 text-primary">
                          AI Prediction
                        </Badge>
                      </div>
                      <Separator className="my-3" />
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-primary" />
                        <div className="text-sm font-medium">Recommended Action:</div>
                      </div>
                      <div className="mt-1 text-sm">{insight.action}</div>
                      <Button variant="outline" size="sm" className="mt-3 w-full">
                        Apply Recommendation
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>SOP Compliance</CardTitle>
                <CardDescription>
                  AI monitoring of standard operating procedures
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm text-muted-foreground">Overall Compliance</div>
                      <div className="text-2xl font-bold">92.7%</div>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      <ArrowUp className="mr-1 h-3 w-3 text-emerald-500" />
                      3.2%
                    </Badge>
                  </div>
                  <Progress value={92.7} className="h-2" />
                  <Separator />
                  <div>
                    <div className="mb-2 text-sm font-medium">Compliance by Area</div>
                    <div className="space-y-3">
                      {[
                        { area: "Quality Control", compliance: 96.8, status: "Compliant" },
                        { area: "Safety Protocols", compliance: 98.2, status: "Compliant" },
                        { area: "Production Process", compliance: 88.5, status: "Needs Review" },
                        { area: "Material Handling", compliance: 91.3, status: "Compliant" },
                      ].map((item, i) => (
                        <div key={i}>
                          <div className="flex items-center justify-between">
                            <div className="font-medium">{item.area}</div>
                            <Badge 
                              variant="outline" 
                              className={
                                item.compliance > 95 
                                  ? "bg-emerald-500/10 text-emerald-500" 
                                  : item.compliance > 90
                                  ? "bg-amber-500/10 text-amber-500"
                                  : "bg-red-500/10 text-red-500"
                              }
                            >
                              {item.status}
                            </Badge>
                          </div>
                          <div className="mt-1 flex items-center gap-2">
                            <Progress value={item.compliance} className="h-2 flex-1" />
                            <span className="text-xs">{item.compliance}%</span>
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
                <CardTitle>Risk Assessment</CardTitle>
                <CardDescription>
                  AI-identified operational risks
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { 
                      risk: "Supply Chain Disruption", 
                      probability: "Medium", 
                      impact: "High",
                      description: "Key supplier facing logistics challenges"
                    },
                    { 
                      risk: "Quality Control Issue", 
                      probability: "Low", 
                      impact: "High",
                      description: "Potential defect in component batch #4582"
                    },
                    { 
                      risk: "Production Bottleneck", 
                      probability: "High", 
                      impact: "Medium",
                      description: "Assembly stage capacity reaching limits"
                    },
                  ].map((risk, i) => (
                    <div key={i} className="rounded-lg border bg-card p-4">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-5 w-5 text-amber-500" />
                        <div className="font-medium">{risk.risk}</div>
                      </div>
                      <div className="mt-2 text-sm">{risk.description}</div>
                      <div className="mt-2 flex items-center gap-4">
                        <div className="flex items-center gap-1">
                          <div className="text-xs text-muted-foreground">Probability:</div>
                          <Badge 
                            variant="outline" 
                            className={
                              risk.probability === "Low" 
                                ? "bg-emerald-500/10 text-emerald-500" 
                                : risk.probability === "Medium"
                                ? "bg-amber-500/10 text-amber-500"
                                : "bg-red-500/10 text-red-500"
                            }
                          >
                            {risk.probability}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1">
                          <div className="text-xs text-muted-foreground">Impact:</div>
                          <Badge 
                            variant="outline" 
                            className={
                              risk.impact === "Low" 
                                ? "bg-emerald-500/10 text-emerald-500" 
                                : risk.impact === "Medium"
                                ? "bg-amber-500/10 text-amber-500"
                                : "bg-red-500/10 text-red-500"
                            }
                          >
                            {risk.impact}
                          </Badge>
                        </div>
                      </div>
                      <Button variant="outline" size="sm" className="mt-3 w-full">
                        View Mitigation Plan
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <div>
                  <CardTitle>AI Assistant</CardTitle>
                  <CardDescription>
                    Ask questions about your manufacturing data
                  </CardDescription>
                </div>
                <Button 
                  variant="outline" 
                  size="icon"
                  onClick={() => setShowChat(!showChat)}
                >
                  <MessageSquare className="h-4 w-4" />
                </Button>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg border bg-card p-4">
                  <div className="flex items-center gap-2">
                    <Brain className="h-5 w-5 text-primary" />
                    <div className="font-medium">NeuraOps Assistant</div>
                  </div>
                  <div className="mt-3 text-sm">
                    Ask me anything about your manufacturing operations, such as:
                  </div>
                  <div className="mt-2 space-y-2">
                    {[
                      "What's causing the drop in OEE today?",
                      "Which products have the highest profit margin?",
                      "When should we order more raw materials?",
                      "How can we reduce production costs?"
                    ].map((question, i) => (
                      <div 
                        key={i} 
                        className="cursor-pointer rounded-md bg-muted/50 px-3 py-2 text-sm hover:bg-muted"
                        onClick={() => {
                          setShowChat(true);
                          toast({
                            title: "Question submitted",
                            description: `"${question}" sent to AI assistant`,
                          });
                        }}
                      >
                        {question}
                      </div>
                    ))}
                  </div>
                  <Button className="mt-4 w-full" onClick={() => setShowChat(true)}>
                    <MessageSquare className="mr-2 h-4 w-4" />
                    Open AI Chat
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
      
      {showChat && (
        <ChatAssistant onClose={() => setShowChat(false)} />
      )}
    </div>
  );
}
