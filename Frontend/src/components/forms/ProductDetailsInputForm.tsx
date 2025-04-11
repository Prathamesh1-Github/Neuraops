import { useState, useEffect, ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { ArrowLeft, Save } from 'lucide-react';

import { DndContext, closestCenter } from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    useSortable,
    verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface ProductForm {
    productId: string;
    productName: string;
    productCategory: string;
    productSKU: string;
    productVariant: string;
    sellingPrice: number;
    batchSize: number;
    productWeight: number;
    totalMaterialCost: number;
    laborCost: number;
    machineCost: number;
    overheadCost: number;
    totalProductionCost: number;
    profitMargin: number;
    finalSellingPrice: number;
    currentStock: number;
    minimumStockLevel: number;
    reorderPoint: number;
    leadTime: number;
    qualityCheckRequired: boolean;
    inspectionCriteria: string;
    defectTolerance: number;
    rawMaterials: { rawMaterialId: string; quantity: number }[];
    machines: { machineId: string; cycleTime: number }[];
    cycleTime: number;

    manualJobs: { jobId: string; expectedTimePerUnit: number }[];
    productionWorkflow: { type: 'machine' | 'manual'; refId: string; stepName: string; order: number }[];

}

const fieldGroups = {
    productDetails: [
        { label: "Product ID", key: "productId", type: "string" },
        { label: "Product Name", key: "productName", type: "string" },
        { label: "Product Category", key: "productCategory", type: "string" },
        { label: "Product SKU", key: "productSKU", type: "string" },
        { label: "Product Variant", key: "productVariant", type: "string" },
        { label: "Selling Price (₹)", key: "sellingPrice", type: "number" },
        { label: "Production Batch Size", key: "batchSize", type: "number" },
        { label: "Product Weight (grams/Kg)", key: "productWeight", type: "number" }
    ],
    costingDetails: [
        { label: "Total Material Cost (₹)", key: "totalMaterialCost", type: "number" },
        { label: "Labor Cost per Unit (₹)", key: "laborCost", type: "number" },
        { label: "Machine Cost per Unit (₹)", key: "machineCost", type: "number" },
        { label: "Overhead Cost per Unit (₹)", key: "overheadCost", type: "number" },
        { label: "Total Production Cost (₹)", key: "totalProductionCost", type: "number" },
        { label: "Profit Margin (%)", key: "profitMargin", type: "number" },
        { label: "Final Selling Price per Unit (₹)", key: "finalSellingPrice", type: "number" }
    ],
    inventoryDetails: [
        { label: "Current Stock Available", key: "currentStock", type: "number" },
        { label: "Minimum Stock Level", key: "minimumStockLevel", type: "number" },
        { label: "Reorder Point", key: "reorderPoint", type: "number" },
        { label: "Lead Time (Days)", key: "leadTime", type: "number" }
    ],
    qualityControl: [
        { label: "Quality Check Required?", key: "qualityCheckRequired", type: "boolean" },
        { label: "Inspection Criteria", key: "inspectionCriteria", type: "string" },
        { label: "Defect Tolerance (%)", key: "defectTolerance", type: "number" }
    ]
};

export function ProductDetailsInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [formData, setFormData] = useState<ProductForm>({
        productId: '',
        productName: '',
        productCategory: '',
        productSKU: '',
        productVariant: '',
        sellingPrice: 0,
        batchSize: 0,
        productWeight: 0,
        totalMaterialCost: 0,
        laborCost: 0,
        machineCost: 0,
        overheadCost: 0,
        totalProductionCost: 0,
        profitMargin: 0,
        finalSellingPrice: 0,
        currentStock: 0,
        minimumStockLevel: 0,
        reorderPoint: 0,
        leadTime: 0,
        qualityCheckRequired: false,
        inspectionCriteria: '',
        defectTolerance: 0,
        rawMaterials: [],
        machines: [],
        cycleTime: 0,

        manualJobs: [], // ✅ Add this
        productionWorkflow: [], // ✅ Add this
    });

    const [rawMaterials, setRawMaterials] = useState<any[]>([]);
    const [machines, setMachines] = useState<any[]>([]);
    const [selectedMaterial, setSelectedMaterial] = useState<string>('');
    const [materialQuantity, setMaterialQuantity] = useState<number>(1);

    const [selectedMachine, setSelectedMachine] = useState<string>('');
    const [machineCycleTime, setMachineCycleTime] = useState<number>(0);

    const [manualJobs, setManualJobs] = useState<any[]>([]);


    const [selectedManualJob, setSelectedManualJob] = useState('');
    const [manualTimePerUnit, setManualTimePerUnit] = useState(0);
    const [workflowSteps, setWorkflowSteps] = useState<any[]>([]);


    useEffect(() => {
        async function fetchData() {
            try {
                const [rawRes, machineRes, manualRes] = await Promise.all([
                    axios.get('http://localhost:3000/api/v1/rawmaterial'),
                    axios.get('http://localhost:3000/api/v1/machine'),
                    axios.get('http://localhost:3000/api/v1/manualjob')
                ]);
                setRawMaterials(rawRes.data.rawMaterials);
                setMachines(machineRes.data.machines);
                setManualJobs(manualRes.data.jobs);
            } catch (error) {
                toast({ title: "Error fetching data", description: "Could not load data", variant: "destructive" });
            }
        }
        fetchData();
    }, [toast]);


    function SortableItem({ id, stepName, index, onRemove }: any) {
        const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });

        const style = {
            transform: CSS.Transform.toString(transform),
            transition,
        };

        return (
            <li ref={setNodeRef} style={style} {...attributes} {...listeners} className="flex justify-between items-center p-2 border rounded">
                <span>{stepName}</span>
                <Button size="sm" variant="destructive" onClick={() => onRemove(index)}>Remove</Button>
            </li>
        );
    }

    const [totalWorkflowTime, setTotalWorkflowTime] = useState(0);

    const handleRemoveWorkflowStep = (index: number) => {
        setWorkflowSteps(prev => {
            const updated = prev.filter((_, i) => i !== index).map((step, i) => ({ ...step, order: i + 1 }));
            return updated;
        });
    };

    const handleDragEnd = (event: any) => {
        const { active, over } = event;
        if (active.id !== over.id) {
            setWorkflowSteps((prev) => {
                const oldIndex = prev.findIndex(i => i.refId === active.id);
                const newIndex = prev.findIndex(i => i.refId === over.id);
                const newSteps = arrayMove(prev, oldIndex, newIndex).map((step, i) => ({ ...step, order: i + 1 }));
                return newSteps;
            });
        }
    };

    useEffect(() => {
        let totalTime = 0;
        for (const step of workflowSteps) {
            if (step.type === 'manual') {
                const matched = formData.manualJobs?.find(j => j.jobId === step.refId);
                if (matched) totalTime += matched.expectedTimePerUnit || 0;
            }
            if (step.type === 'machine') {
                const matched = formData.machines?.find(m => m.machineId === step.refId || m === step.refId);
                if (matched && matched.cycleTime) totalTime += matched.cycleTime;
            }
        }
        setTotalWorkflowTime(totalTime);
    }, [workflowSteps, formData.manualJobs, formData.machines]);


    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof ProductForm) => {
        const { value, type } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === "number" ? (value ? Number(value) : 0) : value
        }));
    };

    const handleMaterialChange = () => {
        if (!selectedMaterial) return;
        console.log(formData)
        setFormData((prev) => ({
            ...prev,
            rawMaterials: [...prev.rawMaterials, { rawMaterialId: selectedMaterial, quantity: materialQuantity }]
        }));
        setSelectedMaterial('');
        setMaterialQuantity(1);
    };

    const handleMachineChange = () => {
        if (!selectedMachine) return;
        setFormData((prev) => ({
            ...prev,
            machines: [...prev.machines, { machineId: selectedMachine, cycleTime: machineCycleTime }]
        }));
        setSelectedMachine('');
        setMachineCycleTime(0);
    };


    // Add manual job
    const handleAddManualJob = () => {
        if (!selectedManualJob) return;
        setFormData((prev) => ({
            ...prev,
            manualJobs: [...(prev.manualJobs || []), {
                jobId: selectedManualJob,
                expectedTimePerUnit: manualTimePerUnit
            }]
        }));
        setSelectedManualJob('');
        setManualTimePerUnit(0);
    };

    // Add workflow
    const handleAddToWorkflow = (type: 'machine' | 'manual', refId: string, stepName: string) => {
        setWorkflowSteps(prev => [...prev, {
            type,
            refId,
            stepName,
            order: prev.length + 1
        }]);
    };



    // Save with workflow
    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            const fullForm = {
                ...formData,
                productionWorkflow: workflowSteps
            };
            await axios.post('http://localhost:3000/api/v1/product', fullForm);
            toast({ title: "Product saved successfully", description: "Product data has been stored." });
            navigate('/');
        } catch (error) {
            toast({ title: "Error saving product", description: "Please try again.", variant: "destructive" });
        }
    };


    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Product Details Entry</h1>
                <Button variant="outline" onClick={() => navigate('/')}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="productDetails" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-4">
                        {Object.keys(fieldGroups).map(tabKey => (
                            <TabsTrigger key={tabKey} value={tabKey}>{tabKey.replace(/([A-Z])/g, ' $1').trim()}</TabsTrigger>
                        ))}
                        <TabsTrigger value="rawMaterials">Raw Materials</TabsTrigger>
                        <TabsTrigger value="production">Production</TabsTrigger>

                        <TabsTrigger value="manualJobs">Manual Jobs</TabsTrigger>
                        <TabsTrigger value="workflow">Production Workflow</TabsTrigger>
                    </TabsList>

                    {Object.entries(fieldGroups).map(([tabKey, fields]) => (
                        <TabsContent key={tabKey} value={tabKey}>
                            <Card>
                                <CardHeader><CardTitle>{tabKey.replace(/([A-Z])/g, ' $1').trim()}</CardTitle></CardHeader>
                                <CardContent className="grid grid-cols-2 gap-4">
                                    {fields.map(({ label, key, type }) => (
                                        <div key={key}>
                                            <Label>{label}</Label>
                                            <Input type={type} value={formData[key]} onChange={(e) => handleInputChange(e, key)} />
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        </TabsContent>
                    ))}

                    <TabsContent value="rawMaterials">
                        <Card>
                            <CardHeader><CardTitle>Raw Materials Required</CardTitle></CardHeader>
                            <CardContent className="space-y-4">
                                {/* Display added raw materials */}
                                {formData.rawMaterials.length > 0 && (
                                    <div className="mb-4 p-4 border rounded-lg ">
                                        <h2 className="text-lg font-semibold mb-2">Added Raw Materials</h2>
                                        <ul className="space-y-2">
                                            {formData.rawMaterials.map((material, index) => {
                                                const materialDetails = rawMaterials.find(m => m.rawMaterialCode === material.rawMaterialId);
                                                return (
                                                    <li key={index} className="flex justify-between items-center p-2 rounded shadow">
                                                        <span>{materialDetails ? materialDetails.rawMaterialName : "Unknown Material"} - {material.quantity} units</span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}

                                {/* Raw material selection and quantity input */}
                                <Label>Select Raw Material</Label>
                                <Select onValueChange={setSelectedMaterial}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a raw material" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {rawMaterials.map(material => (
                                            <SelectItem key={material.rawMaterialCode} value={material.rawMaterialCode}>
                                                {material.rawMaterialName}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>

                                <Label>Quantity</Label>
                                <Input type="number" value={materialQuantity} onChange={(e) => setMaterialQuantity(Number(e.target.value))} />

                                <Button type='button' onClick={handleMaterialChange}>Add Material</Button>
                            </CardContent>
                        </Card>
                    </TabsContent>



                    <TabsContent value="production">
                        <Card>
                            <CardHeader><CardTitle>Production Details</CardTitle></CardHeader>
                            <CardContent className="space-y-4">

                                {/* Display added machines */}
                                {formData.machines && formData.machines.length > 0 && (
                                    <div className="mb-4 p-4 border rounded-lg">
                                        <h2 className="text-lg font-semibold mb-2">Selected Machines</h2>
                                        <ul className="space-y-2">
                                            {formData.machines.map((machine, index) => {
                                                const machineDetails = machines.find(m => m.machineId === machine.machineId);
                                                return (
                                                    <li key={index} className="flex justify-between items-center p-2 rounded shadow">
                                                        <span>{machineDetails ? machineDetails.machineName : "Unknown Machine"} - {machine.cycleTime} mins</span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}

                                {/* Machine selection dropdown */}
                                <Label>Select Machine</Label>
                                <Select onValueChange={(value) => setSelectedMachine(value)}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a machine" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {machines.map(machine => (
                                            <SelectItem key={machine.machineId} value={machine.machineId}>
                                                {machine.machineName}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>

                                {/* Cycle time input */}
                                <Label>Cycle Time (mins)</Label>
                                <Input type="number" value={machineCycleTime} onChange={(e) => setMachineCycleTime(Number(e.target.value))} />

                                {/* Button to add machine */}
                                <Button type="button" onClick={handleMachineChange}>Add Machine</Button>
                            </CardContent>
                        </Card>
                    </TabsContent>


                    <TabsContent value="manualJobs">
                        <Card>
                            <CardHeader><CardTitle>Assign Manual Jobs</CardTitle></CardHeader>
                            <CardContent className="space-y-4">
                                <Select onValueChange={setSelectedManualJob}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a manual job" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {manualJobs.map(job => (
                                            <SelectItem key={job._id} value={job._id}>{job.jobName}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <Label>Expected Time Per Unit (mins)</Label>
                                <Input type="number" value={manualTimePerUnit} onChange={e => setManualTimePerUnit(Number(e.target.value))} />
                                <Button type="button" onClick={handleAddManualJob}>Add Manual Job</Button>

                                {/* Display added manual jobs */}
                                {formData.manualJobs && formData.manualJobs.length > 0 && (
                                    <div className="mt-4">
                                        <h4 className="font-bold mb-2">Selected Manual Jobs:</h4>
                                        <ul className="space-y-2">
                                            {formData.manualJobs.map((job, index) => {
                                                const jobDetails = manualJobs.find(j => j._id === job.jobId);
                                                return (
                                                    <li key={index} className="flex justify-between items-center p-2 border rounded">
                                                        <span>{jobDetails ? jobDetails.jobName : 'Unknown Job'} - {job.expectedTimePerUnit} mins</span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="workflow">
                        <Card>
                            <CardHeader><CardTitle>Product Workflow</CardTitle></CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Add Machine to Workflow</Label>
                                <Select onValueChange={(val) => {
                                    const machine = machines.find(m => m.machineId === val);
                                    if (machine) handleAddToWorkflow('machine', val, machine.machineName);
                                }}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Select machine" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {formData.machines?.map(machineObj => {
                                            const machine = machines.find(m => m.machineId === machineObj.machineId || m.machineId === machineObj);
                                            return machine ? <SelectItem key={machine.machineId} value={machine.machineId}>{machine.machineName}</SelectItem> : null;
                                        })}
                                    </SelectContent>
                                </Select>

                                <Label>Add Manual Job to Workflow</Label>
                                <Select onValueChange={(val) => {
                                    const job = manualJobs.find(j => j._id === val);
                                    if (job) handleAddToWorkflow('manual', val, job.jobName);
                                }}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Select manual job" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {formData.manualJobs?.map(manualJob => {
                                            const job = manualJobs.find(j => j._id === manualJob.jobId);
                                            return job ? <SelectItem key={job._id} value={job._id}>{job.jobName}</SelectItem> : null;
                                        })}
                                    </SelectContent>
                                </Select>

                                {workflowSteps.length > 0 && (
                                    <div className="mt-4">
                                        <h4 className="font-bold mb-2">Workflow Steps (Drag to Reorder):</h4>
                                        <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                                            <SortableContext items={workflowSteps.map(s => s.refId)} strategy={verticalListSortingStrategy}>
                                                <ol className="space-y-2">
                                                    {workflowSteps.map((step, idx) => (
                                                        <SortableItem
                                                            key={step.refId}
                                                            id={step.refId}
                                                            stepName={`${step.stepName} (${step.type})`}
                                                            index={idx}
                                                            onRemove={handleRemoveWorkflowStep}
                                                        />
                                                    ))}
                                                </ol>
                                            </SortableContext>
                                        </DndContext>
                                        <div className="mt-4 font-medium">Estimated Total Workflow Time: {totalWorkflowTime} mins</div>
                                    </div>
                                )}

                            </CardContent>
                        </Card>
                    </TabsContent>

                </Tabs>
                <CardFooter className="flex justify-between mt-6">
                    <Button variant="outline" onClick={() => navigate('/')}>Cancel</Button>
                    <Button type="submit" onClick={handleSubmit}> <Save className="mr-2 h-4 w-4" /> Save Product </Button>
                </CardFooter>
            </form>
        </div>
    );
}
