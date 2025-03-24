import { useState, ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { ArrowLeft, Save } from 'lucide-react';

interface FormData {
    machineId: string;
    machineName: string;
    machineType: string;
    manufacturer: string;
    modelNumber: string;
    yearOfManufacture: number | null;
    machineLocation: string;
    powerRequirement: number | null;
    voltagePhase: string;
    operatingPressure: number | null;
    idealCycleTime: number | null;
    maxProductionCapacity: number | null;
    availableMachineTime: number | null;
    chillerRequirement: number | null;
    compressedAirRequirement: number | null;
    coolingSystemType: string;
    lastMaintenanceDate: string;
    nextScheduledMaintenanceDate: string;
    maintenanceFrequency: string;
    mtbf: number | null;
    mttr: number | null;
    supplierContact: string;
    oee: number | null;
    machineDowntime: number | null;
    unplannedDowntime: number | null;
    predictiveMaintenanceSystem: boolean;
    initialMachineCost: number | null;
    annualMaintenanceCost: number | null;
    energyConsumptionPerUnit: number | null;
    totalEnergyCostPerMonth: number | null;
    materialCostPerUnit: number | null;
    additionalNotes: string;
}

const generalMachineInfo: { label: string; key: keyof FormData; type: string }[] = [
    { label: "Machine ID / Code", key: "machineId", type: "string" },
    { label: "Machine Name", key: "machineName", type: "string" },
    { label: "Machine Type", key: "machineType", type: "string" },
    { label: "Manufacturer", key: "manufacturer", type: "string" },
    { label: "Model Number", key: "modelNumber", type: "string" },
    { label: "Year of Manufacture", key: "yearOfManufacture", type: "number" },
    { label: "Machine Location (Department/Plant)", key: "machineLocation", type: "string" }
];

const machineSpecifications: { label: string; key: keyof FormData; type: string }[] = [
    { label: "Power Requirement (kW)", key: "powerRequirement", type: "number" },
    { label: "Voltage & Phase (V, Hz)", key: "voltagePhase", type: "string" },
    { label: "Operating Pressure (bar/psi)", key: "operatingPressure", type: "number" },
    { label: "Ideal Cycle Time (Seconds per Unit)", key: "idealCycleTime", type: "number" },
    { label: "Maximum Production Capacity (Units per Time)", key: "maxProductionCapacity", type: "number" },
    { label: "Available Machine Time (Minutes/Hours per Day)", key: "availableMachineTime", type: "number" },
    { label: "Chiller Requirement (Tons)", key: "chillerRequirement", type: "number" },
    { label: "Compressed Air Requirement (CFM)", key: "compressedAirRequirement", type: "number" },
    { label: "Cooling System Type (Air/Water/Other)", key: "coolingSystemType", type: "string" }
];

const maintenanceServiceDetails: { label: string; key: keyof FormData; type: string }[] = [
    { label: "Last Maintenance Date", key: "lastMaintenanceDate", type: "string" },
    { label: "Next Scheduled Maintenance Date", key: "nextScheduledMaintenanceDate", type: "string" },
    { label: "Planned Maintenance Frequency", key: "maintenanceFrequency", type: "string" },
    { label: "Mean Time Between Failures (MTBF) (Hours)", key: "mtbf", type: "number" },
    { label: "Mean Time to Repair (MTTR) (Hours)", key: "mttr", type: "number" },
    { label: "Supplier / Service Provider Contact", key: "supplierContact", type: "string" }
];

const machineUtilizationMetrics: { label: string; key: keyof FormData; type: string }[] = [
    { label: "Overall Equipment Effectiveness (OEE) (%)", key: "oee", type: "number" },
    { label: "Machine Downtime (Minutes/Hours per Month)", key: "machineDowntime", type: "number" },
    { label: "Unplanned Downtime (Minutes/Hours per Month)", key: "unplannedDowntime", type: "number" },
    { label: "Predictive Maintenance System (Yes/No)", key: "predictiveMaintenanceSystem", type: "Boolean" }
];

const costingFinancialInputs: { label: string; key: keyof FormData; type: string }[] = [
    { label: "Initial Machine Cost ($)", key: "initialMachineCost", type: "number" },
    { label: "Annual Maintenance Cost ($)", key: "annualMaintenanceCost", type: "number" },
    { label: "Energy Consumption per Unit Produced (kWh/Unit)", key: "energyConsumptionPerUnit", type: "number" },
    { label: "Total Energy Cost per Month ($)", key: "totalEnergyCostPerMonth", type: "number" },
    { label: "Material Cost per Unit ($)", key: "materialCostPerUnit", type: "number" }
];


export function MachineInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();

    const [formData, setFormData] = useState<FormData>({
        machineId: '',
        machineName: '',
        machineType: '',
        manufacturer: '',
        modelNumber: '',
        yearOfManufacture: null,
        machineLocation: '',
        powerRequirement: null,
        voltagePhase: '',
        operatingPressure: null,
        idealCycleTime: null,
        maxProductionCapacity: null,
        availableMachineTime: null,
        chillerRequirement: null,
        compressedAirRequirement: null,
        coolingSystemType: '',
        lastMaintenanceDate: '',
        nextScheduledMaintenanceDate: '',
        maintenanceFrequency: '',
        mtbf: null,
        mttr: null,
        supplierContact: '',
        oee: null,
        machineDowntime: null,
        unplannedDowntime: null,
        predictiveMaintenanceSystem: false,
        initialMachineCost: null,
        annualMaintenanceCost: null,
        energyConsumptionPerUnit: null,
        totalEnergyCostPerMonth: null,
        materialCostPerUnit: null,
        additionalNotes: ''
    });

    // Handle input change
    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof FormData) => {
        const { value, type } = e.target;
    
        setFormData((prev) => ({
            ...prev,
            [key]: type === "number" ? (value ? Number(value) : null) : value // Convert only if it's a number field
        }));
    };
    

    // Handle form submission
    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await axios.post('http://localhost:3000/api/v1/machine', formData);
            toast({
                title: "Data saved successfully",
                description: "Your production data has been stored in the database."
            });
            navigate('/');
        } catch (error) {
            toast({
                title: "Error saving data",
                description: "There was an issue saving your data. Please try again.",
                variant: "destructive"
            });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Machine Details Entry</h1>
                    <p className="text-muted-foreground">Enter your machine metrics</p>
                </div>
                <Button variant="outline" onClick={() => navigate('/')}> <ArrowLeft className="mr-2 h-4 w-4" /> Back to Dashboard </Button>
            </div>

            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="generalMachineInfo" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-4">
                        <TabsTrigger value="generalMachineInfo">Information</TabsTrigger>
                        <TabsTrigger value="machineSpecifications">Specifications</TabsTrigger>
                        <TabsTrigger value="maintenanceServiceDetails">Services</TabsTrigger>
                        <TabsTrigger value="costingFinancialInputs">Costing</TabsTrigger>
                    </TabsList>

                    <TabsContent value="generalMachineInfo">
                        <Card>
                            <CardHeader>
                                <CardTitle>General Machine Information</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {generalMachineInfo.map(({ label, key, type }, index) => (
                                        <div key={index} className="space-y-2">
                                            <Label htmlFor={key}>{label}</Label>
                                            <Input 
                                                id={key} 
                                                type={type}
                                                value={formData[key]} 
                                                onChange={(e) => handleInputChange(e, key)} 
                                            />
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="machineSpecifications">
                        <Card>
                            <CardHeader>
                                <CardTitle>Machine Specifications</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {machineSpecifications.map(({ label, key, type }, index) => (
                                        <div key={index} className="space-y-2">
                                            <Label htmlFor={key}>{label}</Label>
                                            <Input 
                                                id={key} 
                                                type={type}
                                                value={formData[key]} 
                                                onChange={(e) => handleInputChange(e, key)} 
                                            />
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="maintenanceServiceDetails">
                        <Card>
                            <CardHeader>
                                <CardTitle>Machine Maintenance Service Details</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {maintenanceServiceDetails.map(({ label, key, type }, index) => (
                                        <div key={index} className="space-y-2">
                                            <Label htmlFor={key}>{label}</Label>
                                            <Input 
                                                id={key} 
                                                type={type}
                                                value={formData[key]} 
                                                onChange={(e) => handleInputChange(e, key)} 
                                            />
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="machineUtilizationMetrics">
                        <Card>
                            <CardHeader>
                                <CardTitle>Machine Utilization Details</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {machineUtilizationMetrics.map(({ label, key, type }, index) => (
                                        <div key={index} className="space-y-2">
                                            <Label htmlFor={key}>{label}</Label>
                                            <Input 
                                                id={key} 
                                                type={type}
                                                value={formData[key]} 
                                                onChange={(e) => handleInputChange(e, key)} 
                                            />
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="costingFinancialInputs">
                        <Card>
                            <CardHeader>
                                <CardTitle>Machine Costing Details</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {costingFinancialInputs.map(({ label, key, type }, index) => (
                                        <div key={index} className="space-y-2">
                                            <Label htmlFor={key}>{label}</Label>
                                            <Input 
                                                id={key} 
                                                type={type}
                                                value={formData[key]} 
                                                onChange={(e) => handleInputChange(e, key)} 
                                            />
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                </Tabs>
                <CardFooter className="flex justify-between mt-6">
                    <Button variant="outline" type="button" onClick={() => navigate('/')}>Cancel</Button>
                    <Button type="submit"> <Save className="mr-2 h-4 w-4" /> Save Data </Button>
                </CardFooter>
            </form>
        </div>
    );
}

