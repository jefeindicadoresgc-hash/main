// =====================================================================
// ARCHIVO: /JS/auditoria_citas.js
// OBJETIVO: Auditoría de Citas (Meta vs Contactados, Bitácora Unificada e Historial)
// =====================================================================

// #region 1. ESTADO Y UTILIDADES
let auditoriaEventosActuales = [];
let soloAlertasActivo = false;

function getFechaHoyISOAuditoria() {
    const hoy = new Date();
    const yyyy = hoy.getFullYear();
    const mm = String(hoy.getMonth() + 1).padStart(2, '0');
    const dd = String(hoy.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getBadgeAlertaHTML(codigo) {
    const map = {
        RAFAGA: { texto: 'RÁFAGA', cls: 'badge-garantia' },
        DOBLE_TOQUE: { texto: 'DOBLE TOQUE', cls: 'badge-sincita' },
        ADELANTADO: { texto: 'ADELANTADO', cls: 'badge-garantia' },
        REPETITIVO: { texto: 'REPETITIVO', cls: 'badge-sincita' }
    };
    const info = map[codigo] || { texto: codigo || 'ALERTA', cls: 'badge-cita' };
    return `<span class="badge-tipo ${info.cls}">${window.escapeHTML(info.texto)}</span>`;
}

function getLabelTipoAccion(tipo) {
    if (tipo === 'EXITO_CITA') return `<span style="color:var(--color-ok); font-weight:700;">Cita Agendada</span>`;
    if (tipo === 'CONFIRMAR_PAUSA') return `<span style="color:var(--color-error); font-weight:700;">Perdido</span>`;
    return `<span style="color:var(--texto-principal); font-weight:600;">Seguimiento</span>`;
}

function actualizarBadgeAuditoria(cantidad) {
    const badge = document.getElementById('badgeAuditoriaAdmin');
    if (!badge) return;
    badge.innerText = cantidad;
    badge.classList.toggle('oculto', cantidad <= 0);
}
// #endregion

// #region 2. CONSULTA DEL DÍA E HISTORIAL DEL MES (FIRESTORE CRM)
window.cargarAuditoriaCitas = function (fechaForzada = null, cargarHist = true) {
    if (!window.dbFirestoreCRM) return;

    const inputFecha = document.getElementById('auditoria-fecha');
    const fecha = fechaForzada || inputFecha?.value || getFechaHoyISOAuditoria();
    if (inputFecha) inputFecha.value = fecha;

    const lblAct = document.getElementById('auditoria-ultima-act');
    if (lblAct) lblAct.innerText = 'Consultando...';

    window.dbFirestoreCRM.collection('auditoria_citas').doc(fecha).get()
        .then((docSnap) => {
            if (!docSnap.exists) {
                renderizarAuditoriaVacia(fecha);
            } else {
                renderizarAuditoriaDatos(docSnap.data(), fecha);
            }
        })
        .catch((err) => {
            console.error('Error consultando auditoria_citas:', err);
            if (lblAct) lblAct.innerText = 'Error al consultar';
            window.mostrarToast('No se pudo leer la auditoría de citas.');
        });

    if (cargarHist) window.cargarHistorialAuditoriaMes();
};

window.cargarHistorialAuditoriaMes = function () {
    if (!window.dbFirestoreCRM) return;
    const mes = document.getElementById('select-mes')?.value || String(new Date().getMonth() + 1).padStart(2, '0');
    const anio = document.getElementById('select-anio')?.value || String(new Date().getFullYear());
    const inicio = `${anio}-${mes}-01`;
    const fin = `${anio}-${mes}-31`;

    const pill = document.getElementById('auditoria-historial-pill');
    if (pill) pill.innerText = `Periodo: ${mes}/${anio}`;

    window.dbFirestoreCRM.collection('auditoria_citas')
        .where('fecha', '>=', inicio)
        .where('fecha', '<=', fin)
        .get()
        .then((snap) => {
            const tbody = document.getElementById('tbody-auditoria-historial');
            if (!tbody) return;

            if (snap.empty) {
                tbody.innerHTML = `<tr><td colspan="7" style="padding:18px; color:var(--texto-secundario);">Sin registros guardados en ${mes}/${anio}.</td></tr>`;
                return;
            }

            const dias = [];
            snap.forEach(d => dias.push(d.data()));
            dias.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));

            tbody.innerHTML = dias.map(d => {
                const meta = Array.isArray(d.meta_ids) ? d.meta_ids.length : 0;
                const cont = Array.isArray(d.contactados_meta_ids) ? d.contactados_meta_ids.length : 0;
                const pct = meta > 0 ? ((cont / meta) * 100).toFixed(0) : null;
                const colorPct = pct === null ? 'var(--texto-secundario)' : (Number(pct) >= 80 ? 'var(--color-ok)' : (Number(pct) >= 50 ? 'var(--color-alerta)' : 'var(--color-error)'));
                const alertas = window.parseNumero(d.total_alertas) || (Array.isArray(d.alertas) ? d.alertas.length : 0);

                return `
                    <tr style="cursor:pointer;" title="Clic para ver bitácora de este día" onclick="window.cargarAuditoriaCitas('${window.escapeHTML(d.fecha)}', false)">
                        <td><strong>${window.escapeHTML(d.fecha || '-')}</strong></td>
                        <td>${meta}</td>
                        <td style="font-weight:700;">${cont}</td>
                        <td style="color:${colorPct}; font-weight:700;">${pct !== null ? pct + '%' : 'N/A'}</td>
                        <td>${window.parseNumero(d.total_gestiones)}</td>
                        <td style="color:var(--color-ok); font-weight:700;">${window.parseNumero(d.citas_agendadas)}</td>
                        <td style="color:${alertas > 0 ? 'var(--color-error)' : 'var(--color-ok)'}; font-weight:700;">${alertas}</td>
                    </tr>
                `;
            }).join('');
        })
        .catch((err) => console.error('Error leyendo historial mensual auditoria:', err));
};
// #endregion

