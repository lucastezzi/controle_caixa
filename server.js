// server.js
const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const session = require('express-session');
const { parse } = require('json2csv'); // <<< MÓDULO NECESSÁRIO PARA EXPORTAÇÃO CSV
require('dotenv').config(); // ✅ NOVO: Para carregar variáveis de ambiente (ex: .env)

// Importa os modelos
const Employee = require('./models/Employee');
const DailyCash = require('./models/DailyCash'); 

const app = express();
// No deploy Vercel, o ambiente define a porta. Não é necessário app.listen().
// const PORT = process.env.PORT || 3000; 

// --- Configuração do Banco de Dados ---
// ✅ ATUALIZADO: Lê a string de conexão de variáveis de ambiente (necessário para Vercel/Produção)
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost/caixa_db';

// ⚠️ Importante para Serverless (Vercel): 
// O Mongoose deve tentar se conectar apenas UMA vez por "despertar" da função.
// Para um projeto Express simples, essa conexão única é suficiente, mas em grande escala
// seria necessário um caching de conexão mais robusto.
mongoose.connect(MONGODB_URI)
    .then(() => console.log('MongoDB ATLAS Conectado com Sucesso!'))
    .catch(err => console.error('Erro de Conexão com MongoDB:', err));


// --- Configuração do Express e Sessão ---
app.use(express.urlencoded({ extended: true })); 
app.use(express.json()); // Adicionado para lidar com possíveis JSON POSTs

app.set('view engine', 'ejs'); 

// ✅ CORREÇÃO PATH VERCEL: Usa 'path.join(__dirname, '..', 'views')' para garantir que o Express 
// encontre a pasta 'views' a partir da raiz do projeto, mesmo em ambientes Serverless.
// Assumindo que este server.js será movido para uma pasta 'api' na Vercel.
app.set('views', path.join(__dirname, 'views')); 

// ✅ NOVO: Adicione uma pasta 'public' na raiz do projeto para servir Tailwind CSS, imagens, etc.
app.use(express.static(path.join(__dirname, 'public')));


// Middleware de Sessão
app.use(session({
    // ✅ ATUALIZADO: Lê a chave secreta de variáveis de ambiente (MUITO importante para segurança)
    secret: process.env.SESSION_SECRET || 'chave-fallback-insegura', 
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 } // 24 horas
}));

const ADMIN_PIN = process.env.ADMIN_PIN || '1111'; // ✅ Lendo PIN do ambiente

// --- Funções de Ajuda e Middleware ---

// CORREÇÃO FUSO HORÁRIO: FUNÇÃO PADRÃO (HOJE)
const getTodayDate = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
};

// CORREÇÃO FUSO HORÁRIO: FUNÇÃO PARA HISTÓRICO
const getFormattedDate = (dateString) => {
    const date = dateString ? new Date(dateString) : new Date();
    date.setHours(0, 0, 0, 0); 
    return date;
};

// Proteção de Rotas: Apenas Admin
const requireAdmin = (req, res, next) => {
    if (req.session.isAdmin) {
        next();
    } else {
        res.redirect('/'); 
    }
};

// Proteção de Rotas: Apenas Funcionário Logado
const requireEmployee = (req, res, next) => {
    if (req.session.employeeId) {
        next();
    } else {
        res.redirect('/'); 
    }
};

// --- ROTAS DE AUTENTICAÇÃO ---

app.get('/', (req, res) => {
    if (req.session.isAdmin) {
        return res.redirect('/admin');
    }
    if (req.session.employeeId) {
        return res.redirect('/employee');
    }
    res.render('login', { error: req.session.error, message: req.session.message });
    req.session.error = null;
    req.session.message = null;
});

app.post('/login', async (req, res) => {
    const { pin } = req.body;

    if (pin === ADMIN_PIN) {
        req.session.isAdmin = true;
        req.session.employeeId = null; 
        req.session.message = 'Administrador logado com sucesso.';
        return res.redirect('/admin');
    }

    const employee = await Employee.findOne({ pin, is_active: true });
    if (employee) {
        req.session.employeeId = employee._id;
        req.session.isAdmin = false;
        req.session.message = `Funcionário ${employee.name} logado.`;
        return res.redirect('/employee');
    }
    
    req.session.error = 'PIN incorreto ou não encontrado.';
    res.redirect('/');
});

app.get('/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) {
            return res.redirect('/admin');
        }
        res.redirect('/');
    });
});


// --- ROTAS DO ADMINISTRADOR (/admin) ---

