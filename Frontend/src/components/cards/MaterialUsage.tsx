import { useEffect, useState } from "react";
import axios from "axios";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { TrendingUp, TrendingDown } from "lucide-react";

interface RawMaterialUsage {
    averageUsed: number;
    rawMaterialName: string;
}

const MaterialUsage = () => {
    const [materials, setMaterials] = useState<{ id: string; name: string; usage: number; trend: "up" | "down"; percent: number }[]>([]);
    const [loading, setLoading] = useState<boolean>(true);

    useEffect(() => {
        axios.get("http://localhost:3000/api/v1/productproduction/productproductionusage")
            .then(response => {
                const rawMaterialData: Record<string, RawMaterialUsage> = response.data.dailyRawMaterialUsage;
                
                const formattedMaterials = Object.entries(rawMaterialData).map(([id, data]) => ({
                    id,
                    name: data.rawMaterialName,
                    usage: data.averageUsed,
                    trend: Math.random() > 0.5 ? "up" : "down", // Random trend for UI effect
                    percent: parseFloat((Math.random() * 5).toFixed(1)) // Random percentage change
                }));
                
                setMaterials(formattedMaterials);
            })
            .catch(error => console.error("Error fetching material usage data:", error))
            .finally(() => setLoading(false));
    }, []);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Material Usage</CardTitle>
                <CardDescription>Consumption rates by material type</CardDescription>
            </CardHeader>
            <CardContent>
                {loading ? (
                    <p>Loading...</p>
                ) : (
                    <div className="space-y-4">
                        {materials.map((material, i) => (
                            <div key={material.id}>
                                <div className="flex items-center justify-between">
                                    <div className="font-medium">{material.name}</div>
                                    <div className="flex items-center">
                                        {material.trend === "up" ? (
                                            <TrendingUp className="mr-1 h-4 w-4 text-emerald-500" />
                                        ) : (
                                            <TrendingDown className="mr-1 h-4 w-4 text-red-500" />
                                        )}
                                        <span className={`text-xs ${material.trend === "up" ? "text-emerald-500" : "text-red-500"}`}>
                                            {material.percent}%
                                        </span>
                                    </div>
                                </div>
                                <div className="mt-1 text-sm text-muted-foreground">
                                    {material.usage} units/day
                                </div>
                                <Progress value={Math.min(material.usage, 100)} max={100} className="mt-2 h-2" />
                                {i < materials.length - 1 && <Separator className="my-3" />}
                            </div>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    );
};

export default MaterialUsage;
