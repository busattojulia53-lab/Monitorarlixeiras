import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// CONFIGURAÇÃO DO SUPABASE
// ⚠️ IMPORTANTE: Substitua com os dados reais do seu painel do Supabase
const SUPABASE_URL = 'https://SEU_ID.supabase.co'
const SUPABASE_KEY = 'SUA_ANON_KEY'
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

// Estado local para gerenciar as lixeiras na memória do navegador
let lixeiras = [];

// Função que inicia a aplicação
async function init() {
    await carregarDadosIniciais();
    configurarRealtime();
}

// Busca as lixeiras e a última leitura cadastrada de cada uma
async function carregarDadosIniciais() {
    try {
        const { data, error } = await supabase
            .from('lixeiras')
            .select(`
                id, 
                nome, 
                localizacao, 
                altura_cm,
                leituras (
                    percentual_cheio,
                    criado_em
                )
            `)
            .order('criado_em', { foreignTable: 'leituras', ascending: false });
            
        if (error) throw error;

        // Formata os dados vindos do banco de forma amigável para o app
        lixeiras = data.map(l => {
            const ultimaLeitura = l.leituras && l.leituras[0] ? l.leituras[0] : null;
            return {
                id: l.id,
                nome: l.nome,
                localizacao: l.localizacao,
                percentual: ultimaLeitura ? Math.round(ultimaLeitura.percentual_cheio) : 0,
                atualizado_em: ultimaLeitura ? new Date(ultimaLeitura.criado_em) : null
            };
        });

        renderizarDashboard();
    } catch (err) {
        console.error("Erro ao buscar dados iniciais:", err.message);
    }
}

// Configura o canal Realtime para escutar novos dados enviados pelo ESP32
function configurarRealtime() {
    supabase
        .channel('mudancas-leituras')
        .on('postgres_changes', { 
            event: 'INSERT', 
            schema: 'public', 
            table: 'leituras' 
        }, (payload) => {
            processarNovaLeitura(payload.new);
        })
        .subscribe();
}

// Atualiza o estado da lixeira que acabou de mandar sinal
function processarNovaLeitura(leitura) {
    const index = lixeiras.findIndex(l => l.id === leitura.lixeira_id);
    if (index !== -1) {
        const lixeira = lixeiras[index];
        const nivelAntigo = lixeira.percentual;
        const novoNivel = Math.round(leitura.percentual_cheio);
        
        lixeira.percentual = novoNivel;
        lixeira.atualizado_em = new Date(leitura.criado_em);

        // Verifica se essa atualização gera algum alerta na tela
        verificarRegrasDeAlerta(lixeira, nivelAntigo, novoNivel);

        // Atualiza a tela visualmente
        renderizarDashboard();
    }
}

// Regras para disparar alertas no feed lateral
function verificarRegrasDeAlerta(lixeira, antigo, novo) {
    let msg = "";
    let tipo = ""; // success, warning, danger

    if (novo >= 80 && antigo < 80) {
        msg = `A lixeira "${lixeira.nome}" atingiu nível crítico (${novo}%).`;
        tipo = 'danger';
    } else if (novo < 20 && antigo >= 70) {
        msg = `A lixeira "${lixeira.nome}" foi esvaziada.`;
        tipo = 'success';
    } else if (novo >= 60 && antigo < 60) {
        msg = `A lixeira "${lixeira.nome}" está enchendo (${novo}%).`;
        tipo = 'warning';
    }

    if (msg) {
        adicionarAlertaNoFeed(msg, tipo);
    }
}

// Cria o elemento HTML do alerta e adiciona no topo do feed
function adicionarAlertaNoFeed(mensagem, tipo) {
    const feed = document.getElementById('feed-alertas');
    
    if (feed.querySelector('.text-gray-400')) feed.innerHTML = '';

    const cores = {
        danger: 'bg-red-50 border-red-200 text-red-800 fa-triangle-exclamation text-red-500',
        warning: 'bg-amber-50 border-amber-200 text-amber-800 fa-circle-exclamation text-amber-500',
        success: 'bg-green-50 border-green-200 text-green-800 fa-circle-check text-green-500'
    };

    const config = cores[tipo] || cores.warning;
    const classes = config.split(' ');

    const div = document.createElement('div');
    div.className = `p-3 rounded-lg border flex items-start gap-2.5 shadow-sm animate-slide-in ${classes[0]} ${classes[1]} ${classes[2]}`;
    
    const hora = new Date().toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit', second:'2-digit'});

    div.innerHTML = `
        <i class="fa-solid ${classes[3]} ${classes[4]} mt-0.5 text-base"></i>
        <div class="flex-1">
            <p class="font-medium">${mensagem}</p>
            <span class="text-[10px] opacity-70">${hora}</span>
        </div>
    `;

    feed.prepend(div);
}