// #region 3. RENDERIZADO DE KPIS, RESUMEN DE ALERTAS Y BITÁCORA UNIFICADA
function renderizarAuditoriaVacia(fecha) {
    auditoriaEventosActuales = [];
    if (fecha === getFechaHoyISOAuditoria()) actualizarBadgeAuditoria(0);

    if (document.getElementById('auditoria-ultima-act')) document.getElementById('auditoria-ultima-act').innerText = `Sin actividad el ${fecha}`;
    if (document.getElementById('aud-cumplimiento')) document.getElementById('aud-cumplimiento').innerText = '0 / 0';
    if (document.getElementById('aud-cumplimiento-pct')) document.getElementById('aud-cumplimiento-pct').innerText = 'Sin meta registrada';
    if (document.getElementById('aud-tot-gestiones')) document.getElementById('aud-tot-gestiones').innerText = '0';
    if (document.getElementById('aud-horario-jornada')) document.getElementById('aud-horario-jornada').innerText = 'Inicio: --:-- · Fin: --:--';
    if (document.getElementById('aud-citas')) document.getElementById('aud-citas').innerText = '0';
    if (document.getElementById('aud-seg-perd')) document.getElementById('aud-seg-perd').innerText = 'Seg: 0 · Perd: 0 · Efect: 0%';
    if (document.getElementById('aud-alertas')) document.getElementById('aud-alertas').innerText = '0';
    if (document.getElementById('aud-ritmo-prom')) document.getElementById('aud-ritmo-prom').innerText = 'Ritmo prom: --';

    const resEl = document.getElementById('auditoria-resumen-alertas');
    if (resEl) resEl.innerHTML = `<span class="status-pill" style="color:var(--color-ok);">✓ Sin banderas rojas</span>`;

    const tbEventos = document.getElementById('tbody-auditoria-eventos');
    if (tbEventos) tbEventos.innerHTML = `<tr><td colspan="5" style="padding:18px; color:var(--texto-secundario);">Sin movimientos registrados el ${window.escapeHTML(fecha)}.</td></tr>`;
}

