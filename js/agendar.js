/**
 * Pet Land — Script Oficial de Agendamiento de Horas Médicas
 * Rediseño interactivo de 5 pasos con soporte dual:
 * 1. Tutores autenticados con mascotas registradas
 * 2. Pacientes e invitados sin sesión previa
 */

'use strict';

// ── PROTECCIÓN ANTI-CSRF CENTRALIZADA (INTERCEPTOR FETCH CON AUTO-RETRY CONTROLADO) ──
(function() {
    let csrfTokenCache = '';
    async function getCSRFTokenFront(forceRefresh = false) {
        if (!forceRefresh && csrfTokenCache) return csrfTokenCache;
        try {
            const res = await window._originalFetch('backend/auth/csrf.php', { credentials: 'same-origin' });
            const data = await res.json();
            if (data && data.success && data.csrf_token) {
                csrfTokenCache = data.csrf_token;
            }
        } catch (e) {}
        return csrfTokenCache;
    }

    if (!window._originalFetch) {
        window._originalFetch = window.fetch;
        window.fetch = async function(resource, init = {}) {
            const method = (init.method || 'GET').toUpperCase();
            if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
                const token = await getCSRFTokenFront();
                if (token) {
                    if (!init.headers) {
                        init.headers = {};
                    }
                    if (init.headers instanceof Headers) {
                        init.headers.set('X-CSRF-Token', token);
                    } else if (Array.isArray(init.headers)) {
                        init.headers.push(['X-CSRF-Token', token]);
                    } else {
                        init.headers['X-CSRF-Token'] = token;
                    }
                }
            }

            const response = await window._originalFetch(resource, init);

            // Reintento único y seguro si el backend devuelve un error 403 ELEGIBLE como anti-CSRF
            if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method) && response.status === 403 && !init._csrfRetried) {
                try {
                    const clonedRes = response.clone();
                    const jsonRes = await clonedRes.json().catch(() => null);
                    if (jsonRes && jsonRes.message && (jsonRes.message.includes('anti-CSRF') || jsonRes.message.includes('CSRF'))) {
                        csrfTokenCache = '';
                        const newToken = await getCSRFTokenFront(true);
                        if (newToken) {
                            init._csrfRetried = true;
                            if (init.headers instanceof Headers) {
                                init.headers.set('X-CSRF-Token', newToken);
                            } else if (Array.isArray(init.headers)) {
                                const idx = init.headers.findIndex(h => h[0].toLowerCase() === 'x-csrf-token');
                                if (idx >= 0) init.headers[idx][1] = newToken;
                                else init.headers.push(['X-CSRF-Token', newToken]);
                            } else {
                                init.headers['X-CSRF-Token'] = newToken;
                            }
                            return window._originalFetch(resource, init);
                        }
                    }
                } catch (e) {}
            }

            return response;
        };
    }
})();

