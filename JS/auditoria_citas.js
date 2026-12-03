// =====================================================================
// ARCHIVO: /JS/auditoria_citas.js
// OBJETIVO: Panel de Auditoría Silenciosa de Citas (1 lectura por consulta)
// =====================================================================

// #region 1. UTILIDADES DE FECHA Y ETIQUETAS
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
// #endregion

// #region 2. CONSULTA A FIRESTORE CRM (1 LECTURA POR FECHA)
window.cargarAuditoriaCitas = function (fechaForzada = null) {
    if (!window.dbFirestoreCRM) return;

    const inputFecha = document.getElementById('auditoria-fecha');
    const fecha = fechaForzada || inputFecha?.value || getFechaHoyISOAuditoria();
    if (inputFecha && !inputFecha.value) inputFecha.value = fecha;

    const lblAct = document.getElementById('auditoria-ultima-act');
    if (lblAct) lblAct.innerText = 'Consultando...';

    window.dbFirestoreCRM.collection('auditoria_citas').doc(fecha).get()
        .then((docSnap) => {
            if (!docSnap.exists) {
                renderizarAuditoriaVacia(fecha);
                return;
            }
            renderizarAuditoriaDatos(docSnap.data(), fecha);
        })
        .catch((err) => {
            console.error('Error consultando auditoria_citas:', err);
            if (lblAct) lblAct.innerText = 'Error al consultar';
            window.mostrarToast('No se pudo leer la auditoría de citas.');
        });
};
// #endregion

// #region 3. RENDERIZADO DE KPIS, ALERTAS Y BITÁCORA
function renderizarAuditoriaVacia(fecha) {
    const esHoy = fecha === getFechaHoyISOAuditoria();
    if (esHoy) actualizarBadgeAuditoria(0);

    if (document.getElementById('auditoria-ultima-act')) document.getElementById('auditoria-ultima-act').innerText = `Sin actividad el ${fecha}`;
    if (document.getElementById('aud-tot-gestiones')) document.getElementById('aud-tot-gestiones').innerText = '0';
    if (document.getElementById('aud-horario-jornada')) document.getElementById('aud-horario-jornada').innerText = 'Inicio: --:-- · Fin: --:--';
    if (document.getElementById('aud-citas')) document.getElementById('aud-citas').innerText = '0';
    if (document.getElementById('aud-tasa-cita')) document.getElementById('aud-tasa-cita').innerText = 'Efectividad: 0%';
    if (document.getElementById('aud-seguimientos')) document.getElementById('aud-seguimientos').innerText = '0';
    if (document.getElementById('aud-perdidos')) document.getElementById('aud-perdidos').innerText = 'Perdidos: 0';
    if (document.getElementById('aud-alertas')) document.getElementById('aud-alertas').innerText = '0';
    if (document.getElementById('aud-ritmo-prom')) document.getElementById('aud-ritmo-prom').innerText = 'Ritmo prom: --';

    const tbAlertas = document.getElementById('tbody-auditoria-alertas');
    if (tbAlertas) tbAlertas.innerHTML = `<tr><td colspan="4" style="padding:18px; color:var(--texto-secundario);">Sin alertas registradas el ${window.escapeHTML(fecha)}.</td></tr>`;

    const tbEventos = document.getElementById('tbody-auditoria-eventos');
    if (tbEventos) tbEventos.innerHTML = `<tr><td colspan="6" style="padding:18px; color:var(--texto-secundario);">Sin movimientos registrados el ${window.escapeHTML(fecha)}.</td></tr>`;
}

