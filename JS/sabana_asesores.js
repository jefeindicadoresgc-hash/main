// ============================================================================
// MÓDULO SÁBANA DE ASESORES Y COMISIONES (MIGRACIÓN 100% DE app.py A MAIN)
// Compatible con Firestore comisiones_app (mismo esquema que sabana_asesores)
// ============================================================================

(function () {
    // #region 1. ESTADO GLOBAL Y UTILIDADES
    const state = {
        penalizaciones: [],
        conceptosAutorizados: [],
        asesoresConfig: {},
        historialAuditorias: {},
        datosCaratula: {},
        kpiConfig: {},
        kpiData: {},
        kpiLineasData: {},
        serviciosData: {},
        serviciosFacturasDetalle: {},
        costosMoFacturas: {},
        // Sesión de auditoría activa
        dfCrudo: [],
        dfProcesado: [],
        asesorDetectado: '',
        nombreArchivo: '',
        subTab: 'resumen'
    };

    const PATRON_EXCLUSIONES = /FILTER|FILTRO|GASKET|JUEGO|PLUG|COBRAND/i;
    const CATEGORIAS_KM = ['10', '20', '30', '40', '50', '60', '70', '80', '90', '100 o más'];

    function num(val) {
        return window.parseNumero ? window.parseNumero(val) : (parseFloat(String(val ?? 0).replace(/[^0-9.-]+/g, '')) || 0);
    }

    function esc(val) {
        return window.escapeHTML ? window.escapeHTML(val) : String(val ?? '');
    }

    function normClaveFactura(raw) {
        const str = String(raw || '').trim().toUpperCase();
        if (!str || str === 'NAN') return '';
        const dig = str.replace(/\D/g, '').replace(/^0+/, '');
        return (dig || str).replace(/[.#$\[\]\/]/g, '_');
    }

    async function guardarDoc(nombre, datos) {
        if (!window.dbFirestore) throw new Error('Sin conexión a Firestore');
        await window.dbFirestore.collection('comisiones_app').doc(nombre).set({ datos });
    }

    async function cargarDoc(nombre, fallback) {
        if (!window.dbFirestore) return fallback;
        try {
            const snap = await window.dbFirestore.collection('comisiones_app').doc(nombre).get();
            if (snap.exists) {
                const val = snap.data()?.datos;
                return val !== undefined ? val : fallback;
            }
        } catch (err) {
            console.error(`Error leyendo comisiones_app/${nombre}:`, err);
        }
        return fallback;
    }

    function buscarConfigAsesor(nombreCrudo) {
        const up = String(nombreCrudo || '').toUpperCase();
        for (const [clave, cfg] of Object.entries(state.asesoresConfig || {})) {
            if (up.includes(String(clave).toUpperCase())) {
                return {
                    clave,
                    nombreCompleto: cfg?.nombre_completo || clave,
                    objetivo: num(cfg?.objetivo)
                };
            }
        }
        return null;
    }

    function extraerDetalleFacturasMantenimiento(filas, nombreAsesor) {
        const porFactura = {};
        const asesorUp = String(nombreAsesor || '').trim().toUpperCase();
        (filas || []).forEach(row => {
            const clas = String(row['CLASIFICACION'] || '').toUpperCase();
            if (!clas.includes('MANTENIMIENTO')) return;
            const factura = String(row['NO.FACTURA'] || '').trim().toUpperCase();
            if (!factura || factura === 'NAN') return;
            const desc = String(row['DESCRIPCION'] || '').trim();
            const m = desc.match(/(\d{2,3})[,\.\s]*000/);
            let catKm = '';
            if (m) {
                const n = parseInt(m[1], 10);
                if (!isNaN(n)) catKm = n >= 100 ? '100 o más' : String(n);
            }
            if (!porFactura[factura] || (!porFactura[factura].categoria_km && catKm)) {
                porFactura[factura] = { factura, asesor: asesorUp, descripcion: desc, categoria_km: catKm };
            }
        });
        return Object.values(porFactura);
    }

    function extraerCostosMoFacturas(filas, nombreAsesor) {
        const res = {};
        const ahora = new Date().toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const asesorUp = String(nombreAsesor || '').trim().toUpperCase();

        (filas || []).forEach(row => {
            const clas = String(row['CLASIFICACION'] || '').trim().toUpperCase();
            const esMto = clas.includes('MANTENIMIENTO');
            const esRep = clas.includes('MO DE REPARACION') || clas.includes('MO DE REPARACIÓN') ||
                (!esMto && (clas.startsWith('MO DE ') || clas.startsWith('MO ') || clas.includes('MANO DE OBRA')));
            if (!esMto && !esRep) return;

            const facRaw = String(row['NO.FACTURA'] || '').trim().toUpperCase();
            const clave = normClaveFactura(facRaw);
            if (!clave) return;

            let costoTot = num(row['COSTO TOTAL']);
            const cantHrs = num(row['CANT./HRS.']);
            if (costoTot === 0) {
                const cUni = num(row['COSTO UNI.']);
                if (cUni > 0 && cantHrs > 0) costoTot = cUni * cantHrs;
            }
            const desc = String(row['DESCRIPCION'] || '').trim();

            if (!res[clave]) {
                res[clave] = {
                    factura: facRaw,
                    asesor: asesorUp,
                    costo_mto: 0,
                    costo_rep: 0,
                    costo_total_mo: 0,
                    horas_mo: 0,
                    tiene_mantenimiento: false,
                    descripcion_mto: '',
                    actualizado: ahora
                };
            }
            const entry = res[clave];
            if (esMto) {
                entry.costo_mto = Math.round((entry.costo_mto + costoTot) * 100) / 100;
                entry.tiene_mantenimiento = true;
                if (desc && !entry.descripcion_mto) entry.descripcion_mto = desc;
            } else {
                entry.costo_rep = Math.round((entry.costo_rep + costoTot) * 100) / 100;
            }
            entry.costo_total_mo = Math.round((entry.costo_mto + entry.costo_rep) * 100) / 100;
            entry.horas_mo = Math.round((entry.horas_mo + cantHrs) * 100) / 100;
        });
        return res;
    }
    // #endregion

    // #region 2. PROCESAMIENTO DEL EXCEL DE SÁBANA (REGLA COBRAND + 5W30)
    function procesarFilasExcelSabana(aoa, nombreArchivo) {
        // En app.py se lee con header=3 (fila 4 del Excel, índice 3)
        let headerRowIdx = 3;
        const reqCols = ['ASESOR', 'NO.FACTURA', 'DESCRIPCION', 'PRECIO TOTAL', 'CLASIFICACION', 'COSTO UNI.', 'PRECIO UNI.', 'CANT./HRS.'];

        // Si no coincide exactamente en índice 3, buscar en las primeras 10 filas
        const checkRow = (row) => {
            const cols = (row || []).map(c => String(c ?? '').trim().toUpperCase());
            return reqCols.every(rc => cols.includes(rc));
        };
        if (!checkRow(aoa[headerRowIdx])) {
            headerRowIdx = aoa.slice(0, 10).findIndex(checkRow);
        }
        if (headerRowIdx === -1) {
            window.mostrarToast('Faltan columnas estructurales en el Excel (ASESOR, NO.FACTURA, DESCRIPCION, CLASIFICACION...).');
            return;
        }

        const headers = aoa[headerRowIdx].map(c => String(c ?? '').trim().toUpperCase());
        const filasBase = [];

        for (let i = headerRowIdx + 1; i < aoa.length; i++) {
            const raw = aoa[i];
            if (!raw || raw.every(v => v === '' || v === null || v === undefined)) continue;
            const obj = {};
            headers.forEach((h, idx) => {
                if (h) obj[h] = raw[idx] ?? '';
            });
            obj['CLASIFICACION'] = String(obj['CLASIFICACION'] || '').trim().toUpperCase();
            obj['DESCRIPCION'] = String(obj['DESCRIPCION'] || '').trim();
            obj['NO.FACTURA'] = String(obj['NO.FACTURA'] || '').trim().replace(/\.0$/, '');
            obj['COSTO UNI.'] = num(obj['COSTO UNI.']);
            obj['PRECIO UNI.'] = num(obj['PRECIO UNI.']);
            obj['PRECIO TOTAL'] = num(obj['PRECIO TOTAL']);
            obj['COSTO TOTAL'] = num(obj['COSTO TOTAL']);
            obj['UTILIDAD'] = num(obj['UTILIDAD']);
            obj['CANT./HRS.'] = num(obj['CANT./HRS.']);
            filasBase.push(obj);
        }

        const primerAsesor = filasBase.find(r => String(r['ASESOR'] || '').trim())?.['ASESOR'] || '';
        if (!primerAsesor) {
            window.mostrarToast('No se detectó el nombre del asesor en el archivo.');
            return;
        }

        // Regla exacta COBRAND / 5W30 de app.py
        const filasCobrand = filasBase.filter(r => r['DESCRIPCION'].toUpperCase().includes('COBRAND'));
        let utilidadCobrand = 0;
        if (filasCobrand.length > 0) {
            const sumPrecio = filasCobrand.reduce((a, r) => a + r['PRECIO UNI.'], 0) / filasCobrand.length;
            const sumCosto = filasCobrand.reduce((a, r) => a + r['COSTO UNI.'], 0) / filasCobrand.length;
            utilidadCobrand = sumPrecio - sumCosto;
        }
        if (utilidadCobrand > 0) {
            filasBase.forEach(r => {
                if (r['DESCRIPCION'].toUpperCase().includes('5W30')) {
                    r['UTILIDAD'] = (r['PRECIO UNI.'] - r['COSTO UNI.'] - utilidadCobrand) * r['CANT./HRS.'];
                }
            });
        }

        state.asesorDetectado = String(primerAsesor).trim().toUpperCase();
        state.nombreArchivo = nombreArchivo;
        state.dfCrudo = filasBase;

        // Filtrar y agrupar para la tabla de auditoría
        const penSet = (state.penalizaciones || []).filter(Boolean);
        const filtradas = filasBase.filter(r => {
            if (penSet.length > 0 && penSet.some(p => r['NO.FACTURA'].endsWith(String(p)))) return false;
            if (r['CLASIFICACION'] !== 'MO DE REPARACION' && r['CLASIFICACION'] !== 'REFACCIONES') return false;
            if (PATRON_EXCLUSIONES.test(r['DESCRIPCION'])) return false;
            return true;
        });

        const grupos = new Map();
        filtradas.forEach(r => {
            const k = `${r['CLASIFICACION']}|||${r['DESCRIPCION']}`;
            if (!grupos.has(k)) {
                grupos.set(k, {
                    '✔ PAGAR': state.conceptosAutorizados.includes(r['DESCRIPCION']),
                    CLASIFICACION: r['CLASIFICACION'],
                    DESCRIPCION: r['DESCRIPCION'],
                    LINEAS: 0,
                    PIEZAS_LITROS: 0,
                    PRECIO_TOTAL: 0,
                    COSTO_TOTAL: 0,
                    UTILIDAD: 0,
                    COMISION_20: 0
                });
            }
            const g = grupos.get(k);
            g.LINEAS += 1;
            g.PIEZAS_LITROS += r['CANT./HRS.'];
            g.PRECIO_TOTAL += r['PRECIO TOTAL'];
            g.COSTO_TOTAL += r['COSTO TOTAL'];
            g.UTILIDAD += r['UTILIDAD'];
            g.COMISION_20 = g.UTILIDAD * 0.20;
        });

        state.dfProcesado = Array.from(grupos.values()).sort((a, b) => {
            const c = b.CLASIFICACION.localeCompare(a.CLASIFICACION);
            return c !== 0 ? c : a.DESCRIPCION.localeCompare(b.DESCRIPCION);
        });

        renderizarAuditoria();
        window.mostrarToast(`Archivo procesado: ${state.dfProcesado.length} conceptos detectados para ${state.asesorDetectado}.`);
    }
    // #endregion

    // #region 3. RENDERIZADO DE LAS 4 SUB-PESTAÑAS DE SÁBANA
    function renderizarHistorial() {
        const cont = document.getElementById('sab-historial-list');
        if (!cont) return;
        const entries = Object.entries(state.historialAuditorias || {});
        if (entries.length === 0) {
            cont.innerHTML = `<span style="font-size:0.82rem; color:var(--texto-secundario);">Sin registros guardados aún en la nube.</span>`;
            return;
        }

        cont.innerHTML = entries.map(([asesor, hist]) => `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding:10px 14px; background:var(--fondo-pagina); border:1px solid var(--borde-suave); border-radius:12px;">
                <div style="font-size:0.83rem;">
                    <strong>${esc(asesor)}</strong> · <em>${esc(hist?.archivo || 'Sin archivo')}</em>
                    <span style="color:var(--texto-secundario);">(${esc(hist?.fecha || '-')})</span> ·
                    <strong style="color:var(--color-ok);">${window.mxnFormat.format(num(hist?.total))}</strong>
                </div>
                <button type="button" class="btn-pildora" data-sab-recuperar="${esc(asesor)}">✏️ Editar</button>
            </div>
        `).join('');
    }

    function renderizarAuditoria() {
        const wrap = document.getElementById('sab-auditoria-wrap');
        if (!wrap) return;
        if (!state.dfProcesado || state.dfProcesado.length === 0) {
            wrap.classList.add('oculto');
            return;
        }
        wrap.classList.remove('oculto');

        const cfgAsesor = buscarConfigAsesor(state.asesorDetectado);
        const pagados = state.dfProcesado.filter(r => r['✔ PAGAR']);
        const tVenta = pagados.reduce((a, r) => a + num(r.PRECIO_TOTAL), 0);
        const tUtil = pagados.reduce((a, r) => a + num(r.UTILIDAD), 0);
        const tCom = pagados.reduce((a, r) => a + num(r.COMISION_20), 0);

        document.getElementById('sab-aud-asesor').innerText = cfgAsesor ? cfgAsesor.nombreCompleto : state.asesorDetectado;
        document.getElementById('sab-aud-archivo').innerText = cfgAsesor
            ? `${state.nombreArchivo}`
            : `⚠️ Asesor no registrado en Configuración (${state.nombreArchivo})`;
        document.getElementById('sab-aud-venta').innerText = window.mxnFormat.format(tVenta);
        document.getElementById('sab-aud-obj').innerText = `Objetivo: ${window.mxnFormat.format(cfgAsesor?.objetivo || 0)}`;
        document.getElementById('sab-aud-utilidad').innerText = window.mxnFormat.format(tUtil);
        document.getElementById('sab-aud-marcados').innerText = `${pagados.length} de ${state.dfProcesado.length} marcados`;
        document.getElementById('sab-aud-comision').innerText = window.mxnFormat.format(tCom);

        const q = (document.getElementById('sab-buscar-concepto')?.value || '').trim().toLowerCase();
        const tbody = document.getElementById('sab-tbody-conceptos');
        tbody.innerHTML = state.dfProcesado
            .map((r, idx) => ({ r, idx }))
            .filter(({ r }) => !q || r.DESCRIPCION.toLowerCase().includes(q) || r.CLASIFICACION.toLowerCase().includes(q))
            .map(({ r, idx }) => {
                const bg = r['✔ PAGAR'] ? 'background:#eaf2ff; font-weight:600;' : '';
                return `<tr style="${bg}">
                    <td><input type="checkbox" data-sab-chk="${idx}" ${r['✔ PAGAR'] ? 'checked' : ''} style="width:16px; height:16px; cursor:pointer;"></td>
                    <td style="font-size:0.74rem;">${esc(r.CLASIFICACION)}</td>
                    <td style="text-align:left;">${esc(r.DESCRIPCION)}</td>
                    <td>${r.LINEAS}</td>
                    <td>${Number(r.PIEZAS_LITROS || 0).toFixed(1)}</td>
                    <td>${window.mxnFormat.format(num(r.PRECIO_TOTAL))}</td>
                    <td>${window.mxnFormat.format(num(r.COSTO_TOTAL))}</td>
                    <td>${window.mxnFormat.format(num(r.UTILIDAD))}</td>
                    <td style="color:var(--color-ok); font-weight:700;">${window.mxnFormat.format(num(r.COMISION_20))}</td>
                </tr>`;
            }).join('');
    }

    function renderizarConfig() {
        // Asesores
        const tbAse = document.getElementById('sab-tbody-cfg-asesores');
        if (tbAse) {
            const rows = Object.entries(state.asesoresConfig || {});
            tbAse.innerHTML = rows.map(([clave, cfg]) => filaConfigAsesorHtml(clave, cfg?.nombre_completo || clave, num(cfg?.objetivo))).join('');
        }

        // KPIs Refacciones
        const tbKpi = document.getElementById('sab-tbody-cfg-kpis');
        if (tbKpi) {
            const rows = Object.entries(state.kpiConfig || {});
            tbKpi.innerHTML = rows.map(([conc, meta]) => filaConfigKpiHtml(conc, num(meta))).join('');
        }

        // Penalizaciones
        const penBox = document.getElementById('sab-lista-penalizaciones');
        if (penBox) {
            if (!state.penalizaciones.length) {
                penBox.innerHTML = `<span style="font-size:0.8rem; color:var(--texto-secundario);">Sin facturas penalizadas.</span>`;
            } else {
                penBox.innerHTML = state.penalizaciones.map(f => `
                    <span class="status-pill" style="background:#fcebeb; color:var(--color-error); border-color:#f5c2c0;">
                        ${esc(f)}
                        <button type="button" data-sab-del-pen="${esc(f)}" style="background:none; border:none; color:inherit; cursor:pointer; font-weight:700; padding:0 2px;">✕</button>
                    </span>
                `).join('');
            }
        }
    }

    function filaConfigAsesorHtml(clave = '', nombre = '', objetivo = 0) {
        return `<tr class="sab-cfg-asesor-row">
            <td><input type="text" class="admin-input sab-ase-clave" value="${esc(clave)}" placeholder="Ej. JARED" style="width:120px;"></td>
            <td style="text-align:left;"><input type="text" class="admin-input sab-ase-nombre" value="${esc(nombre)}" placeholder="Nombre completo" style="width:100%; min-width:200px;"></td>
            <td><input type="number" class="admin-input sab-ase-obj" value="${objetivo}" step="100" min="0" style="width:130px;"></td>
            <td><button type="button" class="btn-pildora sab-del-row" style="padding:3px 10px; color:var(--color-error);">✕</button></td>
        </tr>`;
    }

    function filaConfigKpiHtml(concepto = '', meta = 0) {
        return `<tr class="sab-cfg-kpi-row">
            <td style="text-align:left;"><input type="text" class="admin-input sab-kpi-conc" value="${esc(concepto)}" placeholder="Ej. 5W30" style="width:100%; min-width:220px;"></td>
            <td><input type="number" class="admin-input sab-kpi-meta" value="${meta}" step="1" min="0" style="width:120px;"></td>
            <td><button type="button" class="btn-pildora sab-del-row" style="padding:3px 10px; color:var(--color-error);">✕</button></td>
        </tr>`;
    }

    function renderizarCaratula() {
        const cont = document.getElementById('sab-caratula-preview');
        if (!cont) return;
        const entries = Object.values(state.datosCaratula || {});
        if (entries.length === 0) {
            cont.innerHTML = `<div style="padding:20px; text-align:center; color:var(--texto-secundario);">No hay datos cargados en la nube para la carátula.</div>`;
            return;
        }

        let tObj = 0, tVen = 0, tUtil = 0, tCom = 0;
        const filasHtml = entries.map((d, idx) => {
            const obj = num(d.objetivo), ven = num(d.venta), util = num(d.utilidad), com = num(d.comision);
            tObj += obj; tVen += ven; tUtil += util; tCom += com;
            const cump = obj > 0 ? (ven / obj) * 100 : 0;
            const colCump = cump >= 90 ? 'var(--color-ok)' : 'var(--color-error)';
            return `<tr>
                <td>${idx + 1}</td>
                <td>ASESOR DE SERVICIO</td>
                <td style="text-align:left; font-weight:700;">${esc(d.nombre_completo || '')}</td>
                <td>${window.mxnFormat.format(obj)}</td>
                <td>${window.mxnFormat.format(ven)}</td>
                <td>${window.mxnFormat.format(util)}</td>
                <td style="color:${colCump}; font-weight:700;">${cump.toFixed(2)}%</td>
                <td style="font-weight:700; color:var(--color-ok);">${window.mxnFormat.format(com)}</td>
            </tr>`;
        }).join('');

        const tCump = tObj > 0 ? (tVen / tObj) * 100 : 0;
        cont.innerHTML = `<table>
            <thead>
                <tr>
                    <th>No.</th><th>Puesto</th><th style="text-align:left;">Empleado</th>
                    <th>Objetivo</th><th>Venta</th><th>Utilidad</th><th>% Cump.</th><th>Comisión 20%</th>
                </tr>
            </thead>
            <tbody>
                ${filasHtml}
                <tr class="row-total">
                    <td colspan="3" style="text-align:right;">TOTAL ASESORES DE VENTAS</td>
                    <td>${window.mxnFormat.format(tObj)}</td>
                    <td>${window.mxnFormat.format(tVen)}</td>
                    <td>${window.mxnFormat.format(tUtil)}</td>
                    <td>${tCump.toFixed(2)}%</td>
                    <td>${window.mxnFormat.format(tCom)}</td>
                </tr>
            </tbody>
        </table>`;
    }

    function renderizarQaYEficiencia() {
        // 1. Tabla Eficiencia del Asesor (exacta a Tab 4 de app.py)
        const contEf = document.getElementById('sab-eficiencia-container');
        const asesores = Array.from(new Set([
            ...Object.keys(state.serviciosData || {}),
            ...Object.keys(state.kpiData || {})
        ]));

        if (contEf) {
            if (asesores.length === 0) {
                contEf.innerHTML = `<div style="padding:18px; color:var(--texto-secundario);">Procesa un Excel y presiona Memorizar para ver la eficiencia.</div>`;
            } else {
                const cols = asesores.map(a => a.split(/\s+/)[0] || a);
                const rWurth = [], rPromAc = [], rOrdAc = [], rEfiAc = [];
                let sumServ = 0, sumKits = 0, sum5wQty = 0, sum5wLines = 0;

                asesores.forEach(ase => {
                    const totServ = Object.values(state.serviciosData[ase] || {}).reduce((s, v) => s + num(v), 0);
                    const kData = state.kpiData[ase] || {};
                    const kLin = state.kpiLineasData[ase] || {};
                    let kitsQty = 0, acQty = 0, acLines = 0;
                    Object.entries(kData).forEach(([c, v]) => {
                        const u = String(c).toUpperCase();
                        if (u.startsWith('KIT')) kitsQty += num(v);
                        if (u.includes('5W30')) acQty += num(v);
                    });
                    Object.entries(kLin).forEach(([c, v]) => {
                        if (String(c).toUpperCase().includes('5W30')) acLines += num(v);
                    });

                    sumServ += totServ; sumKits += kitsQty; sum5wQty += acQty; sum5wLines += acLines;
                    rWurth.push(totServ > 0 ? `${Math.round((kitsQty / totServ) * 100)}%` : '0%');
                    rPromAc.push(totServ > 0 ? (acQty / totServ).toFixed(2) : '0.00');
                    rOrdAc.push(String(Math.round(acLines)));
                    rEfiAc.push(totServ > 0 ? `${Math.round((acLines / totServ) * 100)}%` : '0%');
                });

                const pWurth = sumServ > 0 ? `${Math.round((sumKits / sumServ) * 100)}%` : '0%';
                const pPromAc = sumServ > 0 ? (sum5wQty / sumServ).toFixed(2) : '0.00';
                const pEfiAc = sumServ > 0 ? `${Math.round((sum5wLines / sumServ) * 100)}%` : '0%';

                contEf.innerHTML = `<table>
                    <thead><tr><th style="text-align:left;">Indicador</th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}<th>Promedio</th></tr></thead>
                    <tbody>
                        <tr><td style="text-align:left; font-weight:700;">WURTH</td>${rWurth.map(v => `<td>${v}</td>`).join('')}<td style="font-weight:700;">${pWurth}</td></tr>
                        <tr><td style="text-align:left; font-weight:700;">PROMEDIO DE ACEITE SINTÉTICO</td>${rPromAc.map(v => `<td>${v}</td>`).join('')}<td style="font-weight:700;">${pPromAc}</td></tr>
                        <tr style="background:#fdf2e9;"><td style="text-align:left; font-weight:700;">ÓRDENES CON ACEITE SINTÉTICO</td>${rOrdAc.map(v => `<td>${v}</td>`).join('')}<td style="font-weight:700;">${Math.round(sum5wLines)}</td></tr>
                        <tr><td style="text-align:left; font-weight:700;">EFICIENCIA PAQUETE ORO</td>${rEfiAc.map(v => `<td>${v}</td>`).join('')}<td style="font-weight:700; color:var(--color-ok);">${pEfiAc}</td></tr>
                    </tbody>
                </table>`;
            }
        }

        // 2. Selector QA
        const selQa = document.getElementById('sab-qa-asesor');
        if (selQa) {
            const prev = selQa.value;
            selQa.innerHTML = `<option value="">Selecciona asesor...</option>` +
                asesores.map(a => `<option value="${esc(a)}" ${a === prev ? 'selected' : ''}>${esc(a)}</option>`).join('');
            if (selQa.value) cargarQaAsesor(selQa.value);
        }
    }

    async function cargarQaAsesor(asesor) {
        const cont = document.getElementById('sab-qa-container');
        if (!cont) return;
        if (!asesor) {
            cont.innerHTML = `<div style="padding:18px; color:var(--texto-secundario);">Selecciona un asesor para auditar sus servicios de mantenimiento.</div>`;
            return;
        }
        cont.innerHTML = `<div style="padding:18px; color:var(--texto-secundario);">Consultando respaldo de ${esc(asesor)}...</div>`;
        const snap = await cargarDoc(`snap_crudo_${asesor}`, []);
        if (!Array.isArray(snap) || snap.length === 0) {
            cont.innerHTML = `<div style="padding:18px; color:var(--texto-secundario);">No hay foto de respaldo guardada para ${esc(asesor)}.</div>`;
            return;
        }
        const mto = snap.filter(r => String(r?.CLASIFICACION || '').toUpperCase().includes('MANTENIMIENTO'));
        if (mto.length === 0) {
            cont.innerHTML = `<div style="padding:18px; color:var(--texto-secundario);">No se encontraron filas de MANTENIMIENTO.</div>`;
            return;
        }
        cont.innerHTML = `<table>
            <thead><tr><th>No. Factura</th><th>Clasificación</th><th style="text-align:left;">Descripción</th><th>Categoría Asignada</th></tr></thead>
            <tbody>
                ${mto.map(r => {
                    const desc = String(r.DESCRIPCION || '');
                    const match = desc.match(/(\d{2,3})[,\.\s]*000/);
                    let bucket = 'No detectado';
                    if (match) {
                        const n = parseInt(match[1], 10);
                        if (n >= 100) bucket = '100 o más';
                        else if ([10, 20, 30, 40, 50, 60, 70, 80, 90].includes(n)) bucket = String(n);
                        else bucket = `Ignorado (${n}K)`;
                    }
                    return `<tr>
                        <td><strong>${esc(r['NO.FACTURA'] || '')}</strong></td>
                        <td>${esc(r.CLASIFICACION || '')}</td>
                        <td style="text-align:left;">${esc(desc)}</td>
                        <td style="font-weight:700;">${esc(bucket)}</td>
                    </tr>`;
                }).join('')}
            </tbody>
        </table>`;
    }
    // #endregion

    // #region 4. ACCIONES (MEMORIZAR, CARÁTULA, EXCEL DEPURADO Y PDF)
    async function accionMemorizar() {
        if (!state.dfProcesado.length || !state.dfCrudo.length) return;
        const btn = document.getElementById('sab-btn-memorizar');
        btn.disabled = true;
        try {
            const marcados = state.dfProcesado.filter(r => r['✔ PAGAR']).map(r => r.DESCRIPCION);
            const desmarcados = new Set(state.dfProcesado.filter(r => !r['✔ PAGAR']).map(r => r.DESCRIPCION));
            const mem = new Set(state.conceptosAutorizados);
            marcados.forEach(c => mem.add(c));
            desmarcados.forEach(c => mem.delete(c));
            state.conceptosAutorizados = Array.from(mem);
            await guardarDoc('conceptos_autorizados', state.conceptosAutorizados);

            const cfgAsesor = buscarConfigAsesor(state.asesorDetectado);
            const nombreKpi = cfgAsesor ? cfgAsesor.nombreCompleto : state.asesorDetectado;

            // KPIs Refacciones (obligando CLASIFICACION === 'REFACCIONES')
            if (Object.keys(state.kpiConfig).length > 0) {
                const kpiRes = {}, kpiLin = {};
                Object.keys(state.kpiConfig).forEach(concepto => {
                    const cUp = concepto.toUpperCase();
                    const filas = state.dfCrudo.filter(r =>
                        String(r.DESCRIPCION || '').toUpperCase().includes(cUp) &&
                        String(r.CLASIFICACION || '').toUpperCase() === 'REFACCIONES'
                    );
                    kpiRes[concepto] = filas.reduce((a, r) => a + num(r['CANT./HRS.']), 0);
                    kpiLin[concepto] = filas.length;
                });
                state.kpiData[nombreKpi] = kpiRes;
                state.kpiLineasData[nombreKpi] = kpiLin;
                await guardarDoc('kpi_data', state.kpiData);
                await guardarDoc('kpi_lineas_data', state.kpiLineasData);
            }

            // Servicios de mantenimiento
            const servRes = {};
            CATEGORIAS_KM.forEach(c => servRes[c] = 0);
            const dfMto = state.dfCrudo.filter(r => String(r.CLASIFICACION || '').toUpperCase().includes('MANTENIMIENTO'));
            let extraidos = 0;
            dfMto.forEach(r => {
                const m = String(r.DESCRIPCION || '').match(/(\d{2,3})[,\.\s]*000/);
                if (!m) return;
                const n = parseInt(m[1], 10);
                if (isNaN(n)) return;
                extraidos++;
                if (n >= 100) servRes['100 o más']++;
                else if ([10, 20, 30, 40, 50, 60, 70, 80, 90].includes(n)) servRes[String(n)]++;
            });
            state.serviciosData[nombreKpi] = servRes;
            await guardarDoc('servicios_data', state.serviciosData);

            state.serviciosFacturasDetalle[nombreKpi] = extraerDetalleFacturasMantenimiento(state.dfCrudo, nombreKpi);
            await guardarDoc('servicios_facturas_detalle', state.serviciosFacturasDetalle);

            // Acumular costos MO por factura para Destajo de Técnicos
            const nuevosMo = extraerCostosMoFacturas(state.dfCrudo, nombreKpi);
            if (Object.keys(nuevosMo).length > 0) {
                Object.assign(state.costosMoFacturas, nuevosMo);
                await guardarDoc('costos_mo_facturas', state.costosMoFacturas);
            }

            window.mostrarToast(`Memorizado: ${extraidos} servicios, KPIs y costos MO guardados en la nube.`);
        } catch (err) {
            console.error(err);
            window.mostrarToast('Error al memorizar en Firestore: ' + err.message);
        } finally {
            btn.disabled = false;
        }
    }

    async function accionGuardarCaratula() {
        const cfgAsesor = buscarConfigAsesor(state.asesorDetectado);
        if (!cfgAsesor) {
            window.mostrarToast('Registra primero a este asesor en la pestaña Configuración.');
            return;
        }
        const btn = document.getElementById('sab-btn-caratula');
        btn.disabled = true;
        try {
            const pagados = state.dfProcesado.filter(r => r['✔ PAGAR']);
            const tVenta = pagados.reduce((a, r) => a + num(r.PRECIO_TOTAL), 0);
            const tUtil = pagados.reduce((a, r) => a + num(r.UTILIDAD), 0);
            const tCom = pagados.reduce((a, r) => a + num(r.COMISION_20), 0);

            const nombre = cfgAsesor.nombreCompleto;
            state.datosCaratula[nombre] = {
                nombre_completo: nombre,
                objetivo: cfgAsesor.objetivo,
                venta: tVenta,
                utilidad: tUtil,
                comision: tCom
            };
            await guardarDoc('datos_caratula', state.datosCaratula);

            const fechaStr = new Date().toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            state.historialAuditorias[nombre] = { archivo: state.nombreArchivo, fecha: fechaStr, total: tCom };
            await guardarDoc('historial_auditorias', state.historialAuditorias);

            await guardarDoc(`snap_proc_${nombre}`, state.dfProcesado);
            const crudoCompacto = state.dfCrudo.map(r => ({
                ASESOR: r['ASESOR'] || '',
                'NO.FACTURA': r['NO.FACTURA'] || '',
                CLASIFICACION: r['CLASIFICACION'] || '',
                DESCRIPCION: r['DESCRIPCION'] || '',
                'CANT./HRS.': num(r['CANT./HRS.']),
                'COSTO UNI.': num(r['COSTO UNI.']),
                'PRECIO UNI.': num(r['PRECIO UNI.']),
                'COSTO TOTAL': num(r['COSTO TOTAL']),
                'PRECIO TOTAL': num(r['PRECIO TOTAL']),
                UTILIDAD: num(r['UTILIDAD'])
            }));
            await guardarDoc(`snap_crudo_${nombre}`, crudoCompacto);

            state.serviciosFacturasDetalle[nombre] = extraerDetalleFacturasMantenimiento(state.dfCrudo, nombre);
            await guardarDoc('servicios_facturas_detalle', state.serviciosFacturasDetalle);

            const nuevosMo = extraerCostosMoFacturas(state.dfCrudo, nombre);
            if (Object.keys(nuevosMo).length > 0) {
                Object.assign(state.costosMoFacturas, nuevosMo);
                await guardarDoc('costos_mo_facturas', state.costosMoFacturas);
            }

            window.mostrarToast(`Carátula y respaldo de ${nombre} guardados en la nube.`);
        } catch (err) {
            console.error(err);
            window.mostrarToast('Error guardando carátula: ' + err.message);
        } finally {
            btn.disabled = false;
        }
    }

    function accionDescargarDepurado() {
        if (!state.dfCrudo.length || typeof XLSX === 'undefined') return;
        const aprobados = new Set(state.dfProcesado.filter(r => r['✔ PAGAR']).map(r => r.DESCRIPCION));
        const pen = (state.penalizaciones || []).filter(Boolean);

        const pagado = [], noPagado = [];
        state.dfCrudo.forEach(r => {
            const fac = String(r['NO.FACTURA'] || '');
            const esPagado =
                !(pen.length > 0 && pen.some(p => fac.endsWith(String(p)))) &&
                (r.CLASIFICACION === 'MO DE REPARACION' || r.CLASIFICACION === 'REFACCIONES') &&
                !PATRON_EXCLUSIONES.test(r.DESCRIPCION || '') &&
                aprobados.has(r.DESCRIPCION);
            if (esPagado) pagado.push(r);
            else noPagado.push(r);
        });

        const sortFac = (a, b) => String(a['NO.FACTURA'] || '').localeCompare(String(b['NO.FACTURA'] || ''));
        pagado.sort(sortFac);
        noPagado.sort(sortFac);

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pagado), 'Pagado');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(noPagado), 'No Pagado');

        const cfg = buscarConfigAsesor(state.asesorDetectado);
        const d = new Date();
        const ddmm = `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`;
        const fileName = cfg ? `Reporte_${cfg.nombreCompleto}_${ddmm}.xlsx` : `Reporte_Depurado_${ddmm}.xlsx`;
        XLSX.writeFile(wb, fileName);
        window.mostrarToast('Excel depurado descargado (Pagado / No Pagado).');
    }

    function accionDescargarPdf() {
        const entries = Object.values(state.datosCaratula || {});
        if (!entries.length) return window.mostrarToast('No hay datos en la carátula para generar PDF.');
        if (!window.jspdf?.jsPDF) return window.mostrarToast('Librería PDF cargando, intenta en un segundo.');

        const mes = document.getElementById('sab-pdf-mes')?.value || 'Mes';
        const anio = document.getElementById('sab-pdf-anio')?.value || String(new Date().getFullYear());
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' });

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(14);
        pdf.text('CRUFER 2000 S. DE R.L. DE C.V.', 148.5, 16, { align: 'center' });
        pdf.text('COMISIONES VALORES AGREGADOS', 148.5, 24, { align: 'center' });
        pdf.text(`MES DE ${mes.toUpperCase()} ${anio}`, 148.5, 32, { align: 'center' });

        const headers = ['No.', 'PUESTO', 'EMPLEADO', 'OBJETIVO', 'VENTA', 'UTILIDAD', '% CUMP.', 'COMISION 20%'];
        const widths = [12, 42, 74, 30, 30, 30, 26, 33];
        const startX = 10;
        let y = 44;
        const rowH = 10;

        const drawRow = (vals, isBold = false, cumpColor = null) => {
            let x = startX;
            pdf.setFont('helvetica', isBold ? 'bold' : 'normal');
            pdf.setFontSize(9);
            vals.forEach((txt, idx) => {
                pdf.rect(x, y, widths[idx], rowH);
                if (idx === 6 && cumpColor) pdf.setTextColor(...cumpColor);
                else pdf.setTextColor(0, 0, 0);
                pdf.text(String(txt), x + widths[idx] / 2, y + 6.5, { align: 'center', maxWidth: widths[idx] - 2 });
                x += widths[idx];
            });
            pdf.setTextColor(0, 0, 0);
            y += rowH;
        };

        drawRow(headers, true);

        let tObj = 0, tVen = 0, tUtil = 0, tCom = 0;
        entries.forEach((d, idx) => {
            const obj = num(d.objetivo), ven = num(d.venta), util = num(d.utilidad), com = num(d.comision);
            tObj += obj; tVen += ven; tUtil += util; tCom += com;
            const cump = obj > 0 ? (ven / obj) * 100 : 0;
            drawRow([
                idx + 1,
                'ASESOR DE SERVICIO',
                d.nombre_completo || 'DESCONOCIDO',
                window.mxnFormat.format(obj),
                window.mxnFormat.format(ven),
                window.mxnFormat.format(util),
                `${cump.toFixed(2)}%`,
                window.mxnFormat.format(com)
            ], false, cump >= 90 ? [0, 128, 0] : [220, 0, 0]);
        });

        const tCump = tObj > 0 ? (tVen / tObj) * 100 : 0;
        drawRow([
            '', '', 'TOTAL ASESORES DE VENTAS',
            window.mxnFormat.format(tObj),
            window.mxnFormat.format(tVen),
            window.mxnFormat.format(tUtil),
            `${tCump.toFixed(2)}%`,
            window.mxnFormat.format(tCom)
        ], true);

        // Bloque de firmas (idéntico a app.py; si hay muchos asesores, salta de página para no encimar)
        let yFirma = y + 18;
        if (yFirma > 128) {
            pdf.addPage();
            yFirma = 24;
        }
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);

        pdf.text('ELABORO', 60, yFirma, { align: 'center' });
        pdf.text('___________________________________', 60, yFirma + 22, { align: 'center' });
        pdf.text('ADMINISTRADOR DE POSTVENTA', 60, yFirma + 27, { align: 'center' });
        pdf.text('___________________________________', 60, yFirma + 50, { align: 'center' });
        pdf.text('GERENTE POST VENTA', 60, yFirma + 55, { align: 'center' });

        pdf.text('VALIDA Y AUTORIZA', 205, yFirma, { align: 'center' });
        pdf.text('___________________________________', 205, yFirma + 22, { align: 'center' });
        pdf.text('LIC. FREDDY ALBERTO REYES GONZALEZ', 205, yFirma + 27, { align: 'center' });
        pdf.text('GERENTE DE COMPRAS E INVENTARIOS', 205, yFirma + 32, { align: 'center' });

        pdf.text('AUTORIZA', 205, yFirma + 44, { align: 'center' });
        pdf.text('___________________________________', 205, yFirma + 66, { align: 'center' });
        pdf.text('LIC. SERGIO CRUCES FERNANDEZ', 205, yFirma + 71, { align: 'center' });
        pdf.text('DIRECTOR COMERCIAL', 205, yFirma + 76, { align: 'center' });

        pdf.save(`Comisiones_${mes}_${anio}.pdf`);
        window.mostrarToast(`Carátula PDF (${mes} ${anio}) descargada.`);
    }
    // #endregion

    // #region 5. SINCRONIZACIÓN FIRESTORE Y EVENTOS
    function cambiarSubTab(tab) {
        state.subTab = tab;
        document.querySelectorAll('[data-sab-tab]').forEach(b => b.classList.toggle('pildora-activa', b.dataset.sabTab === tab));
        ['resumen', 'analisis', 'config', 'caratula', 'qa'].forEach(id => {
            document.getElementById(`sab-panel-${id}`)?.classList.toggle('oculto', id !== tab);
        });
        if (tab === 'config') renderizarConfig();
        if (tab === 'caratula') renderizarCaratula();
        if (tab === 'qa') renderizarQaYEficiencia();
    }

    document.addEventListener('DOMContentLoaded', () => {
        const hoy = new Date();
        const selMesPdf = document.getElementById('sab-pdf-mes');
        const inpAnioPdf = document.getElementById('sab-pdf-anio');
        if (selMesPdf) selMesPdf.selectedIndex = hoy.getMonth();
        if (inpAnioPdf) inpAnioPdf.value = hoy.getFullYear();

        // Sub-tabs
        document.getElementById('sabana-subtabs')?.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-sab-tab]');
            if (btn) cambiarSubTab(btn.dataset.sabTab);
        });

        // Subir Excel de asesor
        document.getElementById('sab-excel-input')?.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
                    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
                    procesarFilasExcelSabana(aoa, file.name);
                } catch (err) {
                    console.error('Error leyendo Excel sábana:', err);
                    window.mostrarToast('Error al leer el Excel: ' + err.message);
                }
            };
            reader.readAsArrayBuffer(file);
            e.target.value = '';
        });

        // Recuperar snapshot desde historial
        document.getElementById('sab-historial-list')?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-sab-recuperar]');
            if (!btn) return;
            const asesor = btn.dataset.sabRecuperar;
            btn.disabled = true;
            btn.innerText = 'Cargando...';
            try {
                const snapProc = await cargarDoc(`snap_proc_${asesor}`, []);
                const snapCrudo = await cargarDoc(`snap_crudo_${asesor}`, []);
                if (!Array.isArray(snapProc) || !snapProc.length || !Array.isArray(snapCrudo) || !snapCrudo.length) {
                    window.mostrarToast('No se encontraron respaldos en la nube para este asesor.');
                    return;
                }
                state.dfProcesado = snapProc.map(r => {
                    const util = num(r.UTILIDAD);
                    return {
                        '✔ PAGAR': state.conceptosAutorizados.includes(r.DESCRIPCION),
                        CLASIFICACION: String(r.CLASIFICACION || ''),
                        DESCRIPCION: String(r.DESCRIPCION || ''),
                        LINEAS: num(r.LINEAS),
                        PIEZAS_LITROS: num(r.PIEZAS_LITROS),
                        PRECIO_TOTAL: num(r.PRECIO_TOTAL),
                        COSTO_TOTAL: num(r.COSTO_TOTAL),
                        UTILIDAD: util,
                        COMISION_20: r.COMISION_20 !== undefined ? num(r.COMISION_20) : util * 0.20
                    };
                });
                state.dfCrudo = snapCrudo;
                state.asesorDetectado = asesor;
                state.nombreArchivo = state.historialAuditorias[asesor]?.archivo || 'Respaldo nube';
                renderizarAuditoria();
                window.mostrarToast(`Respaldo de ${asesor} cargado para edición.`);
            } finally {
                btn.disabled = false;
                btn.innerText = '✏️ Editar';
            }
        });

        // Checkboxes y acciones de auditoría
        document.getElementById('sab-tbody-conceptos')?.addEventListener('change', (e) => {
            const chk = e.target.closest('[data-sab-chk]');
            if (!chk) return;
            const idx = parseInt(chk.dataset.sabChk, 10);
            if (!isNaN(idx) && state.dfProcesado[idx]) {
                state.dfProcesado[idx]['✔ PAGAR'] = chk.checked;
                renderizarAuditoria();
            }
        });

        document.getElementById('sab-buscar-concepto')?.addEventListener('input', renderizarAuditoria);
        document.getElementById('sab-btn-marcar-todos')?.addEventListener('click', () => {
            state.dfProcesado.forEach(r => r['✔ PAGAR'] = true);
            renderizarAuditoria();
        });
        document.getElementById('sab-btn-desmarcar-todos')?.addEventListener('click', () => {
            state.dfProcesado.forEach(r => r['✔ PAGAR'] = false);
            renderizarAuditoria();
        });
        document.getElementById('sab-btn-memorizar')?.addEventListener('click', accionMemorizar);
        document.getElementById('sab-btn-caratula')?.addEventListener('click', accionGuardarCaratula);
        document.getElementById('sab-btn-depurado')?.addEventListener('click', accionDescargarDepurado);

        // Configuración: agregar/quitar filas y guardar
        document.getElementById('sab-btn-add-asesor')?.addEventListener('click', () => {
            document.getElementById('sab-tbody-cfg-asesores')?.insertAdjacentHTML('beforeend', filaConfigAsesorHtml());
        });
        document.getElementById('sab-btn-add-kpi')?.addEventListener('click', () => {
            document.getElementById('sab-tbody-cfg-kpis')?.insertAdjacentHTML('beforeend', filaConfigKpiHtml());
        });
        document.getElementById('sab-panel-config')?.addEventListener('click', async (e) => {
            if (e.target.closest('.sab-del-row')) {
                e.target.closest('tr')?.remove();
                return;
            }
            const delPen = e.target.closest('[data-sab-del-pen]');
            if (delPen) {
                const f = delPen.dataset.sabDelPen;
                state.penalizaciones = state.penalizaciones.filter(x => x !== f);
                await guardarDoc('penalizaciones', state.penalizaciones);
                renderizarConfig();
                window.mostrarToast(`Penalización ${f} eliminada.`);
            }
        });

        document.getElementById('sab-btn-save-asesores')?.addEventListener('click', async () => {
            const nuevo = {};
            let actCar = false;
            document.querySelectorAll('.sab-cfg-asesor-row').forEach(tr => {
                const clave = tr.querySelector('.sab-ase-clave')?.value.trim().toUpperCase();
                if (!clave) return;
                const nombre = tr.querySelector('.sab-ase-nombre')?.value.trim().toUpperCase() || clave;
                const obj = num(tr.querySelector('.sab-ase-obj')?.value);
                nuevo[clave] = { nombre_completo: nombre, objetivo: obj };
                if (state.datosCaratula[nombre] && state.datosCaratula[nombre].objetivo !== obj) {
                    state.datosCaratula[nombre].objetivo = obj;
                    actCar = true;
                }
            });
            await guardarDoc('asesores_config', nuevo);
            if (actCar) await guardarDoc('datos_caratula', state.datosCaratula);
            window.mostrarToast('Catálogo de asesores actualizado.');
        });

        document.getElementById('sab-btn-save-kpis')?.addEventListener('click', async () => {
            const nuevo = {};
            document.querySelectorAll('.sab-cfg-kpi-row').forEach(tr => {
                const conc = tr.querySelector('.sab-kpi-conc')?.value.trim().toUpperCase();
                if (!conc) return;
                nuevo[conc] = num(tr.querySelector('.sab-kpi-meta')?.value);
            });
            await guardarDoc('kpi_config', nuevo);
            window.mostrarToast('Configuración de KPIs guardada.');
        });

        document.getElementById('sab-btn-add-penalizacion')?.addEventListener('click', async () => {
            const inp = document.getElementById('sab-input-penalizacion');
            const val = (inp?.value || '').trim().toUpperCase();
            if (!val) return;
            if (!state.penalizaciones.includes(val)) {
                state.penalizaciones.push(val);
                await guardarDoc('penalizaciones', state.penalizaciones);
                renderizarConfig();
                window.mostrarToast(`Factura ${val} penalizada.`);
            }
            if (inp) inp.value = '';
        });

        // Carátula PDF y vaciar
        document.getElementById('sab-btn-descargar-pdf')?.addEventListener('click', accionDescargarPdf);
        document.getElementById('sab-btn-vaciar-caratula')?.addEventListener('click', async () => {
            if (!confirm('¿Vaciar la carátula mensual y el historial de auditorías en la nube?')) return;
            await guardarDoc('datos_caratula', {});
            await guardarDoc('historial_auditorias', {});
            window.mostrarToast('Carátula mensual vaciada.');
        });

        // QA y Reiniciar KPIs
        document.getElementById('sab-qa-asesor')?.addEventListener('change', (e) => cargarQaAsesor(e.target.value));
        document.getElementById('sab-btn-reiniciar-kpis')?.addEventListener('click', async () => {
            if (!confirm('¿Reiniciar KPIs mensuales, Wurth y Servicios a cero? (No borra el histórico de costos MO de técnicos).')) return;
            await guardarDoc('kpi_data', {});
            await guardarDoc('kpi_lineas_data', {});
            await guardarDoc('servicios_data', {});
            window.mostrarToast('KPIs mensuales reiniciados.');
        });

        // Escucha en tiempo real de Firestore comisiones_app
        if (window.dbFirestore) {
            window.dbFirestore.collection('comisiones_app').onSnapshot((snapshot) => {
                snapshot.forEach(doc => {
                    const d = doc.data()?.datos;
                    switch (doc.id) {
                        case 'penalizaciones':
                            state.penalizaciones = Array.isArray(d) ? d : [];
                            break;
                        case 'conceptos_autorizados':
                            state.conceptosAutorizados = Array.isArray(d) ? d : [];
                            break;
                        case 'asesores_config':
                            state.asesoresConfig = d && typeof d === 'object' ? d : {};
                            break;
                        case 'historial_auditorias':
                            state.historialAuditorias = d && typeof d === 'object' ? d : {};
                            break;
                        case 'datos_caratula':
                            state.datosCaratula = d && typeof d === 'object' ? d : {};
                            break;
                        case 'kpi_config':
                            state.kpiConfig = d && typeof d === 'object' ? d : {};
                            break;
                        case 'kpi_data':
                            state.kpiData = d && typeof d === 'object' ? d : {};
                            break;
                        case 'kpi_lineas_data':
                            state.kpiLineasData = d && typeof d === 'object' ? d : {};
                            break;
                        case 'servicios_data':
                            state.serviciosData = d && typeof d === 'object' ? d : {};
                            break;
                        case 'servicios_facturas_detalle':
                            state.serviciosFacturasDetalle = d && typeof d === 'object' ? d : {};
                            break;
                        case 'costos_mo_facturas':
                            state.costosMoFacturas = d && typeof d === 'object' ? d : {};
                            break;
                    }
                });

                renderizarHistorial();
                if (state.subTab === 'config') renderizarConfig();
                if (state.subTab === 'caratula') renderizarCaratula();
                if (state.subTab === 'qa') renderizarQaYEficiencia();
            }, (err) => console.error('Error sincronizando comisiones_app:', err));
        }
    });
    // #endregion
})();