// Rota Principal do Admin (Dashboard de Caixa - Lida com data selecionada ou hoje)
app.get('/admin', requireAdmin, async (req, res) => {
    // ✅ CORRIGIDO: Certifica que o Employee tem o campo 'totalConsumption' virtual (definido no modelo)
    const employees = await Employee.find({ is_active: true });
    
    // TRATAMENTO DA DATA E HISTÓRICO
    const dateQuery = req.query.date || new Date().toISOString().split('T')[0];
    const selectedDate = getFormattedDate(dateQuery); 
    
    let dailyCash = await DailyCash.findOne({ date: selectedDate });
    
    if (!dailyCash) {
        // Se for HOJE, cria um novo registro
        if (selectedDate.getTime() === getFormattedDate().getTime()) { 
             dailyCash = new DailyCash({ date: selectedDate });
             await dailyCash.save();
        } else {
            // Se for data anterior e não houver, usa um objeto vazio para exibição
            // Garante que o template não quebre ao acessar propriedades vazias
             dailyCash = new DailyCash().toObject();
             dailyCash.date = selectedDate; 
             dailyCash.initial_cash = 0; // Garante que a propriedade exista
             dailyCash.final_cash = 0;
             dailyCash.high_notes = 0;
             dailyCash.purchases_out = [];
             dailyCash.receivables = [];
             dailyCash.deliveries_log = [];
        }
    } else {
         dailyCash = dailyCash.toObject();
    }
    
    // --- CÁLCULOS ---
    const totalPurchasesOut = dailyCash.purchases_out.reduce((sum, item) => sum + item.value, 0);
    // ✅ CORRIGIDO: Garante que o totalDeliveriesPay use a propriedade correta 'payment_value'
    const totalDeliveriesPay = dailyCash.deliveries_log.reduce((sum, item) => sum + item.payment_value, 0);
    
    const saldoCaixa = dailyCash.final_cash + dailyCash.high_notes;
    const saldoLiquidoAtual = dailyCash.initial_cash + dailyCash.receivables.reduce((sum, item) => sum + item.value, 0) - totalPurchasesOut;
    
    const creditMessage = req.session.creditMessage;
    req.session.creditMessage = null;

    res.render('admin_dashboard', { 
        dailyCash,
        employees,
        totalPurchasesOut: totalPurchasesOut.toFixed(2),
        totalDeliveriesPay: totalDeliveriesPay.toFixed(2),
        saldoCaixa: saldoCaixa.toFixed(2),
        saldoLiquidoAtual: saldoLiquidoAtual.toFixed(2),
        selectedDate: dateQuery, 
        displayDate: selectedDate.toLocaleDateString('pt-BR'), 
        creditMessage: creditMessage,
        dayNames: ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] // ✅ CORRIGIDO: Ordem correta para map
    });
});

// 1. Rota para definir o CAIXA INICIAL do dia (ADMIN)
app.post('/cash/initial', requireAdmin, async (req, res) => {
    const selectedDate = req.body.date ? getFormattedDate(req.body.date) : getTodayDate();
    const { initial_cash } = req.body;
    
    try {
        await DailyCash.findOneAndUpdate(
            { date: selectedDate },
            { initial_cash: parseFloat(initial_cash) || 0 },
            { upsert: true, new: true } 
        );
        res.redirect(`/admin?date=${req.body.date || new Date().toISOString().split('T')[0]}`);
    } catch (error) {
        console.error('Erro ao definir caixa inicial:', error);
        res.status(500).send('Erro ao atualizar caixa inicial.');
    }
});

// 2. Rota para registrar SAÍDA DE COMPRA (ADMIN)
app.post('/cash/purchase', requireAdmin, async (req, res) => {
    const selectedDate = req.body.date ? getFormattedDate(req.body.date) : getTodayDate();
    const { description, value } = req.body;
    
    try {
        await DailyCash.findOneAndUpdate(
            { date: selectedDate },
            { $push: { purchases_out: { description, value: parseFloat(value) } } },
            { upsert: true, new: true }
        );
        res.redirect(`/admin?date=${req.body.date || new Date().toISOString().split('T')[0]}`);
    } catch (error) {
        console.error('Erro ao registrar saída de compra:', error);
        res.status(500).send('Erro ao registrar saída de compra.');
    }
});

