// #region 1. CONFIGURACIÓN GLOBAL, PALETA E INSTANCIAS
const instanciasGraficas = {
    termometro: null,
    proyeccion: null,
    asesores: null,
    taller: null,
    citasDiarias: null,
    noShowDiarios: null,
    sleepingDiarios: null,
    rentabilidadLineas: null,
    asesoresVentasDetalle: null,
    asesoresKpiRef: null,
    asesoresServicios: null,
    asesoresRecepcion: null
};

window.modoGraficaRentabilidad = 'total'; // 'total' | 'divisiones'
window.divisionGraficaRentabilidad = 'ALL';

const PALETA = {
    negro: '#181818',
    verde: '#256d47',
    rojo: '#b83227',
    alerta: '#b7791f',
    grisSuave: '#d6cfc0',
    grisTexto: '#5c5950',
    bordeGrid: '#ece8dc'
};

let timerDebounceGraficas = null;

function formatearEjeDinero(valor) {
    const num = window.parseNumero ? window.parseNumero(valor) : (parseFloat(valor) || 0);
    if (Math.abs(num) >= 1000000) return '$' + (num / 1000000).toFixed(1) + 'M';
    if (Math.abs(num) >= 1000) return '$' + (num / 1000).toFixed(0) + 'k';
    return '$' + num;
}

function leerPorcentajeDOM(id) {
    const el = document.getElementById(id);
    if (!el) return 0;
    return window.parseNumero(el.textContent);
}

function calcularAvanceIdealMes() {
    const mes = parseInt(document.getElementById('select-mes')?.value || '1', 10) - 1;
    const anio = parseInt(document.getElementById('select-anio')?.value || '2026', 10);
    const diasLV = window.parseNumero(document.getElementById('ret-dias-lv')?.value) || 22;
    const diasSab = window.parseNumero(document.getElementById('ret-dias-sab')?.value) || 4;
    const totalDias = diasLV + diasSab;

    const hoy = new Date();
    let transcurridos = 0;

    if (hoy.getFullYear() > anio || (hoy.getFullYear() === anio && hoy.getMonth() > mes)) {
        transcurridos = totalDias;
    } else if (hoy.getFullYear() < anio || (hoy.getFullYear() === anio && hoy.getMonth() < mes)) {
        transcurridos = 0;
    } else {
        for (let d = 1; d <= hoy.getDate(); d++) {
            if (new Date(anio, mes, d).getDay() !== 0) transcurridos++;
        }
        if (transcurridos > totalDias) transcurridos = totalDias;
    }

    const pctIdeal = totalDias > 0 ? (transcurridos / totalDias) * 100 : 0;
    return { totalDias, transcurridos, restantes: Math.max(0, totalDias - transcurridos), pctIdeal };
}

function renderizarGrafica(clave, canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    try {
        if (instanciasGraficas[clave]) instanciasGraficas[clave].destroy();
        instanciasGraficas[clave] = new Chart(canvas.getContext('2d'), config);
    } catch (err) {
        console.error(`Error renderizando gráfica (${clave}):`, err);
    }
}

window.GraficasCore = {
    PALETA,
    formatearEjeDinero,
    calcularAvanceIdealMes,
    renderizarGrafica
};
// #endregion

