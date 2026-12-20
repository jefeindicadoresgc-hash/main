// #region 1. VARIABLES GLOBALES DE ASESORES Y CITAS
window.datosCitasRaw = {};
window.citasReagendadasArray = [];
window.citasPerdidasArray = [];
window.datosAsesoresLive = null;
window.datosAsesoresGrafica = { labels: [], objetivos: [], ventas: [] };
window.datosAsesoresDetalleGrafica = { ventas: null, kpiRef: null, servicios: null };

function esMesActualSeleccionado() {
    const hoy = new Date();
    const mesHoy = String(hoy.getMonth() + 1).padStart(2, '0');
    const anioHoy = String(hoy.getFullYear());
    const mesSel = document.getElementById('select-mes')?.value;
    const anioSel = document.getElementById('select-anio')?.value;
    return mesSel === mesHoy && anioSel === anioHoy;
}
// #endregion

// #region 2. MÓDULO ASESORES Y COMISIONES (FIRESTORE)

// #region 2.1 CONSTRUCCIÓN DE LAS 4 TABLAS DE ASESORES
window.construirTablasAsesores = function () {
    const kpiData = window.datosAsesores?.kpi_data || {};
    const caratula = window.datosAsesores?.caratula || {};
    const kpiConfig = window.datosAsesores?.kpi_config || {};
    const servicios = window.datosAsesores?.servicios || {};
    const historial = window.datosAsesores?.historial || {};

    const listaAsesores = Object.keys(kpiData);

    let ultimaFecha = "ESPERANDO DATOS...";
    const fechas = [];
    Object.values(historial).forEach(h => { if (h && h.fecha) fechas.push(String(h.fecha)); });
    if (fechas.length > 0) ultimaFecha = fechas.sort().reverse()[0];

    const labelFecha = document.getElementById('asesores-fecha-act');
    if (labelFecha) labelFecha.innerText = "ÚLTIMA SINCRONIZACIÓN: " + ultimaFecha;

    if (listaAsesores.length === 0) {
        const vacioHtml = `<div style="padding:16px; text-align:center; color:var(--texto-secundario); font-size:0.82rem;">Sin datos registrados en la nube.</div>`;
        ['asesores-ventas-objetivos', 'asesores-pagos-totales', 'asesores-kpi-refacciones', 'asesores-cantidad-servicios'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = vacioHtml;
        });
        window.totalServiciosAsesores = 0;
        window.datosAsesoresGrafica = { labels: [], objetivos: [], ventas: [] };
        window.datosAsesoresDetalleGrafica = { ventas: null, kpiRef: null, servicios: null };
        if (typeof window.actualizarGraficas === 'function') window.actualizarGraficas();
        if (typeof window.dibujarGraficasAsesoresDetalle === 'function') window.dibujarGraficasAsesoresDetalle();
        return;
    }

    // Tabla 1: Objetivo de Ventas (con Faltante y Totales)
    const gLabels = [], gObjs = [], gVentas = [];
    const ventasDetalleAsesores = [];
    let totObjVentas = 0, totVenVentas = 0, totFaltVentas = 0;

    let htmlVentas = `<table><thead><tr>
        <th style="text-align:left;">Asesor</th>
        <th>Objetivo</th>
        <th>Venta</th>
        <th>Faltante</th>
        <th>Alcance</th>
    </tr></thead><tbody>`;

    listaAsesores.forEach(asesor => {
        const datosC = caratula[asesor] || {};
        const obj = window.parseNumero(datosC.objetivo);
        const ven = window.parseNumero(datosC.venta);
        const faltante = Math.max(0, obj - ven);
        const superavit = Math.max(0, ven - obj);
        const alc = obj > 0 ? (ven / obj) * 100 : 0;
        const colorAlc = alc >= 100 ? 'var(--color-ok)' : 'var(--color-error)';
        const colorFalt = faltante === 0 ? 'var(--color-ok)' : 'var(--color-error)';

        totObjVentas += obj;
        totVenVentas += ven;
        totFaltVentas += faltante;

        gLabels.push(asesor);
        gObjs.push(obj);
        gVentas.push(ven);
        ventasDetalleAsesores.push({
            nombre: asesor,
            objetivo: obj,
            venta: ven,
            faltante,
            superavit,
            alcance: alc
        });

        htmlVentas += `<tr>
            <td style="text-align:left; font-weight:700;">${window.escapeHTML(asesor)}</td>
            <td>${window.mxnFormat.format(obj)}</td>
            <td style="font-weight:600;">${window.mxnFormat.format(ven)}</td>
            <td style="color:${colorFalt}; font-weight:700;">${window.mxnFormat.format(faltante)}</td>
            <td style="color:${colorAlc}; font-weight:700;">${alc.toFixed(1)}%</td>
        </tr>`;
    });

    const alcGlobalVentas = totObjVentas > 0 ? (totVenVentas / totObjVentas) * 100 : 0;
    const ventasDetalleTotales = {
        objetivo: totObjVentas,
        venta: totVenVentas,
        faltante: Math.max(0, totObjVentas - totVenVentas),
        superavit: Math.max(0, totVenVentas - totObjVentas),
        alcance: alcGlobalVentas
    };
    htmlVentas += `<tr class="row-total">
        <td style="text-align:left;">TOTALES</td>
        <td>${window.mxnFormat.format(totObjVentas)}</td>
        <td>${window.mxnFormat.format(totVenVentas)}</td>
        <td style="color:${totFaltVentas === 0 ? 'var(--color-ok)' : 'var(--color-error)'};">${window.mxnFormat.format(totFaltVentas)}</td>
        <td style="color:${alcGlobalVentas >= 100 ? 'var(--color-ok)' : 'var(--color-error)'};">${alcGlobalVentas.toFixed(1)}%</td>
    </tr></tbody></table>`;

    window.datosAsesoresGrafica = { labels: gLabels, objetivos: gObjs, ventas: gVentas };

    const divVentas = document.getElementById('asesores-ventas-objetivos');
    if (divVentas) divVentas.innerHTML = htmlVentas;

    // Tabla 2: Objetivos y KPIs (Refacciones)
    let htmlKPI = `<table><thead><tr><th style="text-align:left;">Concepto</th><th>Total</th>`;
    listaAsesores.forEach(a => htmlKPI += `<th>${window.escapeHTML(a)}</th>`);
    htmlKPI += `<th>Objetivo</th><th>Dif.</th></tr></thead><tbody>`;

    let sumaGranTotal = 0, sumaGranObjetivo = 0, sumaGranDiferencia = 0;
    const sumasAsesoresKPI = {};
    const kpiConceptosDetalle = [];
    listaAsesores.forEach(a => sumasAsesoresKPI[a] = 0);

    for (const [concepto, metaRaw] of Object.entries(kpiConfig)) {
        const meta = window.parseNumero(metaRaw);
        let totalFila = 0;
        let celdasAsesores = "";
        const porAsesor = {};

        listaAsesores.forEach(asesor => {
            const valor = window.parseNumero(kpiData[asesor]?.[concepto]);
            totalFila += valor;
            sumasAsesoresKPI[asesor] += valor;
            porAsesor[asesor] = valor;
            celdasAsesores += `<td>${valor}</td>`;
        });

        const diferencia = totalFila - meta;
        const alcanceKpi = meta > 0 ? (totalFila / meta) * 100 : null;
        const colorDif = diferencia < 0 ? 'var(--color-error)' : 'var(--color-ok)';
        sumaGranTotal += totalFila;
        sumaGranObjetivo += meta;
        sumaGranDiferencia += diferencia;

        kpiConceptosDetalle.push({
            concepto,
            meta,
            total: totalFila,
            diferencia,
            alcance: alcanceKpi,
            porAsesor
        });

        htmlKPI += `<tr>
            <td style="text-align:left; font-weight:600;">${window.escapeHTML(concepto)}</td>
            <td style="font-weight:700;">${totalFila}</td>
            ${celdasAsesores}
            <td style="background:var(--fondo-pagina); font-weight:600;">${meta}</td>
            <td style="color:${colorDif}; font-weight:700;">${diferencia > 0 ? '+' + diferencia : diferencia}</td>
        </tr>`;
    }

    const colorTotalDif = sumaGranDiferencia < 0 ? 'var(--color-error)' : 'var(--color-ok)';
    const celdasTotalesAsesores = listaAsesores.map(a => `<td>${sumasAsesoresKPI[a]}</td>`).join('');

    htmlKPI += `<tr class="row-total">
        <td style="text-align:left;">TOTALES</td>
        <td>${sumaGranTotal}</td>
        ${celdasTotalesAsesores}
        <td>${sumaGranObjetivo}</td>
        <td style="color:${colorTotalDif};">${sumaGranDiferencia > 0 ? '+' + sumaGranDiferencia : sumaGranDiferencia}</td>
    </tr></tbody></table>`;

    const divKpi = document.getElementById('asesores-kpi-refacciones');
    if (divKpi) divKpi.innerHTML = htmlKPI;

    // Tabla 3: Desglose de Comisiones
    let totWurth = 0, totSabana = 0, totComisiones = 0;
    let htmlPagos = `<table><thead><tr><th style="text-align:left;">Asesor</th><th>Wurth</th><th>Sábana</th><th>Total</th></tr></thead><tbody>`;

    listaAsesores.forEach(asesor => {
        let pagoWurth = 0;
        const conceptosAsesor = kpiData[asesor] || {};
        for (const [concepto, cantidadRaw] of Object.entries(conceptosAsesor)) {
            const cantidad = window.parseNumero(cantidadRaw);
            const nombreLimpio = String(concepto).trim().toUpperCase();
            if (nombreLimpio.includes("ESTETICA EXTERIOR")) pagoWurth += (cantidad * 25);
            else if (nombreLimpio.includes("KIT")) pagoWurth += (cantidad * 50);
        }
        const pagoSabana = window.parseNumero(caratula[asesor]?.comision);
        const pagoTotal = pagoWurth + pagoSabana;

        totWurth += pagoWurth;
        totSabana += pagoSabana;
        totComisiones += pagoTotal;

        htmlPagos += `<tr>
            <td style="text-align:left; font-weight:700;">${window.escapeHTML(asesor)}</td>
            <td>${window.mxnFormat.format(pagoWurth)}</td>
            <td style="color:var(--texto-secundario);">${window.mxnFormat.format(pagoSabana)}</td>
            <td style="color:var(--color-ok); font-weight:700; background:var(--fondo-pagina);">${window.mxnFormat.format(pagoTotal)}</td>
        </tr>`;
    });

    htmlPagos += `<tr class="row-total">
        <td style="text-align:left;">TOTALES</td>
        <td>${window.mxnFormat.format(totWurth)}</td>
        <td>${window.mxnFormat.format(totSabana)}</td>
        <td style="color:var(--color-ok);">${window.mxnFormat.format(totComisiones)}</td>
    </tr></tbody></table>`;

    const divPagos = document.getElementById('asesores-pagos-totales');
    if (divPagos) divPagos.innerHTML = htmlPagos;

    // Tabla 4: Cantidad de Servicios
    let htmlServ = `<table><thead><tr><th style="text-align:left;">Servicios</th>`;
    listaAsesores.forEach(a => htmlServ += `<th>${window.escapeHTML(a)}</th>`);
    htmlServ += `<th>Total</th></tr></thead><tbody>`;

    const categoriasServicios = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100 o más"];
    const sumasColumnas = {};
    const serviciosDetalle = [];
    listaAsesores.forEach(a => sumasColumnas[a] = 0);
    let sumaGlobalServicios = 0;

    categoriasServicios.forEach(cat => {
        let totalFila = 0;
        let celdas = "";
        const porAsesor = {};
        listaAsesores.forEach(asesor => {
            const cant = Math.round(window.parseNumero(servicios[asesor]?.[cat]));
            totalFila += cant;
            sumasColumnas[asesor] += cant;
            porAsesor[asesor] = cant;
            celdas += `<td>${cant}</td>`;
        });
        sumaGlobalServicios += totalFila;
        serviciosDetalle.push({ categoria: cat, total: totalFila, porAsesor });
        htmlServ += `<tr>
            <td style="text-align:left; font-weight:600;">${cat}</td>
            ${celdas}
            <td style="font-weight:700; background:var(--fondo-pagina);">${totalFila}</td>
        </tr>`;
    });

    const celdasTotalesServ = listaAsesores.map(a => `<td>${sumasColumnas[a]}</td>`).join('');
    htmlServ += `<tr class="row-total">
        <td style="text-align:left;">TOTALES</td>
        ${celdasTotalesServ}
        <td>${sumaGlobalServicios}</td>
    </tr></tbody></table>`;

    const divServ = document.getElementById('asesores-cantidad-servicios');
    if (divServ) divServ.innerHTML = htmlServ;

    window.datosAsesoresDetalleGrafica = {
        asesores: [...listaAsesores],
        ventas: {
            asesores: ventasDetalleAsesores,
            totales: ventasDetalleTotales
        },
        kpiRef: {
            asesores: [...listaAsesores],
            conceptos: kpiConceptosDetalle,
            totales: {
                total: sumaGranTotal,
                meta: sumaGranObjetivo,
                diferencia: sumaGranDiferencia,
                alcance: sumaGranObjetivo > 0 ? (sumaGranTotal / sumaGranObjetivo) * 100 : 0,
                porAsesor: { ...sumasAsesoresKPI }
            }
        },
        servicios: {
            asesores: [...listaAsesores],
            categorias: [...categoriasServicios],
            porCategoria: serviciosDetalle,
            totalesPorAsesor: { ...sumasColumnas },
            totalGlobal: sumaGlobalServicios
        }
    };

    window.totalServiciosAsesores = sumaGlobalServicios;
    if (typeof window.calcularRetencion === 'function') window.calcularRetencion();
    if (typeof window.actualizarGraficas === 'function') window.actualizarGraficas();
    if (typeof window.dibujarGraficasAsesoresDetalle === 'function') window.dibujarGraficasAsesoresDetalle();
};
// #endregion

