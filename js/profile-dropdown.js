/**
 * Pet Land — Controlador del Menú Desplegable de Perfil y Modal "Mi Perfil"
 * Compatible con paneles: Administrador, Recepcionista, Veterinario y Cliente.
 */

(function () {
  "use strict";

  let currentUserData = null;

  /**
   * Obtiene la sesión activa desde backend/auth/session.php
   */
  async function fetchSessionData() {
    if (currentUserData) return currentUserData;
    try {
      const res = await fetch("backend/auth/session.php", { credentials: "same-origin" });
      const data = await res.json();
      if (data && (data.success || data.autenticado || data.authenticated)) {
        currentUserData = data.usuario || data.user || data.data || {};
        return currentUserData;
      }
    } catch (e) {
      console.warn("[PetLand] No se pudo obtener sesión para modal de perfil:", e);
    }
    return null;
  }

  /**
   * Inicializa el componente de perfil (Dropdown + Modal)
   */
  function initProfileComponent() {
    const wrapper = document.querySelector(".topbar-user-dropdown-wrapper");
    if (!wrapper) return;

    const btn = wrapper.querySelector(".topbar-user-btn");
    const menu = wrapper.querySelector(".topbar-user-menu");
    const menuItemPerfil = wrapper.querySelector('[id$="-menu-perfil"]');
    const menuItemLogout = wrapper.querySelector('[id$="-menu-logout"]');

    if (!btn || !menu) return;

    // Toggle dropdown
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      const isActive = wrapper.classList.contains("active");
      closeAllDropdowns();
      if (!isActive) {
        wrapper.classList.add("active");
        btn.setAttribute("aria-expanded", "true");
      }
    });

    // Cerrar al hacer clic fuera
    document.addEventListener("click", function (e) {
      if (!wrapper.contains(e.target)) {
        wrapper.classList.remove("active");
        btn.setAttribute("aria-expanded", "false");
      }
    });

    // Cerrar con Escape
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        wrapper.classList.remove("active");
        btn.setAttribute("aria-expanded", "false");
        closeProfileModal();
      }
    });

    // Acción: Mi Perfil (Navega a la sección del perfil según el rol o abre el modal)
    if (menuItemPerfil) {
      menuItemPerfil.addEventListener("click", async function (e) {
        e.preventDefault();
        e.stopPropagation();
        wrapper.classList.remove("active");
        btn.setAttribute("aria-expanded", "false");

        if (typeof window.cambiarSeccionCliente === "function" && document.getElementById("seccion-perfil")) {
          window.cambiarSeccionCliente("seccion-perfil");
        } else if (typeof window.cambiarSeccionRecepcionista === "function" && document.getElementById("seccion-perfil")) {
          window.cambiarSeccionRecepcionista("seccion-perfil");
        } else if (typeof window.cambiarSeccionVeterinario === "function" && document.getElementById("seccion-perfil")) {
          window.cambiarSeccionVeterinario("seccion-perfil");
        } else {
          await openProfileModal();
        }
      });
    }

    // Acción: Cerrar Sesión
    if (menuItemLogout) {
      menuItemLogout.addEventListener("click", async function (e) {
        e.preventDefault();
        e.stopPropagation();
        wrapper.classList.remove("active");
        btn.setAttribute("aria-expanded", "false");
        await ejecutarLogout();
      });
    }

    // Acción: Click en tarjeta de usuario del sidebar (Administrador)
    const adminUserCard = document.querySelector(".admin-user-card");
    if (adminUserCard) {
      adminUserCard.style.cursor = "pointer";
      adminUserCard.title = "Ver mi perfil";
      adminUserCard.addEventListener("click", async function (e) {
        e.preventDefault();
        e.stopPropagation();
        await openProfileModal();
      });
    }

    // Modal listeners
    setupModalListeners();
  }

  function closeAllDropdowns() {
    document.querySelectorAll(".topbar-user-dropdown-wrapper").forEach(function (w) {
      w.classList.remove("active");
      const b = w.querySelector(".topbar-user-btn");
      if (b) b.setAttribute("aria-expanded", "false");
    });
  }

  /**
   * Abre y popula dinámicamente el modal "Mi Perfil"
   */
  async function openProfileModal() {
    const backdrop = document.getElementById("modal-mi-perfil-backdrop");
    if (!backdrop) return;

    const sessionUser = await fetchSessionData();

    // Obtener datos desde sesión o desde elementos del DOM existentes
    let nombre = "";
    let apellido = "";
    let email = "";
    let rol = "";

    if (sessionUser) {
      nombre = sessionUser.nombre || "";
      apellido = sessionUser.apellido || "";
      email = sessionUser.email || sessionUser.correo || "";
      rol = sessionUser.rol || sessionUser.nombre_rol || "";
      
      if (!rol && sessionUser.id_rol) {
        const rolesMap = {
          1: "Administrador",
          2: "Recepcionista",
          3: "Médico Veterinario",
          4: "Tutor de Mascotas"
        };
        rol = rolesMap[Number(sessionUser.id_rol)] || "Usuario";
      }
    }

    // Fallbacks desde DOM
    if (!nombre) {
      const domName = document.querySelector(".topbar-user-name") || document.querySelector(".admin-user-chip-name");
      if (domName && domName.textContent) {
        nombre = domName.textContent.trim();
      }
    }
    if (!rol) {
      const domRole = document.querySelector(".topbar-user-role") || document.querySelector(".admin-user-chip-role");
      if (domRole && domRole.textContent) {
        rol = domRole.textContent.trim();
      }
    }

    const nombreCompleto = (nombre + (apellido ? " " + apellido : "")).trim() || "Usuario Pet Land";
    const iniciales = (
      (nombre.charAt(0) || "P") + (apellido.charAt(0) || (nombre.charAt(1) || "L"))
    ).toUpperCase();

    // Actualizar campos del modal
    const avatarEl = document.getElementById("modal-perfil-avatar");
    const nameEl = document.getElementById("modal-perfil-nombre");
    const roleTagEl = document.getElementById("modal-perfil-rol");
    const nameFullEl = document.getElementById("modal-perfil-nombre-full");
    const emailEl = document.getElementById("modal-perfil-email");
    const roleDescEl = document.getElementById("modal-perfil-rol-desc");
    const estadoEl = document.getElementById("modal-perfil-estado");

    if (avatarEl) avatarEl.textContent = iniciales;
    if (nameEl) nameEl.textContent = nombreCompleto;
    if (roleTagEl) roleTagEl.textContent = rol || "Usuario";
    if (nameFullEl) nameFullEl.textContent = nombreCompleto;
    if (emailEl) emailEl.textContent = email || "No disponible";
    if (roleDescEl) roleDescEl.textContent = rol || "Usuario";

    if (estadoEl) {
      const rawEstado = (sessionUser && (sessionUser.estado || sessionUser.status)) || "activo";
      const estadoCap = rawEstado.charAt(0).toUpperCase() + rawEstado.slice(1).toLowerCase();
      estadoEl.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;background:#EBF2E8;color:#65745A;padding:2px 10px;border-radius:12px;font-size:0.75rem;font-weight:700;border:1px solid #D1E2CB;"><span style="width:6px;height:6px;border-radius:50%;background:#65745A;"></span>${estadoCap}</span>`;
    }

    backdrop.classList.add("active");
    backdrop.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeProfileModal() {
    const backdrop = document.getElementById("modal-mi-perfil-backdrop");
    if (backdrop && backdrop.classList.contains("active")) {
      backdrop.classList.remove("active");
      backdrop.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
    }
  }

  function setupModalListeners() {
    const backdrop = document.getElementById("modal-mi-perfil-backdrop");
    if (!backdrop) return;

    const closeBtn = document.getElementById("modal-mi-perfil-close");
    const footerBtn = document.getElementById("modal-mi-perfil-btn-cerrar");

    if (closeBtn) closeBtn.addEventListener("click", closeProfileModal);
    if (footerBtn) footerBtn.addEventListener("click", closeProfileModal);

    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop) {
        closeProfileModal();
      }
    });

    // Control del formulario de cambio de contraseña administrativa
    const togglePassBtn = document.getElementById("btn-toggle-cambiar-password");
    const cancelPassBtn = document.getElementById("btn-cancelar-cambio-password");
    const formPassWrap = document.getElementById("form-cambio-password-admin-wrap");
    const formPass = document.getElementById("form-cambio-password-admin");
    const msgPass = document.getElementById("msg-cambio-password-admin");

    if (togglePassBtn && formPassWrap) {
      togglePassBtn.addEventListener("click", () => {
        const isHidden = formPassWrap.style.display === "none";
        formPassWrap.style.display = isHidden ? "block" : "none";
        togglePassBtn.textContent = isHidden ? "Ocultar" : "Cambiar Contraseña";
        if (msgPass) { msgPass.style.display = "none"; msgPass.textContent = ""; }
      });
    }

    if (cancelPassBtn && formPassWrap) {
      cancelPassBtn.addEventListener("click", () => {
        formPassWrap.style.display = "none";
        if (togglePassBtn) togglePassBtn.textContent = "Cambiar Contraseña";
        if (formPass) formPass.reset();
        if (msgPass) { msgPass.style.display = "none"; msgPass.textContent = ""; }
      });
    }

    if (formPass) {
      formPass.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pAct = document.getElementById("adm-pass-actual")?.value.trim() || "";
        const pNue = document.getElementById("adm-pass-nueva")?.value || "";
        const pCon = document.getElementById("adm-pass-confirmar")?.value || "";

        if (!pAct || !pNue || !pCon) {
          mostrarMensajePass("Todos los campos de contraseña son obligatorios.", false);
          return;
        }

        if (pAct === pNue) {
          mostrarMensajePass("La nueva contraseña no puede ser idéntica a la contraseña actual.", false);
          return;
        }

        if (pNue !== pCon) {
          mostrarMensajePass("La nueva contraseña y su confirmación no coinciden.", false);
          return;
        }

        if (pNue.trim() === "") {
          mostrarMensajePass("La nueva contraseña no puede estar compuesta solo por espacios.", false);
          return;
        }

        if (pNue.length < 8 || pNue.length > 128) {
          mostrarMensajePass("La nueva contraseña debe tener entre 8 y 128 caracteres.", false);
          return;
        }

        if (!/[A-Z]/.test(pNue) || !/[a-z]/.test(pNue) || !/[0-9]/.test(pNue) || !/[^A-Za-z0-9]/.test(pNue)) {
          mostrarMensajePass("La nueva contraseña debe incluir al menos una mayúscula, una minúscula, un número y un carácter especial.", false);
          return;
        }

        const submitBtn = document.getElementById("btn-submit-cambio-password");
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Guardando..."; }

        try {
          const res = await fetch("backend/admin/perfil.php", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              password_actual: pAct,
              password_nueva: pNue,
              password_confirmar: pCon
            })
          });

          const data = await res.json().catch(() => ({}));
          if (res.ok && data.success) {
            mostrarMensajePass(data.message || "¡Contraseña actualizada exitosamente!", true);
            formPass.reset();
            setTimeout(() => {
              if (formPassWrap) formPassWrap.style.display = "none";
              if (togglePassBtn) togglePassBtn.textContent = "Cambiar Contraseña";
              if (msgPass) { msgPass.style.display = "none"; msgPass.textContent = ""; }
            }, 2500);
          } else {
            mostrarMensajePass(data.message || "Error al actualizar la contraseña.", false);
          }
        } catch (err) {
          mostrarMensajePass("Error de conexión con el servidor.", false);
        } finally {
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Actualizar Contraseña"; }
        }
      });
    }

    function mostrarMensajePass(txt, esExito) {
      if (!msgPass) return;
      msgPass.textContent = txt;
      msgPass.style.display = "block";
      msgPass.style.background = esExito ? "#ecfdf5" : "#fef2f2";
      msgPass.style.color = esExito ? "#065f46" : "#991b1b";
      msgPass.style.border = esExito ? "1px solid #a7f3d0" : "1px solid #fecaca";
    }
  }

  /**
   * Ejecuta el cierre de sesión seguro existente
   */
  async function ejecutarLogout() {
    try {
      await fetch("backend/auth/logout.php", {
        method: "POST",
        headers: { Accept: "application/json" },
        credentials: "same-origin"
      });
    } catch (e) {
      console.warn("[PetLand] Logout POST warning:", e);
    }
    try {
      await fetch("backend/auth/session.php?action=logout", { credentials: "same-origin" });
    } catch (e) {
      console.warn("[PetLand] Logout GET warning:", e);
    }
    window.location.href = "login.html";
  }

  // Inicializar cuando el DOM esté listo
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initProfileComponent);
  } else {
    initProfileComponent();
  }

  // Exponer API global limpia
  window.PetLandProfile = {
    openModal: openProfileModal,
    closeModal: closeProfileModal,
    logout: ejecutarLogout
  };
})();