// #region 2. GRÁFICA 1: TERMÓMETRO DE AVANCE VS. DÍA DE HOY (%)
function dibujarTermometro30() {
    const { pctIdeal } = calcularAvanceIdealMes();

    const pill = document.getElementById('dash-dia-ideal-pill');
    if (pill) pill.innerText = `Ritmo ideal hoy: ${pctIdeal.toFixed(0)}%`;

    const ase = window.datosAsesoresGrafica || { objetivos: [], ventas: [] };
    const sumObjAse = (ase.objetivos || []).reduce((a, b) => a + b, 0);
    const sumVenAse = (ase.ventas || []).reduce((a, b) => a + b, 0);
    const alcAsesores = sumObjAse > 0 ? (sumVenAse / sumObjAse) * 100 : 0;

    const labels = [
        'Rentabilidad',
        'Ventas Refacciones',
        'Compras Refacciones',
        'Asesores',
        'Mantenimientos',
        'Órdenes Normales'
    ];

    const valores = [
        leerPorcentajeDOM('kpi-alcance'),
        leerPorcentajeDOM('alcance-tot-ref'),
        leerPorcentajeDOM('tot-alc-comp'),
        parseFloat(alcAsesores.toFixed(1)),
        leerPorcentajeDOM('ret-alcance-mant'),
        leerPorcentajeDOM('ret-alcance-ord')
    ];

    const colores = valores.map(v => v >= pctIdeal ? PALETA.verde : PALETA.rojo);
    const maxEscala = Math.max(100, Math.ceil(Math.max(...valores, pctIdeal) / 10) * 10);

    const pluginLineaHoy = {
        id: 'lineaRitmoIdeal',
        afterDatasetsDraw(chart) {
            const { ctx, chartArea: { top, bottom }, scales: { x } } = chart;
            const xPos = x.getPixelForValue(pctIdeal);
            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([5, 4]);
            ctx.lineWidth = 2;
            ctx.strokeStyle = PALETA.negro;
            ctx.moveTo(xPos, top);
            ctx.lineTo(xPos, bottom);
            ctx.stroke();

            ctx.fillStyle = PALETA.negro;
            ctx.font = "700 10px 'Inter', sans-serif";
            ctx.textAlign = 'center';
            ctx.fillText(`HOY ${pctIdeal.toFixed(0)}%`, xPos, top - 6);
            ctx.restore();
        }
    };

    renderizarGrafica('termometro', 'chartTermometro30', {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Avance Actual (%)',
                data: valores,
                backgroundColor: colores,
                borderRadius: 6,
                barThickness: 18
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: 18, right: 12 } },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: (ctx) => {
                            const val = ctx.parsed.x || 0;
                            const dif = val - pctIdeal;
                            const estado = dif >= 0
                                ? `▲ En ritmo (+${dif.toFixed(1)} pts)`
                                : `▼ Con rezago (${dif.toFixed(1)} pts)`;
                            return [
                                ` Avance actual: ${val.toFixed(1)}% (Esperado hoy: ${pctIdeal.toFixed(0)}%)`,
                                ` ${estado}`
                            ];
                        }
                    }
                }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    max: maxEscala,
                    grid: { color: PALETA.bordeGrid },
                    ticks: {
                        color: PALETA.grisTexto,
                        font: { family: "'Inter', sans-serif", size: 11 },
                        callback: (v) => v + '%'
                    }
                },
                y: {
                    grid: { display: false },
                    ticks: { color: PALETA.negro, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } }
                }
            }
        },
        plugins: [pluginLineaHoy]
    });
}
// #endregion

// #region 3. GRÁFICA 2: PROYECCIÓN DE CIERRE A 30 DÍAS (RENTABILIDAD)
function dibujarProyeccion30() {
    const { totalDias, transcurridos, restantes } = calcularAvanceIdealMes();
    const objetivo = window.parseNumero(document.getElementById('input-objetivo')?.value);
    const utilidadReal = window.parseNumero(document.getElementById('kpi-utilidad')?.textContent);

    const metaDiaria = totalDias > 0 ? objetivo / totalDias : 0;
    const esperadoHoy = metaDiaria * transcurridos;
    const ritmoActual = transcurridos > 0 ? utilidadReal / transcurridos : 0;
    const proyeccionCierre = ritmoActual * totalDias;
    const pctProy = objetivo > 0 ? (proyeccionCierre / objetivo) * 100 : 0;

    const faltante = Math.max(0, objetivo - utilidadReal);
    const cuotaRestante = restantes > 0 ? (faltante / restantes) : faltante;
    const elCuota = document.getElementById('dash-cuota-restante');
    if (elCuota) {
        elCuota.innerText = window.mxnFormat.format(cuotaRestante) + ' / día';
        elCuota.style.color = cuotaRestante <= ritmoActual ? 'var(--color-ok)' : 'var(--color-error)';
    }

    const pillProy = document.getElementById('dash-proy-pill');
    if (pillProy) {
        pillProy.innerText = `Proyección cierre: ${pctProy.toFixed(0)}%`;
        pillProy.style.color = pctProy >= 100 ? 'var(--color-ok)' : 'var(--color-error)';
    }

    renderizarGrafica('proyeccion', 'chartProyeccion30', {
        type: 'bar',
        data: {
            labels: ['Utilidad Acumulada', 'Esperado a Hoy', 'Proyección Cierre', 'Meta del Mes'],
            datasets: [{
                label: 'Monto ($)',
                data: [
                    Math.round(utilidadReal),
                    Math.round(esperadoHoy),
                    Math.round(proyeccionCierre),
                    Math.round(objetivo)
                ],
                backgroundColor: [
                    PALETA.negro,
                    PALETA.grisSuave,
                    proyeccionCierre >= objetivo ? PALETA.verde : PALETA.rojo,
                    '#9ca3af'
                ],
                borderRadius: 8,
                maxBarThickness: 46
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: (ctx) => {
                            const notas = [
                                'Lo que se lleva ganado hasta hoy',
                                'Lo que debería llevarse hoy según el calendario',
                                'Estimación al cierre si se mantiene el ritmo diario',
                                'Objetivo total configurado para el mes'
                            ];
                            return [
                                ` ${window.mxnFormat.format(ctx.parsed.y || 0)}`,
                                ` ${notas[ctx.dataIndex] || ''}`
                            ];
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: PALETA.negro, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: PALETA.bordeGrid },
                    border: { display: false },
                    ticks: {
                        color: PALETA.grisTexto,
                        font: { family: "'Inter', sans-serif", size: 11 },
                        callback: (v) => formatearEjeDinero(v)
                    }
                }
            }
        }
    });
}
// #endregion