document.addEventListener('DOMContentLoaded', async () => {
    // ── Referencias DOM Principales ─────────────────────────────────────────
    const form = document.getElementById('form-agendar');
    const btnSolicitarHora = document.getElementById('btn-solicitar-hora');

    // Selectores / Inputs originales (mantenidos para compatibilidad y sync)
    const selectMascota = document.getElementById('mascota-registrada');
    const sinMascotasAlerta = document.getElementById('sin-mascotas-alerta');
    const selectServicio = document.getElementById('atencion-servicio');
    const selectProfesional = document.getElementById('atencion-profesional');
    const inputFecha = document.getElementById('atencion-fecha');
    const selectHora = document.getElementById('atencion-hora');
    const inputMotivo = document.getElementById('atencion-motivo');
    const inputObservaciones = document.getElementById('atencion-observaciones');

    const inputNombre = document.getElementById('tutor-nombre');
    const inputApellido = document.getElementById('tutor-apellido');
    const inputRut = document.getElementById('tutor-rut');
    const inputTelefono = document.getElementById('tutor-telefono');
    const inputCorreo = document.getElementById('tutor-correo');

    // Contenedores dinámicos de tarjetas
    const mascotasContainer = document.getElementById('mascotas-cards-container');
    const serviciosContainer = document.getElementById('servicios-cards-container');
    const profesionalesContainer = document.getElementById('profesionales-cards-container');
    const timeSlotsContainer = document.getElementById('time-slots-container');

    // Resumen en tiempo real
    const summaryValTutor = document.getElementById('summary-val-tutor');
    const summaryValMascota = document.getElementById('summary-val-mascota');
    const summaryValServicio = document.getElementById('summary-val-servicio');
    const summaryValProfesional = document.getElementById('summary-val-profesional');
    const summaryProfSpecialty = document.getElementById('summary-prof-specialty');
    const summaryProfThumbWrap = document.getElementById('summary-prof-thumb-wrap');
    const summaryValFecha = document.getElementById('summary-val-fecha');
    const summaryValHora = document.getElementById('summary-val-hora');
    const summaryValTotal = document.getElementById('summary-val-total');

    // Stepper y Navegación
    const stepperItems = document.querySelectorAll('.stepper-item');
    const stepperConnectors = document.querySelectorAll('.stepper-connector');
    const stepPanels = document.querySelectorAll('.step-panel');

    // ── Estado en Memoria ───────────────────────────────────────────────────
    let currentStep = 1;
    let maxVisitedStep = 1;
    let clienteAutenticado = null;
    let listaMascotas = [];
    let listaServicios = [];
    let listaProfesionales = [];

    const HORARIOS_DISPONIBLES = [
        '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00',
        '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00'
    ];

    const fields = {
        nombre: {
            input: inputNombre,
            error: document.getElementById('error-tutor-nombre')
        },
        apellido: {
            input: inputApellido,
            error: document.getElementById('error-tutor-apellido')
        },
        rut: {
            input: inputRut,
            error: document.getElementById('error-tutor-rut')
        },
        telefono: {
            input: inputTelefono,
            error: document.getElementById('error-tutor-telefono')
        },
        correo: {
            input: inputCorreo,
            error: document.getElementById('error-tutor-correo')
        },
        mascotaRegistrada: {
            input: selectMascota,
            error: document.getElementById('error-mascota-registrada')
        },
        servicio: {
            input: selectServicio,
            error: document.getElementById('error-atencion-servicio')
        },
        profesional: {
            input: selectProfesional,
            error: document.getElementById('error-atencion-profesional')
        },
        fecha: {
            input: inputFecha,
            error: document.getElementById('error-atencion-fecha')
        },
        hora: {
            input: selectHora,
            error: document.getElementById('error-atencion-hora')
        },
        motivo: {
            input: inputMotivo,
            error: document.getElementById('error-atencion-motivo')
        }
    };

    /* ── 1. Fecha Mínima Local ─────────────────────────────────────────────── */
    let todayLocal = '';
    if (inputFecha) {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        todayLocal = `${year}-${month}-${day}`;
        inputFecha.setAttribute('min', todayLocal);

        if (typeof initPetLandDatePicker === 'function') {
            initPetLandDatePicker(inputFecha, {
                minDate: todayLocal,
                onSelect: () => {
                    actualizarResumen();
                    actualizarDisponibilidadHorarios();
                }
            });
        }
    }

    /* ── 2. Inicialización de Sesión y Catálogo Clínico ─────────────────────── */
    await inicializarAgendamiento();

    async function inicializarAgendamiento() {
        try {
            // 1. Consultar opciones clínicas y sesión unificada (servicios, profesionales, tutor y mascotas)
            const resOptions = await fetch('backend/cliente/citas.php?action=options', {
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {
                    'Accept': 'application/json',
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    'Pragma': 'no-cache'
                }
            });

            if (!resOptions.ok) {
                throw new Error('Error al consultar catálogo clínico (' + resOptions.status + ')');
            }

            const jsonOptions = await resOptions.json().catch(() => null);
            if (!jsonOptions || !jsonOptions.success || !jsonOptions.data) {
                throw new Error(jsonOptions?.message || 'Error al procesar opciones de agendamiento.');
            }

            const { mascotas, servicios, profesionales, tutor } = jsonOptions.data;
            listaMascotas = Array.isArray(mascotas) ? mascotas : [];
            listaServicios = Array.isArray(servicios) ? servicios : [];
            listaProfesionales = Array.isArray(profesionales) ? profesionales : [];

            // Si el backend retornó tutor autenticado más actualizado
            const authBanner = document.getElementById('agendar-auth-banner');
            const authBannerText = document.getElementById('agendar-auth-banner-text');
            const headerLogin = document.getElementById('agendar-header-login');

            if (tutor) {
                clienteAutenticado = tutor;
                if (inputNombre && !inputNombre.value && tutor.nombre) inputNombre.value = tutor.nombre;
                if (inputApellido && !inputApellido.value && tutor.apellido) inputApellido.value = tutor.apellido;
                if (inputRut && !inputRut.value && tutor.rut) inputRut.value = formatRut(tutor.rut);
                if (inputTelefono && !inputTelefono.value && tutor.telefono) inputTelefono.value = tutor.telefono;
                if (inputCorreo && !inputCorreo.value && tutor.email) inputCorreo.value = tutor.email;

                if (headerLogin) {
                    headerLogin.href = 'panel-cliente.html';
                    const hSpan = headerLogin.querySelector('span');
                    if (hSpan) hSpan.textContent = 'Mi Portal';
                }

                if (authBanner && authBannerText) {
                    authBanner.style.display = 'flex';
                    const nombreTutor = escapeHtml((tutor.nombre + ' ' + (tutor.apellido || '')).trim());
                    authBannerText.innerHTML = `✅ <strong>Sesión activa de tutor:</strong> ${nombreTutor}. Tus datos y mascotas han sido cargados automáticamente.`;
                }
            } else {
                // Estado esperado: usuario no autenticado (modo invitado)
                clienteAutenticado = null;
            }

            // Renderizar componentes
            renderizarTarjetasMascotas();
            renderizarTarjetasServicios();
            renderizarTarjetasProfesionales();
            renderizarBotonesHorarios();
            actualizarResumen();

        } catch (err) {
            console.error('[PetLand][Agendar] Error en inicialización:', err);
            if (mascotasContainer) {
                mascotasContainer.innerHTML = `
                    <div class="cards-loading-state" style="color:var(--red-600);grid-column:1/-1;">
                        <span>Error al cargar opciones: ${escapeHtml(err.message)}</span>
                        <button type="button" class="btn btn-outline btn-sm" onclick="location.reload()">Reintentar</button>
                    </div>
                `;
            }
        }
    }

    /* ── 3. Renderizado de Tarjetas Interactivas ───────────────────────────── */

    // A. Mascotas (Soporta lista registrada y formulario para invitados)
    function renderizarTarjetasMascotas() {
        if (!mascotasContainer || !selectMascota) return;

        // Ocultar alerta de sin mascotas de portal si somos invitados
        if (sinMascotasAlerta) sinMascotasAlerta.style.display = 'none';

        // Caso 1: Usuario con mascotas registradas
        if (listaMascotas && listaMascotas.length > 0) {
            selectMascota.innerHTML = '<option value="">— Selecciona tu mascota —</option>' +
                listaMascotas.map(m => `
                    <option value="${m.id_mascota}">${escapeHtml(m.nombre)} — ${escapeHtml(m.especie)} (${escapeHtml(m.raza || 'Mestizo')})</option>
                `).join('');

            mascotasContainer.innerHTML = listaMascotas.map(m => {
                const especieLower = (m.especie || '').toLowerCase();
                let petIcon = '🐾';
                if (especieLower.includes('perr') || especieLower.includes('canin') || especieLower.includes('dog')) {
                    petIcon = '🐶';
                } else if (especieLower.includes('gat') || especieLower.includes('felin') || especieLower.includes('cat')) {
                    petIcon = '🐱';
                }

                const sexoTexto = m.sexo === 'M' ? 'Macho' : (m.sexo === 'H' ? 'Hembra' : (m.sexo || ''));
                const pesoTexto = m.peso_kg ? `${m.peso_kg} kg` : '';

                return `
                    <div class="selectable-card pet-card-select" data-mascota-id="${m.id_mascota}" tabindex="0" role="radio" aria-checked="false">
                        <div class="card-check-badge" aria-hidden="true">✓</div>
                        <div class="pet-card-header">
                            <div class="pet-avatar" aria-hidden="true">${petIcon}</div>
                            <div class="pet-info-main">
                                <h4>${escapeHtml(m.nombre)}</h4>
                                <p class="pet-info-breed">${escapeHtml(m.raza || 'Mestizo')}</p>
                            </div>
                        </div>
                        <div class="pet-meta-tags">
                            <span class="pet-tag">${escapeHtml(m.especie || 'Mascota')}</span>
                            ${sexoTexto ? `<span class="pet-tag">${escapeHtml(sexoTexto)}</span>` : ''}
                            ${pesoTexto ? `<span class="pet-tag">${escapeHtml(pesoTexto)}</span>` : ''}
                        </div>
                    </div>
                `;
            }).join('');

            // Eventos en tarjetas de mascota registrada
            mascotasContainer.querySelectorAll('.pet-card-select').forEach(card => {
                const selectAction = () => {
                    const id = card.getAttribute('data-mascota-id');
                    mascotasContainer.querySelectorAll('.pet-card-select').forEach(c => {
                        c.classList.remove('is-selected');
                        c.setAttribute('aria-checked', 'false');
                    });
                    card.classList.add('is-selected');
                    card.setAttribute('aria-checked', 'true');

                    selectMascota.value = id;
                    clearFieldError(selectMascota, fields.mascotaRegistrada.error);
                    actualizarResumen();
                };

                card.addEventListener('click', selectAction);
                card.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectAction();
                    }
                });
            });

        } else {
            // Caso 2: Modo Invitado / Tutor sin mascotas registradas previamente
            selectMascota.innerHTML = '<option value="nueva_invitado" selected>Mascota nueva / Invitado</option>';

            mascotasContainer.innerHTML = `
                <div class="tutor-cards-grid" style="grid-column: 1 / -1; margin-bottom: 8px;">
                    <div class="tutor-card">
                        <div class="tutor-card-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                        </div>
                        <div class="tutor-card-content">
                            <span class="tutor-card-label">Nombre de tu mascota</span>
                            <input type="text" id="guest-mascota-nombre" class="form-input tutor-input" placeholder="Ej: Luna, Thor, Simba..." required aria-describedby="error-guest-mascota-nombre">
                            <span class="form-error" id="error-guest-mascota-nombre"></span>
                        </div>
                    </div>

                    <div class="tutor-card">
                        <div class="tutor-card-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/></svg>
                        </div>
                        <div class="tutor-card-content">
                            <span class="tutor-card-label">Especie</span>
                            <select id="guest-mascota-especie" class="form-input tutor-input" style="cursor:pointer;" required>
                                <option value="Canino">Canino (Perro)</option>
                                <option value="Felino">Felino (Gato)</option>
                                <option value="Otro">Otro animal de compañía</option>
                            </select>
                        </div>
                    </div>

                    <div class="tutor-card">
                        <div class="tutor-card-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg>
                        </div>
                        <div class="tutor-card-content">
                            <span class="tutor-card-label">Raza (Opcional)</span>
                            <input type="text" id="guest-mascota-raza" class="form-input tutor-input" placeholder="Ej: Mestizo, Poodle, Siamés...">
                        </div>
                    </div>

                    <div class="tutor-card">
                        <div class="tutor-card-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                        </div>
                        <div class="tutor-card-content">
                            <span class="tutor-card-label">Sexo</span>
                            <select id="guest-mascota-sexo" class="form-input tutor-input" style="cursor:pointer;" required>
                                <option value="Macho">Macho</option>
                                <option value="Hembra">Hembra</option>
                            </select>
                        </div>
                    </div>
                </div>
            `;

            // Listeners en inputs de mascota invitado
            const inputGuestNombre = document.getElementById('guest-mascota-nombre');
            const inputGuestEspecie = document.getElementById('guest-mascota-especie');
            const inputGuestRaza = document.getElementById('guest-mascota-raza');

            [inputGuestNombre, inputGuestEspecie, inputGuestRaza].forEach(el => {
                if (el) {
                    el.addEventListener('input', () => {
                        clearFieldError(el, document.getElementById('error-guest-mascota-nombre'));
                        actualizarResumen();
                    });
                    el.addEventListener('change', () => {
                        actualizarResumen();
                    });
                }
            });
        }
    }

    // B. Servicios
    function renderizarTarjetasServicios() {
        if (!serviciosContainer || !selectServicio) return;

        selectServicio.innerHTML = '<option value="">Seleccionar servicio</option>' +
            listaServicios.map(s => `
                <option value="${s.id_servicio}">${escapeHtml(s.nombre_servicio)} — $${Number(s.precio).toLocaleString('es-CL')}</option>
            `).join('');

        if (listaServicios.length === 0) {
            serviciosContainer.innerHTML = `
                <div class="cards-loading-state" style="grid-column:1/-1;">
                    <span>No hay servicios disponibles en este momento.</span>
                </div>
            `;
            return;
        }

        serviciosContainer.innerHTML = listaServicios.map(s => {
            const precioFmt = `$${Number(s.precio).toLocaleString('es-CL')}`;
            const duracion = s.duracion_minutos ? `${s.duracion_minutos} min` : '30 min';

            return `
                <div class="selectable-card service-card" data-servicio-id="${s.id_servicio}" tabindex="0" role="radio" aria-checked="false">
                    <div class="card-check-badge" aria-hidden="true">✓</div>
                    <div class="service-card-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
                    </div>
                    <h4>${escapeHtml(s.nombre_servicio)}</h4>
                    <p class="service-card-desc">Atención clínica especializada para el cuidado de tu mascota.</p>
                    <div class="service-card-footer">
                        <span class="service-price">${precioFmt}</span>
                        <span class="service-duration">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                            ${duracion}
                        </span>
                    </div>
                </div>
            `;
        }).join('');

        serviciosContainer.querySelectorAll('.service-card').forEach(card => {
            const selectAction = () => {
                const id = card.getAttribute('data-servicio-id');
                serviciosContainer.querySelectorAll('.service-card').forEach(c => {
                    c.classList.remove('is-selected');
                    c.setAttribute('aria-checked', 'false');
                });
                card.classList.add('is-selected');
                card.setAttribute('aria-checked', 'true');

                selectServicio.value = id;
                clearFieldError(selectServicio, fields.servicio.error);
                actualizarResumen();
                actualizarDisponibilidadHorarios();
            };

            card.addEventListener('click', selectAction);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectAction();
                }
            });
        });

        // Preselección de servicio desde URL (soporta ?servicio=ID, ?id_servicio=ID o slug/alias canónico)
        let idServicioPreseleccionado = '';
        let srvPreseleccionadoObj = null;

        try {
            const urlParams = new URLSearchParams(window.location.search);
            const reqServ = (urlParams.get('servicio') || urlParams.get('id_servicio') || '').trim();
            if (reqServ) {
                const reqLower = reqServ.toLowerCase();
                // Mapa oficial de alias canónicos basado en MariaDB (Fase 5.17.9.1 / H-01)
                const serviceAliases = {
                    '1': 1, 'consulta': 1, 'general': 1, 'consulta-general': 1, 'veterinaria': 1,
                    '2': 2, 'vacunacion': 2, 'desparasitacion': 2, 'vacunas': 2, 'microchip': 2, 'vacunacion-microchip': 2,
                    '3': 3, 'preventivo': 3, 'control': 3, 'control-sano': 3, 'control-preventivo': 3,
                    '4': 4, 'especialidad': 4, 'consulta-especialidad': 4,
                    '5': 5, 'cirugia': 5, 'procedimientos': 5, 'pabellon': 5, 'quirurgica': 5,
                    '7': 7, 'post-operatorio': 7, 'postoperatorio': 7, 'control-post': 7,
                    '8': 8, 'dental': 8, 'limpieza-dental': 8, 'ultrasonido': 8, 'odontologia': 8,
                    '9': 9, 'ecografia': 9, 'ecografia-abdominal': 9, 'ultrasonografia': 9, 'imagenologia': 9,
                    '10': 10, 'esterilizacion': 10, 'castracion': 10, 'esterilizacion-quirurgica': 10
                };

                const isNumeric = /^\d+$/.test(reqServ);
                let targetId = null;

                if (isNumeric) {
                    const parsedNum = parseInt(reqServ, 10);
                    // Prohibir explícitamente servicio 6 (urgencias) y validar existencia real en listaServicios
                    if (parsedNum !== 6 && listaServicios.some(s => Number(s.id_servicio) === parsedNum)) {
                        targetId = parsedNum;
                    }
                } else if (serviceAliases[reqLower] !== undefined) {
                    targetId = serviceAliases[reqLower];
                }

                if (targetId !== null) {
                    srvPreseleccionadoObj = listaServicios.find(s => Number(s.id_servicio) === targetId) || null;
                } else if (!isNumeric && reqLower.length >= 4) {
                    // Fallback de texto solo si no fue numérico y tiene al menos 4 caracteres
                    srvPreseleccionadoObj = listaServicios.find(s => (s.nombre_servicio || '').toLowerCase().includes(reqLower)) || null;
                }

                if (srvPreseleccionadoObj) {
                    idServicioPreseleccionado = String(srvPreseleccionadoObj.id_servicio);
                }
            }
        } catch (e) {
            console.warn('[PetLand][Agendar] Error al procesar preselección de servicio:', e);
        }

        const preselectedBanner = document.getElementById('preselected-service-banner');
        const preselectedName = document.getElementById('preselected-banner-name');

        if (idServicioPreseleccionado && srvPreseleccionadoObj) {
            selectServicio.value = idServicioPreseleccionado;
            clearFieldError(selectServicio, fields.servicio.error);
            serviciosContainer.querySelectorAll('.service-card').forEach(c => {
                const cId = c.getAttribute('data-servicio-id');
                const isMatch = cId === idServicioPreseleccionado;
                c.classList.toggle('is-selected', isMatch);
                c.setAttribute('aria-checked', isMatch ? 'true' : 'false');
            });

            // Mostrar aviso discreto en Paso 1 (H-02)
            if (preselectedBanner && preselectedName) {
                preselectedBanner.style.display = 'flex';
                const precioFmt = `$${Number(srvPreseleccionadoObj.precio).toLocaleString('es-CL')}`;
                preselectedName.textContent = `${srvPreseleccionadoObj.nombre_servicio} (${precioFmt})`;
            }
        }

        if (selectServicio) {
            selectServicio.addEventListener('change', () => {
                const val = selectServicio.value;
                serviciosContainer.querySelectorAll('.service-card').forEach(c => {
                    const match = c.getAttribute('data-servicio-id') === val;
                    c.classList.toggle('is-selected', match);
                    c.setAttribute('aria-checked', match ? 'true' : 'false');
                });
                clearFieldError(selectServicio, fields.servicio.error);

                // Actualizar o sincronizar el aviso preseleccionado si el usuario cambia el servicio
                if (preselectedBanner && preselectedName) {
                    const nuevoSrv = listaServicios.find(s => String(s.id_servicio) === String(val));
                    if (nuevoSrv) {
                        preselectedBanner.style.display = 'flex';
                        const pFmt = `$${Number(nuevoSrv.precio).toLocaleString('es-CL')}`;
                        preselectedName.textContent = `${nuevoSrv.nombre_servicio} (${pFmt})`;
                    } else {
                        preselectedBanner.style.display = 'none';
                    }
                }

                actualizarResumen();
                actualizarDisponibilidadHorarios();
            });
        }
    }

    // C. Profesionales
    function renderizarTarjetasProfesionales() {
        if (!profesionalesContainer || !selectProfesional) return;

        selectProfesional.innerHTML = '<option value="cualquiera">Cualquier profesional disponible</option>' +
            listaProfesionales.map(p => `
                <option value="${p.id_profesional}">${escapeHtml(p.nombre_profesional)} — ${escapeHtml(p.especialidad || 'Veterinaria General')}</option>
            `).join('');

        const tarjetaCualquiera = `
            <div class="selectable-card professional-card is-selected" data-profesional-id="cualquiera" tabindex="0" role="radio" aria-checked="true">
                <div class="card-check-badge" aria-hidden="true">✓</div>
                <div class="prof-card-top">
                    <div class="prof-avatar prof-avatar-neutral" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                            <circle cx="9" cy="7" r="4"></circle>
                            <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                            <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                        </svg>
                    </div>
                    <div class="prof-card-info">
                        <h4>Cualquier disponible</h4>
                        <span class="prof-specialty">Asignación automática</span>
                    </div>
                </div>
                <p class="service-card-desc" style="margin:0;font-size:12px;">Se asignará al primer médico veterinario disponible en el horario seleccionado.</p>
            </div>
        `;

        const tarjetasVets = listaProfesionales.map(p => {
            const fotoUrl = p.foto_url ? escapeHtml(p.foto_url) : 'assets/images/logo/avatar-default.svg';
            const nombre = escapeHtml(p.nombre_profesional);
            const esp = escapeHtml(p.especialidad || 'Veterinario');
            return `
            <div class="selectable-card professional-card" data-profesional-id="${p.id_profesional}" tabindex="0" role="radio" aria-checked="false">
                <div class="card-check-badge" aria-hidden="true">✓</div>
                <div class="prof-card-top">
                    <div class="prof-avatar" aria-hidden="true">
                        <img src="${fotoUrl}" alt="${nombre}" class="prof-avatar-img" onerror="this.onerror=null; this.src='assets/images/logo/avatar-default.svg';">
                    </div>
                    <div class="prof-card-info">
                        <h4>${nombre}</h4>
                        <span class="prof-specialty">${esp}</span>
                    </div>
                </div>
                <p class="service-card-desc" style="margin:0;font-size:12px;">Especialista certificado del equipo clínico Pet Land.</p>
            </div>
        `;
        }).join('');

        profesionalesContainer.innerHTML = tarjetaCualquiera + tarjetasVets;

        // Preselección segura validada contra la lista activa de profesionales del backend
        let idPreseleccionado = 'cualquiera';
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const reqProf = urlParams.get('profesional') || urlParams.get('id_profesional');
            if (reqProf && !isNaN(parseInt(reqProf, 10))) {
                const idNum = parseInt(reqProf, 10);
                const profExiste = listaProfesionales.find(p => Number(p.id_profesional) === idNum);
                if (profExiste) {
                    idPreseleccionado = String(idNum);
                }
            }
        } catch (e) {}

        selectProfesional.value = idPreseleccionado;

        if (idPreseleccionado !== 'cualquiera') {
            profesionalesContainer.querySelectorAll('.professional-card').forEach(c => {
                const cId = c.getAttribute('data-profesional-id');
                if (cId === idPreseleccionado) {
                    c.classList.add('is-selected');
                    c.setAttribute('aria-checked', 'true');
                } else {
                    c.classList.remove('is-selected');
                    c.setAttribute('aria-checked', 'false');
                }
            });
        }
        actualizarResumen();

        profesionalesContainer.querySelectorAll('.professional-card').forEach(card => {
            const selectAction = () => {
                const id = card.getAttribute('data-profesional-id');
                profesionalesContainer.querySelectorAll('.professional-card').forEach(c => {
                    c.classList.remove('is-selected');
                    c.setAttribute('aria-checked', 'false');
                });
                card.classList.add('is-selected');
                card.setAttribute('aria-checked', 'true');

                selectProfesional.value = id;
                clearFieldError(selectProfesional, fields.profesional.error);
                actualizarResumen();
                actualizarDisponibilidadHorarios();
            };

            card.addEventListener('click', selectAction);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectAction();
                }
            });
        });

        if (selectProfesional) {
            selectProfesional.addEventListener('change', () => {
                const val = selectProfesional.value;
                profesionalesContainer.querySelectorAll('.professional-card').forEach(c => {
                    const match = c.getAttribute('data-profesional-id') === val;
                    c.classList.toggle('is-selected', match);
                    c.setAttribute('aria-checked', match ? 'true' : 'false');
                });
                actualizarResumen();
                actualizarDisponibilidadHorarios();
            });
        }
    }

    // D. Botones y Disponibilidad Real de Horarios
    let requestDisponibilidadCount = 0;

    async function actualizarDisponibilidadHorarios() {
        if (!timeSlotsContainer || !selectHora) return;

        const idServicio = selectServicio ? selectServicio.value : '';
        const fechaVal = inputFecha ? inputFecha.value : '';
        const profVal = selectProfesional ? selectProfesional.value : '';
        const idProf = (profVal === 'cualquiera' || !profVal) ? 0 : (isNaN(parseInt(profVal, 10)) ? 0 : parseInt(profVal, 10));

        if (!idServicio || !fechaVal) {
            selectHora.innerHTML = '<option value="">Seleccionar fecha y servicio primero</option>';
            selectHora.value = '';
            timeSlotsContainer.innerHTML = `
                <div class="cards-loading-state" style="grid-column:1/-1; text-align:center; padding:1.25rem; color:var(--gray-500);">
                    <span>Selecciona fecha y servicio para ver los horarios disponibles.</span>
                </div>
            `;
            actualizarResumen();
            return;
        }

        const currentReqId = ++requestDisponibilidadCount;

        timeSlotsContainer.innerHTML = `
            <div class="cards-loading-state" style="grid-column:1/-1; text-align:center; padding:1.25rem;">
                <span>Consultando disponibilidad real...</span>
            </div>
        `;

        try {
            const url = `backend/cliente/disponibilidad.php?id_servicio=${encodeURIComponent(idServicio)}&fecha=${encodeURIComponent(fechaVal)}&id_profesional=${encodeURIComponent(idProf)}`;
            const res = await fetch(url, {
                credentials: 'same-origin',
                cache: 'no-store'
            });

            if (currentReqId !== requestDisponibilidadCount) return;

            const data = await res.json().catch(() => null);

            if (!res.ok || !data || !data.success || !Array.isArray(data.horarios_disponibles)) {
                throw new Error(data?.message || 'No se pudo obtener la disponibilidad.');
            }

            const disponibles = data.horarios_disponibles;

            if (disponibles.length === 0) {
                selectHora.innerHTML = '<option value="">Sin horarios disponibles</option>';
                selectHora.value = '';
                timeSlotsContainer.innerHTML = `
                    <div class="no-availability-alert" style="color:var(--red-600); font-weight: 500; text-align: center; padding: 1.25rem; background: var(--red-50, #fef2f2); border: 1px solid var(--red-200, #fecaca); border-radius: 8px; grid-column: 1/-1;">
                        No hay profesionales disponibles para este servicio en la fecha seleccionada.
                    </div>
                `;
                actualizarResumen();
                return;
            }

            const horaPrevia = selectHora.value;
            const horaSigueDisponible = disponibles.includes(horaPrevia);

            selectHora.innerHTML = '<option value="">Seleccionar horario</option>' +
                disponibles.map(h => `<option value="${h}">${h} hrs</option>`).join('');

            if (horaSigueDisponible) {
                selectHora.value = horaPrevia;
            } else {
                selectHora.value = '';
            }

            timeSlotsContainer.innerHTML = disponibles.map(h => {
                const isSelected = (h === selectHora.value);
                return `
                    <button type="button" class="time-slot-btn ${isSelected ? 'is-selected' : ''}" data-time="${h}" role="radio" aria-checked="${isSelected}">
                        ${h}
                    </button>
                `;
            }).join('');

            timeSlotsContainer.querySelectorAll('.time-slot-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const time = btn.getAttribute('data-time');
                    timeSlotsContainer.querySelectorAll('.time-slot-btn').forEach(b => {
                        b.classList.remove('is-selected');
                        b.setAttribute('aria-checked', 'false');
                    });
                    btn.classList.add('is-selected');
                    btn.setAttribute('aria-checked', 'true');

                    selectHora.value = time;
                    clearFieldError(selectHora, fields.hora.error);
                    actualizarResumen();
                });
            });

            actualizarResumen();

        } catch (err) {
            if (currentReqId !== requestDisponibilidadCount) return;
            console.error('[PetLand][Agendar] Error de disponibilidad:', err);
            selectHora.innerHTML = '<option value="">Error al cargar horarios</option>';
            selectHora.value = '';
            timeSlotsContainer.innerHTML = `
                <div class="cards-loading-state" style="color:var(--red-600); grid-column:1/-1; text-align:center; padding:1.25rem;">
                    <span>Error al cargar horarios. Inténtalo nuevamente.</span>
                </div>
            `;
            actualizarResumen();
        }
    }

    function renderizarBotonesHorarios() {
        actualizarDisponibilidadHorarios();
    }

    /* ── 4. Actualización del Resumen en Tiempo Real ───────────────────────── */
    function actualizarResumen() {
        // Tutor
        const nom = (inputNombre?.value || '').trim();
        const ape = (inputApellido?.value || '').trim();
        if (summaryValTutor) {
            summaryValTutor.textContent = (nom || ape) ? `${nom} ${ape}`.trim() : '—';
        }

        // Mascota
        if (summaryValMascota) {
            const guestNombreInput = document.getElementById('guest-mascota-nombre');
            if (guestNombreInput && (!listaMascotas || listaMascotas.length === 0)) {
                const gNom = guestNombreInput.value.trim();
                const gEsp = document.getElementById('guest-mascota-especie')?.value || 'Mascota';
                summaryValMascota.textContent = gNom ? `${gNom} (${gEsp})` : 'Por indicar';
            } else {
                const idMascota = selectMascota ? selectMascota.value : '';
                if (idMascota && idMascota !== 'nueva_invitado') {
                    const mascObj = listaMascotas.find(m => String(m.id_mascota) === String(idMascota));
                    summaryValMascota.textContent = mascObj ? `${mascObj.nombre} (${mascObj.especie})` : 'Mascota seleccionada';
                } else {
                    summaryValMascota.textContent = 'Por seleccionar';
                }
            }
        }

        // Servicio & Total
        const idServicio = selectServicio ? selectServicio.value : '';
        if (summaryValServicio) {
            if (idServicio) {
                const srvObj = listaServicios.find(s => String(s.id_servicio) === String(idServicio));
                if (srvObj) {
                    summaryValServicio.textContent = srvObj.nombre_servicio;
                    if (summaryValTotal) summaryValTotal.textContent = `$${Number(srvObj.precio).toLocaleString('es-CL')}`;
                } else {
                    summaryValServicio.textContent = 'Servicio seleccionado';
                }
            } else {
                summaryValServicio.textContent = 'Por seleccionar';
                if (summaryValTotal) summaryValTotal.textContent = '$0';
            }
        }

        // Profesional
        const idProf = selectProfesional ? selectProfesional.value : '';
        if (idProf && idProf !== 'cualquiera') {
            const profObj = listaProfesionales.find(p => String(p.id_profesional) === String(idProf));
            const nombreProf = profObj ? profObj.nombre_profesional : 'Médico asignado';
            const espProf = profObj ? (profObj.especialidad || 'Veterinario') : 'Especialista clínico';
            const fotoProf = profObj && profObj.foto_url ? profObj.foto_url : 'assets/images/logo/avatar-default.svg';

            if (summaryValProfesional) summaryValProfesional.textContent = nombreProf;
            if (summaryProfSpecialty) summaryProfSpecialty.textContent = espProf;
            if (summaryProfThumbWrap) {
                summaryProfThumbWrap.style.display = 'flex';
                summaryProfThumbWrap.innerHTML = `
                    <img src="${escapeHtml(fotoProf)}" alt="${escapeHtml(nombreProf)}" class="summary-prof-thumb" onerror="this.onerror=null; this.src='assets/images/logo/avatar-default.svg';">
                `;
            }
        } else {
            if (summaryValProfesional) summaryValProfesional.textContent = 'Cualquier disponible';
            if (summaryProfSpecialty) summaryProfSpecialty.textContent = 'Asignación automática según disponibilidad';
            if (summaryProfThumbWrap) {
                summaryProfThumbWrap.style.display = 'none';
                summaryProfThumbWrap.innerHTML = '';
            }
        }

        // Fecha
        const fechaVal = inputFecha ? inputFecha.value : '';
        if (summaryValFecha) {
            if (fechaVal) {
                const [y, m, d] = fechaVal.split('-');
                summaryValFecha.textContent = `${d}/${m}/${y}`;
            } else {
                summaryValFecha.textContent = 'Por seleccionar';
            }
        }

        // Hora
        const horaVal = selectHora ? selectHora.value : '';
        if (summaryValHora) {
            summaryValHora.textContent = horaVal ? `${horaVal} hrs` : 'Por seleccionar';
        }
    }

    // Eventos de cambios en inputs para resumen en vivo y disponibilidad
    [inputNombre, inputApellido, inputRut, inputTelefono, inputCorreo, inputMotivo].forEach(el => {
        if (el) {
            el.addEventListener('input', actualizarResumen);
            el.addEventListener('change', actualizarResumen);
        }
    });

    if (inputFecha) {
        inputFecha.addEventListener('input', () => {
            actualizarResumen();
            actualizarDisponibilidadHorarios();
        });
        inputFecha.addEventListener('change', () => {
            actualizarResumen();
            actualizarDisponibilidadHorarios();
        });
    }

    /* ── 5. Navegación por Pasos del Stepper ────────────────────────────────── */
    function irAPaso(targetStep) {
        if (targetStep === currentStep) return;

        // Si intentamos avanzar, validamos los pasos intermedios
        if (targetStep > currentStep) {
            for (let s = currentStep; s < targetStep; s++) {
                if (!validarPaso(s)) {
                    return; // Detener avance si hay errores
                }
            }
        }

        currentStep = targetStep;
        if (currentStep > maxVisitedStep) {
            maxVisitedStep = currentStep;
        }

        // 1. Alternar paneles de contenido
        stepPanels.forEach(panel => {
            const pStep = parseInt(panel.getAttribute('data-step-panel'), 10);
            if (pStep === currentStep) {
                panel.classList.add('is-active');
            } else {
                panel.classList.remove('is-active');
            }
        });

        // 2. Actualizar estados del Stepper
        stepperItems.forEach(item => {
            const stepNum = parseInt(item.getAttribute('data-step'), 10);
            item.classList.remove('is-active', 'is-completed', 'is-clickable');

            if (stepNum === currentStep) {
                item.classList.add('is-active');
            } else if (stepNum < currentStep) {
                item.classList.add('is-completed', 'is-clickable');
            } else if (stepNum <= maxVisitedStep) {
                item.classList.add('is-clickable');
            }
        });

        stepperConnectors.forEach((conn, index) => {
            if (index < currentStep - 1) {
                conn.classList.add('is-completed');
            } else {
                conn.classList.remove('is-completed');
            }
        });

        // 3. Scroll suave al inicio del formulario si está abajo
        const stepperSec = document.querySelector('.booking-stepper-section');
        if (stepperSec) {
            const rect = stepperSec.getBoundingClientRect();
            if (rect.top < 0) {
                window.scrollTo({
                    top: window.scrollY + rect.top - 80,
                    behavior: 'smooth'
                });
            }
        }

        // 0. Cerrar cualquier calendario abierto al cambiar de paso
        if (window.PetLandDatePicker && typeof window.PetLandDatePicker.closeAll === 'function') {
            window.PetLandDatePicker.closeAll();
        }

        actualizarResumen();
        if (currentStep === 5) {
            actualizarDisponibilidadHorarios();
            if (typeof initPetLandDatePicker === 'function' && inputFecha) {
                initPetLandDatePicker(inputFecha, {
                    minDate: todayLocal,
                    onSelect: () => {
                        actualizarResumen();
                        actualizarDisponibilidadHorarios();
                    }
                });
            }
        }
    }

    // Listeners botones Siguiente
    document.querySelectorAll('.btn-next-step').forEach(btn => {
        btn.addEventListener('click', () => {
            const next = parseInt(btn.getAttribute('data-next'), 10);
            if (next) irAPaso(next);
        });
    });

    // Listeners botones Anterior
    document.querySelectorAll('.btn-prev-step').forEach(btn => {
        btn.addEventListener('click', () => {
            const prev = parseInt(btn.getAttribute('data-prev'), 10);
            if (prev) irAPaso(prev);
        });
    });

    // Listeners en items del Stepper para saltar a pasos visitados
    stepperItems.forEach(item => {
        item.addEventListener('click', () => {
            const target = parseInt(item.getAttribute('data-step'), 10);
            if (target && target <= maxVisitedStep) {
                irAPaso(target);
            }
        });
    });

    /* ── 6. Validaciones por Paso ──────────────────────────────────────────── */
    function validarPaso(step) {
        let isValid = true;
        let firstInvalid = null;

        if (step === 1) {
            // Tutor: Nombre, Apellido, RUT, Telefono, Correo
            const nom = inputNombre ? inputNombre.value.trim() : '';
            if (!nom) {
                showFieldError(inputNombre, fields.nombre.error, 'Ingresa tu nombre.');
                if (!firstInvalid) firstInvalid = inputNombre;
                isValid = false;
            }

            const ape = inputApellido ? inputApellido.value.trim() : '';
            if (!ape) {
                showFieldError(inputApellido, fields.apellido.error, 'Ingresa tu apellido.');
                if (!firstInvalid) firstInvalid = inputApellido;
                isValid = false;
            }

            const rut = inputRut ? inputRut.value.trim() : '';
            if (!rut) {
                showFieldError(inputRut, fields.rut.error, 'Ingresa tu RUT.');
                if (!firstInvalid) firstInvalid = inputRut;
                isValid = false;
            } else if (!validateRut(rut)) {
                showFieldError(inputRut, fields.rut.error, 'El RUT ingresado no es válido (ej: 12.345.678-9).');
                if (!firstInvalid) firstInvalid = inputRut;
                isValid = false;
            }

            const tel = inputTelefono ? inputTelefono.value.trim() : '';
            if (!tel) {
                showFieldError(inputTelefono, fields.telefono.error, 'Ingresa tu teléfono de contacto.');
                if (!firstInvalid) firstInvalid = inputTelefono;
                isValid = false;
            } else if (!isValidChileanPhone(tel)) {
                showFieldError(inputTelefono, fields.telefono.error, 'Ingresa un teléfono válido (+56 9 1234 5678).');
                if (!firstInvalid) firstInvalid = inputTelefono;
                isValid = false;
            }

            const email = inputCorreo ? inputCorreo.value.trim() : '';
            if (!email) {
                showFieldError(inputCorreo, fields.correo.error, 'Ingresa tu correo electrónico.');
                if (!firstInvalid) firstInvalid = inputCorreo;
                isValid = false;
            } else if (!isValidEmail(email)) {
                showFieldError(inputCorreo, fields.correo.error, 'Ingresa un correo electrónico válido.');
                if (!firstInvalid) firstInvalid = inputCorreo;
                isValid = false;
            }
        } else if (step === 2) {
            // Mascota
            const guestNombreInput = document.getElementById('guest-mascota-nombre');
            if (guestNombreInput && (!listaMascotas || listaMascotas.length === 0)) {
                const gNom = guestNombreInput.value.trim();
                if (!gNom) {
                    showFieldError(guestNombreInput, document.getElementById('error-guest-mascota-nombre'), 'Por favor ingresa el nombre de tu mascota.');
                    if (!firstInvalid) firstInvalid = guestNombreInput;
                    isValid = false;
                }
            } else {
                const masc = selectMascota ? selectMascota.value : '';
                if (!masc) {
                    showFieldError(selectMascota, fields.mascotaRegistrada.error, 'Selecciona una mascota de la lista para continuar.');
                    if (!firstInvalid) firstInvalid = mascotasContainer;
                    isValid = false;
                }
            }
        } else if (step === 3) {
            // Servicio
            const srv = selectServicio ? selectServicio.value : '';
            if (!srv) {
                showFieldError(selectServicio, fields.servicio.error, 'Selecciona el servicio clínico requerido.');
                if (!firstInvalid) firstInvalid = serviciosContainer;
                isValid = false;
            }
        } else if (step === 4) {
            // Profesional
            const prof = selectProfesional ? selectProfesional.value : '';
            if (!prof) {
                showFieldError(selectProfesional, fields.profesional.error, 'Selecciona un profesional o cualquier disponible.');
                if (!firstInvalid) firstInvalid = profesionalesContainer;
                isValid = false;
            }
        } else if (step === 5) {
            // Fecha, Hora, Motivo
            const fec = inputFecha ? inputFecha.value : '';
            if (!fec) {
                showFieldError(inputFecha, fields.fecha.error, 'Selecciona la fecha de atención.');
                if (!firstInvalid) firstInvalid = inputFecha;
                isValid = false;
            } else if (todayLocal && fec < todayLocal) {
                showFieldError(inputFecha, fields.fecha.error, 'La fecha no puede ser anterior al día de hoy.');
                if (!firstInvalid) firstInvalid = inputFecha;
                isValid = false;
            }

            const hor = selectHora ? selectHora.value : '';
            if (!hor) {
                showFieldError(selectHora, fields.hora.error, 'Selecciona un horario disponible.');
                if (!firstInvalid) firstInvalid = timeSlotsContainer;
                isValid = false;
            }

            const mot = inputMotivo ? inputMotivo.value.trim() : '';
            if (!mot) {
                showFieldError(inputMotivo, fields.motivo.error, 'Indica el motivo de la consulta.');
                if (!firstInvalid) firstInvalid = inputMotivo;
                isValid = false;
            }
        }

        if (firstInvalid && typeof firstInvalid.focus === 'function') {
            firstInvalid.focus();
        }

        return isValid;
    }

    // Limpiar errores en tiempo real
    Object.values(fields).forEach(({ input, error }) => {
        if (input && error) {
            input.addEventListener('input', () => clearFieldError(input, error));
            input.addEventListener('change', () => clearFieldError(input, error));
        }
    });

    /* ── 7. Envío Oficial del Formulario (POST a backend/cliente/citas.php) ── */
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();

            // Validar todos los pasos del 1 al 5
            for (let step = 1; step <= 5; step++) {
                if (!validarPaso(step)) {
                    irAPaso(step);
                    return;
                }
            }

            const servicioVal = selectServicio.value;
            const profesionalVal = selectProfesional.value;
            const fechaVal = inputFecha.value;
            const horaVal = selectHora.value;
            const motivoVal = inputMotivo.value.trim();
            const observacionesVal = inputObservaciones ? inputObservaciones.value.trim() : '';

            const idServicio = isNaN(parseInt(servicioVal, 10)) ? null : parseInt(servicioVal, 10);
            const idProfesional = (profesionalVal === 'cualquiera' || !profesionalVal) ? 0 : parseInt(profesionalVal, 10);

            let payloadCita = {
                id_servicio: idServicio,
                servicio: servicioVal,
                id_profesional: idProfesional,
                fecha_cita: fechaVal,
                hora_cita: horaVal,
                motivo: motivoVal,
                observaciones: observacionesVal
            };

            let nombreMascotaFinal = 'tu mascota';

            if (listaMascotas && listaMascotas.length > 0 && selectMascota.value !== 'nueva_invitado') {
                const idMascotaFinal = parseInt(selectMascota.value, 10);
                payloadCita.id_mascota = idMascotaFinal;
                const mascObj = listaMascotas.find(m => String(m.id_mascota) === String(idMascotaFinal));
                if (mascObj) nombreMascotaFinal = mascObj.nombre;
            } else {
                // Modo Invitado
                const guestNombre = document.getElementById('guest-mascota-nombre')?.value.trim() || 'Mascota';
                const guestEspecie = document.getElementById('guest-mascota-especie')?.value || 'Canino';
                const guestRaza = document.getElementById('guest-mascota-raza')?.value.trim() || 'Mestizo';
                const guestSexo = document.getElementById('guest-mascota-sexo')?.value || 'Macho';

                payloadCita.tutor_nombre = inputNombre.value.trim();
                payloadCita.tutor_apellido = inputApellido.value.trim();
                payloadCita.tutor_rut = inputRut.value.trim();
                payloadCita.tutor_telefono = inputTelefono.value.trim();
                payloadCita.tutor_correo = inputCorreo.value.trim();

                payloadCita.mascota_nombre = guestNombre;
                payloadCita.mascota_especie = guestEspecie;
                payloadCita.mascota_raza = guestRaza;
                payloadCita.mascota_sexo = guestSexo;

                nombreMascotaFinal = guestNombre;
            }

            const originalBtnHtml = btnSolicitarHora ? btnSolicitarHora.innerHTML : 'Confirmar y Agendar Hora';
            if (btnSolicitarHora) {
                btnSolicitarHora.innerHTML = '<span>Procesando reserva...</span>';
                btnSolicitarHora.disabled = true;
                btnSolicitarHora.style.opacity = '0.75';
            }

            try {
                const resCita = await fetch('backend/cliente/citas.php', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(payloadCita),
                    credentials: 'same-origin'
                });

                const jsonCita = await resCita.json().catch(() => null);

                if (!resCita.ok || !jsonCita || !jsonCita.success) {
                    throw new Error(jsonCita?.message || 'No fue posible confirmar la cita médica.');
                }

                if (btnSolicitarHora) {
                    btnSolicitarHora.innerHTML = '<span>¡Hora agendada con éxito!</span>';
                }

                // Mostrar pantalla de confirmación final con los datos reales
                mostrarPantallaConfirmacion();

            } catch (err) {
                console.error('[PetLand][Agendar] Error al procesar reserva:', err);
                if (btnSolicitarHora) {
                    btnSolicitarHora.innerHTML = originalBtnHtml;
                    btnSolicitarHora.disabled = false;
                    btnSolicitarHora.style.opacity = '1';
                }

                if (err.message && err.message.toLowerCase().includes('horario')) {
                    irAPaso(5);
                    showFieldError(selectHora, fields.hora.error, err.message);
                } else if (err.message && err.message.toLowerCase().includes('mascota')) {
                    irAPaso(2);
                    showFieldError(selectMascota, fields.mascotaRegistrada.error, err.message);
                } else {
                    irAPaso(5);
                    showFieldError(inputMotivo, fields.motivo.error, err.message);
                }
            }
        });
    }

    /* ── 8.1. Pantalla de Confirmación Final y Limpieza ───────────────────── */
    const confirmationPanel = document.getElementById('confirmation-panel');
    const btnVolverAgendar = document.getElementById('btn-volver-agendar');

    const confirmValTutor = document.getElementById('confirm-val-tutor');
    const confirmValMascota = document.getElementById('confirm-val-mascota');
    const confirmValServicio = document.getElementById('confirm-val-servicio');
    const confirmValProfesional = document.getElementById('confirm-val-profesional');
    const confirmValFecha = document.getElementById('confirm-val-fecha');
    const confirmValHora = document.getElementById('confirm-val-hora');
    const confirmValTotal = document.getElementById('confirm-val-total');

    function mostrarPantallaConfirmacion() {
        if (confirmValTutor) confirmValTutor.textContent = summaryValTutor ? summaryValTutor.textContent : '—';
        if (confirmValMascota) confirmValMascota.textContent = summaryValMascota ? summaryValMascota.textContent : '—';
        if (confirmValServicio) confirmValServicio.textContent = summaryValServicio ? summaryValServicio.textContent : '—';
        if (confirmValProfesional) confirmValProfesional.textContent = summaryValProfesional ? summaryValProfesional.textContent : '—';
        if (confirmValFecha) confirmValFecha.textContent = summaryValFecha ? summaryValFecha.textContent : '—';
        if (confirmValHora) confirmValHora.textContent = summaryValHora ? summaryValHora.textContent : '—';
        if (confirmValTotal) confirmValTotal.textContent = summaryValTotal ? summaryValTotal.textContent : '$0';

        if (form) form.style.display = 'none';

        const stepperWrapper = document.querySelector('.booking-stepper-wrapper');
        if (stepperWrapper) stepperWrapper.style.display = 'none';

        if (confirmationPanel) {
            confirmationPanel.style.display = 'block';
        }

        const bookingCard = document.querySelector('.booking-panel-card');
        if (bookingCard) {
            bookingCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    function resetearFormularioAgendamiento() {
        if (confirmationPanel) confirmationPanel.style.display = 'none';
        if (form) {
            form.style.display = 'block';
            form.reset();
        }

        const stepperWrapper = document.querySelector('.booking-stepper-wrapper');
        if (stepperWrapper) stepperWrapper.style.display = '';

        if (btnSolicitarHora) {
            btnSolicitarHora.innerHTML = '<span>Confirmar y Agendar Hora</span><span>&rarr;</span>';
            btnSolicitarHora.disabled = false;
            btnSolicitarHora.style.opacity = '1';
        }

        document.querySelectorAll('.selectable-card.is-selected').forEach(c => {
            c.classList.remove('is-selected');
            c.setAttribute('aria-checked', 'false');
        });

        document.querySelectorAll('.time-slot-btn.is-selected').forEach(b => {
            b.classList.remove('is-selected');
        });

        if (selectServicio) selectServicio.value = '';
        if (selectProfesional) selectProfesional.value = 'cualquiera';
        if (selectHora) selectHora.value = '';
        if (inputFecha) inputFecha.value = '';
        if (inputMotivo) inputMotivo.value = '';
        if (inputObservaciones) inputObservaciones.value = '';

        const preselectedBanner = document.getElementById('preselected-service-banner');
        if (preselectedBanner) {
            preselectedBanner.style.display = 'none';
        }

        if (!clienteAutenticado) {
            if (selectMascota) selectMascota.value = 'nueva_invitado';
            const guestNombreInput = document.getElementById('guest-mascota-nombre');
            if (guestNombreInput) guestNombreInput.value = '';
            const guestRazaInput = document.getElementById('guest-mascota-raza');
            if (guestRazaInput) guestRazaInput.value = '';
        } else {
            if (selectMascota) selectMascota.value = '';
            if (inputNombre && clienteAutenticado.nombre) inputNombre.value = clienteAutenticado.nombre;
            if (inputApellido && clienteAutenticado.apellido) inputApellido.value = clienteAutenticado.apellido;
            if (inputRut && clienteAutenticado.rut) inputRut.value = formatRut(clienteAutenticado.rut);
            if (inputTelefono && clienteAutenticado.telefono) inputTelefono.value = clienteAutenticado.telefono;
            if (inputCorreo && clienteAutenticado.email) inputCorreo.value = clienteAutenticado.email;
        }

        Object.keys(fields).forEach(key => {
            if (fields[key] && fields[key].input) clearFieldError(fields[key].input, fields[key].error);
        });

        currentStep = 1;
        maxVisitedStep = 1;

        stepPanels.forEach(panel => {
            const pStep = parseInt(panel.getAttribute('data-step-panel'), 10);
            if (pStep === 1) {
                panel.classList.add('is-active');
            } else {
                panel.classList.remove('is-active');
            }
        });

        stepperItems.forEach(item => {
            const stepNum = parseInt(item.getAttribute('data-step'), 10);
            item.classList.remove('is-active', 'is-completed', 'is-clickable');
            if (stepNum === 1) item.classList.add('is-active');
        });

        stepperConnectors.forEach(conn => conn.classList.remove('is-completed'));

        actualizarResumen();

        const bookingCard = document.querySelector('.booking-panel-card');
        if (bookingCard) {
            bookingCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    if (btnVolverAgendar) {
        btnVolverAgendar.addEventListener('click', resetearFormularioAgendamiento);
    }

    /* ── 9. Funciones Utilitarias ──────────────────────────────────────────── */
    function showFieldError(input, errorElem, message) {
        if (input) {
            input.classList.add('is-invalid');
            input.setAttribute('aria-invalid', 'true');
        }
        if (errorElem) {
            errorElem.textContent = message;
            errorElem.classList.add('is-visible');
        }
    }

    function clearFieldError(input, errorElem) {
        if (input) {
            input.classList.remove('is-invalid');
            input.setAttribute('aria-invalid', 'false');
        }
        if (errorElem) {
            errorElem.textContent = '';
            errorElem.classList.remove('is-visible');
        }
    }

    function isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }

    function validateRut(rutRaw) {
        if (!rutRaw) return false;
        const clean = rutRaw.replace(/[^0-9kK]/g, '').toUpperCase();
        if (clean.length < 8 || clean.length > 9) return false;

        const body = clean.slice(0, -1);
        const dv = clean.slice(-1);

        if (!/^\d+$/.test(body)) return false;

        let sum = 0;
        let multiplier = 2;
        for (let i = body.length - 1; i >= 0; i--) {
            sum += parseInt(body[i], 10) * multiplier;
            multiplier = multiplier === 7 ? 2 : multiplier + 1;
        }

        const remainder = 11 - (sum % 11);
        let expectedDv = '0';
        if (remainder === 11) {
            expectedDv = '0';
        } else if (remainder === 10) {
            expectedDv = 'K';
        } else {
            expectedDv = String(remainder);
        }

        return dv === expectedDv;
    }

    function formatRut(rutRaw) {
        if (!rutRaw) return '';
        const clean = rutRaw.replace(/[^0-9kK]/g, '').toUpperCase();
        if (clean.length <= 1) return clean;

        const body = clean.slice(0, -1);
        const dv = clean.slice(-1);
        const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return `${formattedBody}-${dv}`;
    }

    function isValidChileanPhone(phoneRaw) {
        if (!phoneRaw) return false;
        const clean = phoneRaw.replace(/[\s\-\(\)\.]/g, '');
        return /^(\+?56)?[2-9]\d{8}$/.test(clean);
    }

    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
});
