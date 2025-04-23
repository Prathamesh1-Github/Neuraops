import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Gauge, Settings, AlertCircle, Activity } from 'lucide-react';

interface MachineKPI {
  oee: number;
  availability: number;
  performance: number;
  quality: number;
  downtimePercent: number;
  cycleTimeUtilization: number;
  energyCostPerUnit: number;
}

interface MachineData {
  overall: MachineKPI;
  machineSpecific: (MachineKPI & { machineId: string })[];
}

interface StatCardProps {
  title: string;
  value: number;
  icon: React.ElementType;
  suffix?: string;
}

interface MachineMetricsProps {
  data: MachineKPI;
  title: string;
}

export default function MachineProductionInsights() {
  const [kpis, setKpis] = useState<MachineData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/production-insights/machine-insights');
        setKpis(response.data);
        setError(null);
      } catch (err) {
        setError('Failed to fetch machine insights');
        console.error('Error fetching KPIs:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const StatCard = ({ title, value, icon: Icon, suffix = '%' }: StatCardProps) => (
    <Card>
      <CardContent className="flex items-center p-6">
        <div className="bg-primary/10 p-3 rounded-full mr-4">
          <Icon className="h-6 w-6 text-primary" />
        </div>
        <div>
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <h3 className="text-2xl font-bold">{value.toFixed(1)}{suffix}</h3>
        </div>
      </CardContent>
    </Card>
  );

  const MachineMetrics = ({ data, title }: MachineMetricsProps) => (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings className="h-5 w-5" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <StatCard
            title="OEE Score"
            value={data.oee}
            icon={Gauge}
          />
          <StatCard
            title="Availability"
            value={data.availability}
            icon={Activity}
          />
          <StatCard
            title="Performance"
            value={data.performance}
            icon={Activity}
          />
          
          <div className="space-y-4">
            <h4 className="text-sm font-medium text-muted-foreground">Quality Rate</h4>
            <Progress value={data.quality} className="h-2" />
            <p className="text-sm text-muted-foreground">{data.quality.toFixed(1)}%</p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Downtime</p>
              <span className="text-sm text-muted-foreground">{data.downtimePercent.toFixed(1)}%</span>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Cycle Time Util.</p>
              <span className="text-sm text-muted-foreground">{data.cycleTimeUtilization.toFixed(2)}</span>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Energy Cost/Unit</p>
              <span className="text-sm text-muted-foreground">₹{data.energyCostPerUnit.toFixed(3)}</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (error || !kpis) {
    return (
      <Card className="bg-destructive/10">
        <CardContent className="flex items-center gap-2 p-4">
          <AlertCircle className="h-5 w-5 text-destructive" />
          <p className="text-destructive">{error || 'Failed to load machine insights'}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <MachineMetrics data={kpis.overall} title="Overall Machine Performance" />
      
      <div className="grid gap-6 md:grid-cols-2">
        {kpis.machineSpecific.map((machine) => (
          <MachineMetrics
            key={machine.machineId}
            data={machine}
            title={`Machine ${machine.machineId}`}
          />
        ))}
      </div>
    </div>
  );
}