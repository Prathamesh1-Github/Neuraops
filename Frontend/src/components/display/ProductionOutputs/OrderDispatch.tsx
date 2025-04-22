import { useEffect, useState } from 'react';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

export function OrderDispatch() {
  const [dispatchData, setDispatchData] = useState({
    completion: 0,
    delay: 0,
    orders: []
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('http://localhost:3000/api/v1/productionoutput/dispatch');
        setDispatchData(response.data);
      } catch (error) {
        console.error('Error fetching dispatch data:', error);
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
          <h3 className="font-medium mb-2">Completion Rate</h3>
          <div className="text-2xl font-bold text-green-500">
            {dispatchData.completion.toFixed(1)}%
          </div>
          <Progress value={dispatchData.completion} className="mt-2" />
        </div>

        <div>
          <h3 className="font-medium mb-2">Delay Rate</h3>
          <div className="text-2xl font-bold text-red-500">
            {dispatchData.delay.toFixed(1)}%
          </div>
          <Progress value={dispatchData.delay} className="mt-2" />
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="font-medium">Recent Orders</h3>
        <div className="space-y-3">
          {dispatchData.orders.map((order, index) => (
            <div key={index} className="flex items-center justify-between p-3 bg-muted rounded-lg">
              <div>
                <div className="font-medium">Order #{order.id}</div>
                <div className="text-sm text-muted-foreground">
                  Due: {new Date(order.dueDate).toLocaleDateString()}
                </div>
              </div>
              <div className="text-right">
                <Badge variant={
                  order.status === 'Completed' ? 'success' :
                  order.status === 'Delayed' ? 'destructive' :
                  'warning'
                }>
                  {order.status}
                </Badge>
                <div className="text-sm text-muted-foreground mt-1">
                  {order.completion}% Complete
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}