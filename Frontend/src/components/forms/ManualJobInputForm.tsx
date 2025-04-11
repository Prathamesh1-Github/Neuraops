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

interface RawMaterial {
    _id: string;
    rawMaterialName: string;
    rawMaterialCode: string;
}

interface RawMaterialInput {
    rawMaterialId: string;
    rawMaterialName: string;
}

interface ManualJobForm {
    jobName: string;
    department: string;
    jobType: 'Process' | 'Quality Check' | 'Packaging' | 'Other';
    jobDescription: string;
    expectedTimePerUnit: number;
    rawMaterials: RawMaterialInput[];
    toolRequirement: string[];
    costType: 'Fixed' | 'Per Unit' | 'Hourly';
}

export function ManualJobInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();

    const [formData, setFormData] = useState<ManualJobForm>({
        jobName: '',
        department: '',
        jobType: 'Process',
        jobDescription: '',
        expectedTimePerUnit: 0,
        rawMaterials: [],
        toolRequirement: [],
        costType: 'Fixed',
    });

    const [rawMaterialsList, setRawMaterialsList] = useState<RawMaterial[]>([]);
    const [selectedRawMaterialId, setSelectedRawMaterialId] = useState('');
    const [tool, setTool] = useState('');

    useEffect(() => {
        axios.get('http://localhost:3000/api/v1/rawmaterial')
            .then(res => setRawMaterialsList(res.data.rawMaterials))
            .catch(() => {
                toast({ title: 'Error loading raw materials', variant: 'destructive' });
            });
    }, [toast]);

    const handleInputChange = (
        e: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
        key: keyof ManualJobForm
    ) => {
        const { value, type } = e.target;
        setFormData((prev) => ({
            ...prev,
            [key]: type === 'number' ? Number(value) : value,
        }));
    };

    const handleAddRawMaterial = () => {
        const selected = rawMaterialsList.find(mat => mat._id === selectedRawMaterialId);
        if (selected && !formData.rawMaterials.some(rm => rm.rawMaterialId === selected._id)) {
            setFormData(prev => ({
                ...prev,
                rawMaterials: [...prev.rawMaterials, {
                    rawMaterialId: selected._id,
                    rawMaterialName: selected.rawMaterialName
                }]
            }));
            setSelectedRawMaterialId('');
        }
    };

    const handleAddTool = () => {
        if (tool) {
            setFormData((prev) => ({
                ...prev,
                toolRequirement: [...prev.toolRequirement, tool]
            }));
            setTool('');
        }
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        try {
            await axios.post('http://localhost:3000/api/v1/manualjob', formData);
            toast({ title: 'Manual Job Saved', description: 'Job data has been stored.' });
            navigate('/');
        } catch (error) {
            toast({ title: 'Error saving job', description: 'Please try again.', variant: 'destructive' });
        }
    };

    return (
        <div className="space-y-6 w-screen">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">Manual Job Entry</h1>
                <Button variant="outline" onClick={() => navigate('/')}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                </Button>
            </div>
            <form onSubmit={handleSubmit}>
                <Tabs defaultValue="jobInfo" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="jobInfo">Job Information</TabsTrigger>
                        <TabsTrigger value="materialsTools">Materials & Tools</TabsTrigger>
                    </TabsList>

                    <TabsContent value="jobInfo">
                        <Card>
                            <CardHeader><CardTitle>Job Information</CardTitle></CardHeader>
                            <CardContent className="grid grid-cols-2 gap-4">
                                <div>
                                    <Label>Job Name</Label>
                                    <Input value={formData.jobName} onChange={(e) => handleInputChange(e, 'jobName')} />
                                </div>
                                <div>
                                    <Label>Department</Label>
                                    <Input value={formData.department} onChange={(e) => handleInputChange(e, 'department')} />
                                </div>
                                <div>
                                    <Label>Job Type</Label>
                                    <select value={formData.jobType} onChange={(e) => handleInputChange(e, 'jobType')} className="w-full border p-2 rounded-md">
                                        <option value="Process">Process</option>
                                        <option value="Quality Check">Quality Check</option>
                                        <option value="Packaging">Packaging</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                                <div>
                                    <Label>Expected Time Per Unit (mins)</Label>
                                    <Input type="number" value={formData.expectedTimePerUnit} onChange={(e) => handleInputChange(e, 'expectedTimePerUnit')} />
                                </div>
                                <div className="col-span-2">
                                    <Label>Job Description</Label>
                                    <Input value={formData.jobDescription} onChange={(e) => handleInputChange(e, 'jobDescription')} />
                                </div>
                                <div>
                                    <Label>Cost Type</Label>
                                    <select value={formData.costType} onChange={(e) => handleInputChange(e, 'costType')} className="w-full border p-2 rounded-md">
                                        <option value="Fixed">Fixed</option>
                                        <option value="Per Unit">Per Unit</option>
                                        <option value="Hourly">Hourly</option>
                                    </select>
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="materialsTools">
                        <Card>
                            <CardHeader><CardTitle>Raw Materials & Tools</CardTitle></CardHeader>
                            <CardContent className="space-y-4">
                                <Label>Select Raw Material</Label>
                                <Select onValueChange={setSelectedRawMaterialId}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Choose a raw material" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {rawMaterialsList.map(mat => (
                                            <SelectItem key={mat._id} value={mat._id}>
                                                {mat.rawMaterialName} ({mat.rawMaterialCode})
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>

                                <Button type="button" onClick={handleAddRawMaterial}>Add Raw Material</Button>

                                {formData.rawMaterials.length > 0 && (
                                    <ul className="list-disc list-inside mt-2">
                                        {formData.rawMaterials.map((mat, idx) => (
                                            <li key={idx}>{mat.rawMaterialName}</li>
                                        ))}
                                    </ul>
                                )}

                                <div className="pt-4">
                                    <Label>Tool Requirement</Label>
                                    <Input value={tool} onChange={(e) => setTool(e.target.value)} />
                                    <Button type="button" onClick={handleAddTool} className="mt-2">Add Tool</Button>
                                </div>

                                {formData.toolRequirement.length > 0 && (
                                    <ul className="list-disc list-inside mt-2">
                                        {formData.toolRequirement.map((toolName, idx) => (
                                            <li key={idx}>{toolName}</li>
                                        ))}
                                    </ul>
                                )}
                            </CardContent>
                        </Card>
                    </TabsContent>
                </Tabs>

                <CardFooter className="flex justify-between mt-6">
                    <Button variant="outline" onClick={() => navigate('/')}>Cancel</Button>
                    <Button type="submit"> <Save className="mr-2 h-4 w-4" /> Save Job </Button>
                </CardFooter>
            </form>
        </div>
    );
}