// #region 4. GRÁFICAS 3 Y 4: ASESORES Y TALLER
function dibujarGraficaAsesores() {
    const aseData = window.datosAsesoresGrafica || { labels: [], objetivos: [], ventas: [] };
    const hayDatos = Array.isArray(aseData.labels) && aseData.labels.length > 0;

    renderizarGrafica('asesores', 'chartAsesores', {
        type: 'bar',
        data: {
            labels: hayDatos ? aseData.labels : ['Sin datos'],
            datasets: [
                { label: 'Meta Mensual', data: hayDatos ? aseData.objetivos : [0], backgroundColor: PALETA.grisSuave, borderRadius: 6, maxBarThickness: 32 },
                { label: 'Venta Real', data: hayDatos ? aseData.ventas : [0], backgroundColor: PALETA.negro, borderRadius: 6, maxBarThickness: 32 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'top', align: 'end', labels: { boxWidth: 10, usePointStyle: true, pointStyle: 'circle', color: PALETA.grisTexto } },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: (ctx) => ` ${ctx.dataset.label}: ${window.mxnFormat.format(ctx.parsed.y || 0)}`,
                        afterBody: (items) => {
                            if (!hayDatos || !items.length) return '';
                            const idx = items[0].dataIndex;
                            const obj = aseData.objetivos[idx] || 0;
                            const ven = aseData.ventas[idx] || 0;
                            if (obj <= 0) return '';
                            const pct = ((ven / obj) * 100).toFixed(1);
                            return [` Alcance logrado: ${pct}% de su meta`];
                        }
                    }
                }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } } },
                y: { beginAtZero: true, grid: { color: PALETA.bordeGrid }, border: { display: false }, ticks: { color: PALETA.grisTexto, callback: (v) => formatearEjeDinero(v) } }
            }
        }
    });
}