// Renderiza os cards das lixeiras dinamicamente na tela
function renderizarDashboard() {
    calcularEMostrarMetricas();

    const listaContainer = document.getElementById('lista-lixeiras');
    if (lixeiras.length === 0) {
        listaContainer.innerHTML = '<p class="text-gray-500 text-center text-sm py-4">Nenhuma lixeira cadastrada.</p>';
        return;
    }

    listaContainer.innerHTML = lixeiras.map(lixeira => {
        let corBarra = 'bg-green-500'; let corBg = 'bg-green-50'; let corTexto = 'text-green-700';

        if (lixeira.percentual >= 80) {
            corBarra = 'bg-red-500'; corBg = 'bg-red-50'; corTexto = 'text-red-700';
        } else if (lixeira.percentual >= 60) {
            corBarra = 'bg-amber-500'; corBg = 'bg-amber-50'; corTexto = 'text-amber-700';
        }

        const ultimaVez = lixeira.atualizado_em ? lixeira.atualizado_em.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'}) : '--:--';

        return `
            <div class="border border-gray-100 rounded-xl p-4 bg-gray-50/50 hover:bg-gray-50 transition-colors">
                <div class="flex justify-between items-start mb-2">
                    <div>
                        <h4 class="font-bold text-gray-800">${lixeira.nome}</h4>
                        <p class="text-xs text-gray-500 flex items-center gap-1"><i class="fa-solid fa-location-dot"></i> ${lixeira.localizacao || 'Sem local'}</p>
                    </div>
                    <span class="px-2.5 py-1 text-xs font-bold rounded-full ${corBg} ${corTexto}">
                        ${lixeira.percentual}% Cheia
                    </span>
                </div>
                <div class="w-full bg-gray-200 rounded-full h-3.5 overflow-hidden shadow-inner">
                    <div class="${corBarra} h-3.5 rounded-full transition-all duration-500 ease-out" style="width: ${lixeira.percentual}%"></div>
                </div>
                <div class="flex justify-between text-[11px] text-gray-400 mt-2">
                    <span>Capacidade Total: ${lixeira.altura_cm || 0} cm</span>
                    <span>Último sinal: ${ultimaVez}</span>
                </div>
            </div>
        `;
    }).join('');
}

// Atualiza o bloco de números no topo do sistema
function calcularEMostrarMetricas() {
    const total = lixeiras.length;
    const criticas = lixeiras.filter(l => l.percentual >= 80).length;
    const somaPercentuais = lixeiras.reduce((acc, l) => acc + l.percentual, 0);
    const media = total > 0 ? Math.round(somaPercentuais / total) : 0;

    const datas = lixeiras.map(l => l.atualizado_em).filter(d => d !== null);
    const maisRecente = datas.length > 0 ? new Date(Math.max(...datas)) : null;

    document.getElementById('metric-total').innerText = total;
    document.getElementById('metric-criticas').innerText = criticas;
    document.getElementById('metric-media').innerText = `${media}%`;
    document.getElementById('metric-tempo').innerText = maisRecente ? maisRecente.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit', second:'2-digit'}) : '--:--';

    // Altera o comportamento do badge superior
    document.getElementById('qtd-alertas').innerText = criticas;
    const badge = document.getElementById('badge-alertas');
    if (criticas > 0) {
        badge.className = "flex items-center gap-1.5 bg-red-50 text-red-700 px-3 py-1.5 rounded-full border border-red-200 font-bold animate-bounce";
    } else {
        badge.className = "flex items-center gap-1.5 bg-gray-100 text-gray-700 px-3 py-1.5 rounded-full border border-gray-200";
    }
}

// Liga a aplicação assim que a janela carregar por completo
window.onload = init;