// #region 1. ESTADO Y NORMALIZADORES DE VENTAS PERDIDAS (EN VIVO DESDE RTDB tablero-pruebas)
window.datosHistorialVpRaw = {};

(function () {
    let vpModoTodos = false;
    let ultimoTextoPedido = '';
    let chartPiezas = null;
    let chartMotivos = null;
    let chartSinStock = null;
    let chartModelos = null;

    function normalizarMesAnioVP(fechaStr) {
        const p = String(fechaStr || '').split('/');
        if (p.length !== 3) return '';
        return `${p[1].trim().padStart(2, '0')}/${p[2].trim()}`;
    }

    function fechaCortaVP(fechaStr) {
        const p = String(fechaStr || '').split('/');
        if (p.length < 2) return String(fechaStr || '');
        return `${p[0].trim().padStart(2, '0')}/${p[1].trim().padStart(2, '0')}`;
    }

    function obtenerIdAsesorVP(asesorStr) {
        const a = String(asesorStr || '').toUpperCase();
        if (a.includes('JARED')) return 'JARED';
        if (a.includes('EUGENIA')) return 'EUGENIA';
        return 'OTRO';
    }

    function obtenerNombreAsesorVP(asesorStr) {
        const id = obtenerIdAsesorVP(asesorStr);
        if (id === 'JARED') return 'Luis Jared';
        if (id === 'EUGENIA') return 'Eugenia Narcia';
        return String(asesorStr || 'Sin Asesor');
    }

    function normalizarMotivoVP(texto = '') {
        const t = String(texto).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (t.includes('NO HAY') || t.includes('NO HABIA') || t.includes('REFACCION') || t.includes('EXISTENCIA') || t.includes('BACKORDER')) {
            return 'Sin existencia en Refacciones';
        }
        if (t.includes('PRESUPUESTO') || t.includes('DINERO') || t.includes('PRECIO') || t.includes('CARO')) {
            return 'Falta de presupuesto';
        }
        if (t.includes('TIEMPO')) return 'Falta de tiempo';
        if (t.includes('QUISO') || t.includes('MOMENTO') || t.includes('CONSULTA') || t.includes('POSPUSO') || t.includes('DESPUES')) {
            return 'Cliente lo pospuso';
        }
        return 'Otro';
    }

    function normalizarPiezaVP(texto = '', categoriaGuardada = '') {
        if (categoriaGuardada) return categoriaGuardada;
        const t = String(texto).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (t.includes('BALATA') || t.includes('FRENO') || t.includes('DISCO')) return 'Frenos / Balatas';
        if (t.includes('LLANTA') || t.includes('NEUMATICO')) return 'Llantas';
        if (t.includes('BATERIA') || t.includes('ACUMULADOR')) return 'Batería';
        if (t.includes('AMORTIGUADOR') || t.includes('HORQUILLA') || t.includes('SUSPENSION')) return 'Suspensión';
        if (t.includes('BANDA')) return 'Bandas';
        if (t.includes('FILTRO') || t.includes('ACEITE') || t.includes('BUJIA')) return 'Mantenimiento';
        return String(texto).trim() ? String(texto).trim().toUpperCase() : 'Otro';
    }

    function normalizarModeloVP(vehiculo = '') {
        const v = String(vehiculo).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        if (!v) return 'OTRO';
        if (v.includes('CRETA GRAND')) return 'CRETA GRAND';
        if (v.includes('CRETA')) return 'CRETA';
        if (v.includes('HB20') || v.includes('HB 20')) return 'HB20';
        if (v.includes('I10') || v.includes('I-10') || v.includes('I 10') || (v.includes('GRAND') && v.includes('10'))) return 'GRAND i10';
        if (v.includes('TUCSON')) return 'TUCSON';
        if (v.includes('ELANTRA')) return 'ELANTRA';
        if (v.includes('ACCENT')) return 'ACCENT';
        if (v.includes('SANTA FE') || v.includes('SANTAFE')) return 'SANTA FE';
        if (v.includes('PALISADE')) return 'PALISADE';
        if (v.includes('KONA')) return 'KONA';
        if (v.includes('IONIQ')) return 'IONIQ';
        if (v.includes('STARGAZER')) return 'STARGAZER';
        if (v.includes('VENUE')) return 'VENUE';
        if (v.includes('IX35') || v.includes('IX 35')) return 'IX35';
        if (v.includes('SEDAN')) return 'SEDÁN';
        return v.split(/\s+/)[0] || 'OTRO';
    }

    function obtenerMesAnioSeleccionado() {
        const mes = document.getElementById('select-mes')?.value || String(new Date().getMonth() + 1).padStart(2, '0');
        const anio = document.getElementById('select-anio')?.value || String(new Date().getFullYear());
        return `${mes}/${anio}`;
    }

    function seleccionarModeloVP(modelo) {
        const sel = document.getElementById('vp-filtro-modelo');
        if (!sel) return;
        const nuevo = (sel.value === modelo && modelo !== 'ALL') ? 'ALL' : modelo;
        if (!sel.querySelector(`option[value="${CSS.escape(nuevo)}"]`)) {
            sel.value = 'ALL';
        } else {
            sel.value = nuevo;
        }
        window.renderizarVentasPerdidasAdmin(true);
    }

    async function copiarTextoSeguro(texto) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(texto);
                return true;
            } catch { /* fallback */ }
        }
        try {
            const ta = document.createElement('textarea');
            ta.value = texto;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch {
            return false;
        }
    }
    // #endregion

    // #region 2. CÁLCULO Y RENDERIZADO DE KPIS, COMPARATIVA, PEDIDO Y GRÁFICAS
    function actualizarBadgeMenu(rezagadasCount) {
        const badge = document.getElementById('badgeVpAdmin');
        if (!badge) return;
        badge.innerText = String(rezagadasCount);
        badge.classList.toggle('oculto', rezagadasCount === 0);
    }

    function destruirODibujarBarraHorizontal(instanciaActual, canvasId, entradas, colorFondo, etiqueta, opcionesExtra = {}) {
        const canvas = document.getElementById(canvasId);
        if (!canvas || typeof Chart === 'undefined') return instanciaActual;

        const top = entradas.slice(0, 8);
        const hayDatos = top.length > 0;
        const labels = hayDatos ? top.map(([k]) => k) : ['Sin datos'];
        const values = hayDatos ? top.map(([, v]) => v) : [0];

        const bgColors = typeof colorFondo === 'function'
            ? labels.map((lbl, idx) => colorFondo(lbl, idx, hayDatos))
            : colorFondo;

        if (instanciaActual) instanciaActual.destroy();
        return new Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    label: etiqueta,
                    data: values,
                    backgroundColor: bgColors,
                    borderRadius: 6,
                    maxBarThickness: 24
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                onClick: opcionesExtra.onBarClick
                    ? (_, elements) => {
                        if (!hayDatos || !elements || elements.length === 0) return;
                        const idx = elements[0].index;
                        if (labels[idx]) opcionesExtra.onBarClick(labels[idx]);
                    }
                    : undefined,
                onHover: opcionesExtra.onBarClick
                    ? (evt, elements) => {
                        if (evt?.native?.target) evt.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                    }
                    : undefined,
                plugins: {
                    legend: { display: false },
                    tooltip: { backgroundColor: '#181818', padding: 9, cornerRadius: 8 }
                },
                scales: {
                    x: {
                        beginAtZero: true,
                        grid: { color: '#ece8dc' },
                        ticks: { stepSize: 1, precision: 0, color: '#5c5950', font: { size: 11 } }
                    },
                    y: {
                        grid: { display: false },
                        ticks: { color: '#181818', font: { size: 11, weight: '600' } }
                    }
                }
            }
        });
    }

    function destruirODibujarDonaMotivos(instanciaActual, canvasId, entradas) {
        const canvas = document.getElementById(canvasId);
        if (!canvas || typeof Chart === 'undefined') return instanciaActual;

        const hayDatos = entradas.length > 0;
        const labels = hayDatos ? entradas.map(([k]) => k) : ['Sin datos'];
        const values = hayDatos ? entradas.map(([, v]) => v) : [1];
        const colores = hayDatos
            ? ['#b83227', '#181818', '#b7791f', '#1d4ed8', '#5c5950', '#256d47']
            : ['#ece8dc'];

        if (instanciaActual) instanciaActual.destroy();
        return new Chart(canvas.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: colores.slice(0, labels.length),
                    borderWidth: 2,
                    borderColor: '#ffffff'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '58%',
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { boxWidth: 11, usePointStyle: true, pointStyle: 'circle', font: { size: 11 }, color: '#181818' }
                    },
                    tooltip: {
                        enabled: hayDatos,
                        backgroundColor: '#181818',
                        padding: 9,
                        cornerRadius: 8
                    }
                }
            }
        });
    }

    window.abrirModalBitacoraVP = function (idKey) {
        const cita = window.datosHistorialVpRaw?.[idKey];
        const modal = document.getElementById('vp-bitacora-modal');
        if (!cita || !modal) return;

        document.getElementById('vp-modal-titulo').innerText = `Folio ${cita.Folio || '-'} · ${cita.Cliente || 'Cliente'}`;
        document.getElementById('vp-modal-sub').innerText =
            `${obtenerNombreAsesorVP(cita.Asesor)} · ${cita.Fecha || ''} · ${cita.Vehiculo || ''} (${cita.Placas || 'S/P'})`;

        const piezasHtml = (cita.venta_perdida_array || []).map(r =>
            `<div>• <strong style="color:var(--color-error);">${window.escapeHTML(r.pieza || r.categoria || 'Pieza')}</strong> — <em>${window.escapeHTML(r.motivo || 'Sin motivo')}</em></div>`
        ).join('');
        document.getElementById('vp-modal-piezas').innerHTML =
            `<div style="font-size:0.7rem; font-weight:700; text-transform:uppercase; color:var(--texto-secundario); margin-bottom:4px;">Refacciones / Trabajos Rechazados</div>${piezasHtml}`;

        const seg = cita.seguimiento_vp || {};
        const notasEl = document.getElementById('vp-modal-notas');
        if (seg.bitacora && Object.keys(seg.bitacora).length > 0) {
            const logs = Object.values(seg.bitacora).sort((a, b) => (b.ts || 0) - (a.ts || 0));
            notasEl.innerHTML = logs.map(lg => `
                <div class="vp-modal-log-item">
                    <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:3px;">
                        <strong>${window.escapeHTML(lg.fechaStr || '')}</strong>
                        <span class="status-pill">${window.escapeHTML(lg.estatus || 'Seguimiento')}</span>
                    </div>
                    <div style="font-size:0.82rem; color:var(--texto-principal);">${window.escapeHTML(lg.nota || '')}</div>
                </div>
            `).join('');
        } else {
            notasEl.innerHTML = `<div style="padding:14px; text-align:center; color:var(--texto-secundario); font-size:0.82rem;">El asesor aún no ha registrado notas de contacto para esta orden.</div>`;
        }

        modal.style.display = 'flex';
    };

    window.renderizarVentasPerdidasAdmin = function (forzarGraficas = false) {
        const mesAnio = obtenerMesAnioSeleccionado();
        const filtroAsesor = document.getElementById('vp-filtro-asesor')?.value || 'ALL';
        const selModelo = document.getElementById('vp-filtro-modelo');
        const filtroEstatus = document.getElementById('vp-filtro-estatus')?.value || 'ALL';
        const textoBuscar = String(document.getElementById('vp-admin-buscar')?.value || '').trim().toUpperCase();
        const ahora = Date.now();

        // 1. Base completa de Ventas Perdidas
        const todasVP = Object.entries(window.datosHistorialVpRaw || {})
            .map(([key, c]) => ({
                ...c,
                _key: key,
                _mesAnio: normalizarMesAnioVP(c?.Fecha),
                _asesorId: obtenerIdAsesorVP(c?.Asesor),
                _asesorNom: obtenerNombreAsesorVP(c?.Asesor),
                _modelo: normalizarModeloVP(c?.Vehiculo)
            }))
            .filter(c => c && c.Fecha && Array.isArray(c.venta_perdida_array) && c.venta_perdida_array.length > 0)
            .sort((a, b) => (b.timestampEntrega || 0) - (a.timestampEntrega || 0));

        const delPeriodo = vpModoTodos ? todasVP : todasVP.filter(c => c._mesAnio === mesAnio);

        // Badge rojo del menú: VP del mes seleccionado con >= 3 días sin contacto
        const rezagadasMes = todasVP.filter(c => {
            if (c._mesAnio !== mesAnio) return false;
            const seg = c.seguimiento_vp;
            if (seg && seg.estatus) return false;
            const dias = c.timestampEntrega ? Math.floor((ahora - c.timestampEntrega) / 86400000) : 0;
            return dias >= 3;
        }).length;
        actualizarBadgeMenu(rezagadasMes);

        if (!forzarGraficas && window.vistaAdminActual !== 'ventas-perdidas') return;

        // 2. Poblar selector y chips de modelos con el conteo real del periodo (+ asesor si aplica)
        const baseParaModelos = filtroAsesor === 'ALL' ? delPeriodo : delPeriodo.filter(c => c._asesorId === filtroAsesor);
        const conteoModelosTodos = {};
        baseParaModelos.forEach(c => {
            conteoModelosTodos[c._modelo] = (conteoModelosTodos[c._modelo] || 0) + 1;
        });
        const ordModelosTodos = Object.entries(conteoModelosTodos).sort((a, b) => b[1] - a[1]);

        let filtroModelo = selModelo?.value || 'ALL';
        if (selModelo) {
            const existeActual = filtroModelo === 'ALL' || Boolean(conteoModelosTodos[filtroModelo]);
            if (!existeActual) filtroModelo = 'ALL';
            selModelo.innerHTML = `<option value="ALL">Todos los modelos (${baseParaModelos.length})</option>` +
                ordModelosTodos.map(([mod, cant]) =>
                    `<option value="${window.escapeHTML(mod)}" ${filtroModelo === mod ? 'selected' : ''}>${window.escapeHTML(mod)} (${cant})</option>`
                ).join('');
        }

        const chipsCont = document.getElementById('vp-modelos-chips');
        if (chipsCont) {
            if (ordModelosTodos.length === 0) {
                chipsCont.innerHTML = '';
            } else {
                const chipTodos = `<button type="button" class="vp-modelo-chip ${filtroModelo === 'ALL' ? 'activo' : ''}" data-modelo="ALL">Todos <span>${baseParaModelos.length}</span></button>`;
                const chipsMod = ordModelosTodos.map(([mod, cant]) =>
                    `<button type="button" class="vp-modelo-chip ${filtroModelo === mod ? 'activo' : ''}" data-modelo="${window.escapeHTML(mod)}">${window.escapeHTML(mod)} <span>${cant}</span></button>`
                ).join('');
                chipsCont.innerHTML = `<span class="vp-chips-lbl">Filtrar por carro:</span>${chipTodos}${chipsMod}`;
            }
        }

        const pillPer = document.getElementById('vp-admin-periodo-pill');
        if (pillPer) {
            const sufijoMod = filtroModelo !== 'ALL' ? ` · Solo ${filtroModelo}` : '';
            pillPer.innerText = (vpModoTodos ? '● En vivo · Histórico completo' : `● En vivo · Mes ${mesAnio}`) + sufijoMod;
        }

        // 3. Recibidos del periodo (cruzados por asesor y por modelo para incidencia exacta de Creta, Grand i10, etc.)
        const recibidosPorAsesor = { JARED: 0, EUGENIA: 0, OTRO: 0 };
        let totalRecibidosPeriodo = 0;
        Object.values(window.datosCitasRaw || {}).forEach(c => {
            if (!c || !c.Fecha) return;
            const asis = String(c.asistio || '').toLowerCase().trim();
            if (asis !== 'sí' && asis !== 'si') return;
            if (!vpModoTodos && normalizarMesAnioVP(c.Fecha) !== mesAnio) return;
            const idA = obtenerIdAsesorVP(c.Asesor);
            if (filtroAsesor !== 'ALL' && idA !== filtroAsesor) return;
            if (filtroModelo !== 'ALL' && normalizarModeloVP(c.Vehiculo) !== filtroModelo) return;
            recibidosPorAsesor[idA] = (recibidosPorAsesor[idA] || 0) + 1;
            totalRecibidosPeriodo++;
        });

        // Base filtrada por asesor y modelo
        const baseFiltrada = filtroModelo === 'ALL'
            ? baseParaModelos
            : baseParaModelos.filter(c => c._modelo === filtroModelo);

        // 4. Acumular KPIs, comparativa de asesores, rankings y sugerencia de pedido a Refacciones
        let totalPiezas = 0, porFaltaStock = 0, contactadas = 0, recuperadas = 0, enSeguimiento = 0, rezagadas3d = 0;
        let sumaDias = 0, conteoDias = 0;
        const conteoPiezas = {}, conteoMotivos = {}, conteoSinStock = {};
        const mapaPedido = {}; // clave: `${modelo}||${piezaExacta}`

        const mapaAsesores = {
            JARED: { id: 'JARED', nombre: 'Luis Jared', recibidos: recibidosPorAsesor.JARED || 0, ordenesVP: 0, piezas: 0, sinContacto: 0, contactadas: 0, recuperadas: 0, faltaStock: 0, sumaDias: 0, conteoDias: 0 },
            EUGENIA: { id: 'EUGENIA', nombre: 'Eugenia Narcia', recibidos: recibidosPorAsesor.EUGENIA || 0, ordenesVP: 0, piezas: 0, sinContacto: 0, contactadas: 0, recuperadas: 0, faltaStock: 0, sumaDias: 0, conteoDias: 0 }
        };

        baseFiltrada.forEach(c => {
            if (!mapaAsesores[c._asesorId]) {
                mapaAsesores[c._asesorId] = {
                    id: c._asesorId, nombre: c._asesorNom, recibidos: recibidosPorAsesor[c._asesorId] || 0,
                    ordenesVP: 0, piezas: 0, sinContacto: 0, contactadas: 0, recuperadas: 0, faltaStock: 0, sumaDias: 0, conteoDias: 0
                };
            }
            const st = mapaAsesores[c._asesorId];
            st.ordenesVP++;

            const seg = c.seguimiento_vp;
            if (seg && seg.estatus) {
                contactadas++;
                st.contactadas++;
                if (seg.estatus === 'Recuperada') {
                    recuperadas++;
                    st.recuperadas++;
                } else if (seg.estatus === 'En seguimiento') {
                    enSeguimiento++;
                }
                if (typeof seg.diasPrimerContacto === 'number') {
                    sumaDias += seg.diasPrimerContacto;
                    conteoDias++;
                    st.sumaDias += seg.diasPrimerContacto;
                    st.conteoDias++;
                }
            } else {
                st.sinContacto++;
                const dias = c.timestampEntrega ? Math.floor((ahora - c.timestampEntrega) / 86400000) : 0;
                if (dias >= 3) rezagadas3d++;
            }

            c.venta_perdida_array.forEach(r => {
                totalPiezas++;
                st.piezas++;
                const mot = normalizarMotivoVP(r.motivo);
                const catStd = normalizarPiezaVP(r.pieza, r.categoria);
                const piezaExacta = String(r.pieza || catStd || 'OTRO').trim().toUpperCase();
                const esSinStock = mot === 'Sin existencia en Refacciones';

                conteoMotivos[mot] = (conteoMotivos[mot] || 0) + 1;
                conteoPiezas[catStd] = (conteoPiezas[catStd] || 0) + 1;
                if (esSinStock) {
                    porFaltaStock++;
                    st.faltaStock++;
                    conteoSinStock[piezaExacta] = (conteoSinStock[piezaExacta] || 0) + 1;
                }

                // Acumular para tabla "Qué pedir a Refacciones" por Modelo + Pieza exacta
                const keyPed = `${c._modelo}||${piezaExacta}`;
                if (!mapaPedido[keyPed]) {
                    mapaPedido[keyPed] = {
                        modelo: c._modelo,
                        categoria: catStd,
                        pieza: piezaExacta,
                        sinStock: 0,
                        total: 0
                    };
                }
                mapaPedido[keyPed].total++;
                if (esSinStock) mapaPedido[keyPed].sinStock++;
            });
        });

        const ordPiezas = Object.entries(conteoPiezas).sort((a, b) => b[1] - a[1]);
        const ordMotivos = Object.entries(conteoMotivos).sort((a, b) => b[1] - a[1]);
        const ordSinStock = Object.entries(conteoSinStock).sort((a, b) => b[1] - a[1]);
        const listaPedido = Object.values(mapaPedido).sort((a, b) => (b.sinStock - a.sinStock) || (b.total - a.total));

        const pctIncid = totalRecibidosPeriodo > 0 ? ((baseFiltrada.length / totalRecibidosPeriodo) * 100).toFixed(1) : '0.0';
        const pctRecup = baseFiltrada.length > 0 ? Math.round((recuperadas / baseFiltrada.length) * 100) : 0;
        const pctContacto = baseFiltrada.length > 0 ? Math.round((contactadas / baseFiltrada.length) * 100) : 0;
        const promDias = conteoDias > 0 ? (sumaDias / conteoDias).toFixed(1) : '0.0';
        const pctStock = totalPiezas > 0 ? Math.round((porFaltaStock / totalPiezas) * 100) : 0;

        // Pintar tarjetas KPI
        document.getElementById('vp-kpi-ordenes').innerText = String(baseFiltrada.length);
        document.getElementById('vp-kpi-incidencia').innerText = `${pctIncid}% de ${totalRecibidosPeriodo} recibidos · ${totalPiezas} piezas`;
        document.getElementById('vp-kpi-recup').innerText = `${pctRecup}%`;
        document.getElementById('vp-kpi-recup-sub').innerText = `${recuperadas} recuperadas · ${enSeguimiento} en seguimiento`;

        const elCont = document.getElementById('vp-kpi-contacto');
        elCont.innerText = `${pctContacto}%`;
        elCont.style.color = pctContacto >= 80 ? 'var(--color-ok)' : (pctContacto >= 50 ? 'var(--color-alerta)' : 'var(--color-error)');
        document.getElementById('vp-kpi-contacto-sub').innerText = `Prom: ${promDias} d · ${rezagadas3d} sin contacto (+3d)`;

        document.getElementById('vp-kpi-sinstock').innerText = `${pctStock}%`;
        document.getElementById('vp-kpi-sinstock-sub').innerText = `${porFaltaStock} de ${totalPiezas} piezas · Top: ${ordSinStock[0]?.[0] || '—'}`;

        document.getElementById('vp-top-resumen-pill').innerText =
            filtroModelo !== 'ALL'
                ? `Modelo activo: ${filtroModelo} · Pieza top: ${ordPiezas[0]?.[0] || '—'}`
                : `Pieza top: ${ordPiezas[0]?.[0] || '—'} · Modelo top: ${ordModelosTodos[0]?.[0] || '—'}`;
        document.getElementById('vp-chart-piezas-pill').innerText = `${totalPiezas} piezas`;
        document.getElementById('vp-chart-stock-pill').innerText = `${porFaltaStock} sin stock`;
        document.getElementById('vp-chart-modelos-pill').innerText =
            filtroModelo !== 'ALL' ? `Filtrado: ${filtroModelo} (clic para quitar)` : 'Clic en una barra para filtrar';

        document.querySelectorAll('#vista-ventas-perdidas .admin-kpi-box[data-vp-filter]').forEach(card => {
            card.classList.toggle('kpi-activo', card.dataset.vpFilter === filtroEstatus);
        });

        // 5. Tabla "Qué pedir a Refacciones" (por modelo y pieza exacta)
        const tituloPed = document.getElementById('vp-pedido-titulo');
        if (tituloPed) {
            tituloPed.innerText = filtroModelo !== 'ALL'
                ? `📦 Qué pedir a Refacciones · ${filtroModelo}`
                : '📦 Qué pedir a Refacciones · Todos los modelos';
        }
        const conFaltaStock = listaPedido.filter(it => it.sinStock > 0);
        const pillPed = document.getElementById('vp-pedido-pill');
        if (pillPed) {
            pillPed.innerText = conFaltaStock.length > 0
                ? `${conFaltaStock.length} pieza(s) con falta de stock`
                : `${listaPedido.length} pieza(s) en demanda`;
        }

        const periodoTxt = vpModoTodos ? 'Histórico completo' : `Mes ${mesAnio}`;
        const lineasCopiar = listaPedido.slice(0, 25).map(it => {
            const prio = it.sinStock >= 2 ? '[URGENTE]' : (it.sinStock === 1 ? '[REVISAR STOCK]' : '[DEMANDA]');
            return `• ${it.modelo} | ${it.pieza} (${it.categoria}) — Sin stock: ${it.sinStock} · Total rechazos: ${it.total} ${prio}`;
        });
        ultimoTextoPedido = listaPedido.length > 0
            ? `PEDIDO SUGERIDO A REFACCIONES — ${filtroModelo !== 'ALL' ? filtroModelo : 'TODOS LOS MODELOS'} (${periodoTxt})\n${lineasCopiar.join('\n')}`
            : '';

        const tbodyPed = document.getElementById('tbody-vp-pedido');
        if (tbodyPed) {
            if (listaPedido.length === 0) {
                tbodyPed.innerHTML = `<tr><td colspan="6" style="padding:18px; color:var(--texto-secundario);">Sin piezas rechazadas para ${filtroModelo !== 'ALL' ? window.escapeHTML(filtroModelo) : 'este periodo'}.</td></tr>`;
            } else {
                tbodyPed.innerHTML = listaPedido.slice(0, 20).map(it => {
                    let prioBadge = `<span class="vp-badge vp-badge-neu">Demanda general</span>`;
                    if (it.sinStock >= 2) prioBadge = `<span class="vp-badge vp-badge-err">Pedir urgente</span>`;
                    else if (it.sinStock === 1) prioBadge = `<span class="vp-badge vp-badge-warn">Revisar stock</span>`;

                    return `<tr style="${it.sinStock >= 2 ? 'background:#fff7f7;' : ''}">
                        <td style="text-align:left;"><strong>${window.escapeHTML(it.modelo)}</strong></td>
                        <td style="text-align:left; color:var(--texto-secundario);">${window.escapeHTML(it.categoria)}</td>
                        <td style="text-align:left; font-weight:700;">${window.escapeHTML(it.pieza)}</td>
                        <td style="color:${it.sinStock > 0 ? 'var(--color-error)' : 'var(--texto-secundario)'}; font-weight:700;">${it.sinStock}</td>
                        <td><strong>${it.total}</strong></td>
                        <td>${prioBadge}</td>
                    </tr>`;
                }).join('');
            }
        }

        // 6. Tabla comparativa de asesores
        const filasAse = Object.values(mapaAsesores).filter(a => filtroAsesor === 'ALL' || a.id === filtroAsesor);
        const tbodyAse = document.getElementById('tbody-vp-asesores');
        if (tbodyAse) {
            let htmlAse = filasAse.map(a => {
                const inc = a.recibidos > 0 ? ((a.ordenesVP / a.recibidos) * 100).toFixed(1) : '0.0';
                const pCont = a.ordenesVP > 0 ? Math.round((a.contactadas / a.ordenesVP) * 100) : 0;
                const pRec = a.ordenesVP > 0 ? Math.round((a.recuperadas / a.ordenesVP) * 100) : 0;
                const pStk = a.piezas > 0 ? Math.round((a.faltaStock / a.piezas) * 100) : 0;
                const dProm = a.conteoDias > 0 ? (a.sumaDias / a.conteoDias).toFixed(1) + ' d' : '—';
                return `<tr>
                    <td style="text-align:left; font-weight:700;">${window.escapeHTML(a.nombre)}</td>
                    <td>${a.recibidos}</td>
                    <td><strong>${a.ordenesVP}</strong></td>
                    <td>${inc}%</td>
                    <td>${a.piezas}</td>
                    <td style="color:${a.sinContacto > 0 ? 'var(--color-error)' : 'var(--color-ok)'}; font-weight:700;">${a.sinContacto}</td>
                    <td style="color:${pCont >= 80 ? 'var(--color-ok)' : 'var(--color-alerta)'}; font-weight:700;">${pCont}%</td>
                    <td style="color:var(--color-ok); font-weight:700;">${a.recuperadas} (${pRec}%)</td>
                    <td>${dProm}</td>
                    <td style="color:var(--color-error); font-weight:600;">${pStk}%</td>
                </tr>`;
            }).join('');

            htmlAse += `<tr class="row-total">
                <td style="text-align:left;">TOTALES</td>
                <td>${totalRecibidosPeriodo}</td>
                <td>${baseFiltrada.length}</td>
                <td>${pctIncid}%</td>
                <td>${totalPiezas}</td>
                <td style="color:${(baseFiltrada.length - contactadas) > 0 ? 'var(--color-error)' : 'var(--color-ok)'};">${baseFiltrada.length - contactadas}</td>
                <td>${pctContacto}%</td>
                <td style="color:var(--color-ok);">${recuperadas} (${pctRecup}%)</td>
                <td>${conteoDias > 0 ? promDias + ' d' : '—'}</td>
                <td style="color:var(--color-error);">${pctStock}%</td>
            </tr>`;
            tbodyAse.innerHTML = htmlAse;
        }

        // 7. Gráficas Chart.js (la de modelos es clicable para filtrar directo a CRETA, GRAND i10, etc.)
        chartPiezas = destruirODibujarBarraHorizontal(chartPiezas, 'chartVpPiezas', ordPiezas, 'rgba(24, 24, 24, 0.82)', 'Piezas rechazadas');
        chartMotivos = destruirODibujarDonaMotivos(chartMotivos, 'chartVpMotivos', ordMotivos);
        chartSinStock = destruirODibujarBarraHorizontal(chartSinStock, 'chartVpSinStock', ordSinStock, 'rgba(184, 50, 39, 0.82)', 'Faltantes sin stock');
        chartModelos = destruirODibujarBarraHorizontal(
            chartModelos,
            'chartVpModelos',
            ordModelosTodos,
            (lbl, _, hay) => {
                if (!hay) return '#ece8dc';
                if (filtroModelo === 'ALL') return 'rgba(29, 78, 216, 0.82)';
                return lbl === filtroModelo ? 'rgba(184, 50, 39, 0.9)' : 'rgba(29, 78, 216, 0.25)';
            },
            'Órdenes con rechazo',
            { onBarClick: (modeloClick) => seleccionarModeloVP(modeloClick) }
        );

        // 8. Tabla de detalle filtrada por estatus y buscador
        const detalleFiltrado = baseFiltrada.filter(c => {
            const seg = c.seguimiento_vp || {};
            if (filtroEstatus === 'SIN_CONTACTO' && seg.estatus) return false;
            if (filtroEstatus === 'EN_SEGUIMIENTO' && seg.estatus !== 'En seguimiento') return false;
            if (filtroEstatus === 'RECUPERADA' && seg.estatus !== 'Recuperada') return false;
            if (filtroEstatus === 'PERDIDA' && seg.estatus !== 'Perdida definitiva') return false;
            if (filtroEstatus === 'SIN_STOCK') {
                const tieneSinStock = c.venta_perdida_array.some(r => normalizarMotivoVP(r.motivo) === 'Sin existencia en Refacciones');
                if (!tieneSinStock) return false;
            }
            if (textoBuscar) {
                const piezasTxt = c.venta_perdida_array.map(r => `${r.pieza || ''} ${r.categoria || ''} ${r.motivo || ''}`).join(' ');
                const hay = `${c.Folio || ''} ${c.Cliente || ''} ${c.Vehiculo || ''} ${c._modelo} ${c.Placas || ''} ${c._asesorNom} ${piezasTxt}`.toUpperCase();
                if (!hay.includes(textoBuscar)) return false;
            }
            return true;
        });

        const countEl = document.getElementById('vp-detalle-count');
        if (countEl) countEl.innerText = `${detalleFiltrado.length} registro(s)`;

        const tbodyDet = document.getElementById('tbody-vp-detalle');
        if (!tbodyDet) return;

        if (detalleFiltrado.length === 0) {
            tbodyDet.innerHTML = `<tr><td colspan="8" style="padding:20px; color:var(--texto-secundario);">Sin ventas perdidas para los filtros seleccionados.</td></tr>`;
            return;
        }

        tbodyDet.innerHTML = detalleFiltrado.map(c => {
            const piezasHtml = c.venta_perdida_array.map(r => {
                const motStd = normalizarMotivoVP(r.motivo);
                const clsMot = motStd === 'Sin existencia en Refacciones' ? 'color:var(--color-error); font-weight:600;' : 'color:var(--texto-secundario);';
                return `• <strong>${window.escapeHTML(r.pieza || r.categoria || 'Pieza')}</strong> <span style="${clsMot}">(${window.escapeHTML(r.motivo || 'Sin motivo')})</span>`;
            }).join('<br>');

            const seg = c.seguimiento_vp;
            const diasTrans = c.timestampEntrega ? Math.max(0, Math.floor((ahora - c.timestampEntrega) / 86400000)) : 0;
            let badgeSeg = '';
            if (!seg || !seg.estatus) {
                const cls = diasTrans >= 7 ? 'vp-badge-err' : (diasTrans >= 3 ? 'vp-badge-warn' : 'vp-badge-neu');
                badgeSeg = `<span class="vp-badge ${cls}">Sin contacto · ${diasTrans}d</span>`;
            } else {
                const cls = seg.estatus === 'Recuperada' ? 'vp-badge-ok' : (seg.estatus === 'Perdida definitiva' ? 'vp-badge-err' : 'vp-badge-info');
                const ordTxt = seg.ordenFactura ? `<div style="font-size:0.7rem; color:var(--color-ok); font-weight:700; margin-top:2px;">Ord: ${window.escapeHTML(seg.ordenFactura)}</div>` : '';
                const dTxt = seg.diasPrimerContacto !== undefined ? `<div style="font-size:0.69rem; color:var(--texto-secundario);">1er contacto: ${seg.diasPrimerContacto}d</div>` : '';
                badgeSeg = `<span class="vp-badge ${cls}">${window.escapeHTML(seg.estatus)}</span>${ordTxt}${dTxt}`;
            }

            const numNotas = seg?.bitacora ? Object.keys(seg.bitacora).length : 0;
            return `<tr>
                <td><strong>${window.escapeHTML(fechaCortaVP(c.Fecha))}</strong></td>
                <td><strong>${window.escapeHTML(c.Folio || '-')}</strong></td>
                <td style="text-align:left;">${window.escapeHTML(c._asesorNom)}</td>
                <td style="text-align:left;"><strong>${window.escapeHTML(c.Cliente || '-')}</strong><div style="font-size:0.72rem; color:var(--texto-secundario);">${window.escapeHTML(c.Vehiculo || '')}</div></td>
                <td><strong>${window.escapeHTML(c.Placas || 'S/P')}</strong></td>
                <td style="text-align:left; font-size:0.78rem; line-height:1.4;">${piezasHtml}</td>
                <td>${badgeSeg}</td>
                <td><button type="button" class="btn-pildora" style="padding:4px 10px; font-size:0.73rem;" onclick="window.abrirModalBitacoraVP('${window.escapeHTML(c._key)}')">Notas (${numNotas})</button></td>
            </tr>`;
        }).join('');
    };
    // #endregion

    // #region 3. SUSCRIPCIÓN EN TIEMPO REAL Y EVENTOS DE FILTRO
    document.addEventListener('DOMContentLoaded', () => {
        if (window.appPython) {
            window.appPython.database().ref('historial_completado').on('value', (snap) => {
                window.datosHistorialVpRaw = snap.val() || {};
                window.renderizarVentasPerdidasAdmin();
            }, (err) => console.error('Error leyendo historial_completado (Ventas Perdidas):', err));
        }

        const btnMes = document.getElementById('btnVpPeriodoMes');
        const btnTodos = document.getElementById('btnVpPeriodoTodos');
        btnMes?.addEventListener('click', () => {
            vpModoTodos = false;
            btnMes.classList.add('pildora-activa');
            btnTodos?.classList.remove('pildora-activa');
            window.renderizarVentasPerdidasAdmin(true);
        });
        btnTodos?.addEventListener('click', () => {
            vpModoTodos = true;
            btnTodos.classList.add('pildora-activa');
            btnMes?.classList.remove('pildora-activa');
            window.renderizarVentasPerdidasAdmin(true);
        });

        document.getElementById('vp-filtro-asesor')?.addEventListener('change', () => window.renderizarVentasPerdidasAdmin(true));
        document.getElementById('vp-filtro-modelo')?.addEventListener('change', () => window.renderizarVentasPerdidasAdmin(true));
        document.getElementById('vp-filtro-estatus')?.addEventListener('change', () => window.renderizarVentasPerdidasAdmin(true));
        document.getElementById('vp-admin-buscar')?.addEventListener('input', () => window.renderizarVentasPerdidasAdmin(true));

        // Delegación en chips rápidos de modelos (CRETA, GRAND i10, HB20, etc.)
        document.getElementById('vp-modelos-chips')?.addEventListener('click', (e) => {
            const chip = e.target.closest('.vp-modelo-chip');
            if (chip) seleccionarModeloVP(chip.dataset.modelo || 'ALL');
        });

        // Copiar lista de pedido a Refacciones
        document.getElementById('btnVpCopiarPedido')?.addEventListener('click', async () => {
            if (!ultimoTextoPedido) {
                if (typeof window.mostrarToast === 'function') window.mostrarToast('No hay piezas para copiar en este filtro.');
                return;
            }
            const ok = await copiarTextoSeguro(ultimoTextoPedido);
            if (typeof window.mostrarToast === 'function') {
                window.mostrarToast(ok ? 'Lista de pedido copiada al portapapeles.' : 'No se pudo copiar la lista.');
            }
        });

        document.querySelectorAll('#vista-ventas-perdidas .admin-kpi-box[data-vp-filter]').forEach(card => {
            card.addEventListener('click', () => {
                const sel = document.getElementById('vp-filtro-estatus');
                if (sel) sel.value = card.dataset.vpFilter;
                window.renderizarVentasPerdidasAdmin(true);
            });
        });
    });
    // #endregion
})();
