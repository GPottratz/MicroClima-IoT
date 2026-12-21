
/*(() => {
    const $ = (selector) => document.querySelector(selector);
    const escutarStatus = (selector) => $(selector);
    let chart = null;
    let periodoHoras = 24;
    let leiturasGrafico = [];
    let requisicaoGrafico = 0;

    async function requisicao(url, options = {}) {
        const resposta = await fetch(url, {
            credentials: "same-origin",
            ...options,
            headers: {
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...options.headers
            }
        });
        const dados = await resposta.json().catch(() => ({}));
        if (!resposta.ok) throw new Error(dados.msg || `Falha HTTP ${resposta.status}`);
        return dados;
    }

    function mostrarStatus(selector, mensagem, erro = false) {
        const elemento = escutarStatus(selector);
        if (!elemento) return;
        elemento.textContent = mensagem;
        elemento.style.color = erro ? "#b91c1c" : "var(--text-muted)";
    }

    function abrirModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.style.display = "flex";
    }

    function fecharModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.style.display = "none";
    }

    function preencherSeletorEstufas(seletor, valorAtual) {
        const select = $(seletor);
        if (!select) return;
        select.replaceChildren();
        for (const estufa of DADOS_PAINEL?.estufas || []) {
            const option = document.createElement("option");
            option.value = estufa._id;
            option.textContent = estufa.nome;
            option.selected = estufa._id === valorAtual;
            select.append(option);
        }
    }

    function abrirModalEstufa(estufa = null) {
        $("#greenhouse-modal-title").textContent = estufa ? "Editar estufa" : "Nova estufa";
        $("#greenhouse-id").value = estufa?._id || "";
        $("#greenhouse-name").value = estufa?.nome || "";
        $("#greenhouse-crop").value = estufa?.plantasao || "";
        $("#greenhouse-location").value = estufa?.localizasao || "";
        mostrarStatus("#greenhouse-status", "");
        abrirModal("modal-estufa");
        $("#greenhouse-name").focus();
    }

    function abrirModalSensor(sensor) {
        $("#sensor-id").value = sensor._id;
        $("#sensor-name").value = sensor.nome || "";
        preencherSeletorEstufas("#sensor-greenhouse", sensor.estufaId);
        mostrarStatus("#sensor-status-message", "");
        abrirModal("modal-sensor");
    }

    function atualizarSeletorGraficos() {
        const seletor = $("#chart-sensor");
        if (!seletor) return;
        const anterior = seletor.value;
        seletor.replaceChildren();
        const sensores = DADOS_PAINEL?.sensores || [];
        for (const sensor of sensores) {
            const option = document.createElement("option");
            option.value = sensor._id;
            option.dataset.serial = sensor.codigo_serial;
            option.textContent = `${sensor.nome} (${sensor.codigo_serial})`;
            seletor.append(option);
        }
        if (sensores.some(sensor => sensor.codigo_serial === anterior)) seletor.value = anterior;
        if (sensores.length === 0) {
            const option = document.createElement("option");
            option.value = "";
            option.textContent = "Nenhum sensor disponível";
            seletor.append(option);
        }
        desenharGrafico();
    }

    function atualizarSeletorAutomacoes() {
        const seletor = $("#automation-sensor");
        if (!seletor) return;
        const anterior = seletor.value;
        seletor.replaceChildren();
        for (const sensor of DADOS_PAINEL?.sensores || []) {
            const option = document.createElement("option");
            option.value = sensor._id;
            option.textContent = `${sensor.nome} (${sensor.codigo_serial})`;
            seletor.append(option);
        }
        if ((DADOS_PAINEL?.sensores || []).some(sensor => sensor._id === anterior)) seletor.value = anterior;
        if (seletor.options.length === 0) {
            const option = document.createElement("option");
            option.value = "";
            option.textContent = "Nenhum sensor disponível";
            seletor.append(option);
        }
    }

    async function comandarIrrigacao(endpoint, mensagem) {
        const sensorId = $("#automation-sensor").value;
        if (!sensorId) {
            mostrarStatus("#automation-status", "Vincule um sensor antes de configurar a irrigação.", true);
            return;
        }
        try {
            await requisicao(endpoint, { method: "POST", body: JSON.stringify({ sensorId }) });
            mostrarStatus("#automation-status", mensagem);
        } catch (erro) {
            mostrarStatus("#automation-status", erro.message, true);
        }
    }

    async function salvarProgramacao(evento) {
        evento.preventDefault();
        const sensorId = $("#automation-sensor").value;
        if (!sensorId) {
            mostrarStatus("#automation-status", "Vincule um sensor antes de configurar a irrigação.", true);
            return;
        }
        const agendamento = {
            horario_regar: $("#schedule-time").value,
            durasao_regar: String($("#schedule-duration").value),
            tipo_regar: "Programada"
        };
        try {
            await requisicao(`/sensor/irigasao/${encodeURIComponent(sensorId)}`, {
                method: "POST",
                body: JSON.stringify({ agendamentos: [agendamento] })
            });
            mostrarStatus("#automation-status", "Programação publicada para o sensor.");
        } catch (erro) {
            mostrarStatus("#automation-status", erro.message, true);
        }
    }

    function renderizarGrafico(leituras) {
        const canvas = $("#sensor-chart");
        if (!canvas || typeof Chart === "undefined") return;
        mostrarStatus("#chart-empty", leituras.length ? "" : "Sem leituras para este sensor e período.");
        const labels = leituras.map(leitura => new Date(leitura.data).toLocaleString());
        const dados = {
            labels,
            datasets: [
                {
                    label: "Temperatura (°C)",
                    data: leituras.map(leitura => Number(leitura.temperatura)),
                    borderColor: "#e05d44",
                    backgroundColor: "rgba(224, 93, 68, 0.12)",
                    yAxisID: "y",
                    tension: 0.25
                },
                {
                    label: "Umidade (%)",
                    data: leituras.map(leitura => Number(leitura.umidade)),
                    borderColor: "#168aad",
                    backgroundColor: "rgba(22, 138, 173, 0.12)",
                    yAxisID: "y1",
                    tension: 0.25
                }
            ]
        };

        if (!chart) {
            chart = new Chart(canvas, {
                type: "line",
                data: dados,
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: "index", intersect: false },
                    scales: {
                        y: { type: "linear", position: "left", title: { display: true, text: "°C" } },
                        y1: { type: "linear", position: "right", min: 0, max: 100, grid: { drawOnChartArea: false }, title: { display: true, text: "%" } }
                    }
                }
            });
        } else {
            chart.data = dados;
            chart.update();
        }
    }

    async function desenharGrafico() {
        const sensorId = $("#chart-sensor")?.value;
        const requestId = ++requisicaoGrafico;
        if (!sensorId) {
            leiturasGrafico = [];
            renderizarGrafico(leiturasGrafico);
            return;
        }

        try {
            const leituras = await requisicao(`/api/sensores/${encodeURIComponent(sensorId)}/leituras?horas=${periodoHoras}`);
            if (requestId !== requisicaoGrafico) return;
            leiturasGrafico = leituras;
            renderizarGrafico(leiturasGrafico);
        } catch (erro) {
            if (requestId !== requisicaoGrafico) return;
            leiturasGrafico = [];
            renderizarGrafico(leiturasGrafico);
            mostrarStatus("#chart-empty", erro.message, true);
        }
    }

    async function salvarEstufa(evento) {
        evento.preventDefault();
        const id = $("#greenhouse-id").value;
        const corpo = {
            nomeEstufa: $("#greenhouse-name").value.trim(),
            plantasao: $("#greenhouse-crop").value.trim(),
            localizasao: $("#greenhouse-location").value.trim()
        };
        const endpoint = id ? `/mudar/estufa/${encodeURIComponent(id)}` : "/criar/estufa";
        const payload = id ? { nome: corpo.nomeEstufa, plantasao: corpo.plantasao, localizasao: corpo.localizasao } : corpo;
        try {
            await requisicao(endpoint, { method: "POST", body: JSON.stringify(payload) });
            fecharModal("modal-estufa");
            await carregarDadosPainel();
        } catch (erro) {
            mostrarStatus("#greenhouse-status", erro.message, true);
        }
    }

    async function salvarSensor(evento) {
        evento.preventDefault();
        const id = $("#sensor-id").value;
        try {
            await requisicao(`/mudar/sensor/${encodeURIComponent(id)}`, {
                method: "POST",
                body: JSON.stringify({ nomeSensor: $("#sensor-name").value.trim(), estufaId: $("#sensor-greenhouse").value })
            });
            fecharModal("modal-sensor");
            await carregarDadosPainel();
        } catch (erro) {
            mostrarStatus("#sensor-status-message", erro.message, true);
        }
    }

    async function salvarPerfil(evento) {
        evento.preventDefault();
        const status = "#profile-status";
        try {
            const perfil = await requisicao("/usuario", {
                method: "POST",
                body: JSON.stringify({
                    nome: $("#profile-name").value.trim(),
                    contato: $("#profile-contact").value.trim(),
                    endereco: $("#profile-address").value.trim()
                })
            });
            mostrarStatus(status, "Dados atualizados.");
            $("#nome-usuario").textContent = perfil.nome;
            await carregarDadosPainel();
        } catch (erro) {
            mostrarStatus(status, erro.message, true);
        }
    }

    async function excluirEstufa(id) {
        const sensores = (DADOS_PAINEL?.sensores || []).filter(sensor => sensor.estufaId === id);
        if (sensores.length) {
            alert("Esta estufa ainda possui sensores. Transfira ou exclua os sensores antes de removê-la.");
            return;
        }
        if (!confirm("Excluir esta estufa? Esta ação não pode ser desfeita.")) return;
        try {
            await requisicao(`/deletar/estufa/${encodeURIComponent(id)}`, { method: "DELETE" });
            await carregarDadosPainel();
        } catch (erro) {
            alert(erro.message);
        }
    }

    async function excluirSensor(id) {
        const sensor = (DADOS_PAINEL?.sensores || []).find(item => item._id === id);
        if (!sensor || !confirm(`Excluir o sensor ${sensor.nome}? O histórico associado também será removido.`)) return;
        try {
            await requisicao(`/deletar/sensor/${encodeURIComponent(id)}`, { method: "DELETE" });
            await carregarDadosPainel();
        } catch (erro) {
            alert(erro.message);
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        document.querySelectorAll('[data-action="open-greenhouse"]').forEach(botao => {
            botao.addEventListener("click", () => abrirModalEstufa());
        });
        $("#greenhouse-form").addEventListener("submit", salvarEstufa);
        $("#sensor-form").addEventListener("submit", salvarSensor);
        $("#profile-form").addEventListener("submit", salvarPerfil);
        $("#schedule-form").addEventListener("submit", salvarProgramacao);
        $("#irrigation-start").addEventListener("click", () => comandarIrrigacao("/iniciar/irigasao", "Comando de irrigação enviado."));
        $("#irrigation-stop").addEventListener("click", () => comandarIrrigacao("/desligar/irigasao", "Comando para desligar enviado."));
        $("#chart-sensor").addEventListener("change", desenharGrafico);
        document.querySelectorAll(".chart-range").forEach(botao => botao.addEventListener("click", () => {
            periodoHoras = Number(botao.dataset.range);
            document.querySelectorAll(".chart-range").forEach(item => item.classList.toggle("active", item === botao));
            desenharGrafico();
        }));
        $("#grid-estufas").addEventListener("click", evento => {
            const botao = evento.target.closest("[data-action]");
            if (!botao) return;
            const { action, greenhouseId, sensorId } = botao.dataset;
            if (action === "edit-greenhouse") abrirModalEstufa(DADOS_PAINEL.estufas.find(item => item._id === greenhouseId));
            if (action === "delete-greenhouse") excluirEstufa(greenhouseId);
            if (action === "edit-sensor") {
                const sensor = DADOS_PAINEL.sensores.find(item => item._id === sensorId);
                if (sensor) abrirModalSensor(sensor);
            }
            if (action === "delete-sensor") excluirSensor(sensorId);
        });
        document.addEventListener("click", evento => {
            if (evento.target.matches('[data-action="close-greenhouse"]')) fecharModal("modal-estufa");
            if (evento.target.matches('[data-action="close-sensor"]')) fecharModal("modal-sensor");
            if (evento.target.classList.contains("modal-overlay")) evento.target.style.display = "none";
        });
        atualizarSeletorGraficos();
    });

    window.abrirModalSensor = abrirModalSensor;
    window.atualizarPainelExtra = dados => {
        DADOS_PAINEL = dados;
        $("#profile-name").value = dados.usuario?.nome || "";
        $("#profile-contact").value = dados.usuario?.contato || "";
        $("#profile-address").value = dados.usuario?.endereco || "";
        atualizarSeletorAutomacoes();
        atualizarSeletorGraficos();
    };
    window.atualizarGraficos = desenharGrafico;
    window.atualizarHistorico = leitura => {
        if (!leitura?.codigo_serial) return;
        const serialSelecionado = $("#chart-sensor")?.selectedOptions[0]?.dataset.serial;
        if (serialSelecionado !== leitura.codigo_serial) return;
        const limite = Date.now() - periodoHoras * 60 * 60 * 1000;
        leiturasGrafico = [...leiturasGrafico, leitura]
            .filter(item => new Date(item.data).getTime() >= limite)
            .sort((a, b) => new Date(a.data) - new Date(b.data));
        renderizarGrafico(leiturasGrafico);
    };
})();*/
(() => {
    const $ = (selector) => document.querySelector(selector);
    let chart = null;
    let periodoHoras = 24;
    let leiturasGrafico = [];
    let requisicaoGrafico = 0;

    // Função centralizada para requisições HTTP
    async function requisicao(url, options = {}) {
        const resposta = await fetch(url, {
            credentials: "same-origin",
            ...options,
            headers: {
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...options.headers
            }
        });
        const dados = await resposta.json().catch(() => ({}));
        if (!resposta.ok) throw new Error(dados.msg || `Falha HTTP ${resposta.status}`);
        return dados;
    }

    function mostrarStatus(selector, mensagem, erro = false) {
        const elemento = $(selector);
        if (!elemento) return;
        elemento.textContent = mensagem;
        elemento.style.color = erro ? "#b91c1c" : "var(--text-muted)";
    }

    function abrirModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.style.display = "flex";
    }

    function fecharModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.style.display = "none";
    }

    // Preenchimento dinâmico de selects de estufas
    function preencherSeletorEstufas(seletor, valorAtual) {
        const select = $(seletor);
        if (!select) return;
        select.replaceChildren();
        for (const estufa of DADOS_PAINEL?.estufas || []) {
            const option = document.createElement("option");
            option.value = estufa._id;
            option.textContent = estufa.nome;
            option.selected = estufa._id === valorAtual;
            select.append(option);
        }
    }

    // --- CRUD: ESTUFAS ---
    window.abrirModalEstufa = function (estufa = null) {
        $("#greenhouse-modal-title").textContent = estufa ? "Editar Estufa" : "Nova Estufa";
        $("#greenhouse-id").value = estufa?._id || "";
        $("#greenhouse-name").value = estufa?.nome || "";
        $("#greenhouse-crop").value = estufa?.plantasao || "";
        $("#greenhouse-location").value = estufa?.localizasao || "";
        mostrarStatus("#greenhouse-status", "");
        abrirModal("modal-estufa");
        $("#greenhouse-name").focus();
    };

    async function salvarEstufa(evento) {
        evento.preventDefault();
        const id = $("#greenhouse-id").value;
        const corpo = {
            nomeEstufa: $("#greenhouse-name").value.trim(),
            plantasao: $("#greenhouse-crop").value.trim(),
            localizasao: $("#greenhouse-location").value.trim()
        };
        // Rota correspondente ao seu back-end para criar ou atualizar estufa
        const endpoint = id ? `/mudar/estufa/${encodeURIComponent(id)}` : "/criar/estufa";
        const payload = id ? { nome: corpo.nomeEstufa, plantasao: corpo.plantasao, localizasao: corpo.localizasao } : corpo;

        try {
            await requisicao(endpoint, { method: "POST", body: JSON.stringify(payload) });
            fecharModal("modal-estufa");
            if (typeof carregarDadosPainel === "function") await carregarDadosPainel();
        } catch (erro) {
            mostrarStatus("#greenhouse-status", erro.message, true);
        }
    }

    async function excluirEstufa(id) {
        if (!confirm("Excluir esta estufa? Todos os sensores vinculados e respetivos dados históricos serão apagados permanentemente.")) return;
        try {
            await requisicao(`/deletar/estufa/${encodeURIComponent(id)}`, { method: "DELETE" });
            if (typeof carregarDadosPainel === "function") await carregarDadosPainel();
        } catch (erro) {
            alert(erro.message);
        }
    }

    // --- CRUD: SENSORES ---
    window.abrirModalSensor = function (sensor) {
        $("#sensor-id").value = sensor._id;
        $("#sensor-name").value = sensor.nome || "";
        preencherSeletorEstufas("#sensor-greenhouse", sensor.estufaId);
        mostrarStatus("#sensor-status-message", "");
        abrirModal("modal-sensor");
    };

    async function salvarSensor(evento) {
        evento.preventDefault();
        const id = $("#sensor-id").value;
        try {
            await requisicao(`/mudar/sensor/${encodeURIComponent(id)}`, {
                method: "POST",
                body: JSON.stringify({
                    nomeSensor: $("#sensor-name").value.trim(),
                    estufaId: $("#sensor-greenhouse").value
                })
            });
            fecharModal("modal-sensor");
            if (typeof carregarDadosPainel === "function") await carregarDadosPainel();
        } catch (erro) {
            mostrarStatus("#sensor-status-message", erro.message, true);
        }
    }

    async function excluirSensor(id) {
        const sensor = (DADOS_PAINEL?.sensores || []).find(item => item._id === id);
        if (!sensor || !confirm(`Excluir o sensor ${sensor.nome}? O histórico associado também será removido.`)) return;
        try {
            await requisicao(`/deletar/sensor/${encodeURIComponent(id)}`, { method: "DELETE" });
            if (typeof carregarDadosPainel === "function") await carregarDadosPainel();
        } catch (erro) {
            alert(erro.message);
        }
    }

    // --- GERENCIAMENTO DE PERFIL ---
    async function salvarPerfil(evento) {
        evento.preventDefault();
        const status = "#profile-status";
        try {
            const perfil = await requisicao("/usuario", {
                method: "POST",
                body: JSON.stringify({
                    nome: $("#profile-name").value.trim(),
                    contato: $("#profile-contact").value.trim(),
                    endereco: $("#profile-address").value.trim()
                })
            });
            mostrarStatus(status, "Perfil atualizado com sucesso.");
            if ($("#nome-usuario")) $("#nome-usuario").textContent = perfil.nome;
            if (typeof carregarDadosPainel === "function") await carregarDadosPainel();
        } catch (erro) {
            mostrarStatus(status, erro.message, true);
        }
    }

    // --- GRÁFICOS E INTERPRETAÇÃO DE DADOS ---
    function renderizarGrafico(leituras) {
        const canvas = $("#sensor-chart");
        if (!canvas || typeof Chart === "undefined") return;
        mostrarStatus("#chart-empty", leituras.length ? "" : "Sem leituras para este sensor e período.");

        const labels = leituras.map(leitura => new Date(leitura.data).toLocaleString());
        const dados = {
            labels,
            datasets: [
                {
                    label: "Temperatura (°C)",
                    data: leituras.map(leitura => Number(leitura.temperatura)),
                    borderColor: "#e05d44",
                    backgroundColor: "rgba(224, 93, 68, 0.12)",
                    yAxisID: "y",
                    tension: 0.25
                },
                {
                    label: "Umidade (%)",
                    data: leituras.map(leitura => Number(leitura.umidade)),
                    borderColor: "#168aad",
                    backgroundColor: "rgba(22, 138, 173, 0.12)",
                    yAxisID: "y1",
                    tension: 0.25
                }
            ]
        };

        if (!chart) {
            chart = new Chart(canvas, {
                type: "line",
                data: dados,
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: "index", intersect: false },
                    scales: {
                        y: { type: "linear", position: "left", title: { display: true, text: "°C" } },
                        y1: { type: "linear", position: "right", min: 0, max: 100, grid: { drawOnChartArea: false }, title: { display: true, text: "%" } }
                    }
                }
            });
        } else {
            chart.data = dados;
            chart.update();
        }
    }

    async function desenharGrafico() {
        const sensorId = $("#chart-sensor")?.value;
        const requestId = ++requisicaoGrafico;
        if (!sensorId) {
            leiturasGrafico = [];
            renderizarGrafico(leiturasGrafico);
            return;
        }

        try {
            const leituras = await requisicao(`/api/sensores/${encodeURIComponent(sensorId)}/leituras?horas=${periodoHoras}`);
            if (requestId !== requisicaoGrafico) return;
            leiturasGrafico = leituras;
            renderizarGrafico(leiturasGrafico);
        } catch (erro) {
            if (requestId !== requisicaoGrafico) return;
            leiturasGrafico = [];
            renderizarGrafico(leiturasGrafico);
            mostrarStatus("#chart-empty", erro.message, true);
        }
    }

    function atualizarSeletorGraficos() {
        const seletor = $("#chart-sensor");
        if (!seletor) return;
        const anterior = seletor.value;
        seletor.replaceChildren();
        const sensores = DADOS_PAINEL?.sensores || [];
        for (const sensor of sensores) {
            const option = document.createElement("option");
            option.value = sensor._id;
            option.dataset.serial = sensor.codigo_serial;
            option.textContent = `${sensor.nome} (${sensor.codigo_serial})`;
            seletor.append(option);
        }
        if (sensores.some(sensor => sensor.codigo_serial === anterior)) seletor.value = anterior;
        desenharGrafico();
    }

    // --- EVENT LISTENERS E INICIALIZAÇÃO ---
    document.addEventListener("DOMContentLoaded", () => {
        document.querySelectorAll('[data-action="open-greenhouse"]').forEach(botao => {
            botao.addEventListener("click", () => abrirModalEstufa());
        });

        if ($("#greenhouse-form")) $("#greenhouse-form").addEventListener("submit", salvarEstufa);
        if ($("#sensor-form")) $("#sensor-form").addEventListener("submit", salvarSensor);
        if ($("#profile-form")) $("#profile-form").addEventListener("submit", salvarPerfil);

        if ($("#chart-sensor")) $("#chart-sensor").addEventListener("change", desenharGrafico);

        document.querySelectorAll(".chart-range").forEach(botao => botao.addEventListener("click", () => {
            periodoHoras = Number(botao.dataset.range);
            document.querySelectorAll(".chart-range").forEach(item => item.classList.toggle("active", item === botao));
            desenharGrafico();
        }));

        // Delegação de cliques para edição e exclusão no grid
        const gridEstufas = $("#grid-estufas");
        if (gridEstufas) {
            gridEstufas.addEventListener("click", evento => {
                const botao = evento.target.closest("[data-action]");
                if (!botao) return;
                const { action, greenhouseId, sensorId } = botao.dataset;

                if (action === "edit-greenhouse") {
                    const estufa = DADOS_PAINEL?.estufas?.find(item => item._id === greenhouseId);
                    if (estufa) abrirModalEstufa(estufa);
                }
                if (action === "delete-greenhouse") excluirEstufa(greenhouseId);

                if (action === "edit-sensor") {
                    const sensor = DADOS_PAINEL?.sensores?.find(item => item._id === sensorId);
                    if (sensor) abrirModalSensor(sensor);
                }
                if (action === "delete-sensor") excluirSensor(sensorId);
            });
        }

        // Fechar modais ao clicar em cancelar ou fora
        document.addEventListener("click", evento => {
            if (evento.target.matches('[data-action="close-greenhouse"]')) fecharModal("modal-estufa");
            if (evento.target.matches('[data-action="close-sensor"]')) fecharModal("modal-sensor");
            if (evento.target.classList.contains("modal-overlay")) evento.target.style.display = "none";
        });

        atualizarSeletorGraficos();
    });

    // Funções Globais para atualização externa de dados
    window.atualizarPainelExtra = dados => {
        window.DADOS_PAINEL = dados;
        if ($("#profile-name")) $("#profile-name").value = dados.usuario?.nome || "";
        if ($("#profile-contact")) $("#profile-contact").value = dados.usuario?.contato || "";
        if ($("#profile-address")) $("#profile-address").value = dados.usuario?.endereco || "";
        atualizarSeletorGraficos();
    };
    window.atualizarGraficos = desenharGrafico;
})();