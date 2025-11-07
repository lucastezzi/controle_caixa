const mongoose = require('mongoose');

const DailyCashSchema = new mongoose.Schema({
    date: {
        type: Date,
        default: Date.now,
        required: true,
        unique: true // Garante que há apenas um registro por dia
    },
    initial_cash: { // Começo do dia (Ex: R$200)
        type: Number,
        default: 0
    },
    purchases_out: [{ // Saída para compras (Ex: 15 reais pra cebola)
        description: String,
        value: Number
    }],
    final_cash: { // Caixa final (Dinheiro/Troco)
        type: Number,
        default: 0
    },
    high_notes: { // Notas altas (Ex: Transferências, Cartão)
        type: Number,
        default: 0
    },
    receivables: [{ // Contas a Receber Hoje (Ex: Will (66))
        name: String,
        value: Number
    }],
    deliveries_log: [{ // Entregas e pagamento (Ex: Themis 6x6+25=61)
        employee_name: String,
        deliveries_count: Number,
        payment_formula: String, // Ex: "6x6 + 25"
        payment_value: Number // Valor calculado
    }]
});

module.exports = mongoose.model('DailyCash', DailyCashSchema);