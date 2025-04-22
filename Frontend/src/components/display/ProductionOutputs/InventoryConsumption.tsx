import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

export function InventoryConsumption() {
  const [inventoryData, setInventoryData] = useState({
    materialPerUnit: 0,
    variance: 0,
    scrapPercent: 0,
    materials: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/inventory');
        setInventoryData(response.data);
      } catch (error) {
        console.error('Error fetching inventory data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-4">
        <div>
          <h3 className="font-medium mb-2">Material per Unit</h3>
          <div className="text-2xl font-bold text-blue-500">
            {inventoryData.materialPerUnit.toFixed(2)} kg
          </div>
        </div>

        <div>
          <h3 className="font-medium mb-2">Variance</h3>
          <div className="text-2xl font-bold text-yellow-500">
            {inventoryData.variance.toFixed(1)}%
          </div>
        </div>

        <div>
          <h3 className="font-medium mb-2">Scrap %</h3>
          <div className="text-2xl font-bold text-red-500">
            {inventoryData.scrapPercent.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="font-medium">Material Status</h3>
        <div className="space-y-3">
          {inventoryData.materials.map((material, index) => (
            <div key={index} className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-medium">{material.name}</span>
                <Badge variant={material.stock > material.minStock ? 'success' : 'destructive'}>
                  {material.stock > material.minStock ? 'In Stock' : 'Low Stock'}
                </Badge>
              </div>
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>Current: {material.stock} units</span>
                <span>Min: {material.minStock} units</span>
              </div>
              <Progress 
                value={(material.stock / material.maxStock) * 100} 
                className="h-2"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}