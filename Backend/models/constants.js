// Shared enums so every model, controller and the frontend agree on the same values.
module.exports = {
    PAYMENT_MODES: ['UPI', 'NEFT', 'RTGS', 'Bank Transfer', 'Cash', 'Cheque'],
    UOMS: ['Kg', 'Liters', 'Meters', 'Pieces', 'Rolls', 'Boxes', 'Other'],
    PAYMENT_TERMS: ['Advance Payment', 'COD', 'Net 15', 'Net 30', 'Net 45', 'Net 60'],
    // Number of credit days implied by each payment term.
    TERM_DAYS: { 'Advance Payment': 0, COD: 0, 'Net 15': 15, 'Net 30': 30, 'Net 45': 45, 'Net 60': 60 },
    SHIFTS: ['General', 'Day', 'Night'],
    MACHINE_STATUS: ['Running', 'Idle', 'Under Maintenance', 'Breakdown'],
};