function renderizarAuditoriaDatos(data, fecha) {
    const total = window.parseNumero(data.total_gestiones);
    const citas = window.parseNumero(data.citas_agendadas);
    const segs = window.parseNumero(data.seguimientos);
    const perdidos = window.parseNumero(data.perdidos);

    const metaTotal = Array.isArray(data.meta_ids) ? data.meta_ids.length : 0;
    const contactadosMeta = Array.isArray(data.contactados_meta_ids) ? data.contactados_meta_ids.length : 0;
    const pctMeta = metaTotal > 0 ? ((contactadosMeta / metaTotal) * 100).toFixed(1) : null;

    const alertasArr = Array.isArray(data.alertas) ? data.alertas : [];
    const eventosArr = Array.isArray(data.eventos) ? [...data.eventos].sort((a, b) => (b.ts || 0) - (a.ts || 0)) : [];
    const totalAlertas = window.parseNumero(data.total_alertas) || alertasArr.length;

    auditoriaEventosActuales = eventosArr;
    if (fecha === getFechaHoyISOAuditoria()) actualizarBadgeAuditoria(totalAlertas);

    // Calcular inicio, fin y ritmo promedio
    let inicioStr = '--:--';
    let finStr = data.ultima_actividad ? String(data.ultima_actividad).slice(0, 5) : '--:--';
    let ritmoStr = '--';

    if (eventosArr.length > 0) {
        const ordenAsc = [...eventosArr].sort((a, b) => (a.ts || 0) - (b.ts || 0));
        inicioStr = String(ordenAsc[0].hora || '--:--').slice(0, 5);
        finStr = String(ordenAsc[ordenAsc.length - 1].hora || finStr).slice(0, 5);

        if (ordenAsc.length >= 2) {
            const diffMin = ((ordenAsc[ordenAsc.length - 1].ts - ordenAsc[0].ts) / 60000) / (ordenAsc.length - 1);
            ritmoStr = diffMin < 1 ? `${Math.round(diffMin * 60)} seg / cliente` : `${diffMin.toFixed(1)} min / cliente`;
        }
    }

    const tasaCita = total > 0 ? ((citas / total) * 100).toFixed(1) : '0';

    if (document.getElementById('auditoria-ultima-act')) document.getElementById('auditoria-ultima-act').innerText = `Últ. actividad: ${data.ultima_actividad || '--:--'}`;

    const elCump = document.getElementById('aud-cumplimiento');
    if (elCump) {
        elCump.innerText = `${contactadosMeta} / ${metaTotal}`;
        elCump.style.color = pctMeta === null ? 'var(--texto-principal)' : (Number(pctMeta) >= 80 ? 'var(--color-ok)' : (Number(pctMeta) >= 50 ? 'var(--color-alerta)' : 'var(--color-error)'));
    }
    if (document.getElementById('aud-cumplimiento-pct')) {
        document.getElementById('aud-cumplimiento-pct').innerText = pctMeta !== null ? `${pctMeta}% de la meta de hoy` : 'Sin meta programada hoy';
    }

    if (document.getElementById('aud-tot-gestiones')) document.getElementById('aud-tot-gestiones').innerText = total;
    if (document.getElementById('aud-horario-jornada')) document.getElementById('aud-horario-jornada').innerText = `Inicio: ${inicioStr} · Fin: ${finStr}`;
    if (document.getElementById('aud-citas')) document.getElementById('aud-citas').innerText = citas;
    if (document.getElementById('aud-seg-perd')) document.getElementById('aud-seg-perd').innerText = `Seg: ${segs} · Perd: ${perdidos} · Efect: ${tasaCita}%`;

    if (document.getElementById('aud-alertas')) {
        const elA = document.getElementById('aud-alertas');
        elA.innerText = totalAlertas;
        elA.style.color = totalAlertas > 0 ? 'var(--color-error)' : 'var(--color-ok)';
    }
    if (document.getElementById('aud-ritmo-prom')) document.getElementById('aud-ritmo-prom').innerText = `Ritmo prom: ${ritmoStr}`;

    // Resumen compacto de banderas rojas por tipo
    const conteoTipos = { RAFAGA: 0, DOBLE_TOQUE: 0, ADELANTADO: 0, REPETITIVO: 0 };
    alertasArr.forEach(a => { if (a.codigo && conteoTipos[a.codigo] !== undefined) conteoTipos[a.codigo]++; });

    const resEl = document.getElementById('auditoria-resumen-alertas');
    if (resEl) {
        if (totalAlertas === 0) {
            resEl.innerHTML = `<span class="status-pill" style="color:var(--color-ok);">✓ Sin banderas rojas</span>`;
        } else {
            const etiquetas = [
                { k: 'RAFAGA', lbl: 'Ráfaga' },
                { k: 'DOBLE_TOQUE', lbl: 'Doble Toque' },
                { k: 'ADELANTADO', lbl: 'Adelantado' },
                { k: 'REPETITIVO', lbl: 'Repetitivo' }
            ];
            resEl.innerHTML = etiquetas
                .filter(e => conteoTipos[e.k] > 0)
                .map(e => `<span class="status-pill" style="color:var(--color-error); border-color:rgba(184,50,39,0.3);">${e.lbl}: <strong>${conteoTipos[e.k]}</strong></span>`)
                .join('');
        }
    }

    renderizarTablaBitacoraUnificada();
}

