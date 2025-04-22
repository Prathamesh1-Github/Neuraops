import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function MaintenanceLog() {
  const [maintenanceData, setMaintenanceData] = useState({
    mttr: 0,
    mtbf: 0,
    recentMaintenance: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/maintenance');
        setMaintenanceData(response.data);
      } catch (error) {
        console.error('Error fetching maintenance data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <h3 className="font-medium mb-2">MTTR</h3>
          <div className="text-2xl font-bold text-blue-500">
            {maintenanceData.mttr.toFixed(1)} hrs
          </div>
        </div>

        <div>
          <h3 className="font-medium mb-2">MTBF</h3>
          <div className="text-2xl font-bold text-green-500">
            {maintenanceData.mtbf.toFixed(1)} hrs
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="font-medium">Recent Maintenance</h3>
        <div className="space-y-3">
          {maintenanceData.recentMaintenance.map((item, index) => (
            <div key={index} className="flex items-center justify-between p-3 bg-muted rounded-lg">
              <div>
                <div className="font-medium">{item.machine}</div>
                <div className="text-sm text-muted-foreground">{item.description}</div>
              </div>
              <Badge variant={item.status === 'Completed' ? 'success' : 'warning'}>
                {item.status}
              </Badge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}




