const mongoose = require('mongoose');

const TransactionSchema = new mongoose.Schema({
    type: { // 'entrada' ou 'saida'
        type: String,
        required: true,
        enum: ['entrada', 'saida']
    },
    description: {
        type: String,
        required: true
    },
    value: {
        type: Number,
        required: true,
        min: 0.01
    },
    responsible: { // Opcional: quem registrou
        type: String 
    },
    date: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('Transaction', TransactionSchema);