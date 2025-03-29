    import { useState, ChangeEvent, FormEvent, useEffect } from "react";
    import { useNavigate } from "react-router-dom";
    import axios from "axios";
    import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
    import { Button } from "@/components/ui/button";
    import { Input } from "@/components/ui/input";
    import { Label } from "@/components/ui/label";
    import { useToast } from "@/hooks/use-toast";
    import { ArrowLeft, Save } from "lucide-react";

    interface SupplierForm {
    supplierName: string;
    contactPerson: string;
    phoneNumber: string;
    email: string;
    address: string;
    gstNumber: string;
    paymentTerms: string;
    materialsSupplied: string[];
    }

    export function SupplierInputForm() {
    const navigate = useNavigate();
    const { toast } = useToast();

    const [formData, setFormData] = useState<SupplierForm>({
    supplierName: "",
    contactPerson: "",
    phoneNumber: "",
    email: "",
    address: "",
    gstNumber: "",
    paymentTerms: "",
    materialsSupplied: [],
    });

    const handleInputChange = (e: ChangeEvent<HTMLInputElement>, key: keyof SupplierForm) => {
    setFormData((prev) => ({ ...prev, [key]: e.target.value }));
    };

    const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
        await axios.post("http://localhost:3000/api/v1/suppliers", formData);
        toast({ title: "Supplier saved successfully", description: "Supplier data stored." });
        navigate("/");
    } catch (error) {
        toast({ title: "Error saving supplier", description: "Please try again.", variant: "destructive" });
    }
    };

    return (
    <div className="space-y-6 w-screen">
        <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Supplier Entry</h1>
        <Button variant="outline" onClick={() => navigate("/")}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Button>
        </div>
        <form onSubmit={handleSubmit}>
        <Card>
            <CardHeader>
            <CardTitle>Supplier Details</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4">
            <div>
                <Label>Supplier Name</Label>
                <Input type="text" value={formData.supplierName} onChange={(e) => handleInputChange(e, "supplierName")} />
            </div>
            <div>
                <Label>Contact Person</Label>
                <Input type="text" value={formData.contactPerson} onChange={(e) => handleInputChange(e, "contactPerson")} />
            </div>
            <div>
                <Label>Phone Number</Label>
                <Input type="text" value={formData.phoneNumber} onChange={(e) => handleInputChange(e, "phoneNumber")} />
            </div>
            <div>
                <Label>Email</Label>
                <Input type="email" value={formData.email} onChange={(e) => handleInputChange(e, "email")} />
            </div>
            <div>
                <Label>Address</Label>
                <Input type="text" value={formData.address} onChange={(e) => handleInputChange(e, "address")} />
            </div>
            <div>
                <Label>GST Number</Label>
                <Input type="text" value={formData.gstNumber} onChange={(e) => handleInputChange(e, "gstNumber")} />
            </div>
            <div>
                <Label>Payment Terms</Label>
                <Input type="text" value={formData.paymentTerms} onChange={(e) => handleInputChange(e, "paymentTerms")} />
            </div>
            </CardContent>
        </Card>
        <CardFooter className="flex justify-between mt-6">
            <Button variant="outline" onClick={() => navigate("/")}>
            Cancel
            </Button>
            <Button type="submit">
            <Save className="mr-2 h-4 w-4" /> Save Supplier
            </Button>
        </CardFooter>
        </form>
    </div>
    );
    }
