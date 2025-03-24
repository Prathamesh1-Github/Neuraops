import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';

interface FormData {
    [key: string]: string | number | boolean | null;
}

const sections = {
    generalMachineInfo: "General Machine Information",
    machineSpecifications: "Machine Specifications",
    maintenanceServiceDetails: "Maintenance Service Details",
    machineUtilizationMetrics: "Machine Utilization Details",
    costingFinancialInputs: "Machine Costing Details"
};

const fields = {
    generalMachineInfo: [
        "machineId", "machineName", "machineType", "manufacturer", "modelNumber", "yearOfManufacture", "machineLocation"
    ],
    machineSpecifications: [
        "powerRequirement", "voltagePhase", "operatingPressure", "idealCycleTime", "maxProductionCapacity",
        "availableMachineTime", "chillerRequirement", "compressedAirRequirement", "coolingSystemType"
    ],
    maintenanceServiceDetails: [
        "lastMaintenanceDate", "nextScheduledMaintenanceDate", "maintenanceFrequency", "mtbf", "mttr", "supplierContact"
    ],
    machineUtilizationMetrics: [
        "oee", "machineDowntime", "unplannedDowntime", "predictiveMaintenanceSystem"
    ],
    costingFinancialInputs: [
        "initialMachineCost", "annualMaintenanceCost", "energyConsumptionPerUnit", "totalEnergyCostPerMonth", "materialCostPerUnit"
    ]
};

export function MachineDetailsView() {
    const [data, setData] = useState<FormData[]>([]);
    const [expandedMachine, setExpandedMachine] = useState<number | null>(null);

    useEffect(() => {
        axios.get('http://localhost:3000/api/v1/machine')
            .then(response => setData(response.data.machines))
            .catch(error => console.error('Error fetching data:', error));
    }, []);

    if (!data.length) {
        return <p className="text-center text-xl">Loading...</p>;
    }

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Machine Details</h1>
                    <p className="text-muted-foreground">View machine metrics</p>
                </div>
                <Link to="/machine-entry">
                    <Button variant="outline"> <Plus className="mr-2 h-4 w-4" /> Add Machine </Button>
                </Link>
            </div>

            {data.map((machine, index) => (
                <div key={index} className="space-y-6 border p-4 rounded-lg shadow-md">
                    <h2 
                        className="text-2xl font-semibold cursor-pointer" 
                        onClick={() => setExpandedMachine(expandedMachine === index ? null : index)}
                    >
                        Machine {index + 1}: {machine.machineName || "Unnamed Machine"}
                    </h2>

                    {expandedMachine === index && (
                        <Tabs defaultValue="generalMachineInfo" className="space-y-4">
                            <TabsList className="grid w-full grid-cols-5">
                                {Object.entries(sections).map(([key, label]) => (
                                    <TabsTrigger key={key} value={key}>{label}</TabsTrigger>
                                ))}
                            </TabsList>

                            {Object.entries(sections).map(([key, title]) => (
                                <TabsContent key={key} value={key}>
                                    <Card>
                                        <CardHeader>
                                            <CardTitle>{title}</CardTitle>
                                        </CardHeader>
                                        <CardContent className="space-y-4">
                                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                                {fields[key as keyof typeof fields].map((field, idx) => (
                                                    <div key={idx} className="space-y-2">
                                                        <Label>{field.replace(/([A-Z])/g, ' $1').trim()}</Label>
                                                        <p className="p-2 rounded-md">{machine[field] ?? "N/A"}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        </CardContent>
                                    </Card>
                                </TabsContent>
                            ))}
                        </Tabs>
                    )}
                </div>
            ))}

            <CardFooter className="flex justify-between mt-6">
                <Link to="/machine-entry">
                    <Button variant="outline"><ArrowLeft className="mr-2 h-4 w-4" /> Back to Dashboard</Button>
                </Link>
            </CardFooter>
        </div>
    );
}
