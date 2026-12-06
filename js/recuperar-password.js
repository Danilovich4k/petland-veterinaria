/**
 * Pet Land — Recuperar Contraseña Script
 * Manejo accesible del formulario de solicitud de recuperación de contraseña.
 * Conecta con backend/auth/forgot_password.php garantizando protección anti-enumeración
 * y despliegue del modo demostración controlado para entorno local de evaluación.
 */

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('form-recuperar');
    const alertBox = document.getElementById('recuperar-alert');
    const submitBtn = document.getElementById('btn-recuperar') || (form ? form.querySelector('button[type="submit"]') : null);
    const emailInput = document.getElementById('email');
    const errorEmail = document.getElementById('error-email');

    if (emailInput) {
        emailInput.addEventListener('input', () => {
            hideAlert();
            hideDemoBox();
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

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();

            hideAlert();
            hideDemoBox();
            clearFieldError(emailInput, errorEmail);

            const isEmailValid = validateEmailField();
            if (!isEmailValid) {
                if (emailInput) emailInput.focus();
                return;
            }

            const originalBtnText = submitBtn ? submitBtn.textContent : 'ENVIAR SOLICITUD';
            if (submitBtn) {
                submitBtn.textContent = 'Enviando solicitud...';
                submitBtn.disabled = true;
                submitBtn.classList.add('is-disabled');
            }

            const payload = {
                email: emailInput.value.trim()
            };

            try {
                const response = await fetch('backend/auth/forgot_password.php', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });

                const data = await response.json().catch(() => ({}));

                if (response.status === 429) {
                    showAlert('Has realizado demasiadas solicitudes en poco tiempo. Por favor espera unas horas antes de intentar nuevamente.', 'warning');
                } else if (response.ok && data.success) {
                    showAlert(data.message || 'Si el correo se encuentra registrado en Pet Land, recibirás instrucciones para recuperar tu contraseña.', 'success');
                    if (emailInput) {
                        emailInput.value = '';
                    }

                    // Manejo del Modo Demostración Local (DEMO MODE)
                    if (data.demo_mode && data.demo_link) {
                        renderDemoBox(data.demo_link);
                    }

                } else if (response.status === 400) {
                    showAlert(data.message || 'Por favor ingresa un correo electrónico válido.', 'error');
                } else {
                    showAlert(data.message || 'Ocurrió un error al procesar tu solicitud. Por favor intenta más tarde.', 'error');
                }

            } catch (error) {
                showAlert('No fue posible conectar con el servidor. Verifica que Apache y MySQL estén iniciados.', 'error');
            } finally {
                if (submitBtn) {
                    submitBtn.textContent = originalBtnText;
                    submitBtn.disabled = false;
                    submitBtn.classList.remove('is-disabled');
                }
            }
        });
    }

    function renderDemoBox(demoLink) {
        let demoBox = document.getElementById('demo-mode-box');
        if (!demoBox) {
            demoBox = document.createElement('div');
            demoBox.id = 'demo-mode-box';
            demoBox.className = 'demo-mode-box';
            if (form && form.parentNode) {
                form.parentNode.insertBefore(demoBox, form.nextSibling);
            }
        }

        demoBox.innerHTML = `
            <div class="demo-badge">MODO DEMOSTRACIÓN LOCAL</div>
            <p class="demo-msg">Modo demostración: enlace de recuperación disponible para la evaluación.</p>
            <div class="demo-actions">
                <a href="${demoLink}" class="btn-demo-open">ABRIR RECUPERACIÓN</a>
                <button type="button" class="btn-demo-copy" id="btn-copy-demo">COPIAR ENLACE</button>
            </div>
            <div id="demo-copy-alert" class="demo-feedback" style="display:none;">¡Enlace copiado al portapapeles!</div>
        `;
        demoBox.style.display = 'block';

        const copyBtn = document.getElementById('btn-copy-demo');
        if (copyBtn) {
            copyBtn.addEventListener('click', () => {
                const fullUrl = new URL(demoLink, window.location.href).href;
                navigator.clipboard.writeText(fullUrl).then(() => {
                    const fb = document.getElementById('demo-copy-alert');
                    if (fb) {
                        fb.style.display = 'block';
                        setTimeout(() => { fb.style.display = 'none'; }, 3000);
                    }
                }).catch(() => {
                    alert('Enlace DEMO: ' + fullUrl);
                });
            });
        }
    }

    function hideDemoBox() {
        const demoBox = document.getElementById('demo-mode-box');
        if (demoBox) {
            demoBox.style.display = 'none';
        }
    }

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

    function showAlert(content, type = 'error') {
        if (!alertBox) return;

        alertBox.className = `alert alert-${type}`;
        alertBox.textContent = content;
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