function dibujarGraficaTaller() {
    const mix = window.datosTallerGrafica || { mant: 0, rep: 0, diag: 0 };
    const mant = window.parseNumero(mix.mant);
    const rep = window.parseNumero(mix.rep);
    const diag = window.parseNumero(mix.diag);
    const total = mant + rep + diag;

    renderizarGrafica('taller', 'chartTaller', {
        type: 'doughnut',
        data: {
            labels: ['Mantenimiento', 'Reparación', 'Diagnóstico'],
            datasets: [{
                data: total > 0 ? [mant, rep, diag] : [1],
                backgroundColor: total > 0 ? [PALETA.negro, PALETA.alerta, PALETA.verde] : [PALETA.bordeGrid],
                borderWidth: 2,
                borderColor: '#ffffff',
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '64%',
            plugins: {
                legend: { position: 'right', labels: { boxWidth: 10, usePointStyle: true, pointStyle: 'circle', color: PALETA.grisTexto } },
                tooltip: {
                    enabled: total > 0,
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: (ctx) => {
                            const val = ctx.parsed || 0;
                            const pct = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
                            return ` ${ctx.label}: ${val} trabajo${val === 1 ? '' : 's'} (${pct}% del total)`;
                        }
                    }
                }
            }
        }
    });
}
// #endregion

// #region 4B. GRÁFICAS DE CITAS (CONTROL DIARIO, NO SHOW Y SLEEPING OVER)
window.dibujarGraficaCitasDiarias = function () {
    const canvas = document.getElementById('chartCitasDiarias');
    if (!canvas || typeof Chart === 'undefined') return;

    const LCI = 8;
    const LCS = 16;
    const dataCitas = window.datosCitasDiariasGrafica || { dias: [], conteos: [] };
    const hayDatos = Array.isArray(dataCitas.dias) && dataCitas.dias.length > 0;

    const conteos = hayDatos ? dataCitas.conteos : [0];
    const suma = conteos.reduce((acc, n) => acc + n, 0);
    const promedio = hayDatos ? (suma / conteos.length) : 0;

    const pill = document.getElementById('citas-promedio-pill');
    if (pill) {
        pill.innerText = `Promedio: ${promedio.toFixed(1)} / día · Mín: ${LCI} · Máx: ${LCS}`;
        pill.style.color = (promedio >= LCI && promedio <= LCS) ? 'var(--color-ok)' : 'var(--color-error)';
    }

    const maxDato = Math.max(...conteos, LCS);
    const ejeYMax = Math.ceil((maxDato + 2) / 2) * 2;

    const coloresPuntos = conteos.map(v => (v < LCI || v > LCS) ? PALETA.rojo : '#1d4ed8');
    const radiosPuntos = conteos.map(v => (v < LCI || v > LCS) ? 5.5 : 4);

    const pluginLimitesControl = {
        id: 'limitesControlCitas',
        afterDatasetsDraw(chart) {
            const { ctx, chartArea: { left, right }, scales: { y } } = chart;
            const lineas = [
                { valor: LCS, color: PALETA.rojo, texto: `Máx. ${LCS}` },
                { valor: promedio, color: PALETA.verde, texto: `Prom. ${promedio.toFixed(1)}` },
                { valor: LCI, color: PALETA.rojo, texto: `Mín. ${LCI}` }
            ];

            ctx.save();
            lineas.forEach(l => {
                if (l.valor === 0 && !hayDatos) return;
                const yPos = y.getPixelForValue(l.valor);
                ctx.beginPath();
                ctx.lineWidth = 1.8;
                ctx.strokeStyle = l.color;
                ctx.moveTo(left, yPos);
                ctx.lineTo(right, yPos);
                ctx.stroke();

                ctx.fillStyle = l.color;
                ctx.font = "700 11px 'Inter', sans-serif";
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(l.texto, right + 8, yPos);
            });
            ctx.restore();
        }
    };

    renderizarGrafica('citasDiarias', 'chartCitasDiarias', {
        type: 'line',
        data: {
            labels: hayDatos ? dataCitas.dias : ['Sin citas'],
            datasets: [{
                label: 'Citas del día',
                data: conteos,
                borderColor: '#1d4ed8',
                backgroundColor: '#1d4ed8',
                borderWidth: 2,
                tension: 0,
                pointBackgroundColor: coloresPuntos,
                pointBorderColor: '#ffffff',
                pointBorderWidth: 1.5,
                pointRadius: radiosPuntos,
                pointHoverRadius: 7
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { right: 82, top: 8 } },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        title: (items) => {
                            if (!hayDatos || !items.length) return '';
                            const idx = items[0].dataIndex;
                            return (dataCitas.diasCompletos && dataCitas.diasCompletos[idx]) || items[0].label;
                        },
                        label: (ctx) => {
                            const val = ctx.parsed.y || 0;
                            const estado = val < LCI
                                ? ` (Por debajo del mínimo de ${LCI})`
                                : (val > LCS ? ` (Arriba del máximo de ${LCS})` : ` (En rango ideal ${LCI}–${LCS})`);
                            return ` Citas del día: ${val}${estado}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } }
                },
                y: {
                    beginAtZero: true,
                    max: ejeYMax,
                    grid: { color: PALETA.bordeGrid },
                    ticks: { stepSize: 2, color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11 } }
                }
            }
        },
        plugins: [pluginLimitesControl]
    });
};

window.dibujarGraficaNoShowDiarios = function () {
    const canvas = document.getElementById('chartNoShowDiarios');
    if (!canvas || typeof Chart === 'undefined') return;

    const dataCitas = window.datosCitasDiariasGrafica || { dias: [], noShows: [] };
    const hayDatos = Array.isArray(dataCitas.dias) && dataCitas.dias.length > 0;
    const noShows = hayDatos ? (dataCitas.noShows || []) : [0];

    const suma = noShows.reduce((acc, n) => acc + n, 0);
    const promedio = hayDatos ? (suma / noShows.length) : 0;

    const pill = document.getElementById('noshow-promedio-pill');
    if (pill) {
        pill.innerText = `Total mes: ${suma} · Promedio: ${promedio.toFixed(1)} / día`;
        pill.style.color = suma > 0 ? 'var(--color-error)' : 'var(--color-ok)';
    }

    const maxDato = Math.max(...noShows, 3);

    renderizarGrafica('noShowDiarios', 'chartNoShowDiarios', {
        type: 'line',
        data: {
            labels: hayDatos ? dataCitas.dias : ['Sin datos'],
            datasets: [{
                label: 'No Show del día',
                data: noShows,
                borderColor: PALETA.rojo,
                backgroundColor: 'rgba(184, 50, 39, 0.08)',
                fill: true,
                borderWidth: 2,
                tension: 0,
                pointBackgroundColor: PALETA.rojo,
                pointBorderColor: '#ffffff',
                pointBorderWidth: 1.5,
                pointRadius: 4,
                pointHoverRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { right: 82, top: 8 } },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        title: (items) => {
                            if (!hayDatos || !items.length) return '';
                            const idx = items[0].dataIndex;
                            return (dataCitas.diasCompletos && dataCitas.diasCompletos[idx]) || items[0].label;
                        },
                        label: (ctx) => {
                            const val = ctx.parsed.y || 0;
                            const citasDia = (dataCitas.conteos && dataCitas.conteos[ctx.dataIndex]) || 0;
                            const pctTxt = citasDia > 0 ? ` (${Math.round((val / citasDia) * 100)}% de ${citasDia} citas)` : '';
                            return ` No asistieron (No Show): ${val}${pctTxt}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } }
                },
                y: {
                    beginAtZero: true,
                    suggestedMax: maxDato + 1,
                    grid: { color: PALETA.bordeGrid },
                    ticks: { stepSize: 1, precision: 0, color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11 } }
                }
            }
        }
    });
};