// 3. Rota para FECHAMENTO DO DIA (ADMIN)
app.post('/cash/final', requireAdmin, async (req, res) => {
    const selectedDate = req.body.date ? getFormattedDate(req.body.date) : getTodayDate();
    const { final_cash, high_notes, receivables_names, receivables_values, delivery_employee, delivery_count } = req.body;
    
    // Lógica de Processamento Recebíveis/Entregas (mantida e refatorada para clareza)

    const processArray = (names, values) => {
        const result = [];
        const nameArray = Array.isArray(names) ? names : [names];
        const valueArray = Array.isArray(values) ? values : [values];

        nameArray.forEach((name, index) => {
            const value = parseFloat(valueArray[index]);
            if (name && !isNaN(value) && value > 0) {
                result.push({ name, value });
            }
        });
        return result;
    };
    
    const receivables = processArray(receivables_names, receivables_values).map(item => ({
        name: item.name,
        value: item.value
    }));


    const deliveries_log = [];
    const empArray = Array.isArray(delivery_employee) ? delivery_employee : [delivery_employee];
    const countArray = Array.isArray(delivery_count) ? delivery_count : [delivery_count];

    empArray.forEach((name, index) => {
        const count = parseInt(countArray[index]);
        if (name && !isNaN(count) && count > 0) {
            const payment_value = (count * 6) + 25;
            deliveries_log.push({
                employee_name: name,
                deliveries_count: count,
                payment_formula: `${count}x6 + 25`,
                payment_value: payment_value // ✅ USANDO payment_value para o cálculo
            });
        }
    });

    try {
        await DailyCash.findOneAndUpdate(
            { date: selectedDate },
            { 
                final_cash: parseFloat(final_cash) || 0,
                high_notes: parseFloat(high_notes) || 0,
                receivables: receivables,
                deliveries_log: deliveries_log
            },
            { upsert: true, new: true }
        );
        res.redirect(`/admin?date=${req.body.date || new Date().toISOString().split('T')[0]}`);
    } catch (error) {
        console.error('Erro no fechamento do dia:', error);
        res.status(500).send('Erro ao finalizar o dia.');
    }
});

// 4. Rota para Adicionar Funcionário (ADMIN)
app.post('/employee/add', requireAdmin, async (req, res) => {
    try {
        const { name, pin } = req.body;
        if (!name || !pin) return res.redirect('/admin');

        const newEmployee = new Employee({ name, pin });
        await newEmployee.save();
        res.redirect('/admin');
    } catch (error) {
        console.error('Erro ao adicionar funcionário:', error);
        res.status(500).send('Erro ao adicionar funcionário.');
    }
});

// 5. Rota para Desativar Funcionário (ADMIN)
app.post('/employee/deactivate/:id', requireAdmin, async (req, res) => {
    try {
        await Employee.findByIdAndUpdate(req.params.id, { is_active: false });
        res.redirect('/admin');
    } catch (error) {
        console.error('Erro ao desativar funcionário:', error);
        res.status(500).send('Erro ao desativar funcionário.');
    }
});

// 6. Rota para SALVAR ESCALA (ADMIN)
app.post('/employee/schedule/:id', requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { day, isWorking } = req.body;
        
        const newWorkingStatus = isWorking === 'true'; 
        
        const employee = await Employee.findById(id);

        if (!employee) {
            return res.status(404).send('Funcionário não encontrado.');
        }

        // ✅ CORREÇÃO: Accessando a propriedade 'schedule' corretamente
        employee.schedule.set(day, newWorkingStatus);
        employee.markModified('schedule'); 

        await employee.save();
        res.redirect('/admin');
    } catch (error) {
        console.error('Erro ao salvar a escala:', error);
        res.status(500).send('Erro interno ao atualizar a escala. Verifique o console do servidor para mais detalhes.');
    }
});


// 7. Rota para ADICIONAR CRÉDITO DIÁRIO AUTOMÁTICO (ADMIN)
app.post('/admin/add-daily-credit', requireAdmin, async (req, res) => {
    try {
        const today = getTodayDate();
        const dayNamesMap = { 'sunday': 'Domingo', 'monday': 'Segunda', 'tuesday': 'Terça', 'wednesday': 'Quarta', 'thursday': 'Quinta', 'friday': 'Sexta', 'saturday': 'Sábado' };
        
        const dayKey = new Date().toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
        const day = dayNamesMap[dayKey]; 

        const employees = await Employee.find({ is_active: true });
        let creditAddedCount = 0;

        for (const emp of employees) {
            // Verifica se o funcionário está escalado para o dia 
            // ✅ CORREÇÃO: Usando emp.schedule.get(day) para acessar corretamente o Map Mongoose
            if (emp.schedule.get(day)) {
                
                // Verifica se o crédito já foi dado hoje
                const lastCreditDate = emp.last_credit_date ? getFormattedDate(emp.last_credit_date) : null;
                
                if (!lastCreditDate || lastCreditDate.getTime() !== today.getTime()) {
                    const newCredit = 15; 
                    await Employee.findByIdAndUpdate(emp._id, {
                        $inc: { daily_credit_balance: newCredit }, 
                        last_credit_date: today 
                    });
                    creditAddedCount++;
                }
            }
        }

        req.session.creditMessage = `Crédito de R$15 adicionado para ${creditAddedCount} funcionário(s) escalado(s) hoje (${day}).`;
        res.redirect('/admin');
    } catch (error) {
        console.error('Erro ao adicionar crédito:', error);
        res.status(500).send('Erro ao adicionar crédito.');
    }
});

