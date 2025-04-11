import { useEffect, useState } from 'react';
import { ProductProduction, Product } from './productionType';
import { fetchProductProductions, fetchProducts } from './productionApi';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

export function ProductProductions() {
  const [productProductions, setProductProductions] = useState<ProductProduction[]>([]);
  const [products, setProducts] = useState<Record<string, Product>>({});
  const [materialUsage, setMaterialUsage] = useState<any>({});
  const [dailyUsage, setDailyUsage] = useState<any>({});

  useEffect(() => {
    const loadData = async () => {
      try {
        const [productionsData, productsData, usageData] = await Promise.all([
          fetchProductProductions(),
          fetchProducts(),
          fetch(`http://localhost:3000/api/v1/productproduction/productproductionusage`).then(res => res.json())
        ]);
        
        setProductProductions(productionsData.productions);
        
        const productsMap = productsData.products.reduce((acc: Record<string, Product>, product: Product) => {
          acc[product._id] = product;
          return acc;
        }, {});
        setProducts(productsMap);

        setMaterialUsage(usageData.rawMaterialUsage || {});
        setDailyUsage(usageData.dailyRawMaterialUsage || {});
      } catch (error) {
        console.error('Error loading data:', error);
      }
    };
    loadData();
  }, []);

  const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884D8'];

  const productionsByProduct = productProductions.reduce((acc: any, curr) => {
    const productName = products[curr.productId]?.productName || 'Unknown';
    if (!acc[productName]) {
      acc[productName] = {
        totalUnits: 0,
        goodUnits: 0,
        scrapUnits: 0,
      };
    }
    acc[productName].totalUnits += curr.totalUnitsProduced;
    acc[productName].goodUnits += curr.goodUnitsProduced;
    acc[productName].scrapUnits += curr.scrapUnits;
    return acc;
  }, {});

  const productionChartData = Object.entries(productionsByProduct).map(([name, data]: [string, any]) => ({
    name,
    ...data,
  }));

  return (
    <div className="space-y-6 w-screen">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold">Product Productions</h1>
      </div>

      <Tabs defaultValue="records" className="space-y-4">
        <TabsList>
          <TabsTrigger value="records">Production Records</TabsTrigger>
          <TabsTrigger value="analysis">Production Analysis</TabsTrigger>
          <TabsTrigger value="materials">Material Usage</TabsTrigger>
        </TabsList>

        <TabsContent value="records">
          <Card>
            <CardHeader>
              <CardTitle>Production Records by Product</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Total Units</TableHead>
                    <TableHead>Good Units</TableHead>
                    <TableHead>Scrap Units</TableHead>
                    <TableHead>Efficiency</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {productProductions.map((production) => (
                    <TableRow key={production._id}>
                      <TableCell>
                        {products[production.productId]?.productName || 'Unknown Product'}
                      </TableCell>
                      <TableCell>{production.totalUnitsProduced}</TableCell>
                      <TableCell>{production.goodUnitsProduced}</TableCell>
                      <TableCell>{production.scrapUnits}</TableCell>
                      <TableCell>
                        {((production.goodUnitsProduced / production.totalUnitsProduced) * 100).toFixed(2)}%
                      </TableCell>
                      <TableCell>
                        {new Date(production.createdAt).toLocaleDateString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="analysis">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Production Distribution by Product</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={productionChartData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="goodUnits" fill="#2563eb" name="Good Units" />
                      <Bar dataKey="scrapUnits" fill="#dc2626" name="Scrap Units" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Production Quality Distribution</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={productionChartData}
                        dataKey="goodUnits"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={100}
                        label
                      >
                        {productionChartData.map((entry: any, index: number) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="materials">
          <Card>
            <CardHeader>
              <CardTitle>Raw Material Usage Analysis</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                <div>
                  <h3 className="text-lg font-semibold mb-4">Daily Average Usage</h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Material</TableHead>
                        <TableHead>Average Daily Usage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {Object.entries(dailyUsage).map(([materialId, data]: [string, any]) => (
                        <TableRow key={materialId}>
                          <TableCell>{data.rawMaterialName}</TableCell>
                          <TableCell>{data.averageUsed.toFixed(2)} units</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-4">Historical Usage by Date</h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Material</TableHead>
                        <TableHead>Total Used</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {Object.entries(materialUsage).map(([date, materials]: [string, any]) => (
                        Object.entries(materials).map(([materialId, data]: [string, any]) => (
                          <TableRow key={`${date}-${materialId}`}>
                            <TableCell>{new Date(date).toLocaleDateString()}</TableCell>
                            <TableCell>{data.rawMaterialName}</TableCell>
                            <TableCell>{data.totalUsed.toFixed(2)} units</TableCell>
                          </TableRow>
                        ))
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}