window.dibujarGraficaSleepingDiarios = function () {
    const canvas = document.getElementById('chartSleepingDiarios');
    if (!canvas || typeof Chart === 'undefined') return;

    const dataSleep = window.datosSleepingGrafica || { labels: [], conteos: [] };
    const hayDatos = Array.isArray(dataSleep.labels) && dataSleep.labels.length > 0;
    const conteos = hayDatos ? dataSleep.conteos : [0];
    const totalSleep = conteos.reduce((acc, n) => acc + n, 0);

    const pill = document.getElementById('sleeping-total-pill');
    if (pill) {
        pill.innerText = `Total rezago mes: ${totalSleep} unidad(es)`;
        pill.style.color = totalSleep > 0 ? 'var(--color-alerta)' : 'var(--color-ok)';
    }

    renderizarGrafica('sleepingDiarios', 'chartSleepingDiarios', {
        type: 'bar',
        data: {
            labels: hayDatos ? dataSleep.labels : ['Sin datos'],
            datasets: [{
                label: 'Sleeping Over',
                data: conteos,
                backgroundColor: conteos.map(v => v > 0 ? PALETA.alerta : PALETA.grisSuave),
                borderRadius: 6,
                maxBarThickness: 32
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: (ctx) => {
                            const val = ctx.parsed.y || 0;
                            return ` Autos sin entregar (Sleeping Over): ${val} unidad${val === 1 ? '' : 'es'}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } }
                },
                y: {
                    beginAtZero: true,
                    suggestedMax: Math.max(...conteos, 3) + 1,
                    grid: { color: PALETA.bordeGrid },
                    ticks: { stepSize: 1, precision: 0, color: PALETA.grisTexto, font: { family: "'Inter', sans-serif", size: 11 } }
                }
            }
        }
    });
};
// #endregion

// #region 4C. GRÁFICA DE LÍNEAS: RENTABILIDAD (VENTA S/IVA VS OBJETIVO TOTAL Y POR DIVISIONES)
function actualizarControlesRentabilidadGrafica() {
    const modo = window.modoGraficaRentabilidad || 'total';
    const divSel = window.divisionGraficaRentabilidad || 'ALL';

    const btnTotal = document.getElementById('btnRentModoTotal');
    const btnDiv = document.getElementById('btnRentModoDiv');
    const selectDiv = document.getElementById('select-rent-division');

    if (btnTotal) btnTotal.classList.toggle('pildora-activa', modo === 'total' && divSel === 'ALL');
    if (btnDiv) btnDiv.classList.toggle('pildora-activa', modo === 'divisiones' && divSel === 'ALL');
    if (selectDiv && selectDiv.value !== divSel) selectDiv.value = divSel;
}

window.dibujarGraficaRentabilidad = function () {
    const canvas = document.getElementById('chartRentabilidadLineas');
    if (!canvas || typeof Chart === 'undefined') return;

    const datos = window.datosRentabilidadGrafica || { divisiones: [], totalVenta: 0, totalObjetivo: 0 };
    const divisiones = Array.isArray(datos.divisiones) ? datos.divisiones : [];
    const modo = window.modoGraficaRentabilidad || 'total';
    const divSel = window.divisionGraficaRentabilidad || 'ALL';
    const tituloEl = document.getElementById('rent-chart-titulo');
    const pillEl = document.getElementById('rent-chart-estado-pill');

    actualizarControlesRentabilidadGrafica();

    // MODO COMPARATIVO POR DIVISIONES (Todas las divisiones en eje X)
    if (modo === 'divisiones' && divSel === 'ALL') {
        if (typeof window.actualizarAyudaGrafica === 'function') {
            window.actualizarAyudaGrafica('rentabilidad', 'divisiones');
        }
        const hayDatos = divisiones.length > 0;
        const labels = hayDatos ? divisiones.map(d => d.nombre) : ['Sin datos'];
        const ventas = hayDatos ? divisiones.map(d => Math.round(d.ventaSinIva)) : [0];
        const objetivos = hayDatos ? divisiones.map(d => Math.round(d.objetivo)) : [0];

        const puntosColor = hayDatos
            ? divisiones.map(d => (d.objetivo > 0 && d.ventaSinIva >= d.objetivo) ? PALETA.verde : PALETA.rojo)
            : [PALETA.grisTexto];

        const arribaCount = divisiones.filter(d => d.objetivo > 0 && d.ventaSinIva >= d.objetivo).length;
        const conObjCount = divisiones.filter(d => d.objetivo > 0).length;
        const alcGlobal = datos.totalObjetivo > 0 ? (datos.totalVenta / datos.totalObjetivo) * 100 : 0;

        if (tituloEl) tituloEl.innerText = 'Rentabilidad · Venta sin IVA vs Meta por División';
        if (pillEl) {
            if (!hayDatos) {
                pillEl.innerText = 'Carga ventas para visualizar';
                pillEl.style.color = 'var(--texto-secundario)';
            } else {
                const difGlobal = datos.totalVenta - datos.totalObjetivo;
                pillEl.innerText = `${arribaCount}/${conObjCount || divisiones.length} arriba · Global ${alcGlobal.toFixed(0)}% (${difGlobal >= 0 ? '+' : ''}${window.mxnFormat.format(difGlobal)})`;
                pillEl.style.color = difGlobal >= 0 ? 'var(--color-ok)' : 'var(--color-error)';
            }
        }

        renderizarGrafica('rentabilidadLineas', 'chartRentabilidadLineas', {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Meta del Mes ($)',
                        data: objetivos,
                        borderColor: PALETA.negro,
                        backgroundColor: 'transparent',
                        borderWidth: 2,
                        borderDash: [6, 4],
                        tension: 0.2,
                        pointRadius: 4,
                        pointBackgroundColor: PALETA.negro,
                        pointBorderColor: '#ffffff',
                        pointBorderWidth: 1.5
                    },
                    {
                        label: 'Venta Real sin IVA ($)',
                        data: ventas,
                        borderColor: datos.totalVenta >= datos.totalObjetivo ? PALETA.verde : PALETA.rojo,
                        backgroundColor: datos.totalVenta >= datos.totalObjetivo ? 'rgba(37, 109, 71, 0.10)' : 'rgba(184, 50, 39, 0.08)',
                        fill: true,
                        borderWidth: 2.5,
                        tension: 0.25,
                        pointRadius: 6,
                        pointHoverRadius: 8,
                        pointBackgroundColor: puntosColor,
                        pointBorderColor: '#ffffff',
                        pointBorderWidth: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        position: 'top',
                        align: 'end',
                        labels: { boxWidth: 12, usePointStyle: true, pointStyle: 'circle', color: PALETA.grisTexto }
                    },
                    tooltip: {
                        backgroundColor: PALETA.negro,
                        padding: 11,
                        cornerRadius: 8,
                        callbacks: {
                            label: (ctx) => ` ${ctx.dataset.label}: ${window.mxnFormat.format(ctx.parsed.y || 0)}`,
                            afterBody: (items) => {
                                if (!hayDatos || !items.length) return '';
                                const idx = items[0].dataIndex;
                                const d = divisiones[idx];
                                if (!d) return '';
                                const dif = d.ventaSinIva - d.objetivo;
                                const alc = d.objetivo > 0 ? ((d.ventaSinIva / d.objetivo) * 100).toFixed(1) + '%' : 'N/A';
                                const estado = dif >= 0 ? '▲ Arriba' : '▼ Abajo';
                                return [` ${estado}: ${dif >= 0 ? '+' : ''}${window.mxnFormat.format(dif)} (Alcance: ${alc})`];
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: PALETA.negro, font: { family: "'Inter', sans-serif", size: 11, weight: '600' } }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: PALETA.bordeGrid },
                        border: { display: false },
                        ticks: { color: PALETA.grisTexto, callback: (v) => formatearEjeDinero(v) }
                    }
                }
            }
        });
        return;
    }

    // MODO CURVA DEL MES CON CORTES DIARIOS REALES (TOTAL O UNA DIVISIÓN INDIVIDUAL)
    if (typeof window.actualizarAyudaGrafica === 'function') {
        window.actualizarAyudaGrafica('rentabilidad', divSel !== 'ALL' ? 'division_individual' : 'total');
    }
    let ventaRealActual = datos.totalVenta || 0;
    let objetivoTotal = datos.totalObjetivo || 0;
    let etiquetaNombre = 'Total Agencia';

    if (divSel !== 'ALL') {
        const divObj = divisiones.find(d => d.nombre === divSel);
        etiquetaNombre = `División ${divSel}`;
        ventaRealActual = divObj ? divObj.ventaSinIva : 0;
        objetivoTotal = divObj ? divObj.objetivo : 0;
    }

    const mesNum = parseInt(document.getElementById('select-mes')?.value || '1', 10) - 1;
    const anioNum = parseInt(document.getElementById('select-anio')?.value || '2026', 10);
    const ultimoDiaMes = new Date(anioNum, mesNum + 1, 0).getDate();
    const hoy = new Date();
    const esMesActual = (hoy.getFullYear() === anioNum && hoy.getMonth() === mesNum);
    const esMesPasado = (hoy.getFullYear() > anioNum || (hoy.getFullYear() === anioNum && hoy.getMonth() > mesNum));

    const nombresDia = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const nombresDiaLargo = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const curvaGuardada = window.curvaDiariaRentabilidad || {};

    // Construir días laborales reales del mes (L-S, incluyendo domingos solo si hubo corte ese día)
    const diasHabiles = [];
    for (let d = 1; d <= ultimoDiaMes; d++) {
        const clave = String(d).padStart(2, '0');
        const diaSem = new Date(anioNum, mesNum, d).getDay();
        if (diaSem !== 0 || curvaGuardada[clave]) {
            diasHabiles.push({ dia: d, clave, diaSem });
        }
    }

    const totalSlots = Math.max(1, diasHabiles.length);
    const labels = ['Inicio'];
    const labelsLargo = ['Inicio de mes'];
    const serieObjetivo = [0];
    const serieReal = [0];
    const radiosReales = [0];

    let cortesRealesCount = 0;
    let ultimoIdxReal = 0;
    let ultimoValorReal = 0;
    let idxHoy = 0;

    diasHabiles.forEach((info, i) => {
        const slot = i + 1;
        labels.push(`${nombresDia[info.diaSem]} ${info.dia}`);
        labelsLargo.push(`${nombresDiaLargo[info.diaSem]} ${info.dia}`);
        serieObjetivo.push(Math.round((objetivoTotal / totalSlots) * slot));

        if (esMesActual && info.dia <= hoy.getDate()) idxHoy = slot;
        else if (esMesPasado) idxHoy = totalSlots;

        const corte = curvaGuardada[info.clave];
        if (corte) {
            const valCorte = divSel === 'ALL'
                ? window.parseNumero(corte.totalVenta)
                : window.parseNumero(corte.divisiones?.[divSel]);
            serieReal.push(Math.round(valCorte));
            radiosReales.push(5.5);
            cortesRealesCount++;
            ultimoIdxReal = slot;
            ultimoValorReal = valCorte;
        } else {
            serieReal.push(null);
            radiosReales.push(0);
        }
    });

    // Respaldo si el mes tiene venta cargada pero todavía sin cortes en curvaDiaria
    if (cortesRealesCount === 0 && ventaRealActual > 0) {
        const slotRespaldo = idxHoy > 0 ? idxHoy : totalSlots;
        serieReal[slotRespaldo] = Math.round(ventaRealActual);
        radiosReales[slotRespaldo] = 6;
        ultimoIdxReal = slotRespaldo;
        ultimoValorReal = ventaRealActual;
    }

    // Proyección al cierre desde el último corte real registrado
    const serieProyeccion = new Array(totalSlots + 1).fill(null);
    if (ultimoIdxReal > 0 && ultimoIdxReal < totalSlots && ultimoValorReal > 0) {
        const ritmoReal = ultimoValorReal / ultimoIdxReal;
        for (let s = ultimoIdxReal; s <= totalSlots; s++) {
            serieProyeccion[s] = Math.round(ritmoReal * s);
        }
    }

    const idxRefComparacion = ultimoIdxReal > 0 ? ultimoIdxReal : (idxHoy > 0 ? idxHoy : totalSlots);
    const esperadoRef = serieObjetivo[idxRefComparacion] || 0;
    const difRef = ultimoValorReal - esperadoRef;
    const vaArriba = objetivoTotal > 0 ? (ultimoValorReal >= esperadoRef) : (ultimoValorReal > 0);
    const pctVsIdeal = esperadoRef > 0 ? (ultimoValorReal / esperadoRef) * 100 : (objetivoTotal > 0 ? (ultimoValorReal / objetivoTotal) * 100 : 0);

    const colorLineaReal = vaArriba ? PALETA.verde : PALETA.rojo;
    const colorRellenoReal = vaArriba ? 'rgba(37, 109, 71, 0.12)' : 'rgba(184, 50, 39, 0.10)';

    if (tituloEl) tituloEl.innerText = `Rentabilidad · ${etiquetaNombre} (Curva Real vs Objetivo)`;
    if (pillEl) {
        if (ultimoValorReal === 0 && objetivoTotal === 0) {
            pillEl.innerText = 'Carga ventas u objetivo para visualizar';
            pillEl.style.color = 'var(--texto-secundario)';
        } else {
            const flecha = vaArriba ? '▲ Arriba del objetivo' : '▼ Abajo del objetivo';
            const txtCortes = cortesRealesCount > 0
                ? `${cortesRealesCount} corte${cortesRealesCount > 1 ? 's' : ''} real${cortesRealesCount > 1 ? 'es' : ''}`
                : 'corte actual';
            pillEl.innerText = `${flecha} (${difRef >= 0 ? '+' : ''}${window.mxnFormat.format(difRef)} · ${pctVsIdeal.toFixed(0)}%) · ${txtCortes}`;
            pillEl.style.color = vaArriba ? 'var(--color-ok)' : 'var(--color-error)';
        }
    }

    const pluginLineaDiaHoy = {
        id: 'lineaDiaHoyRentabilidad',
        afterDatasetsDraw(chart) {
            const marca = idxHoy > 0 ? idxHoy : ultimoIdxReal;
            if (marca <= 0 || marca > totalSlots) return;
            const { ctx, chartArea: { top, bottom }, scales: { x } } = chart;
            const xPos = x.getPixelForValue(marca);
            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = PALETA.grisTexto;
            ctx.moveTo(xPos, top);
            ctx.lineTo(xPos, bottom);
            ctx.stroke();

            ctx.fillStyle = PALETA.negro;
            ctx.font = "700 10px 'Inter', sans-serif";
            ctx.textAlign = 'center';
            ctx.fillText(esMesActual ? `HOY (${labels[marca]})` : labels[marca], xPos, top - 6);
            ctx.restore();
        }
    };

    renderizarGrafica('rentabilidadLineas', 'chartRentabilidadLineas', {
        type: 'line',
        data: {
            labels,
            datasets: [
                {
                    label: 'Meta Ideal Acumulada ($)',
                    data: serieObjetivo,
                    borderColor: PALETA.negro,
                    backgroundColor: 'transparent',
                    borderWidth: 2,
                    borderDash: [6, 4],
                    tension: 0,
                    pointRadius: (ctx) => (ctx.dataIndex === totalSlots ? 4 : 0),
                    pointBackgroundColor: PALETA.negro,
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 1.5
                },
                {
                    label: 'Venta Real sin IVA ($)',
                    data: serieReal,
                    borderColor: colorLineaReal,
                    backgroundColor: colorRellenoReal,
                    fill: true,
                    spanGaps: true,
                    borderWidth: 3,
                    tension: 0.18,
                    pointRadius: radiosReales,
                    pointHoverRadius: 7,
                    pointBackgroundColor: colorLineaReal,
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 2
                },
                {
                    label: 'Proyección al Cierre ($)',
                    data: serieProyeccion,
                    borderColor: colorLineaReal,
                    backgroundColor: 'transparent',
                    borderWidth: 2,
                    borderDash: [4, 4],
                    spanGaps: true,
                    tension: 0,
                    pointRadius: (ctx) => (ctx.dataIndex === totalSlots ? 4.5 : 0),
                    pointBackgroundColor: colorLineaReal,
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 1.5
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: 18, right: 12 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    position: 'top',
                    align: 'end',
                    labels: { boxWidth: 12, usePointStyle: true, pointStyle: 'circle', color: PALETA.grisTexto }
                },
                tooltip: {
                    backgroundColor: PALETA.negro,
                    padding: 11,
                    cornerRadius: 8,
                    callbacks: {
                        title: (items) => {
                            if (!items.length) return '';
                            const idx = items[0].dataIndex;
                            return labelsLargo[idx] || items[0].label;
                        },
                        label: (ctx) => {
                            if (ctx.parsed.y === null || ctx.parsed.y === undefined) return null;
                            return ` ${ctx.dataset.label}: ${window.mxnFormat.format(ctx.parsed.y)}`;
                        },
                        afterBody: (items) => {
                            if (!items.length) return '';
                            const idx = items[0].dataIndex;
                            const real = serieReal[idx];
                            const ideal = serieObjetivo[idx];
                            if (real === null || real === undefined || !ideal) return '';
                            const dif = real - ideal;
                            const pct = ((real / ideal) * 100).toFixed(0);
                            const estado = dif >= 0 ? '▲ Arriba de la meta' : '▼ Abajo de la meta';
                            return [` ${estado}: ${dif >= 0 ? '+' : ''}${window.mxnFormat.format(dif)} (${pct}%)`];
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        color: PALETA.grisTexto,
                        maxTicksLimit: 12,
                        font: { family: "'Inter', sans-serif", size: 11, weight: '600' }
                    }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: PALETA.bordeGrid },
                    border: { display: false },
                    ticks: { color: PALETA.grisTexto, callback: (v) => formatearEjeDinero(v) }
                }
            }
        },
        plugins: [pluginLineaDiaHoy]
    });
};
// #endregion

// #region 5. ORQUESTADOR GLOBAL
window.actualizarGraficas = function (forzar = false) {
    if (!forzar && window.vistaAdminActual && window.vistaAdminActual !== 'dashboard') return;

    if (timerDebounceGraficas) clearTimeout(timerDebounceGraficas);
    timerDebounceGraficas = setTimeout(() => {
        dibujarTermometro30();
        dibujarProyeccion30();
        dibujarGraficaAsesores();
        dibujarGraficaTaller();
    }, 80);
};

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById('btnRentModoTotal')?.addEventListener('click', () => {
        window.modoGraficaRentabilidad = 'total';
        window.divisionGraficaRentabilidad = 'ALL';
        window.dibujarGraficaRentabilidad();
    });
    document.getElementById('btnRentModoDiv')?.addEventListener('click', () => {
        window.modoGraficaRentabilidad = 'divisiones';
        window.divisionGraficaRentabilidad = 'ALL';
        window.dibujarGraficaRentabilidad();
    });
    document.getElementById('select-rent-division')?.addEventListener('change', (e) => {
        window.divisionGraficaRentabilidad = e.target.value || 'ALL';
        if (window.divisionGraficaRentabilidad !== 'ALL') {
            window.modoGraficaRentabilidad = 'total';
        }
        window.dibujarGraficaRentabilidad();
    });

    setTimeout(() => {
        window.actualizarGraficas(true);
        if (window.vistaAdminActual === 'rentabilidad') window.dibujarGraficaRentabilidad();
        if (window.vistaAdminActual === 'asesores' && typeof window.dibujarGraficasAsesoresDetalle === 'function') {
            window.dibujarGraficasAsesoresDetalle(true);
        }
    }, 600);
});
// #endregion