// #endregion

// #region 3. MÓDULO CITAS, NO SHOW Y RETENCIÓN

// #region 3.1 PROCESAMIENTO DE CITAS Y MOTIVOS NO SHOW
window.datosCitasDiariasGrafica = { dias: [], conteos: [], noShows: [] };
window.datosSleepingGrafica = { labels: [], conteos: [] };
window.datosAsesoresRecepcionGrafica = { asesores: [], totales: { servicio: 0, diagnostico: 0, reparacion: 0, sleeping: 0, totalRecibidos: 0 }, sleepingLista: [] };

function normalizarNombreAsesorRecepcion(raw) {
    const limpio = String(raw || '').replace(/\[.*?\]/g, '').trim();
    const up = limpio.toUpperCase();
    if (!up) return 'Sin Asignar';
    if (up.includes('JARED')) return 'Luis Jared';
    if (up.includes('EUGENIA')) return 'Eugenia Narcia';
    return limpio
        .split(/\s+/)
        .slice(0, 2)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
}

function construirMapaCategoriaTallerPorFolio() {
    const mapa = new Map();
    const raw = window.datosTallerRaw || {};
    Object.entries(raw).forEach(([llave, trabajo]) => {
        if (!trabajo) return;
        const parts = String(llave).split('_');
        const folio = String(trabajo.Folio || parts[0] || '').trim().toUpperCase();
        if (!folio) return;
        const cat = String(trabajo.categoria || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        let tipo = '';
        if (cat.includes('mantenimiento')) tipo = 'servicio';
        else if (cat.includes('diagnostico')) tipo = 'diagnostico';
        else if (cat.includes('reparacion')) tipo = 'reparacion';
        if (!tipo) return;
        // Si un folio tiene mantenimiento y también diagnóstico/reparación, conservar el más específico o mantenimiento
        if (!mapa.has(folio) || (mapa.get(folio) === 'servicio' && tipo !== 'servicio')) {
            mapa.set(folio, tipo);
        }
    });
    return mapa;
}

function clasificarTipoRecepcionCita(cita, mapaTaller) {
    const folio = String(cita?.Folio || '').trim().toUpperCase();
    if (folio && mapaTaller && mapaTaller.has(folio)) {
        return mapaTaller.get(folio);
    }
    const txt = `${cita?.Servicio || cita?.servicio || ''} ${cita?.TipoIngreso || ''}`
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    if (/DIAGN|REVISI|FALLA|RUIDO|TESTIGO|CHECK\s*ENGINE|VIBRA|SCANNER|ESCANER|NO\s+PRENDE|NO\s+ENCIENDE|GARANT/.test(txt)) {
        return 'diagnostico';
    }
    if (/REPARA|BALATA|FRENO|AMORTIG|SUSPEN|CLUTCH|EMBRAG|TRANSMIS|BATERIA|BANDA|HOJALAT|PINTURA|SUSTITUC|CORRECC|PARABRISAS|ALINEACION|BALANCEO|LLANTA|CLIMA|AIRE\s+ACOND/.test(txt)) {
        return 'reparacion';
    }
    return 'servicio';
}

window.calcularRecepcionYSleepingAsesores = function () {
    const mes = document.getElementById('select-mes')?.value || '01';
    const anio = document.getElementById('select-anio')?.value || '2026';
    const todasCitas = Object.values(window.datosCitasRaw || {}).filter(c => c && c.Fecha);

    const hoyDate = new Date();
    const hoyInt = parseInt(`${hoyDate.getFullYear()}${String(hoyDate.getMonth() + 1).padStart(2, '0')}${String(hoyDate.getDate()).padStart(2, '0')}`, 10);
    const fechasValidas = todasCitas
        .map(c => {
            const p = String(c.Fecha).split('/');
            return p.length === 3 ? parseInt(`${p[2].trim()}${p[1].trim().padStart(2, '0')}${p[0].trim().padStart(2, '0')}`, 10) : 0;
        })
        .filter(v => v > 0 && v <= hoyInt)
        .sort((a, b) => b - a);
    const fechaOpInt = fechasValidas.includes(hoyInt) ? hoyInt : (fechasValidas[0] || hoyInt);

    const mapaTaller = construirMapaCategoriaTallerPorFolio();
    const porAsesor = new Map();
    const asegurarAsesor = (nombre) => {
        if (!porAsesor.has(nombre)) {
            porAsesor.set(nombre, { nombre, servicio: 0, diagnostico: 0, reparacion: 0, sleeping: 0, totalRecibidos: 0 });
        }
        return porAsesor.get(nombre);
    };

    const sleepingLista = [];
    const hoyMs = Date.now();

    todasCitas.forEach(cita => {
        const parts = String(cita.Fecha).split('/');
        if (parts.length < 3) return;
        const cMes = parts[1].trim().padStart(2, '0');
        const cAnio = parts[2].trim();
        if (cMes !== mes || cAnio !== anio) return;

        const asesorNom = normalizarNombreAsesorRecepcion(cita.Asesor || cita.asesor);
        const asistio = String(cita.asistio || '').toLowerCase().trim();
        const esNoShow = asistio === 'no' || asistio === 'no show';
        const esRecibido = !esNoShow && (
            cita.asistio === true ||
            asistio === 'sí' || asistio === 'si' ||
            asistio.startsWith('sí ') || asistio.startsWith('si ') ||
            asistio.startsWith('asist') || asistio.startsWith('lleg')
        );

        if (esRecibido) {
            const st = asegurarAsesor(asesorNom);
            const tipo = clasificarTipoRecepcionCita(cita, mapaTaller);
            st[tipo]++;
            st.totalRecibidos++;
        }

        const fechaCitaInt = parseInt(`${cAnio}${cMes}${parts[0].trim().padStart(2, '0')}`, 10) || 0;
        if (!cita.oculto && !esNoShow && fechaCitaInt > 0 && fechaCitaInt < fechaOpInt) {
            const st = asegurarAsesor(asesorNom);
            st.sleeping++;
            const dObj = new Date(parseInt(cAnio, 10), parseInt(cMes, 10) - 1, parseInt(parts[0].trim(), 10));
            const diasRezago = isNaN(dObj.getTime()) ? 0 : Math.max(1, Math.floor((hoyMs - dObj.getTime()) / 86400000));
            sleepingLista.push({
                fecha: cita.Fecha,
                fechaVal: parseInt(`${cAnio}${cMes}${parts[0].trim().padStart(2, '0')}`, 10) || 0,
                folio: String(cita.Folio || '-'),
                asesor: asesorNom,
                cliente: String(cita.Cliente || cita.cliente || 'Sin cliente'),
                vehiculo: String(cita.Vehiculo || cita.vehiculo || ''),
                placas: String(cita.Placas || cita.placas || 'S/P'),
                servicio: String(cita.Servicio || cita.servicio || '-'),
                diasRezago
            });
        }
    });

    sleepingLista.sort((a, b) => a.fechaVal - b.fechaVal);

    const listaOrdenada = Array.from(porAsesor.values())
        .filter(a => a.totalRecibidos > 0 || a.sleeping > 0)
        .sort((a, b) => {
            if (a.nombre === 'Sin Asignar') return 1;
            if (b.nombre === 'Sin Asignar') return -1;
            return b.totalRecibidos - a.totalRecibidos;
        });

    const totales = listaOrdenada.reduce((acc, a) => {
        acc.servicio += a.servicio;
        acc.diagnostico += a.diagnostico;
        acc.reparacion += a.reparacion;
        acc.sleeping += a.sleeping;
        acc.totalRecibidos += a.totalRecibidos;
        return acc;
    }, { servicio: 0, diagnostico: 0, reparacion: 0, sleeping: 0, totalRecibidos: 0 });

    window.datosAsesoresRecepcionGrafica = {
        asesores: listaOrdenada,
        totales,
        sleepingLista
    };

    if (typeof window.dibujarGraficaAsesoresRecepcion === 'function') {
        window.dibujarGraficaAsesoresRecepcion();
    }
};

window.procesarDatosCitas = function () {
    const mes = document.getElementById('select-mes')?.value || '01';
    const anio = document.getElementById('select-anio')?.value || '2026';
    const dia = document.getElementById('select-dia-citas')?.value || 'ALL';

    let totCitas = 0, totNoShow = 0;
    window.citasReagendadasArray = [];
    window.citasPerdidasArray = [];
    const motivosCount = {};
    const citasPorDia = {};
    const noShowPorDia = {};
    const sleepingPorDia = {};

    const todasCitas = Object.values(window.datosCitasRaw || {}).filter(c => c && c.Fecha);

    // Detectar última fecha operativa (<= hoy) para identificar Sleeping Over sin mezclar citas futuras de mañana
    const hoyDate = new Date();
    const hoyInt = parseInt(`${hoyDate.getFullYear()}${String(hoyDate.getMonth() + 1).padStart(2, '0')}${String(hoyDate.getDate()).padStart(2, '0')}`, 10);
    const fechasValidas = todasCitas
        .map(c => {
            const p = String(c.Fecha).split('/');
            return p.length === 3 ? parseInt(`${p[2].trim()}${p[1].trim().padStart(2, '0')}${p[0].trim().padStart(2, '0')}`, 10) : 0;
        })
        .filter(v => v > 0 && v <= hoyInt)
        .sort((a, b) => b - a);
    const fechaOpInt = fechasValidas.includes(hoyInt) ? hoyInt : (fechasValidas[0] || hoyInt);

    todasCitas.forEach(cita => {
        const parts = String(cita.Fecha).split('/');
        if (parts.length < 3) return;

        const cDia = parts[0].trim().padStart(2, '0');
        const cMes = parts[1].trim().padStart(2, '0');
        const cAnio = parts[2].trim();
        const fechaCitaInt = parseInt(`${cAnio}${cMes}${cDia}`, 10) || 0;

        if (cMes === mes && cAnio === anio) {
            citasPorDia[cDia] = (citasPorDia[cDia] || 0) + 1;
            const asistio = String(cita.asistio || '').toLowerCase().trim();

            if (asistio === 'no') {
                noShowPorDia[cDia] = (noShowPorDia[cDia] || 0) + 1;
            }

            // Sleeping Over: activas (!oculto), no son No Show y su fecha es estrictamente anterior a hoy operativo
            if (!cita.oculto && asistio !== 'no' && fechaCitaInt > 0 && fechaCitaInt < fechaOpInt) {
                sleepingPorDia[cDia] = (sleepingPorDia[cDia] || 0) + 1;
            }

            if (dia === 'ALL' || cDia === dia) {
                totCitas++;
                if (asistio === 'no') {
                    totNoShow++;
                    const reagendo = String(cita.reagendo || '').toLowerCase().trim();
                    if (reagendo === 'sí' || reagendo === 'si' || reagendo === 'yes') {
                        window.citasReagendadasArray.push(cita);
                    } else {
                        window.citasPerdidasArray.push(cita);
                    }
                    const mot = String(cita.motivo || 'No Especificado').trim();
                    motivosCount[mot] = (motivosCount[mot] || 0) + 1;
                }
            }
        }
    });

    // Datos ordenados para Citas Diarias y No Show Diarios (mismo eje X con día de la semana)
    const nombresDia = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const nombresDiaLargo = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const mesNum = parseInt(mes, 10) - 1;
    const anioNum = parseInt(anio, 10);

    const diasOrdenados = Object.keys(citasPorDia).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    window.datosCitasDiariasGrafica = {
        dias: diasOrdenados.map(d => {
            const diaNum = parseInt(d, 10);
            const diaSem = new Date(anioNum, mesNum, diaNum).getDay();
            return `${nombresDia[diaSem]} ${diaNum}`;
        }),
        diasCompletos: diasOrdenados.map(d => {
            const diaNum = parseInt(d, 10);
            const diaSem = new Date(anioNum, mesNum, diaNum).getDay();
            return `${nombresDiaLargo[diaSem]} ${diaNum}`;
        }),
        conteos: diasOrdenados.map(d => citasPorDia[d]),
        noShows: diasOrdenados.map(d => noShowPorDia[d] || 0)
    };

    // Datos de Sleeping Over por día de la semana (excluyendo domingos)
    const sleepLabels = [];
    const sleepConteos = [];

    diasOrdenados.forEach(d => {
        const diaNum = parseInt(d, 10);
        const fechaObj = new Date(anioNum, mesNum, diaNum);
        const diaSem = fechaObj.getDay();
        if (diaSem === 0) return; // Excluir domingos
        sleepLabels.push(`${nombresDia[diaSem]} ${diaNum}`);
        sleepConteos.push(sleepingPorDia[d] || 0);
    });
    window.datosSleepingGrafica = { labels: sleepLabels, conteos: sleepConteos };

    if (document.getElementById('taller-citas-tot')) document.getElementById('taller-citas-tot').innerText = totCitas;
    if (document.getElementById('taller-noshow-tot')) document.getElementById('taller-noshow-tot').innerText = totNoShow;
    if (document.getElementById('taller-reagendadas')) document.getElementById('taller-reagendadas').innerText = window.citasReagendadasArray.length;
    if (document.getElementById('taller-perdidas')) document.getElementById('taller-perdidas').innerText = window.citasPerdidasArray.length;

    const pctNoShow = totCitas > 0 ? (totNoShow / totCitas) * 100 : 0;
    const elDashPct = document.getElementById('dash-noshow-pct');
    if (elDashPct) {
        elDashPct.innerText = pctNoShow.toFixed(1) + '%';
        elDashPct.style.color = pctNoShow > 5 ? 'var(--color-error)' : 'var(--color-ok)';
    }
    const elDashTot = document.getElementById('dash-citas-tot');
    if (elDashTot) elDashTot.innerText = `${totCitas} citas (${totNoShow} No Show)`;

    let htmlMotivos = `<table><thead><tr><th style="text-align:left;">Motivo de No Show</th><th style="width:90px;">Cantidad</th></tr></thead><tbody>`;
    const mKeys = Object.keys(motivosCount);
    if (mKeys.length === 0) {
        htmlMotivos += `<tr><td colspan="2" style="padding:18px; color:var(--texto-secundario);">No hay incidencias registradas.</td></tr>`;
    } else {
        Object.entries(motivosCount)
            .sort((a, b) => b[1] - a[1])
            .forEach(([mot, count]) => {
                htmlMotivos += `<tr>
                    <td style="text-align:left; font-weight:600;">${window.escapeHTML(mot)}</td>
                    <td style="color:var(--color-error); font-weight:700;">${count}</td>
                </tr>`;
            });
    }
    htmlMotivos += `</tbody></table>`;

    const contMot = document.getElementById('taller-motivos-container');
    if (contMot) contMot.innerHTML = htmlMotivos;

    if (typeof window.dibujarGraficaCitasDiarias === 'function') window.dibujarGraficaCitasDiarias();
    if (typeof window.dibujarGraficaNoShowDiarios === 'function') window.dibujarGraficaNoShowDiarios();
    if (typeof window.dibujarGraficaSleepingDiarios === 'function') window.dibujarGraficaSleepingDiarios();
    if (typeof window.calcularRecepcionYSleepingAsesores === 'function') window.calcularRecepcionYSleepingAsesores();
    if (typeof window.renderizarPrepiking === 'function') window.renderizarPrepiking();
};
// #endregion

// #region 3.2 MODAL DETALLE DE CITAS (REAGENDADAS / PERDIDAS)
window.mostrarDetalleCitas = function (tipo) {
    const arr = tipo === 'reagendadas' ? window.citasReagendadasArray : window.citasPerdidasArray;
    const titulo = tipo === 'reagendadas' ? 'Citas Reagendadas' : 'Citas Perdidas Definitivas';
    const tituloEl = document.getElementById('modal-titulo');
    if (tituloEl) tituloEl.innerText = titulo;

    let html = "";
    if (!arr || arr.length === 0) {
        html = `<tr><td colspan="5" style="padding:20px; color:var(--texto-secundario);">No hay clientes en esta categoría para la fecha seleccionada.</td></tr>`;
    } else {
        arr.forEach(c => {
            const cliente = c.Cliente || c.cliente || c.Nombre || c.nombre || "SIN REGISTRO";
            const telefono = c.Telefono || c.telefono || c.celular || c.Placas || "SIN REGISTRO";
            const vehiculo = c.Vehiculo || c.vehiculo || c.Unidad || c.unidad || c.modelo || "SIN REGISTRO";
            const fechaOrig = c.Fecha || "SIN FECHA";
            const motivo = c.motivo || "No especificado";

            html += `<tr>
                <td style="text-align:left; font-weight:700;">${window.escapeHTML(cliente)}</td>
                <td>${window.escapeHTML(telefono)}</td>
                <td style="color:var(--texto-secundario);">${window.escapeHTML(vehiculo)}</td>
                <td>${window.escapeHTML(fechaOrig)}</td>
                <td style="color:var(--color-error); font-weight:600;">${window.escapeHTML(motivo)}</td>
            </tr>`;
        });
    }

    const tbody = document.getElementById('modal-tbody');
    if (tbody) tbody.innerHTML = html;
    const modal = document.getElementById('citas-modal');
    if (modal) modal.style.display = 'flex';
};
// #endregion

// #region 3.3 CALCULADORA DE RETENCIÓN Y CAPACIDAD
window.calcularRetencion = function () {
    const diasLV = window.parseNumero(document.getElementById('ret-dias-lv')?.value);
    const diasSab = window.parseNumero(document.getElementById('ret-dias-sab')?.value);
    const tecnicos = window.parseNumero(document.getElementById('ret-tecnicos')?.value);
    const objMant = window.parseNumero(document.getElementById('ret-obj-mant')?.value);
    const objOrd = window.parseNumero(document.getElementById('ret-obj-ord')?.value);

    localStorage.setItem('spiderRetencionConfig', JSON.stringify({
        lv: diasLV, sab: diasSab, tec: tecnicos, om: objMant, oo: objOrd
    }));

    const totalDiasTaller = diasLV + diasSab;
    const objDiario = totalDiasTaller > 0 ? (objMant / totalDiasTaller) : 0;
    const horasTotales = ((diasLV * 8.5) + (diasSab * 5.5)) * tecnicos;

    const mantReales = window.parseNumero(window.totalServiciosAsesores);
    const ordReales = window.objOrdenesFacturadas ? window.parseNumero(window.objOrdenesFacturadas['Normal']) : 0;

    const alcMant = objMant > 0 ? (mantReales / objMant) * 100 : 0;
    const alcOrd = objOrd > 0 ? (ordReales / objOrd) * 100 : 0;

    if (document.getElementById('ret-mant-real')) document.getElementById('ret-mant-real').innerText = mantReales;
    if (document.getElementById('ret-alcance-mant')) {
        document.getElementById('ret-alcance-mant').innerText = alcMant.toFixed(1) + "%";
        document.getElementById('ret-alcance-mant').style.color = alcMant >= 100 ? 'var(--color-ok)' : 'var(--color-error)';
    }

    if (document.getElementById('ret-ord-real')) document.getElementById('ret-ord-real').innerText = ordReales;
    if (document.getElementById('ret-alcance-ord')) {
        document.getElementById('ret-alcance-ord').innerText = alcOrd.toFixed(1) + "%";
        document.getElementById('ret-alcance-ord').style.color = alcOrd >= 100 ? 'var(--color-ok)' : 'var(--color-error)';
    }

    if (document.getElementById('ret-obj-diario')) document.getElementById('ret-obj-diario').innerText = objDiario.toFixed(1);
    if (document.getElementById('ret-hrs-disp')) document.getElementById('ret-hrs-disp').innerText = horasTotales.toFixed(1) + " Hrs Disp.";
};
// #endregion

// #endregion

// #region 4. INICIALIZACIÓN Y LISTENERS EN TIEMPO REAL
document.addEventListener("DOMContentLoaded", () => {
    const selectDia = document.getElementById('select-dia-citas');
    const elMes = document.getElementById('select-mes');
    const elAnio = document.getElementById('select-anio');

    if (selectDia) selectDia.addEventListener('change', window.procesarDatosCitas);
    if (elMes) elMes.addEventListener('change', window.procesarDatosCitas);
    if (elAnio) elAnio.addEventListener('change', window.procesarDatosCitas);

    if (window.DataHub) {
        window.DataHub.subscribe('citas_diarias', (val) => {
            window.datosCitasRaw = val || {};
            window.procesarDatosCitas();
            if (typeof window.renderizarVentasPerdidasAdmin === 'function') window.renderizarVentasPerdidasAdmin();
        });

        window.DataHub.subscribe('kpi_taller', (val) => {
            window.datosTallerRaw = val || {};
            if (typeof window.calcularRecepcionYSleepingAsesores === 'function') window.calcularRecepcionYSleepingAsesores();
        });

        window.DataHub.subscribe('comisiones_app', ({ docs, empty }) => {
            if (empty || !docs) return;
            const live = {
                caratula: docs.datos_caratula || {},
                kpi_config: docs.kpi_config || {},
                kpi_data: docs.kpi_data || {},
                servicios: docs.servicios_data || {},
                historial: docs.historial_auditorias || {}
            };
            window.datosAsesoresLive = live;

            if (esMesActualSeleccionado()) {
                window.datosAsesores = live;
                window.construirTablasAsesores();
            }
        });
    }

    const conf = window.safeJSONParse(localStorage.getItem('spiderRetencionConfig'), null);
    if (conf) {
        if (document.getElementById('ret-dias-lv') && conf.lv !== undefined) document.getElementById('ret-dias-lv').value = conf.lv;
        if (document.getElementById('ret-dias-sab') && conf.sab !== undefined) document.getElementById('ret-dias-sab').value = conf.sab;
        if (document.getElementById('ret-tecnicos') && conf.tec !== undefined) document.getElementById('ret-tecnicos').value = conf.tec;
        if (document.getElementById('ret-obj-mant') && conf.om !== undefined) document.getElementById('ret-obj-mant').value = conf.om;
        if (document.getElementById('ret-obj-ord') && conf.oo !== undefined) document.getElementById('ret-obj-ord').value = conf.oo;
    }

    setTimeout(window.calcularRetencion, 800);
});
// #endregion

// #region 5. MÓDULO PREPIKING (EN VIVO DESDE CITAS_DIARIAS)
window.modoPrepikingMes = false;
window.filtroPrepikingKPI = 'all'; // 'all' | 'citas' | 'extras' | 'asistieron' | 'noshow' | 'reincidentes'

function parsearFechaObjPrepiking(fechaStr) {
    const p = String(fechaStr || '').split('/');
    if (p.length < 3) return null;
    const d = parseInt(p[0].trim(), 10);
    const m = parseInt(p[1].trim(), 10);
    const a = parseInt(p[2].trim(), 10);
    if (isNaN(d) || isNaN(m) || isNaN(a)) return null;
    return new Date(a, m - 1, d);
}

function parsearFechaValorPrepiking(fechaStr) {
    const p = String(fechaStr || '').split('/');
    if (p.length < 3) return Number.MAX_SAFE_INTEGER;
    const d = p[0].trim().padStart(2, '0');
    const m = p[1].trim().padStart(2, '0');
    const a = p[2].trim();
    const num = parseInt(`${a}${m}${d}`, 10);
    return isNaN(num) ? Number.MAX_SAFE_INTEGER : num;
}

function formatearFechaCortaPrepiking(fechaStr) {
    const p = String(fechaStr || '').split('/');
    if (p.length < 2) return String(fechaStr || '');
    return `${p[0].trim().padStart(2, '0')}/${p[1].trim().padStart(2, '0')}`;
}

function parsearHoraMinutosPrepiking(horaStr) {
    const texto = String(horaStr || '').trim().toLowerCase();
    if (!texto) return Number.MAX_SAFE_INTEGER;

    const match = texto.match(/(\d{1,2})(?::(\d{2}))?/);
    if (!match) return Number.MAX_SAFE_INTEGER;

    let horas = parseInt(match[1], 10);
    const minutos = match[2] !== undefined ? parseInt(match[2], 10) : 0;
    if (isNaN(horas) || isNaN(minutos)) return Number.MAX_SAFE_INTEGER;

    const esPM = /(?:^|[\s\d])p\s*\.?\s*m\.?(?:\b|$)/i.test(texto);
    const esAM = /(?:^|[\s\d])a\s*\.?\s*m\.?(?:\b|$)/i.test(texto);

    if (esPM && horas < 12) horas += 12;
    else if (esAM && horas === 12) horas = 0;

    return (horas * 60) + minutos;
}

function obtenerTipoIngresoPrepiking(cita) {
    const rawTipo = String(cita?.TipoIngreso || '').toUpperCase().trim();
    const rawAsesor = String(cita?.Asesor || cita?.asesor || '').toUpperCase();
    const rawServicio = String(cita?.Servicio || cita?.servicio || '').toUpperCase();
    const rawFolio = String(cita?.Folio || '').toUpperCase().trim();

    if (
        rawTipo.includes('GARANT') ||
        rawAsesor.includes('[GARANT') ||
        rawAsesor.includes('GARANTÍA') ||
        rawAsesor.includes('GARANTIA') ||
        rawServicio.includes('GARANTÍA') ||
        rawServicio.includes('GARANTIA') ||
        /^G\d+/.test(rawFolio)
    ) {
        return 'GARANTÍA';
    }
    if (
        rawTipo.includes('SIN CITA') ||
        rawTipo.includes('WALK') ||
        rawAsesor.includes('[SIN CITA') ||
        rawServicio.includes('SIN CITA')
    ) {
        return 'SIN CITA';
    }
    return rawTipo || 'CITA';
}

function esExtraPrepiking(cita) {
    const tipo = obtenerTipoIngresoPrepiking(cita);
    return tipo === 'GARANTÍA' || tipo === 'SIN CITA' || tipo.includes('GARANT') || tipo.includes('SIN CITA');
}

function esNoShowPrepiking(cita) {
    const asistio = String(cita?.asistio || '').toLowerCase().trim();
    return asistio === 'no' || asistio === 'no show';
}

function esAsistioPrepiking(cita) {
    if (esNoShowPrepiking(cita)) return false;
    if (cita?.asistio === true) return true;
    const asistio = String(cita?.asistio || '').toLowerCase().trim();
    return asistio === 'sí' || asistio === 'si' || asistio.startsWith('sí ') || asistio.startsWith('si ') || asistio.startsWith('asist') || asistio.startsWith('lleg');
}

function fueReagendadaPrepiking(cita) {
    if (cita?.reagendo === true) return true;
    const reag = String(cita?.reagendo || '').toLowerCase().trim();
    return reag === 'sí' || reag === 'si' || reag === 'yes';
}

function normalizarTextoClave(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function obtenerClavesClientePrepiking(cita) {
    const placas = normalizarTextoClave(cita?.Placas || cita?.placas).replace(/[^A-Z0-9]/g, '');
    const placasInvalidas = new Set(['', 'NA', 'SN', 'NONE', 'SINPLACA', 'SINPLACAS', 'PENDIENTE', '0000', 'XXXX']);
    const placaValida = (placas.length >= 4 && !placasInvalidas.has(placas)) ? placas : '';

    const telDigitos = String(cita?.Telefono || cita?.telefono || cita?.celular || '').replace(/\D/g, '');
    const telValido = telDigitos.length >= 7 ? telDigitos.slice(-10) : '';

    const cliente = normalizarTextoClave(cita?.Cliente || cita?.cliente || cita?.Nombre || cita?.nombre);
    const clientesInvalidos = new Set(['', 'NA', 'SIN REGISTRO', 'PENDIENTE', 'CLIENTE', 'MOSTRADOR', 'PUBLICO GENERAL']);
    const clienteValido = (cliente.length >= 4 && !clientesInvalidos.has(cliente)) ? cliente : '';

    return { placa: placaValida, tel: telValido, cliente: clienteValido };
}

function construirIndiceAnalisisNoShow() {
    const porPlaca = new Map();
    const porTel = new Map();
    const porCliente = new Map();

    const agregar = (mapa, clave, item) => {
        if (!clave) return;
        if (!mapa.has(clave)) mapa.set(clave, []);
        mapa.get(clave).push(item);
    };

    Object.values(window.datosCitasRaw || {}).forEach(cita => {
        if (!cita || !cita.Fecha) return;
        const fechaDate = parsearFechaObjPrepiking(cita.Fecha);
        if (!fechaDate) return;

        const claves = obtenerClavesClientePrepiking(cita);
        const item = {
            cita,
            fechaDate,
            fechaVal: parsearFechaValorPrepiking(cita.Fecha),
            fechaCorta: formatearFechaCortaPrepiking(cita.Fecha),
            horaMin: parsearHoraMinutosPrepiking(cita.Hora),
            esNoShow: esNoShowPrepiking(cita),
            asistio: esAsistioPrepiking(cita)
        };

        agregar(porPlaca, claves.placa, item);
        agregar(porTel, claves.tel, item);
        agregar(porCliente, claves.cliente, item);
    });

    return { porPlaca, porTel, porCliente };
}

function analizarHistorialClientePrepiking(cita, indice) {
    const fechaActual = parsearFechaObjPrepiking(cita?.Fecha);
    if (!fechaActual || !indice) {
        return { tieneAlerta: false, vecesNoShow: 0, noShowsPrevios: [], regresoPosterior: null };
    }

    const claves = obtenerClavesClientePrepiking(cita);
    const relacionadosSet = new Set();

    if (claves.placa && indice.porPlaca.has(claves.placa)) {
        indice.porPlaca.get(claves.placa).forEach(r => relacionadosSet.add(r));
    }
    if (claves.tel && indice.porTel.has(claves.tel)) {
        indice.porTel.get(claves.tel).forEach(r => relacionadosSet.add(r));
    }
    if (claves.cliente && indice.porCliente.has(claves.cliente)) {
        indice.porCliente.get(claves.cliente).forEach(r => relacionadosSet.add(r));
    }

    const actualVal = parsearFechaValorPrepiking(cita.Fecha);
    const actualHora = parsearHoraMinutosPrepiking(cita.Hora);
    const actualNoShow = esNoShowPrepiking(cita);

    // Ventana inteligente: mes actual + hasta 15 días del mes anterior / hasta día 15 del mes siguiente
    const anio = fechaActual.getFullYear();
    const mes = fechaActual.getMonth();
    const inicioVentanaAtras = new Date(anio, mes, 1 - 15);
    const finVentanaAdelante = new Date(anio, mes + 1, 15, 23, 59, 59);

    const ordenados = Array.from(relacionadosSet)
        .filter(r => r.cita !== cita)
        .sort((a, b) => (a.fechaVal - b.fechaVal) || (a.horaMin - b.horaMin));

    const noShowsPrevios = ordenados.filter(r =>
        r.esNoShow &&
        r.fechaDate >= inicioVentanaAtras &&
        (r.fechaVal < actualVal || (r.fechaVal === actualVal && r.horaMin < actualHora))
    );

    const regresosPosteriores = ordenados.filter(r =>
        r.fechaDate <= finVentanaAdelante &&
        (r.fechaVal > actualVal || (r.fechaVal === actualVal && r.horaMin > actualHora))
    );

    const vecesNoShow = actualNoShow ? (noShowsPrevios.length + 1) : noShowsPrevios.length;
    const regresoPosterior = actualNoShow && regresosPosteriores.length > 0 ? regresosPosteriores[0] : null;
    const esReincidenteNoShow = actualNoShow && vecesNoShow >= 2;
    const esRegresoTrasNoShow = !actualNoShow && noShowsPrevios.length > 0;
    const tieneAlerta = esReincidenteNoShow || esRegresoTrasNoShow || Boolean(regresoPosterior);

    return {
        tieneAlerta,
        esReincidenteNoShow,
        esRegresoTrasNoShow,
        vecesNoShow,
        noShowsPrevios,
        regresoPosterior
    };
}

function actualizarEstilosFiltrosPrepiking() {
    const filtro = window.filtroPrepikingKPI || 'all';

    document.querySelectorAll('#vista-prepiking .admin-kpi-box[data-prep-filter]').forEach(card => {
        const tipo = card.dataset.prepFilter;
        const activo = tipo === filtro;
        card.classList.toggle('kpi-activo', activo && tipo !== 'noshow');
        card.classList.toggle('kpi-activo-error', activo && tipo === 'noshow');
    });

    const btnNoShow = document.getElementById('btnPrepikingNoShow');
    if (btnNoShow) {
        const activo = filtro === 'noshow';
        btnNoShow.style.background = activo ? 'var(--color-error)' : '';
        btnNoShow.style.color = activo ? '#ffffff' : '';
        btnNoShow.style.borderColor = activo ? 'var(--color-error)' : '';
    }

    const btnReinc = document.getElementById('btnPrepikingReincidentes');
    if (btnReinc) {
        const activo = filtro === 'reincidentes';
        btnReinc.style.background = activo ? '#c2410c' : '';
        btnReinc.style.color = activo ? '#ffffff' : '';
        btnReinc.style.borderColor = activo ? '#c2410c' : '';
    }

    const btnMes = document.getElementById('btnPrepikingMes');
    if (btnMes) {
        btnMes.style.background = window.modoPrepikingMes ? 'var(--texto-principal)' : '';
        btnMes.style.color = window.modoPrepikingMes ? '#ffffff' : '';
        btnMes.style.borderColor = window.modoPrepikingMes ? 'var(--texto-principal)' : '';
    }
}

window.seleccionarFiltroPrepikingKPI = function (nuevoFiltro) {
    if (nuevoFiltro === 'all' || window.filtroPrepikingKPI === nuevoFiltro) {
        window.filtroPrepikingKPI = 'all';
    } else {
        window.filtroPrepikingKPI = nuevoFiltro;
    }
    actualizarEstilosFiltrosPrepiking();
    window.renderizarPrepiking();
};

window.renderizarPrepiking = function () {
    const tbody = document.getElementById('tbody-prepiking-admin');
    if (!tbody) return;

    const inputFecha = document.getElementById('prepiking-fecha');
    const buscar = (document.getElementById('prepiking-buscar')?.value || '').trim().toLowerCase();
    const mesSel = document.getElementById('select-mes')?.value || '01';
    const anioSel = document.getElementById('select-anio')?.value || '2026';

    let fechaFiltro = '';
    if (!window.modoPrepikingMes && inputFecha?.value) {
        const [a, m, d] = inputFecha.value.split('-');
        fechaFiltro = `${d}/${m}/${a}`;
    }

    const indiceAnalisis = construirIndiceAnalisisNoShow();

    const listaBase = Object.values(window.datosCitasRaw || {}).filter(c => {
        if (!c || !c.Fecha) return false;
        const p = String(c.Fecha).split('/');
        if (p.length < 3) return false;
        const fNorm = `${p[0].trim().padStart(2, '0')}/${p[1].trim().padStart(2, '0')}/${p[2].trim()}`;

        if (window.modoPrepikingMes) {
            if (p[1].trim().padStart(2, '0') !== mesSel || p[2].trim() !== anioSel) return false;
        } else if (fechaFiltro && fNorm !== fechaFiltro) {
            return false;
        }

        if (buscar) {
            const texto = `${c.Folio || ''} ${c.Cliente || c.cliente || ''} ${c.Placas || ''} ${c.Vehiculo || c.vehiculo || ''} ${c.Asesor || ''} ${c.Servicio || c.servicio || ''}`.toLowerCase();
            if (!texto.includes(buscar)) return false;
        }
        return true;
    }).sort((a, b) => {
        const diffFecha = parsearFechaValorPrepiking(a.Fecha) - parsearFechaValorPrepiking(b.Fecha);
        if (diffFecha !== 0) return diffFecha;

        const diffHora = parsearHoraMinutosPrepiking(a.Hora) - parsearHoraMinutosPrepiking(b.Hora);
        if (diffHora !== 0) return diffHora;

        return String(a.Folio || '').localeCompare(String(b.Folio || ''), 'es', { numeric: true });
    });

    const analisisPorCita = new Map();
    let cCitas = 0, cExtras = 0, cGarantias = 0, cSinCita = 0;
    let cAsist = 0, cNoShow = 0, cReag = 0, cNoReag = 0;
    let cReincidentes = 0, cRegresosNoShow = 0, cTotalAlertas = 0;

    listaBase.forEach(c => {
        const tipo = obtenerTipoIngresoPrepiking(c);
        if (tipo === 'GARANTÍA') {
            cExtras++;
            cGarantias++;
        } else if (tipo === 'SIN CITA' || tipo.includes('SIN CITA')) {
            cExtras++;
            cSinCita++;
        } else {
            cCitas++;
        }

        if (esAsistioPrepiking(c)) {
            cAsist++;
        } else if (esNoShowPrepiking(c)) {
            cNoShow++;
            if (fueReagendadaPrepiking(c)) cReag++;
            else cNoReag++;
        }

        const analisis = analizarHistorialClientePrepiking(c, indiceAnalisis);
        analisisPorCita.set(c, analisis);
        if (analisis.esReincidenteNoShow) cReincidentes++;
        if (analisis.esRegresoTrasNoShow || analisis.regresoPosterior) cRegresosNoShow++;
        if (analisis.tieneAlerta) cTotalAlertas++;
    });

    const totalLista = listaBase.length;
    const pctNoShow = totalLista > 0 ? (cNoShow / totalLista) * 100 : 0;
    const pctAsist = totalLista > 0 ? (cAsist / totalLista) * 100 : 0;
    const etiquetaPeriodo = window.modoPrepikingMes ? 'del mes' : 'del día';

    if (document.getElementById('prep-tot')) document.getElementById('prep-tot').innerText = totalLista;
    if (document.getElementById('prep-citas')) document.getElementById('prep-citas').innerText = cCitas;
    if (document.getElementById('prep-extras')) document.getElementById('prep-extras').innerText = cExtras;
    if (document.getElementById('prep-extras-gar')) document.getElementById('prep-extras-gar').innerText = cGarantias;
    if (document.getElementById('prep-extras-sc')) document.getElementById('prep-extras-sc').innerText = cSinCita;
    if (document.getElementById('prep-asist')) document.getElementById('prep-asist').innerText = cAsist;
    if (document.getElementById('prep-asist-sub')) {
        document.getElementById('prep-asist-sub').innerText = `${pctAsist.toFixed(1)}% asistencia`;
    }
    if (document.getElementById('prep-noshow')) document.getElementById('prep-noshow').innerText = cNoShow;
    const elNoShowPct = document.getElementById('prep-noshow-pct');
    if (elNoShowPct) {
        elNoShowPct.innerText = `${pctNoShow.toFixed(1)}%`;
        elNoShowPct.classList.toggle('pct-ok', pctNoShow <= 5);
    }
    if (document.getElementById('prep-noshow-pct-lbl')) {
        document.getElementById('prep-noshow-pct-lbl').innerText = `${pctNoShow.toFixed(1)}% ${etiquetaPeriodo}`;
    }
    if (document.getElementById('prep-noshow-reag')) document.getElementById('prep-noshow-reag').innerText = cReag;
    if (document.getElementById('prep-noshow-noreag')) document.getElementById('prep-noshow-noreag').innerText = cNoReag;

    // Barra de análisis inteligente No Show
    const resumenEl = document.getElementById('prep-analisis-resumen');
    if (resumenEl) {
        if (cTotalAlertas === 0) {
            resumenEl.innerHTML = `<span class="status-pill" style="color:var(--color-ok);">✓ Análisis No Show (mes ± 15d)</span>
                <span>Sin clientes reincidentes ni regresos tras No Show en esta vista.</span>`;
        } else {
            const partes = [];
            if (cReincidentes > 0) {
                partes.push(`<span class="badge-tipo badge-reincidente-critico">${cReincidentes} reincidente${cReincidentes > 1 ? 's' : ''} (2ª+ vez No Show)</span>`);
            }
            if (cRegresosNoShow > 0) {
                partes.push(`<span class="badge-tipo badge-retorno">${cRegresosNoShow} vuelve${cRegresosNoShow > 1 ? 'n' : ''} tras No Show (≤15d mes)</span>`);
            }
            resumenEl.innerHTML = `<span class="status-pill">Análisis No Show (mes ± 15d)</span> ${partes.join(' ')}`;
        }
    }
    const btnReinc = document.getElementById('btnPrepikingReincidentes');
    if (btnReinc) btnReinc.innerText = `Alertas No Show (${cTotalAlertas})`;

    actualizarEstilosFiltrosPrepiking();

    // Aplicar filtro KPI activo
    const filtro = window.filtroPrepikingKPI || 'all';
    const lista = listaBase.filter(c => {
        if (filtro === 'citas') return !esExtraPrepiking(c);
        if (filtro === 'extras') return esExtraPrepiking(c);
        if (filtro === 'asistieron') return esAsistioPrepiking(c);
        if (filtro === 'noshow') return esNoShowPrepiking(c);
        if (filtro === 'reincidentes') return Boolean(analisisPorCita.get(c)?.tieneAlerta);
        return true;
    });

    if (lista.length === 0) {
        const mensajes = {
            citas: 'Sin unidades Con Cita para este filtro.',
            extras: 'Sin unidades Sin Cita ni Garantías para este filtro.',
            asistieron: 'Sin unidades que hayan asistido para este filtro.',
            noshow: 'Sin registros No Show para este filtro.',
            reincidentes: 'Sin alertas de reincidencia No Show para este filtro.'
        };
        const msgVacio = mensajes[filtro] || 'Sin unidades para este filtro.';
        tbody.innerHTML = `<tr><td colspan="12" style="padding:20px; color:var(--texto-secundario);">${msgVacio}</td></tr>`;
        return;
    }

    tbody.innerHTML = lista.map(c => {
        const tipo = obtenerTipoIngresoPrepiking(c);
        const badgeCls = tipo.includes('GARANT') ? 'badge-garantia' : (tipo.includes('SIN') ? 'badge-sincita' : 'badge-cita');
        const noShow = esNoShowPrepiking(c);
        const asistio = esAsistioPrepiking(c);
        const reagendada = fueReagendadaPrepiking(c);
        const analisis = analisisPorCita.get(c) || { tieneAlerta: false, noShowsPrevios: [] };

        const asistRaw = String(c.asistio || 'Pendiente').trim();
        const asistLabel = noShow ? 'No Show' : (asistio ? (asistRaw || 'Sí') : asistRaw);
        const colorAsist = asistio
            ? 'var(--color-ok)'
            : (noShow ? 'var(--color-error)' : 'var(--texto-secundario)');

        const badgesSeguimiento = [];
        const detallesSeguimiento = [];

        if (noShow) {
            badgesSeguimiento.push(
                reagendada
                    ? `<span class="badge-tipo badge-reagendado">Reagendado</span>`
                    : `<span class="badge-tipo badge-noreagendado">No reagendado</span>`
            );
            if (analisis.vecesNoShow >= 2) {
                const clsReinc = analisis.vecesNoShow >= 3 ? 'badge-reincidente-critico' : 'badge-reincidente';
                badgesSeguimiento.push(`<span class="badge-tipo ${clsReinc}">${analisis.vecesNoShow}ª vez No Show</span>`);
                const fechasPrev = analisis.noShowsPrevios.map(r => r.fechaCorta).join(', ');
                detallesSeguimiento.push(`Previo: ${window.escapeHTML(fechasPrev)}`);
            }
            if (analisis.regresoPosterior) {
                const reg = analisis.regresoPosterior;
                const estReg = reg.asistio ? 'Asistió' : (reg.esNoShow ? 'Faltó de nuevo' : 'Nueva cita');
                const clsReg = reg.esNoShow ? 'badge-noreagendado' : (reg.asistio ? 'badge-reagendado' : 'badge-retorno');
                badgesSeguimiento.push(`<span class="badge-tipo ${clsReg}">Volvió ${window.escapeHTML(reg.fechaCorta)}</span>`);
                detallesSeguimiento.push(estReg);
            }
        } else {
            if (reagendada) {
                badgesSeguimiento.push(`<span class="badge-tipo badge-reagendado">Reagendado</span>`);
            }
            if (analisis.esRegresoTrasNoShow) {
                const nPrev = analisis.noShowsPrevios.length;
                const clsPrev = nPrev >= 2 ? 'badge-reincidente-critico' : 'badge-retorno';
                badgesSeguimiento.push(`<span class="badge-tipo ${clsPrev}">Regreso (${nPrev} No Show prev.)</span>`);
                const fechasPrev = analisis.noShowsPrevios.map(r => r.fechaCorta).join(', ');
                detallesSeguimiento.push(`Faltó: ${window.escapeHTML(fechasPrev)}`);
            }
        }

        const celdaSeguimiento = badgesSeguimiento.length > 0
            ? `<div class="prep-seguimiento-stack">
                <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center;">${badgesSeguimiento.join('')}</div>
                ${detallesSeguimiento.length > 0 ? `<div class="prep-seguimiento-detalle">${detallesSeguimiento.join(' · ')}</div>` : ''}
            </div>`
            : `<span style="color:var(--texto-secundario);">—</span>`;

        const rp = c.refacciones_prepiking;
        let celdaRef = `<span class="badge-tipo" style="background:#ece8dc; color:#5c5950;">⏳ Pendiente</span>`;
        if (rp && rp.estatus === 'confirmada') {
            celdaRef = `<span class="badge-tipo badge-reagendado">✓ Confirmada</span>`;
        } else if (rp && rp.estatus === 'rechazada') {
            celdaRef = `<span class="badge-tipo badge-noreagendado">✕ Rechazada</span>${rp.faltante ? `<div class="prep-seguimiento-detalle" style="color:var(--color-error);">${window.escapeHTML(rp.faltante)}</div>` : ''}`;
        }

        const estiloFila = (rp && rp.estatus === 'rechazada')
            ? 'background:#fff2f1;'
            : (noShow
                ? (analisis.vecesNoShow >= 2 ? 'background:#fef0f0;' : 'background:#fff7f7;')
                : (analisis.esRegresoTrasNoShow ? 'background:#f7faff;' : ''));

        return `<tr style="${estiloFila}">
            <td><strong>${window.escapeHTML(c.Folio || '-')}</strong></td>
            <td>${window.escapeHTML(c.Fecha || '')}</td>
            <td><strong>${window.escapeHTML(c.Hora || '-')}</strong></td>
            <td style="text-align:left;">${window.escapeHTML(c.Asesor || c.asesor || '-')}</td>
            <td><span class="badge-tipo ${badgeCls}">${window.escapeHTML(tipo)}</span></td>
            <td style="text-align:left; font-weight:600;">${window.escapeHTML(c.Cliente || c.cliente || '-')}</td>
            <td>${window.escapeHTML(c.Vehiculo || c.vehiculo || '-')}</td>
            <td>${window.escapeHTML(c.Placas || '-')}</td>
            <td style="text-align:left;">${window.escapeHTML(c.Servicio || c.servicio || '-')}</td>
            <td>${celdaRef}</td>
            <td style="color:${colorAsist}; font-weight:700;">${window.escapeHTML(asistLabel)}</td>
            <td>${celdaSeguimiento}</td>
        </tr>`;
    }).join('');
};

document.addEventListener("DOMContentLoaded", () => {
    const inputFecha = document.getElementById('prepiking-fecha');
    const hoy = new Date();
    const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    if (inputFecha) {
        inputFecha.value = hoyISO;
        inputFecha.addEventListener('change', () => { window.modoPrepikingMes = false; window.renderizarPrepiking(); });
    }
    document.getElementById('btnPrepikingHoy')?.addEventListener('click', () => {
        window.modoPrepikingMes = false;
        if (inputFecha) inputFecha.value = hoyISO;
        window.renderizarPrepiking();
    });
    const prox = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
    if (prox.getDay() === 0) prox.setDate(prox.getDate() + 1); // Sin domingos -> salta a lunes
    const proxISO = `${prox.getFullYear()}-${String(prox.getMonth() + 1).padStart(2, '0')}-${String(prox.getDate()).padStart(2, '0')}`;
    const btnProx = document.getElementById('btnPrepikingManana');
    if (btnProx) {
        btnProx.innerText = prox.getDay() === 1 && hoy.getDay() === 6 ? 'Próximo (Lunes)' : 'Mañana';
        btnProx.addEventListener('click', () => {
            window.modoPrepikingMes = false;
            if (inputFecha) inputFecha.value = proxISO;
            window.renderizarPrepiking();
        });
    }
    document.getElementById('btnPrepikingMes')?.addEventListener('click', () => {
        window.modoPrepikingMes = true;
        window.renderizarPrepiking();
    });
    document.getElementById('btnPrepikingNoShow')?.addEventListener('click', () => {
        window.seleccionarFiltroPrepikingKPI('noshow');
    });
    document.getElementById('btnPrepikingReincidentes')?.addEventListener('click', () => {
        window.seleccionarFiltroPrepikingKPI('reincidentes');
    });
    document.querySelectorAll('#vista-prepiking .admin-kpi-box[data-prep-filter]').forEach(card => {
        card.addEventListener('click', () => {
            window.seleccionarFiltroPrepikingKPI(card.dataset.prepFilter);
        });
    });
    document.getElementById('prepiking-buscar')?.addEventListener('input', window.renderizarPrepiking);
});
// #endregion