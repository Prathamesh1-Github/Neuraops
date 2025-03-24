import { useEffect, useState, ChangeEvent, FormEvent } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Plus, Save } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface MachineData {
    machineId: number;
    machineName: string;
}

interface FormData {
    [key: string]: number | null;
}

const fieldMappings: { label: string; key: keyof FormData }[] = [
    { label: "Planned Production Time (Minutes/Hours)", key: "plannedProductionTime" },
    { label: "Actual Production Time (Minutes/Hours)", key: "actualProductionTime" },
    { label: "Total Units Produced (Units)", key: "totalUnitsProduced" },
    { label: "Good Units Produced (Units)", key: "goodUnitsProduced" },
    { label: "Good Units Without Rework (Units)", key: "goodUnitsWithoutRework" },
    { label: "Scrap Units (Units)", key: "scrapUnits" },
    { label: "Ideal Cycle Time (Seconds per Unit)", key: "idealCycleTime" },
    { label: "Total Downtime (Minutes/Hours)", key: "totalDowntime" },
    { label: "Total Time Taken (Minutes/Hours)", key: "totalTimeTaken" },
    { label: "Changeover Time (Minutes)", key: "changeoverTime" },
    { label: "Actual Machine Run Time (Minutes/Hours)", key: "actualMachineRunTime" },
    { label: "Available Machine Time (Minutes/Hours)", key: "availableMachineTime" },
    { label: "Max Production Capacity (Units per Time)", key: "maxProductionCapacity" }
];

export function ProductionInputForm() {
    const [machines, setMachines] = useState<MachineData[]>([]);
    const [formData, setFormData] = useState<{ [key: number]: FormData }>({});

    const [expandedMachine, setExpandedMachine] = useState<number | null>(null);

    const { toast } = useToast();

    useEffect(() => {
        axios.get('http://localhost:3000/api/v1/machine')
            .then(response => {
                setMachines(response.data.machines);
                const initialFormData: { [key: number]: FormData } = {};
                response.data.machines.forEach((machine: MachineData) => {
                    initialFormData[machine.machineId] = fieldMappings.reduce((acc, field) => ({
                        ...acc,
                        [field.key]: null
                    }), {});
                    initialFormData[machine.machineId].machineId = machine.machineId;
                });
                setFormData(initialFormData);
            })
            .catch(error => console.error('Error fetching machines:', error));
    }, []);

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, machineId: number, key: keyof FormData) => {
        const { value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [machineId]: {
                ...prev[machineId],
                [key]: Number(value) || 0
            }
        }));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        console.log(formData)
        try {
            await Promise.all(machines.map(machine => 
                axios.post(`http://localhost:3000/api/v1/production/`, formData[machine.machineId])
            ));
            toast({
                title: "Data saved successfully",
                description: "Production data for all machines has been stored."
            });
        } catch (error) {
            toast({
                title: "Error saving data",
                description: "There was an issue saving the data. Please try again.",
                variant: "destructive"
            });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Machine Production Data Entry</h1>
                    <p className="text-muted-foreground">Enter daily production metrics for each machine</p>
                </div>
                <Link to="/add-machine">
                    <Button variant="outline"> <Plus className="mr-2 h-4 w-4" /> Add Machine </Button>
                </Link>
            </div>
            <form onSubmit={handleSubmit}>
                {machines.map((machine, index) => (
                    <div key={index} className="space-y-6 border p-4 rounded-lg shadow-md mb-7">
                        <h2 
                            className="text-2xl font-semibold cursor-pointer" 
                            onClick={() => setExpandedMachine(expandedMachine === index ? null : index)}
                        >
                            Machine {index + 1}: {machine.machineName || "Unnamed Machine"}
                        </h2>

                        {expandedMachine === index && (
                            <Card key={machine.machineId} className="mb-6">
                                <CardHeader>
                                    <CardTitle>{machine.machineName}</CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                        {fieldMappings.map(({ label, key }, index) => (
                                            <div key={index} className="space-y-2">
                                                <Label htmlFor={`${machine.machineId}-${key}`}>{label}</Label>
                                                <Input 
                                                    id={`${machine.machineId}-${key}`} 
                                                    type="number" 
                                                    value={formData[machine.machineId]?.[key] ?? ''} 
                                                    onChange={(e) => handleInputChange(e, machine.machineId, key)} 
                                                />
                                            </div>
                                        ))}
                                    </div>
                                </CardContent>
                            </Card>
                        )}
                    </div>
                ))}
                <CardFooter className="flex justify-between mt-6">
                    <Link to="/">
                        <Button variant="outline"> <ArrowLeft className="mr-2 h-4 w-4" /> Back</Button>
                    </Link>
                    <Button type="submit"> <Save className="mr-2 h-4 w-4" /> Save Data </Button>
                </CardFooter>
            </form>
        </div>
    );
}
