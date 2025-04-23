import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Users, Clock, AlertTriangle, DollarSign } from 'lucide-react';

interface ManualJobKPI {
  manualLaborProductivity: number;
  scrapPercent: number;
  reworkPercent: number;
  avgTimePerUnit: number;
  totalCostImpact: number;
}

interface JobBreakdown extends ManualJobKPI {
  manualJobId: string;
  productId: string;
  productType: string;
  costImpact: number;
}

interface ManualJobData {
  overall: ManualJobKPI;
  breakdown: JobBreakdown[];
}

interface MetricCardProps {
  title: string;
  value: number;
  icon: React.ElementType;
  suffix?: string;
}

export default function ManualJobProductionInsights() {
  const [data, setData] = useState<ManualJobData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/production-insights/manualjob-insights');
        setData(response.data);
        setError(null);
      } catch (err) {
        setError('Failed to fetch manual job insights');
        console.error('Error:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const MetricCard = ({ title, value, icon: Icon, suffix = '' }: MetricCardProps) => (
    <Card>
      <CardContent className="flex items-center p-4">
        <div className="bg-primary/10 p-2 rounded-full mr-3">
          <Icon className="h-5 w-5 text-primary" />
        </div>
        <div>
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <h3 className="text-xl font-bold">{value.toFixed(2)}{suffix}</h3>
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

  if (error || !data) {
    return (
      <Card className="bg-destructive/10">
        <CardContent className="flex items-center gap-2 p-4">
          <AlertTriangle className="h-5 w-5 text-destructive" />
          <p className="text-destructive">{error || 'Failed to load manual job insights'}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Labor Productivity"
          value={data.overall.manualLaborProductivity}
          icon={Users}
          suffix=" units/min"
        />
        <MetricCard
          title="Average Time per Unit"
          value={data.overall.avgTimePerUnit}
          icon={Clock}
          suffix=" mins"
        />
        <MetricCard
          title="Total Cost Impact"
          value={data.overall.totalCostImpact}
          icon={DollarSign}
          suffix=" ₹"
        />
        <Card>
          <CardContent className="p-4">
            <h4 className="text-sm font-medium text-muted-foreground mb-2">Quality Metrics</h4>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span>Scrap Rate</span>
                  <span>{data.overall.scrapPercent.toFixed(1)}%</span>
                </div>
                <Progress value={data.overall.scrapPercent} className="h-2" />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span>Rework Rate</span>
                  <span>{data.overall.reworkPercent.toFixed(1)}%</span>
                </div>
                <Progress value={data.overall.reworkPercent} className="h-2" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Job Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4">
            {data.breakdown.map((job, index) => (
              <Card key={index} className="bg-muted/50">
                <CardContent className="p-4">
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <h4 className="font-medium">Job Details</h4>
                      <p className="text-sm text-muted-foreground">ID: {job.manualJobId}</p>
                      <p className="text-sm text-muted-foreground">Product: {job.productId} ({job.productType})</p>
                    </div>
                    <div>
                      <h4 className="font-medium">Performance</h4>
                      <p className="text-sm text-muted-foreground">
                        Productivity: {job.manualLaborProductivity.toFixed(2)} units/min
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Avg Time: {job.avgTimePerUnit.toFixed(2)} mins
                      </p>
                    </div>
                    <div>
                      <h4 className="font-medium">Quality & Cost</h4>
                      <p className="text-sm text-muted-foreground">
                        Scrap: {job.scrapPercent.toFixed(1)}% | Rework: {job.reworkPercent.toFixed(1)}%
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Cost Impact: ₹{job.costImpact.toFixed(2)}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}