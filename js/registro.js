/**
 * Pet Land — Registro Script
 * Validación frontend accesible con Módulo 11 (RUT chileno), validación de teléfono nacional,
 * medidor en tiempo real de seguridad de contraseña y preparación para conexión al backend.
 */

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('form-registro');
    const alertBox = document.getElementById('registro-alert');
    const submitBtn = document.getElementById('btn-registro') || (form ? form.querySelector('button[type="submit"]') : null);

    const fields = {
        nombre: {
            input: document.getElementById('nombre'),
            error: document.getElementById('error-nombre')
        },
        apellido: {
            input: document.getElementById('apellido'),
            error: document.getElementById('error-apellido')
        },
        rut: {
            input: document.getElementById('rut'),
            error: document.getElementById('error-rut')
        },
        telefono: {
            input: document.getElementById('telefono'),
            error: document.getElementById('error-telefono')
        },
        email: {
            input: document.getElementById('email'),
            error: document.getElementById('error-email')
        },
        password: {
            input: document.getElementById('password'),
            error: document.getElementById('error-password')
        },
        confirm: {
            input: document.getElementById('confirm-password'),
            error: document.getElementById('error-confirm-password')
        }
    };

    const strengthContainer = document.getElementById('password-strength');
    const strengthFill = document.getElementById('strength-fill');
    const strengthText = document.getElementById('strength-text');

    const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_CLOSED_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

    /* ── 1. Mostrar / Ocultar Contraseña ─────────────────────── */
    document.querySelectorAll('.password-toggle[data-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
            const inputId = btn.getAttribute('data-toggle');
            const input = document.getElementById(inputId);
            if (!input) return;

            const isCurrentlyPassword = input.type === 'password';
            input.type = isCurrentlyPassword ? 'text' : 'password';

            const newLabel = isCurrentlyPassword ? 'Ocultar contraseña' : 'Mostrar contraseña';
            btn.setAttribute('aria-label', newLabel);
            btn.setAttribute('aria-pressed', isCurrentlyPassword ? 'true' : 'false');
            btn.innerHTML = isCurrentlyPassword ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
        });
    });

    /* ── 2. Funciones de Validación Individual ──────────────── */
    function validateField(key) {
        const item = fields[key];
        if (!item || !item.input) return true;

        const val = item.input.value;
        const valTrimmed = val.trim();

        switch (key) {
            case 'nombre':
                if (!valTrimmed) {
                    showFieldError(item.input, item.error, 'Ingresa tu nombre.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            case 'apellido':
                if (!valTrimmed) {
                    showFieldError(item.input, item.error, 'Ingresa tu apellido.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            case 'rut':
                if (!valTrimmed) {
                    showFieldError(item.input, item.error, 'Ingresa tu RUT.');
                    return false;
                }
                if (!validateRut(valTrimmed)) {
                    showFieldError(item.input, item.error, 'El RUT ingresado no es válido.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            case 'telefono':
                if (!valTrimmed) {
                    showFieldError(item.input, item.error, 'Ingresa tu número de teléfono.');
                    return false;
                }
                if (!isValidChileanPhone(valTrimmed)) {
                    showFieldError(item.input, item.error, 'Ingresa un teléfono válido.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            case 'email':
                if (!valTrimmed) {
                    showFieldError(item.input, item.error, 'Ingresa tu correo electrónico.');
                    return false;
                }
                if (!isValidEmail(valTrimmed)) {
                    showFieldError(item.input, item.error, 'Ingresa un correo electrónico válido.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            case 'password':
                if (!val) {
                    showFieldError(item.input, item.error, 'Ingresa una contraseña.');
                    return false;
                }
                if (val.trim().length === 0) {
                    showFieldError(item.input, item.error, 'La contraseña no puede estar vacía ni compuesta solo por espacios.');
                    return false;
                }
                if (val.length < 8 || val.length > 128) {
                    showFieldError(item.input, item.error, 'La contraseña debe tener entre 8 y 128 caracteres.');
                    return false;
                }
                if (!/[A-Z]/.test(val) || !/[a-z]/.test(val) || !/\d/.test(val) || !/[^A-Za-z0-9]/.test(val)) {
                    showFieldError(item.input, item.error, 'La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un carácter especial.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            case 'confirm':
                const pwdVal = fields.password.input ? fields.password.input.value : '';
                if (!val) {
                    showFieldError(item.input, item.error, 'Confirma tu contraseña.');
                    return false;
                }
                if (val !== pwdVal) {
                    showFieldError(item.input, item.error, 'Las contraseñas no coinciden.');
                    return false;
                }
                clearFieldError(item.input, item.error);
                return true;

            default:
                return true;
        }
    }

    /* ── 3. Eventos en Tiempo Real (Input & Blur) ────────────── */
    // RUT: Formateo no destructivo al salir y limpieza de error
    if (fields.rut.input) {
        fields.rut.input.addEventListener('input', () => {
            if (fields.rut.input.classList.contains('is-invalid')) {
                const raw = fields.rut.input.value.trim();
                if (raw && validateRut(raw)) {
                    clearFieldError(fields.rut.input, fields.rut.error);
                }
            }
            hideAlert();
        });

        fields.rut.input.addEventListener('blur', () => {
            const raw = fields.rut.input.value.trim();
            if (raw.length >= 2) {
                if (validateRut(raw)) {
                    fields.rut.input.value = formatRut(raw);
                    clearFieldError(fields.rut.input, fields.rut.error);
                } else {
                    showFieldError(fields.rut.input, fields.rut.error, 'El RUT ingresado no es válido.');
                }
            }
        });
    }

    // Contraseña y Medidor de Seguridad
    if (fields.password.input) {
        fields.password.input.addEventListener('input', () => {
            const pwd = fields.password.input.value;
            updatePasswordStrength(pwd);

            if (fields.password.input.classList.contains('is-invalid')) {
                if (pwd.trim().length > 0 && pwd.length >= 8 && pwd.length <= 128 &&
                    /[A-Z]/.test(pwd) && /[a-z]/.test(pwd) && /\d/.test(pwd) && /[^A-Za-z0-9]/.test(pwd)) {
                    clearFieldError(fields.password.input, fields.password.error);
                }
            }

            if (fields.confirm.input && fields.confirm.input.value) {
                if (pwd === fields.confirm.input.value) {
                    clearFieldError(fields.confirm.input, fields.confirm.error);
                }
            }
            hideAlert();
        });

        fields.password.input.addEventListener('blur', () => {
            if (fields.password.input.value.length > 0) {
                validateField('password');
            }
        });
    }

    // Confirmación de Contraseña
    if (fields.confirm.input) {
        fields.confirm.input.addEventListener('input', () => {
            const pwd = fields.password.input ? fields.password.input.value : '';
            const conf = fields.confirm.input.value;

            if (fields.confirm.input.classList.contains('is-invalid')) {
                if (conf === pwd) {
                    clearFieldError(fields.confirm.input, fields.confirm.error);
                }
            }
            hideAlert();
        });

        fields.confirm.input.addEventListener('blur', () => {
            if (fields.confirm.input.value.length > 0) {
                validateField('confirm');
            }
        });
    }

    // Resto de campos (Nombre, Apellido, Teléfono, Correo)
    ['nombre', 'apellido', 'telefono', 'email'].forEach(key => {
        const item = fields[key];
        if (item && item.input) {
            item.input.addEventListener('input', () => {
                if (item.input.classList.contains('is-invalid')) {
                    validateField(key);
                }
                hideAlert();
            });

            item.input.addEventListener('blur', () => {
                if (item.input.value.trim().length > 0) {
                    validateField(key);
                }
            });
        }
    });

    /* ── 4. Envío del Formulario ────────────────────────────── */
    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();

            hideAlert();
            Object.values(fields).forEach(({ input, error }) => clearFieldError(input, error));

            let firstInvalid = null;

            // Validar todos los campos en orden
            const keysToValidate = ['nombre', 'apellido', 'rut', 'telefono', 'email', 'password', 'confirm'];
            for (const key of keysToValidate) {
                const isValid = validateField(key);
                if (!isValid && !firstInvalid) {
                    firstInvalid = fields[key].input;
                }
            }

            // Si hay algún error, detener el proceso y enfocar el primer campo inválido
            if (firstInvalid) {
                if (submitBtn) {
                    submitBtn.textContent = 'Crear cuenta';
                    submitBtn.disabled = false;
                }
                showAlert('Por favor corrige los campos indicados para continuar.', 'error');
                firstInvalid.focus();
                return;
            }

            // Normalizar formato de RUT tras validación exitosa
            const rawRut = fields.rut.input ? fields.rut.input.value.trim() : '';
            const rutFormateado = formatRut(rawRut) || rawRut;
            if (fields.rut.input) {
                fields.rut.input.value = rutFormateado;
            }

            // Preparar payload de datos
            const payload = {
                nombre: fields.nombre.input ? fields.nombre.input.value.trim() : '',
                apellido: fields.apellido.input ? fields.apellido.input.value.trim() : '',
                rut: rutFormateado,
                telefono: fields.telefono.input ? fields.telefono.input.value.trim() : '',
                email: fields.email.input ? fields.email.input.value.trim() : '',
                password: fields.password.input ? fields.password.input.value : '',
                confirm: fields.confirm.input ? fields.confirm.input.value : ''
            };

            // Estado visual de carga
            if (submitBtn) {
                submitBtn.textContent = 'Creando cuenta...';
                submitBtn.disabled = true;
                submitBtn.style.opacity = '0.7';
            }

            fetch('backend/auth/register.php', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(payload),
                credentials: 'same-origin'
            })
            .then(async response => {
                const data = await response.json().catch(() => null);
                if (!response.ok || !data || !data.success) {
                    const errorMsg = (data && data.message) ? data.message : 'No fue posible crear la cuenta. Inténtalo nuevamente.';
                    throw new Error(errorMsg);
                }
                return data;
            })
            .then(data => {
                showAlert(
                    '<strong class="alert-title">¡Registro exitoso!</strong>' +
                    `<span class="alert-desc">${data.message || 'Cuenta creada correctamente. Redirigiendo a tu panel...'}</span>`,
                    'success',
                    true
                );

                if (submitBtn) {
                    submitBtn.textContent = '¡Listo! Redirigiendo...';
                }

                setTimeout(() => {
                    window.location.href = data.redirect || 'panel-cliente.html';
                }, 1200);
            })
            .catch(err => {
                if (submitBtn) {
                    submitBtn.textContent = 'Crear cuenta';
                    submitBtn.disabled = false;
                    submitBtn.style.opacity = '1';
                }

                showAlert(err.message || 'No fue posible crear la cuenta. Inténtalo nuevamente.', 'error');
            });
        });
    }

    /* ── 5. Helper Functions de Errores y Alertas ─────────────── */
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

    function showAlert(content, type = 'error', isHTML = false) {
        if (!alertBox) return;

        alertBox.className = `alert alert-${type}`;
        if (isHTML) {
            alertBox.innerHTML = content;
        } else {
            alertBox.textContent = content;
        }
        alertBox.style.display = 'flex';
    }

    function hideAlert() {
        if (alertBox) {
            alertBox.style.display = 'none';
            alertBox.innerHTML = '';
        }
    }

    function isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }

    /* ── 6. Algoritmo RUT Chileno (Módulo 11) ─────────────────── */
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

    /* ── 7. Validación de Teléfono Chileno ────────────────────── */
    function isValidChileanPhone(phoneRaw) {
        if (!phoneRaw) return false;
        const clean = phoneRaw.replace(/[\s\-\(\)\.]/g, '');
        return /^(\+?56)?[2-9]\d{8}$/.test(clean);
    }

    /* ── 8. Indicador Visual de Seguridad de Contraseña ──────── */
    function updatePasswordStrength(pwd) {
        if (!strengthContainer || !strengthFill || !strengthText) return;

        if (!pwd || pwd.length === 0) {
            strengthContainer.style.display = '';
            strengthContainer.className = 'password-strength-box-jp is-hidden';
            strengthText.innerHTML = '&nbsp;';
            return;
        }

        strengthContainer.style.display = '';

        if (pwd.trim().length === 0) {
            strengthContainer.className = 'password-strength-box-jp is-visible weak';
            strengthText.textContent = 'Seguridad: Débil (no puede contener solo espacios)';
            return;
        }

        if (pwd.length < 8) {
            strengthContainer.className = 'password-strength-box-jp is-visible weak';
            strengthText.textContent = 'Seguridad: Débil (mínimo 8 caracteres)';
            return;
        }

        if (pwd.length > 128) {
            strengthContainer.className = 'password-strength-box-jp is-visible weak';
            strengthText.textContent = 'Seguridad: Débil (máximo 128 caracteres)';
            return;
        }

        const missing = [];
        if (!/[A-Z]/.test(pwd)) missing.push('mayúscula');
        if (!/[a-z]/.test(pwd)) missing.push('minúscula');
        if (!/\d/.test(pwd)) missing.push('número');
        if (!/[^A-Za-z0-9]/.test(pwd)) missing.push('carácter especial');

        if (missing.length > 0) {
            strengthContainer.className = 'password-strength-box-jp is-visible weak';
            strengthText.textContent = 'Seguridad: Débil (falta ' + missing.join(', ') + ')';
            return;
        }

        let score = 0;
        if (pwd.length >= 10) score++;
        if (pwd.length >= 14) score++;

        if (score >= 2) {
            strengthContainer.className = 'password-strength-box-jp is-visible strong';
            strengthText.textContent = 'Seguridad: Muy buena';
        } else if (score >= 1) {
            strengthContainer.className = 'password-strength-box-jp is-visible strong';
            strengthText.textContent = 'Seguridad: Buena';
        } else {
            strengthContainer.className = 'password-strength-box-jp is-visible medium';
            strengthText.textContent = 'Seguridad: Media';
        }
    }
});
