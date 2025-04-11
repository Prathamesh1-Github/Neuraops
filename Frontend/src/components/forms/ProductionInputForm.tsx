import { useState, useEffect, ChangeEvent, FormEvent } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { motion, AnimatePresence } from "framer-motion";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Separator } from "@/components/ui/separator";
import { 
    ArrowLeft, 
    Plus, 
    Save,
    Timer,
    Clock,
    Box,
    CheckCircle2,
    XCircle,
    Hourglass,
    Settings,
    Gauge,
    ChevronDown,
    ChevronUp,
    Factory
} from 'lucide-react';

interface MachineData {
    machineId: number;
    machineName: string;
}

interface FormData {
    [key: string]: number | null;
}

const fieldMappings = [
    { label: "Planned Production Time (Minutes/Hours)", key: "plannedProductionTime", icon: Timer },
    { label: "Actual Production Time (Minutes/Hours)", key: "actualProductionTime", icon: Clock },
    { label: "Total Units Produced (Units)", key: "totalUnitsProduced", icon: Box },
    { label: "Good Units Produced (Units)", key: "goodUnitsProduced", icon: CheckCircle2 },
    { label: "Good Units Without Rework (Units)", key: "goodUnitsWithoutRework", icon: CheckCircle2 },
    { label: "Scrap Units (Units)", key: "scrapUnits", icon: XCircle },
    { label: "Ideal Cycle Time (Seconds per Unit)", key: "idealCycleTime", icon: Hourglass },
    { label: "Total Downtime (Minutes/Hours)", key: "totalDowntime", icon: Timer },
    { label: "Total Time Taken (Minutes/Hours)", key: "totalTimeTaken", icon: Clock },
    { label: "Changeover Time (Minutes)", key: "changeoverTime", icon: Settings },
    { label: "Actual Machine Run Time (Minutes/Hours)", key: "actualMachineRunTime", icon: Timer },
    { label: "Available Machine Time (Minutes/Hours)", key: "availableMachineTime", icon: Clock },
    { label: "Max Production Capacity (Units per Time)", key: "maxProductionCapacity", icon: Gauge }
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
            .catch(error => {
                toast({
                    title: "Error fetching machines",
                    description: "Could not load machines. Please try again.",
                    variant: "destructive"
                });
            });
    }, [toast]);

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
        try {
            await Promise.all(machines.map(machine => 
                axios.post(`http://localhost:3000/api/v1/production/`, formData[machine.machineId])
            ));
            toast({
                title: "Success!",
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
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="container mx-auto py-8 px-4 max-w-7xl"
        >
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
                <div className="space-y-2">
                    <div className="flex items-center gap-3">
                        <Factory className="h-8 w-8 text-primary" />
                        <h1 className="text-4xl font-bold tracking-tight bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
                            Machine Production Data Entry
                        </h1>
                    </div>
                    <p className="text-muted-foreground">
                        Enter daily production metrics for each machine
                    </p>
                </div>
                <Link to="/add-machine">
                    <Button variant="outline" className="shadow-sm hover:shadow-md transition-all">
                        <Plus className="mr-2 h-4 w-4" /> Add Machine
                    </Button>
                </Link>
            </div>

            <Separator className="my-6" />

            <form onSubmit={handleSubmit} className="space-y-6">
                <AnimatePresence>
                    {machines.map((machine, index) => (
                        <motion.div
                            key={machine.machineId}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -20 }}
                            transition={{ duration: 0.2, delay: index * 0.1 }}
                            className="border-2 rounded-lg shadow-lg overflow-hidden"
                        >
                            <div
                                className="p-4 bg-card hover:bg-accent/50 transition-colors cursor-pointer"
                                onClick={() => setExpandedMachine(expandedMachine === index ? null : index)}
                            >
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <Factory className="h-6 w-6 text-primary" />
                                        <h2 className="text-2xl font-semibold">
                                            {machine.machineName || "Unnamed Machine"}
                                        </h2>
                                    </div>
                                    {expandedMachine === index ? (
                                        <ChevronUp className="h-5 w-5 text-muted-foreground" />
                                    ) : (
                                        <ChevronDown className="h-5 w-5 text-muted-foreground" />
                                    )}
                                </div>
                            </div>

                            <AnimatePresence>
                                {expandedMachine === index && (
                                    <motion.div
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: "auto", opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        transition={{ duration: 0.2 }}
                                    >
                                        <Card className="border-0 shadow-none">
                                            <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 p-6">
                                                {fieldMappings.map(({ label, key, icon: Icon }) => (
                                                    <div key={key} className="space-y-2">
                                                        <Label className="flex items-center gap-2">
                                                            <Icon className="h-4 w-4 text-muted-foreground" />
                                                            {label}
                                                            <span className="text-destructive">*</span>
                                                        </Label>
                                                        <div className="relative">
                                                            <Input
                                                                type="number"
                                                                value={formData[machine.machineId]?.[key] ?? ''}
                                                                onChange={(e) => handleInputChange(e, machine.machineId, key)}
                                                                className="transition-all focus:ring-2 focus:ring-primary/20"
                                                            />
                                                        </div>
                                                    </div>
                                                ))}
                                            </CardContent>
                                        </Card>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </motion.div>
                    ))}
                </AnimatePresence>

                <div className="flex justify-between items-center pt-6">
                    <Link to="/">
                        <Button
                            type="button"
                            variant="outline"
                            size="lg"
                            className="hover:bg-secondary/80 transition-colors"
                        >
                            <ArrowLeft className="mr-2 h-5 w-5" /> Back
                        </Button>
                    </Link>
                    <Button
                        type="submit"
                        size="lg"
                        className="shadow-lg hover:shadow-xl transition-all bg-primary hover:bg-primary/90"
                    >
                        <Save className="mr-2 h-5 w-5" /> Save Data
                    </Button>
                </div>
            </form>
        </motion.div>
    );
}

export default ProductionInputForm;