function renderizarTablaBitacoraUnificada() {
    const tbEventos = document.getElementById('tbody-auditoria-eventos');
    if (!tbEventos) return;

    const lista = soloAlertasActivo
        ? auditoriaEventosActuales.filter(ev => Array.isArray(ev.alertas) && ev.alertas.length > 0)
        : auditoriaEventosActuales;

    if (lista.length === 0) {
        tbEventos.innerHTML = `<tr><td colspan="5" style="padding:18px; color:var(--texto-secundario);">${soloAlertasActivo ? 'No hay eventos con banderas rojas en este día.' : 'Sin movimientos registrados.'}</td></tr>`;
        return;
    }

    tbEventos.innerHTML = lista.map(ev => {
        const tieneAlerta = Array.isArray(ev.alertas) && ev.alertas.length > 0;
        const estiloFila = tieneAlerta ? 'background:#fff9eb;' : '';
        const badgesEv = tieneAlerta ? ev.alertas.map(getBadgeAlertaHTML).join(' ') : '';
        const badgeMeta = ev.en_meta_hoy ? ` <span class="badge-tipo" style="background:#e6f4ea; color:#256d47;">META</span>` : '';
        const detalleAlerta = ev.alertas_detalle
            ? `<div style="color:var(--color-error); font-size:0.74rem; font-weight:600; margin-top:3px;">${badgesEv} ${window.escapeHTML(ev.alertas_detalle)}</div>`
            : (tieneAlerta ? `<div style="margin-top:3px;">${badgesEv}</div>` : '');

        return `
            <tr style="${estiloFila}">
                <td><strong>${window.escapeHTML(String(ev.hora || '-').slice(0, 5))}</strong></td>
                <td><span class="badge-tipo badge-cita">${window.escapeHTML(ev.tab || 'activos')}</span>${badgeMeta}</td>
                <td style="text-align:left;"><strong>${window.escapeHTML(ev.cliente || '-')}</strong><br><span style="font-size:0.72rem; color:var(--texto-secundario);">${window.escapeHTML(ev.vin || '')}</span></td>
                <td>${getLabelTipoAccion(ev.tipo)}<br><span style="font-size:0.72rem; color:var(--texto-secundario);">Paso ${window.escapeHTML(ev.paso || '-')}</span></td>
                <td style="text-align:left; color:var(--texto-secundario);">
                    <div>${window.escapeHTML(ev.comentario || '-')}</div>
                    ${detalleAlerta}
                </td>
            </tr>
        `;
    }).join('');
}
// #endregion

// #region 4. INICIALIZACIÓN Y EVENTOS
document.addEventListener('DOMContentLoaded', () => {
    const hoyISO = getFechaHoyISOAuditoria();
    const inputFecha = document.getElementById('auditoria-fecha');
    if (inputFecha) {
        inputFecha.value = hoyISO;
        inputFecha.addEventListener('change', () => window.cargarAuditoriaCitas(null, false));
    }

    document.getElementById('btnAuditoriaHoy')?.addEventListener('click', () => {
        if (inputFecha) inputFecha.value = getFechaHoyISOAuditoria();
        window.cargarAuditoriaCitas(null, false);
    });

    document.getElementById('btnAuditoriaRefrescar')?.addEventListener('click', () => {
        window.cargarAuditoriaCitas(null, true);
    });

    const btnSoloAlertas = document.getElementById('btnFiltroSoloAlertas');
    if (btnSoloAlertas) {
        btnSoloAlertas.addEventListener('click', () => {
            soloAlertasActivo = !soloAlertasActivo;
            btnSoloAlertas.style.background = soloAlertasActivo ? 'var(--color-error)' : '';
            btnSoloAlertas.style.color = soloAlertasActivo ? '#ffffff' : '';
            btnSoloAlertas.style.borderColor = soloAlertasActivo ? 'var(--color-error)' : '';
            renderizarTablaBitacoraUnificada();
        });
    }

    document.getElementById('select-mes')?.addEventListener('change', () => {
        if (window.vistaAdminActual === 'auditoria') window.cargarHistorialAuditoriaMes();
    });
    document.getElementById('select-anio')?.addEventListener('change', () => {
        if (window.vistaAdminActual === 'auditoria') window.cargarHistorialAuditoriaMes();
    });

    // 1 lectura ligera al iniciar para encender el badge rojo si hoy hubo alertas
    setTimeout(() => window.cargarAuditoriaCitas(hoyISO, false), 900);
});
// #endregion
document.addEventListener('DOMContentLoaded', () => {
    const hoyISO = getFechaHoyISOAuditoria();
    const inputFecha = document.getElementById('auditoria-fecha');
    if (inputFecha) {
        inputFecha.value = hoyISO;
        inputFecha.addEventListener('change', () => window.cargarAuditoriaCitas());
    }

    document.getElementById('btnAuditoriaHoy')?.addEventListener('click', () => {
        if (inputFecha) inputFecha.value = getFechaHoyISOAuditoria();
        window.cargarAuditoriaCitas();
    });

    document.getElementById('btnAuditoriaRefrescar')?.addEventListener('click', () => {
        window.cargarAuditoriaCitas();
    });

    // 1 sola lectura ligera al abrir el tablero para encender el badge rojo si hoy hubo alertas
    setTimeout(() => window.cargarAuditoriaCitas(hoyISO), 900);
});
// #endregion