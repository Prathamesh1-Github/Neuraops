import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { motion } from 'framer-motion';
import {
    Card,
    CardHeader,
    CardContent,
    CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
    Loader2,
    Plus,
    DollarSign,
    ArrowUpRight,
    ArrowDownRight
} from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';

interface Payment {
    amount: number;
    transactionId: string;
    date: string;
    mode: string;
}

interface SalesLedger {
    _id: string;
    order: any;
    customer: any;
    totalAmount: number;
    receivedPayments: Payment[];
    status: string;
    balance: number;
    dueDate: string;
}

const LedgerManagement = () => {
    const [salesLedgers, setSalesLedgers] = useState<SalesLedger[]>([]);
    const [loading, setLoading] = useState(true);
    const [newPayment, setNewPayment] = useState({
        amount: 0,
        transactionId: '',
        mode: 'Bank Transfer'
    });
    const [selectedLedger, setSelectedLedger] = useState<string | null>(null);

    useEffect(() => {
        fetchLedgers();
    }, []);

    const fetchLedgers = async () => {
        try {
            const response = await axios.get('http://localhost:3000/api/v1/financial/sales-ledger');
            setSalesLedgers(response.data.ledgers);
        } catch (error) {
            console.error('Error fetching ledgers:', error);
        } finally {
            setLoading(false);
        }
    };

    const handlePaymentSubmit = async () => {
        if (!selectedLedger) return;

        try {
            await axios.put(`http://localhost:3000/api/v1/financial/sales-ledger/${selectedLedger}`, {
                payment: {
                    ...newPayment,
                    date: new Date().toISOString()
                }
            });

            fetchLedgers();
            setNewPayment({
                amount: 0,
                transactionId: '',
                mode: 'Bank Transfer'
            });
            setSelectedLedger(null);
        } catch (error) {
            console.error('Error adding payment:', error);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin" />
            </div>
        );
    }

    const totalReceivables = salesLedgers.reduce((acc, ledger) => acc + ledger.balance, 0);
    const totalReceived = salesLedgers.reduce(
        (acc, ledger) => acc + ledger.receivedPayments.reduce((sum, payment) => sum + payment.amount, 0),
        0
    );

    return (
        <div className="p-6 space-y-6 w-screen">
            <div className="flex items-center justify-between mb-8">
                <div>
                    <h1 className="text-3xl font-bold">Ledger Management</h1>
                    <p className="text-muted-foreground">Track and manage payment ledgers</p>
                </div>
                <Dialog>
                    <DialogTrigger asChild>
                        <Button>
                            <Plus className="w-4 h-4 mr-2" />
                            Add Payment
                        </Button>
                    </DialogTrigger>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Record New Payment</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4 pt-4">
                            <div>
                                <label className="text-sm font-medium">Select Ledger</label>
                                <Select onValueChange={(value) => setSelectedLedger(value)}>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Choose a ledger" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {salesLedgers.map(ledger => (
                                            <SelectItem key={ledger._id} value={ledger._id}>
                                                {ledger.customer.customerName} - ₹{ledger.balance.toLocaleString()}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div>
                                <label className="text-sm font-medium">Amount</label>
                                <Input
                                    type="number"
                                    value={newPayment.amount}
                                    onChange={(e) => setNewPayment({ ...newPayment, amount: Number(e.target.value) })}
                                />
                            </div>
                            <div>
                                <label className="text-sm font-medium">Transaction ID</label>
                                <Input
                                    value={newPayment.transactionId}
                                    onChange={(e) => setNewPayment({ ...newPayment, transactionId: e.target.value })}
                                />
                            </div>
                            <div>
                                <label className="text-sm font-medium">Payment Mode</label>
                                <Select
                                    onValueChange={(value) => setNewPayment({ ...newPayment, mode: value })}
                                    defaultValue={newPayment.mode}
                                >
                                    <SelectTrigger>
                                        <SelectValue placeholder="Select payment mode" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="UPI">UPI</SelectItem>
                                        <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                                        <SelectItem value="Cash">Cash</SelectItem>
                                        <SelectItem value="Cheque">Cheque</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <Button onClick={handlePaymentSubmit} className="w-full">
                                Record Payment
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                <Card>
                    <CardHeader>
                        <div className="flex items-center gap-2">
                            <ArrowUpRight className="w-5 h-5 text-red-500" />
                            <h2 className="text-xl font-semibold">Total Receivables</h2>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-3xl font-bold">₹{totalReceivables.toLocaleString()}</div>
                        <p className="text-sm text-muted-foreground mt-1">Outstanding payments</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <div className="flex items-center gap-2">
                            <ArrowDownRight className="w-5 h-5 text-green-500" />
                            <h2 className="text-xl font-semibold">Total Received</h2>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-3xl font-bold">₹{totalReceived.toLocaleString()}</div>
                        <p className="text-sm text-muted-foreground mt-1">Collected payments</p>
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <h2 className="text-xl font-semibold">Active Ledgers</h2>
                    <CardDescription>Track payment status and history</CardDescription>
                </CardHeader>
                <CardContent>
                    <ScrollArea className="h-[500px]">
                        <div className="space-y-4">
                            {salesLedgers.map((ledger, index) => (
                                <motion.div
                                    key={ledger._id}
                                    initial={{ opacity: 0, y: 20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: index * 0.05 }}
                                >
                                    <Card>
                                        <CardContent className="p-6">
                                            <div className="flex items-center justify-between mb-4">
                                                <div>
                                                    <h3 className="font-semibold">{ledger.customer.customerName}</h3>
                                                    <p className="text-sm text-muted-foreground">
                                                        Due: {new Date(ledger.dueDate).toLocaleDateString()}
                                                    </p>
                                                </div>
                                                <Badge variant={ledger.status === 'Paid' ? 'default' : 'outline'}>
                                                    {ledger.status}
                                                </Badge>
                                            </div>

                                            <div className="space-y-4">
                                                <div className="flex justify-between items-center">
                                                    <span className="text-sm text-muted-foreground">Total Amount</span>
                                                    <span className="font-medium">₹{ledger.totalAmount.toLocaleString()}</span>
                                                </div>
                                                <div className="flex justify-between items-center">
                                                    <span className="text-sm text-muted-foreground">Balance</span>
                                                    <span className="font-medium">₹{ledger.balance.toLocaleString()}</span>
                                                </div>

                                                <div className="border-t pt-4">
                                                    <h4 className="font-medium mb-2">Payment History</h4>
                                                    <div className="space-y-2">
                                                        {ledger.receivedPayments.map((payment, i) => (
                                                            <div key={i} className="flex justify-between items-center text-sm">
                                                                <div>
                                                                    <p className="font-medium">{payment.transactionId}</p>
                                                                    <p className="text-muted-foreground">
                                                                        {new Date(payment.date).toLocaleDateString()}
                                                                    </p>
                                                                </div>
                                                                <div className="text-right">
                                                                    <p className="font-medium">₹{payment.amount.toLocaleString()}</p>
                                                                    <Badge variant="outline">{payment.mode}</Badge>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                        </CardContent>
                                    </Card>
                                </motion.div>
                            ))}
                        </div>
                    </ScrollArea>
                </CardContent>
            </Card>
        </div>
    );
};

export default LedgerManagement;