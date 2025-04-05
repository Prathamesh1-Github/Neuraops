import { useState, useEffect } from 'react';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Plus, Search } from 'lucide-react';

export function RawMaterials() {
    const [materials, setMaterials] = useState([]);
    const [search, setSearch] = useState('');

    useEffect(() => {
        fetch('/api/v1/inventory/raw-materials')
            .then((res) => res.json())
            .then(setMaterials);
    }, []);

    return (
        <div className="p-8">
            <div className="flex justify-between items-center mb-6">
                <h1 className="text-4xl font-bold">Raw Materials Inventory</h1>
                <Dialog>
                    <DialogTrigger asChild>
                        <Button>
                            <Plus className="mr-2 h-4 w-4" /> Add Material
                        </Button>
                    </DialogTrigger>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Add New Raw Material</DialogTitle>
                        </DialogHeader>
                        {/* Add form here */}
                    </DialogContent>
                </Dialog>
            </div>

            <div className="flex items-center space-x-2 mb-6">
                <div className="relative flex-1">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search materials..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-8"
                    />
                </div>
            </div>

            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Material Name</TableHead>
                        <TableHead>Current Stock</TableHead>
                        <TableHead>Safety Level</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Lead Time</TableHead>
                        <TableHead>Actions</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {materials.map((material: any) => (
                        <TableRow key={material._id}>
                            <TableCell>{material.rawMaterialName}</TableCell>
                            <TableCell>{material.currentStockLevel}</TableCell>
                            <TableCell>{material.safetyStockLevel}</TableCell>
                            <TableCell>
                                {material.currentStockLevel <= material.reorderPoint ? (
                                    <span className="text-red-500">Low Stock</span>
                                ) : (
                                    <span className="text-green-500">In Stock</span>
                                )}
                            </TableCell>
                            <TableCell>{material.leadTime} days</TableCell>
                            <TableCell>
                                <Button variant="outline" size="sm">
                                    View Details
                                </Button>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
}