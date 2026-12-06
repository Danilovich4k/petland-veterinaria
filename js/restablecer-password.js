/**
 * Pet Land — Restablecer Contraseña Script
 * Manejo del formulario de actualización de contraseña con token de verificación.
 * Conecta con backend/auth/reset_password.php validando la política de contraseñas de Pet Land.
 */

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('form-restablecer');
    const alertBox = document.getElementById('restablecer-alert');
    const submitBtn = document.getElementById('btn-restablecer') || (form ? form.querySelector('button[type="submit"]') : null);
    const successActionWrap = document.getElementById('success-action-wrap');
    const footerLoginLink = document.getElementById('footer-login-link');

    const newPassInput = document.getElementById('new_password');
    const confirmPassInput = document.getElementById('confirm_password');
    const togglePassBtn = document.getElementById('toggle-password');
    const toggleConfirmBtn = document.getElementById('toggle-confirm');

    const errorNewPass = document.getElementById('error-new-password');
    const errorConfirmPass = document.getElementById('error-confirm-password');

    // Requisitos de la política de contraseñas
    const reqLen = document.getElementById('req-len');
    const reqUpper = document.getElementById('req-upper');
    const reqLower = document.getElementById('req-lower');
    const reqNum = document.getElementById('req-num');
    const reqSpec = document.getElementById('req-spec');

    const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_CLOSED_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

    // 1. Obtener Token de la URL (?token=...)
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token') ? urlParams.get('token').trim() : '';

    if (!token) {
        showAlert('El enlace de recuperación no es válido o ha expirado. Por favor solicita una nueva recuperación.', 'error');
        if (form) form.style.display = 'none';
        return;
    }

    // Toggle visibilidad contraseña
    setupToggle(togglePassBtn, newPassInput);
    setupToggle(toggleConfirmBtn, confirmPassInput);

    function setupToggle(btn, input) {
        if (!btn || !input) return;
        btn.addEventListener('click', () => {
            const isPassword = input.type === 'password';
            input.type = isPassword ? 'text' : 'password';
            btn.setAttribute('aria-label', isPassword ? 'Ocultar contraseña' : 'Mostrar contraseña');
            btn.setAttribute('aria-pressed', isPassword ? 'true' : 'false');
            btn.innerHTML = isPassword ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
        });
    }

    // Validación en tiempo real de política de contraseñas
    if (newPassInput) {
        newPassInput.addEventListener('input', () => {
            hideAlert();
            updatePolicyChecklist(newPassInput.value);
            if (newPassInput.classList.contains('is-invalid')) {
                if (validatePasswordPolicy(newPassInput.value)) {
                    clearFieldError(newPassInput, errorNewPass);
                }
            }
        });
    }

    if (confirmPassInput) {
        confirmPassInput.addEventListener('input', () => {
            hideAlert();
            if (confirmPassInput.classList.contains('is-invalid')) {
                if (confirmPassInput.value === newPassInput.value) {
                    clearFieldError(confirmPassInput, errorConfirmPass);
                }
            }
        });
    }

    function updatePolicyChecklist(pass) {
        const lenValid = pass.length >= 8 && pass.length <= 128;
        const upperValid = /[A-Z]/.test(pass);
        const lowerValid = /[a-z]/.test(pass);
        const numValid = /[0-9]/.test(pass);
        const specValid = /[^A-Za-z0-9]/.test(pass);

        setReqStatus(reqLen, lenValid);
        setReqStatus(reqUpper, upperValid);
        setReqStatus(reqLower, lowerValid);
        setReqStatus(reqNum, numValid);
        setReqStatus(reqSpec, specValid);
    }

    function setReqStatus(elem, isValid) {
        if (!elem) return;
        if (isValid) {
            elem.classList.add('req-valid');
        } else {
            elem.classList.remove('req-valid');
        }
    }

    function validatePasswordPolicy(pass) {
        if (!pass || pass.trim() === '') return false;
        const lenValid = pass.length >= 8 && pass.length <= 128;
        const upperValid = /[A-Z]/.test(pass);
        const lowerValid = /[a-z]/.test(pass);
        const numValid = /[0-9]/.test(pass);
        const specValid = /[^A-Za-z0-9]/.test(pass);
        return lenValid && upperValid && lowerValid && numValid && specValid;
    }

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();

            hideAlert();
            clearFieldError(newPassInput, errorNewPass);
            clearFieldError(confirmPassInput, errorConfirmPass);

            const passVal = newPassInput ? newPassInput.value : '';
            const confirmVal = confirmPassInput ? confirmPassInput.value : '';

            if (!passVal) {
                showFieldError(newPassInput, errorNewPass, 'Ingresa tu nueva contraseña.');
                newPassInput.focus();
                return;
            }

            if (!validatePasswordPolicy(passVal)) {
                showFieldError(newPassInput, errorNewPass, 'La contraseña no cumple con los requisitos de seguridad.');
                newPassInput.focus();
                return;
            }

            if (passVal !== confirmVal) {
                showFieldError(confirmPassInput, errorConfirmPass, 'Las contraseñas no coinciden.');
                confirmPassInput.focus();
                return;
            }

            const originalBtnText = submitBtn ? submitBtn.textContent : 'CAMBIAR CONTRASEÑA';
            if (submitBtn) {
                submitBtn.textContent = 'Actualizando contraseña...';
                submitBtn.disabled = true;
                submitBtn.classList.add('is-disabled');
            }

            const payload = {
                token: token,
                new_password: passVal
            };

            try {
                const response = await fetch('backend/auth/reset_password.php', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });

                const data = await response.json().catch(() => ({}));

                if (response.ok && data.success) {
                    showAlert('Tu contraseña fue actualizada correctamente. Ya puedes iniciar sesión con tu nueva contraseña.', 'success');
                    if (form) form.style.display = 'none';
                    if (footerLoginLink) footerLoginLink.style.display = 'none';
                    if (successActionWrap) successActionWrap.style.display = 'block';
                } else {
                    const errorMsg = data.message || 'El enlace de recuperación no es válido o ha expirado.';
                    showAlert(errorMsg, 'error');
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
});
