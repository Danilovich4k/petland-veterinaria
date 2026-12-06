/**
 * Pet Land — Login Script
 * Validación frontend accesible, control de contraseña, manejo de errores en tiempo real,
 * soporte diferenciado para Portal de Tutores y Portal de Funcionarios,
 * y autenticación real conectada a backend/auth/login.php mediante Fetch API.
 */

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('form-login');
    const alertBox = document.getElementById('login-alert');
    const submitBtn = document.getElementById('btn-login') || (form ? form.querySelector('button[type="submit"]') : null);

    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const toggleBtn = document.getElementById('toggle-password');

    const errorEmail = document.getElementById('error-email');
    const errorPassword = document.getElementById('error-password');

    const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_CLOSED_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

    const ROLE_PANELS = {
        1: 'panel-admin.html',
        2: 'panel-recepcionista.html',
        3: 'panel-veterinario.html',
        4: 'panel-cliente.html'
    };

    const urlParams = new URLSearchParams(window.location.search);
    const portalParam = urlParams.get('portal');
    const isPortalFuncionarios = (portalParam === 'funcionarios');
    const redirectParam = urlParams.get('redirect');

    /* ── 0. Adaptación Visual para Portal Funcionarios ─────────── */
    if (isPortalFuncionarios) {
        const kickerEl = document.querySelector('.login-kicker');
        const titleEl = document.querySelector('.login-card-title');
        if (kickerEl) kickerEl.textContent = 'PORTAL FUNCIONARIOS';
        if (titleEl) titleEl.textContent = 'Acceso médico y administrativo';

        const cardHeader = document.querySelector('.login-card-header');
        if (cardHeader && !document.getElementById('portal-funcionarios-notice')) {
            const notice = document.createElement('div');
            notice.id = 'portal-funcionarios-notice';
            notice.style.fontSize = '0.84rem';
            notice.style.color = '#7d7a74';
            notice.style.textAlign = 'center';
            notice.style.marginBottom = '14px';
            notice.innerHTML = 'Acceso reservado a personal médico y recepción. ¿Eres tutor de mascotas? <a href="login.html" style="color:var(--color-gold); font-weight:600; text-decoration:underline;">Ir a Portal de Tutores</a>';
            cardHeader.appendChild(notice);
        }
    }

    /* ── 0.1 Verificación de Sesión Activa Inicial ─────────────── */
    async function verificarSesionPrevia() {
        try {
            const res = await fetch('backend/auth/session.php', {
                credentials: 'same-origin',
                headers: { 'Accept': 'application/json' }
            });
            if (!res.ok) return;

            const session = await res.json();
            if (session && session.success && session.autenticado) {
                const idRol = Number(session.id_rol);

                if (isPortalFuncionarios) {
                    if (idRol === 4) {
                        // Cliente autenticado intentando entrar a funcionarios: denegación controlada
                        mostrarAccesoDenegadoCliente();
                        return;
                    } else if ([1, 2, 3].includes(idRol)) {
                        showAlert('Sesión activa detectada. Ingresando a tu panel...', 'success');
                        setTimeout(() => {
                            window.location.href = ROLE_PANELS[idRol];
                        }, 400);
                        return;
                    }
                } else {
                    // Portal general o Portal de Tutores
                    if (idRol === 4) {
                        const targetUrl = (redirectParam === 'agendar.html') ? 'agendar.html' : 'panel-cliente.html';
                        showAlert('Sesión activa de tutor detectada. Redirigiendo...', 'success');
                        setTimeout(() => {
                            window.location.href = targetUrl;
                        }, 400);
                    } else if ([1, 2, 3].includes(idRol)) {
                        showAlert('Sesión activa de funcionario detectada. Redirigiendo...', 'success');
                        setTimeout(() => {
                            window.location.href = ROLE_PANELS[idRol];
                        }, 400);
                    }
                }
            }
        } catch (e) {
            // Error silencioso: el usuario puede iniciar sesión manualmente
        }
    }

    verificarSesionPrevia();

    /* ── 1. Mostrar / Ocultar Contraseña ─────────────────────── */
    if (toggleBtn && passwordInput) {
        toggleBtn.addEventListener('click', () => {
            const isCurrentlyPassword = passwordInput.type === 'password';
            passwordInput.type = isCurrentlyPassword ? 'text' : 'password';

            const newLabel = isCurrentlyPassword ? 'Ocultar contraseña' : 'Mostrar contraseña';
            toggleBtn.setAttribute('aria-label', newLabel);
            toggleBtn.setAttribute('aria-pressed', isCurrentlyPassword ? 'true' : 'false');
            toggleBtn.innerHTML = isCurrentlyPassword ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
        });
    }

    /* ── 2. Funciones de Validación Individual ──────────────── */
    function validateEmailField() {
        if (!emailInput) return true;
        const val = emailInput.value.trim();

        if (!val) {
            showFieldError(emailInput, errorEmail, 'Ingresa tu correo electrónico.');
            return false;
        }
        if (!isValidEmail(val)) {
            showFieldError(emailInput, errorEmail, 'Ingresa un correo electrónico válido.');
            return false;
        }
        clearFieldError(emailInput, errorEmail);
        return true;
    }

    function validatePasswordField() {
        if (!passwordInput) return true;
        const val = passwordInput.value;

        if (!val) {
            showFieldError(passwordInput, errorPassword, 'Ingresa tu contraseña.');
            return false;
        }
        clearFieldError(passwordInput, errorPassword);
        return true;
    }

    /* ── 3. Validación en Tiempo Real (Input & Blur) ─────────── */
    if (emailInput) {
        emailInput.addEventListener('input', () => {
            hideAlert();
            if (emailInput.classList.contains('is-invalid')) {
                const val = emailInput.value.trim();
                if (val && isValidEmail(val)) {
                    clearFieldError(emailInput, errorEmail);
                }
            }
        });

        emailInput.addEventListener('blur', () => {
            if (emailInput.value.trim().length > 0) {
                validateEmailField();
            }
        });
    }

    if (passwordInput) {
        passwordInput.addEventListener('input', () => {
            hideAlert();
            if (passwordInput.classList.contains('is-invalid')) {
                if (passwordInput.value.length > 0) {
                    clearFieldError(passwordInput, errorPassword);
                }
            }
        });

        passwordInput.addEventListener('blur', () => {
            if (passwordInput.value.length > 0) {
                validatePasswordField();
            }
        });
    }

    /* ── 4. Envío del Formulario y Conexión Backend ─────────── */
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();

            hideAlert();
            clearFieldError(emailInput, errorEmail);
            clearFieldError(passwordInput, errorPassword);

            const isEmailValid = validateEmailField();
            const isPasswordValid = validatePasswordField();

            if (!isEmailValid) {
                if (emailInput) emailInput.focus();
                return;
            }

            if (!isPasswordValid) {
                if (passwordInput) passwordInput.focus();
                return;
            }

            // Bloquear botón durante la petición
            const originalBtnText = submitBtn ? submitBtn.textContent : 'Iniciar sesión';
            if (submitBtn) {
                submitBtn.textContent = 'Iniciando sesión...';
                submitBtn.disabled = true;
                submitBtn.classList.add('is-disabled');
            }

            const payload = {
                email: emailInput.value.trim(),
                password: passwordInput.value
            };

            try {
                const response = await fetch('backend/auth/login.php', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });

                const data = await response.json();

                if (response.ok && data.success) {
                    const idRol = Number(data.usuario?.id_rol || data.id_rol);

                    // A. Flujo Portal Funcionarios
                    if (isPortalFuncionarios) {
                        if (idRol === 4) {
                            if (submitBtn) {
                                submitBtn.textContent = originalBtnText;
                                submitBtn.disabled = false;
                                submitBtn.classList.remove('is-disabled');
                            }
                            mostrarAccesoDenegadoCliente();
                            return;
                        } else if ([1, 2, 3].includes(idRol)) {
                            showAlert('Inicio de sesión exitoso. Redirigiendo...', 'success');
                            setTimeout(() => {
                                window.location.href = ROLE_PANELS[idRol];
                            }, 400);
                            return;
                        }
                    }

                    // B. Flujo General / Portal de Tutores
                    showAlert('Inicio de sesión exitoso. Redirigiendo...', 'success');
                    let targetUrl = ROLE_PANELS[idRol] || data.redirect || 'panel-cliente.html';

                    // Si venía desde agendar.html o panel-cliente.html y es tutor cliente, permitir retorno seguro
                    if (idRol === 4 && (redirectParam === 'agendar.html' || redirectParam === 'panel-cliente.html')) {
                        targetUrl = redirectParam;
                    }

                    setTimeout(() => {
                        window.location.href = targetUrl;
                    }, 400);

                } else {
                    if (submitBtn) {
                        submitBtn.textContent = originalBtnText;
                        submitBtn.disabled = false;
                        submitBtn.classList.remove('is-disabled');
                    }
                    const errorMsg = data.message || 'Correo o contraseña incorrectos.';
                    showAlert(errorMsg, 'error');
                }

            } catch (error) {
                if (submitBtn) {
                    submitBtn.textContent = originalBtnText;
                    submitBtn.disabled = false;
                    submitBtn.classList.remove('is-disabled');
                }
                showAlert('No fue posible conectar con el servidor. Verifica que Apache y MySQL estén iniciados.', 'error');
            }
        });
    }

    /* ── 5. Denegación Controlada para Clientes en Portal Funcionarios ── */
    function mostrarAccesoDenegadoCliente() {
        const denialHtml = `
            <div style="width: 100%;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px; font-weight:700;">
                    <span>⚠️ Acceso no autorizado</span>
                </div>
                <div style="font-size:0.88rem; line-height:1.45; margin-bottom:12px;">
                    Esta cuenta corresponde a un <strong>Tutor de Mascotas</strong>. No tienes permisos para acceder al Portal de Funcionarios.
                </div>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <a href="panel-cliente.html" style="display:inline-flex; align-items:center; justify-content:center; background:#C63C32; color:#fff; padding:6px 14px; border-radius:4px; font-size:0.82rem; font-weight:600; text-decoration:none;">
                        Ir a mi Portal de Tutor
                    </a>
                    <button type="button" id="btn-logout-denial" style="background:#FAF7F0; color:#26364A; border:1px solid #D8CDBB; padding:6px 12px; border-radius:4px; font-size:0.82rem; cursor:pointer; font-weight:600;">
                        Cerrar sesión
                    </button>
                </div>
            </div>
        `;
        showAlert(denialHtml, 'error', true);

        const btnLogout = document.getElementById('btn-logout-denial');
        if (btnLogout) {
            btnLogout.addEventListener('click', async () => {
                try {
                    await fetch('backend/auth/logout.php', { method: 'POST', credentials: 'same-origin' });
                } catch (e) {}
                window.location.href = 'login.html';
            });
        }
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('is-disabled');
        }
    }

    /* ── 6. Helper Functions de Errores y Alertas ─────────────── */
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

    function showAlert(content, type = 'error', isHtml = false) {
        if (!alertBox) return;

        alertBox.className = `alert alert-${type}`;
        if (isHtml) {
            alertBox.innerHTML = content;
        } else {
            alertBox.textContent = content;
        }
        alertBox.style.display = 'flex';
    }

    function hideAlert() {
        if (alertBox) {
            alertBox.style.display = 'none';
            alertBox.textContent = '';
        }
    }

    function isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }
});