function renderizarAuditoriaDatos(data, fecha) {
    const total = window.parseNumero(data.total_gestiones);
    const citas = window.parseNumero(data.citas_agendadas);
    const segs = window.parseNumero(data.seguimientos);
    const perdidos = window.parseNumero(data.perdidos);
    const alertasArr = Array.isArray(data.alertas) ? [...data.alertas].sort((a, b) => (b.ts || 0) - (a.ts || 0)) : [];
    const eventosArr = Array.isArray(data.eventos) ? [...data.eventos].sort((a, b) => (b.ts || 0) - (a.ts || 0)) : [];
    const totalAlertas = window.parseNumero(data.total_alertas) || alertasArr.length;

    if (fecha === getFechaHoyISOAuditoria()) actualizarBadgeAuditoria(totalAlertas);

    // Calcular inicio, fin y ritmo promedio entre gestiones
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
    if (document.getElementById('aud-tot-gestiones')) document.getElementById('aud-tot-gestiones').innerText = total;
    if (document.getElementById('aud-horario-jornada')) document.getElementById('aud-horario-jornada').innerText = `Inicio: ${inicioStr} · Fin: ${finStr}`;
    if (document.getElementById('aud-citas')) document.getElementById('aud-citas').innerText = citas;
    if (document.getElementById('aud-tasa-cita')) document.getElementById('aud-tasa-cita').innerText = `Efectividad: ${tasaCita}%`;
    if (document.getElementById('aud-seguimientos')) document.getElementById('aud-seguimientos').innerText = segs;
    if (document.getElementById('aud-perdidos')) document.getElementById('aud-perdidos').innerText = `Perdidos: ${perdidos}`;
    if (document.getElementById('aud-alertas')) {
        const elA = document.getElementById('aud-alertas');
        elA.innerText = totalAlertas;
        elA.style.color = totalAlertas > 0 ? 'var(--color-error)' : 'var(--color-ok)';
    }
    if (document.getElementById('aud-ritmo-prom')) document.getElementById('aud-ritmo-prom').innerText = `Ritmo prom: ${ritmoStr}`;

    // Tabla 1: Alertas
    const tbAlertas = document.getElementById('tbody-auditoria-alertas');
    if (tbAlertas) {
        if (alertasArr.length === 0) {
            tbAlertas.innerHTML = `<tr><td colspan="4" style="padding:18px; color:var(--color-ok); font-weight:600;">✓ Sin banderas rojas detectadas en este día.</td></tr>`;
        } else {
            tbAlertas.innerHTML = alertasArr.map(a => `
                <tr style="background:#fff9eb;">
                    <td><strong>${window.escapeHTML(a.hora || '-')}</strong></td>
                    <td>${getBadgeAlertaHTML(a.codigo)}</td>
                    <td style="text-align:left;"><strong>${window.escapeHTML(a.cliente || '-')}</strong><br><span style="font-size:0.72rem; color:var(--texto-secundario);">${window.escapeHTML(a.vin || '')}</span></td>
                    <td style="text-align:left; color:var(--color-error); font-weight:600;">${window.escapeHTML(a.detalle || '')}</td>
                </tr>
            `).join('');
        }
    }

    // Tabla 2: Bitácora Cronológica
    const tbEventos = document.getElementById('tbody-auditoria-eventos');
    if (tbEventos) {
        if (eventosArr.length === 0) {
            tbEventos.innerHTML = `<tr><td colspan="6" style="padding:18px; color:var(--texto-secundario);">Sin movimientos registrados.</td></tr>`;
        } else {
            tbEventos.innerHTML = eventosArr.map(ev => {
                const tieneAlerta = Array.isArray(ev.alertas) && ev.alertas.length > 0;
                const estiloFila = tieneAlerta ? 'background:#fff9eb;' : '';
                const badgesEv = tieneAlerta ? ' ' + ev.alertas.map(getBadgeAlertaHTML).join(' ') : '';
                return `
                    <tr style="${estiloFila}">
                        <td><strong>${window.escapeHTML(ev.hora || '-')}</strong></td>
                        <td><span class="badge-tipo badge-cita">${window.escapeHTML(ev.tab || 'activos')}</span></td>
                        <td style="text-align:left;"><strong>${window.escapeHTML(ev.cliente || '-')}</strong><br><span style="font-size:0.72rem; color:var(--texto-secundario);">${window.escapeHTML(ev.vin || '')}</span></td>
                        <td>${getLabelTipoAccion(ev.tipo)}${badgesEv}</td>
                        <td>Paso ${window.escapeHTML(ev.paso || '-')}</td>
                        <td style="text-align:left; color:var(--texto-secundario);">${window.escapeHTML(ev.comentario || '-')}</td>
                    </tr>
                `;
            }).join('');
        }
    }
}

function actualizarBadgeAuditoria(cantidad) {
    const badge = document.getElementById('badgeAuditoriaAdmin');
    if (!badge) return;
    badge.innerText = cantidad;
    badge.classList.toggle('oculto', cantidad <= 0);
}
// #endregion

// #region 4. INICIALIZACIÓN Y EVENTOS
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