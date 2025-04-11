import { useEffect, useState } from 'react';
import { Product } from './productionType';
import { fetchProducts } from './productionApi';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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

export function Products() {
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    const loadProducts = async () => {
      const data = await fetchProducts();
      setProducts(data.products);
    };
    loadProducts();
  }, []);

  const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884D8'];

  const categoryData = products.reduce((acc: any, product) => {
    if (!acc[product.productCategory]) {
      acc[product.productCategory] = {
        count: 0,
        totalStock: 0,
        averagePrice: 0,
      };
    }
    acc[product.productCategory].count += 1;
    acc[product.productCategory].totalStock += product.currentStock;
    acc[product.productCategory].averagePrice += product.sellingPrice;
    return acc;
  }, {});

  Object.keys(categoryData).forEach((category) => {
    categoryData[category].averagePrice /= categoryData[category].count;
  });

  const chartData = Object.entries(categoryData).map(([category, data]: [string, any]) => ({
    name: category,
    ...data,
  }));

  return (
    <div className="space-y-6 w-screen">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold">Products</h1>
      </div>

      <Tabs defaultValue="inventory" className="space-y-4">
        <TabsList>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="analysis">Analysis</TabsTrigger>
        </TabsList>

        <TabsContent value="inventory">
          <Card>
            <CardHeader>
              <CardTitle>Product Inventory</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead>Stock</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => (
                    <TableRow key={product._id}>
                      <TableCell>{product.productId}</TableCell>
                      <TableCell>{product.productName}</TableCell>
                      <TableCell>{product.productCategory}</TableCell>
                      <TableCell>{product.productSKU}</TableCell>
                      <TableCell>${product.sellingPrice.toFixed(2)}</TableCell>
                      <TableCell>{product.currentStock}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            product.currentStock > product.reorderPoint
                              ? 'default'
                              : product.currentStock <= product.minimumStockLevel
                              ? 'destructive'
                              : 'secondary'
                          }
                        >
                          {product.currentStock > product.reorderPoint
                            ? 'In Stock'
                            : product.currentStock <= product.minimumStockLevel
                            ? 'Critical'
                            : 'Low Stock'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="categories">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Category Distribution</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartData}
                        dataKey="count"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={100}
                        label
                      >
                        {chartData.map((entry: any, index: number) => (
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

            <Card>
              <CardHeader>
                <CardTitle>Stock by Category</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="totalStock" fill="#2563eb" name="Total Stock" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="analysis">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Stock Level Analysis</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead>Total Products</TableHead>
                      <TableHead>Average Price</TableHead>
                      <TableHead>Total Stock</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {chartData.map((category: any) => (
                      <TableRow key={category.name}>
                        <TableCell>{category.name}</TableCell>
                        <TableCell>{category.count}</TableCell>
                        <TableCell>${category.averagePrice.toFixed(2)}</TableCell>
                        <TableCell>{category.totalStock}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Inventory Health</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {products.map((product) => (
                    <div key={product._id} className="space-y-2">
                      <div className="flex justify-between">
                        <span>{product.productName}</span>
                        <span className="font-bold">
                          {((product.currentStock / product.reorderPoint) * 100).toFixed(2)}%
                        </span>
                      </div>
                      <div className="h-2 bg-gray-200 rounded-full">
                        <div
                          className={`h-2 rounded-full ${
                            product.currentStock > product.reorderPoint
                              ? 'bg-green-600'
                              : product.currentStock <= product.minimumStockLevel
                              ? 'bg-red-600'
                              : 'bg-yellow-600'
                          }`}
                          style={{
                            width: `${Math.min(
                              (product.currentStock / product.reorderPoint) * 100,
                              100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}