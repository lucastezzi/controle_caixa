// models/Employee.js

const mongoose = require('mongoose');

const EmployeeSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    pin: { // Pin simples para simular login
        type: String,
        required: true,
        default: '1234' // Pin padrão para novos funcionários
    },
    is_active: {
        type: Boolean,
        default: true
    },
    daily_credit_balance: {
        type: Number,
        default: 0
    },
    last_credit_date: {
        type: Date,
        default: null
    },
    consumption_records: [{
        description: String,
        value: Number,
        date: { type: Date, default: Date.now }
    }],
    schedule: { // Novo campo para escala semanal
        type: Object,
        of: Boolean, // Ex: { "Segunda": true, "Terca": false, ... }
        default: {
            'Segunda': false,
            'Terça': false,
            'Quarta': false,
            'Quinta': false,
            'Sexta': false,
            'Sábado': false,
            'Domingo': false
        }
    },
    created_at: {
        type: Date,
        default: Date.now
    }
});

// Campo virtual para calcular o consumo total
EmployeeSchema.virtual('totalConsumption').get(function() {
    return this.consumption_records.reduce((total, record) => total + record.value, 0);
});

module.exports = mongoose.model('Employee', EmployeeSchema);