// Rota de Exportação de Dados Financeiros (CSV)
app.get('/admin/export', requireAdmin, async (req, res) => {
    try {
        const allDailyCash = await DailyCash.find({}).sort({ date: 1 });

        // ✅ NOVO: Inclui saldo esperado e diferença de caixa
        const data = allDailyCash.map(doc => {
            const totalPurchasesOut = doc.purchases_out.reduce((sum, item) => sum + item.value, 0);
            const totalReceivables = doc.receivables.reduce((sum, item) => sum + item.value, 0);
            const totalDeliveriesPay = doc.deliveries_log.reduce((sum, item) => sum + item.payment_value, 0);

            const totalCaixaContado = doc.final_cash + doc.high_notes;
            const expectedCash = doc.initial_cash + totalReceivables - totalPurchasesOut;
            const cashDifference = totalCaixaContado - expectedCash;
            
            return {
                Data: doc.date.toLocaleDateString('pt-BR'),
                Caixa_Inicial: doc.initial_cash.toFixed(2),
                Total_Recebiveis: totalReceivables.toFixed(2),
                Total_Saidas_Compras: totalPurchasesOut.toFixed(2),
                Caixa_Contado_Total: totalCaixaContado.toFixed(2),
                Caixa_Esperado: expectedCash.toFixed(2), // Adicionado para referência
                Diferenca_Caixa: cashDifference.toFixed(2),
                Custo_Entregas: totalDeliveriesPay.toFixed(2),
            };
        });

        // Define os campos e converte para CSV
        const fields = Object.keys(data[0]);
        const csv = parse(data, { fields, delimiter: ';', quote: '"' }); // ✅ CORREÇÃO: Usando ponto e vírgula para melhor compatibilidade com Excel em PT-BR

        // Envia o arquivo para download
        res.header('Content-Type', 'text/csv');
        res.attachment('Relatorio_Financeiro_Diario.csv');
        res.send(csv);

    } catch (error) {
        console.error('ERRO NA EXPORTAÇÃO:', error);
        res.status(500).send('Erro ao gerar relatório financeiro. Verifique o console do servidor.');
    }
});


// --- ROTA DO FUNCIONÁRIO (/employee) ---

// Rota Principal do Funcionário (Dashboard de Consumo)
app.get('/employee', requireEmployee, async (req, res) => {
    const employee = await Employee.findById(req.session.employeeId);
    
    if (!employee) {
        return res.redirect('/logout');
    }

    res.render('employee_dashboard', { 
        employee
    });
});

// 8. Rota para Registrar Consumo (FUNCIONÁRIO)
app.post('/employee/register-consumption', requireEmployee, async (req, res) => {
    try {
        const employeeId = req.session.employeeId; 
        const { description, value } = req.body;
        const consumptionValue = parseFloat(value);
        
        if (!consumptionValue || consumptionValue <= 0) {
            return res.status(400).send('Valor inválido.');
        }

        await Employee.findByIdAndUpdate(employeeId, {
            $inc: { daily_credit_balance: -consumptionValue },
            $push: { 
                // ✅ CORRIGIDO: Propriedade no esquema 'consumption_history'
                consumption_history: { 
                    description, 
                    value: consumptionValue 
                } 
            }
        });

        res.redirect('/employee');
    } catch (error) {
        console.error('Erro ao registrar consumo:', error);
        res.status(500).send('Erro ao registrar consumo.');
    }
});

// Removendo app.listen() para preparar o código para deploy Serverless (Vercel)
// Se você quiser rodar localmente, adicione: 
/* app.listen(PORT, () => {
    console.log(`Server rodando em http://localhost:${PORT}`);
});
*/

// ✅ ESSENCIAL PARA VERCEL SERVERLESS: Exporta o aplicativo Express
module.exports = app;