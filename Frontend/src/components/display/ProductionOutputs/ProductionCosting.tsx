import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export function ProductionCosting() {
  const [costData, setcostData] = useState({
    costPerUnit: 0,
    costPerRework: 0,
    scrapCost: 0,
    energyCost: 0,
    overtimeCost: 0
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/costing');
        setcostData(response.data);
      } catch (error) {
        console.error('Error fetching cost data:', error);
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
          <h3 className="font-medium mb-2">Cost per Unit</h3>
          <div className="text-2xl font-bold text-blue-500">
            ${costData.costPerUnit.toFixed(2)}
          </div>
        </div>

        <div>
          <h3 className="font-medium mb-2">Rework Cost</h3>
          <div className="text-2xl font-bold text-yellow-500">
            ${costData.costPerRework.toFixed(2)}
          </div>
        </div>
      </div>

      <div className="space-y-4 mt-4">
        <div>
          <div className="flex justify-between mb-2">
            <span className="font-medium">Scrap Cost</span>
            <span>${costData.scrapCost.toFixed(2)}</span>
          </div>
          <Progress value={(costData.scrapCost / 1000) * 100} className="h-2" />
        </div>

        <div>
          <div className="flex justify-between mb-2">
            <span className="font-medium">Energy Cost</span>
            <span>${costData.energyCost.toFixed(2)}</span>
          </div>
          <Progress value={(costData.energyCost / 1000) * 100} className="h-2" />
        </div>

        <div>
          <div className="flex justify-between mb-2">
            <span className="font-medium">Overtime Cost</span>
            <span>${costData.overtimeCost.toFixed(2)}</span>
          </div>
          <Progress value={(costData.overtimeCost / 1000) * 100} className="h-2" />
        </div>
      </div>
    </div>
  );
}