/**
 * Pet Land — Panel Recepcionista Script Oficial
 * Control de Navegación SPA, Comunicación con Backend PHP/MySQL, Gestión de Citas, Clientes, Mascotas, Pagos y Disponibilidad.
 */

"use strict";

// ── PROTECCIÓN ANTI-CSRF CENTRALIZADA (INTERCEPTOR FETCH CON AUTO-RETRY CONTROLADO) ──
(function () {
  let csrfTokenCache = "";
  async function getCSRFTokenFront(forceRefresh = false) {
    if (!forceRefresh && csrfTokenCache) return csrfTokenCache;
    try {
      const res = await window._originalFetch("backend/auth/csrf.php", {
        credentials: "same-origin",
      });
      const data = await res.json();
      if (data && data.success && data.csrf_token) {
        csrfTokenCache = data.csrf_token;
      }
    } catch (e) {}
    return csrfTokenCache;
  }

  if (!window._originalFetch) {
    window._originalFetch = window.fetch;
    window.fetch = async function (resource, init = {}) {
      const method = (init.method || "GET").toUpperCase();
      if (["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
        const token = await getCSRFTokenFront();
        if (token) {
          if (!init.headers) {
            init.headers = {};
          }
          if (init.headers instanceof Headers) {
            init.headers.set("X-CSRF-Token", token);
          } else if (Array.isArray(init.headers)) {
            init.headers.push(["X-CSRF-Token", token]);
          } else {
            init.headers["X-CSRF-Token"] = token;
          }
        }
      }

      const response = await window._originalFetch(resource, init);

      // Reintento único y seguro si el backend devuelve un error 403 ELEGIBLE como anti-CSRF
      if (["POST", "PUT", "DELETE", "PATCH"].includes(method) && response.status === 403 && !init._csrfRetried) {
        try {
          const clonedRes = response.clone();
          const jsonRes = await clonedRes.json().catch(() => null);
          if (jsonRes && jsonRes.message && (jsonRes.message.includes("anti-CSRF") || jsonRes.message.includes("CSRF"))) {
            csrfTokenCache = "";
            const newToken = await getCSRFTokenFront(true);
            if (newToken) {
              init._csrfRetried = true;
              if (init.headers instanceof Headers) {
                init.headers.set("X-CSRF-Token", newToken);
              } else if (Array.isArray(init.headers)) {
                const idx = init.headers.findIndex((h) => h[0].toLowerCase() === "x-csrf-token");
                if (idx >= 0) init.headers[idx][1] = newToken;
                else init.headers.push(["X-CSRF-Token", newToken]);
              } else {
                init.headers["X-CSRF-Token"] = newToken;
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

const titulos = {
  "seccion-inicio": "Panel principal",
  "seccion-citas": "Gestión de citas",
  "seccion-agendar": "Agendar hora",
  "seccion-clientes": "Clientes y Tutores",
  "seccion-mascotas": "Catálogo de Mascotas",
  "seccion-servicios": "Servicios Clínicos",
  "seccion-pagos": "Pagos y Caja",
  "seccion-disponibilidad": "Disponibilidad de Horarios",
  "seccion-recordatorios": "Recordatorios",
  "seccion-mensajeria": "Mensajería",
  "seccion-inventario": "Inventario",
  "seccion-reportes": "Reportes",
  "seccion-configuracion": "Configuración",
  "seccion-perfil": "Mi perfil",
};

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}
let isRestoringScrollRecep = true;

let ultimoElementoEnfocado = null;
let modoEdicionPerfilActivo = false;
const valoresOriginalesPerfil = {};

// Cache en memoria para evitar llamadas redundantes
let clientesCache = [];
let mascotasCache = [];
let veterinariosCache = [];
let serviciosCache = [];

// Banderas de control de concurrencia y prevención de doble envío (AUD-REG-02)
let isAgendandoCita = false;
let isReprogramandoCita = false;
let isCancelandoCita = false;

// ── GESTIÓN Y PERSISTENCIA DEL SCROLL PARA RECARGAS CON F5 ──
let scrollSaveTimerRecep = null;
window.addEventListener(
  "scroll",
  () => {
    if (isRestoringScrollRecep) return;
    if (scrollSaveTimerRecep) clearTimeout(scrollSaveTimerRecep);
    scrollSaveTimerRecep = setTimeout(() => {
      if (isRestoringScrollRecep) return;
      try {
        const y =
          window.scrollY ||
          window.pageYOffset ||
          document.documentElement.scrollTop ||
          0;
        const activeSec = document.querySelector(".panel-section.active");
        const secId = activeSec
          ? activeSec.id
          : window.__PETLAND_RECEP_INIT_SEC__ || "seccion-inicio";
        sessionStorage.setItem("petland_recep_scroll_y", String(y));
        localStorage.setItem("petland_recep_scroll_y", String(y));
        sessionStorage.setItem("petland_recep_active_section", secId);
        localStorage.setItem("petland_recep_active_section", secId);
        sessionStorage.setItem("recep_seccion_activa", secId);
        localStorage.setItem("recep_seccion_activa", secId);
      } catch (e) {}
    }, 40);
  },
  { passive: true },
);

function guardarEstadoRecepAntesDeSalir() {
  if (isRestoringScrollRecep) return;
  try {
    const activeSec = document.querySelector(".panel-section.active");
    const secId = activeSec
      ? activeSec.id
      : window.__PETLAND_RECEP_INIT_SEC__ || "seccion-inicio";
    sessionStorage.setItem("petland_recep_active_section", secId);
    localStorage.setItem("petland_recep_active_section", secId);
    sessionStorage.setItem("recep_seccion_activa", secId);
    localStorage.setItem("recep_seccion_activa", secId);
    const y =
      window.scrollY ||
      window.pageYOffset ||
      document.documentElement.scrollTop ||
      0;
    sessionStorage.setItem("petland_recep_scroll_y", String(y));
    localStorage.setItem("petland_recep_scroll_y", String(y));
  } catch (e) {}
}

window.addEventListener("pagehide", guardarEstadoRecepAntesDeSalir);
window.addEventListener("beforeunload", guardarEstadoRecepAntesDeSalir);

function restaurarScrollRecepcionista() {
  try {
    const saved =
      sessionStorage.getItem("petland_recep_scroll_y") ||
      localStorage.getItem("petland_recep_scroll_y");
    const targetY =
      saved !== null && !isNaN(Number(saved))
        ? Math.max(0, parseInt(saved, 10))
        : 0;

    const applyScroll = () => {
      if (targetY > 0) {
        window.scrollTo({ top: targetY, behavior: "instant" });
        document.documentElement.scrollTop = targetY;
        if (document.body) document.body.scrollTop = targetY;
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
        document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;
      }
    };

    applyScroll();

    requestAnimationFrame(() => {
      applyScroll();
      requestAnimationFrame(() => {
        applyScroll();
        setTimeout(() => {
          applyScroll();
          const f5Style = document.getElementById("petland-recep-f5-style");
          if (f5Style) f5Style.remove();
          setTimeout(() => {
            applyScroll();
            isRestoringScrollRecep = false;
          }, 50);
        }, 60);
      });
    });
  } catch (e) {
    isRestoringScrollRecep = false;
  }
}
window.restaurarScrollRecepcionista = restaurarScrollRecepcionista;

// ── 1. NAVEGACIÓN SPA Y CONTROL DE SECCIONES ──────────────────────────────────
function cambiarSeccionRecepcionista(sectionId, event) {
  const isManualClick = Boolean(
    event && typeof event.preventDefault === "function",
  );
  if (isManualClick) {
    event.preventDefault();
    isRestoringScrollRecep = false;
  }
  const f5Style = document.getElementById("petland-recep-f5-style");
  if (f5Style && isManualClick) {
    f5Style.remove();
  }

  const raw = (sectionId || "inicio").replace("seccion-", "");
  const validSections = [
    "inicio",
    "citas",
    "agendar",
    "clientes",
    "mascotas",
    "servicios",
    "pagos",
    "disponibilidad",
    "recordatorios",
    "mensajeria",
    "inventario",
    "reportes",
    "configuracion",
    "perfil",
  ];
  const shortKey = validSections.indexOf(raw) !== -1 ? raw : "inicio";
  const secIdLimpio = "seccion-" + shortKey;

  // 1. Ocultar todas las secciones
  const secciones = document.querySelectorAll(".panel-section");
  secciones.forEach((sec) => sec.classList.remove("active"));

  // 2. Activar la sección destino
  const targetSec = document.getElementById(secIdLimpio);
  if (targetSec) {
    targetSec.classList.add("active");
  }

  // 3. Actualizar enlace del sidebar
  const links = document.querySelectorAll(".sidebar-link");
  links.forEach((link) => link.classList.remove("active"));

  const activeLink = document.getElementById(`nav-${secIdLimpio}`);
  if (activeLink) {
    activeLink.classList.add("active");
  }

  // 4. Actualizar título y breadcrumb del topbar
  const titleEl =
    document.getElementById("topbar-title") ||
    document.querySelector(".topbar h1");
  if (titleEl && titulos[secIdLimpio]) {
    titleEl.textContent = titulos[secIdLimpio];
  }
  const breadcrumbCurrent = document.getElementById(
    "topbar-breadcrumb-current",
  );
  if (breadcrumbCurrent && titulos[secIdLimpio]) {
    breadcrumbCurrent.textContent = shortKey.toUpperCase();
  }

  // 5. Persistir sección activa
  try {
    sessionStorage.setItem("petland_recep_active_section", secIdLimpio);
    localStorage.setItem("petland_recep_active_section", secIdLimpio);
    sessionStorage.setItem("recep_seccion_activa", secIdLimpio);
    localStorage.setItem("recep_seccion_activa", secIdLimpio);
    const hashName = secIdLimpio.replace("seccion-", "");
    if (window.location.hash !== `#${hashName}`) {
      history.replaceState(null, "", `#${hashName}`);
    }
  } catch (e) {}

  // 6. Reset scroll al hacer clic explícito de navegación manual entre secciones
  if (isManualClick) {
    window.scrollTo({ top: 0, behavior: "instant" });
    try {
      sessionStorage.setItem("petland_recep_scroll_y", "0");
      localStorage.setItem("petland_recep_scroll_y", "0");
    } catch (e) {}
  }

  // 7. Cerrar sidebar en pantallas móviles al hacer clic
  const sidebar = document.getElementById("sidebar");
  if (
    sidebar &&
    sidebar.classList.contains("open") &&
    window.innerWidth <= 992
  ) {
    sidebar.classList.remove("open");
  }

  // 8. Limpiar buscador de mascotas si se navega directamente sin filtro de cliente
  if (secIdLimpio === "seccion-mascotas" && !window.__isFilteredFromClient) {
    const searchMascotas = document.getElementById("mascotas-search-input");
    if (searchMascotas && searchMascotas.value) {
      searchMascotas.value = "";
    }
  }

  // 9. Cargar datos de la sección de manera reactiva
  return ejecutarCargaSeccion(secIdLimpio);
}

function ejecutarCargaSeccion(sectionId) {
  switch (sectionId) {
    case "seccion-inicio":
      return cargarDashboard();
    case "seccion-citas":
      return cargarCitas();
    case "seccion-agendar":
      return cargarSelectsAgendar();
    case "seccion-clientes":
      return cargarClientes();
    case "seccion-mascotas":
      return cargarMascotas();
    case "seccion-servicios":
      return cargarServiciosRecepcion();
    case "seccion-pagos":
      return cargarPagos();
    case "seccion-disponibilidad":
      disponibilidadNecesitaRecarga = false;
      return cargarDisponibilidad();
    case "seccion-recordatorios":
      return cargarRecordatoriosRecepcion();
    case "seccion-mensajeria":
      return Promise.resolve();
    case "seccion-inventario":
      return cargarInventario();
    case "seccion-reportes":
      return cargarReportes();
    case "seccion-configuracion":
      return Promise.resolve();
    case "seccion-perfil":
      return cargarPerfil();
    default:
      return Promise.resolve();
  }
}

// ── 2. AUTENTICACIÓN Y SESIÓN ────────────────────────────────────────────────
async function verificarSesionRecepcionista() {
  try {
    const res = await fetch("backend/auth/session.php", {
      credentials: "same-origin",
    });

    if (res.status === 401 || res.status === 403) {
      window.location.href = "login.html";
      return false;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();

    const isAuth = Boolean(
      data.authenticated || data.autenticado || data.success,
    );
    const userRol = Number(
      data.id_rol ||
        (data.user && data.user.id_rol) ||
        (data.data && data.data.id_rol),
    );
    const userObj = data.user || data.data || {};

    if (!isAuth || (userRol !== 2 && userRol !== 1)) {
      window.location.href = "login.html";
      return false;
    }

    const nombreRaw = (userObj.nombre || "").trim();
    const apellidoRaw = (userObj.apellido || "").trim();
    const email = userObj.email || "recepcion@petland.cl";

    const nombreMostrado = nombreRaw
      ? `${nombreRaw} ${apellidoRaw}`.trim()
      : "Recepcionista";

    const nombrePila = nombreRaw || "Recepcionista";

    let iniciales = "RC";
    if (nombreRaw && apellidoRaw) {
      iniciales = (nombreRaw.charAt(0) + apellidoRaw.charAt(0)).toUpperCase();
    } else if (nombreRaw) {
      iniciales = nombreRaw.substring(0, 2).toUpperCase();
    }

    const nameEl = document.getElementById("sidebar-user-name");
    const emailEl = document.getElementById("sidebar-user-email");
    const avatarEl = document.getElementById("sidebar-avatar");

    const saludoEl = document.getElementById("topbar-saludo-txt");
    const fullnameEl = document.getElementById("topbar-user-fullname");
    const avatarTopEl = document.getElementById("topbar-user-avatar");

    if (nameEl) nameEl.textContent = nombreMostrado;
    if (emailEl) emailEl.textContent = email;
    if (avatarEl) avatarEl.textContent = iniciales;

    if (saludoEl) saludoEl.textContent = `Hola, ${nombrePila}`;
    if (fullnameEl) fullnameEl.textContent = nombreMostrado;
    if (avatarTopEl) avatarTopEl.textContent = iniciales;

    if (document.body) {
      document.body.classList.remove("panel-preload-hidden");
    }

    const bannerPrevio = document.getElementById("recep-conn-error-banner");
    if (bannerPrevio) bannerPrevio.remove();

    return true;
  } catch (e) {
    console.error("Error al verificar sesión:", e);

    // AUD-REG-03: Garantizar que un error de red o servidor no deje la pantalla permanentemente oculta
    if (document.body) {
      document.body.classList.remove("panel-preload-hidden");
    }

    mostrarBannerErrorConexionSesion();
    return false;
  }
}

function mostrarBannerErrorConexionSesion() {
  if (document.getElementById("recep-conn-error-banner")) return;
  const banner = document.createElement("div");
  banner.id = "recep-conn-error-banner";
  banner.style.cssText =
    "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:99999;background:#fee2e2;color:#991b1b;border:1px solid #f87171;padding:12px 20px;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.15);font-size:14px;font-weight:500;display:flex;align-items:center;gap:12px;";
  banner.innerHTML = `
    <span>No fue posible conectar con el servidor para verificar su sesión. Verifique su conexión de red.</span>
    <button type="button" class="btn btn-outline btn-sm" style="background:#fff;color:#991b1b;border-color:#f87171;cursor:pointer;padding:4px 10px;font-size:12px;" onclick="window.location.reload()">Reintentar</button>
  `;
  document.body.appendChild(banner);
}

async function cerrarSesionRecepcionista(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  try {
    await fetch("backend/auth/logout.php", {
      method: "POST",
      credentials: "same-origin",
    });
  } catch (e) {}
  try {
    sessionStorage.removeItem("recep_seccion_activa");
  } catch (e) {}
  window.location.href = "login.html";
}

function escapeHTML(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ── 3. SISTEMA DE MODALES ACCESIBLES ──────────────────────────────────────────
function abrirModal(
  title,
  bodyHtml,
  footerHtml = "",
  isLarge = false,
  kicker = "",
) {
  ultimoElementoEnfocado = document.activeElement;

  const backdrop = document.getElementById("recep-modal-backdrop");
  const modalBox = document.getElementById("recep-modal-box");
  const kickerEl = document.getElementById("recep-modal-kicker");
  const titleEl = document.getElementById("recep-modal-title");
  const bodyEl = document.getElementById("recep-modal-body");
  const footerEl = document.getElementById("recep-modal-footer");

  if (!backdrop || !modalBox || !bodyEl) return;

  if (kickerEl) {
    if (kicker) {
      kickerEl.textContent = kicker;
      kickerEl.style.display = "block";
    } else {
      kickerEl.style.display = "none";
    }
  }

  if (titleEl) titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;
  bodyEl.scrollTop = 0;
  if (modalBox) modalBox.scrollTop = 0;
  if (backdrop) backdrop.scrollTop = 0;

  if (footerEl) {
    footerEl.innerHTML = footerHtml;
    footerEl.style.display = footerHtml ? "flex" : "none";
  }

  if (isLarge) {
    modalBox.classList.add("modal-lg");
  } else {
    modalBox.classList.remove("modal-lg");
  }

  backdrop.classList.add("open");
  document.body.style.overflow = "hidden";

  // Garantizar que el scroll interno inicie siempre en la parte superior
  requestAnimationFrame(() => {
    bodyEl.scrollTop = 0;
    if (modalBox) modalBox.scrollTop = 0;
    if (backdrop) backdrop.scrollTop = 0;
  });

  setTimeout(() => {
    const focusableInput = modalBox.querySelector(
      ".modal-body input:not([disabled]), .modal-body select:not([disabled]), .modal-body textarea:not([disabled])",
    );
    if (focusableInput) {
      try {
        focusableInput.focus({ preventScroll: true });
      } catch (e) {
        focusableInput.focus();
      }
    } else {
      const closeBtn = modalBox.querySelector(".modal-close");
      if (closeBtn) {
        try {
          closeBtn.focus({ preventScroll: true });
        } catch (e) {
          closeBtn.focus();
        }
      }
    }
    bodyEl.scrollTop = 0;
    if (modalBox) modalBox.scrollTop = 0;
    if (backdrop) backdrop.scrollTop = 0;
  }, 50);
}

function cerrarModal() {
  if (window.PetLandDatePicker && typeof window.PetLandDatePicker.closeAll === "function") {
    window.PetLandDatePicker.closeAll();
  }
  const backdrop = document.getElementById("recep-modal-backdrop");
  if (backdrop) {
    backdrop.classList.remove("open");
  }
  const subBackdrop = document.getElementById("recep-submodal-backdrop");
  if (!subBackdrop || !subBackdrop.classList.contains("open")) {
    document.body.style.overflow = "";
  }

  if (
    ultimoElementoEnfocado &&
    typeof ultimoElementoEnfocado.focus === "function"
  ) {
    ultimoElementoEnfocado.focus();
  }
}

let ultimoElementoEnfocadoSubModal = null;

function abrirSubModal(
  title,
  bodyHtml,
  footerHtml = "",
  kicker = "EXPEDIENTE DE PACIENTE ／ PET LAND",
) {
  ultimoElementoEnfocadoSubModal = document.activeElement;

  const backdrop = document.getElementById("recep-submodal-backdrop");
  const modalBox = document.getElementById("recep-submodal-box");
  const kickerEl = document.getElementById("recep-submodal-kicker");
  const titleEl = document.getElementById("recep-submodal-title");
  const bodyEl = document.getElementById("recep-submodal-body");
  const footerEl = document.getElementById("recep-submodal-footer");

  if (!backdrop || !modalBox || !bodyEl) return;

  if (kickerEl) {
    kickerEl.textContent = kicker || "EXPEDIENTE DE PACIENTE ／ PET LAND";
    kickerEl.style.display = kicker ? "block" : "none";
  }

  if (titleEl) titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;

  // Reset inmediato de scroll
  bodyEl.scrollTop = 0;
  modalBox.scrollTop = 0;
  backdrop.scrollTop = 0;

  if (footerEl) {
    footerEl.innerHTML = footerHtml;
    footerEl.style.display = footerHtml ? "flex" : "none";
  }

  backdrop.classList.add("open");
  backdrop.style.display = "flex";
  document.body.style.overflow = "hidden";

  // Garantizar que el scroll interno inicie siempre en la parte superior tras render
  requestAnimationFrame(() => {
    bodyEl.scrollTop = 0;
    modalBox.scrollTop = 0;
    backdrop.scrollTop = 0;
  });

  setTimeout(() => {
    const focusableInput = modalBox.querySelector(
      ".modal-body input:not([disabled]), .modal-body select:not([disabled]), .modal-body textarea:not([disabled])",
    );
    if (focusableInput) {
      try {
        focusableInput.focus({ preventScroll: true });
      } catch (e) {
        focusableInput.focus();
      }
    } else {
      const closeBtn =
        document.getElementById("recep-submodal-close-btn") ||
        modalBox.querySelector(".modal-close");
      if (closeBtn) {
        try {
          closeBtn.focus({ preventScroll: true });
        } catch (e) {
          closeBtn.focus();
        }
      }
    }
    bodyEl.scrollTop = 0;
    modalBox.scrollTop = 0;
    backdrop.scrollTop = 0;
  }, 50);
}

function cerrarSubModal() {
  if (window.PetLandDatePicker && typeof window.PetLandDatePicker.closeAll === "function") {
    window.PetLandDatePicker.closeAll();
  }
  const backdrop = document.getElementById("recep-submodal-backdrop");
  if (backdrop) {
    backdrop.classList.remove("open");
    backdrop.style.display = "none";
  }

  // Si el modal principal sigue abierto, mantener overflow hidden
  const mainBackdrop = document.getElementById("recep-modal-backdrop");
  if (mainBackdrop && mainBackdrop.classList.contains("open")) {
    document.body.style.overflow = "hidden";
  } else {
    document.body.style.overflow = "";
  }

  if (
    ultimoElementoEnfocadoSubModal &&
    typeof ultimoElementoEnfocadoSubModal.focus === "function"
  ) {
    ultimoElementoEnfocadoSubModal.focus();
  }
}

function mostrarRespuestaModal(titulo, mensaje, esError = false) {
  const titleEl = document.getElementById("recep-modal-title");
  const bodyEl = document.getElementById("recep-modal-body");
  const footerEl = document.getElementById("recep-modal-footer");

  if (titleEl) titleEl.textContent = titulo;
  if (bodyEl) {
    const iconBg = esError
      ? "var(--color-vermilion-soft)"
      : "var(--color-koke-light)";
    const iconColor = esError ? "var(--color-vermilion)" : "var(--color-koke)";
    const svgIcon = esError
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="26" height="26"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="26" height="26"><polyline points="20 6 9 17 4 12"/></svg>`;

    bodyEl.innerHTML = `
            <div style="text-align:center;padding:24px 16px;display:flex;flex-direction:column;align-items:center;justify-content:center;">
                <div style="width:52px;height:52px;min-width:52px;border-radius:50%;background:${iconBg};color:${iconColor};display:flex;align-items:center;justify-content:center;margin:0 auto 16px auto;box-shadow:0 2px 8px rgba(0,0,0,0.06);">
                    ${svgIcon}
                </div>
                <h3 style="margin:0 0 8px 0;color:var(--color-sumi,#1d1d1b);font-family:var(--font-serif);font-size:1.2rem;line-height:1.3">${titulo}</h3>
                <div style="margin:0 0 22px 0;font-size:0.88rem;color:var(--color-muted,#7c766e);line-height:1.5;max-width:480px">${mensaje}</div>
                <div style="display:flex;justify-content:center;width:100%;">
                    <button type="button" class="btn btn-primary" style="min-width:140px;display:inline-flex;align-items:center;justify-content:center;" onclick="cerrarModal()">Entendido</button>
                </div>
            </div>
        `;
    const primaryBtn = bodyEl.querySelector(".btn-primary");
    if (primaryBtn) primaryBtn.focus();
  }
  if (footerEl) footerEl.style.display = "none";
}

function obtenerBadgeEstado(estado) {
  const est = (estado || "").toLowerCase().trim();
  if (est === "pendiente")
    return '<span class="badge badge-pending">Pendiente</span>';
  if (est === "confirmada")
    return '<span class="badge badge-confirmed">Confirmada</span>';
  if (est === "en atención" || est === "en atencion")
    return '<span class="badge badge-in-progress">En atención</span>';
  if (est === "completada")
    return '<span class="badge badge-completed">Completada</span>';
  if (est === "cancelada")
    return '<span class="badge badge-cancelled">Cancelada</span>';
  if (est === "reprogramada")
    return '<span class="badge badge-rescheduled">Reprogramada</span>';
  return `<span class="badge badge-pending">${estado || "Pendiente"}</span>`;
}

/**
 * Normaliza y clasifica la especie de la mascota (Canino, Felino, Conejo, Ave, Otros)
 * para renderizar un avatar SVG inline uniforme en todo el sistema Pet Land.
 * @param {string} especie
 * @returns {string} SVG vectorial inline
 */
function getPetSpeciesIcon(especie) {
  const raw = String(especie || "")
    .trim()
    .toLowerCase();
  const espNorm = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // 1. Detección Felino / Gato
  if (
    espNorm.includes("felin") ||
    espNorm.includes("gato") ||
    espNorm.includes("gata") ||
    espNorm.includes("cat") ||
    espNorm.includes("kitten") ||
    espNorm.includes("michi") ||
    espNorm.includes("siames") ||
    espNorm.includes("persa")
  ) {
    return `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 5c-4 0-7.5 2.5-7.5 7 0 4 3 7 7.5 7s7.5-3 7.5-7c0-4.5-3.5-7-7.5-7z"/>
                <path d="M5 8.5L3.5 3.5 9 5.5"/>
                <path d="M19 8.5l1.5-5L15 5.5"/>
                <circle cx="9" cy="12" r="1" fill="currentColor"/>
                <circle cx="15" cy="12" r="1" fill="currentColor"/>
                <path d="M11 14.5l1 .8 1-.8"/>
                <path d="M7 13.5l-3-.5M7 15l-3 1M17 13.5l3-.5M17 15l3 1"/>
            </svg>
        `.trim();
  }

  // 2. Detección Canino / Perro
  if (
    espNorm.includes("canin") ||
    espNorm.includes("perr") ||
    espNorm.includes("can") ||
    espNorm.includes("dog") ||
    espNorm.includes("puppy") ||
    espNorm.includes("cachorro") ||
    espNorm.includes("golden") ||
    espNorm.includes("retriever") ||
    espNorm.includes("labrador") ||
    espNorm.includes("chihuahua") ||
    espNorm.includes("pastor") ||
    espNorm.includes("bulldog") ||
    espNorm.includes("poodle") ||
    espNorm.includes("mestizo")
  ) {
    return `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10 5.17C10 3.78 8.42 2.68 6.5 3 3.68 3.47 2.39 9 2.5 10c.18 1.58 1.34 2 2.5 1.5"/>
                <path d="M14 5.17C14 3.78 15.58 2.68 17.5 3c2.82.47 4.11 6 4 7-.18 1.58-1.34 2-2.5 1.5"/>
                <path d="M4.5 11c-.3 1-.5 2.2-.5 3.5 0 4.42 3.58 7.5 8 7.5s8-3.08 8-7.5c0-1.3-.2-2.5-.5-3.5"/>
                <circle cx="9" cy="14" r="1" fill="currentColor"/>
                <circle cx="15" cy="14" r="1" fill="currentColor"/>
                <path d="M10.5 17.5c.8.5 2.2.5 3 0"/>
                <ellipse cx="12" cy="16" rx="1.5" ry="1" fill="currentColor"/>
            </svg>
        `.trim();
  }

  // 3. Detección Conejo / Roedor
  if (
    espNorm.includes("conej") ||
    espNorm.includes("rabbit") ||
    espNorm.includes("bunny") ||
    espNorm.includes("liebre") ||
    espNorm.includes("roedor") ||
    espNorm.includes("hamster") ||
    espNorm.includes("cuyo") ||
    espNorm.includes("cobaya")
  ) {
    return `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 11c-2.5 0-4.5 2-4.5 4.5 0 2.8 2.5 5 7.5 5s7.5-2.2 7.5-5C19.5 13 17.5 11 15 11"/>
                <path d="M8.5 11C7 8 6.5 3 9 2c2.5-1 3.5 4 3 9"/>
                <path d="M15.5 11c1.5-3 2-8-.5-9-2.5-1-3.5 4-3 9"/>
                <circle cx="9.5" cy="15" r="1" fill="currentColor"/>
                <circle cx="14.5" cy="15" r="1" fill="currentColor"/>
                <path d="M11 17l1 .7 1-.7"/>
                <path d="M7 16l-2.5-.5M7 17.5l-2.5.5M17 16l2.5-.5M17 17.5l2.5.5"/>
            </svg>
        `.trim();
  }

  // 4. Detección Ave / Pájaro
  if (
    espNorm.includes("ave") ||
    espNorm.includes("pajar") ||
    espNorm.includes("bird") ||
    espNorm.includes("loro") ||
    espNorm.includes("canario") ||
    espNorm.includes("perico") ||
    espNorm.includes("ninfa") ||
    espNorm.includes("cacatua")
  ) {
    return `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M16 7c0-2.5-1.5-4-4-4-3 0-5 2.5-5 5.5 0 2 .8 3.5 2 4.5L5 20h14l-2.5-6.5c.9-.8 1.5-2 1.5-3.5"/>
                <circle cx="11" cy="6.5" r="1" fill="currentColor"/>
                <path d="M15 6l4 2-4 2"/>
                <path d="M9 13.5c1 1 2.5 1.5 4 1.5"/>
            </svg>
        `.trim();
  }

  // 5. Neutro / Fallback Institucional (Huella veterinaria Pet Land)
  return `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="14" r="3.5"/>
            <circle cx="6.5" cy="8.5" r="1.8" fill="currentColor"/>
            <circle cx="10" cy="5.5" r="1.8" fill="currentColor"/>
            <circle cx="14" cy="5.5" r="1.8" fill="currentColor"/>
            <circle cx="17.5" cy="8.5" r="1.8" fill="currentColor"/>
        </svg>
    `.trim();
}
window.getPetSpeciesIcon = getPetSpeciesIcon;

function obtenerAvatarMascotaHtml(
  especie,
  nombreMascota = "",
  atributosExtra = "",
) {
  const nombreSeguro = escapeHTML(nombreMascota || "Mascota");
  const espSegura = escapeHTML(especie || "Mascota");
  const iconSvg = getPetSpeciesIcon(especie);

  return `
        <div class="pet-avatar" title="${nombreSeguro} (${espSegura})" ${atributosExtra}>
            ${iconSvg}
        </div>
    `.trim();
}

/**
 * Mapa de fotografías demo por ID de mascota (Prioridad 2)
 */
const PET_ID_PHOTO_MAP_RECEPCION = {
  1: "assets/images/mascotas/rocky-1.jpg",
  2: "assets/images/mascotas/luna-2.jpg",
  3: "assets/images/mascotas/canela-3.jpg",
  4: "assets/images/mascotas/bruno-4.jpg",
  5: "assets/images/mascotas/pickle-5.jpg",
  22: "assets/images/mascotas/max-22.jpg",
  23: "assets/images/mascotas/luna-23.jpg",
  24: "assets/images/mascotas/rocky-24.jpg",
  25: "assets/images/mascotas/mia-25.jpg",
  26: "assets/images/mascotas/toby-26.jpg",
  27: "assets/images/mascotas/bella-27.jpg",
  28: "assets/images/mascotas/simba-28.jpg",
  29: "assets/images/mascotas/coco-29.jpg",
  30: "assets/images/mascotas/thor-30.jpg",
  31: "assets/images/mascotas/nala-31.jpg",
  64: "assets/images/mascotas/rocco-64.jpg",
  79: "assets/images/mascotas/luna-79.jpg",
  85: "assets/images/mascotas/mia-85.jpg",
  252: "assets/images/mascotas/kira-252.jpg",
  253: "assets/images/mascotas/thor-253.jpg",
  277: "assets/images/mascotas/toby-277.jpg",
  287: "assets/images/mascotas/hachiko-287.jpg",
  288: "assets/images/mascotas/dante-288.jpg",
};

/**
 * Resuelve la fotografía por raza/especie para mascotas de Pet Land (Prioridades 3 y 4).
 * Comparación tolerante a mayúsculas/minúsculas, tildes, espacios y variantes de escritura.
 */
function resolveBreedPhotoRecepcion(especie, raza, nombre = "") {
  const normalizeStr = (str) =>
    String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

  const espNorm = normalizeStr(especie);
  const razaNorm = normalizeStr(raza);
  const nombreNorm = normalizeStr(nombre);

  const isFelino =
    espNorm.includes("felin") ||
    espNorm.includes("gato") ||
    espNorm.includes("cat");

  if (isFelino) {
    if (razaNorm.includes("siames")) return "assets/images/mascotas/siames.jpg";
    if (razaNorm.includes("persa")) return "assets/images/mascotas/persa.jpg";
    if (razaNorm.includes("angora")) return "assets/images/mascotas/angora.jpg";
    if (razaNorm.includes("maine") || razaNorm.includes("coon"))
      return "assets/images/mascotas/maine-coon.jpg";
    if (razaNorm.includes("bengal"))
      return "assets/images/mascotas/bengali.jpg";
    if (
      razaNorm.includes("europeo") ||
      razaNorm.includes("comun") ||
      razaNorm.includes("domestico")
    )
      return "assets/images/mascotas/gato-europeo.jpg";
    return "assets/images/mascotas/generic-cat.jpg";
  } else {
    if (nombreNorm === "max" || razaNorm.includes("golden")) {
      return "assets/images/mascotas/golden-retriever.jpg";
    }
    if (
      nombreNorm === "rocco" ||
      razaNorm.includes("dachshund") ||
      razaNorm.includes("salchicha") ||
      razaNorm.includes("teckel")
    ) {
      return "assets/images/mascotas/dachshund.jpg";
    }
    if (nombreNorm === "toby" || razaNorm.includes("beagle")) {
      return "assets/images/mascotas/beagle.jpg";
    }
    if (nombreNorm === "chop" || razaNorm.includes("rottweiler")) {
      return "assets/images/mascotas/rottweiler.jpg";
    }
    if (nombreNorm === "hachiko" || razaNorm.includes("akita")) {
      return "assets/images/mascotas/akita-inu.jpg";
    }
    if (
      nombreNorm === "dante" ||
      razaNorm.includes("xoloitzcuintle") ||
      razaNorm === "xolo"
    ) {
      return "assets/images/mascotas/xoloitzcuintle.jpg";
    }
    if (
      razaNorm.includes("pastor aleman") ||
      razaNorm.includes("pastor alema")
    ) {
      return "assets/images/mascotas/pastor-aleman.jpg";
    }
    if (razaNorm.includes("husky")) {
      return "assets/images/mascotas/husky.jpg";
    }
    if (razaNorm.includes("boxer")) {
      return "assets/images/mascotas/boxer.jpg";
    }
    if (
      razaNorm.includes("border collie") ||
      (razaNorm.includes("border") && razaNorm.includes("collie"))
    ) {
      return "assets/images/mascotas/border-collie.jpg";
    }
    if (razaNorm.includes("bulldog")) {
      return "assets/images/mascotas/bulldog-frances.jpg";
    }
    if (razaNorm.includes("pomerania") || razaNorm.includes("pomeranian")) {
      return "assets/images/mascotas/pomerania.jpg";
    }
    if (razaNorm.includes("poodle") || razaNorm.includes("caniche")) {
      return "assets/images/mascotas/poodle.jpg";
    }
    if (razaNorm.includes("chihuahua")) {
      return "assets/images/mascotas/chihuahua.jpg";
    }
    if (razaNorm.includes("schnauzer")) {
      return "assets/images/mascotas/schnauzer.jpg";
    }
    if (razaNorm.includes("labrador")) {
      return "assets/images/mascotas/labrador-retriever.jpg";
    }
    return "assets/images/mascotas/generic-dog.jpg";
  }
}

/**
 * Obtiene la URL de la fotografía de la mascota respetando las 4 prioridades:
 * 1. FOTO REAL REGISTRADA EN foto_url
 * 2. FOTO DEMO / MAPA DE ID
 * 3. FOTO ESPECÍFICA DE RAZA (tolerante a mayúsculas, tildes y variantes)
 * 4. FALLBACK POR ESPECIE (generic-dog.jpg, generic-cat.jpg)
 */
function getPetPhotoUrlRecepcion(pet) {
  if (!pet) return "assets/images/mascotas/generic-dog.jpg";
  if (typeof pet === "string") return resolveBreedPhotoRecepcion(pet, "");

  // 1. FOTO REAL REGISTRADA EN foto_url (Prioridad Absoluta)
  let fotoRaw = pet.foto_url || pet.imagen || pet.foto || "";
  if (typeof fotoRaw === "string" && fotoRaw.trim() !== "") {
    let url = fotoRaw.trim();
    if (url !== "null" && url !== "undefined" && url !== "0") {
      if (url.startsWith("img/mascotas/")) {
        url = url.replace("img/mascotas/", "assets/images/mascotas/");
      }
      return url;
    }
  }

  // 2. FOTO DEMO / MAPA DE ID
  const petId = parseInt(pet.id_mascota || pet.id || 0, 10);
  if (petId > 0 && PET_ID_PHOTO_MAP_RECEPCION[petId]) {
    return PET_ID_PHOTO_MAP_RECEPCION[petId];
  }

  // 3 y 4. FOTO ESPECÍFICA DE RAZA O FALLBACK POR ESPECIE
  return resolveBreedPhotoRecepcion(
    pet.especie || "",
    pet.raza || "",
    pet.nombre || "",
  );
}
window.getPetPhotoUrlRecepcion = getPetPhotoUrlRecepcion;

/**
 * Manejador limpio de error en carga de fotografías de mascotas.
 * Reemplaza el contenedor por el icono SVG correspondiente sin contaminar atributos HTML.
 */
function handlePetPhotoError(imgEl, especie = "") {
  if (!imgEl || !imgEl.parentElement) return;
  imgEl.onerror = null;
  const parent = imgEl.parentElement;
  const esp = especie || parent.getAttribute("data-especie") || "";
  const icon = getPetSpeciesIcon(esp);
  if (parent.classList.contains("recep-pet-icon-wrap")) {
    parent.innerHTML = icon;
  } else {
    parent.innerHTML = `<div class="recep-pet-icon-wrap">${icon}</div>`;
  }
}
window.handlePetPhotoError = handlePetPhotoError;

// ── Centro de Notificaciones del Panel Recepcionista ────────────────────────
let notificacionesRecepCache = [];
let recepNotifsHiddenSet = new Set();

function getRecepReadNotifIds() {
  try {
    const raw = sessionStorage.getItem("petland_recep_read_notifs");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return [];
}

function saveRecepReadNotifIds(ids) {
  try {
    sessionStorage.setItem("petland_recep_read_notifs", JSON.stringify(ids));
  } catch (e) {}
}

function getRecepDynamicNotifs() {
  try {
    const raw = sessionStorage.getItem("petland_recep_dynamic_notifs");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return [];
}

function saveRecepDynamicNotifs(notifs) {
  try {
    sessionStorage.setItem(
      "petland_recep_dynamic_notifs",
      JSON.stringify(notifs),
    );
  } catch (e) {}
}

function initRecepNotifsHiddenSet() {
  try {
    const raw = sessionStorage.getItem("petland_recep_hidden_notifs");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        recepNotifsHiddenSet = new Set(parsed);
        return;
      }
    }
  } catch (e) {}
  recepNotifsHiddenSet = new Set();
}
initRecepNotifsHiddenSet();

function isRecepNotifHidden(id) {
  if (!id) return false;
  return recepNotifsHiddenSet.has(String(id));
}

function showRecepToast(mensaje, tipo = "info") {
  let container = document.getElementById("recep-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "recep-toast-container";
    container.className = "recep-toast-container";
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `recep-toast ${tipo}`;
  toast.innerHTML = `
        <span style="display:inline-flex;align-items:center;margin-right:4px;">
            ${tipo === "success" ? "✓" : tipo === "error" ? "✕" : "ℹ"}
        </span>
        <span>${escapeHTML(mensaje).replace(/\n/g, "<br>")}</span>
    `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 300);
  }, 3200);
}

function initRecepNotifications(dashData) {
  const list = [];
  const hoyStr = new Date().toISOString().split("T")[0];

  if (dashData) {
    const citasMap = new Map();
    const agendaHoy = dashData.agenda_hoy || [];
    const proximasCitas = dashData.proximas_citas || [];
    const pendientesRecientes = dashData.citas_pendientes_recientes || [];

    agendaHoy.forEach((c) => {
      if (c && c.id_cita) citasMap.set(String(c.id_cita), c);
    });
    proximasCitas.forEach((c) => {
      if (c && c.id_cita && !citasMap.has(String(c.id_cita))) {
        citasMap.set(String(c.id_cita), c);
      }
    });
    pendientesRecientes.forEach((c) => {
      if (c && c.id_cita && !citasMap.has(String(c.id_cita))) {
        citasMap.set(String(c.id_cita), c);
      }
    });

    const todasCitas = Array.from(citasMap.values());

    todasCitas.forEach((c) => {
      if (c && c.id_cita) {
        recepKnownCitaIds.add(String(c.id_cita));
      }
      if (
        c.estado === "Pendiente" ||
        c.estado === "Confirmada" ||
        c.estado === "Reprogramada" ||
        c.estado === "En atención"
      ) {
        const esHoy = c.fecha_cita === hoyStr;
        const fechaFmt =
          typeof formatearFechaChile === "function"
            ? formatearFechaChile(c.fecha_cita)
            : c.fecha_cita;
        const horaFmt = formatHoraSimple(c.hora_cita);
        const tiempoTxt = esHoy
          ? `${horaFmt} hrs`
          : `${fechaFmt} · ${horaFmt} hrs`;

        list.push({
          id: `notif-cita-${c.id_cita}`,
          id_cita: c.id_cita,
          titulo: esHoy
            ? `Cita hoy (${horaFmt})`
            : `Cita pendiente (${fechaFmt})`,
          descripcion: `${escapeHTML(c.nombre_mascota || "Mascota")} · Tutor: ${escapeHTML(c.nombre_cliente || "Tutor")}`,
          tiempo: tiempoTxt,
          seccion: "seccion-citas",
          icono: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
        });
      }
    });

    const kpis = dashData.kpis || {};
    if (Number(kpis.pagos_pendientes || 0) > 0) {
      list.push({
        id: "notif-pagos-pendientes",
        titulo: "Pagos pendientes en caja",
        descripcion: `Existen ${kpis.pagos_pendientes} pagos pendientes de regularización.`,
        tiempo: "Caja",
        seccion: "seccion-pagos",
        icono: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`,
      });
    }
  }

  // Restablecer notificaciones dinámicas guardadas en la sesión sin duplicar ni pisar títulos base
  const storedDynamic = getRecepDynamicNotifs();
  storedDynamic.forEach((n) => {
    const cid =
      n.id_cita ||
      (n.id && n.id.startsWith("notif-cita-")
        ? n.id.replace("notif-cita-", "")
        : null);
    if (cid) recepKnownCitaIds.add(String(cid));

    const alreadyInList = list.some(
      (existing) =>
        existing.id === n.id ||
        (cid && existing.id_cita && String(existing.id_cita) === String(cid)),
    );
    if (!alreadyInList) {
      list.unshift(n);
    }
  });

  if (
    Array.isArray(notificacionesRecepCache) &&
    notificacionesRecepCache.length > 0
  ) {
    notificacionesRecepCache.forEach((n) => {
      const cid =
        n.id_cita ||
        (n.id && n.id.startsWith("notif-cita-")
          ? n.id.replace("notif-cita-", "")
          : null);
      if (cid) recepKnownCitaIds.add(String(cid));

      const alreadyInList = list.some(
        (existing) =>
          existing.id === n.id ||
          (cid && existing.id_cita && String(existing.id_cita) === String(cid)),
      );
      if (!alreadyInList && n.id && n.id.startsWith("notif-cita-")) {
        list.unshift(n);
      }
    });
  }

  // Deduplicación defensiva por id de notificación
  const finalMap = new Map();
  list.forEach((item) => {
    if (item && item.id) {
      if (!finalMap.has(item.id)) {
        finalMap.set(item.id, item);
      }
    }
  });

  notificacionesRecepCache = Array.from(finalMap.values());
  renderRecepTopbarNotifications();
}

function formatHoraSimple(horaStr) {
  if (!horaStr) return "00:00";
  return String(horaStr).substring(0, 5);
}

function renderRecepTopbarNotifications() {
  const badgeEl = document.getElementById("topbar-notif-count");
  const listEl = document.getElementById("recep-notif-list");
  const headerCountEl = document.getElementById("recep-notif-header-count");
  if (!listEl) return;

  const readIds = getRecepReadNotifIds();

  // Garantizar deduplicación única en cache por ID
  const uniqueCache = [];
  const seenIds = new Set();
  (notificacionesRecepCache || []).forEach((n) => {
    if (n && n.id && !seenIds.has(n.id)) {
      seenIds.add(n.id);
      uniqueCache.push(n);
    }
  });
  notificacionesRecepCache = uniqueCache;

  const unreadList = notificacionesRecepCache.filter(
    (n) => !readIds.includes(n.id),
  );
  const unreadCount = unreadList.length;

  if (badgeEl) {
    if (unreadCount > 0) {
      badgeEl.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
      badgeEl.style.display = "inline-flex";
    } else {
      badgeEl.style.display = "none";
      badgeEl.textContent = "0";
    }
  }

  if (headerCountEl) {
    headerCountEl.textContent =
      unreadCount > 0
        ? `${unreadCount} ${unreadCount === 1 ? "sin leer" : "sin leer"}`
        : "Al día";
    headerCountEl.className =
      unreadCount > 0
        ? "recep-notif-badge-pill unread"
        : "recep-notif-badge-pill";
  }

  // Filtrar notificaciones ocultadas visualmente por el recepcionista
  const visibleList = notificacionesRecepCache.filter(
    (n) => !isRecepNotifHidden(n.id),
  );

  if (visibleList.length === 0) {
    listEl.innerHTML = `
            <div class="recep-notif-state-box">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-koke, #2d6a4f);">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                    <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
                <strong style="color: var(--color-sumi, #1d1d1b); font-size: 0.88rem;">Bandeja al día</strong>
                <span style="font-size: 0.78rem; color: var(--color-muted, #7c766e);">No tienes notificaciones sin leer.</span>
            </div>
        `;
    return;
  }

  listEl.innerHTML = visibleList
    .map((n) => {
      const isUnread = !readIds.includes(n.id);
      return `
            <div class="recep-notif-item ${isUnread ? "unread" : ""}" onclick="handleRecepNotifClick('${n.seccion || "seccion-citas"}', '${n.id}')" role="button" tabindex="0">
                <div class="recep-notif-icon-box" aria-hidden="true">${n.icono}</div>
                <div class="recep-notif-content">
                    <div class="recep-notif-title-row">
                        <span class="recep-notif-item-title">${escapeHTML(n.titulo)}</span>
                        <span class="recep-notif-time">${escapeHTML(n.tiempo || "")}</span>
                    </div>
                    <span class="recep-notif-desc">${escapeHTML(n.descripcion)}</span>
                </div>
            </div>
        `;
    })
    .join("");
}

function toggleNotificacionesRecepcionista(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (event && event.stopPropagation) event.stopPropagation();

  const popover = document.getElementById("recep-notif-popover");
  const btn = document.getElementById("topbar-btn-notif");
  if (!popover) return;

  const isOpen =
    popover.classList.contains("active") || popover.classList.contains("open");
  if (isOpen) {
    popover.classList.remove("active", "open");
    if (btn) btn.classList.remove("active");
  } else {
    popover.classList.add("active", "open");
    if (btn) btn.classList.add("active");
    renderRecepTopbarNotifications();
  }
}

function cerrarNotificacionesRecepcionista() {
  const popover = document.getElementById("recep-notif-popover");
  const btn = document.getElementById("topbar-btn-notif");
  if (popover) {
    popover.classList.remove("active", "open");
  }
  if (btn) {
    btn.classList.remove("active");
  }
}

function marcarNotificacionesLeidasRecepcionista(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (event && event.stopPropagation) event.stopPropagation();

  const allIds = notificacionesRecepCache.map((n) => n.id);
  saveRecepReadNotifIds(allIds);
  renderRecepTopbarNotifications();
  showRecepToast("Notificaciones marcadas como leídas", "info");
}

function confirmarLimpiarLeidasRecepcionista(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (event && event.stopPropagation) event.stopPropagation();

  const readIds = getRecepReadNotifIds();
  const readItemsToHide = notificacionesRecepCache.filter(
    (n) => readIds.includes(n.id) && !isRecepNotifHidden(n.id),
  );

  if (readItemsToHide.length === 0) {
    showRecepToast("No hay notificaciones leídas para ocultar.", "info");
    return;
  }

  cerrarNotificacionesRecepcionista();

  const confirmBody = `
        <div style="display:flex;flex-direction:column;align-items:center;gap:14px;padding:8px 12px 4px;text-align:center;">
            <div style="
                width:52px;height:52px;border-radius:50%;
                background:rgba(44, 74, 111, 0.1);
                border:1.5px solid rgba(44, 74, 111, 0.25);
                display:flex;align-items:center;justify-content:center;flex-shrink:0;
            ">
                <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-ai, #2C4A6F)" stroke-width="2" width="24" height="24">
                    <polyline points="20 6 9 17 4 12"/>
                </svg>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;max-width:340px;">
                <p style="margin:0;font-size:0.94rem;font-weight:700;color:var(--color-sumi,#1d1d1b);line-height:1.4;">
                    ¿Deseas ocultar las notificaciones ya leídas de esta bandeja?
                </p>
                <p style="margin:0;font-size:0.81rem;color:var(--color-muted,#7c766e);line-height:1.55;">
                    Esta acción ocultará visualmente las notificaciones leídas. Las notificaciones pendientes permanecerán visibles y no se eliminarán registros de la base de datos.
                </p>
            </div>
        </div>
    `;

  const confirmFooter = `
        <div style="display:flex;justify-content:center;align-items:center;gap:10px;width:100%;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" onclick="cerrarModal()">
                Cancelar
            </button>
            <button type="button" class="btn btn-primary btn-sm" onclick="cerrarModal(); ejecutarLimpiarLeidasRecepcionista()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
                Ocultar leídas
            </button>
        </div>
    `;

  abrirModal(
    "Limpiar notificaciones leídas",
    confirmBody,
    confirmFooter,
    false,
    "CENTRO DE NOTIFICACIONES ／ RECEPCIÓN",
  );
}

function ejecutarLimpiarLeidasRecepcionista() {
  const readIds = getRecepReadNotifIds();
  notificacionesRecepCache.forEach((n) => {
    if (readIds.includes(n.id)) {
      recepNotifsHiddenSet.add(String(n.id));
    }
  });

  try {
    sessionStorage.setItem(
      "petland_recep_hidden_notifs",
      JSON.stringify(Array.from(recepNotifsHiddenSet)),
    );
  } catch (e) {}

  renderRecepTopbarNotifications();
  showRecepToast("Notificaciones leídas ocultadas", "info");
}

function handleRecepNotifClick(seccionDestino, notifId) {
  const readIds = getRecepReadNotifIds();
  if (!readIds.includes(notifId)) {
    readIds.push(notifId);
    saveRecepReadNotifIds(readIds);
  }
  cerrarNotificacionesRecepcionista();
  renderRecepTopbarNotifications();

  if (seccionDestino) {
    cambiarSeccionRecepcionista(seccionDestino);
  }
}

// ── Modal de Agenda Rápida del Día ──────────────────────────────────────────
async function abrirModalAgendaRapidaRecep(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();

  try {
    const res = await fetch("backend/recepcion/dashboard.php", {
      credentials: "same-origin",
    });
    const json = await res.json();
    const agenda =
      json.success && json.data && Array.isArray(json.data.agenda_hoy)
        ? json.data.agenda_hoy
        : [];

    let contentHtml = "";
    if (agenda.length === 0) {
      contentHtml = `
                <div style="text-align: center; padding: 28px 16px; color: var(--color-muted, #7c766e);">
                    <div style="width: 48px; height: 48px; margin: 0 auto 12px auto; border-radius: 50%; background: var(--color-washi-light, #fbf9f4); border: 1px solid var(--color-suna-light, #e8e0d4); display: flex; align-items: center; justify-content: center; color: var(--color-gold, #b28a4a);">
                        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/>
                            <line x1="8" y1="2" x2="8" y2="6"/>
                            <line x1="3" y1="10" x2="21" y2="10"/>
                        </svg>
                    </div>
                    <strong style="color: var(--color-sumi, #1d1d1b); font-size: 0.95rem; display: block; margin-bottom: 4px;">Sin citas programadas para hoy</strong>
                    <p style="font-size: 0.82rem; margin: 0 0 16px 0;">No tienes pacientes en agenda para el día de hoy.</p>
                    <button type="button" class="btn btn-outline btn-sm" onclick="cerrarModal(); cambiarSeccionRecepcionista('seccion-citas');">Ir a Gestión de Citas →</button>
                </div>
            `;
    } else {
      contentHtml = `
                <div style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">
                    <span style="font-size: 0.82rem; color: var(--color-muted, #7c766e);">Citas registradas para hoy (${agenda.length})</span>
                    <button type="button" class="btn btn-outline btn-sm" style="font-size: 0.76rem; padding: 4px 10px;" onclick="cerrarModal(); cambiarSeccionRecepcionista('seccion-citas');">Ver todas las citas →</button>
                </div>
                <div class="recep-quick-agenda-list">
                    ${agenda
                      .map((c) => {
                        const especieIcon = getPetSpeciesIcon(c.especie);
                        const horaFmt = formatHoraSimple(c.hora_cita);
                        const badge = obtenerBadgeEstado(c.estado);
                        return `
                            <div class="recep-quick-agenda-item">
                                <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                                    <div class="recep-pet-icon-wrap" aria-hidden="true">
                                        ${especieIcon}
                                    </div>
                                    <div style="min-width: 0;">
                                        <strong style="display: block; font-size: 0.88rem; color: var(--color-sumi, #1d1d1b); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                                            ${escapeHTML(c.nombre_mascota)} <span style="font-size: 0.75rem; font-weight: 500; color: var(--color-muted, #7c766e);">(${escapeHTML(c.especie)})</span>
                                        </strong>
                                        <span style="font-size: 0.78rem; color: var(--color-muted, #7c766e);">
                                            ${escapeHTML(c.nombre_cliente || "Tutor")} · ${escapeHTML(c.nombre_servicio || "Consulta")}
                                        </span>
                                    </div>
                                </div>
                                <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                                    <span style="font-weight: 700; font-size: 0.84rem; color: var(--color-vermilion, #c63c32);">${horaFmt} hrs</span>
                                    ${badge}
                                    <button type="button" class="btn btn-primary btn-sm" style="font-size: 0.74rem; padding: 4px 8px;" onclick="cerrarModal(); abrirModalCita('${c.id_cita}');">Detalle</button>
                                </div>
                            </div>
                        `;
                      })
                      .join("")}
                </div>
            `;
    }

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>
            <button type="button" class="btn btn-primary" onclick="cerrarModal(); cambiarSeccionRecepcionista('seccion-citas');">Ir a Gestión de Citas</button>
        `;

    abrirModal(
      "Agenda Rápida del Día",
      contentHtml,
      footerHtml,
      true,
      "AGENDA ／ PET LAND",
    );
  } catch (e) {
    console.error("Error al cargar agenda rápida:", e);
    mostrarRespuestaModal(
      "Error",
      "No se pudo cargar la agenda del día.",
      true,
    );
  }
}

function formatearFechaChile(fechaStr) {
  if (!fechaStr) return "—";
  const str = String(fechaStr).trim();
  const partesEspacio = str.split(/[ T]/);
  const parteFecha = partesEspacio[0];
  const partes = parteFecha.split("-");
  if (partes.length === 3) {
    const fFmt = `${partes[2]}/${partes[1]}/${partes[0]}`;
    if (partesEspacio[1]) {
      const hFmt = partesEspacio[1].substring(0, 5);
      return `${fFmt} ${hFmt}`;
    }
    return fFmt;
  }
  return fechaStr;
}

function formatearHora(horaStr) {
  if (!horaStr) return "—";
  return horaStr.substring(0, 5) + " hrs";
}

function formatearCLP(monto) {
  const num = Number(monto) || 0;
  return "$" + num.toLocaleString("es-CL");
}

// ── 4. SECCIÓN 1: DASHBOARD / INICIO ──────────────────────────────────────────
async function cargarDashboard() {
  try {
    const res = await fetch("backend/recepcion/dashboard.php", {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) {
      const tbodyAgenda = document.getElementById("agenda-table-body");
      if (tbodyAgenda)
        tbodyAgenda.innerHTML = `<tr><td colspan="7" class="table-error-feedback">No fue posible cargar la agenda de hoy. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarDashboard()">Reintentar</button></td></tr>`;
      const tbodyProximas = document.getElementById("proximas-table-body");
      if (tbodyProximas)
        tbodyProximas.innerHTML = `<tr><td colspan="6" class="table-error-feedback">No fue posible cargar las próximas citas.</td></tr>`;
      renderizarPacientesRecientesDashboard([]);
      renderizarRecordatoriosDashboard([]);
      return;
    }

    const { kpis, agenda_hoy, proximas_citas, pacientes_recientes, recordatorios_recientes } = json.data;

    // Inicializar Centro de Notificaciones en Topbar
    initRecepNotifications(json.data);

    // Actualizar KPIs
    const elHoy = document.getElementById("kpi-citas-hoy");
    const elPend = document.getElementById("kpi-citas-pendientes");
    const elCli = document.getElementById("kpi-clientes-registrados");
    const elPag = document.getElementById("kpi-pagos-pendientes");

    if (elHoy) elHoy.textContent = kpis.citas_hoy || "0";
    if (elPend) elPend.textContent = kpis.citas_pendientes || "0";
    if (elCli) elCli.textContent = kpis.clientes_registrados || "0";
    if (elPag) elPag.textContent = kpis.pagos_pendientes || "0";

    // Actualizar KPI de Recordatorios de Hoy de forma asíncrona
    actualizarKpiRecordatoriosHoy();

    // Renderizar Pacientes Recientes en Dashboard
    renderizarPacientesRecientesDashboard(pacientes_recientes);

    // Renderizar Recordatorios Clínicos en Dashboard
    renderizarRecordatoriosDashboard(recordatorios_recientes);

    // Renderizar Agenda de Hoy
    const tbodyAgenda = document.getElementById("agenda-table-body");
    if (tbodyAgenda) {
      if (!agenda_hoy || agenda_hoy.length === 0) {
        tbodyAgenda.innerHTML = `<tr><td colspan="7" class="table-empty-feedback">No hay citas programadas para el día de hoy.</td></tr>`;
      } else {
        tbodyAgenda.innerHTML = agenda_hoy
          .map(
            (c) => `
                    <tr>
                        <td><strong>${formatearHora(c.hora_cita)}</strong></td>
                        <td>
                            <div class="cell-patient">
                                ${obtenerAvatarMascotaHtml(c.especie, c.nombre_mascota)}
                                <div class="patient-info">
                                    <strong>${c.nombre_mascota}</strong>
                                    <span class="patient-sub">${c.especie} · ${c.raza}</span>
                                </div>
                            </div>
                        </td>
                        <td>${c.nombre_cliente}</td>
                        <td>${c.nombre_veterinario}</td>
                        <td>${c.nombre_servicio}</td>
                        <td>${obtenerBadgeEstado(c.estado)}</td>
                        <td>
                            <div class="cell-actions">
                                <button class="btn btn-outline btn-sm" onclick="abrirModalCita('${c.id_cita}')">Ver detalle</button>
                                ${c.estado === "Pendiente" ? `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--brand-navy,#1e293b);font-weight:600" onclick="confirmarCitaRecep('${c.id_cita}')">Confirmar</button>` : ""}
                                ${c.estado !== "Cancelada" && c.estado !== "Completada" && c.estado !== "En atención" ? `<button type="button" class="btn btn-sm" style="background:var(--color-leaf,#2d6a4f);color:#fff" onclick="marcarLlegadaCitaRecep('${c.id_cita}')">Recibir</button>` : ""}
                                <button class="btn btn-primary btn-sm" onclick="abrirModalReprogramar('${c.id_cita}')">Gestionar</button>
                            </div>
                        </td>
                    </tr>
                `,
          )
          .join("");
      }
    }

    // Renderizar Próximas Citas
    const tbodyProximas = document.getElementById("proximas-table-body");
    if (tbodyProximas) {
      if (!proximas_citas || proximas_citas.length === 0) {
        tbodyProximas.innerHTML = `<tr><td colspan="6" class="table-empty-feedback">No hay próximas citas registradas.</td></tr>`;
      } else {
        tbodyProximas.innerHTML = proximas_citas
          .map(
            (p) => `
                    <tr>
                        <td>${formatearFechaChile(p.fecha_cita)}</td>
                        <td>${formatearHora(p.hora_cita)}</td>
                        <td class="cell-name">${p.nombre_mascota}</td>
                        <td>${p.nombre_cliente}</td>
                        <td>${p.nombre_veterinario}</td>
                        <td>${obtenerBadgeEstado(p.estado)}</td>
                    </tr>
                `,
          )
          .join("");
      }
    }
  } catch (e) {
    console.error("Error al cargar dashboard:", e);
    const tbodyAgenda = document.getElementById("agenda-table-body");
    if (tbodyAgenda)
      tbodyAgenda.innerHTML = `<tr><td colspan="7" class="table-error-feedback">No fue posible cargar la agenda de hoy. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarDashboard()">Reintentar</button></td></tr>`;
    const tbodyProximas = document.getElementById("proximas-table-body");
    if (tbodyProximas)
      tbodyProximas.innerHTML = `<tr><td colspan="6" class="table-error-feedback">No fue posible cargar las próximas citas.</td></tr>`;
    renderizarPacientesRecientesDashboard([]);
    renderizarRecordatoriosDashboard([]);
  }
}

/**
 * Renderiza dinámicamente la tarjeta «Pacientes recientes» en el Dashboard del Recepcionista
 */
function renderizarPacientesRecientesDashboard(pacientes) {
  const container = document.getElementById("dash-pacientes-recientes-list");
  if (!container) return;

  const lista = Array.isArray(pacientes) ? pacientes : [];

  if (lista.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 22px 10px; color: var(--color-muted, #7c766e);">
        <span style="font-size: 1.6rem; display: block; margin-bottom: 6px;" aria-hidden="true">🐾</span>
        <strong style="display: block; font-size: 0.84rem; color: var(--color-sumi, #2c2825); margin-bottom: 3px;">Sin atenciones recientes</strong>
        <span style="font-size: 0.76rem;">No hay pacientes con citas completadas recientemente.</span>
      </div>
    `;
    return;
  }

  container.innerHTML = lista
    .map((p) => {
      const idMascota = p.id_mascota || "";
      const nombre = escapeHTML(p.nombre_mascota || "Paciente");
      const especie = escapeHTML(p.especie || "");
      const raza = escapeHTML(p.raza || "");
      const tutor = escapeHTML(p.tutor_completo || "Sin tutor");
      const fechaAtencion = escapeHTML(p.ultima_atencion_formateada || "");
      const meta = [especie, raza, tutor].filter(Boolean).join(" · ");
      const fotoUrl = (p.foto_url && typeof p.foto_url === "string" && p.foto_url.trim() !== "" && p.foto_url !== "null")
        ? escapeHTML(p.foto_url.trim())
        : "";

      const avatarHtml = fotoUrl
        ? `<img src="${fotoUrl}" alt="${nombre}" class="recep-patient-avatar-img" loading="lazy" onerror="handlePetPhotoError(this, '${escapeHTML(p.especie || "")}')" />`
        : `<div class="recep-pet-icon-wrap">${getPetSpeciesIcon(p.especie || "")}</div>`;

      return `
        <a href="#seccion-mascotas" class="recep-patient-card-mini" onclick="abrirModalVerMascota('${idMascota}'); return false;" title="Ver ficha clínica de ${nombre}">
          <div class="recep-patient-left">
            <div class="recep-patient-avatar-mini" data-especie="${escapeHTML(p.especie || "")}">
              ${avatarHtml}
            </div>
            <div class="recep-patient-info-mini">
              <strong class="recep-patient-title-mini">${nombre}</strong>
              <span class="recep-patient-meta-mini">${meta}</span>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
            ${fechaAtencion ? `<span style="font-size: 0.72rem; color: var(--color-muted, #7c766e); white-space: nowrap;">${fechaAtencion}</span>` : ""}
            <span class="recep-patient-arrow" aria-hidden="true">→</span>
          </div>
        </a>
      `;
    })
    .join("");
}

/**
 * Renderiza dinámicamente la tarjeta «Recordatorios» en el Dashboard del Recepcionista
 */
function renderizarRecordatoriosDashboard(recordatorios) {
  const container = document.getElementById("dash-recordatorios-list");
  if (!container) return;

  const lista = Array.isArray(recordatorios) ? recordatorios : [];

  if (lista.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 22px 10px; color: var(--color-muted, #7c766e);">
        <span style="font-size: 1.6rem; display: block; margin-bottom: 6px;" aria-hidden="true">🔔</span>
        <strong style="display: block; font-size: 0.84rem; color: var(--color-sumi, #2c2825); margin-bottom: 3px;">Sin recordatorios pendientes</strong>
        <span style="font-size: 0.76rem;">No hay avisos ni controles programados para los próximos días.</span>
      </div>
    `;
    return;
  }

  container.innerHTML = lista
    .map((r) => {
      let rawTitulo = (r.titulo || "Aviso Clínico").trim();
      // Eliminar duplicación en la presentación cuando el título repite la palabra o categoría inicial (ej. "Control: Control ...")
      rawTitulo = rawTitulo.replace(/^([^:]+):\s*(?=\1\b)/i, "");
      const titulo = escapeHTML(rawTitulo);
      const badge = escapeHTML(r.badge || "");
      const badgeClass = escapeHTML(r.badge_class || "badge-pending");
      const icono = escapeHTML(r.icono || "🔔");
      const subtitulo = escapeHTML(r.subtitulo || "");

      let clickAction = "";
      if (r.id_cita) {
        clickAction = `onclick="abrirModalCita('${r.id_cita}')"`;
      } else if (r.id_mascota) {
        clickAction = `onclick="abrirModalVerMascota('${r.id_mascota}')"`;
      } else {
        clickAction = `onclick="cambiarSeccionRecepcionista('seccion-recordatorios', event)"`;
      }

      return `
        <div class="recep-alert-item" ${clickAction} title="Ver detalle">
          <div class="recep-alert-icon-box" aria-hidden="true">${icono}</div>
          <div class="recep-alert-content">
            <div class="recep-alert-top">
              <strong class="recep-alert-title">${titulo}</strong>
              <span class="badge ${badgeClass}">${badge}</span>
            </div>
            <span class="recep-alert-sub">${subtitulo}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

// ── 5. SECCIÓN 2: GESTIÓN DE CITAS ────────────────────────────────────────────
async function cargarCitas() {
  try {
    const searchVal =
      document.getElementById("citas-search-input")?.value || "";
    const estadoVal =
      document.getElementById("citas-estado-select")?.value || "all";
    const vetVal = document.getElementById("citas-vet-select")?.value || "all";
    const fechaVal = document.getElementById("citas-fecha-input")?.value || "";

    let url = "backend/recepcion/citas.php?";
    const params = new URLSearchParams();
    if (searchVal) params.append("search", searchVal);
    if (estadoVal && estadoVal !== "all") params.append("estado", estadoVal);
    if (vetVal && vetVal !== "all") params.append("id_profesional", vetVal);
    if (fechaVal) params.append("fecha", fechaVal);

    url += params.toString();

    const res = await fetch(url, { credentials: "same-origin" });
    const json = await res.json();

    const tbody = document.getElementById("citas-table-body");
    if (!tbody) return;

    if (!json.success || !json.data || json.data.length === 0) {
      tbody.innerHTML = `<tr id="citas-empty-row"><td colspan="8" class="table-empty-feedback table-empty-lg">No se encontraron citas con los criterios seleccionados.</td></tr>`;
      return;
    }

    tbody.innerHTML = json.data
      .map(
        (c) => `
            <tr class="cita-row" data-id-cita="${c.id_cita}" data-mascota="${escapeHTML(c.nombre_mascota)}" data-cliente="${escapeHTML(c.nombre_cliente)}" data-servicio="${escapeHTML(c.nombre_servicio)}" data-vet="${c.id_profesional}" data-estado="${c.estado}" data-fecha="${c.fecha_cita}">
                <td>${formatearFechaChile(c.fecha_cita)}</td>
                <td>${formatearHora(c.hora_cita)}</td>
                <td class="cell-name" title="${escapeHTML(c.nombre_mascota)}">${escapeHTML(c.nombre_mascota)}</td>
                <td title="${escapeHTML(c.nombre_cliente)}">${escapeHTML(c.nombre_cliente)}</td>
                <td title="${escapeHTML(c.nombre_veterinario)}">${escapeHTML(c.nombre_veterinario)}</td>
                <td class="cell-servicio" title="${escapeHTML(c.nombre_servicio)}">${escapeHTML(c.nombre_servicio)}</td>
                <td>${obtenerBadgeEstado(c.estado)}</td>
                <td>
                    <div class="cell-actions recep-table-actions-compact">
                        <button type="button" class="btn btn-outline btn-xs" onclick="abrirModalCita('${c.id_cita}')" title="Ver detalle completo de la cita #${c.id_cita}">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                            <span>Detalle</span>
                        </button>
                        ${c.estado === "Pendiente" ? `<button type="button" class="btn btn-confirm-action btn-xs" onclick="confirmarCitaRecep('${c.id_cita}')" title="Confirmar cita médica"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> <span>Confirmar</span></button>` : ""}
                        ${c.estado !== "Cancelada" && c.estado !== "Completada" && c.estado !== "En atención" ? `<button type="button" class="btn btn-receive-action btn-xs" onclick="marcarLlegadaCitaRecep('${c.id_cita}')" title="Registrar llegada del paciente a recepción"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> <span>Recibir</span></button>` : ""}
                        <button type="button" class="btn btn-ghost btn-xs" onclick="abrirModalReprogramar('${c.id_cita}')" title="Reprogramar fecha u hora">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><polyline points="12 14 12 16 14 16"/></svg>
                            <span>Reagendar</span>
                        </button>
                        ${c.estado !== "Cancelada" ? `<button type="button" class="btn btn-cancel-action btn-xs" onclick="abrirModalCancelar('${c.id_cita}')" title="Cancelar esta cita médica"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> <span>Anular</span></button>` : ""}
                    </div>
                </td>
            </tr>
        `,
      )
      .join("");

    // Cargar lista de veterinarios en el select de filtro si está vacío
    const selectVet = document.getElementById("citas-vet-select");
    if (selectVet && selectVet.options.length <= 1) {
      await poblarSelectVeterinarios(selectVet);
    }
  } catch (e) {
    console.error("Error al cargar citas:", e);
    const tbody = document.getElementById("citas-table-body");
    if (tbody) {
      tbody.innerHTML = `<tr id="citas-error-row"><td colspan="8" class="table-error-feedback table-empty-lg">No fue posible cargar las citas médicas. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarCitas()">Reintentar</button></td></tr>`;
    }
  }
}

async function poblarSelectVeterinarios(selectEl) {
  if (!selectEl) return;
  try {
    const res = await fetch("backend/recepcion/disponibilidad.php", {
      credentials: "same-origin",
    });
    const json = await res.json();
    if (json.success && json.profesionales) {
      veterinariosCache = json.profesionales;
      const currentVal = selectEl.value;
      selectEl.innerHTML =
        '<option value="all">Todos los veterinarios</option>' +
        json.profesionales
          .map(
            (p) => `
                <option value="${p.id_profesional}">${p.nombre_veterinario} (${p.especialidad})</option>
            `,
          )
          .join("");
      if (currentVal) selectEl.value = currentVal;
    }
  } catch (e) {}
}

function limpiarFiltrosCitas() {
  const search = document.getElementById("citas-search-input");
  const estado = document.getElementById("citas-estado-select");
  const vet = document.getElementById("citas-vet-select");
  const fecha = document.getElementById("citas-fecha-input");

  if (search) search.value = "";
  if (estado) estado.value = "all";
  if (vet) vet.value = "all";
  if (fecha) fecha.value = "";

  cargarCitas();
}

// ── 6. MODALES DE GESTIÓN DE CITAS ────────────────────────────────────────────
async function abrirModalCita(idCita) {
  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) {
      mostrarRespuestaModal(
        "Error",
        "No se pudo cargar la información de la cita.",
        true,
      );
      return;
    }

    const c = json.data;
    const nroCitaFmt = String(c.id_cita).padStart(4, "0");
    const badgeHTML = obtenerBadgeEstado(c.estado);

    // Resolver fotografía oficial de la mascota usando la función unificada getPetPhotoUrlRecepcion
    const petObj = {
      id_mascota: c.id_mascota || 0,
      foto_url: c.foto_url || c.foto_mascota || c.foto || c.imagen || "",
      especie: c.especie || "",
      raza: c.raza || "",
      nombre: c.nombre_mascota || c.nombre || "",
    };

    const photoUrl =
      typeof window.getPetPhotoUrlRecepcion === "function"
        ? window.getPetPhotoUrlRecepcion(petObj)
        : getPetPhotoUrlRecepcion(petObj);

    const espNorm = String(c.especie || "").toLowerCase();
    const fallbackUrl =
      espNorm.includes("felin") ||
      espNorm.includes("gato") ||
      espNorm.includes("cat")
        ? "assets/images/mascotas/generic-cat.jpg"
        : "assets/images/mascotas/generic-dog.jpg";

    const avatarHtml = `
          <div class="vet-patient-avatar">
            <img src="${escapeHTML(photoUrl)}"
                 alt="${escapeHTML(c.nombre_mascota || "Paciente")}"
                 onerror="this.onerror=null; this.src='${escapeHTML(fallbackUrl)}';" />
          </div>
        `;

    const bodyHtml = `
            <div class="vet-clinical-modal">
                <!-- 1. Tarjeta Principal de Identificación del Paciente -->
                <div class="vet-patient-card">
                    ${avatarHtml}
                    <div class="vet-patient-main">
                        <span class="vet-patient-kicker">FICHA DE ATENCIÓN ／ PET LAND</span>
                        <h3 class="vet-patient-name">${escapeHTML(c.nombre_mascota || "Paciente")}</h3>
                        <div class="vet-patient-tags">
                            <span class="vet-patient-pill">🐾 ${escapeHTML(c.especie || "Especie no reg.")}</span>
                            <span class="vet-patient-pill">${escapeHTML(c.raza || "Mestizo")}</span>
                            ${c.sexo ? `<span class="vet-patient-pill">${escapeHTML(c.sexo)}</span>` : ""}
                            ${c.peso_kg ? `<span class="vet-patient-pill">⚖️ ${Number(c.peso_kg).toFixed(2).replace(".", ",")} kg</span>` : ""}
                        </div>
                    </div>
                    <div class="vet-patient-status-box">
                        <span class="vet-patient-service-highlight">${escapeHTML(c.nombre_servicio || "Consulta General")}</span>
                        <div class="vet-patient-status-row">
                            <span class="vet-patient-folio">Cita #${nroCitaFmt}</span>
                            ${badgeHTML}
                        </div>
                    </div>
                </div>

                <!-- 2. Cuadrícula de Información en 2 Columnas -->
                <div class="vet-info-grid">
                    <!-- Columna Izquierda: Datos del Tutor -->
                    <div class="vet-info-card">
                        <div class="vet-info-card-header">
                            <span class="vet-info-card-icon">👤</span>
                            <h4>DATOS DEL TUTOR</h4>
                        </div>
                        <div class="vet-info-card-body">
                            <div class="vet-info-field">
                                <label>Nombre Completo</label>
                                <span class="vet-info-val-highlight">${escapeHTML(c.nombre_cliente || "Sin tutor asignado")}</span>
                            </div>
                            <div class="vet-info-field">
                                <label>Teléfono</label>
                                <span>${escapeHTML(c.telefono_cliente || "No registrado")}</span>
                            </div>
                            <div class="vet-info-field">
                                <label>Correo Electrónico</label>
                                <span>${escapeHTML(c.email_cliente || "No registrado")}</span>
                            </div>
                        </div>
                    </div>

                    <!-- Columna Derecha: Datos de la Atención -->
                    <div class="vet-info-card">
                        <div class="vet-info-card-header">
                            <span class="vet-info-card-icon">🩺</span>
                            <h4>DATOS DE LA ATENCIÓN</h4>
                        </div>
                        <div class="vet-info-card-body">
                            <div class="vet-info-field">
                                <label>Fecha y Hora</label>
                                <span class="vet-info-val-highlight">${formatearFechaChile(c.fecha_cita)} a las ${formatearHora(c.hora_cita)} hrs</span>
                            </div>
                            <div class="vet-info-field">
                                <label>Servicio Clínico</label>
                                <span>${escapeHTML(c.nombre_servicio || "Consulta")}</span>
                            </div>
                            <div class="vet-info-field">
                                <label>Médico Veterinario</label>
                                <span class="vet-info-val-highlight">${escapeHTML(c.nombre_veterinario || "Dr. Alejandro Morales")}${c.especialidad ? " · " + escapeHTML(c.especialidad) : ""}</span>
                            </div>
                            <div class="vet-info-field">
                                <label>Modalidad de Atención</label>
                                <span class="vet-info-meta">Consulta Presencial · Box Clínico</span>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 3. Motivo de Consulta -->
                <div class="vet-clinical-section">
                    <div class="vet-clinical-sec-header">
                        <span class="vet-clinical-sec-icon">📝</span>
                        <h4>MOTIVO DE CONSULTA</h4>
                    </div>
                    <div class="vet-clinical-sec-body">
                        <p>${escapeHTML(c.motivo || "Consulta médica veterinaria general.")}</p>
                    </div>
                </div>

                ${
                  c.observaciones && String(c.observaciones).trim() !== ""
                    ? `
                <!-- 4. Observaciones Clínicas -->
                <div class="vet-clinical-section">
                    <div class="vet-clinical-sec-header">
                        <span class="vet-clinical-sec-icon">📋</span>
                        <h4>OBSERVACIONES CLÍNICAS</h4>
                    </div>
                    <div class="vet-clinical-sec-body">
                        <p>${escapeHTML(String(c.observaciones).trim())}</p>
                    </div>
                </div>`
                    : ""
                }
            </div>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>
            ${c.estado === "Pendiente" ? `<button type="button" class="btn btn-ghost" style="font-weight:600;color:var(--brand-navy)" onclick="cerrarModal(); confirmarCitaRecep('${c.id_cita}')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:4px"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Confirmar cita</button>` : ""}
            ${c.estado !== "Cancelada" && c.estado !== "Completada" && c.estado !== "En atención" ? `<button type="button" class="btn btn-success" style="background:var(--color-leaf,#2d6a4f);color:#fff" onclick="cerrarModal(); marcarLlegadaCitaRecep('${c.id_cita}')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:4px"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> Marcar llegada (En atención)</button>` : ""}
            ${c.estado !== "Cancelada" ? `<button type="button" class="btn btn-primary" onclick="cerrarModal(); abrirModalReprogramar('${c.id_cita}')">Reprogramar cita</button>` : ""}
        `;

    abrirModal(`Detalle de Cita Médica #${nroCitaFmt}`, bodyHtml, footerHtml);
  } catch (e) {
    mostrarRespuestaModal(
      "Error de Conexión",
      "No fue posible consultar los datos de la cita.",
      true,
    );
  }
}

// ── COMPONENTES PERSONALIZADOS PET LAND: SELECTORES DE FECHA Y HORA ──────────
/**
 * Genera opciones estándar de horarios clínicos para selects (08:30 a 19:30 cada 30 min).
 * Si la hora actual no coincide con un bloque estándar (ej: 09:15), se incluye como seleccionada.
 */
function generarOpcionesHorasClinicas(horaSeleccionada = "") {
  const bloques = [
    "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
    "12:00", "12:30", "13:00", "13:30", "14:00", "14:30", "15:00",
    "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30",
    "19:00", "19:30"
  ];
  const horaSelClean = (horaSeleccionada || "").trim().substring(0, 5);
  let html = '<option value="">Seleccione horario de atención...</option>';

  if (horaSelClean && !bloques.includes(horaSelClean)) {
    html += `<option value="${horaSelClean}" selected>${horaSelClean} hrs (Horario actual)</option>`;
  }

  for (const b of bloques) {
    const isSelected = b === horaSelClean ? "selected" : "";
    html += `<option value="${b}" ${isSelected}>${b} hrs</option>`;
  }
  return html;
}
window.generarOpcionesHorasClinicas = generarOpcionesHorasClinicas;

/**
 * Inicializa el selector de fecha accesible Pet Land en el contenedor del input indicado.
 * Corrige el posicionamiento para no pegarse al borde del modal ni sobresalir por la izquierda.
 * @param {string} inputId ID del input que contiene el valor YYYY-MM-DD
 * @param {string|null} minDateStr Fecha mínima seleccionable (por defecto hoy)
 */
function initPetLandDatePicker(inputId, minDateStr = null) {
  if (window.PetLandDatePicker && typeof window.PetLandDatePicker.init === "function") {
    return window.PetLandDatePicker.init(inputId, minDateStr);
  }
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;

  const wrapEl = inputEl.closest(".petland-datepicker-wrap") || inputEl.parentElement;
  if (!wrapEl) return;

  const existingDropdown = wrapEl.querySelector(".petland-calendar-dropdown");
  if (existingDropdown) existingDropdown.remove();

  const dHoy = new Date();
  const hoyStr = `${dHoy.getFullYear()}-${String(dHoy.getMonth() + 1).padStart(2, "0")}-${String(dHoy.getDate()).padStart(2, "0")}`;
  const minDate = minDateStr || hoyStr;

  let fechaSel = inputEl.value ? inputEl.value : hoyStr;
  inputEl.value = fechaSel;

  const partes = fechaSel.split("-");
  let viewYear = parseInt(partes[0], 10) || dHoy.getFullYear();
  let viewMonth = (parseInt(partes[1], 10) || (dHoy.getMonth() + 1)) - 1;

  const dropdown = document.createElement("div");
  dropdown.className = "petland-calendar-dropdown";
  dropdown.setAttribute("role", "dialog");
  dropdown.setAttribute("aria-label", "Calendario de selección de fecha");
  dropdown.innerHTML = `
    <div class="petland-cal-header">
      <button type="button" class="petland-cal-nav-btn petland-cal-prev" aria-label="Mes anterior">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
      </button>
      <div class="petland-cal-title"></div>
      <button type="button" class="petland-cal-nav-btn petland-cal-next" aria-label="Mes siguiente">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
    </div>
    <div class="petland-cal-weekdays">
      <span>Lu</span><span>Ma</span><span>Mi</span><span>Ju</span><span>Vi</span><span>Sá</span><span>Do</span>
    </div>
    <div class="petland-cal-days"></div>
    <div class="petland-cal-footer">
      <button type="button" class="petland-cal-btn-text petland-cal-today-btn">Ir a Hoy</button>
      <button type="button" class="petland-cal-btn-close">Cerrar</button>
    </div>
  `;
  wrapEl.appendChild(dropdown);

  const titleEl = dropdown.querySelector(".petland-cal-title");
  const daysContainer = dropdown.querySelector(".petland-cal-days");
  const prevBtn = dropdown.querySelector(".petland-cal-prev");
  const nextBtn = dropdown.querySelector(".petland-cal-next");
  const todayBtn = dropdown.querySelector(".petland-cal-today-btn");
  const closeBtn = dropdown.querySelector(".petland-cal-btn-close");

  const nombresMeses = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];

  function renderizarDias() {
    titleEl.textContent = `${nombresMeses[viewMonth]} ${viewYear}`;
    daysContainer.innerHTML = "";

    const primerDia = new Date(viewYear, viewMonth, 1);
    let diaSemanaInicio = primerDia.getDay();
    diaSemanaInicio = diaSemanaInicio === 0 ? 7 : diaSemanaInicio;

    const diasEnMes = new Date(viewYear, viewMonth + 1, 0).getDate();
    const diasEnMesAnterior = new Date(viewYear, viewMonth, 0).getDate();

    for (let i = diaSemanaInicio - 1; i > 0; i--) {
      const d = diasEnMesAnterior - i + 1;
      const span = document.createElement("span");
      span.className = "petland-cal-day other-month";
      span.textContent = d;
      daysContainer.appendChild(span);
    }

    for (let d = 1; d <= diasEnMes; d++) {
      const fechaIso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "petland-cal-day";
      btn.textContent = d;
      btn.setAttribute("data-date", fechaIso);

      if (fechaIso === hoyStr) {
        btn.classList.add("today");
      }
      if (fechaIso === inputEl.value) {
        btn.classList.add("selected");
      }
      if (minDate && fechaIso < minDate) {
        btn.classList.add("disabled");
        btn.setAttribute("disabled", "true");
        btn.setAttribute("aria-disabled", "true");
      } else {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          inputEl.value = fechaIso;
          inputEl.dispatchEvent(new Event("input", { bubbles: true }));
          inputEl.dispatchEvent(new Event("change", { bubbles: true }));
          cerrar();
          inputEl.focus();
        });
      }
      daysContainer.appendChild(btn);
    }

    const totalCeldas = (diaSemanaInicio - 1) + diasEnMes;
    const celdasRestantes = (7 - (totalCeldas % 7)) % 7;
    for (let i = 1; i <= celdasRestantes; i++) {
      const span = document.createElement("span");
      span.className = "petland-cal-day other-month";
      span.textContent = i;
      daysContainer.appendChild(span);
    }
  }

  function posicionarDropdownDefensivo() {
    dropdown.style.left = "0";
    dropdown.style.right = "auto";
    const dropdownRect = dropdown.getBoundingClientRect();
    const container = wrapEl.closest(".modal-box") || wrapEl.closest(".card") || document.querySelector(".portal-main") || document.body;
    const containerRect = container.getBoundingClientRect();

    // Si sobresale por la derecha del contenedor
    if (dropdownRect.right > containerRect.right - 10) {
      dropdown.style.left = "auto";
      dropdown.style.right = "0";
    }

    // Si sobresale por la izquierda del contenedor visible
    const newRect = dropdown.getBoundingClientRect();
    if (newRect.left < containerRect.left + 8) {
      const offset = (containerRect.left + 8) - newRect.left;
      dropdown.style.left = `${offset}px`;
      dropdown.style.right = "auto";
    }
  }

  function abrir() {
    document.querySelectorAll(".petland-calendar-dropdown.open, .petland-time-dropdown.open").forEach(d => d.classList.remove("open"));
    document.querySelectorAll(".petland-datepicker-wrap.open, .petland-timepicker-wrap.open").forEach(w => w.classList.remove("open"));

    wrapEl.classList.add("open");
    dropdown.classList.add("open");

    posicionarDropdownDefensivo();

    if (inputEl.value) {
      const p = inputEl.value.split("-");
      if (p.length === 3) {
        viewYear = parseInt(p[0], 10) || viewYear;
        viewMonth = (parseInt(p[1], 10) - 1) || viewMonth;
      }
    }
    renderizarDias();
  }

  function cerrar() {
    dropdown.classList.remove("open");
    wrapEl.classList.remove("open");
  }

  function toggle() {
    if (dropdown.classList.contains("open")) {
      cerrar();
    } else {
      abrir();
    }
  }

  prevBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    viewMonth--;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear--;
    }
    renderizarDias();
  });

  nextBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    viewMonth++;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear++;
    }
    renderizarDias();
  });

  todayBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    inputEl.value = hoyStr;
    viewYear = dHoy.getFullYear();
    viewMonth = dHoy.getMonth();
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    cerrar();
    inputEl.focus();
  });

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cerrar();
  });

  inputEl.addEventListener("click", (e) => {
    e.stopPropagation();
    toggle();
  });

  const iconBtn = wrapEl.querySelector(".petland-control-icon");
  if (iconBtn) {
    iconBtn.style.cursor = "pointer";
    iconBtn.style.pointerEvents = "auto";
    iconBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggle();
    });
  }

  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
      e.preventDefault();
      abrir();
    } else if (e.key === "Escape") {
      cerrar();
    }
  });

  document.addEventListener("click", (e) => {
    if (!wrapEl.contains(e.target)) {
      cerrar();
    }
  });
}
window.initPetLandDatePicker = initPetLandDatePicker;

/**
 * Inicializa el selector de horario personalizado Pet Land con menú deslizable compacto (max-height con scrollbar).
 * Evita que la lista cubra excesivamente el formulario y se integra con la estética Pet Land.
 * @param {string} inputId ID del input que almacenará la hora HH:MM
 * @param {string} horaSeleccionada Hora opcional preseleccionada
 */
function initPetLandTimePicker(inputId, horaSeleccionada = "") {
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;

  const wrapEl = inputEl.closest(".petland-timepicker-wrap") || inputEl.parentElement;
  if (!wrapEl) return;

  const existingDropdown = wrapEl.querySelector(".petland-time-dropdown");
  if (existingDropdown) existingDropdown.remove();

  const bloques = [
    "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
    "12:00", "12:30", "13:00", "13:30", "14:00", "14:30", "15:00",
    "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30",
    "19:00", "19:30"
  ];

  let horaVal = (horaSeleccionada || inputEl.value || "").trim().substring(0, 5);
  inputEl.value = horaVal;

  const dropdown = document.createElement("div");
  dropdown.className = "petland-time-dropdown";
  dropdown.setAttribute("role", "listbox");
  dropdown.setAttribute("aria-label", "Bloques de atención clínica");
  dropdown.innerHTML = `
    <div class="petland-time-header">
      <span>Horarios de Atención Clínica (30 min)</span>
    </div>
    <div class="petland-time-options" tabindex="-1"></div>
  `;
  wrapEl.appendChild(dropdown);

  const optionsContainer = dropdown.querySelector(".petland-time-options");

  function renderizarOpciones() {
    optionsContainer.innerHTML = "";
    const horaActualVal = (inputEl.value || "").trim().substring(0, 5);

    if (horaActualVal && !bloques.includes(horaActualVal)) {
      const btnActual = document.createElement("button");
      btnActual.type = "button";
      btnActual.className = "petland-time-option selected";
      btnActual.setAttribute("data-time", horaActualVal);
      btnActual.innerHTML = `
        <span><strong>${horaActualVal} hrs</strong></span>
        <span class="petland-time-badge">Actual</span>
      `;
      btnActual.addEventListener("click", (e) => {
        e.stopPropagation();
        seleccionarHora(horaActualVal);
      });
      optionsContainer.appendChild(btnActual);
    }

    bloques.forEach((b) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "petland-time-option";
      btn.setAttribute("data-time", b);
      if (b === horaActualVal) {
        btn.classList.add("selected");
      }
      const esManana = parseInt(b.split(":")[0], 10) < 13;
      btn.innerHTML = `
        <span>${b} hrs</span>
        <span class="petland-time-badge">${esManana ? "Mañana" : "Tarde"}</span>
      `;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        seleccionarHora(b);
      });
      optionsContainer.appendChild(btn);
    });
  }

  function seleccionarHora(horaStr) {
    inputEl.value = horaStr;
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    cerrar();
    inputEl.focus();
  }

  function posicionarDropdownDefensivo() {
    dropdown.style.left = "0";
    dropdown.style.right = "0";
    const dropdownRect = dropdown.getBoundingClientRect();
    const container = wrapEl.closest(".modal-box") || wrapEl.closest(".card") || document.querySelector(".portal-main") || document.body;
    const containerRect = container.getBoundingClientRect();

    if (dropdownRect.right > containerRect.right - 10) {
      dropdown.style.left = "auto";
      dropdown.style.right = "0";
    }
  }

  function abrir() {
    document.querySelectorAll(".petland-calendar-dropdown.open, .petland-time-dropdown.open").forEach(d => d.classList.remove("open"));
    document.querySelectorAll(".petland-datepicker-wrap.open, .petland-timepicker-wrap.open").forEach(w => w.classList.remove("open"));

    wrapEl.classList.add("open");
    dropdown.classList.add("open");
    posicionarDropdownDefensivo();
    renderizarOpciones();

    setTimeout(() => {
      const selOption = optionsContainer.querySelector(".petland-time-option.selected");
      if (selOption) {
        selOption.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }, 40);
  }

  function cerrar() {
    dropdown.classList.remove("open");
    wrapEl.classList.remove("open");
  }

  function toggle() {
    if (dropdown.classList.contains("open")) {
      cerrar();
    } else {
      abrir();
    }
  }

  inputEl.addEventListener("click", (e) => {
    e.stopPropagation();
    toggle();
  });

  const iconBtn = wrapEl.querySelector(".petland-control-icon");
  if (iconBtn) {
    iconBtn.style.cursor = "pointer";
    iconBtn.style.pointerEvents = "auto";
    iconBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggle();
    });
  }

  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
      e.preventDefault();
      abrir();
    } else if (e.key === "Escape") {
      cerrar();
    }
  });

  document.addEventListener("click", (e) => {
    if (!wrapEl.contains(e.target)) {
      cerrar();
    }
  });

  renderizarOpciones();
}
window.initPetLandTimePicker = initPetLandTimePicker;

async function abrirModalReprogramar(idCita) {
  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      credentials: "same-origin",
    });
    const json = await res.json();
    if (!json.success || !json.data) return;

    const c = json.data;

    // AUD-REG-01: Reutilizar o cargar catálogos activos de veterinarios y servicios
    if (!Array.isArray(veterinariosCache) || veterinariosCache.length === 0) {
      try {
        const resDisp = await fetch("backend/recepcion/disponibilidad.php", {
          credentials: "same-origin",
        });
        const jsonDisp = await resDisp.json();
        if (jsonDisp.success && Array.isArray(jsonDisp.profesionales)) {
          veterinariosCache = jsonDisp.profesionales;
        }
      } catch (_) {}
    }

    if (!Array.isArray(serviciosCache) || serviciosCache.length === 0) {
      try {
        const resServ = await fetch("backend/recepcion/servicios.php", {
          credentials: "same-origin",
        });
        const jsonServ = await resServ.json();
        if (jsonServ.success && Array.isArray(jsonServ.data)) {
          serviciosCache = jsonServ.data;
        }
      } catch (_) {}
    }

    const currentVetId = Number(c.id_profesional);
    const currentSrvId = Number(c.id_servicio);

    let vetEncontrado = false;
    let vetOptions = (veterinariosCache || [])
      .map((p) => {
        const sel = Number(p.id_profesional) === currentVetId;
        if (sel) vetEncontrado = true;
        const nombreProf = p.nombre_veterinario || p.nombre_completo || "Dr(a). Profesional";
        const esp = p.especialidad ? ` (${p.especialidad})` : "";
        return `<option value="${p.id_profesional}" ${sel ? "selected" : ""}>${escapeHTML(nombreProf + esp)}</option>`;
      })
      .join("");

    // Conservar opción histórica/inactiva si la asignación previa no figura en el catálogo activo
    if (!vetEncontrado && currentVetId > 0) {
      const nombreActual = c.nombre_veterinario ? `${c.nombre_veterinario} (Actual)` : `Profesional #${currentVetId} (Actual)`;
      vetOptions = `<option value="${currentVetId}" selected>${escapeHTML(nombreActual)}</option>` + vetOptions;
    }

    let srvEncontrado = false;
    let srvOptions = (serviciosCache || [])
      .map((s) => {
        const sel = Number(s.id_servicio) === currentSrvId;
        if (sel) srvEncontrado = true;
        const precioTxt = typeof formatearCLP === "function" ? ` (${formatearCLP(s.precio)})` : "";
        return `<option value="${s.id_servicio}" ${sel ? "selected" : ""}>${escapeHTML(s.nombre_servicio + precioTxt)}</option>`;
      })
      .join("");

    if (!srvEncontrado && currentSrvId > 0) {
      const nombreActual = c.nombre_servicio ? `${c.nombre_servicio} (Actual)` : `Servicio #${currentSrvId} (Actual)`;
      srvOptions = `<option value="${currentSrvId}" selected>${escapeHTML(nombreActual)}</option>` + srvOptions;
    }

    const bodyHtml = `
            <form id="form-reprogramar-cita-recep" onsubmit="ejecutarReprogramarCita(event, '${c.id_cita}')">
                <div style="margin-bottom:16px;padding:12px;border-radius:var(--recep-radius-md);background:var(--recep-bg);border:1px solid var(--recep-border)">
                    <span style="font-size:12px;color:var(--recep-text-muted)">Cita #00${c.id_cita} — ${escapeHTML(c.nombre_mascota || "")}</span>
                    <p style="margin:4px 0 0 0;font-size:13px;font-weight:600;color:var(--brand-navy)">Cliente: ${escapeHTML(c.nombre_cliente || "")} · ${escapeHTML(c.nombre_servicio || "")}</p>
                    <small style="color:var(--recep-text-muted)">Médico actual: ${escapeHTML(c.nombre_veterinario || "")}</small>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label for="rep-vet-recep">Médico Veterinario</label>
                        <select id="rep-vet-recep" class="form-control" required>
                            ${vetOptions}
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="rep-servicio-recep">Servicio Clínico</label>
                        <select id="rep-servicio-recep" class="form-control" required>
                            ${srvOptions}
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="rep-fecha-recep">Nueva Fecha</label>
                        <div class="petland-datepicker-wrap" id="wrap-rep-fecha-recep">
                            <div class="petland-control-wrap">
                                <input type="text" id="rep-fecha-recep" class="form-control" value="${c.fecha_cita}" placeholder="AAAA-MM-DD" autocomplete="off" required readonly>
                                <span class="petland-control-icon" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                                        <line x1="16" y1="2" x2="16" y2="6"></line>
                                        <line x1="8" y1="2" x2="8" y2="6"></line>
                                        <line x1="3" y1="10" x2="21" y2="10"></line>
                                    </svg>
                                </span>
                            </div>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="rep-hora-recep">Nueva Hora</label>
                        <div class="petland-timepicker-wrap" id="wrap-rep-hora-recep">
                            <div class="petland-control-wrap">
                                <input type="text" id="rep-hora-recep" class="form-control" value="${(c.hora_cita || "").substring(0, 5)}" placeholder="HH:MM" autocomplete="off" required readonly>
                                <span class="petland-control-icon" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                        <circle cx="12" cy="12" r="10"></circle>
                                        <polyline points="12 6 12 12 16 14"></polyline>
                                    </svg>
                                </span>
                            </div>
                        </div>
                    </div>
                    <div class="form-group full-width">
                        <label for="rep-motivo-recep">Motivo de Reprogramación</label>
                        <textarea id="rep-motivo-recep" class="form-control" rows="2" placeholder="Indicar razón del cambio de horario o solicitud del tutor..."></textarea>
                    </div>
                </div>
            </form>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
            <button type="submit" id="btn-submit-reprogramar" form="form-reprogramar-cita-recep" class="btn btn-primary">Confirmar reprogramación</button>
        `;

    abrirModal("Reprogramar Cita", bodyHtml, footerHtml);
    initPetLandDatePicker("rep-fecha-recep");
    initPetLandTimePicker("rep-hora-recep", (c.hora_cita || "").substring(0, 5));
  } catch (e) {
    mostrarRespuestaModal(
      "Error",
      "No se pudo abrir el formulario de reprogramación.",
      true,
    );
  }
}

async function ejecutarReprogramarCita(event, idCita) {
  event.preventDefault();
  if (isReprogramandoCita) return;

  const fecha = document.getElementById("rep-fecha-recep")?.value;
  const hora = document.getElementById("rep-hora-recep")?.value;
  const motivo = document.getElementById("rep-motivo-recep")?.value || "";
  const idProf = document.getElementById("rep-vet-recep")?.value;
  const idServ = document.getElementById("rep-servicio-recep")?.value;

  if (!fecha || !hora) {
    alert("Por favor ingrese fecha y hora válidas.");
    return;
  }

  const payload = {
    fecha_cita: fecha,
    hora_cita: hora,
    motivo_reprogramacion: motivo,
    estado: "Reprogramada",
  };

  if (idProf && Number(idProf) > 0) {
    payload.id_profesional = Number(idProf);
  }
  if (idServ && Number(idServ) > 0) {
    payload.id_servicio = Number(idServ);
  }

  isReprogramandoCita = true;
  const btnSubmit =
    document.getElementById("btn-submit-reprogramar") ||
    event.submitter ||
    document.querySelector('#form-reprogramar-cita-recep button[type="submit"]');
  const originalText = btnSubmit ? btnSubmit.textContent : "Confirmar reprogramación";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = "Procesando...";
  }

  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    const json = await res.json();

    if (json.success) {
      mostrarRespuestaModal(
        "Cita Reprogramada",
        "La nueva fecha y horario han sido guardados exitosamente.",
      );
      cargarCitas();
      cargarDashboard();
      sincronizarDisponibilidadTrasCambioCita();
    } else {
      mostrarRespuestaModal(
        "No se pudo reprogramar",
        json.message || "Error al actualizar horario.",
        true,
      );
    }
  } catch (e) {
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor.",
      true,
    );
  } finally {
    isReprogramandoCita = false;
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.textContent = originalText;
    }
  }
}

async function abrirModalCancelar(idCita) {
  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      credentials: "same-origin",
    });
    const json = await res.json();
    if (!json.success || !json.data) return;

    const c = json.data;
    const bodyHtml = `
            <form id="form-cancelar-cita-recep" onsubmit="ejecutarCancelarCita(event, '${c.id_cita}')">
                <div style="margin-bottom:16px;padding:14px;border-radius:var(--recep-radius-md);background:var(--brand-red-light);border:1px solid rgba(220,38,38,0.2)">
                    <strong style="color:var(--brand-red);display:block;margin-bottom:4px">¿Estás seguro de cancelar esta cita médica?</strong>
                    <span style="font-size:12px;color:var(--recep-text-main)">Cita Folio #00${c.id_cita} — Paciente ${escapeHTML(c.nombre_mascota || "")} (${escapeHTML(c.nombre_cliente || "")}).</span>
                </div>
                <div class="form-group">
                    <label for="canc-motivo-recep">Motivo de Cancelación</label>
                    <textarea id="canc-motivo-recep" class="form-control" rows="2" placeholder="Indicar causa de anulación informada por el cliente..." required></textarea>
                </div>
            </form>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">Volver</button>
            <button type="submit" id="btn-submit-cancelar" form="form-cancelar-cita-recep" class="btn btn-danger">Confirmar cancelación</button>
        `;

    abrirModal("Cancelar Cita", bodyHtml, footerHtml);
  } catch (e) {
    mostrarRespuestaModal(
      "Error",
      "No se pudo abrir el modal de cancelación.",
      true,
    );
  }
}

async function ejecutarCancelarCita(event, idCita) {
  event.preventDefault();
  if (isCancelandoCita) return;

  const motivo = document.getElementById("canc-motivo-recep")?.value || "";

  isCancelandoCita = true;
  const btnSubmit =
    document.getElementById("btn-submit-cancelar") ||
    event.submitter ||
    document.querySelector('#form-cancelar-cita-recep button[type="submit"]');
  const originalText = btnSubmit ? btnSubmit.textContent : "Confirmar cancelación";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = "Procesando...";
  }

  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        estado: "Cancelada",
        motivo_cancelacion: motivo,
      }),
      credentials: "same-origin",
    });
    const json = await res.json();

    if (json.success) {
      mostrarRespuestaModal(
        "Cita Cancelada",
        "La cita médica ha sido marcada como cancelada en el sistema.",
      );
      cargarCitas();
      cargarDashboard();
      sincronizarDisponibilidadTrasCambioCita();
    } else {
      mostrarRespuestaModal(
        "Error",
        json.message || "No se pudo cancelar la cita.",
        true,
      );
    }
  } catch (e) {
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor.",
      true,
    );
  } finally {
    isCancelandoCita = false;
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.textContent = originalText;
    }
  }
}

let isConfirmandoCita = false;
async function confirmarCitaRecep(idCita) {
  if (isConfirmandoCita || !idCita) return;
  isConfirmandoCita = true;
  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado: "Confirmada" }),
      credentials: "same-origin",
    });
    const json = await res.json();
    if (json.success) {
      if (typeof showRecepToast === "function") {
        showRecepToast("Cita confirmada exitosamente.", "success");
      } else {
        mostrarRespuestaModal("Cita Confirmada", "La cita ha sido marcada como confirmada.");
      }
      cargarCitas();
      cargarDashboard();
      if (typeof sincronizarDisponibilidadTrasCambioCita === "function") {
        sincronizarDisponibilidadTrasCambioCita();
      }
    } else {
      mostrarRespuestaModal("No se pudo confirmar", json.message || "Error al confirmar la cita.", true);
    }
  } catch (e) {
    mostrarRespuestaModal("Error de Conexión", "No fue posible contactar al servidor para confirmar la cita.", true);
  } finally {
    isConfirmandoCita = false;
  }
}

let isMarcandoLlegada = false;
async function marcarLlegadaCitaRecep(idCita) {
  if (isMarcandoLlegada || !idCita) return;
  isMarcandoLlegada = true;
  try {
    const res = await fetch(`backend/recepcion/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado: "En atención" }),
      credentials: "same-origin",
    });
    const json = await res.json();
    if (json.success) {
      if (typeof showRecepToast === "function") {
        showRecepToast("Llegada registrada: Paciente en atención / Sala de espera.", "success");
      } else {
        mostrarRespuestaModal("Paciente Recibido", "La llegada del paciente ha sido registrada. Estado actualizado a 'En atención'.");
      }
      cargarCitas();
      cargarDashboard();
      if (typeof sincronizarDisponibilidadTrasCambioCita === "function") {
        sincronizarDisponibilidadTrasCambioCita();
      }
    } else {
      mostrarRespuestaModal("No se pudo registrar llegada", json.message || "Error al actualizar estado.", true);
    }
  } catch (e) {
    mostrarRespuestaModal("Error de Conexión", "No fue posible contactar al servidor para registrar la recepción del paciente.", true);
  } finally {
    isMarcandoLlegada = false;
  }
}

// ── 7. SECCIÓN 3: AGENDAR HORA ────────────────────────────────────────────────
async function cargarSelectsAgendar() {
  try {
    // 1. Cargar Clientes
    const resCli = await fetch("backend/recepcion/clientes.php", {
      credentials: "same-origin",
    });
    const jsonCli = await resCli.json();
    const selectCli = document.getElementById("ag-cliente");

    if (selectCli && jsonCli.success && jsonCli.data) {
      clientesCache = jsonCli.data;
      selectCli.innerHTML =
        '<option value="">Seleccione cliente...</option>' +
        jsonCli.data
          .map(
            (c) => `
                <option value="${c.id_cliente}">${c.nombre_completo} (RUT: ${c.rut})</option>
            `,
          )
          .join("");

      // Escuchar cambio para cargar las mascotas del cliente
      selectCli.onchange = async () => {
        const idCli = selectCli.value;
        await cargarMascotasPorCliente(idCli);
      };
    }

    // 2. Cargar Veterinarios
    const selectVet = document.getElementById("ag-vet");
    if (selectVet) {
      const resDisp = await fetch("backend/recepcion/disponibilidad.php", {
        credentials: "same-origin",
      });
      const jsonDisp = await resDisp.json();
      if (jsonDisp.success && jsonDisp.profesionales) {
        veterinariosCache = jsonDisp.profesionales;
        selectVet.innerHTML =
          '<option value="">Seleccione profesional disponible...</option>' +
          jsonDisp.profesionales
            .map(
              (p) => `
                    <option value="${p.id_profesional}">${p.nombre_veterinario} (${p.especialidad})</option>
                `,
            )
            .join("");
      }
    }

    // 3. Cargar Servicios dinámicamente desde catálogo activo en MySQL
    const selectServ = document.getElementById("ag-servicio");
    if (selectServ) {
      const resServ = await fetch("backend/recepcion/servicios.php", {
        credentials: "same-origin",
      });
      const jsonServ = await resServ.json();
      if (jsonServ.success && jsonServ.data) {
        serviciosCache = jsonServ.data;
        selectServ.innerHTML =
          '<option value="">Seleccione servicio...</option>' +
          jsonServ.data
            .map(
              (s) => `
                    <option value="${s.id_servicio}">${escapeHTML(s.nombre_servicio)} (${formatearCLP(s.precio)})</option>
                `,
            )
            .join("");

        if (servicioPreseleccionadoParaAgendar) {
          selectServ.value = String(servicioPreseleccionadoParaAgendar);
          servicioPreseleccionadoParaAgendar = null;
        }
      }
    }

    // 4. Predefinir e inicializar Fecha y Hora con componentes Pet Land
    const inputFecha = document.getElementById("ag-fecha");
    if (inputFecha) {
      if (!inputFecha.value) {
        const dHoy = new Date();
        inputFecha.value = `${dHoy.getFullYear()}-${String(dHoy.getMonth() + 1).padStart(2, "0")}-${String(dHoy.getDate()).padStart(2, "0")}`;
      }
      initPetLandDatePicker("ag-fecha");
    }

    const inputHora = document.getElementById("ag-hora");
    if (inputHora) {
      initPetLandTimePicker("ag-hora");
    }
  } catch (e) {
    console.error("Error al inicializar formulario agendar:", e);
  }
}

async function cargarMascotasPorCliente(idCliente) {
  const selectMasc = document.getElementById("ag-mascota");
  if (!selectMasc) return;

  if (!idCliente) {
    selectMasc.innerHTML = '<option value="">Seleccione mascota...</option>';
    return;
  }

  try {
    const res = await fetch(
      `backend/recepcion/mascotas.php?id_cliente=${idCliente}`,
      { credentials: "same-origin" },
    );
    const json = await res.json();

    if (json.success && json.data && json.data.length > 0) {
      selectMasc.innerHTML =
        '<option value="">Seleccione mascota...</option>' +
        json.data
          .map(
            (m) => `
                <option value="${m.id_mascota}">${m.nombre} (${m.especie} - ${m.raza})</option>
            `,
          )
          .join("");
    } else {
      selectMasc.innerHTML =
        '<option value="">El cliente no registra mascotas activas</option>';
    }
  } catch (e) {
    selectMasc.innerHTML = '<option value="">Error al cargar mascotas</option>';
  }
}

function resetFormAgendar() {
  const form = document.getElementById("form-agendar-cita");
  if (form) form.reset();
  const selectMasc = document.getElementById("ag-mascota");
  if (selectMasc)
    selectMasc.innerHTML = '<option value="">Seleccione mascota...</option>';
  const feedback = document.getElementById("agendar-feedback-msg");
  if (feedback) feedback.style.display = "none";
}

// ── 8. SECCIÓN 4: GESTIÓN DE CLIENTES ─────────────────────────────────────────
async function cargarClientes() {
  try {
    const searchVal =
      document.getElementById("clientes-search-input")?.value?.trim() || "";
    const estadoVal =
      document.getElementById("clientes-estado-select")?.value || "all";

    const params = new URLSearchParams();
    if (searchVal) {
      params.append("search", searchVal);
    }
    if (estadoVal && estadoVal !== "all") {
      params.append("estado", estadoVal);
    }

    const queryString = params.toString();
    const url = `backend/recepcion/clientes.php${queryString ? "?" + queryString : ""}`;

    const res = await fetch(url, { credentials: "same-origin" });
    const json = await res.json();

    const tbody = document.getElementById("clientes-table-body");
    const countBadge = document.getElementById("clientes-count-badge");
    if (!tbody) return;

    const renderEmptyState = (msg = "No se encontraron clientes") => `
      <tr id="clientes-empty-row">
        <td colspan="7" class="table-empty-feedback table-empty-lg">
          <div class="table-empty-wrap">
            <svg class="table-feedback-icon-box" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
            <span class="table-empty-title">${msg}</span>
            <span class="table-empty-desc">Prueba ajustando el texto de búsqueda o cambiando el filtro de estado.</span>
          </div>
        </td>
      </tr>`;

    if (!json.success || !json.data || json.data.length === 0) {
      if (countBadge) countBadge.textContent = "0 clientes";
      tbody.innerHTML = renderEmptyState();
      return;
    }

    // Filtrado defensivo adicional en cliente
    let clientes = json.data;
    if (estadoVal === "activo") {
      clientes = clientes.filter(
        (c) => String(c.estado_usuario || c.estado || "").toLowerCase() === "activo"
      );
    } else if (estadoVal === "inactivo") {
      clientes = clientes.filter(
        (c) => String(c.estado_usuario || c.estado || "").toLowerCase() !== "activo"
      );
    }

    if (clientes.length === 0) {
      if (countBadge) countBadge.textContent = "0 clientes";
      tbody.innerHTML = renderEmptyState("No hay clientes que coincidan con los filtros");
      return;
    }

    // Actualizar conteo visible
    if (countBadge) {
      countBadge.textContent = `${clientes.length} cliente${clientes.length === 1 ? "" : "s"}`;
    }

    clientesCache = clientes;
    tbody.innerHTML = clientes
      .map((c) => {
        const estadoReal = String(c.estado_usuario || c.estado || "activo").toLowerCase();
        const esActivo = estadoReal === "activo";
        const badgeHtml = esActivo
          ? `<span class="badge badge-completed">Activo</span>`
          : `<span class="badge badge-cancelled">${estadoReal === "bloqueado" ? "Bloqueado" : "Inactivo"}</span>`;

        return `
            <tr class="cliente-row" data-id-cliente="${c.id_cliente}" data-nombre="${escapeHTML(c.nombre_completo)}" data-rut="${escapeHTML(c.rut)}" data-correo="${escapeHTML(c.email)}" data-telefono="${escapeHTML(c.telefono)}" data-estado="${estadoReal}">
                <td class="cell-name">${escapeHTML(c.nombre_completo)}</td>
                <td>${escapeHTML(c.rut)}</td>
                <td>${escapeHTML(c.email)}</td>
                <td>${escapeHTML(c.telefono)}</td>
                <td><span class="badge badge-confirmed">${c.total_mascotas || 0} mascota(s)</span></td>
                <td>${badgeHtml}</td>
                <td>
                    <div class="cell-actions recep-table-actions">
                        <button type="button" class="btn btn-outline btn-sm" onclick="abrirModalVerCliente('${c.id_cliente}')">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                            Ver cliente
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" onclick="abrirModalEditarCliente('${c.id_cliente}')">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                            Editar
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm btn-ver-mascotas-cliente" data-id-cliente="${c.id_cliente}" data-nombre="${escapeHTML(c.nombre_completo)}" data-rut="${escapeHTML(c.rut)}" title="Ver mascotas asociadas">
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" stroke="none" class="paw-icon-svg" aria-hidden="true" pointer-events="none"><ellipse cx="12" cy="15.5" rx="4.5" ry="3.8"/><circle cx="6.5" cy="10" r="1.9"/><circle cx="10" cy="6.2" r="1.9"/><circle cx="14" cy="6.2" r="1.9"/><circle cx="17.5" cy="10" r="1.9"/></svg>
                            Ver mascotas
                        </button>
                    </div>
                </td>
            </tr>
        `;
      })
      .join("");
  } catch (e) {
    console.error("Error al cargar clientes:", e);
    const tbody = document.getElementById("clientes-table-body");
    if (tbody) {
      tbody.innerHTML = `<tr id="clientes-error-row"><td colspan="7" class="table-error-feedback table-empty-lg">No fue posible cargar los clientes. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarClientes()">Reintentar</button></td></tr>`;
    }
  }
}

function limpiarFiltrosClientes() {
  const searchInput = document.getElementById("clientes-search-input");
  const estadoSelect = document.getElementById("clientes-estado-select");
  if (searchInput) searchInput.value = "";
  if (estadoSelect) estadoSelect.value = "all";
  cargarClientes();
}

/**
 * Pet Land — Validación Algorítmica de RUT Chileno (Módulo 11)
 * Equivalente a backend/utils/rut.php.
 */
function validarRutChilenoFront(rutRaw) {
  if (!rutRaw) return false;
  const clean = String(rutRaw)
    .replace(/[^0-9kK]/g, "")
    .toUpperCase();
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
  let expectedDv = "0";
  if (remainder === 11) {
    expectedDv = "0";
  } else if (remainder === 10) {
    expectedDv = "K";
  } else {
    expectedDv = String(remainder);
  }

  return dv === expectedDv;
}

/**
 * Pet Land — Formateo Canónico de RUT Chileno: XX.XXX.XXX-X
 */
function formatearRutChilenoFront(rutRaw) {
  if (!rutRaw) return "";
  const clean = String(rutRaw)
    .replace(/[^0-9kK]/g, "")
    .toUpperCase();
  if (clean.length <= 1) return clean;

  const body = clean.slice(0, -1);
  const dv = clean.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${formattedBody}-${dv}`;
}

/**
 * Pet Land — Manejador del evento blur para inputs de RUT en Recepción
 */
function handleRutInputBlur(event) {
  const inputEl =
    event && event.target
      ? event.target
      : event && event.nodeType
      ? event
      : typeof event === "string"
      ? document.getElementById(event)
      : null;
  if (!inputEl) return;
  const val = inputEl.value.trim();
  if (!val) {
    inputEl.style.borderColor = "";
    return;
  }

  if (validarRutChilenoFront(val)) {
    inputEl.value = formatearRutChilenoFront(val);
    inputEl.style.borderColor = "";
  } else {
    inputEl.style.borderColor = "var(--color-vermilion, #c63c32)";
  }
}

function mostrarAlertaModal(titulo, mensaje, esError = true) {
  mostrarRespuestaModal(titulo, mensaje, esError);
}

function abrirModalNuevoCliente() {
  const bodyHtml = `
        <form id="form-nuevo-cliente" onsubmit="ejecutarCrearCliente(event)">
            <div class="form-grid">
                <div class="form-group">
                    <label for="cli-nombre">Nombre <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="cli-nombre" class="form-control" placeholder="Ej: Juan" required>
                </div>
                <div class="form-group">
                    <label for="cli-apellido">Apellido <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="cli-apellido" class="form-control" placeholder="Ej: Pérez" required>
                </div>
                <div class="form-group">
                    <label for="cli-rut">RUT <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="cli-rut" class="form-control" placeholder="Ej: 12.345.678-9" onblur="handleRutInputBlur(event)" required>
                </div>
                <div class="form-group">
                    <label for="cli-correo">Correo electrónico <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="email" id="cli-correo" class="form-control" placeholder="cliente@ejemplo.com" required>
                </div>
                <div class="form-group full-width">
                    <label for="cli-telefono">Teléfono <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="tel" id="cli-telefono" class="form-control" placeholder="+56 9 1234 5678" required>
                </div>

                <div class="form-group full-width">
                    <div class="form-section-title">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                        Dirección Particular
                    </div>
                </div>

                <div class="form-group">
                    <label for="cli-region">Región <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="cli-region" class="form-control" required>
                        <option value="">Cargando regiones...</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="cli-comuna">Comuna <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="cli-comuna" class="form-control" required>
                        <option value="">Seleccione región primero...</option>
                    </select>
                </div>

                <div class="form-group full-width">
                    <div class="form-row-street">
                        <div class="form-group" style="margin:0">
                            <label for="cli-calle">Calle <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                            <input type="text" id="cli-calle" class="form-control" placeholder="Ej. Av. Concha y Toro" required>
                        </div>
                        <div class="form-group" style="margin:0">
                            <label for="cli-numero">Número <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                            <input type="text" id="cli-numero" class="form-control" placeholder="Ej. 2450" required>
                        </div>
                    </div>
                </div>

                <div class="form-group full-width">
                    <label for="cli-depto">Departamento / Casa / Block <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <input type="text" id="cli-depto" class="form-control" placeholder="Ej. Dpto 302, Block B, Casa 4">
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Cancelar
        </button>
        <button type="submit" form="form-nuevo-cliente" class="btn btn-primary">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
            Registrar cliente
        </button>
    `;

  abrirModal("Nuevo Cliente", bodyHtml, footerHtml);

  setTimeout(() => {
    const rutEl = document.getElementById("cli-rut");
    if (rutEl) {
      rutEl.addEventListener("blur", handleRutInputBlur);
    }
    const regionEl = document.getElementById("cli-region");
    const comunaEl = document.getElementById("cli-comuna");
    if (window.ChileGeo && regionEl && comunaEl) {
      ChileGeo.setupCascadingSelects(
        regionEl,
        comunaEl,
        "Región Metropolitana de Santiago",
        "Puente Alto",
      );
    }
  }, 10);
}

async function ejecutarCrearCliente(event) {
  event.preventDefault();
  const nombre = document.getElementById("cli-nombre")?.value?.trim() || "";
  const apellido = document.getElementById("cli-apellido")?.value?.trim() || "";
  const rutInput = document.getElementById("cli-rut");
  const rut = rutInput?.value?.trim() || "";
  const email = document.getElementById("cli-correo")?.value?.trim() || "";
  const telefono = document.getElementById("cli-telefono")?.value?.trim() || "";
  const region = document.getElementById("cli-region")?.value?.trim() || "";
  const comuna = document.getElementById("cli-comuna")?.value?.trim() || "";
  const calle = document.getElementById("cli-calle")?.value?.trim() || "";
  const numero = document.getElementById("cli-numero")?.value?.trim() || "";
  const depto_block = document.getElementById("cli-depto")?.value?.trim() || "";

  if (!validarRutChilenoFront(rut)) {
    if (rutInput) {
      rutInput.style.borderColor = "var(--color-vermilion, #c63c32)";
      rutInput.focus();
    }
    mostrarRespuestaModal(
      "RUT Inválido",
      "El RUT ingresado no es válido según el algoritmo oficial Módulo 11. Por favor verifica el número y dígito verificador.",
      true,
    );
    return;
  }

  const rutFormateado = formatearRutChilenoFront(rut);

  try {
    const res = await fetch("backend/recepcion/clientes.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre,
        apellido,
        rut: rutFormateado,
        email,
        telefono,
        region,
        comuna,
        calle,
        numero,
        depto_block,
      }),
      credentials: "same-origin",
    });
    const json = await res.json();

    if (json.success) {
      mostrarRespuestaModal(
        "Cliente Registrado",
        "El cliente ha sido guardado exitosamente en la base de datos MySQL.",
      );
      cargarClientes();
      cargarDashboard();
    } else {
      mostrarRespuestaModal(
        "No se pudo registrar",
        json.message || "Error al guardar cliente.",
        true,
      );
    }
  } catch (e) {
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor.",
      true,
    );
  }
}

async function abrirModalEditarCliente(idCliente) {
  try {
    const res = await fetch(`backend/recepcion/clientes.php?id=${idCliente}`, {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) return;

    const c = json.data;

    // Determinar región y comuna inicial
    let initialRegion = c.region || "";
    let initialComuna = c.comuna || "";
    if (!initialRegion && initialComuna && window.ChileGeo) {
      initialRegion =
        ChileGeo.findRegionByComuna(initialComuna) ||
        "Región Metropolitana de Santiago";
    }
    if (!initialRegion) {
      initialRegion = "Región Metropolitana de Santiago";
    }
    if (!initialComuna) {
      initialComuna = "Puente Alto";
    }

    const bodyHtml = `
            <form id="form-editar-cliente" onsubmit="ejecutarEditarCliente(event, '${c.id_cliente}')">
                <div class="form-grid">
                    <div class="form-group">
                        <label for="edit-cli-nombre">Nombre <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                        <input type="text" id="edit-cli-nombre" class="form-control" value="${escapeHTML(c.nombre || "")}" required>
                    </div>
                    <div class="form-group">
                        <label for="edit-cli-apellido">Apellido <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                        <input type="text" id="edit-cli-apellido" class="form-control" value="${escapeHTML(c.apellido || "")}" required>
                    </div>
                    <div class="form-group">
                        <label for="edit-cli-rut">RUT <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                        <input type="text" id="edit-cli-rut" class="form-control" value="${escapeHTML(c.rut || "")}" onblur="handleRutInputBlur(event)" required>
                    </div>
                    <div class="form-group">
                        <label for="edit-cli-correo">Correo electrónico <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Protegido)</span></label>
                        <input type="email" id="edit-cli-correo" class="form-control" value="${escapeHTML(c.email || "")}" readonly style="background-color:var(--color-washi-light,#fbf9f4);cursor:not-allowed;" title="La modificación del correo electrónico requiere autorización del Administrador." required>
                        <small style="display:block;margin-top:4px;font-size:0.75rem;color:var(--color-muted,#7c766e);">Para modificar el correo electrónico se requiere autorización del Administrador.</small>
                    </div>
                    <div class="form-group full-width">
                        <label for="edit-cli-telefono">Teléfono <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                        <input type="tel" id="edit-cli-telefono" class="form-control" value="${escapeHTML(c.telefono || "")}" required>
                    </div>

                    <div class="form-group full-width">
                        <div class="form-section-title">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                            Dirección Particular
                        </div>
                    </div>

                    <div class="form-group">
                        <label for="edit-cli-region">Región <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                        <select id="edit-cli-region" class="form-control" required>
                            <option value="">Cargando regiones...</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="edit-cli-comuna">Comuna <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                        <select id="edit-cli-comuna" class="form-control" required>
                            <option value="">Seleccione región primero...</option>
                        </select>
                    </div>

                    <div class="form-group full-width">
                        <div class="form-row-street">
                            <div class="form-group" style="margin:0">
                                <label for="edit-cli-calle">Calle <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                                <input type="text" id="edit-cli-calle" class="form-control" placeholder="Ej. Av. Concha y Toro" value="${escapeHTML(c.calle || "")}" required>
                            </div>
                            <div class="form-group" style="margin:0">
                                <label for="edit-cli-numero">Número <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                                <input type="text" id="edit-cli-numero" class="form-control" placeholder="Ej. 2450" value="${escapeHTML(c.numero || "")}" required>
                            </div>
                        </div>
                    </div>

                    <div class="form-group full-width">
                        <label for="edit-cli-depto">Departamento / Casa / Block <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                        <input type="text" id="edit-cli-depto" class="form-control" placeholder="Ej. Dpto 302, Block B, Casa 4" value="${escapeHTML(c.depto_block || "")}">
                    </div>

                    ${
                      !c.calle && c.direccion
                        ? `
                    <div class="form-group full-width">
                        <div style="font-size:0.78rem;color:var(--color-muted,#7c766e);background:var(--color-washi-light,#fbf9f4);padding:8px 12px;border:1px dashed var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);">
                            <strong>Dirección histórica registrada:</strong> ${escapeHTML(c.direccion)}
                        </div>
                    </div>`
                        : ""
                    }
                </div>
            </form>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Cancelar
            </button>
            <button type="submit" form="form-editar-cliente" class="btn btn-primary">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                Guardar cambios
            </button>
        `;

    abrirModal("Editar Cliente", bodyHtml, footerHtml);

    setTimeout(() => {
      const editRutEl = document.getElementById("edit-cli-rut");
      if (editRutEl) {
        editRutEl.addEventListener("blur", handleRutInputBlur);
      }
      const regionEl = document.getElementById("edit-cli-region");
      const comunaEl = document.getElementById("edit-cli-comuna");
      if (window.ChileGeo && regionEl && comunaEl) {
        ChileGeo.setupCascadingSelects(
          regionEl,
          comunaEl,
          initialRegion,
          initialComuna,
        );
      }
    }, 10);
  } catch (e) {
    mostrarRespuestaModal(
      "Error",
      "No se pudo cargar la información del cliente.",
      true,
    );
  }
}

async function ejecutarEditarCliente(event, idCliente) {
  event.preventDefault();
  const nombre =
    document.getElementById("edit-cli-nombre")?.value?.trim() || "";
  const apellido =
    document.getElementById("edit-cli-apellido")?.value?.trim() || "";
  const rutInput = document.getElementById("edit-cli-rut");
  const rut = rutInput?.value?.trim() || "";
  const email = document.getElementById("edit-cli-correo")?.value?.trim() || "";
  const telefono =
    document.getElementById("edit-cli-telefono")?.value?.trim() || "";
  const region =
    document.getElementById("edit-cli-region")?.value?.trim() || "";
  const comuna =
    document.getElementById("edit-cli-comuna")?.value?.trim() || "";
  const calle = document.getElementById("edit-cli-calle")?.value?.trim() || "";
  const numero =
    document.getElementById("edit-cli-numero")?.value?.trim() || "";
  const depto_block =
    document.getElementById("edit-cli-depto")?.value?.trim() || "";

  if (!validarRutChilenoFront(rut)) {
    if (rutInput) {
      rutInput.style.borderColor = "var(--color-vermilion, #c63c32)";
      rutInput.focus();
    }
    mostrarRespuestaModal(
      "RUT Inválido",
      "El RUT ingresado no es válido según el algoritmo oficial Módulo 11. Por favor verifica el número y dígito verificador.",
      true,
    );
    return;
  }

  const rutFormateado = formatearRutChilenoFront(rut);

  // Auto-componer dirección consolidada
  let direccion = "";
  if (calle || numero) {
    direccion = [calle, numero].filter(Boolean).join(" ");
    if (depto_block) {
      direccion += (direccion ? ", " : "") + depto_block;
    }
  }

  try {
    const res = await fetch(`backend/recepcion/clientes.php?id=${idCliente}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre,
        apellido,
        rut: rutFormateado,
        email,
        telefono,
        region,
        comuna,
        calle,
        numero,
        depto_block,
        direccion,
      }),
      credentials: "same-origin",
    });
    const json = await res.json();

    if (json.success) {
      cerrarModal();
      mostrarRespuestaModal(
        "Cambios Guardados",
        "La información del cliente se actualizó correctamente en MySQL.",
      );
      cargarClientes();
    } else {
      mostrarRespuestaModal(
        "Error",
        json.message || "No se pudieron guardar los cambios.",
        true,
      );
    }
  } catch (e) {
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor.",
      true,
    );
  }
}

async function abrirModalVerCliente(idCliente) {
  try {
    const res = await fetch(`backend/recepcion/clientes.php?id=${idCliente}`, {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) return;

    const c = json.data;
    const iniciales = c.nombre
      ? (
          c.nombre.charAt(0) + (c.apellido ? c.apellido.charAt(0) : "")
        ).toUpperCase()
      : "CL";
    const countMascotas =
      c.mascotas && Array.isArray(c.mascotas) ? c.mascotas.length : 0;

    // Construcción de la Dirección Estructurada
    let direccionHtml = "";
    if (c.calle || c.numero) {
      const calleNum = [c.calle, c.numero].filter(Boolean).join(" ");
      const deptoStr = c.depto_block
        ? `<div style="font-size:0.86rem;color:var(--color-sumi,#1d1d1b);">${escapeHTML(c.depto_block)}</div>`
        : "";
      const ubicacionStr = [c.comuna, c.region].filter(Boolean).join(" · ");

      direccionHtml = `
                <div style="display:flex;flex-direction:column;gap:2px;">
                    <div style="font-weight:600;font-size:0.92rem;color:var(--color-sumi,#1d1d1b);">${escapeHTML(calleNum)}</div>
                    ${deptoStr}
                    ${ubicacionStr ? `<div style="font-size:0.82rem;color:var(--color-muted,#7c766e);margin-top:2px;">${escapeHTML(ubicacionStr)}</div>` : ""}
                </div>
            `;
    } else if (c.direccion) {
      const ubicacionStr = [c.comuna, c.region].filter(Boolean).join(" · ");
      direccionHtml = `
                <div style="display:flex;flex-direction:column;gap:2px;">
                    <div style="font-weight:600;font-size:0.92rem;color:var(--color-sumi,#1d1d1b);">${escapeHTML(c.direccion)}</div>
                    ${ubicacionStr ? `<div style="font-size:0.82rem;color:var(--color-muted,#7c766e);margin-top:2px;">${escapeHTML(ubicacionStr)}</div>` : ""}
                </div>
            `;
    } else {
      direccionHtml = `<span style="color:var(--color-muted,#7c766e);font-style:italic;">No especificada</span>`;
    }

    const mascotasHtml =
      countMascotas > 0
        ? c.mascotas
            .map((m) => {
              const iconSvg = getPetSpeciesIcon(m.especie);
              const photoUrl = getPetPhotoUrlRecepcion(m);
              const infoPartes = [
                escapeHTML(m.especie || "Mascota"),
                escapeHTML(m.raza || "Mestizo"),
                m.sexo ? escapeHTML(m.sexo) : null,
              ]
                .filter(Boolean)
                .join(" · ");

              const metaSub = [
                m.peso_kg ? `${Number(m.peso_kg).toFixed(2)} kg` : null,
                m.fecha_nacimiento
                  ? "Nac: " + formatearFechaChile(m.fecha_nacimiento)
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");

              const hasPhoto = Boolean(
                photoUrl &&
                !photoUrl.includes("placeholder") &&
                !photoUrl.includes("default.svg"),
              );
              const photoBoxHtml = hasPhoto
                ? `<div class="recep-pet-photo-box" data-especie="${escapeHTML(m.especie || "")}">
                           <img src="${photoUrl}" alt="${escapeHTML(m.nombre)}" class="recep-pet-photo-img" onerror="handlePetPhotoError(this)">
                       </div>`
                : `<div class="recep-pet-photo-box">
                           <div class="recep-pet-icon-wrap">${iconSvg}</div>
                       </div>`;

              return `
                    <div class="recep-pet-card-item">
                        <div class="recep-pet-card-left">
                            ${photoBoxHtml}
                            <div class="recep-pet-card-meta">
                                <div class="recep-pet-meta-top">
                                    <strong class="recep-pet-meta-name">${escapeHTML(m.nombre)}</strong>
                                    <span class="badge badge-completed" style="font-size:0.68rem;padding:2px 7px;">${escapeHTML(m.estado || "Activo")}</span>
                                </div>
                                <span class="recep-pet-meta-breed">${infoPartes}</span>
                                ${metaSub ? `<span class="recep-pet-meta-sub">${metaSub}</span>` : ""}
                            </div>
                        </div>
                        <div class="recep-pet-card-actions">
                            <button type="button" class="btn btn-outline btn-sm" style="font-size:0.75rem;padding:6px 12px;" onclick="abrirModalVerMascotaDesdeCliente('${m.id_mascota}', '${c.id_cliente}')">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>
                                Ver ficha →
                            </button>
                        </div>
                    </div>
                `;
            })
            .join("")
        : '<div style="text-align:center;padding:20px;color:var(--color-muted,#7c766e);font-size:0.84rem;background:var(--color-washi-light,#fbf9f4);border:1px dashed var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);">Sin mascotas registradas actualmente.</div>';

    const bodyHtml = `
            <div style="display:flex;flex-direction:column;gap:14px">
                <!-- Tarjeta Principal del Cliente -->
                <div class="recep-client-modal-card">
                    <div class="recep-client-avatar-row">
                        <div class="recep-client-avatar" aria-hidden="true">${iniciales}</div>
                        <div>
                            <h4 class="recep-client-name">${escapeHTML(c.nombre_completo)}</h4>
                            <span class="recep-client-rut">RUT: ${escapeHTML(c.rut)}</span>
                        </div>
                    </div>
                    <div>
                        <span class="badge badge-completed">Cliente Activo</span>
                    </div>
                </div>

                <!-- Grid de Datos de Contacto y Ubicación (2 Columnas) -->
                <div class="recep-client-grid">
                    <div class="recep-client-field">
                        <label>RUT</label>
                        <span>${escapeHTML(c.rut)}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Correo Electrónico</label>
                        <span>${escapeHTML(c.email || "No informado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Teléfono</label>
                        <span>${escapeHTML(c.telefono || "No informado")}</span>
                    </div>
                    <div class="recep-client-field" style="grid-column: 1 / -1; margin-top: 4px; padding-top: 8px; border-top: 1px solid var(--color-suna-light, #e8e0d4);">
                        <label style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                            Dirección Particular
                        </label>
                        ${direccionHtml}
                    </div>
                </div>

                <!-- Bloque Mascotas Registradas -->
                <div>
                    <div class="recep-client-pets-header" style="display:flex;justify-content:space-between;align-items:center;">
                        <span class="recep-client-pets-title">Mascotas registradas (${countMascotas})</span>
                        <button type="button" class="btn btn-outline btn-sm" onclick="cerrarModal(); abrirModalNuevaMascota('${c.id_cliente}')" style="font-size:0.75rem;padding:4px 10px;display:inline-flex;align-items:center;gap:4px;">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                            + Registrar mascota
                        </button>
                    </div>
                    <div class="recep-client-pets-list">
                        ${mascotasHtml}
                    </div>
                </div>
            </div>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Cerrar
            </button>
            <button type="button" class="btn btn-primary" onclick="cerrarModal(); abrirModalEditarCliente('${c.id_cliente}')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                Editar cliente
            </button>
        `;

    abrirModal(
      "Ficha del Cliente",
      bodyHtml,
      footerHtml,
      true,
      "DIRECTORIO DE TUTORES ／ PET LAND",
    );
  } catch (e) {
    mostrarRespuestaModal(
      "Error",
      "No se pudo cargar la ficha del cliente.",
      true,
    );
  }
}

/**
 * Abre directamente la Ficha de Mascota superpuesta en un sub-modal nivel 2
 * sin cerrar el modal del cliente ni navegar a la sección de catálogo de mascotas.
 */
async function abrirModalVerMascotaDesdeCliente(idMascota, idCliente) {
  try {
    const res = await fetch(`backend/recepcion/mascotas.php?id=${idMascota}`, {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) {
      mostrarRespuestaModal(
        "No Encontrado",
        "No se encontró la ficha de la mascota solicitada.",
        true,
      );
      return;
    }

    const m = json.data;
    const especieIcon = getPetSpeciesIcon(m.especie);
    const heroPhotoUrl = getPetPhotoUrlRecepcion(m);

    let edadTexto = "—";
    if (m.fecha_nacimiento) {
      try {
        const birth = new Date(m.fecha_nacimiento);
        const diff = Date.now() - birth.getTime();
        const ageYears = Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
        const ageMonths = Math.floor(
          (diff % (1000 * 60 * 60 * 24 * 365.25)) /
            (1000 * 60 * 60 * 24 * 30.4375),
        );
        if (ageYears > 0) {
          edadTexto = `${formatearFechaChile(m.fecha_nacimiento)} (${ageYears} año${ageYears > 1 ? "s" : ""}${ageMonths > 0 ? " y " + ageMonths + " m." : ""})`;
        } else if (ageMonths > 0) {
          edadTexto = `${formatearFechaChile(m.fecha_nacimiento)} (${ageMonths} mes${ageMonths > 1 ? "es" : ""})`;
        } else {
          edadTexto = formatearFechaChile(m.fecha_nacimiento);
        }
      } catch (e) {
        edadTexto = formatearFechaChile(m.fecha_nacimiento);
      }
    }

    const infoClinica =
      m.alergias_notas && m.alergias_notas.trim()
        ? escapeHTML(m.alergias_notas)
        : "Sin información clínica registrada.";

    const hasHeroPhoto = Boolean(
      heroPhotoUrl &&
      !heroPhotoUrl.includes("placeholder") &&
      !heroPhotoUrl.includes("default.svg"),
    );
    const heroPhotoBoxHtml = hasHeroPhoto
      ? `<div class="recep-pet-hero-photo" data-especie="${escapeHTML(m.especie || "")}">
                   <img src="${heroPhotoUrl}" alt="${escapeHTML(m.nombre)}" class="recep-pet-hero-img" onerror="handlePetPhotoError(this)">
               </div>`
      : `<div class="recep-pet-hero-photo">
                   <div class="recep-pet-icon-wrap">${especieIcon}</div>
               </div>`;

    const bodyHtml = `
            <div class="recep-pet-modal-content">
                <!-- Tarjeta Identificación de Mascota con Fotografía -->
                <div class="recep-client-modal-card recep-pet-id-card">
                    <div class="recep-client-avatar-row">
                        ${heroPhotoBoxHtml}
                        <div>
                            <h4 class="recep-client-name" style="font-size:1.20rem;margin-bottom:2px;">${escapeHTML(m.nombre)}</h4>
                            <span class="recep-pet-breed-subtitle" style="display:block;margin-bottom:6px;font-size:0.84rem;color:var(--color-muted,#7c766e);">${escapeHTML(m.especie)} · ${escapeHTML(m.raza || "Mestizo")}</span>
                            <span class="badge badge-completed">${escapeHTML(m.estado || "Activo")}</span>
                        </div>
                    </div>
                </div>

                <!-- Grilla Información del Paciente (2 Columnas) -->
                <div class="recep-client-grid recep-pet-data-grid">
                    <div class="recep-client-field">
                        <label>Especie</label>
                        <span>${escapeHTML(m.especie)}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Raza</label>
                        <span>${escapeHTML(m.raza || "Mestizo")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Sexo</label>
                        <span>${escapeHTML(m.sexo || "No especificado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Fecha de Nacimiento / Edad</label>
                        <span>${edadTexto}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Peso Actual</label>
                        <span>${m.peso_kg ? Number(m.peso_kg).toFixed(2) + " kg" : "No registrado"}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Color</label>
                        <span>${escapeHTML(m.color || "No especificado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Microchip</label>
                        <span>${escapeHTML(m.microchip || "No registrado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Última Atención Registrada</label>
                        <span>${m.ultima_atencion ? formatearFechaChile(m.ultima_atencion) : "Sin atenciones registradas"}</span>
                    </div>
                </div>

                <!-- Bloque Datos del Tutor -->
                <div class="recep-client-modal-card recep-pet-tutor-card">
                    <div class="recep-pet-tutor-info">
                        <span class="recep-pet-tutor-label">Datos del Tutor Responsable</span>
                        <strong class="recep-pet-tutor-name">${escapeHTML(m.nombre_tutor)}</strong>
                        <div class="recep-pet-tutor-meta">
                            <span><strong>Tel:</strong> ${escapeHTML(m.telefono_tutor || "No informado")}</span>
                            <span><strong>Email:</strong> ${escapeHTML(m.email_tutor || "No informado")}</span>
                        </div>
                    </div>
                </div>

                <!-- Bloque Información Clínica -->
                <div class="recep-client-field recep-pet-clinical-block">
                    <label>Información Clínica / Antecedentes y Alergias</label>
                    <div class="recep-pet-clinical-box">
                        ${infoClinica}
                    </div>
                </div>
            </div>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarSubModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Cerrar
            </button>
            <button type="button" class="btn btn-primary" onclick="cerrarSubModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><polyline points="20 6 9 17 4 12"/></svg>
                Volver a Ficha del Cliente
            </button>
        `;

    abrirSubModal(
      "Ficha de Mascota",
      bodyHtml,
      footerHtml,
      "EXPEDIENTE DE PACIENTE ／ PET LAND",
    );
  } catch (e) {
    console.error("Error al cargar ficha de mascota desde cliente:", e);
    mostrarRespuestaModal(
      "Error",
      "No se pudo cargar la información de la mascota.",
      true,
    );
  }
}

// ── 9. SECCIÓN 5: GESTIÓN DE MASCOTAS ─────────────────────────────────────────
async function cargarMascotas() {
  try {
    const searchVal =
      document.getElementById("mascotas-search-input")?.value?.trim() || "";
    const estadoVal =
      document.getElementById("mascotas-estado-select")?.value || "all";
    const especieVal =
      document.getElementById("mascotas-especie-select")?.value || "all";
    const sexoVal =
      document.getElementById("mascotas-sexo-select")?.value || "all";

    let url = "backend/recepcion/mascotas.php";
    if (searchVal) {
      url += `?search=${encodeURIComponent(searchVal)}`;
    }

    const res = await fetch(url, { credentials: "same-origin" });
    const json = await res.json();

    const tbody = document.getElementById("mascotas-table-body");
    const countBadge = document.getElementById("mascotas-count-badge");
    if (!tbody) return;

    const renderEmptyState = (msg = "No se encontraron mascotas con los filtros seleccionados") => `
      <tr id="mascotas-empty-row">
        <td colspan="8" class="table-empty-feedback table-empty-lg">
          <div class="table-empty-wrap">
            <svg class="table-feedback-icon-box" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
            <span class="table-empty-title">${msg}</span>
            <span class="table-empty-desc">Prueba ajustando el término de búsqueda o restableciendo los filtros de estado, especie o sexo.</span>
          </div>
        </td>
      </tr>`;

    if (!json.success || !json.data || json.data.length === 0) {
      if (countBadge) countBadge.textContent = "0 pacientes";
      tbody.innerHTML = renderEmptyState(
        searchVal
          ? "No se encontraron mascotas con los filtros seleccionados"
          : "No se encontraron mascotas registradas"
      );
      return;
    }

    // Actualizar dinámicamente las especies reales en el selector
    actualizarSelectEspeciesMascotas(json.data);

    // Aplicar filtros combinados en memoria
    let mascotas = json.data;

    // 1. Filtro por Estado
    if (estadoVal === "activo") {
      mascotas = mascotas.filter(
        (m) => String(m.estado || "activo").toLowerCase() === "activo"
      );
    } else if (estadoVal === "inactivo") {
      mascotas = mascotas.filter(
        (m) => String(m.estado || "activo").toLowerCase() !== "activo"
      );
    }

    // 2. Filtro por Especie
    if (especieVal && especieVal !== "all") {
      mascotas = mascotas.filter(
        (m) => String(m.especie || "").toLowerCase() === especieVal.toLowerCase()
      );
    }

    // 3. Filtro por Sexo
    if (sexoVal && sexoVal !== "all") {
      mascotas = mascotas.filter(
        (m) => String(m.sexo || "").toLowerCase() === sexoVal.toLowerCase()
      );
    }

    if (mascotas.length === 0) {
      if (countBadge) countBadge.textContent = "0 pacientes";
      tbody.innerHTML = renderEmptyState("No se encontraron mascotas con los filtros seleccionados");
      return;
    }

    if (countBadge) {
      countBadge.textContent = `${mascotas.length} paciente${mascotas.length === 1 ? "" : "s"}`;
    }

    mascotasCache = mascotas;
    tbody.innerHTML = mascotas
      .map((m) => {
        const especieIcon = getPetSpeciesIcon(m.especie);
        const photoUrl = getPetPhotoUrlRecepcion(m);
        const hasPhoto = Boolean(
          photoUrl &&
          !photoUrl.includes("placeholder") &&
          !photoUrl.includes("default.svg"),
        );
        const thumbHtml = hasPhoto
          ? `<div class="recep-pet-icon-wrap" data-especie="${escapeHTML(m.especie || "")}" style="width:34px;height:34px;min-width:34px;border-radius:8px;overflow:hidden;padding:0;border:1px solid var(--color-suna-light,#e8e0d4);">
                       <img src="${photoUrl}" alt="${escapeHTML(m.nombre)}" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="handlePetPhotoError(this)">
                   </div>`
          : `<div class="recep-pet-icon-wrap" style="width:34px;height:34px;min-width:34px;border-radius:8px;overflow:hidden;padding:0;border:1px solid var(--color-suna-light,#e8e0d4);display:flex;align-items:center;justify-content:center;">
                       ${especieIcon}
                   </div>`;

        const estadoReal = String(m.estado || "activo").toLowerCase();
        const badgeHtml = estadoReal === "activo"
          ? `<span class="badge badge-completed">Activo</span>`
          : `<span class="badge badge-cancelled">${estadoReal === "inactivo" ? "Inactivo" : escapeHTML(m.estado)}</span>`;

        return `
                <tr class="mascota-row" data-id-mascota="${m.id_mascota}" data-id-cliente="${m.id_cliente}" data-nombre="${escapeHTML(m.nombre)}" data-especie="${escapeHTML(m.especie)}" data-raza="${escapeHTML(m.raza)}" data-tutor="${escapeHTML(m.nombre_tutor)}" data-sexo="${escapeHTML(m.sexo)}" data-estado="${estadoReal}">
                    <td>
                        <div class="cell-patient">
                            ${thumbHtml}
                            <strong class="cell-name">${escapeHTML(m.nombre)}</strong>
                        </div>
                    </td>
                    <td>${escapeHTML(m.especie)}</td>
                    <td>${escapeHTML(m.raza || "Mestizo")}</td>
                    <td>${escapeHTML(m.sexo || "—")}</td>
                    <td>${escapeHTML(m.nombre_tutor)}</td>
                    <td>${m.ultima_atencion ? formatearFechaChile(m.ultima_atencion) : "Sin atenciones"}</td>
                    <td>${badgeHtml}</td>
                    <td>
                        <div class="cell-actions recep-pet-actions">
                            <button type="button" class="btn btn-outline btn-sm" onclick="abrirModalVerMascota('${m.id_mascota}')">
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>
                                Ver ficha
                            </button>
                            <button type="button" class="btn btn-ghost btn-sm" onclick="abrirModalEditarMascota('${m.id_mascota}')">
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                                Editar
                            </button>
                            <button type="button" class="btn btn-ghost btn-sm" onclick="verTutorDesdeMascota('${m.id_cliente}', event)">
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                Ver tutor
                            </button>
                        </div>
                    </td>
                </tr>
            `;
      })
      .join("");
  } catch (e) {
    console.error("Error al cargar mascotas:", e);
    const tbody = document.getElementById("mascotas-table-body");
    if (tbody) {
      tbody.innerHTML = `<tr id="mascotas-error-row"><td colspan="8" class="table-error-feedback table-empty-lg">No fue posible cargar las mascotas. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarMascotas()">Reintentar</button></td></tr>`;
    }
  }
}

function actualizarSelectEspeciesMascotas(mascotas) {
  const selectEspecie = document.getElementById("mascotas-especie-select");
  if (!selectEspecie || !Array.isArray(mascotas)) return;

  const currentVal = selectEspecie.value || "all";
  const especiesSet = new Set();
  mascotas.forEach((m) => {
    if (m.especie && m.especie.trim()) {
      especiesSet.add(m.especie.trim());
    }
  });

  const especies = Array.from(especiesSet).sort((a, b) => a.localeCompare(b));
  if (especies.length === 0) return;

  const opcionesExistentes = Array.from(selectEspecie.options)
    .map((o) => o.value)
    .filter((v) => v !== "all");

  const sonIguales =
    especies.length === opcionesExistentes.length &&
    especies.every((esp, i) => esp.toLowerCase() === opcionesExistentes[i]?.toLowerCase());

  if (!sonIguales) {
    let html = '<option value="all">Todas las especies</option>';
    especies.forEach((esp) => {
      html += `<option value="${escapeHTML(esp)}">${escapeHTML(esp)}</option>`;
    });
    selectEspecie.innerHTML = html;
    if (currentVal && selectEspecie.querySelector(`option[value="${currentVal}"]`)) {
      selectEspecie.value = currentVal;
    }
  }
}

function limpiarFiltrosMascotas() {
  const searchInput = document.getElementById("mascotas-search-input");
  const estadoSelect = document.getElementById("mascotas-estado-select");
  const especieSelect = document.getElementById("mascotas-especie-select");
  const sexoSelect = document.getElementById("mascotas-sexo-select");

  if (searchInput) searchInput.value = "";
  if (estadoSelect) estadoSelect.value = "all";
  if (especieSelect) especieSelect.value = "all";
  if (sexoSelect) sexoSelect.value = "all";

  cargarMascotas();
}

async function abrirModalVerMascota(idMascota) {
  try {
    const res = await fetch(`backend/recepcion/mascotas.php?id=${idMascota}`, {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) return;

    const m = json.data;
    const especieIcon = getPetSpeciesIcon(m.especie);
    const heroPhotoUrl = getPetPhotoUrlRecepcion(m);

    let edadTexto = "—";
    if (m.fecha_nacimiento) {
      try {
        const birth = new Date(m.fecha_nacimiento);
        const diff = Date.now() - birth.getTime();
        const ageYears = Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
        const ageMonths = Math.floor(
          (diff % (1000 * 60 * 60 * 24 * 365.25)) /
            (1000 * 60 * 60 * 24 * 30.4375),
        );
        if (ageYears > 0) {
          edadTexto = `${formatearFechaChile(m.fecha_nacimiento)} (${ageYears} año${ageYears > 1 ? "s" : ""}${ageMonths > 0 ? " y " + ageMonths + " m." : ""})`;
        } else if (ageMonths > 0) {
          edadTexto = `${formatearFechaChile(m.fecha_nacimiento)} (${ageMonths} mes${ageMonths > 1 ? "es" : ""})`;
        } else {
          edadTexto = formatearFechaChile(m.fecha_nacimiento);
        }
      } catch (e) {
        edadTexto = formatearFechaChile(m.fecha_nacimiento);
      }
    }

    const infoClinica =
      m.alergias_notas && m.alergias_notas.trim()
        ? escapeHTML(m.alergias_notas)
        : "Sin información clínica registrada.";

    const hasHeroPhoto = Boolean(
      heroPhotoUrl &&
      !heroPhotoUrl.includes("placeholder") &&
      !heroPhotoUrl.includes("default.svg"),
    );
    const heroPhotoBoxHtml = hasHeroPhoto
      ? `<div class="recep-pet-hero-photo" data-especie="${escapeHTML(m.especie || "")}">
                   <img src="${heroPhotoUrl}" alt="${escapeHTML(m.nombre)}" class="recep-pet-hero-img" onerror="handlePetPhotoError(this)">
               </div>`
      : `<div class="recep-pet-hero-photo">
                   <div class="recep-pet-icon-wrap">${especieIcon}</div>
               </div>`;

    const bodyHtml = `
            <div class="recep-pet-modal-content">
                <!-- Tarjeta Identificación de Mascota con Fotografía -->
                <div class="recep-client-modal-card recep-pet-id-card">
                    <div class="recep-client-avatar-row">
                        ${heroPhotoBoxHtml}
                        <div>
                            <h4 class="recep-client-name" style="font-size:1.20rem;margin-bottom:2px;">${escapeHTML(m.nombre)}</h4>
                            <span class="recep-pet-breed-subtitle" style="display:block;margin-bottom:6px;font-size:0.84rem;color:var(--color-muted,#7c766e);">${escapeHTML(m.especie)} · ${escapeHTML(m.raza || "Mestizo")}</span>
                            <span class="badge badge-completed">${escapeHTML(m.estado || "Activo")}</span>
                        </div>
                    </div>
                </div>

                <!-- Grilla Información del Paciente (2 Columnas) -->
                <div class="recep-client-grid recep-pet-data-grid">
                    <div class="recep-client-field">
                        <label>Especie</label>
                        <span>${escapeHTML(m.especie)}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Raza</label>
                        <span>${escapeHTML(m.raza || "Mestizo")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Sexo</label>
                        <span>${escapeHTML(m.sexo || "No especificado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Fecha de Nacimiento / Edad</label>
                        <span>${edadTexto}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Peso Actual</label>
                        <span>${m.peso_kg ? Number(m.peso_kg).toFixed(2) + " kg" : "No registrado"}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Color</label>
                        <span>${escapeHTML(m.color || "No especificado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Microchip</label>
                        <span>${escapeHTML(m.microchip || "No registrado")}</span>
                    </div>
                    <div class="recep-client-field">
                        <label>Última Atención Registrada</label>
                        <span>${m.ultima_atencion ? formatearFechaChile(m.ultima_atencion) : "Sin atenciones registradas"}</span>
                    </div>
                </div>

                <!-- Bloque Datos del Tutor -->
                <div class="recep-client-modal-card recep-pet-tutor-card">
                    <div class="recep-pet-tutor-info">
                        <span class="recep-pet-tutor-label">Datos del Tutor Responsable</span>
                        <strong class="recep-pet-tutor-name">${escapeHTML(m.nombre_tutor)}</strong>
                        <div class="recep-pet-tutor-meta">
                            <span><strong>Tel:</strong> ${escapeHTML(m.telefono_tutor || "No informado")}</span>
                            <span><strong>Email:</strong> ${escapeHTML(m.email_tutor || "No informado")}</span>
                        </div>
                    </div>
                </div>

                <!-- Bloque Información Clínica -->
                <div class="recep-client-field recep-pet-clinical-block">
                    <label>Información Clínica / Antecedentes y Alergias</label>
                    <div class="recep-pet-clinical-box">
                        ${infoClinica}
                    </div>
                </div>
            </div>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Cerrar
            </button>
            <button type="button" class="btn btn-primary" onclick="cerrarModal(); abrirModalEditarMascota('${m.id_mascota}')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                Editar ficha
            </button>
            <button type="button" class="btn btn-ghost" onclick="cerrarModal(); abrirModalVerCliente('${m.id_cliente}')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                Ver tutor
            </button>
        `;

    abrirModal(
      "Ficha de Mascota",
      bodyHtml,
      footerHtml,
      false,
      "EXPEDIENTE DE PACIENTE ／ PET LAND",
    );
  } catch (e) {
    mostrarRespuestaModal(
      "Error",
      "No se pudo cargar la ficha de la mascota.",
      true,
    );
  }
}

async function abrirModalNuevaMascota(idClienteFijado = null) {
  const maxFechaNac = new Date().toISOString().split("T")[0];

  const bodyHtml = `
        <form id="form-nueva-mascota" onsubmit="ejecutarCrearMascota(event)">
            <div class="form-grid">
                <div class="form-group full-width">
                    <label for="masc-cliente">Tutor Responsable <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="masc-cliente" class="form-control" required>
                        <option value="">Cargando tutores...</option>
                    </select>
                </div>

                <div class="form-group">
                    <label for="masc-nombre">Nombre de la Mascota <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="masc-nombre" class="form-control" placeholder="Ej: Rocky" required maxlength="100">
                </div>

                <div class="form-group">
                    <label for="masc-especie">Especie <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="masc-especie" class="form-control" required onchange="actualizarEspeciePreview(this.value)">
                        <option value="">Seleccione especie...</option>
                        <option value="Canino">Canino (Perro)</option>
                        <option value="Felino">Felino (Gato)</option>
                        <option value="Ave">Ave</option>
                        <option value="Exótico">Exótico / Pequeño mamífero</option>
                        <option value="Otro">Otro</option>
                    </select>
                </div>

                <div class="form-group">
                    <label for="masc-raza">Raza <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="masc-raza" class="form-control" placeholder="Ej: Labrador Retriever, Siamés..." required maxlength="100">
                </div>

                <div class="form-group">
                    <label for="masc-sexo">Sexo <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="masc-sexo" class="form-control" required>
                        <option value="">Seleccione sexo...</option>
                        <option value="Macho">Macho</option>
                        <option value="Hembra">Hembra</option>
                    </select>
                </div>

                <div class="form-group">
                    <label for="masc-fecha-nac">Fecha de Nacimiento <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <input type="date" id="masc-fecha-nac" class="form-control" max="${maxFechaNac}">
                </div>

                <div class="form-group">
                    <label for="masc-peso">Peso en kg <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <input type="number" id="masc-peso" class="form-control" placeholder="Ej: 14.5" step="0.01" min="0.05" max="150">
                </div>

                <div class="form-group">
                    <label for="masc-color">Color / Pelaje <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <input type="text" id="masc-color" class="form-control" placeholder="Ej: Dorado, Atigrado" maxlength="60">
                </div>

                <div class="form-group">
                    <label for="masc-microchip">N° Microchip <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <input type="text" id="masc-microchip" class="form-control" placeholder="Ej: 998877665544332" maxlength="50">
                </div>

                <div class="form-group full-width">
                    <label>Fotografía de la Mascota <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <div class="recep-pet-upload-wrap">
                        <div class="recep-pet-upload-preview" id="masc-foto-preview">
                            <span id="masc-foto-icon">🐾</span>
                        </div>
                        <div class="recep-pet-upload-controls">
                            <input type="file" id="masc-foto-file" accept="image/jpeg,image/png,image/webp" onchange="previsualizarFotoMascota(event)">
                            <span class="recep-pet-upload-hint">Formatos aceptados: JPG, PNG, WEBP (Máx. 5 MB). Si no se adjunta, se asigna una imagen de catálogo según especie y raza.</span>
                        </div>
                    </div>
                </div>

                <div class="form-group full-width">
                    <label for="masc-notas">Alergias / Antecedentes Clínicos <span style="font-weight:400;color:var(--color-muted,#7c766e)">(Opcional)</span></label>
                    <textarea id="masc-notas" class="form-control" rows="2" placeholder="Alergias conocidas, enfermedades crónicas, notas de manejo..."></textarea>
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Cancelar
        </button>
        <button type="submit" form="form-nueva-mascota" id="btn-submit-nueva-mascota" class="btn btn-primary">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
            Registrar mascota
        </button>
    `;

  abrirModal("Registrar Nueva Mascota", bodyHtml, footerHtml);

  if (typeof initPetLandDatePicker === "function") {
    initPetLandDatePicker("masc-fecha-nac", { maxDate: maxFechaNac });
  }

  setTimeout(async () => {
    const selectTutor = document.getElementById("masc-cliente");
    if (!selectTutor) return;

    try {
      let tutores = clientesCache;
      if (!tutores || tutores.length === 0) {
        const res = await fetch("backend/recepcion/clientes.php", {
          credentials: "same-origin",
        });
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          tutores = json.data;
          clientesCache = json.data;
        }
      }

      if (tutores && tutores.length > 0) {
        selectTutor.innerHTML =
          '<option value="">Seleccione tutor responsable...</option>' +
          tutores
            .map((c) => {
              const selected =
                idClienteFijado && String(c.id_cliente) === String(idClienteFijado)
                  ? "selected"
                  : "";
              const nombre =
                c.nombre_completo ||
                `${c.nombre || ""} ${c.apellido || ""}`.trim();
              return `<option value="${c.id_cliente}" ${selected}>${escapeHTML(nombre)} (RUT: ${escapeHTML(c.rut || "—")})</option>`;
            })
            .join("");
      } else {
        selectTutor.innerHTML =
          '<option value="">No hay clientes registrados</option>';
      }
    } catch (e) {
      selectTutor.innerHTML =
        '<option value="">Error al cargar tutores</option>';
    }
  }, 10);
}

function previsualizarFotoMascota(event) {
  const file = event.target.files && event.target.files[0];
  const previewBox = document.getElementById("masc-foto-preview");
  if (!previewBox) return;

  if (file) {
    if (file.size > 5242880) {
      alert("La fotografía seleccionada excede el tamaño máximo de 5 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
      previewBox.innerHTML = `<img src="${e.target.result}" alt="Vista previa" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;">`;
    };
    reader.readAsDataURL(file);
  } else {
    const esp = document.getElementById("masc-especie")?.value || "";
    actualizarEspeciePreview(esp);
  }
}

function actualizarEspeciePreview(especie) {
  const fileInput = document.getElementById("masc-foto-file");
  if (fileInput && fileInput.files && fileInput.files.length > 0) return;
  const previewBox = document.getElementById("masc-foto-preview");
  if (!previewBox) return;

  const icon = getPetSpeciesIcon(especie);
  previewBox.innerHTML = `<span style="font-size:1.4rem;">${icon}</span>`;
}

async function ejecutarCrearMascota(event) {
  event.preventDefault();
  const btnSubmit = document.getElementById("btn-submit-nueva-mascota");

  const idCliente =
    document.getElementById("masc-cliente")?.value?.trim() || "";
  const nombre = document.getElementById("masc-nombre")?.value?.trim() || "";
  const especie = document.getElementById("masc-especie")?.value?.trim() || "";
  const raza = document.getElementById("masc-raza")?.value?.trim() || "";
  const sexo = document.getElementById("masc-sexo")?.value?.trim() || "";
  const fechaNac =
    document.getElementById("masc-fecha-nac")?.value?.trim() || "";
  const peso = document.getElementById("masc-peso")?.value?.trim() || "";
  const color = document.getElementById("masc-color")?.value?.trim() || "";
  const microchip =
    document.getElementById("masc-microchip")?.value?.trim() || "";
  const notas = document.getElementById("masc-notas")?.value?.trim() || "";
  const fileInput = document.getElementById("masc-foto-file");

  if (!idCliente || !nombre || !especie || !raza || !sexo) {
    alert("Por favor complete todos los campos obligatorios (*).");
    return;
  }

  // Prevenir dobles envíos
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = `
      <svg class="spin-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
      Registrando...
    `;
  }

  try {
    const formData = new FormData();
    formData.append("id_cliente", idCliente);
    formData.append("nombre", nombre);
    formData.append("especie", especie);
    formData.append("raza", raza);
    formData.append("sexo", sexo);
    if (fechaNac) formData.append("fecha_nacimiento", fechaNac);
    if (peso) formData.append("peso_kg", peso);
    if (color) formData.append("color", color);
    if (microchip) formData.append("microchip", microchip);
    if (notas) formData.append("alergias_notas", notas);
    if (fileInput && fileInput.files && fileInput.files[0]) {
      formData.append("foto", fileInput.files[0]);
    }

    const res = await fetch("backend/recepcion/mascotas.php", {
      method: "POST",
      body: formData,
      credentials: "same-origin",
    });
    const json = await res.json();

    if (res.status === 201 && json.success) {
      cerrarModal();
      mostrarRespuestaModal(
        "Mascota Registrada",
        `La mascota "${escapeHTML(nombre)}" ha sido registrada exitosamente en el sistema.`,
      );
      cargarMascotas();
      if (typeof cargarDashboard === "function") {
        cargarDashboard();
      }
    } else {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = `
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
          Registrar mascota
        `;
      }
      mostrarRespuestaModal(
        "No se pudo registrar la mascota",
        json.message || "Ocurrió un error al registrar la mascota.",
        true,
      );
    }
  } catch (e) {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
        Registrar mascota
      `;
    }
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor. Inténtelo nuevamente.",
      true,
    );
  }
}

let isEditandoMascota = false;

async function abrirModalEditarMascota(idMascota) {
  try {
    const res = await fetch(`backend/recepcion/mascotas.php?id=${idMascota}`, {
      credentials: "same-origin",
    });
    const json = await res.json();
    if (!json.success || !json.data) {
      mostrarRespuestaModal("Error", "No se pudo cargar la información del paciente.", true);
      return;
    }

    const m = json.data;
    const maxFechaNac = new Date().toISOString().split("T")[0];

    // Construcción de opciones de especie
    const especies = ["Canino", "Felino", "Ave", "Exótico", "Otro"];
    let especieOptions = "";
    let especieEncontrada = false;
    especies.forEach((esp) => {
      const sel = (m.especie || "").toLowerCase() === esp.toLowerCase();
      if (sel) especieEncontrada = true;
      especieOptions += `<option value="${esp}" ${sel ? "selected" : ""}>${esp}</option>`;
    });
    if (!especieEncontrada && m.especie) {
      especieOptions = `<option value="${escapeHTML(m.especie)}" selected>${escapeHTML(m.especie)}</option>` + especieOptions;
    }

    // Construcción de opciones de sexo
    const sexoMacho = (m.sexo || "Macho") === "Macho";

    // Construcción de opciones de estado
    const estadoActivo = (m.estado || "activo").toLowerCase() === "activo";
    const estadoInactivo = (m.estado || "").toLowerCase() === "inactivo";
    const estadoFallecido = (m.estado || "").toLowerCase() === "fallecido";

    const bodyHtml = `
        <form id="form-editar-mascota" onsubmit="ejecutarEditarMascota(event, '${m.id_mascota}')">
            <div class="form-grid">
                <div class="form-group full-width" style="margin-bottom:12px;padding:12px;border-radius:var(--recep-radius-md);background:var(--recep-bg);border:1px solid var(--recep-border)">
                    <span style="font-size:12px;color:var(--recep-text-muted)">Paciente #${m.id_mascota} · Tutor asignado:</span>
                    <p style="margin:2px 0 0 0;font-size:13px;font-weight:600;color:var(--brand-navy)">${escapeHTML(m.nombre_tutor || "Sin tutor asignado")} · RUT: ${escapeHTML(m.rut_tutor || "No registrado")}</p>
                </div>

                <div class="form-group">
                    <label for="edit-masc-nombre">Nombre de la Mascota <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="edit-masc-nombre" class="form-control" value="${escapeHTML(m.nombre || "")}" required maxlength="100">
                </div>

                <div class="form-group">
                    <label for="edit-masc-especie">Especie <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="edit-masc-especie" class="form-control" required>
                        ${especieOptions}
                    </select>
                </div>

                <div class="form-group">
                    <label for="edit-masc-raza">Raza <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="edit-masc-raza" class="form-control" value="${escapeHTML(m.raza || "")}" required maxlength="100">
                </div>

                <div class="form-group">
                    <label for="edit-masc-sexo">Sexo <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="edit-masc-sexo" class="form-control" required>
                        <option value="Macho" ${sexoMacho ? "selected" : ""}>Macho</option>
                        <option value="Hembra" ${!sexoMacho ? "selected" : ""}>Hembra</option>
                    </select>
                </div>

                <div class="form-group">
                    <label for="edit-masc-fecha-nac">Fecha de Nacimiento</label>
                    <input type="date" id="edit-masc-fecha-nac" class="form-control" value="${m.fecha_nacimiento || ""}" max="${maxFechaNac}">
                </div>

                <div class="form-group">
                    <label for="edit-masc-peso">Peso Actual (kg)</label>
                    <input type="number" id="edit-masc-peso" class="form-control" value="${m.peso_kg ? Number(m.peso_kg) : ""}" step="0.01" min="0.05" max="150" placeholder="Ej: 12.5">
                </div>

                <div class="form-group">
                    <label for="edit-masc-color">Color / Pelaje</label>
                    <input type="text" id="edit-masc-color" class="form-control" value="${escapeHTML(m.color || "")}" maxlength="60" placeholder="Ej: Café con blanco">
                </div>

                <div class="form-group">
                    <label for="edit-masc-microchip">N° Microchip</label>
                    <input type="text" id="edit-masc-microchip" class="form-control" value="${escapeHTML(m.microchip || "")}" maxlength="50" placeholder="Ej: 998877665544332">
                </div>

                <div class="form-group full-width">
                    <label for="edit-masc-estado">Estado del Paciente</label>
                    <select id="edit-masc-estado" class="form-control">
                        <option value="activo" ${estadoActivo ? "selected" : ""}>Activo</option>
                        <option value="inactivo" ${estadoInactivo ? "selected" : ""}>Inactivo</option>
                        <option value="fallecido" ${estadoFallecido ? "selected" : ""}>Fallecido</option>
                    </select>
                </div>

                <div class="form-group full-width">
                    <label for="edit-masc-notas">Alergias / Antecedentes Clínicos</label>
                    <textarea id="edit-masc-notas" class="form-control" rows="3" placeholder="Alergias conocidas, enfermedades crónicas, notas de manejo...">${escapeHTML(m.alergias_notas || "")}</textarea>
                </div>
            </div>
        </form>
    `;

    const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Cancelar
        </button>
        <button type="submit" form="form-editar-mascota" id="btn-submit-editar-mascota" class="btn btn-primary">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
            Guardar cambios
        </button>
    `;

    abrirModal("Editar Ficha de Mascota", bodyHtml, footerHtml);

    if (typeof initPetLandDatePicker === "function") {
      initPetLandDatePicker("edit-masc-fecha-nac", { maxDate: maxFechaNac });
    }
  } catch (e) {
    mostrarRespuestaModal("Error", "No se pudo abrir el formulario de edición del paciente.", true);
  }
}

async function ejecutarEditarMascota(event, idMascota) {
  event.preventDefault();
  if (isEditandoMascota || !idMascota) return;

  const nombre = document.getElementById("edit-masc-nombre")?.value?.trim();
  const especie = document.getElementById("edit-masc-especie")?.value?.trim();
  const raza = document.getElementById("edit-masc-raza")?.value?.trim();
  const sexo = document.getElementById("edit-masc-sexo")?.value?.trim();
  const fechaNac = document.getElementById("edit-masc-fecha-nac")?.value?.trim();
  const pesoKg = document.getElementById("edit-masc-peso")?.value?.trim();
  const color = document.getElementById("edit-masc-color")?.value?.trim();
  const microchip = document.getElementById("edit-masc-microchip")?.value?.trim();
  const estado = document.getElementById("edit-masc-estado")?.value?.trim();
  const notas = document.getElementById("edit-masc-notas")?.value?.trim();

  if (!nombre || !especie || !raza || !sexo) {
    mostrarRespuestaModal("Campos Requeridos", "Por favor complete todos los campos obligatorios (*).", true);
    return;
  }

  isEditandoMascota = true;
  const btnSubmit = document.getElementById("btn-submit-editar-mascota");
  const originalText = btnSubmit ? btnSubmit.innerHTML : "Guardar cambios";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = "Guardando...";
  }

  const payload = {
    id_mascota: Number(idMascota),
    nombre: nombre,
    especie: especie,
    raza: raza,
    sexo: sexo,
    fecha_nacimiento: fechaNac || null,
    peso_kg: pesoKg && !isNaN(Number(pesoKg)) ? Number(pesoKg) : null,
    color: color || null,
    microchip: microchip || null,
    estado: estado || "activo",
    alergias_notas: notas || null,
  };

  try {
    const res = await fetch(`backend/recepcion/mascotas.php?id=${idMascota}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    const json = await res.json();

    if (json.success) {
      if (typeof showRecepToast === "function") {
        showRecepToast("Ficha del paciente actualizada exitosamente.", "success");
      } else {
        mostrarRespuestaModal("Ficha Actualizada", "Los datos de la mascota han sido guardados correctamente.");
      }
      cerrarModal();
      cargarMascotas();
      if (typeof cargarDashboard === "function") {
        cargarDashboard();
      }
    } else {
      mostrarRespuestaModal("No se pudo actualizar", json.message || "Error al actualizar los datos del paciente.", true);
    }
  } catch (e) {
    mostrarRespuestaModal("Error de Conexión", "No fue posible contactar al servidor para actualizar la mascota.", true);
  } finally {
    isEditandoMascota = false;
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = originalText;
    }
  }
}

function verTutorDesdeMascota(idCliente, event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  abrirModalVerCliente(idCliente);
}

/**
 * Abre un modal institucional con el listado de mascotas asociadas al cliente,
 * permitiendo ver la Ficha de Mascota en sub-modal sin salir de Clientes y Tutores.
 */
async function abrirModalVerMascotasDesdeCliente(
  idCliente,
  nombreCliente = "",
  rutCliente = "",
) {
  try {
    const res = await fetch(
      `backend/recepcion/mascotas.php?id_cliente=${idCliente}`,
      { credentials: "same-origin" },
    );
    const json = await res.json();

    // Si no tenemos nombreCliente o rutCliente, intentar obtenerlo de la cache
    if (!nombreCliente && clientesCache && clientesCache.length > 0) {
      const cli = clientesCache.find(
        (c) => String(c.id_cliente) === String(idCliente),
      );
      if (cli) {
        nombreCliente = cli.nombre_completo || "";
        rutCliente = cli.rut || "";
      }
    }

    const mascotas = json.success && Array.isArray(json.data) ? json.data : [];
    const countMascotas = mascotas.length;

    const mascotasListHtml =
      countMascotas > 0
        ? mascotas
            .map((m) => {
              const iconSvg = getPetSpeciesIcon(m.especie);
              const photoUrl = getPetPhotoUrlRecepcion(m);
              const infoPartes = [
                escapeHTML(m.especie || "Mascota"),
                escapeHTML(m.raza || "Mestizo"),
                m.sexo ? escapeHTML(m.sexo) : null,
              ]
                .filter(Boolean)
                .join(" · ");

              const metaSub = [
                m.peso_kg ? `${Number(m.peso_kg).toFixed(2)} kg` : null,
                m.fecha_nacimiento
                  ? "Nac: " + formatearFechaChile(m.fecha_nacimiento)
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");

              const hasPhoto = Boolean(
                photoUrl &&
                !photoUrl.includes("placeholder") &&
                !photoUrl.includes("default.svg"),
              );
              const photoBoxHtml = hasPhoto
                ? `<div class="recep-pet-photo-box" data-especie="${escapeHTML(m.especie || "")}">
                           <img src="${photoUrl}" alt="${escapeHTML(m.nombre)}" class="recep-pet-photo-img" onerror="handlePetPhotoError(this)">
                       </div>`
                : `<div class="recep-pet-photo-box">
                           <div class="recep-pet-icon-wrap">${iconSvg}</div>
                       </div>`;

              return `
                    <div class="recep-pet-card-item">
                        <div class="recep-pet-card-left">
                            ${photoBoxHtml}
                            <div class="recep-pet-card-meta">
                                <div class="recep-pet-meta-top">
                                    <strong class="recep-pet-meta-name">${escapeHTML(m.nombre)}</strong>
                                    <span class="badge badge-completed" style="font-size:0.68rem;padding:2px 7px;">${escapeHTML(m.estado || "Activo")}</span>
                                </div>
                                <span class="recep-pet-meta-breed">${infoPartes}</span>
                                ${metaSub ? `<span class="recep-pet-meta-sub">${metaSub}</span>` : ""}
                            </div>
                        </div>
                        <div class="recep-pet-card-actions">
                            <span class="badge badge-completed" style="font-size:0.70rem;padding:2px 8px;">${escapeHTML(m.estado || "Activo")}</span>
                            <button type="button" class="btn btn-outline btn-sm" style="font-size:0.75rem;padding:6px 12px;" onclick="abrirModalVerMascotaDesdeCliente('${m.id_mascota}', '${idCliente}')">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>
                                Ver ficha →
                            </button>
                        </div>
                    </div>
                `;
            })
            .join("")
        : `
                <div style="text-align:center;padding:32px 16px;background:var(--color-washi-light,#fbf9f4);border:1px dashed var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);color:var(--color-muted,#7c766e);">
                    <div style="width:44px;height:44px;margin:0 auto 12px auto;background:#fff;border-radius:50%;border:1px solid var(--color-suna-light,#e8e0d4);display:flex;align-items:center;justify-content:center;color:var(--color-gold,#b28a4a);">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13c-2.4 0-4.5 1.5-4.5 3.5 0 1.8 1.8 3.5 4.5 3.5s4.5-1.7 4.5-3.5c0-2-2.1-3.5-4.5-3.5z"/><circle cx="6.5" cy="11.5" r="1.6"/><circle cx="10" cy="7.5" r="1.8"/><circle cx="14" cy="7.5" r="1.8"/><circle cx="17.5" cy="11.5" r="1.6"/></svg>
                    </div>
                    <p style="margin:0;font-size:0.88rem;font-weight:600;color:var(--color-sumi,#1d1d1b);">Este tutor no tiene mascotas registradas.</p>
                    <span style="font-size:0.80rem;color:var(--color-muted,#7c766e);margin-top:4px;display:inline-block;">No se han vinculado pacientes clínicos a este cliente.</span>
                </div>
            `;

    const bodyHtml = `
            <div style="display:flex;flex-direction:column;gap:14px">
                <!-- Tarjeta Resumen del Tutor -->
                <div class="recep-client-modal-card" style="margin-bottom:0;">
                    <div class="recep-client-avatar-row">
                        <div class="recep-client-avatar" aria-hidden="true">${nombreCliente ? nombreCliente.charAt(0).toUpperCase() : "CL"}</div>
                        <div>
                            <h4 class="recep-client-name" style="font-size:1.18rem;">${escapeHTML(nombreCliente || "Tutor Registrado")}</h4>
                            <span class="recep-client-rut">${rutCliente ? "RUT: " + escapeHTML(rutCliente) : "Cliente ID: " + escapeHTML(String(idCliente))}</span>
                        </div>
                    </div>
                    <div>
                        <span class="badge badge-confirmed">${countMascotas} mascota(s)</span>
                    </div>
                </div>

                <!-- Lista de Mascotas -->
                <div>
                    <div class="recep-client-pets-header" style="margin-bottom:10px;">
                        <span class="recep-client-pets-title">Mascotas Asociadas (${countMascotas})</span>
                    </div>
                    <div class="recep-client-pets-list">
                        ${mascotasListHtml}
                    </div>
                </div>
            </div>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Cerrar
            </button>
            <button type="button" class="btn btn-ghost" onclick="cerrarModal(); abrirModalVerCliente('${idCliente}')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                Ver ficha completa del cliente
            </button>
        `;

    abrirModal(
      `Mascotas de ${nombreCliente || "Cliente"}`,
      bodyHtml,
      footerHtml,
      false,
      "DIRECTORIO DE TUTORES ／ PET LAND",
    );
  } catch (e) {
    console.error("Error al cargar mascotas del cliente:", e);
    mostrarRespuestaModal(
      "Error",
      "No se pudieron consultar las mascotas del tutor.",
      true,
    );
  }
}

function verMascotasDesdeCliente(idCliente, nombreCliente, event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  abrirModalVerMascotasDesdeCliente(idCliente, nombreCliente);
}

// ── SECCIÓN 6: SERVICIOS CLÍNICOS VETERINARIOS ────────────────────────────────
let servicioPreseleccionadoParaAgendar = null;

function agendarServicioDesdeCard(idServicio, event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  servicioPreseleccionadoParaAgendar = idServicio ? String(idServicio) : null;
  cambiarSeccionRecepcionista("seccion-agendar", event);
}

function obtenerIconoServicio(nombre, idServicio) {
  const nom = (nombre || "").toLowerCase();

  // 1. Vacunación / Inmunización (ID 2 o por nombre)
  if (
    Number(idServicio) === 2 ||
    nom.includes("vacun") ||
    nom.includes("inmuni")
  ) {
    return `
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="m18 2 4 4"/>
                <path d="m17 7 3-3"/>
                <path d="M19 9 8.7 19.3c-.4.4-1 .6-1.6.6H3v-4.1c0-.6.2-1.2.6-1.6L14 3.9"/>
                <path d="m9 11 4 4"/>
                <path d="m5 19-3 3"/>
                <path d="m14 4 6 6"/>
            </svg>
        `;
  }

  // 2. Desparasitación
  if (nom.includes("desparasita") || nom.includes("parasit")) {
    return `
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/>
                <path d="m8.5 8.5 7 7"/>
            </svg>
        `;
  }

  // 3. Urgencias / Curaciones / Procedimientos / Cirugías
  if (
    Number(idServicio) === 4 ||
    nom.includes("urgencia") ||
    nom.includes("curaci") ||
    nom.includes("cirug") ||
    nom.includes("procedimiento")
  ) {
    return `
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="4" y="4" width="16" height="16" rx="4"/>
                <path d="M9 12h6"/>
                <path d="M12 9v6"/>
            </svg>
        `;
  }

  // 4. Exámenes / Dermatología / Ecografía / Diagnóstico / Limpieza
  if (
    nom.includes("dermatolog") ||
    nom.includes("ecograf") ||
    nom.includes("examen") ||
    nom.includes("laboratorio") ||
    nom.includes("imagen") ||
    nom.includes("limpieza")
  ) {
    return `
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
            </svg>
        `;
  }

  // 5. Consulta General / Control Anual (IDs 1, 3 o general)
  return `
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4.8 2.5a2.5 2.5 0 0 0 5 0v7a3.5 3.5 0 0 0 7 0v-7a2.5 2.5 0 0 0 5 0"/>
            <path d="M8.3 19a4.5 4.5 0 1 0 7.4 0"/>
            <path d="M12 13v6"/>
            <circle cx="12" cy="10" r="1.5"/>
        </svg>
    `;
}

let debounceTimerServicios = null;
let serviciosMasterList = null;
let serviciosUltimaFirmaRenderizada = "";
let serviciosRenderAnimationFrame = null;
let serviciosFetchSeq = 0;
let serviciosAbortController = null;
let serviciosUltimaConsulta = { search: null, estado: null };

function normalizarTextoBusqueda(str) {
  return (str || "")
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function renderizarTarjetaServicioHtml(s) {
  const esInactivo = s.estado === "inactivo";
  return `
    <div class="service-card ${esInactivo ? "service-card-inactive" : ""}" data-id-servicio="${s.id_servicio}">
      <div>
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
          <div class="service-icon" aria-hidden="true">
            ${obtenerIconoServicio(s.nombre_servicio, s.id_servicio)}
          </div>
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end;">
            ${
              esInactivo
                ? `<span class="badge badge-cancelled" style="font-size: 0.72rem; padding: 3px 8px; font-weight: 600;">Inactivo</span>`
                : `<span class="badge badge-active" style="font-size: 0.72rem; padding: 3px 8px; font-weight: 600;">Activo</span>`
            }
            <span style="background: var(--color-suna-light, #f4ede2); color: var(--color-sumi, #1d1d1b); font-weight: 600; font-size: 0.76rem; padding: 4px 8px; border-radius: 4px; border: 1px solid var(--color-suna, #e2d7c5); display: inline-flex; align-items: center; gap: 4px;">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              ${s.duracion_minutos || 30} min
            </span>
          </div>
        </div>
        <h3 class="service-title" style="margin-top: 12px">
          ${escapeHTML(s.nombre_servicio)}
        </h3>
        <p class="service-desc" style="margin-top: 6px">
          ${escapeHTML(s.descripcion || "Sin descripción disponible.")}
        </p>
      </div>
      <div class="service-card-footer">
        <div class="service-card-price-row">
          <span class="service-price">${formatearCLP(s.precio)}</span>
        </div>
        <div class="service-card-actions">
          <button type="button" class="btn btn-ghost btn-sm btn-service-edit" onclick="abrirModalEditarServicio(${s.id_servicio})" title="Editar servicio">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            Editar
          </button>
          ${
            esInactivo
              ? `
              <button type="button" class="btn btn-ghost btn-sm btn-service-activate" onclick="confirmarReactivarServicio(${s.id_servicio})" title="Reactivar servicio" style="color: var(--color-forest, #2d6a4f);">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
                Reactivar
              </button>
              `
              : `
              <button type="button" class="btn btn-ghost btn-sm btn-service-deactivate" onclick="confirmarDesactivarServicio(${s.id_servicio})" title="Desactivar servicio">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
                Desactivar
              </button>
              <button type="button" class="btn btn-primary btn-sm" onclick="agendarServicioDesdeCard(${s.id_servicio}, event)" title="Agendar hora con este servicio">
                Agendar
              </button>
              `
          }
        </div>
      </div>
    </div>
  `;
}

function renderizarServiciosFiltrados() {
  const grid = document.getElementById("recepcion-servicios-grid");
  if (!grid) return;
  const countBadge = document.getElementById("servicios-count-badge");

  if (!Array.isArray(serviciosMasterList)) {
    return;
  }

  const searchVal =
    document.getElementById("servicios-search-input")?.value?.trim() || "";
  const estadoSelect = document.getElementById("servicios-estado-select");
  const estadoVal = estadoSelect ? estadoSelect.value : "all";

  // Filtrado local en memoria
  let listaFinal = serviciosMasterList;
  if (estadoVal === "activo") {
    listaFinal = listaFinal.filter((s) => s.estado === "activo");
  } else if (estadoVal === "inactivo") {
    listaFinal = listaFinal.filter((s) => s.estado === "inactivo");
  }

  if (searchVal) {
    const q = normalizarTextoBusqueda(searchVal);
    listaFinal = listaFinal.filter((s) => {
      const nom = normalizarTextoBusqueda(s.nombre_servicio);
      const desc = normalizarTextoBusqueda(s.descripcion);
      return nom.includes(q) || desc.includes(q);
    });
  }

  serviciosCache = listaFinal;
  const total = listaFinal.length;
  if (countBadge) {
    countBadge.textContent = `${total} servicio${total === 1 ? "" : "s"}`;
  }

  // Comprobar firma para evitar re-renderizados innecesarios del DOM
  const nuevaFirma = listaFinal
    .map(
      (s) =>
        `${s.id_servicio}:${s.estado}:${s.precio}:${s.duracion_minutos}:${s.nombre_servicio}:${s.descripcion || ""}`,
    )
    .join("|");

  if (total === 0) {
    if (serviciosUltimaFirmaRenderizada === "__EMPTY__") {
      return;
    }
    serviciosUltimaFirmaRenderizada = "__EMPTY__";
    grid.innerHTML = `
      <div id="servicios-empty-card" style="grid-column: 1 / -1; text-align: center; padding: 48px 24px; background: var(--color-washi-light, #fcfbf9); border: 1px dashed var(--color-suna, #e2d7c5); border-radius: var(--radius-md, 8px);">
        <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.5" style="margin: 0 auto 12px; color: var(--color-muted, #8c827a); display: block;" aria-hidden="true">
          <circle cx="11" cy="11" r="8"/>
          <line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <p style="font-weight: 600; color: var(--color-sumi, #2c2523); margin-bottom: 6px;">No se encontraron servicios clínicos</p>
        <p style="font-size: 0.85rem; color: var(--color-muted, #8c827a); margin-bottom: 14px;">No hay prestaciones que coincidan con los criterios de búsqueda y filtros seleccionados.</p>
        <button type="button" class="btn btn-ghost btn-sm" onclick="limpiarFiltrosServicios()">Restablecer filtros</button>
      </div>
    `;
    return;
  }

  if (nuevaFirma === serviciosUltimaFirmaRenderizada) {
    return;
  }

  serviciosUltimaFirmaRenderizada = nuevaFirma;
  grid.innerHTML = listaFinal.map((s) => renderizarTarjetaServicioHtml(s)).join("");
}

function programarBusquedaServicios() {
  if (serviciosRenderAnimationFrame) {
    cancelAnimationFrame(serviciosRenderAnimationFrame);
    serviciosRenderAnimationFrame = null;
  }

  if (serviciosMasterList === null) {
    cargarServiciosRecepcion();
    return;
  }

  // Filtrado ultra fluido en memoria sincronizado con el próximo frame de animación (0 latencia de red)
  serviciosRenderAnimationFrame = requestAnimationFrame(() => {
    serviciosRenderAnimationFrame = null;
    renderizarServiciosFiltrados();
  });
}

function limpiarFiltrosServicios() {
  if (serviciosRenderAnimationFrame) {
    cancelAnimationFrame(serviciosRenderAnimationFrame);
    serviciosRenderAnimationFrame = null;
  }
  const searchInput = document.getElementById("servicios-search-input");
  const estadoSelect = document.getElementById("servicios-estado-select");
  if (searchInput) searchInput.value = "";
  if (estadoSelect) estadoSelect.value = "all";

  if (serviciosMasterList) {
    renderizarServiciosFiltrados();
  } else {
    cargarServiciosRecepcion(true);
  }
}

async function cargarServiciosRecepcion(forzar = false) {
  const grid = document.getElementById("recepcion-servicios-grid");
  if (!grid) return;

  if (!forzar && Array.isArray(serviciosMasterList)) {
    renderizarServiciosFiltrados();
    return;
  }

  if (serviciosAbortController) {
    try {
      serviciosAbortController.abort();
    } catch (_) {}
  }
  serviciosAbortController = new AbortController();
  const thisSeq = ++serviciosFetchSeq;

  const tieneTarjetasPrevias = grid.querySelectorAll(".service-card").length > 0;
  if (!tieneTarjetasPrevias) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 48px 24px; color: var(--color-muted);">
        Cargando servicios clínicos...
      </div>
    `;
  } else {
    grid.classList.add("services-grid-loading");
  }

  try {
    const res = await fetch("backend/recepcion/servicios.php?estado=all", {
      credentials: "same-origin",
      signal: serviciosAbortController.signal,
    });

    if (thisSeq !== serviciosFetchSeq) return;

    grid.classList.remove("services-grid-loading");

    if (!res.ok) {
      console.error(`Error HTTP ${res.status} al consultar servicios.`);
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 36px; color: var(--color-vermilion, #c63c32);">
          No fue posible cargar los servicios veterinarios. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarServiciosRecepcion(true)">Reintentar</button>
        </div>
      `;
      return;
    }

    const json = await res.json();
    if (thisSeq !== serviciosFetchSeq) return;

    if (!json.success || !Array.isArray(json.data)) {
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 36px; color: var(--color-vermilion, #c63c32);">
          ${escapeHTML(json.message || "Error al obtener catálogo de servicios.")} <button type="button" class="btn btn-ghost btn-sm" onclick="cargarServiciosRecepcion(true)">Reintentar</button>
        </div>
      `;
      return;
    }

    serviciosMasterList = json.data;
    serviciosUltimaFirmaRenderizada = ""; // Forzar refresco con los datos frescos
    renderizarServiciosFiltrados();
  } catch (e) {
    if (e?.name === "AbortError") return;
    if (thisSeq === serviciosFetchSeq) {
      grid.classList.remove("services-grid-loading");
      console.error("Error al cargar servicios en recepción:", e);
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 36px; color: var(--color-vermilion, #c63c32);">
          No fue posible cargar los servicios veterinarios. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarServiciosRecepcion(true)">Reintentar</button>
        </div>
      `;
    }
  }
}

function abrirModalNuevoServicio() {
  const bodyHtml = `
        <form id="form-nuevo-servicio" onsubmit="ejecutarGuardarNuevoServicio(event)">
            <div class="form-grid">
                <div class="form-group full-width">
                    <label for="serv-nombre">Nombre del Servicio <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="text" id="serv-nombre" class="form-control" placeholder="Ej: Ecografía Abdominal" required autocomplete="off">
                </div>

                <div class="form-group full-width">
                    <label for="serv-descripcion">Descripción <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <textarea id="serv-descripcion" class="form-control" rows="3" placeholder="Detalle de la prestación..." required style="resize: vertical; min-height: 80px;"></textarea>
                </div>

                <div class="form-group">
                    <label for="serv-precio">Precio ($ CLP) <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <input type="number" id="serv-precio" class="form-control" min="0" step="500" placeholder="Ej: 30000" required>
                </div>

                <div class="form-group">
                    <label for="serv-duracion">Duración <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
                    <select id="serv-duracion" class="form-control" required>
                        <option value="15">15 minutos</option>
                        <option value="20">20 minutos</option>
                        <option value="30" selected>30 minutos</option>
                        <option value="45">45 minutos</option>
                        <option value="60">60 minutos</option>
                        <option value="90">90 minutos</option>
                    </select>
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Cancelar
        </button>
        <button type="submit" form="form-nuevo-servicio" id="btn-guardar-servicio-submit" class="btn btn-primary">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
            Guardar servicio
        </button>
    `;

  abrirModal(
    "Nuevo Servicio",
    bodyHtml,
    footerHtml,
    false,
    "PRESTACIONES CLÍNICAS ／ PET LAND",
  );
}

async function ejecutarGuardarNuevoServicio(event) {
  event.preventDefault();

  const nombreEl = document.getElementById("serv-nombre");
  const descEl = document.getElementById("serv-descripcion");
  const precioEl = document.getElementById("serv-precio");
  const duracionEl = document.getElementById("serv-duracion");
  const btnSubmit = document.getElementById("btn-guardar-servicio-submit");

  const nombre = nombreEl?.value?.trim() || "";
  const descripcion = descEl?.value?.trim() || "";
  const precio = precioEl?.value ? Number(precioEl.value) : 0;
  const duracion = duracionEl?.value ? parseInt(duracionEl.value, 10) : 30;
  const estado = "activo";

  if (!nombre) {
    mostrarRespuestaModal(
      "Campo Requerido",
      "Por favor ingresa el nombre del servicio.",
      true,
    );
    return;
  }
  if (isNaN(precio) || precio < 0) {
    mostrarRespuestaModal(
      "Precio Inválido",
      "El precio debe ser un número mayor o igual a 0.",
      true,
    );
    return;
  }
  if (isNaN(duracion) || duracion <= 0) {
    mostrarRespuestaModal(
      "Duración Inválida",
      "La duración debe ser mayor a 0 minutos.",
      true,
    );
    return;
  }

  const originalBtnContent = btnSubmit ? btnSubmit.innerHTML : "";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = `
            <svg class="icon-spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 0.8s linear infinite;">
                <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
                <path d="M12 2a10 10 0 0 1 10 10"/>
            </svg>
            Guardando servicio...
        `;
  }

  try {
    const res = await fetch("backend/recepcion/servicios.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre_servicio: nombre,
        descripcion: descripcion,
        precio: precio,
        duracion_minutos: duracion,
        estado: estado,
      }),
      credentials: "same-origin",
    });

    const json = await res.json();

    if (json.success) {
      mostrarRespuestaModal(
        "Servicio Registrado Exitosamente",
        `El servicio "${escapeHTML(nombre)}" ($${precio.toLocaleString("es-CL")} - ${duracion} min) ha sido agregado correctamente al catálogo clínico.`,
      );
      await cargarServiciosRecepcion(true);
      cargarSelectsAgendar();
    } else {
      mostrarRespuestaModal(
        "Error al registrar servicio",
        json.message || "No fue posible guardar el servicio.",
        true,
      );
    }
  } catch (e) {
    console.error("Error al guardar servicio:", e);
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor.",
      true,
    );
  } finally {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = originalBtnContent;
    }
  }
}

async function abrirModalEditarServicio(idServicio) {
  let servicio = (Array.isArray(serviciosMasterList) ? serviciosMasterList : (Array.isArray(serviciosCache) ? serviciosCache : [])).find(
    (s) => Number(s.id_servicio) === Number(idServicio)
  );

  if (!servicio) {
    try {
      const res = await fetch(`backend/recepcion/servicios.php?id=${encodeURIComponent(idServicio)}`, {
        credentials: "same-origin"
      });
      const json = await res.json().catch(() => null);
      if (json && json.success && json.data) {
        servicio = json.data;
      }
    } catch (e) {
      console.error("Error al obtener detalle del servicio:", e);
    }
  }

  if (!servicio) {
    showRecepToast("No fue posible cargar los datos del servicio a editar.", "error");
    return;
  }

  const duracionesEstandar = [15, 20, 30, 45, 60, 90];
  const durActual = Number(servicio.duracion_minutos || 30);
  let durOptions = duracionesEstandar
    .map(
      (d) => `<option value="${d}" ${d === durActual ? "selected" : ""}>${d} minutos</option>`
    )
    .join("");

  if (!duracionesEstandar.includes(durActual) && durActual > 0) {
    durOptions = `<option value="${durActual}" selected>${durActual} minutos</option>` + durOptions;
  }

  const bodyHtml = `
    <form id="form-editar-servicio" onsubmit="ejecutarActualizarServicio(event, ${servicio.id_servicio})">
      <div class="form-grid">
        <div class="form-group full-width">
          <label for="serv-edit-nombre">Nombre del Servicio <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
          <input type="text" id="serv-edit-nombre" class="form-control" value="${escapeHTML(servicio.nombre_servicio || "")}" maxlength="120" required autocomplete="off">
        </div>

        <div class="form-group full-width">
          <label for="serv-edit-descripcion">Descripción</label>
          <textarea id="serv-edit-descripcion" class="form-control" rows="3" style="resize: vertical; min-height: 80px;">${escapeHTML(servicio.descripcion || "")}</textarea>
        </div>

        <div class="form-group">
          <label for="serv-edit-precio">Precio ($ CLP) <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
          <input type="number" id="serv-edit-precio" class="form-control" min="0" step="500" value="${Number(servicio.precio || 0)}" required>
        </div>

        <div class="form-group">
          <label for="serv-edit-duracion">Duración <span style="color:var(--color-vermilion,#c63c32)">*</span></label>
          <select id="serv-edit-duracion" class="form-control" required>
            ${durOptions}
          </select>
        </div>
      </div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-outline" onclick="cerrarModal()">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      Cancelar
    </button>
    <button type="submit" form="form-editar-servicio" id="btn-actualizar-servicio-submit" class="btn btn-primary">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
      Guardar cambios
    </button>
  `;

  abrirModal(
    "Editar Servicio Clínico",
    bodyHtml,
    footerHtml,
    false,
    "GESTIÓN DE CATÁLOGO ／ PET LAND"
  );
}

async function ejecutarActualizarServicio(event, idServicio) {
  event.preventDefault();

  const nombreEl = document.getElementById("serv-edit-nombre");
  const descEl = document.getElementById("serv-edit-descripcion");
  const precioEl = document.getElementById("serv-edit-precio");
  const duracionEl = document.getElementById("serv-edit-duracion");
  const btnSubmit = document.getElementById("btn-actualizar-servicio-submit");

  const nombre = nombreEl?.value?.trim() || "";
  const descripcion = descEl?.value?.trim() || "";
  const precio = precioEl?.value ? Number(precioEl.value) : 0;
  const duracion = duracionEl?.value ? parseInt(duracionEl.value, 10) : 30;

  if (!nombre) {
    mostrarRespuestaModal("Campo Requerido", "Por favor ingresa el nombre del servicio.", true);
    return;
  }
  if (nombre.length > 120) {
    mostrarRespuestaModal("Nombre Demasiado Largo", "El nombre del servicio no puede superar los 120 caracteres.", true);
    return;
  }
  if (isNaN(precio) || precio < 0) {
    mostrarRespuestaModal("Precio Inválido", "El precio debe ser un número mayor o igual a 0.", true);
    return;
  }
  if (isNaN(duracion) || duracion <= 0 || duracion > 480) {
    mostrarRespuestaModal("Duración Inválida", "La duración debe ser entre 1 y 480 minutos.", true);
    return;
  }

  const originalBtnContent = btnSubmit ? btnSubmit.innerHTML : "";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = `
      <svg class="icon-spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 0.8s linear infinite;">
        <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
        <path d="M12 2a10 10 0 0 1 10 10"/>
      </svg>
      Guardando cambios...
    `;
  }

  try {
    const res = await fetch(`backend/recepcion/servicios.php?id=${encodeURIComponent(idServicio)}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        id_servicio: idServicio,
        nombre_servicio: nombre,
        descripcion: descripcion,
        precio: precio,
        duracion_minutos: duracion
      }),
      credentials: "same-origin"
    });

    const json = await res.json().catch(() => null);

    if (res.ok && json && json.success) {
      cerrarModal();
      showRecepToast(`Servicio "${nombre}" actualizado exitosamente.`, "success");
      await cargarServiciosRecepcion(true);
      if (typeof cargarSelectsAgendar === "function") {
        cargarSelectsAgendar();
      }
    } else {
      const msg = json?.message || "No fue posible actualizar el servicio en el servidor.";
      mostrarRespuestaModal("Error al actualizar servicio", msg, true);
    }
  } catch (e) {
    console.error("Error al actualizar servicio:", e);
    mostrarRespuestaModal("Error de Conexión", "Ocurrió un error al contactar al servidor para actualizar el servicio.", true);
  } finally {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = originalBtnContent;
    }
  }
}

async function confirmarDesactivarServicio(idServicio) {
  let servicio = (Array.isArray(serviciosMasterList) ? serviciosMasterList : (Array.isArray(serviciosCache) ? serviciosCache : [])).find(
    (s) => Number(s.id_servicio) === Number(idServicio)
  );
  let totalCitas = 0;

  try {
    const resCheck = await fetch(
      `backend/recepcion/servicios.php?id=${encodeURIComponent(idServicio)}&check_citas=1`,
      { credentials: "same-origin" }
    );
    const jsonCheck = await resCheck.json().catch(() => null);
    if (jsonCheck && jsonCheck.success) {
      totalCitas = Number(jsonCheck.total_citas || 0);
      if (!servicio && jsonCheck.nombre) {
        servicio = { id_servicio: idServicio, nombre_servicio: jsonCheck.nombre };
      }
    }
  } catch (e) {
    console.warn("No fue posible verificar citas futuras antes de desactivar:", e);
  }

  const nombreSrv = servicio?.nombre_servicio || `Servicio #${idServicio}`;

  let avisoCitasHtml = "";
  if (totalCitas > 0) {
    avisoCitasHtml = `
      <div style="margin-top:14px;padding:12px 14px;background:rgba(198,60,50,0.08);border:1px solid rgba(198,60,50,0.25);border-radius:var(--radius-sm);font-size:13px;line-height:1.45;color:var(--color-sumi);">
        <div style="font-weight:700;color:var(--color-vermilion);margin-bottom:4px;display:flex;align-items:center;gap:6px;">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          Citas futuras detectadas (${totalCitas})
        </div>
        Se encontraron <strong>${totalCitas} cita(s) futura(s) vigentes</strong> registradas con esta prestación. 
        Al desactivar el servicio, <em>dejará de estar disponible para nuevos agendamientos</em>, pero las citas previamente agendadas <strong>no se cancelarán automáticamente</strong> y se mantendrán intactas en la agenda.
      </div>
    `;
  } else {
    avisoCitasHtml = `
      <p style="font-size:13px;color:var(--color-muted);margin-top:10px;">
        El servicio pasará a estado <strong>inactivo</strong> y no aparecerá en el listado para agendar nuevas horas médicas.
      </p>
    `;
  }

  const bodyHtml = `
    <div style="padding:4px 0;">
      <p style="font-size:14px;color:var(--color-sumi);margin:0;">
        ¿Está seguro de que desea desactivar el servicio clínico <strong>«${escapeHTML(nombreSrv)}»</strong>?
      </p>
      ${avisoCitasHtml}
    </div>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-outline" onclick="cerrarModal()">
      Cancelar
    </button>
    <button type="button" id="btn-confirmar-desactivar-srv" class="btn btn-danger" onclick="ejecutarDesactivarServicio(${idServicio})">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
      Confirmar desactivación
    </button>
  `;

  abrirModal(
    "Desactivar Servicio Clínico",
    bodyHtml,
    footerHtml,
    false,
    "CATÁLOGO DE PRESTACIONES ／ PET LAND"
  );
}

async function ejecutarDesactivarServicio(idServicio) {
  const btn = document.getElementById("btn-confirmar-desactivar-srv");
  const originalHtml = btn ? btn.innerHTML : "";

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `
      <svg class="icon-spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 0.8s linear infinite;">
        <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
        <path d="M12 2a10 10 0 0 1 10 10"/>
      </svg>
      Desactivando...
    `;
  }

  try {
    const res = await fetch(`backend/recepcion/servicios.php?id=${encodeURIComponent(idServicio)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        id_servicio: idServicio,
        estado: "inactivo"
      }),
      credentials: "same-origin"
    });

    const json = await res.json().catch(() => null);

    if (res.ok && json && json.success) {
      cerrarModal();
      showRecepToast("Servicio desactivado exitosamente.", "success");
      await cargarServiciosRecepcion(true);
      if (typeof cargarSelectsAgendar === "function") {
        cargarSelectsAgendar();
      }
    } else {
      const msg = json?.message || "No fue posible desactivar el servicio.";
      mostrarRespuestaModal("Error al desactivar servicio", msg, true);
    }
  } catch (e) {
    console.error("Error al desactivar servicio:", e);
    mostrarRespuestaModal("Error de Conexión", "Ocurrió un error al contactar al servidor para desactivar el servicio.", true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

async function confirmarReactivarServicio(idServicio) {
  let servicio = (Array.isArray(serviciosMasterList) ? serviciosMasterList : (Array.isArray(serviciosCache) ? serviciosCache : [])).find(
    (s) => Number(s.id_servicio) === Number(idServicio),
  );

  if (!servicio) {
    try {
      const res = await fetch(
        `backend/recepcion/servicios.php?id=${encodeURIComponent(idServicio)}`,
        {
          credentials: "same-origin",
        },
      );
      const json = await res.json().catch(() => null);
      if (json && json.success && json.data) {
        servicio = json.data;
      }
    } catch (e) {
      console.warn(
        "No fue posible obtener detalle del servicio para reactivar:",
        e,
      );
    }
  }

  const nombreSrv = servicio?.nombre_servicio || `Servicio #${idServicio}`;

  const bodyHtml = `
    <div style="padding:4px 0;">
      <p style="font-size:14px;color:var(--color-sumi);margin:0;">
        ¿Está seguro de que desea reactivar el servicio clínico <strong>«${escapeHTML(nombreSrv)}»</strong>?
      </p>
      <p style="font-size:13px;color:var(--color-muted);margin-top:10px;">
        El servicio volverá a estar en estado <strong>activo</strong> y aparecerá disponible en el formulario de Agendar Cita para nuevos agendamientos clínicos.
      </p>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-outline" onclick="cerrarModal()">
      Cancelar
    </button>
    <button type="button" id="btn-confirmar-reactivar-srv" class="btn btn-primary" onclick="ejecutarReactivarServicio(${idServicio})">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
      Confirmar reactivación
    </button>
  `;

  abrirModal(
    "Reactivar Servicio Clínico",
    bodyHtml,
    footerHtml,
    false,
    "CATÁLOGO DE PRESTACIONES ／ PET LAND",
  );
}

let isReactivandoServicio = false;

async function ejecutarReactivarServicio(idServicio) {
  if (isReactivandoServicio) return;
  isReactivandoServicio = true;

  const btn = document.getElementById("btn-confirmar-reactivar-srv");
  const originalHtml = btn ? btn.innerHTML : "";

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `
      <svg class="icon-spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 0.8s linear infinite;">
        <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
        <path d="M12 2a10 10 0 0 1 10 10"/>
      </svg>
      Reactivando...
    `;
  }

  try {
    const res = await fetch(
      `backend/recepcion/servicios.php?id=${encodeURIComponent(idServicio)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id_servicio: idServicio,
          estado: "activo",
        }),
        credentials: "same-origin",
      },
    );

    const json = await res.json().catch(() => null);

    if (res.ok && json && json.success) {
      cerrarModal();
      showRecepToast("Servicio reactivado exitosamente.", "success");
      await cargarServiciosRecepcion(true);
      if (typeof cargarSelectsAgendar === "function") {
        cargarSelectsAgendar();
      }
    } else {
      const msg = json?.message || "No fue posible reactivar el servicio.";
      mostrarRespuestaModal("Error al reactivar servicio", msg, true);
    }
  } catch (e) {
    console.error("Error al reactivar servicio:", e);
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error al contactar al servidor para reactivar el servicio.",
      true,
    );
  } finally {
    isReactivandoServicio = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}


// ── 9B. SECCIÓN 9: RECORDATORIOS Y NOTIFICACIONES CLÍNICAS ──────────────────
let debounceTimerRecordatorios = null;
let recordatoriosFetchSeq = 0;
let recordatoriosAbortController = null;
let recordatoriosUltimaConsulta = {
  search: null,
  tipo: null,
  urgencia: null,
  dias: null,
};
let recordatoriosCache = [];

async function actualizarKpiRecordatoriosHoy() {
  const kpiEl = document.getElementById("kpi-recordatorios-hoy");
  if (!kpiEl) return;
  try {
    const res = await fetch(
      "backend/recepcion/recordatorios.php?urgencia=hoy&dias=1",
      {
        credentials: "same-origin",
      },
    );
    if (!res.ok) return;
    const json = await res.json();
    if (json.success && json.resumen) {
      kpiEl.textContent = String(json.resumen.hoy ?? json.total ?? 0);
    }
  } catch (e) {
    console.warn("No fue posible actualizar KPI de recordatorios de hoy:", e);
  }
}

function programarBusquedaRecordatorios() {
  recordatoriosFetchSeq++;
  if (recordatoriosAbortController) {
    try {
      recordatoriosAbortController.abort();
    } catch (_) {}
  }
  if (debounceTimerRecordatorios) {
    clearTimeout(debounceTimerRecordatorios);
  }

  const grid = document.getElementById("recepcion-recordatorios-grid");
  if (grid) {
    const tieneTarjetas =
      grid.querySelectorAll(".recep-card-editorial").length > 0;
    if (tieneTarjetas) {
      grid.classList.add("recordatorios-grid-loading");
    } else {
      const emptyCard = document.getElementById("recordatorios-empty-card");
      if (emptyCard) {
        emptyCard.innerHTML = `
          <p style="font-weight: 500; color: var(--color-muted, #8c827a); padding: 24px 0;">
            Buscando recordatorios clínicos...
          </p>
        `;
      }
    }
  }

  debounceTimerRecordatorios = setTimeout(() => {
    cargarRecordatoriosRecepcion();
  }, 250);
}

function limpiarFiltrosRecordatorios() {
  if (debounceTimerRecordatorios) {
    clearTimeout(debounceTimerRecordatorios);
    debounceTimerRecordatorios = null;
  }
  if (recordatoriosAbortController) {
    try {
      recordatoriosAbortController.abort();
    } catch (_) {}
  }
  const searchInput = document.getElementById("recordatorios-search-input");
  const tipoSelect = document.getElementById("recordatorios-tipo-select");
  const urgenciaSelect = document.getElementById(
    "recordatorios-urgencia-select",
  );
  const diasSelect = document.getElementById("recordatorios-dias-select");

  if (searchInput) searchInput.value = "";
  if (tipoSelect) tipoSelect.value = "all";
  if (urgenciaSelect) urgenciaSelect.value = "all";
  if (diasSelect) diasSelect.value = "15";

  recordatoriosUltimaConsulta = {
    search: null,
    tipo: null,
    urgencia: null,
    dias: null,
  };
  cargarRecordatoriosRecepcion(true);
}

async function cargarRecordatoriosRecepcion(forzar = false) {
  const grid = document.getElementById("recepcion-recordatorios-grid");
  if (!grid) return;

  const countBadge = document.getElementById("recordatorios-count-badge");

  if (debounceTimerRecordatorios) {
    clearTimeout(debounceTimerRecordatorios);
    debounceTimerRecordatorios = null;
  }

  if (recordatoriosAbortController) {
    try {
      recordatoriosAbortController.abort();
    } catch (_) {}
  }
  recordatoriosAbortController = new AbortController();

  const thisSeq = ++recordatoriosFetchSeq;

  const searchVal =
    document.getElementById("recordatorios-search-input")?.value?.trim() || "";
  const tipoVal =
    document.getElementById("recordatorios-tipo-select")?.value || "all";
  const urgenciaVal =
    document.getElementById("recordatorios-urgencia-select")?.value || "all";
  const diasVal =
    document.getElementById("recordatorios-dias-select")?.value || "15";

  // Evitar consultas redundantes si nada ha cambiado
  if (
    !forzar &&
    recordatoriosUltimaConsulta.search === searchVal &&
    recordatoriosUltimaConsulta.tipo === tipoVal &&
    recordatoriosUltimaConsulta.urgencia === urgenciaVal &&
    recordatoriosUltimaConsulta.dias === diasVal &&
    grid.querySelectorAll(
      ".recep-card-editorial, #recordatorios-empty-card",
    ).length > 0
  ) {
    return;
  }

  // Estabilidad vertical durante actualización
  const currentHeight =
    grid.getBoundingClientRect().height || grid.offsetHeight;
  if (currentHeight > 100) {
    grid.style.minHeight = `${currentHeight}px`;
  }

  const tieneTarjetasPrevias =
    grid.querySelectorAll(".recep-card-editorial").length > 0;
  if (!tieneTarjetasPrevias) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 48px 24px; color: var(--color-muted);">
        Cargando recordatorios y avisos clínicos...
      </div>
    `;
  } else {
    grid.classList.add("recordatorios-grid-loading");
  }

  try {
    const params = new URLSearchParams();
    if (tipoVal && tipoVal !== "all") params.append("tipo", tipoVal);
    if (urgenciaVal && urgenciaVal !== "all")
      params.append("urgencia", urgenciaVal);
    if (diasVal) params.append("dias", diasVal);
    if (searchVal) params.append("search", searchVal);

    const res = await fetch(
      `backend/recepcion/recordatorios.php?${params.toString()}`,
      {
        credentials: "same-origin",
        signal: recordatoriosAbortController.signal,
      },
    );

    if (thisSeq !== recordatoriosFetchSeq) {
      return;
    }

    if (!res.ok) {
      grid.classList.remove("recordatorios-grid-loading");
      grid.style.minHeight = "";
      console.error(`Error HTTP ${res.status} al consultar recordatorios.`);
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 36px; color: var(--color-vermilion, #c63c32);">
          No fue posible cargar los recordatorios veterinarios. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarRecordatoriosRecepcion(true)">Reintentar</button>
        </div>
      `;
      return;
    }

    const json = await res.json();

    if (thisSeq !== recordatoriosFetchSeq) {
      return;
    }

    grid.classList.remove("recordatorios-grid-loading");

    if (!json.success || !Array.isArray(json.data)) {
      grid.style.minHeight = "";
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 36px; color: var(--color-vermilion, #c63c32);">
          ${escapeHTML(json.message || "Error al obtener recordatorios.")} <button type="button" class="btn btn-ghost btn-sm" onclick="cargarRecordatoriosRecepcion(true)">Reintentar</button>
        </div>
      `;
      return;
    }

    // Actualizar KPI de Recordatorios de Hoy si viene en el resumen
    const kpiHoyEl = document.getElementById("kpi-recordatorios-hoy");
    if (kpiHoyEl && json.resumen && json.resumen.hoy !== undefined) {
      kpiHoyEl.textContent = String(json.resumen.hoy);
    }

    let listaFinal = json.data;

    // Filtrado defensivo en memoria compatible
    if (searchVal) {
      const q =
        typeof normalizarTextoBusqueda === "function"
          ? normalizarTextoBusqueda(searchVal)
          : searchVal.toLowerCase();
      listaFinal = listaFinal.filter((r) => {
        const nomMasc =
          typeof normalizarTextoBusqueda === "function"
            ? normalizarTextoBusqueda(r.mascota?.nombre)
            : (r.mascota?.nombre || "").toLowerCase();
        const nomTutor =
          typeof normalizarTextoBusqueda === "function"
            ? normalizarTextoBusqueda(r.tutor?.nombre_completo)
            : (r.tutor?.nombre_completo || "").toLowerCase();
        const tel =
          typeof normalizarTextoBusqueda === "function"
            ? normalizarTextoBusqueda(r.tutor?.telefono)
            : (r.tutor?.telefono || "").toLowerCase();
        const tit =
          typeof normalizarTextoBusqueda === "function"
            ? normalizarTextoBusqueda(r.titulo)
            : (r.titulo || "").toLowerCase();
        const det =
          typeof normalizarTextoBusqueda === "function"
            ? normalizarTextoBusqueda(r.detalle)
            : (r.detalle || "").toLowerCase();
        return (
          nomMasc.includes(q) ||
          nomTutor.includes(q) ||
          tel.includes(q) ||
          tit.includes(q) ||
          det.includes(q)
        );
      });
    }

    recordatoriosUltimaConsulta = {
      search: searchVal,
      tipo: tipoVal,
      urgencia: urgenciaVal,
      dias: diasVal,
    };
    recordatoriosCache = listaFinal;

    const total = listaFinal.length;
    if (countBadge) {
      countBadge.textContent = `${total} recordatorio${total === 1 ? "" : "s"}`;
    }

    if (total === 0) {
      grid.innerHTML = `
        <div id="recordatorios-empty-card" style="grid-column: 1 / -1; text-align: center; padding: 48px 24px; background: var(--color-washi-light, #fcfbf9); border: 1px dashed var(--color-suna, #e2d7c5); border-radius: var(--radius-md, 8px);">
          <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.5" style="margin: 0 auto 12px; color: var(--color-muted, #8c827a); display: block;" aria-hidden="true">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <p style="font-weight: 600; color: var(--color-sumi, #2c2523); margin-bottom: 6px;">No se encontraron recordatorios clínicos</p>
          <p style="font-size: 0.85rem; color: var(--color-muted, #8c827a); margin-bottom: 14px;">No hay avisos, citas ni refuerzos que coincidan con los filtros seleccionados.</p>
          <button type="button" class="btn btn-ghost btn-sm" onclick="limpiarFiltrosRecordatorios()">Restablecer filtros</button>
        </div>
      `;
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (thisSeq === recordatoriosFetchSeq) {
            grid.style.minHeight = "";
          }
        }, 150);
      });
      return;
    }

    grid.innerHTML = listaFinal
      .map((r) => {
        const tieneTelValido = Boolean(
          r.contacto?.telefono_valido && r.contacto?.whatsapp_url,
        );
        const tutorNom = r.tutor?.nombre_completo || "Tutor no registrado";
        const tutorTel = r.tutor?.telefono || "Sin teléfono";
        const tutorEmail = r.tutor?.email ? String(r.tutor.email).trim() : "";
        const mascotaNom = r.mascota?.nombre || "Mascota";
        const mascotaEsp = r.mascota?.especie
          ? String(r.mascota.especie).trim()
          : "";
        const urgenciaBadgeClass = r.urgencia_badge || "badge-neutral";
        const urgenciaLabel = r.urgencia_label || "Pendiente";
        const tipoLabel = r.tipo_label || "Recordatorio clínico";
        const titulo = r.titulo || "Aviso clínico";
        const detalle = r.detalle || "Seguimiento médico programado";
        const fechaFmt = r.fecha_formateada || "Fecha no disponible";
        const icono = r.icono || "📋";
        const profesionalNom = r.profesional?.nombre
          ? String(r.profesional.nombre).trim()
          : "";

        return `
        <article class="recep-card-editorial rec-card" data-id-recordatorio="${escapeHTML(r.id)}">
          <!-- 1. Encabezado de la Tarjeta -->
          <header class="rec-card-header">
            <div class="rec-card-header-top">
              <span class="rec-card-kicker">${escapeHTML(tipoLabel)}</span>
              <span class="badge ${urgenciaBadgeClass} rec-card-badge">${escapeHTML(urgenciaLabel)}</span>
            </div>
            <div class="rec-card-header-main">
              <div class="rec-card-type-icon" aria-hidden="true">${icono}</div>
              <h3 class="rec-card-title">${escapeHTML(titulo)}</h3>
            </div>
          </header>

          <!-- Cuerpo con Datos Clínicos y de Contacto Estructurados -->
          <div class="rec-card-body">
            <!-- 2. Paciente -->
            <div class="rec-card-row rec-card-row-paciente">
              <span class="rec-card-field-tag">Paciente</span>
              <div class="rec-card-value-col">
                <span class="rec-patient-name">${escapeHTML(mascotaNom)}</span>
                ${
                  mascotaEsp
                    ? `<span class="rec-species-pill">${escapeHTML(mascotaEsp)}</span>`
                    : ""
                }
              </div>
            </div>

            <!-- 3. Tutor -->
            <div class="rec-card-row rec-card-row-tutor">
              <span class="rec-card-field-tag">Tutor</span>
              <div class="rec-card-value-col">
                <span class="rec-tutor-name">${escapeHTML(tutorNom)}</span>
                <div class="rec-tutor-meta">
                  <span class="rec-meta-item rec-tutor-phone" title="Teléfono de contacto">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                    ${escapeHTML(tutorTel)}
                  </span>
                  ${
                    tutorEmail
                      ? `<span class="rec-meta-item rec-tutor-email" title="${escapeHTML(tutorEmail)}">
                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                          ${escapeHTML(tutorEmail)}
                        </span>`
                      : ""
                  }
                </div>
              </div>
            </div>

            <!-- 4. Detalle Clínico -->
            <div class="rec-card-row rec-card-row-detalle">
              <span class="rec-card-field-tag">Detalle</span>
              <div class="rec-card-value-col">
                <p class="rec-detail-text">${escapeHTML(detalle)}</p>
              </div>
            </div>

            <!-- 5. Profesional Veterinario (si aplica) -->
            ${
              profesionalNom
                ? `
              <div class="rec-card-row rec-card-row-profesional">
                <span class="rec-card-field-tag">Atiende</span>
                <div class="rec-card-value-col">
                  <span class="rec-prof-name">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                    ${escapeHTML(profesionalNom)}
                  </span>
                </div>
              </div>`
                : ""
            }
          </div>

          <!-- 6. Pie de Tarjeta -->
          <footer class="rec-card-footer">
            <div class="rec-card-schedule" title="Fecha y hora del evento">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
              <span>${escapeHTML(fechaFmt)}</span>
            </div>
            <div class="rec-card-action-wrapper">
              ${
                tieneTelValido
                  ? `<a href="${escapeHTML(r.contacto.whatsapp_url)}" target="_blank" rel="noopener noreferrer" class="rec-btn-whatsapp" title="Abrir chat en WhatsApp">
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
                      </svg>
                      <span>WhatsApp →</span>
                    </a>`
                  : `<span class="rec-whatsapp-disabled" title="No registra número móvil válido">WhatsApp no disponible</span>`
              }
            </div>
          </footer>
        </article>
      `;
      })
      .join("");

    requestAnimationFrame(() => {
      setTimeout(() => {
        if (thisSeq === recordatoriosFetchSeq) {
          grid.style.minHeight = "";
        }
      }, 150);
    });
  } catch (e) {
    if (e?.name === "AbortError") {
      return;
    }
    if (thisSeq === recordatoriosFetchSeq) {
      grid.classList.remove("recordatorios-grid-loading");
      grid.style.minHeight = "";
      console.error("Error al cargar recordatorios en recepción:", e);
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 36px; color: var(--color-vermilion, #c63c32);">
          No fue posible cargar los recordatorios veterinarios. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarRecordatoriosRecepcion(true)">Reintentar</button>
        </div>
      `;
    }
  }
}

// ── 10. SECCIÓN 7: PAGOS Y CAJA ───────────────────────────────────────────────
let pagosFetchSeq = 0;
let pagosAbortController = null;
let debounceTimerPagos = null;
let isRegistrandoPago = false;
let isAnulandoPago = false;
let pagoCitasDisponibles = [];

function programarBusquedaPagos() {
  if (debounceTimerPagos) {
    clearTimeout(debounceTimerPagos);
  }
  const table = document.getElementById("pagos-table");
  if (table) {
    const tbody = document.getElementById("pagos-table-body");
    const tieneFilas = tbody && tbody.querySelectorAll(".pago-row").length > 0;
    if (tieneFilas) {
      table.classList.add("pagos-table-loading");
    }
  }
  debounceTimerPagos = setTimeout(() => {
    cargarPagos();
  }, 250);
}

function limpiarFiltrosPagos() {
  if (debounceTimerPagos) {
    clearTimeout(debounceTimerPagos);
    debounceTimerPagos = null;
  }
  if (pagosAbortController) {
    try {
      pagosAbortController.abort();
    } catch (_) {}
  }
  const search = document.getElementById("pagos-search-input");
  const estado = document.getElementById("pagos-estado-select");
  const metodo = document.getElementById("pagos-metodo-select");
  const fecha = document.getElementById("pagos-fecha-input");

  if (search) search.value = "";
  if (estado) estado.value = "all";
  if (metodo) metodo.value = "all";
  if (fecha) fecha.value = "";

  cargarPagos(true);
}

async function cargarPagos(forzar = false) {
  if (debounceTimerPagos) {
    clearTimeout(debounceTimerPagos);
    debounceTimerPagos = null;
  }
  if (pagosAbortController) {
    try {
      pagosAbortController.abort();
    } catch (_) {}
  }
  pagosAbortController = new AbortController();
  const thisSeq = ++pagosFetchSeq;

  const table = document.getElementById("pagos-table");
  const tbody = document.getElementById("pagos-table-body");
  if (!tbody) return;

  const tieneFilasPrevias = tbody.querySelectorAll(".pago-row").length > 0;
  if (tieneFilasPrevias && table) {
    table.classList.add("pagos-table-loading");
  } else if (!tieneFilasPrevias) {
    tbody.innerHTML = `<tr id="pagos-loading-row"><td colspan="8" class="table-empty-feedback">Cargando pagos y movimientos de caja...</td></tr>`;
  }

  try {
    const searchVal =
      document.getElementById("pagos-search-input")?.value?.trim() || "";
    const estadoVal =
      document.getElementById("pagos-estado-select")?.value || "all";
    const metodoVal =
      document.getElementById("pagos-metodo-select")?.value || "all";
    const fechaVal = document.getElementById("pagos-fecha-input")?.value || "";

    let url = "backend/recepcion/pagos.php?";
    const params = new URLSearchParams();
    if (searchVal) params.append("search", searchVal);
    if (estadoVal && estadoVal !== "all") params.append("estado", estadoVal);
    if (metodoVal && metodoVal !== "all") params.append("metodo", metodoVal);
    if (fechaVal) params.append("fecha", fechaVal);

    url += params.toString();

    const res = await fetch(url, {
      credentials: "same-origin",
      signal: pagosAbortController.signal,
    });

    if (thisSeq !== pagosFetchSeq) return;

    if (table) {
      table.classList.remove("pagos-table-loading");
    }

    if (res.status === 401 || res.status === 403) {
      tbody.innerHTML = `<tr id="pagos-auth-row"><td colspan="8" class="table-error-feedback table-empty-lg">Sesión expirada o permisos insuficientes. <a href="login.html" class="btn btn-ghost btn-sm" style="margin-left:8px">Iniciar sesión</a></td></tr>`;
      return;
    }

    if (!res.ok) {
      tbody.innerHTML = `<tr id="pagos-error-row"><td colspan="8" class="table-error-feedback table-empty-lg">Error del servidor al obtener pagos (HTTP ${res.status}). <button type="button" class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="cargarPagos(true)">Reintentar</button></td></tr>`;
      return;
    }

    const json = await res.json();
    if (thisSeq !== pagosFetchSeq) return;

    // Actualizar KPIs de Pagos
    if (json.kpis) {
      const elDia = document.getElementById("kpi-pagos-dia");
      const elPend = document.getElementById("kpi-pagos-pendientes-sec");
      const elTotal = document.getElementById("kpi-total-recaudado");

      if (elDia) elDia.textContent = formatearCLP(json.kpis.pagos_dia);
      if (elPend) elPend.textContent = json.kpis.pagos_pendientes || "0";
      if (elTotal)
        elTotal.textContent = formatearCLP(json.kpis.total_recaudado);
    }

    if (!json.success) {
      tbody.innerHTML = `<tr id="pagos-error-row"><td colspan="8" class="table-error-feedback table-empty-lg">${escapeHTML(json.message || "No fue posible consultar los pagos.")} <button type="button" class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="cargarPagos(true)">Reintentar</button></td></tr>`;
      return;
    }

    if (!json.data || json.data.length === 0) {
      const esBusqueda = Boolean(
        searchVal ||
          (estadoVal && estadoVal !== "all") ||
          (metodoVal && metodoVal !== "all") ||
          fechaVal,
      );
      tbody.innerHTML = `<tr id="pagos-empty-row"><td colspan="8" class="table-empty-feedback table-empty-lg">${esBusqueda ? "No se encontraron pagos registrados con los criterios seleccionados." : "No hay pagos registrados en el libro de caja."} ${esBusqueda ? '<button type="button" class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="limpiarFiltrosPagos()">Limpiar filtros</button>' : ""}</td></tr>`;
      return;
    }

    tbody.innerHTML = json.data
      .map(
        (p) => `
            <tr class="pago-row" data-id-pago="${p.id_pago}" data-cliente="${escapeHTML(p.nombre_cliente)}" data-mascota="${escapeHTML(p.nombre_mascota)}" data-servicio="${escapeHTML(p.nombre_servicio)}" data-estado="${p.estado}" data-fecha="${p.fecha_pago || ''}">
                <td>${p.fecha_pago ? formatearFechaChile(p.fecha_pago) : `<span style="color:var(--color-gold, #b28a4a);font-weight:600;font-size:12px">Pendiente</span>`}</td>
                <td class="cell-name">${escapeHTML(p.nombre_cliente)}</td>
                <td>${escapeHTML(p.nombre_mascota)}</td>
                <td>${escapeHTML(p.nombre_servicio)}</td>
                <td><strong>${formatearCLP(p.monto)}</strong></td>
                <td>${p.metodo_pago ? escapeHTML(p.metodo_pago) : `<span style="color:var(--color-muted);font-style:italic;font-size:12px">Por definir</span>`}</td>
                <td><span class="badge ${p.estado === "Pagado" ? "badge-paid" : p.estado === "Pendiente" ? "badge-pending" : "badge-cancelled"}">${escapeHTML(p.estado)}</span></td>
                <td>
                    <div class="cell-actions recep-table-actions">
                        ${p.estado === "Pendiente" ? `
                        <button type="button" class="btn btn-primary btn-sm btn-cobrar-pendiente" onclick="abrirModalProcesarPago('${p.id_pago}')" title="Procesar cobro en caja">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none" style="margin-right:4px"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
                            Cobrar
                        </button>
                        ` : ""}
                        <button type="button" class="btn btn-outline btn-sm" onclick="abrirModalDetallePago('${p.id_pago}')">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>
                            Ver detalle
                        </button>
                    </div>
                </td>
            </tr>
        `,
      )
      .join("");
  } catch (e) {
    if (e.name === "AbortError") {
      return;
    }
    if (thisSeq === pagosFetchSeq) {
      if (table) {
        table.classList.remove("pagos-table-loading");
      }
      console.error("Error al cargar pagos:", e);
      tbody.innerHTML = `<tr id="pagos-error-row"><td colspan="8" class="table-error-feedback table-empty-lg">Error de conexión con el servidor. <button type="button" class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="cargarPagos(true)">Reintentar</button></td></tr>`;
    }
  }
}

async function alCambiarClientePago(idCliente) {
  await poblarMascotasPago(idCliente);

  const selectCita = document.getElementById("pago-cita");
  if (!selectCita) return;

  const citasFiltradas = idCliente
    ? pagoCitasDisponibles.filter(
        (c) => String(c.id_cliente) === String(idCliente),
      )
    : pagoCitasDisponibles;

  selectCita.innerHTML =
    '<option value="">Sin cita asociada (Venta directa / Mostrador)</option>' +
    citasFiltradas
      .map(
        (c) => `
      <option value="${c.id_cita}">
        Cita #${c.id_cita} (${c.fecha_cita} ${c.hora_cita ? c.hora_cita.substring(0, 5) : ""}) — ${escapeHTML(c.nombre_cliente)} / ${escapeHTML(c.nombre_mascota)} (${escapeHTML(c.nombre_servicio)})
      </option>
    `,
      )
      .join("");
}

async function alCambiarCitaPago(idCita) {
  if (!idCita) return;
  const cita = pagoCitasDisponibles.find(
    (c) => String(c.id_cita) === String(idCita),
  );
  if (!cita) return;

  const selectCli = document.getElementById("pago-cliente");
  const selectServ = document.getElementById("pago-servicio");
  const inputMonto = document.getElementById("pago-monto");

  if (selectCli && cita.id_cliente) {
    selectCli.value = String(cita.id_cliente);
    await poblarMascotasPago(cita.id_cliente);
    const selectMasc = document.getElementById("pago-mascota");
    if (selectMasc && cita.id_mascota) {
      selectMasc.value = String(cita.id_mascota);
    }
  }

  if (selectServ && cita.id_servicio) {
    selectServ.value = String(cita.id_servicio);
  }

  if (inputMonto && cita.precio) {
    const pNum = parseInt(cita.precio, 10);
    if (!isNaN(pNum) && pNum > 0) {
      inputMonto.value = pNum;
      actualizarPreviewMontoCLP(pNum);
    }
  }
}

async function abrirModalRegistrarPago() {
  try {
    // Cargar clientes, servicios y citas dinámicamente en paralelo desde MySQL
    const [resCli, resServ, resCitas] = await Promise.all([
      fetch("backend/recepcion/clientes.php", { credentials: "same-origin" }),
      fetch("backend/recepcion/servicios.php", { credentials: "same-origin" }),
      fetch("backend/recepcion/citas.php", { credentials: "same-origin" }),
    ]);
    const jsonCli = await resCli.json().catch(() => ({}));
    const jsonServ = await resServ.json().catch(() => ({}));
    const jsonCitas = await resCitas.json().catch(() => ({}));

    const listaClientes = jsonCli.data || [];
    const listaServicios = jsonServ.data || [];
    pagoCitasDisponibles =
      jsonCitas && Array.isArray(jsonCitas.data) ? jsonCitas.data : [];

    const citasOptionsHtml = pagoCitasDisponibles
      .map(
        (c) => `
      <option value="${c.id_cita}">
        Cita #${c.id_cita} (${c.fecha_cita} ${c.hora_cita ? c.hora_cita.substring(0, 5) : ""}) — ${escapeHTML(c.nombre_cliente)} / ${escapeHTML(c.nombre_mascota)} (${escapeHTML(c.nombre_servicio)})
      </option>
    `,
      )
      .join("");

    const bodyHtml = `
            <form id="form-registrar-pago" onsubmit="ejecutarRegistrarPago(event)">
                <div class="form-grid">
                    <div class="form-group full-width">
                        <label for="pago-cita">Cita Médica Asociada (Opcional)</label>
                        <select id="pago-cita" class="form-control" onchange="alCambiarCitaPago(this.value)">
                            <option value="">Sin cita asociada (Venta directa / Mostrador)</option>
                            ${citasOptionsHtml}
                        </select>
                        <small style="color:var(--color-muted);font-size:11px;display:block;margin-top:4px;">
                            Seleccione una cita clínica si el cobro corresponde a una atención previa o abono de procedimiento.
                        </small>
                    </div>
                    <div class="form-group">
                        <label for="pago-cliente">Cliente / Tutor *</label>
                        <select id="pago-cliente" class="form-control" required onchange="alCambiarClientePago(this.value)">
                            <option value="">Seleccione cliente...</option>
                            ${listaClientes.map((c) => `<option value="${c.id_cliente}">${escapeHTML(c.nombre_completo)} (${escapeHTML(c.rut || "Sin RUT")})</option>`).join("")}
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="pago-mascota">Mascota / Paciente *</label>
                        <select id="pago-mascota" class="form-control" required>
                            <option value="">Seleccione cliente primero...</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="pago-servicio">Servicio / Prestación Clínica *</label>
                        <select id="pago-servicio" class="form-control" required onchange="actualizarMontoSugerido(this.value)">
                            <option value="">Seleccione prestación...</option>
                            ${listaServicios.map((s) => `<option value="${s.id_servicio}" data-precio="${parseInt(s.precio, 10)}">${escapeHTML(s.nombre_servicio)} (${formatearCLP(s.precio)})</option>`).join("")}
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="pago-monto">Monto a cobrar ($) *</label>
                        <div style="position:relative">
                            <input type="number" id="pago-monto" class="form-control" placeholder="Ej: 25000" min="1" required oninput="actualizarPreviewMontoCLP(this.value)">
                            <span id="pago-monto-clp-badge" style="position:absolute; right:10px; top:50%; transform:translateY(-50%); font-size:11px; font-weight:700; color:var(--color-vermilion); pointer-events:none;"></span>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="pago-metodo">Método de pago *</label>
                        <select id="pago-metodo" class="form-control" required onchange="actualizarMetodoPagoCampos(this.value)">
                            <option value="Tarjeta">Tarjeta de débito/crédito</option>
                            <option value="Efectivo">Efectivo</option>
                            <option value="Transferencia">Transferencia bancaria</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label id="pago-nro-comprobante-label" for="pago-nro-comprobante">N° VOUCHER / AUTORIZACIÓN POS (OPCIONAL)</label>
                        <input type="text" id="pago-nro-comprobante" class="form-control" placeholder="Ej: V-10492" maxlength="60">
                    </div>
                    <div id="pago-calculadora-vuelto-container" class="form-group full-width" style="display:none; background:var(--color-washi-mid, #f4efe6); border:1px solid rgba(178,138,74,0.3); border-radius:var(--radius-sm, 6px); padding:12px 14px;">
                        <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
                            <div style="flex:1; min-width:180px;">
                                <label for="pago-monto-recibido" style="font-size:12px; font-weight:700; color:var(--color-sumi, #26364a); margin-bottom:4px; display:block;">Monto recibido ($)</label>
                                <input type="number" id="pago-monto-recibido" class="form-control" placeholder="Ej: 30000" min="0" oninput="actualizarCalculoVuelto()">
                            </div>
                            <div style="flex:1; min-width:180px; text-align:right;">
                                <span id="pago-vuelto-label" style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; color:var(--color-sumi-light, #5b4638); display:block;">Cálculo de vuelto</span>
                                <span id="pago-vuelto-val" style="font-size:18px; font-weight:800; color:var(--color-sumi-light, #5b4638); display:block; margin-top:2px;">-</span>
                            </div>
                        </div>
                    </div>
                    <div class="form-group full-width">
                        <label for="pago-obs">Observaciones adicionales (opcional)</label>
                        <textarea id="pago-obs" class="form-control" rows="2" placeholder="Notas clínicas o financieras complementarias..." maxlength="255"></textarea>
                    </div>
                </div>
                <div id="pago-modal-feedback" style="display:none; margin-top:14px; padding:12px 16px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>
            </form>
        `;

    const footerHtml = `
            <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
            <button type="submit" id="btn-submit-pago" form="form-registrar-pago" class="btn btn-primary">Registrar pago</button>
        `;

    abrirModal("Registrar Pago en Caja", bodyHtml, footerHtml);
    actualizarMetodoPagoCampos("Tarjeta");
  } catch (e) {
    console.error("Error al abrir modal registrar pago:", e);
    mostrarRespuestaModal(
      "Error",
      "No se pudo abrir el formulario de pago.",
      true,
    );
  }
}

function actualizarMetodoPagoCampos(metodo) {
  const labelComp = document.getElementById("pago-nro-comprobante-label");
  const inputComp = document.getElementById("pago-nro-comprobante");
  const calcContainer = document.getElementById(
    "pago-calculadora-vuelto-container",
  );

  if (labelComp && inputComp) {
    if (metodo === "Transferencia") {
      labelComp.textContent = "N° DE OPERACIÓN / TRANSFERENCIA (OPCIONAL)";
      inputComp.placeholder = "Ej: TR-9821";
    } else if (metodo === "Efectivo") {
      labelComp.textContent = "N° BOLETA / RECIBO MANUAL (OPCIONAL)";
      inputComp.placeholder = "Ej: BOL-10492";
    } else {
      labelComp.textContent = "N° VOUCHER / AUTORIZACIÓN POS (OPCIONAL)";
      inputComp.placeholder = "Ej: V-10492";
    }
  }

  if (calcContainer) {
    if (metodo === "Efectivo") {
      calcContainer.style.display = "block";
      actualizarCalculoVuelto();
    } else {
      calcContainer.style.display = "none";
    }
  }
}

function actualizarCalculoVuelto() {
  const inputMonto = document.getElementById("pago-monto");
  const inputRecibido = document.getElementById("pago-monto-recibido");
  const labelVuelto = document.getElementById("pago-vuelto-label");
  const valVuelto = document.getElementById("pago-vuelto-val");

  if (!valVuelto || !labelVuelto) return;

  const montoVal = inputMonto ? parseInt(inputMonto.value, 10) : 0;
  const rawRecibido = inputRecibido ? inputRecibido.value.trim() : "";
  const recibidoVal = rawRecibido !== "" ? parseInt(rawRecibido, 10) : NaN;

  if (isNaN(montoVal) || montoVal <= 0) {
    labelVuelto.textContent = "Cálculo de vuelto";
    labelVuelto.style.color = "var(--color-sumi-light, #5b4638)";
    valVuelto.textContent = "Ingrese monto a cobrar";
    valVuelto.style.color = "var(--color-sumi-light, #5b4638)";
    return;
  }

  if (isNaN(recibidoVal)) {
    labelVuelto.textContent = "Cálculo de vuelto";
    labelVuelto.style.color = "var(--color-sumi-light, #5b4638)";
    valVuelto.textContent = "Ingrese monto recibido";
    valVuelto.style.color = "var(--color-sumi-light, #5b4638)";
    return;
  }

  if (recibidoVal <= 0) {
    labelVuelto.textContent = "Monto recibido";
    labelVuelto.style.color = "var(--color-vermilion)";
    valVuelto.textContent = "Ingrese un valor válido";
    valVuelto.style.color = "var(--color-vermilion)";
    return;
  }

  if (recibidoVal < montoVal) {
    const falta = montoVal - recibidoVal;
    labelVuelto.textContent = "FALTA POR CUBRIR";
    labelVuelto.style.color = "var(--color-vermilion)";
    valVuelto.textContent = formatearCLP(falta);
    valVuelto.style.color = "var(--color-vermilion)";
  } else if (recibidoVal === montoVal) {
    labelVuelto.textContent = "PAGO EXACTO";
    labelVuelto.style.color = "var(--color-koke, #2e6f40)";
    valVuelto.textContent = "$0 (Sin vuelto)";
    valVuelto.style.color = "var(--color-koke, #2e6f40)";
  } else {
    const vuelto = recibidoVal - montoVal;
    labelVuelto.textContent = "VUELTO A ENTREGAR";
    labelVuelto.style.color = "var(--color-koke, #2e6f40)";
    valVuelto.textContent = formatearCLP(vuelto);
    valVuelto.style.color = "var(--color-koke, #2e6f40)";
  }
}

function actualizarPreviewMontoCLP(valor) {
  const badge = document.getElementById("pago-monto-clp-badge");
  if (badge) {
    const num = parseInt(valor, 10);
    if (!isNaN(num) && num > 0) {
      badge.textContent = formatearCLP(num);
    } else {
      badge.textContent = "";
    }
  }
  actualizarCalculoVuelto();
}

async function poblarMascotasPago(idCliente) {
  const selectMasc = document.getElementById("pago-mascota");
  if (!selectMasc) return;
  if (!idCliente) {
    selectMasc.innerHTML =
      '<option value="">Seleccione cliente primero...</option>';
    return;
  }
  selectMasc.innerHTML =
    '<option value="">Cargando mascotas del cliente...</option>';
  try {
    const res = await fetch(
      `backend/recepcion/mascotas.php?id_cliente=${idCliente}`,
      { credentials: "same-origin" },
    );
    const json = await res.json();
    if (json.success && json.data && json.data.length > 0) {
      selectMasc.innerHTML =
        '<option value="">Seleccione mascota...</option>' +
        json.data
          .map(
            (m) => `
                <option value="${m.id_mascota}">${escapeHTML(m.nombre)} (${escapeHTML(m.especie)}${m.raza ? " - " + escapeHTML(m.raza) : ""})</option>
            `,
          )
          .join("");
    } else {
      selectMasc.innerHTML =
        '<option value="">Sin mascotas registradas para este cliente</option>';
    }
  } catch (e) {
    console.error("Error al cargar mascotas para pago:", e);
    selectMasc.innerHTML = '<option value="">Error al cargar mascotas</option>';
  }
}

function actualizarMontoSugerido(idServicio) {
  const selectServ = document.getElementById("pago-servicio");
  const inputMonto = document.getElementById("pago-monto");
  if (selectServ && inputMonto) {
    const selectedOpt = selectServ.options[selectServ.selectedIndex];
    const precio = selectedOpt ? selectedOpt.getAttribute("data-precio") : null;
    if (precio) {
      inputMonto.value = precio;
      actualizarPreviewMontoCLP(precio);
    }
  }
}

async function ejecutarRegistrarPago(event) {
  if (event) event.preventDefault();
  if (isRegistrandoPago) return;

  const feedbackEl = document.getElementById("pago-modal-feedback");
  const btnSubmit = document.getElementById("btn-submit-pago");

  const idCitaVal = document.getElementById("pago-cita")?.value;
  const idCitaNum =
    idCitaVal && parseInt(idCitaVal, 10) > 0 ? parseInt(idCitaVal, 10) : null;

  const idCliente = document.getElementById("pago-cliente")?.value;
  const idMascota = document.getElementById("pago-mascota")?.value;
  const idServicio = document.getElementById("pago-servicio")?.value;
  const monto = document.getElementById("pago-monto")?.value;
  const metodo = document.getElementById("pago-metodo")?.value;
  const nroComprobante =
    document.getElementById("pago-nro-comprobante")?.value?.trim() || "";
  const obs = document.getElementById("pago-obs")?.value?.trim() || "";

  const mostrarErrorFormulario = (msg) => {
    if (feedbackEl) {
      feedbackEl.style.display = "block";
      feedbackEl.style.background = "var(--color-vermilion-soft)";
      feedbackEl.style.color = "var(--color-vermilion)";
      feedbackEl.style.border = "1px solid rgba(198, 60, 50, 0.3)";
      feedbackEl.textContent = msg;
    }
  };

  // Validaciones estrictas en cliente
  if (!idCliente) {
    mostrarErrorFormulario("Debe seleccionar un cliente/tutor responsable.");
    return;
  }

  if (!idMascota) {
    mostrarErrorFormulario(
      "Debe seleccionar la mascota asociada a la atención.",
    );
    return;
  }

  if (!idServicio) {
    mostrarErrorFormulario(
      "Debe seleccionar el servicio o prestación clínica.",
    );
    return;
  }

  const montoNum = parseInt(monto, 10);
  if (isNaN(montoNum) || montoNum <= 0) {
    mostrarErrorFormulario(
      "El monto a cobrar debe ser un valor numérico superior a cero.",
    );
    return;
  }

  if (!metodo || !["Tarjeta", "Efectivo", "Transferencia"].includes(metodo)) {
    mostrarErrorFormulario("Seleccione un método de pago válido.");
    return;
  }

  let montoRecibidoNum = null;
  if (metodo === "Efectivo") {
    const rawRecibido =
      document.getElementById("pago-monto-recibido")?.value?.trim() || "";
    const recibidoParsed = parseInt(rawRecibido, 10);

    if (rawRecibido === "" || isNaN(recibidoParsed) || recibidoParsed <= 0) {
      mostrarErrorFormulario(
        "Debe ingresar el monto de efectivo recibido para validar el cobro y calcular el vuelto.",
      );
      return;
    }

    if (recibidoParsed < montoNum) {
      const falta = montoNum - recibidoParsed;
      mostrarErrorFormulario(
        `El monto recibido en efectivo (${formatearCLP(recibidoParsed)}) es inferior al importe a cobrar (${formatearCLP(montoNum)}). Falta por cubrir: ${formatearCLP(falta)}. Para registrar un abono parcial, establezca el campo 'Monto a cobrar' en ${formatearCLP(recibidoParsed)}.`,
      );
      return;
    }

    montoRecibidoNum = recibidoParsed;
  }

  // Activar bandera y estado de envío
  isRegistrandoPago = true;
  if (feedbackEl) feedbackEl.style.display = "none";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.setAttribute("aria-busy", "true");
    btnSubmit.innerHTML = `<span style="display:inline-block;width:12px;height:12px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:rotate 0.8s linear infinite;margin-right:6px"></span> Procesando pago...`;
  }

  try {
    const payload = {
      id_cliente: parseInt(idCliente, 10),
      id_mascota: parseInt(idMascota, 10),
      id_servicio: parseInt(idServicio, 10),
      monto: montoNum,
      metodo_pago: metodo,
      nro_comprobante: nroComprobante,
      observaciones: obs,
      estado: "Pagado",
    };
    if (idCitaNum) {
      payload.id_cita = idCitaNum;
    }
    if (montoRecibidoNum !== null) {
      payload.monto_recibido = montoRecibidoNum;
    }

    const res = await fetch("backend/recepcion/pagos.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => ({}));

    if (res.ok && json.success) {
      cerrarModal();
      const citaTexto =
        json.data && json.data.id_cita
          ? ` asociada a Cita #${json.data.id_cita}`
          : "";
      const vueltoTexto =
        json.data && json.data.vuelto > 0
          ? ` (Vuelto entregado: ${formatearCLP(json.data.vuelto)})`
          : "";
      mostrarRespuestaModal(
        "Pago Registrado Exitosamente",
        `El comprobante Folio #00${json.data.id_pago} por ${formatearCLP(json.data.monto)} (${json.data.metodo_pago})${citaTexto}${vueltoTexto} ha sido registrado en el Libro de Caja.`,
      );
      cargarPagos(true);
      cargarDashboard();
    } else {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.removeAttribute("aria-busy");
        btnSubmit.textContent = "Registrar pago";
      }
      mostrarErrorFormulario(
        json.message ||
          `No se pudo guardar el pago (HTTP ${res.status}). Revise los datos ingresados.`,
      );
    }
  } catch (e) {
    console.error("Error de conexión al registrar pago:", e);
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.removeAttribute("aria-busy");
      btnSubmit.textContent = "Registrar pago";
    }
    mostrarErrorFormulario(
      "Error de conexión con el servidor. Verifique su red e intente nuevamente.",
    );
  } finally {
    isRegistrandoPago = false;
  }
}

async function confirmarAnularPago(idPago) {
  if (isAnulandoPago) return;
  const numId = parseInt(idPago, 10);
  if (!numId || numId <= 0) return;

  const confirmar = window.confirm(
    `¿Confirma la anulación del comprobante Folio #00${numId}? Esta acción registrará la anulación del cobro en el Libro de Caja sin eliminar el registro histórico.`,
  );
  if (!confirmar) return;

  const btnAnular = document.getElementById("btn-anular-pago-modal");
  if (btnAnular) {
    btnAnular.disabled = true;
    btnAnular.textContent = "Anulando...";
  }

  isAnulandoPago = true;
  try {
    const res = await fetch("backend/recepcion/pagos.php", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id_pago: numId }),
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => ({}));

    if (res.status === 200 && json.success) {
      cerrarModal();
      mostrarRespuestaModal(
        "Comprobante Anulado",
        `El comprobante Folio #00${numId} ha sido anulado correctamente en el Libro de Caja.`,
      );
      cargarPagos(true);
      cargarDashboard();
    } else if (res.status === 400) {
      mostrarRespuestaModal(
        "Operación no permitida",
        json.message ||
          "El comprobante ya se encuentra anulado o la solicitud es inválida.",
        true,
      );
      if (btnAnular) {
        btnAnular.disabled = true;
        btnAnular.textContent = "Comprobante Anulado";
      }
    } else if (res.status === 401 || res.status === 403) {
      mostrarRespuestaModal(
        "Acceso no autorizado",
        "Su sesión ha expirado o no cuenta con permisos para anular comprobantes.",
        true,
      );
      if (btnAnular) {
        btnAnular.disabled = false;
        btnAnular.textContent = "Anular comprobante";
      }
    } else if (res.status === 404) {
      mostrarRespuestaModal(
        "Comprobante no encontrado",
        json.message || "El comprobante no existe en el sistema.",
        true,
      );
      cerrarModal();
      cargarPagos(true);
    } else if (res.status === 409) {
      mostrarRespuestaModal(
        "Conflicto de concurrencia",
        json.message ||
          "El comprobante fue modificado simultáneamente por otra operación.",
        true,
      );
      abrirModalDetallePago(numId);
    } else {
      mostrarRespuestaModal(
        "Error al anular",
        json.message ||
          `No fue posible anular el comprobante (HTTP ${res.status}).`,
        true,
      );
      if (btnAnular) {
        btnAnular.disabled = false;
        btnAnular.textContent = "Anular comprobante";
      }
    }
  } catch (e) {
    console.error("Error al anular pago:", e);
    mostrarRespuestaModal(
      "Error de conexión",
      "No fue posible comunicarse con el servidor para anular el comprobante.",
      true,
    );
    if (btnAnular) {
      btnAnular.disabled = false;
      btnAnular.textContent = "Anular comprobante";
    }
  } finally {
    isAnulandoPago = false;
  }
}

// ── AUD-15: Procesamiento de Pagos Pendientes en Caja ─────────────────────────
let isProcesandoCobro = false;

function actualizarMetodoCobroCampos(metodo, montoTotal) {
  const labelComp = document.getElementById("cobro-nro-comp-label");
  const inputComp = document.getElementById("cobro-nro-comprobante");
  const calcContainer = document.getElementById("cobro-calculadora-vuelto-container");

  if (metodo === "Efectivo") {
    if (labelComp) labelComp.textContent = "N° RECIBO / FOLIO CAJA (OPCIONAL)";
    if (inputComp) inputComp.placeholder = "Ej: REC-0092";
    if (calcContainer) calcContainer.style.display = "block";
    actualizarCalculoVueltoCobro(montoTotal);
  } else if (metodo === "Transferencia") {
    if (labelComp) labelComp.textContent = "N° OPERACIÓN / TRANSFERENCIA (OPCIONAL)";
    if (inputComp) inputComp.placeholder = "Ej: TRANSF-884920";
    if (calcContainer) calcContainer.style.display = "none";
  } else {
    if (labelComp) labelComp.textContent = "N° VOUCHER / AUTORIZACIÓN POS (OPCIONAL)";
    if (inputComp) inputComp.placeholder = "Ej: V-10492";
    if (calcContainer) calcContainer.style.display = "none";
  }
}

function actualizarCalculoVueltoCobro(montoTotal) {
  const inputRecibido = document.getElementById("cobro-monto-recibido");
  const labelVuelto = document.getElementById("cobro-vuelto-label");
  const valVuelto = document.getElementById("cobro-vuelto-val");

  if (!inputRecibido || !labelVuelto || !valVuelto) return;

  const recibidoVal = parseInt(inputRecibido.value, 10);
  const montoVal = parseInt(montoTotal, 10);

  if (isNaN(recibidoVal) || inputRecibido.value.trim() === "") {
    labelVuelto.textContent = "Cálculo de vuelto";
    labelVuelto.style.color = "var(--color-sumi-light, #5b4638)";
    valVuelto.textContent = "-";
    valVuelto.style.color = "var(--color-sumi-light, #5b4638)";
    return;
  }

  if (recibidoVal < montoVal) {
    const falta = montoVal - recibidoVal;
    labelVuelto.textContent = "FALTA POR CUBRIR";
    labelVuelto.style.color = "var(--color-vermilion)";
    valVuelto.textContent = formatearCLP(falta);
    valVuelto.style.color = "var(--color-vermilion)";
  } else if (recibidoVal === montoVal) {
    labelVuelto.textContent = "PAGO EXACTO";
    labelVuelto.style.color = "var(--color-koke, #2e6f40)";
    valVuelto.textContent = "$0 (Sin vuelto)";
    valVuelto.style.color = "var(--color-koke, #2e6f40)";
  } else {
    const vuelto = recibidoVal - montoVal;
    labelVuelto.textContent = "VUELTO A ENTREGAR";
    labelVuelto.style.color = "var(--color-koke, #2e6f40)";
    valVuelto.textContent = formatearCLP(vuelto);
    valVuelto.style.color = "var(--color-koke, #2e6f40)";
  }
}

async function abrirModalProcesarPago(idPago) {
  if (isProcesandoCobro) return;
  const numId = parseInt(idPago, 10);
  if (!numId || numId <= 0) return;

  try {
    const res = await fetch(`backend/recepcion/pagos.php?id=${numId}`, {
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => ({}));

    if (!res.ok || !json.success || !json.data) {
      mostrarRespuestaModal(
        "Cobro no disponible",
        json.message || "No se encontró el detalle del pago pendiente solicitado.",
        true
      );
      cargarPagos(true);
      return;
    }

    const p = json.data;
    if (p.estado !== "Pendiente") {
      mostrarRespuestaModal(
        "Cobro ya procesado",
        `Este cobro ya no se encuentra pendiente. Estado actual: ${p.estado}.`,
        true
      );
      cargarPagos(true);
      return;
    }

    const bodyHtml = `
      <form id="form-procesar-cobro" onsubmit="ejecutarProcesarPago(event, ${p.id_pago}, ${p.monto})">
        <div style="background:var(--color-washi-mid, #f4efe6); border:1px solid rgba(178,138,74,0.3); border-radius:var(--radius-sm, 6px); padding:14px 18px; margin-bottom:18px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <span style="font-size:11px; font-weight:800; letter-spacing:1px; color:var(--color-gold, #b28a4a); text-transform:uppercase;">Cobro Pendiente en Ventanilla</span>
            <span class="badge badge-pending">Pendiente</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:baseline;">
            <div>
              <h3 style="margin:0; font-size:26px; font-weight:800; color:var(--color-sumi, #26364a);">${formatearCLP(p.monto)}</h3>
              <small style="color:var(--color-muted); font-size:12px;">Comprobante Folio: #00${p.id_pago}</small>
            </div>
            <div style="text-align:right;">
              <span style="font-size:14px; font-weight:700; color:var(--color-sumi, #26364a); display:block;">${escapeHTML(p.nombre_servicio)}</span>
              <small style="color:var(--color-muted); font-size:12px;">${p.id_cita ? `Cita Médica #${p.id_cita}` : "Atención Directa"}</small>
            </div>
          </div>
          <hr style="border:none; border-top:1px dashed rgba(178,138,74,0.3); margin:12px 0;">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:13px;">
            <div><span style="color:var(--color-muted);">Tutor / Cliente:</span> <strong style="color:var(--color-sumi);">${escapeHTML(p.nombre_cliente)}</strong></div>
            <div><span style="color:var(--color-muted);">Paciente / Mascota:</span> <strong style="color:var(--color-sumi);">${escapeHTML(p.nombre_mascota)}</strong></div>
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group full-width">
            <label for="cobro-metodo">Método de pago recibido *</label>
            <select id="cobro-metodo" class="form-control" required onchange="actualizarMetodoCobroCampos(this.value, ${p.monto})">
              <option value="Tarjeta" selected>Tarjeta de débito / crédito (POS)</option>
              <option value="Efectivo">Efectivo</option>
              <option value="Transferencia">Transferencia bancaria</option>
            </select>
          </div>

          <div class="form-group full-width">
            <label id="cobro-nro-comp-label" for="cobro-nro-comprobante">N° VOUCHER / AUTORIZACIÓN POS (OPCIONAL)</label>
            <input type="text" id="cobro-nro-comprobante" class="form-control" placeholder="Ej: V-10492" maxlength="60">
          </div>

          <div id="cobro-calculadora-vuelto-container" class="form-group full-width" style="display:none; background:var(--color-washi-mid, #f4efe6); border:1px solid rgba(178,138,74,0.3); border-radius:var(--radius-sm, 6px); padding:12px 14px;">
            <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
              <div style="flex:1; min-width:180px;">
                <label for="cobro-monto-recibido" style="font-size:12px; font-weight:700; color:var(--color-sumi, #26364a); margin-bottom:4px; display:block;">Monto recibido en efectivo ($)</label>
                <input type="number" id="cobro-monto-recibido" class="form-control" placeholder="Ej: ${parseInt(p.monto, 10)}" min="0" oninput="actualizarCalculoVueltoCobro(${p.monto})">
              </div>
              <div style="flex:1; min-width:180px; text-align:right;">
                <span id="cobro-vuelto-label" style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; color:var(--color-sumi-light, #5b4638); display:block;">Cálculo de vuelto</span>
                <span id="cobro-vuelto-val" style="font-size:18px; font-weight:800; color:var(--color-sumi-light, #5b4638); display:block; margin-top:2px;">-</span>
              </div>
            </div>
          </div>

          <div class="form-group full-width">
            <label for="cobro-obs">Observaciones adicionales (Opcional)</label>
            <textarea id="cobro-obs" class="form-control" rows="2" placeholder="Notas de caja o comprobante..." maxlength="255"></textarea>
          </div>
        </div>

        <div id="cobro-modal-feedback" style="display:none; margin-top:14px; padding:12px 16px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>
      </form>
    `;

    const footerHtml = `
      <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
      <button type="submit" id="btn-submit-cobro" form="form-procesar-cobro" class="btn btn-primary">
        Confirmar Cobro
      </button>
    `;

    abrirModal("Procesar Cobro en Caja", bodyHtml, footerHtml);
  } catch (e) {
    console.error("Error al abrir modal de procesar cobro:", e);
    mostrarRespuestaModal("Error", "No se pudo abrir el formulario de cobro.", true);
  }
}

async function ejecutarProcesarPago(event, idPago, montoTotal) {
  if (event) event.preventDefault();
  if (isProcesandoCobro) return;

  const feedbackEl = document.getElementById("cobro-modal-feedback");
  const btnSubmit = document.getElementById("btn-submit-cobro");

  const mostrarErrorCobro = (msg) => {
    if (feedbackEl) {
      feedbackEl.style.display = "block";
      feedbackEl.style.background = "var(--color-vermilion-soft, rgba(198,60,50,0.1))";
      feedbackEl.style.color = "var(--color-vermilion, #c63c32)";
      feedbackEl.style.border = "1px solid rgba(198, 60, 50, 0.3)";
      feedbackEl.textContent = msg;
    }
  };

  const metodo = document.getElementById("cobro-metodo")?.value;
  const nroComprobante = document.getElementById("cobro-nro-comprobante")?.value?.trim() || "";
  const obs = document.getElementById("cobro-obs")?.value?.trim() || "";

  if (!metodo || !["Tarjeta", "Efectivo", "Transferencia"].includes(metodo)) {
    mostrarErrorCobro("Seleccione un método de pago válido.");
    return;
  }

  let montoRecibidoNum = null;
  if (metodo === "Efectivo") {
    const rawRecibido = document.getElementById("cobro-monto-recibido")?.value?.trim() || "";
    const recibidoParsed = parseInt(rawRecibido, 10);
    const montoNum = parseInt(montoTotal, 10);

    if (rawRecibido === "" || isNaN(recibidoParsed) || recibidoParsed <= 0) {
      mostrarErrorCobro("Debe ingresar el monto de efectivo recibido.");
      return;
    }

    if (recibidoParsed < montoNum) {
      const falta = montoNum - recibidoParsed;
      mostrarErrorCobro(`El monto en efectivo recibido (${formatearCLP(recibidoParsed)}) es inferior al importe total (${formatearCLP(montoNum)}). Falta: ${formatearCLP(falta)}.`);
      return;
    }
    montoRecibidoNum = recibidoParsed;
  }

  isProcesandoCobro = true;
  if (feedbackEl) feedbackEl.style.display = "none";
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.setAttribute("aria-busy", "true");
    btnSubmit.innerHTML = `<span style="display:inline-block;width:12px;height:12px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:rotate 0.8s linear infinite;margin-right:6px"></span> Confirmando...`;
  }

  try {
    const payload = {
      id_pago: parseInt(idPago, 10),
      metodo_pago: metodo,
      nro_comprobante: nroComprobante,
      observaciones: obs,
    };
    if (montoRecibidoNum !== null) {
      payload.monto_recibido = montoRecibidoNum;
    }

    const res = await fetch("backend/recepcion/pagos.php", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => ({}));

    if (res.ok && json.success) {
      cerrarModal();
      const vueltoTexto = json.data && json.data.vuelto > 0 ? ` (Vuelto entregado: ${formatearCLP(json.data.vuelto)})` : "";
      mostrarRespuestaModal(
        "Cobro Confirmado con Éxito",
        `El comprobante Folio #00${idPago} por ${formatearCLP(montoTotal)} (${metodo})${vueltoTexto} ha sido marcado como Pagado en el Libro de Caja.`
      );
      cargarPagos(true);
      cargarDashboard();
    } else {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.removeAttribute("aria-busy");
        btnSubmit.textContent = "Confirmar Cobro";
      }
      mostrarErrorCobro(json.message || `No se pudo procesar el cobro (HTTP ${res.status}). Intente nuevamente.`);
    }
  } catch (e) {
    console.error("Error al procesar cobro pendiente:", e);
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.removeAttribute("aria-busy");
      btnSubmit.textContent = "Confirmar Cobro";
    }
    mostrarErrorCobro("Error de conexión al procesar el cobro. Verifique su red e intente nuevamente.");
  } finally {
    isProcesandoCobro = false;
  }
}

let pagoDetalleActivo = null;

function imprimirComprobanteActual() {
  if (!pagoDetalleActivo) return;
  const p = pagoDetalleActivo;
  const container = document.getElementById("comprobante-print-container");
  if (!container) return;

  document.body.classList.add("imprimiendo-comprobante");

  const cleanupComprobante = () => {
    document.body.classList.remove("imprimiendo-comprobante");
  };
  window.addEventListener("afterprint", cleanupComprobante, { once: true });
  setTimeout(cleanupComprobante, 2000);

  const anio = p.fecha_pago ? p.fecha_pago.substring(0, 4) : "2026";
  const folioPadded = String(p.id_pago).padStart(4, "0");
  const comprobanteInterno =
    p.comprobante_interno || `PL-${anio}-${folioPadded}`;
  const tieneCompExterno = Boolean(
    p.nro_comprobante && p.nro_comprobante.trim() !== "",
  );
  const etiquetaComp = tieneCompExterno
    ? "N° Comprobante / Boleta"
    : "Comprobante Interno";
  const valorComp = tieneCompExterno
    ? p.nro_comprobante.trim()
    : comprobanteInterno;
  const obsMostrar =
    p.observaciones_limpias ||
    (p.observaciones && !p.observaciones.startsWith("[Comprobante:")
      ? p.observaciones
      : "Sin observaciones adicionales");
  const estadoClass =
    p.estado === "Pagado"
      ? "status-paid"
      : p.estado === "Pendiente"
        ? "status-pending"
        : "status-cancelled";

  container.innerHTML = `
        <div class="comprobante-print-document">
            <div class="cp-header">
                <div class="cp-brand">
                    <div class="cp-seal">
                        <img src="assets/images/logo/logo-petland-seal.png" alt="Pet Land" />
                    </div>
                    <div class="cp-brand-text">
                        <h1 class="cp-clinic-name">PET <span>LAND</span></h1>
                        <span class="cp-clinic-sub">CLÍNICA VETERINARIA &amp; HOSPITAL</span>
                        <span class="cp-clinic-meta">Atención Integral · Providencia, Santiago · Tel: +56 9 8765 4321 · www.petland.cl</span>
                    </div>
                </div>
                <div class="cp-folio-box">
                    <span class="cp-doc-kicker">COMPROBANTE DE CAJA</span>
                    <span class="cp-folio-num">Folio #${folioPadded}</span>
                    <span class="cp-emit-date">Fecha: ${formatearFechaChile(p.fecha_pago)}</span>
                </div>
            </div>

            <div class="cp-divider"></div>

            <div class="cp-summary-bar">
                <div class="cp-amount-box">
                    <span class="cp-amount-label">TOTAL COBRADO</span>
                    <span class="cp-amount-val">${formatearCLP(p.monto)}</span>
                </div>
                <div class="cp-status-box">
                    <span class="cp-status-badge ${estadoClass}">${(p.estado || "Pagado").toUpperCase()}</span>
                    <span class="cp-method-label">Método: <strong>${escapeHTML(p.metodo_pago)}</strong></span>
                </div>
            </div>

            <div class="cp-data-grid">
                <div class="cp-data-col">
                    <h3 class="cp-col-title">INFORMACIÓN CLÍNICA</h3>
                    <div class="cp-field">
                        <span class="cp-field-label">Cliente / Tutor:</span>
                        <span class="cp-field-value">${escapeHTML(p.nombre_cliente)}</span>
                    </div>
                    <div class="cp-field">
                        <span class="cp-field-label">Mascota / Paciente:</span>
                        <span class="cp-field-value">${escapeHTML(p.nombre_mascota)}${p.especie ? ` (${escapeHTML(p.especie)})` : ""}</span>
                    </div>
                    <div class="cp-field">
                        <span class="cp-field-label">Prestación Clínica:</span>
                        <span class="cp-field-value">${escapeHTML(p.nombre_servicio)}</span>
                    </div>
                    <div class="cp-field">
                        <span class="cp-field-label">Atención Asociada:</span>
                        <span class="cp-field-value">${p.id_cita ? `Cita Médica #${p.id_cita}` : "Atención Directa en Caja"}</span>
                    </div>
                </div>

                <div class="cp-data-col">
                    <h3 class="cp-col-title">DETALLES DE CAJA</h3>
                    <div class="cp-field">
                        <span class="cp-field-label">${etiquetaComp}:</span>
                        <span class="cp-field-value cp-highlight">${escapeHTML(valorComp)}</span>
                    </div>
                    <div class="cp-field">
                        <span class="cp-field-label">Folio Interno:</span>
                        <span class="cp-field-value">#00${p.id_pago}</span>
                    </div>
                    <div class="cp-field">
                        <span class="cp-field-label">Fecha de Pago:</span>
                        <span class="cp-field-value">${formatearFechaChile(p.fecha_pago)}</span>
                    </div>
                    <div class="cp-field">
                        <span class="cp-field-label">Registrado Por:</span>
                        <span class="cp-field-value">${escapeHTML(p.registrado_por || p.nombre_usuario_registro || "Recepción")}</span>
                    </div>
                </div>
            </div>

            <div class="cp-obs-section">
                <span class="cp-field-label">OBSERVACIONES CLÍNICAS / FINANCIERAS:</span>
                <p class="cp-obs-text">${escapeHTML(obsMostrar)}</p>
            </div>

            <div class="cp-footer">
                <div class="cp-footer-left">
                    <p>Documento oficial emitido por el Sistema de Gestión Clínica Pet Land.</p>
                    <p class="cp-footer-sub">Comprobante de recaudación administrativa · No reemplaza boleta electrónica SII</p>
                </div>
                <div class="cp-footer-seal">
                    <div class="cp-hanko-box">
                        <span>PET LAND</span>
                        <small>RECEPCIÓN</small>
                    </div>
                </div>
            </div>
        </div>
    `;

  setTimeout(() => {
    window.print();
  }, 50);
}

async function abrirModalDetallePago(idPago) {
  try {
    const res = await fetch(`backend/recepcion/pagos.php?id=${idPago}`, {
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => ({}));

    if (!res.ok || !json.success || !json.data) {
      mostrarRespuestaModal(
        "Comprobante no encontrado",
        json.message || "No se encontró el detalle del pago solicitado.",
        true,
      );
      return;
    }

    const p = json.data;
    pagoDetalleActivo = p;

    const anio = p.fecha_pago ? p.fecha_pago.substring(0, 4) : "2026";
    const folioPadded = String(p.id_pago).padStart(4, "0");
    const comprobanteInterno =
      p.comprobante_interno || `PL-${anio}-${folioPadded}`;

    const tieneCompExterno = Boolean(
      p.nro_comprobante && p.nro_comprobante.trim() !== "",
    );
    const etiquetaComp = tieneCompExterno
      ? "N° Comprobante / Boleta"
      : "Comprobante Interno";
    const valorComp = tieneCompExterno
      ? p.nro_comprobante.trim()
      : comprobanteInterno;
    const obsMostrar =
      p.observaciones_limpias ||
      (p.observaciones && !p.observaciones.startsWith("[Comprobante:")
        ? p.observaciones
        : "Sin observaciones adicionales");

    const bodyHtml = `
            <div style="display:flex;flex-direction:column;gap:18px">
                <div style="display:flex;align-items:center;justify-content:space-between;padding-bottom:14px;border-bottom:1px solid var(--color-suna-light);background:var(--color-washi-light);padding:14px 18px;border-radius:var(--radius-sm)">
                    <div>
                        <span style="font-size:11px;font-weight:800;letter-spacing:1px;color:var(--color-gold);text-transform:uppercase">Comprobante de Caja</span>
                        <h3 style="margin:2px 0 0 0;color:var(--color-sumi);font-family:var(--font-serif);font-size:24px;font-weight:700">${formatearCLP(p.monto)}</h3>
                        <span style="font-size:12px;color:var(--color-muted)">Folio Interno: #00${p.id_pago}</span>
                    </div>
                    <span class="badge ${p.estado === "Pagado" ? "badge-paid" : p.estado === "Pendiente" ? "badge-pending" : "badge-cancelled"}">${escapeHTML(p.estado)}</span>
                </div>
                <div class="form-grid" style="margin-bottom:0;row-gap:14px">
                    <div class="form-group"><label>Cliente / Tutor</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${escapeHTML(p.nombre_cliente)}</span></div>
                    <div class="form-group"><label>Mascota / Paciente</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${escapeHTML(p.nombre_mascota)}</span></div>
                    <div class="form-group"><label>Servicio Prestado</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${escapeHTML(p.nombre_servicio)}</span></div>
                    <div class="form-group"><label>Método de Pago</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${escapeHTML(p.metodo_pago)}</span></div>
                    <div class="form-group"><label>Fecha y Hora</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${formatearFechaChile(p.fecha_pago)}</span></div>
                    <div class="form-group"><label>Cita / Atención</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${p.id_cita ? `Cita Médica #${p.id_cita}` : "Atención Directa en Caja"}</span></div>
                    <div class="form-group"><label>${etiquetaComp}</label><span style="font-size:14px;font-weight:700;color:var(--color-sumi);letter-spacing:0.5px">${escapeHTML(valorComp)}</span></div>
                    <div class="form-group"><label>Registrado Por</label><span style="font-size:14px;font-weight:600;color:var(--color-sumi)">${escapeHTML(p.registrado_por || p.nombre_usuario_registro || "Recepción")}</span></div>
                    <div class="form-group full-width"><label>Observaciones Clínicas / Financieras</label><span style="font-size:13px;color:var(--color-muted);line-height:1.4">${escapeHTML(obsMostrar)}</span></div>
                </div>
            </div>
        `;

    const botonAnularHtml =
      p.estado !== "Anulado"
        ? `
            <button type="button" class="btn btn-outline" id="btn-anular-pago-modal" onclick="confirmarAnularPago('${p.id_pago}')" style="color:var(--color-vermilion);border-color:var(--color-vermilion);margin-right:auto">
                Anular comprobante
            </button>
        `
        : `
            <span class="badge badge-cancelled" style="margin-right:auto;padding:6px 12px;font-size:12px">Comprobante Anulado</span>
        `;

    const botonCobrarHtml = p.estado === "Pendiente"
      ? `
          <button type="button" class="btn btn-primary" id="btn-cobrar-desde-detalle" onclick="cerrarModal(); abrirModalProcesarPago('${p.id_pago}')">
              Procesar cobro
          </button>
      `
      : "";

    const footerHtml = `
            ${botonAnularHtml}
            ${botonCobrarHtml}
            <button type="button" class="btn btn-outline" onclick="imprimirComprobanteActual()">Imprimir comprobante</button>
            <button type="button" class="btn btn-primary" onclick="cerrarModal()">Cerrar</button>
        `;

    abrirModal("Detalle de Comprobante de Pago", bodyHtml, footerHtml);
  } catch (e) {
    console.error("Error al abrir detalle de pago:", e);
    mostrarRespuestaModal(
      "Error",
      "No se pudo abrir el comprobante de pago.",
      true,
    );
  }
}

// ── 11. SECCIÓN 7: DISPONIBILIDAD DE HORARIOS ─────────────────────────────────
let dispAbortController = null;
let dispSeqCounter = 0;
let dispDebounceTimer = null;
let disponibilidadNecesitaRecarga = false;

function programarCargaDisponibilidad(delayMs = 150) {
  if (dispDebounceTimer) {
    clearTimeout(dispDebounceTimer);
  }
  dispDebounceTimer = setTimeout(() => {
    cargarDisponibilidad();
  }, delayMs);
}

function sincronizarDisponibilidadTrasCambioCita() {
  const secDisp = document.getElementById("seccion-disponibilidad");
  const estaEnDisponibilidad = secDisp && secDisp.classList.contains("active");
  if (estaEnDisponibilidad) {
    cargarDisponibilidad();
  } else {
    disponibilidadNecesitaRecarga = true;
  }
}

function navegarFechaDisponibilidad(deltaDias) {
  const inputFecha = document.getElementById("disp-fecha-input");
  if (!inputFecha) return;
  let baseDate = new Date();
  if (inputFecha.value) {
    const parts = inputFecha.value.split("-");
    if (parts.length === 3) {
      baseDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    }
  }
  baseDate.setDate(baseDate.getDate() + deltaDias);
  const yyyy = baseDate.getFullYear();
  const mm = String(baseDate.getMonth() + 1).padStart(2, "0");
  const dd = String(baseDate.getDate()).padStart(2, "0");
  inputFecha.value = `${yyyy}-${mm}-${dd}`;
  cargarDisponibilidad();
}

function irAHoyDisponibilidad() {
  const inputFecha = document.getElementById("disp-fecha-input");
  if (!inputFecha) return;
  const hoy = new Date();
  const yyyy = hoy.getFullYear();
  const mm = String(hoy.getMonth() + 1).padStart(2, "0");
  const dd = String(hoy.getDate()).padStart(2, "0");
  inputFecha.value = `${yyyy}-${mm}-${dd}`;
  cargarDisponibilidad();
}

function renderBloqueHorarioCard(b) {
  const estadoNorm = String(b.estado || "").trim().toLowerCase();

  let badgeClass = "badge-completed";
  let cardClass = "schedule-block disp-block-disponible";
  const esDisponible = estadoNorm === "disponible";
  const esOcupado = estadoNorm === "reservado" || estadoNorm === "ocupado";
  const esBloqueado = estadoNorm === "bloqueado";
  const esPendiente = estadoNorm === "pendiente";

  if (esOcupado) {
    badgeClass = "badge-cancelled";
    cardClass = "schedule-block disp-block-ocupado";
  } else if (esBloqueado) {
    badgeClass = "badge-bloqueado";
    cardClass = "schedule-block disp-block-bloqueado";
  } else if (esPendiente) {
    badgeClass = "badge-pending";
    cardClass = "schedule-block disp-block-pendiente";
  }

  const idProfEsc = escapeHTML(String(b.id_profesional || ""));
  const fechaEsc = escapeHTML(String(b.fecha || ""));
  const horaEsc = escapeHTML(String(b.hora || ""));
  const idCitaEsc = b.id_cita ? escapeHTML(String(b.id_cita)) : "";

  const clickHandler = esDisponible
    ? `seleccionarHorarioParaAgendar('${idProfEsc}', '${fechaEsc}', '${horaEsc}')`
    : idCitaEsc
      ? `abrirModalCita('${idCitaEsc}')`
      : "";

  const titleText = esDisponible
    ? `Hacer clic para agendar cita a las ${escapeHTML(b.hora_label || b.hora)}`
    : idCitaEsc
      ? `Hacer clic para ver detalle de la cita médica (#${idCitaEsc})`
      : "Horario no disponible para agendamiento";

  let bodyContent = "";
  if (esDisponible) {
    bodyContent = `
      <div class="schedule-block-desc">
        <span>Horario libre (${escapeHTML(String(b.duracion_minutos || 30))} min)</span>
      </div>
      <div class="schedule-block-action">
        <span class="disp-btn-action">+ Agendar</span>
      </div>
    `;
  } else if (esOcupado) {
    const mascota = b.cita?.nombre_mascota || "Paciente";
    const tutor = b.cita?.nombre_cliente || "Tutor";
    const servicio = b.cita?.nombre_servicio || "Atención médica";
    const tramo = (b.cita?.hora_inicio && b.cita?.hora_fin)
      ? `${b.cita.hora_inicio} – ${b.cita.hora_fin} hrs`
      : (b.detalle || "Consulta agendada");

    bodyContent = `
      <div class="schedule-block-cita-info">
        <div class="disp-cita-paciente">
          <strong>${escapeHTML(mascota)}</strong>
          <span class="disp-cita-tutor">(${escapeHTML(tutor)})</span>
        </div>
        <div class="disp-cita-srv">${escapeHTML(servicio)}</div>
        <div class="disp-cita-tramo">${escapeHTML(tramo)}</div>
      </div>
      ${idCitaEsc ? `
        <div class="schedule-block-action">
          <span class="disp-btn-action disp-btn-action-view">Ver cita #${idCitaEsc} &rarr;</span>
        </div>
      ` : ""}
    `;
  } else {
    bodyContent = `
      <div class="schedule-block-desc">
        <span>${escapeHTML(b.detalle || "Fuera del horario de atención")}</span>
      </div>
    `;
  }

  return `
    <div class="${cardClass}" data-vet="${idProfEsc}" data-fecha="${fechaEsc}" data-hora="${horaEsc}" onclick="${clickHandler}" title="${titleText}">
      <div class="schedule-block-header">
        <span class="schedule-block-time">${escapeHTML(b.hora_label || b.hora)}</span>
        <span class="badge ${badgeClass}">${escapeHTML(b.estado)}</span>
      </div>
      <div class="schedule-block-divider"></div>
      ${bodyContent}
    </div>
  `;
}

async function cargarDisponibilidad() {
  const currentSeq = ++dispSeqCounter;

  // Cancelar solicitud previa si aún está en vuelo
  if (dispAbortController) {
    dispAbortController.abort();
  }
  dispAbortController = new AbortController();
  const signal = dispAbortController.signal;

  const selectVet = document.getElementById("disp-vet-select");
  const inputFecha = document.getElementById("disp-fecha-input");
  const grid = document.getElementById("disp-grid-container");

  if (!grid) return;

  if (inputFecha && !inputFecha.value) {
    inputFecha.value = new Date().toISOString().split("T")[0];
  }

  const vetVal = selectVet ? selectVet.value : "all";
  const fechaVal = inputFecha ? inputFecha.value : "";

  // Estado de carga discreto: si ya hay tarjetas, no destruirlas sino atenuarlas
  const yaTieneTarjetas = grid.querySelectorAll(".schedule-block").length > 0;
  let loaderPill = document.getElementById("disp-discrete-loader");
  if (yaTieneTarjetas) {
    grid.classList.add("disp-loading-subtle");
    if (!loaderPill) {
      loaderPill = document.createElement("div");
      loaderPill.id = "disp-discrete-loader";
      loaderPill.className = "disp-discrete-loader-pill";
      loaderPill.innerHTML = '<span class="disp-spinner-mini"></span> Actualizando disponibilidad...';
      const wrapper = document.getElementById("disp-content-wrapper") || grid.parentNode;
      wrapper.insertBefore(loaderPill, wrapper.firstChild);
    }
    loaderPill.style.display = "inline-flex";
  } else {
    grid.innerHTML = `
      <div id="disp-loading-msg" style="grid-column:1/-1;text-align:center;padding:36px 16px;color:var(--color-muted);font-weight:500;background:var(--color-shiro);border:1px dashed var(--color-suna);border-radius:var(--radius-md)">
        <div class="recep-spinner" style="margin:0 auto 12px auto;"></div>
        Cargando disponibilidad de horarios...
      </div>
    `;
    if (loaderPill) loaderPill.style.display = "none";
  }

  let url = "backend/recepcion/disponibilidad.php?";
  const params = new URLSearchParams();
  if (vetVal && vetVal !== "all") params.append("id_profesional", vetVal);
  if (fechaVal) params.append("fecha", fechaVal);
  url += params.toString();

  try {
    const res = await fetch(url, {
      credentials: "same-origin",
      signal: signal,
    });

    if (currentSeq !== dispSeqCounter) return;

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        grid.innerHTML = `
          <div id="disp-auth-msg" style="grid-column:1/-1;text-align:center;padding:36px 16px;color:var(--color-vermilion);font-weight:500;background:var(--color-shiro);border:1px dashed var(--color-vermilion);border-radius:var(--radius-md)">
            Tu sesión ha expirado o no tienes permisos para consultar disponibilidad. <button type="button" class="btn btn-ghost btn-sm" onclick="window.location.reload()">Iniciar sesión</button>
          </div>
        `;
        return;
      }
      throw new Error(`HTTP ${res.status}`);
    }

    const json = await res.json();
    if (currentSeq !== dispSeqCounter) return;

    // Actualizar display legible de fecha y día
    const elDayName = document.getElementById("disp-day-name");
    const elDayDate = document.getElementById("disp-day-date");
    if (elDayName && elDayDate) {
      elDayName.textContent = json.dia || "";
      if (json.fecha) {
        const p = json.fecha.split("-");
        if (p.length === 3) {
          const meses = [
            "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
            "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
          ];
          const mesNombre = meses[parseInt(p[1], 10) - 1] || "";
          elDayDate.textContent = `${parseInt(p[2], 10)} de ${mesNombre}, ${p[0]}`;
        }
      }
    }

    // Poblar select de veterinarios si no tiene opciones
    if (selectVet && selectVet.options.length <= 1 && json.profesionales) {
      selectVet.innerHTML =
        '<option value="all">Todos los veterinarios</option>' +
        json.profesionales
          .map(
            (p) => `
              <option value="${escapeHTML(String(p.id_profesional))}">${escapeHTML(p.nombre_veterinario)} (${escapeHTML(p.especialidad)})</option>
            `,
          )
          .join("");
      if (vetVal) selectVet.value = vetVal;
    }

    if (!json.success || !json.data || json.data.length === 0) {
      grid.innerHTML = `
        <div id="disp-empty-msg" style="grid-column:1/-1;text-align:center;padding:36px 16px;color:var(--color-muted);font-weight:500;background:var(--color-shiro);border:1px dashed var(--color-suna);border-radius:var(--radius-md)">
          No hay horarios configurados o disponibles con los filtros seleccionados.
        </div>
      `;
      return;
    }

    // Helper Opción A: Excluir bloques que estén fuera del horario de atención del profesional
    const esBloqueEnTurno = (b) => {
      const detalleNorm = String(b.detalle || "").trim().toLowerCase();
      const estadoNorm = String(b.estado || "").trim().toLowerCase();
      return !(estadoNorm === "bloqueado" && detalleNorm.includes("fuera del horario"));
    };

    const sinTurnoHtml = `
      <div class="disp-prof-sin-atencion">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <span>Sin atención este día</span>
      </div>
    `;

    // Agrupación por Profesional (vista organizada y estable)
    if (vetVal === "all") {
      const profsMap = new Map();
      json.data.forEach((b) => {
        const pId = Number(b.id_profesional);
        if (!profsMap.has(pId)) {
          profsMap.set(pId, {
            id_profesional: pId,
            nombre_veterinario: b.nombre_veterinario || "Veterinario",
            especialidad: b.especialidad || "Medicina Veterinaria",
            bloques: []
          });
        }
        profsMap.get(pId).bloques.push(b);
      });

      // Limpiar cualquier mensaje no-sección previo
      Array.from(grid.children).forEach((ch) => {
        if (!ch.classList.contains("disp-prof-section")) {
          ch.remove();
        }
      });

      // Eliminar secciones de profesionales que ya no están en profsMap
      grid.querySelectorAll(".disp-prof-section").forEach((sec) => {
        const secId = Number(sec.getAttribute("data-prof-id"));
        if (!profsMap.has(secId)) {
          sec.remove();
        }
      });

      profsMap.forEach((prof) => {
        // Opción A: Solo bloques dentro del turno laboral del profesional
        const bloques = prof.bloques.filter(esBloqueEnTurno).sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
        const totalLibres = bloques.filter((b) => String(b.estado).toLowerCase() === "disponible").length;
        const totalOcupados = bloques.filter((b) => ["reservado", "ocupado"].includes(String(b.estado).toLowerCase())).length;
        const iniciales = prof.nombre_veterinario
          .replace(/^Dr\(a\)\.\s*/i, "")
          .trim()
          .substring(0, 2)
          .toUpperCase();

        const statsBadge = (totalLibres === 0 && totalOcupados === 0)
          ? '<span class="disp-stat-badge disp-stat-descanso">Sin atención este día</span>'
          : `
            <span class="disp-stat-badge disp-stat-libres" title="Bloques disponibles">${totalLibres} libres</span>
            <span class="disp-stat-badge disp-stat-ocupados" title="Citas reservadas">${totalOcupados} ocupados</span>
          `;

        let sec = grid.querySelector(`.disp-prof-section[data-prof-id="${prof.id_profesional}"]`);
        if (sec) {
          // Mantener estable el contenedor y el encabezado: solo actualizar estadísticas y tarjetas
          const statsEl = sec.querySelector(".disp-prof-stats");
          if (statsEl) statsEl.innerHTML = statsBadge;

          const cardsGrid = sec.querySelector(".disp-prof-grid");
          if (cardsGrid) {
            if (bloques.length > 0) {
              cardsGrid.innerHTML = bloques.map(renderBloqueHorarioCard).join("");
            } else {
              cardsGrid.innerHTML = sinTurnoHtml;
            }
          }
        } else {
          // Crear nueva sección si no existía previamente
          const gridContent = bloques.length > 0
            ? bloques.map(renderBloqueHorarioCard).join("")
            : sinTurnoHtml;

          sec = document.createElement("div");
          sec.className = "disp-prof-section";
          sec.setAttribute("data-prof-id", String(prof.id_profesional));
          sec.innerHTML = `
            <div class="disp-prof-header">
              <div class="disp-prof-info">
                <div class="disp-prof-avatar-circle" aria-hidden="true">${escapeHTML(iniciales)}</div>
                <div>
                  <h3 class="disp-prof-name">${escapeHTML(prof.nombre_veterinario)}</h3>
                  <span class="disp-prof-spec">${escapeHTML(prof.especialidad)}</span>
                </div>
              </div>
              <div class="disp-prof-stats">
                ${statsBadge}
              </div>
            </div>
            <div class="schedule-grid disp-prof-grid">
              ${gridContent}
            </div>
          `;
          grid.appendChild(sec);
        }
      });
    } else {
      // Un solo profesional seleccionado
      const profId = Number(vetVal) || Number(json.data[0]?.id_profesional) || 0;
      const profNombre = json.data[0]?.nombre_veterinario || "Veterinario";
      const profEsp = json.data[0]?.especialidad || "Medicina Veterinaria";

      // Opción A: Solo bloques dentro del turno laboral del profesional
      const bloques = json.data.filter(esBloqueEnTurno).sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
      const totalLibres = bloques.filter((b) => String(b.estado).toLowerCase() === "disponible").length;
      const totalOcupados = bloques.filter((b) => ["reservado", "ocupado"].includes(String(b.estado).toLowerCase())).length;
      const iniciales = profNombre
        .replace(/^Dr\(a\)\.\s*/i, "")
        .trim()
        .substring(0, 2)
        .toUpperCase();

      const statsBadge = (totalLibres === 0 && totalOcupados === 0)
        ? '<span class="disp-stat-badge disp-stat-descanso">Sin atención este día</span>'
        : `
          <span class="disp-stat-badge disp-stat-libres" title="Bloques disponibles">${totalLibres} libres</span>
          <span class="disp-stat-badge disp-stat-ocupados" title="Citas reservadas">${totalOcupados} ocupados</span>
        `;

      // Limpiar cualquier mensaje no-sección previo
      Array.from(grid.children).forEach((ch) => {
        if (!ch.classList.contains("disp-prof-section")) {
          ch.remove();
        }
      });

      // Eliminar secciones de otros profesionales si existieran
      grid.querySelectorAll(".disp-prof-section").forEach((sec) => {
        const secId = Number(sec.getAttribute("data-prof-id"));
        if (secId !== profId) {
          sec.remove();
        }
      });

      let sec = grid.querySelector(`.disp-prof-section[data-prof-id="${profId}"]`);
      if (sec) {
        // Mantener estable el contenedor y el encabezado: solo actualizar estadísticas y tarjetas
        const statsEl = sec.querySelector(".disp-prof-stats");
        if (statsEl) statsEl.innerHTML = statsBadge;

        const cardsGrid = sec.querySelector(".disp-prof-grid");
        if (cardsGrid) {
          if (bloques.length > 0) {
            cardsGrid.innerHTML = bloques.map(renderBloqueHorarioCard).join("");
          } else {
            cardsGrid.innerHTML = sinTurnoHtml;
          }
        }
      } else {
        const gridContent = bloques.length > 0
          ? bloques.map(renderBloqueHorarioCard).join("")
          : sinTurnoHtml;

        sec = document.createElement("div");
        sec.className = "disp-prof-section";
        sec.setAttribute("data-prof-id", String(profId));
        sec.innerHTML = `
          <div class="disp-prof-header">
            <div class="disp-prof-info">
              <div class="disp-prof-avatar-circle" aria-hidden="true">${escapeHTML(iniciales)}</div>
              <div>
                <h3 class="disp-prof-name">${escapeHTML(profNombre)}</h3>
                <span class="disp-prof-spec">${escapeHTML(profEsp)}</span>
              </div>
            </div>
            <div class="disp-prof-stats">
              ${statsBadge}
            </div>
          </div>
          <div class="schedule-grid disp-prof-grid">
            ${gridContent}
          </div>
        `;
        grid.appendChild(sec);
      }
    }
  } catch (e) {
    if (e.name === "AbortError") {
      // Cancelación intencional por solicitud superpuesta más reciente: no emitir alertas
      return;
    }
    if (currentSeq !== dispSeqCounter) return;
    console.error("Error al cargar disponibilidad:", e);
    grid.innerHTML = `
      <div id="disp-error-msg" style="grid-column:1/-1;text-align:center;padding:36px 16px;color:var(--color-vermilion);font-weight:500;background:var(--color-shiro);border:1px dashed var(--color-vermilion);border-radius:var(--radius-md)">
        No fue posible cargar la disponibilidad de horarios. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarDisponibilidad()">Reintentar</button>
      </div>
    `;
  } finally {
    if (currentSeq === dispSeqCounter) {
      grid.classList.remove("disp-loading-subtle");
      const loader = document.getElementById("disp-discrete-loader");
      if (loader) loader.style.display = "none";
    }
  }
}

function limpiarFiltrosDisponibilidad() {
  const vet = document.getElementById("disp-vet-select");
  const fecha = document.getElementById("disp-fecha-input");

  if (vet) vet.value = "all";
  if (fecha) fecha.value = new Date().toISOString().split("T")[0];

  cargarDisponibilidad();
}

function seleccionarHorarioParaAgendar(idVet, fecha, hora) {
  cambiarSeccionRecepcionista("seccion-agendar");
  setTimeout(() => {
    const selectVet = document.getElementById("ag-vet");
    const inputFecha = document.getElementById("ag-fecha");
    const inputHora = document.getElementById("ag-hora");

    if (selectVet && idVet && idVet !== "all" && idVet !== "0") {
      selectVet.value = idVet;
    }
    if (inputFecha && fecha) {
      inputFecha.value = fecha;
      if (typeof initPetLandDatePicker === "function") {
        initPetLandDatePicker("ag-fecha");
      }
    }
    if (inputHora && hora) {
      const horaClean = String(hora).substring(0, 5);
      inputHora.value = horaClean;
      if (typeof initPetLandTimePicker === "function") {
        initPetLandTimePicker("ag-hora", horaClean);
      }
    }
  }, 150);
}

// ── 12. SECCIÓN 8: PERFIL DEL RECEPCIONISTA ───────────────────────────────────
async function cargarPerfil() {
  try {
    const res = await fetch("backend/recepcion/perfil.php", {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) return;

    const u = json.data;
    const nombreInput = document.getElementById("recep-nombre");
    const apellidoInput = document.getElementById("recep-apellido");
    const correoInput = document.getElementById("recep-correo");
    const telefonoInput = document.getElementById("recep-telefono");
    const rutInput = document.getElementById("recep-rut");
    const cargoInput = document.getElementById("recep-cargo");

    if (nombreInput) nombreInput.value = u.nombre || "";
    if (apellidoInput) apellidoInput.value = u.apellido || "";
    if (correoInput) correoInput.value = u.email || "";
    if (telefonoInput) telefonoInput.value = u.telefono || "";
    if (rutInput) rutInput.value = u.rut || "";
    if (cargoInput)
      cargoInput.value = u.cargo || "Recepción y Atención al Cliente";

    guardarValoresOriginalesPerfil();
  } catch (e) {
    console.error("Error al cargar perfil:", e);
    const feedback = document.getElementById("perfil-feedback-msg");
    if (feedback) {
      feedback.innerHTML =
        '<span style="color:var(--brand-red, #dc2626);font-weight:500">No fue posible cargar los datos del perfil.</span>';
    }
  }
}

function guardarValoresOriginalesPerfil() {
  const inputs = document.querySelectorAll("#form-perfil-recep input");
  inputs.forEach((input) => {
    valoresOriginalesPerfil[input.id] = input.value;
  });
}

function toggleEdicionPerfil() {
  const inputs = document.querySelectorAll(
    "#form-perfil-recep input:not(#recep-rut):not(#recep-cargo)",
  );
  const btnAction = document.getElementById("btn-editar-perfil-action");
  const btnGuardar = document.getElementById("btn-guardar-perfil");
  const feedback = document.getElementById("perfil-feedback-msg");

  if (!modoEdicionPerfilActivo) {
    guardarValoresOriginalesPerfil();
    inputs.forEach((input) => input.removeAttribute("readonly"));

    if (btnGuardar) btnGuardar.removeAttribute("disabled");
    if (btnAction) btnAction.textContent = "Cancelar edición";

    const primerInput = document.getElementById("recep-nombre");
    if (primerInput) primerInput.focus();

    if (feedback) {
      feedback.style.display = "block";
      feedback.textContent =
        'Modo edición activado. Modifica tus datos y presiona "Guardar cambios".';
      feedback.style.background = "var(--brand-blue-light)";
      feedback.style.color = "var(--brand-blue)";
    }
    modoEdicionPerfilActivo = true;
  } else {
    inputs.forEach((input) => {
      if (valoresOriginalesPerfil[input.id] !== undefined) {
        input.value = valoresOriginalesPerfil[input.id];
      }
      input.setAttribute("readonly", "true");
    });

    if (btnGuardar) btnGuardar.setAttribute("disabled", "true");
    if (btnAction) btnAction.textContent = "Editar perfil";
    if (feedback) feedback.style.display = "none";
    modoEdicionPerfilActivo = false;
  }
}

// ── OPTIMIZACIÓN CENTRALIZADA DE RENDIMIENTO DE BÚSQUEDAS (requestAnimationFrame) ──
let recepSearchFrameId = null;

function programarRenderBusquedaRecep(callback) {
  if (recepSearchFrameId) {
    cancelAnimationFrame(recepSearchFrameId);
  }
  recepSearchFrameId = requestAnimationFrame(() => {
    callback();
    recepSearchFrameId = null;
  });
}
window.programarRenderBusquedaRecep = programarRenderBusquedaRecep;

// ── 13. INICIALIZACIÓN Y EVENT LISTENERS ───────────────────────────────────────
function initEventListeners() {
  // 1. Filtros de Citas
  const searchCitas = document.getElementById("citas-search-input");
  const estadoSelect = document.getElementById("citas-estado-select");
  const vetSelect = document.getElementById("citas-vet-select");
  const fechaInput = document.getElementById("citas-fecha-input");

  if (searchCitas)
    searchCitas.addEventListener("input", () =>
      programarRenderBusquedaRecep(cargarCitas),
    );
  if (estadoSelect)
    estadoSelect.addEventListener("change", () => cargarCitas());
  if (vetSelect) vetSelect.addEventListener("change", () => cargarCitas());
  if (fechaInput) {
    fechaInput.addEventListener("input", () =>
      programarRenderBusquedaRecep(cargarCitas),
    );
    if (typeof initPetLandDatePicker === "function") {
      initPetLandDatePicker(fechaInput);
    }
  }

  // 2. Buscador y Filtro de Clientes
  const searchClientes = document.getElementById("clientes-search-input");
  if (searchClientes)
    searchClientes.addEventListener("input", () =>
      programarRenderBusquedaRecep(cargarClientes),
    );
  const estadoClientesSelect = document.getElementById("clientes-estado-select");
  if (estadoClientesSelect)
    estadoClientesSelect.addEventListener("change", () => cargarClientes());

  // 3. Buscador y Filtros de Mascotas
  const searchMascotas = document.getElementById("mascotas-search-input");
  if (searchMascotas)
    searchMascotas.addEventListener("input", () =>
      programarRenderBusquedaRecep(cargarMascotas),
    );
  const estadoMascotasSelect = document.getElementById("mascotas-estado-select");
  if (estadoMascotasSelect)
    estadoMascotasSelect.addEventListener("change", () => cargarMascotas());
  const especieMascotasSelect = document.getElementById("mascotas-especie-select");
  if (especieMascotasSelect)
    especieMascotasSelect.addEventListener("change", () => cargarMascotas());
  const sexoMascotasSelect = document.getElementById("mascotas-sexo-select");
  if (sexoMascotasSelect)
    sexoMascotasSelect.addEventListener("change", () => cargarMascotas());

  // 3b. Buscador y Filtro de Servicios Clínicos
  const searchServicios = document.getElementById("servicios-search-input");
  if (searchServicios && !searchServicios.dataset.listenerAttached) {
    searchServicios.dataset.listenerAttached = "true";
    searchServicios.addEventListener("input", () =>
      programarBusquedaServicios(),
    );
  }
  const estadoServiciosSelect = document.getElementById(
    "servicios-estado-select",
  );
  if (estadoServiciosSelect && !estadoServiciosSelect.dataset.listenerAttached) {
    estadoServiciosSelect.dataset.listenerAttached = "true";
    estadoServiciosSelect.addEventListener("change", () => {
      if (serviciosMasterList) {
        renderizarServiciosFiltrados();
      } else {
        cargarServiciosRecepcion(true);
      }
    });
  }

  // 3c. Buscador y Filtros de Recordatorios Clínicos
  const searchRecordatorios = document.getElementById(
    "recordatorios-search-input",
  );
  if (searchRecordatorios && !searchRecordatorios.dataset.listenerAttached) {
    searchRecordatorios.dataset.listenerAttached = "true";
    searchRecordatorios.addEventListener("input", () =>
      programarBusquedaRecordatorios(),
    );
  }
  const tipoRecordatoriosSelect = document.getElementById(
    "recordatorios-tipo-select",
  );
  if (
    tipoRecordatoriosSelect &&
    !tipoRecordatoriosSelect.dataset.listenerAttached
  ) {
    tipoRecordatoriosSelect.dataset.listenerAttached = "true";
    tipoRecordatoriosSelect.addEventListener("change", () =>
      cargarRecordatoriosRecepcion(true),
    );
  }
  const urgenciaRecordatoriosSelect = document.getElementById(
    "recordatorios-urgencia-select",
  );
  if (
    urgenciaRecordatoriosSelect &&
    !urgenciaRecordatoriosSelect.dataset.listenerAttached
  ) {
    urgenciaRecordatoriosSelect.dataset.listenerAttached = "true";
    urgenciaRecordatoriosSelect.addEventListener("change", () =>
      cargarRecordatoriosRecepcion(true),
    );
  }
  const diasRecordatoriosSelect = document.getElementById(
    "recordatorios-dias-select",
  );
  if (
    diasRecordatoriosSelect &&
    !diasRecordatoriosSelect.dataset.listenerAttached
  ) {
    diasRecordatoriosSelect.dataset.listenerAttached = "true";
    diasRecordatoriosSelect.addEventListener("change", () =>
      cargarRecordatoriosRecepcion(true),
    );
  }

  // 4. Filtros de Pagos
  const searchPagos = document.getElementById("pagos-search-input");
  const estadoPagosSelect = document.getElementById("pagos-estado-select");
  const metodoPagosSelect = document.getElementById("pagos-metodo-select");
  const fechaPagosInput = document.getElementById("pagos-fecha-input");

  if (searchPagos) {
    searchPagos.addEventListener("input", programarBusquedaPagos);
  }
  if (estadoPagosSelect) {
    estadoPagosSelect.addEventListener("change", () => cargarPagos(true));
  }
  if (metodoPagosSelect) {
    metodoPagosSelect.addEventListener("change", () => cargarPagos(true));
  }
  if (fechaPagosInput) {
    fechaPagosInput.addEventListener("change", () => cargarPagos(true));
    if (typeof initPetLandDatePicker === "function") {
      initPetLandDatePicker(fechaPagosInput);
    }
  }

  // 5. Filtros de Inventario
  const searchInv = document.getElementById("inventario-search-input");
  const catInvSelect = document.getElementById("inventario-cat-select");
  const estadoInvSelect = document.getElementById("inventario-estado-select");

  if (searchInv)
    searchInv.addEventListener("input", () =>
      programarRenderBusquedaRecep(filtrarInventario),
    );
  if (catInvSelect)
    catInvSelect.addEventListener("change", () => filtrarInventario());
  if (estadoInvSelect)
    estadoInvSelect.addEventListener("change", () => filtrarInventario());

  // 6. Filtros de Disponibilidad
  const dispVetSelect = document.getElementById("disp-vet-select");
  const dispFechaInput = document.getElementById("disp-fecha-input");

  if (dispVetSelect)
    dispVetSelect.addEventListener("change", () => cargarDisponibilidad());
  if (dispFechaInput) {
    dispFechaInput.addEventListener("input", () => programarCargaDisponibilidad(150));
    dispFechaInput.addEventListener("change", () => cargarDisponibilidad());
    if (typeof initPetLandDatePicker === "function") {
      initPetLandDatePicker(dispFechaInput);
    }
  }

  // 7. Formulario Agendar Cita
  const formAgendar = document.getElementById("form-agendar-cita");
  if (formAgendar) {
    formAgendar.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isAgendandoCita) return;

      const idCliente = document.getElementById("ag-cliente")?.value;
      const idMascota = document.getElementById("ag-mascota")?.value;
      const idVet = document.getElementById("ag-vet")?.value;
      const idServicio = document.getElementById("ag-servicio")?.value;
      const fecha = document.getElementById("ag-fecha")?.value;
      const hora = document.getElementById("ag-hora")?.value;
      const motivo = document.getElementById("ag-motivo")?.value;
      const obs = document.getElementById("ag-obs")?.value;
      const feedback = document.getElementById("agendar-feedback-msg");
      const btnSubmit = document.getElementById("btn-submit-agendar");
      const originalText = btnSubmit ? btnSubmit.textContent : "Agendar cita médica";

      isAgendandoCita = true;
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.textContent = "Procesando...";
      }

      try {
        const res = await fetch("backend/recepcion/citas.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id_cliente: idCliente,
            id_mascota: idMascota,
            id_profesional: idVet,
            id_servicio: idServicio,
            fecha_cita: fecha,
            hora_cita: hora,
            motivo: motivo,
            observaciones: obs,
            estado: "Pendiente",
          }),
          credentials: "same-origin",
        });
        const json = await res.json();

        if (json.success) {
          sincronizarDisponibilidadTrasCambioCita();
          if (feedback) {
            feedback.style.display = "block";
            feedback.style.background = "var(--brand-teal-light)";
            feedback.style.color = "var(--brand-teal)";
            feedback.textContent =
              "¡Cita médica agendada exitosamente en MySQL!";
          }
          formAgendar.reset();
          const dHoy = new Date();
          const hoyStr = `${dHoy.getFullYear()}-${String(dHoy.getMonth() + 1).padStart(2, "0")}-${String(dHoy.getDate()).padStart(2, "0")}`;
          const inputFecha = document.getElementById("ag-fecha");
          if (inputFecha) {
            inputFecha.value = hoyStr;
            initPetLandDatePicker("ag-fecha");
          }
          const inputHora = document.getElementById("ag-hora");
          if (inputHora) {
            inputHora.value = "";
            initPetLandTimePicker("ag-hora");
          }
          const selectMasc = document.getElementById("ag-mascota");
          if (selectMasc)
            selectMasc.innerHTML =
              '<option value="">Seleccione mascota...</option>';

          setTimeout(() => {
            cambiarSeccionRecepcionista("seccion-citas");
          }, 1200);
        } else {
          if (feedback) {
            feedback.style.display = "block";
            feedback.style.background = "var(--brand-red-light)";
            feedback.style.color = "var(--brand-red)";
            feedback.textContent =
              json.message || "No se pudo agendar la cita.";
          }
        }
      } catch (err) {
        if (feedback) {
          feedback.style.display = "block";
          feedback.style.background = "var(--brand-red-light)";
          feedback.style.color = "var(--brand-red)";
          feedback.textContent = "Error de conexión con el servidor.";
        }
      } finally {
        isAgendandoCita = false;
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.textContent = originalText;
        }
      }
    });
  }

  // 7. Formulario Perfil
  const formPerfil = document.getElementById("form-perfil-recep");
  if (formPerfil) {
    formPerfil.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nombre = document.getElementById("recep-nombre")?.value;
      const apellido = document.getElementById("recep-apellido")?.value;
      const email = document.getElementById("recep-correo")?.value;
      const telefono = document.getElementById("recep-telefono")?.value;
      const feedback = document.getElementById("perfil-feedback-msg");
      const btnAction = document.getElementById("btn-editar-perfil-action");
      const btnGuardar = document.getElementById("btn-guardar-perfil");
      const inputs = document.querySelectorAll("#form-perfil-recep input");

      try {
        const res = await fetch("backend/recepcion/perfil.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nombre, apellido, email, telefono }),
          credentials: "same-origin",
        });
        const json = await res.json();

        if (json.success) {
          inputs.forEach((input) => input.setAttribute("readonly", "true"));
          if (btnGuardar) btnGuardar.setAttribute("disabled", "true");
          if (btnAction) btnAction.textContent = "Editar perfil";
          modoEdicionPerfilActivo = false;

          if (feedback) {
            feedback.style.display = "block";
            feedback.style.background = "var(--color-koke-light)";
            feedback.style.color = "var(--color-koke)";
            feedback.textContent =
              "Perfil actualizado correctamente en la base de datos.";
          }
          verificarSesionRecepcionista();
        } else {
          if (feedback) {
            feedback.style.display = "block";
            feedback.style.background = "var(--color-vermilion-soft)";
            feedback.style.color = "var(--color-vermilion)";
            feedback.textContent =
              json.message || "Error al actualizar perfil.";
          }
        }
      } catch (err) {
        if (feedback) {
          feedback.style.display = "block";
          feedback.style.background = "var(--color-vermilion-soft)";
          feedback.style.color = "var(--color-vermilion)";
          feedback.textContent = "Error de conexión con el servidor.";
        }
      }
    });
  }
}

// ── 14. SECCIÓN INVENTARIO (Lectura Dinámica desde MySQL) ────────────────────
let inventarioCache = [];

async function cargarInventario() {
  const tbody = document.getElementById("inventario-table-body");
  if (tbody) {
    tbody.innerHTML = `
            <tr id="inventario-loading-row">
                <td colspan="8" class="table-empty-feedback table-empty-lg">
                    <div style="display:inline-flex;align-items:center;gap:8px">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                        <span>Consultando inventario en MySQL...</span>
                    </div>
                </td>
            </tr>
        `;
  }

  try {
    const res = await fetch("backend/recepcion/inventario.php", {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) {
      if (tbody) {
        tbody.innerHTML = `
                    <tr id="inventario-error-row">
                        <td colspan="8" class="table-error-feedback table-empty-lg">
                            No fue posible consultar el inventario. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarInventario()">Reintentar</button>
                        </td>
                    </tr>
                `;
      }
      return;
    }

    // 1. Actualizar KPIs con datos reales de MySQL
    const kpis = json.data.kpis || {};
    const elStock = document.getElementById("kpi-inv-stock");
    const elBajo = document.getElementById("kpi-inv-bajo");
    const elAgotado = document.getElementById("kpi-inv-agotado");

    if (elStock) elStock.textContent = String(kpis.stock_normal ?? 0);
    if (elBajo) elBajo.textContent = String(kpis.stock_bajo ?? 0);
    if (elAgotado) elAgotado.textContent = String(kpis.stock_agotado ?? 0);

    // 2. Guardar en caché y renderizar tabla
    const productos = Array.isArray(json.data.productos)
      ? json.data.productos
      : [];
    inventarioCache = productos;

    if (!tbody) return;

    if (productos.length === 0) {
      tbody.innerHTML = `
                <tr id="inventario-empty-row">
                    <td colspan="8" class="table-empty-feedback table-empty-lg">
                        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">
                            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.5"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                            <span>No hay productos registrados en el inventario.</span>
                        </div>
                    </td>
                </tr>
            `;
      return;
    }

    tbody.innerHTML = productos
      .map((p) => {
        const estadoStock =
          p.estado_stock ||
          (p.stock_actual <= 0
            ? "Agotado"
            : p.stock_actual <= p.stock_minimo
              ? "Bajo"
              : "Normal");
        let badgeHtml = "";
        let colorStock = "";

        if (estadoStock === "Normal") {
          badgeHtml =
            '<span class="badge badge-stock-normal">Stock Normal</span>';
        } else if (estadoStock === "Bajo") {
          badgeHtml = '<span class="badge badge-stock-low">Stock Bajo</span>';
          colorStock = "color: var(--color-gold);";
        } else {
          badgeHtml = '<span class="badge badge-stock-out">Agotado</span>';
          colorStock = "color: var(--color-vermilion);";
        }

        let botonAccion = "";
        if (estadoStock === "Agotado") {
          botonAccion = `<button type="button" class="btn btn-primary btn-sm inv-btn-reponer inv-btn-agotado" onclick="abrirModalSolicitarReposicion(${Number(p.id_producto)})" title="Solicitar reposición urgente (producto agotado)">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
                  <span>Solicitar reposición</span>
                 </button>`;
        } else if (estadoStock === "Bajo") {
          botonAccion = `<button type="button" class="btn btn-outline btn-sm inv-btn-reponer inv-btn-bajo" onclick="abrirModalSolicitarReposicion(${Number(p.id_producto)})" title="Solicitar reposición (stock bajo el mínimo de seguridad)">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
                  <span>Solicitar reposición</span>
                 </button>`;
        } else {
          botonAccion = `<button type="button" class="btn btn-outline btn-sm inv-btn-reponer inv-btn-normal" onclick="abrirModalSolicitarReposicion(${Number(p.id_producto)})" title="Solicitar reposición preventiva de abastecimiento">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  <span>Solicitar reposición</span>
                 </button>`;
        }

        return `
                <tr class="inv-row" data-id-producto="${p.id_producto}" data-sku="${escapeHTML(p.sku)}" data-cat="${escapeHTML(p.categoria)}" data-estado="${escapeHTML(estadoStock)}">
                    <td class="inv-sku-col"><code>${escapeHTML(p.sku)}</code></td>
                    <td class="inv-prod-col">
                        <div class="patient-info">
                            <strong>${escapeHTML(p.nombre)}</strong>
                            ${p.descripcion ? `<span class="patient-sub">${escapeHTML(p.descripcion)}</span>` : ""}
                        </div>
                    </td>
                    <td class="inv-cat-col">${escapeHTML(p.categoria)}</td>
                    <td class="inv-stock-col" style="${colorStock}">
                        <div style="display:flex;flex-direction:column;gap:1px;">
                            <strong>${Number(p.stock_actual)}</strong>
                            <span style="font-size:0.72rem;color:var(--color-muted);">${escapeHTML(p.unidad_medida || "unid.")}</span>
                        </div>
                    </td>
                    <td class="inv-min-col">
                        <div style="display:flex;flex-direction:column;gap:1px;">
                            <span style="font-weight:600;">${Number(p.stock_minimo)}</span>
                            <span style="font-size:0.72rem;color:var(--color-muted);">${escapeHTML(p.unidad_medida || "unid.")}</span>
                        </div>
                    </td>
                    <td class="inv-precio-col">${formatearCLP(p.precio_venta)}</td>
                    <td class="inv-estado-col">${badgeHtml}</td>
                    <td class="inv-actions-col" style="text-align: right">
                        <div class="cell-actions recep-table-actions inv-table-actions">
                            <button type="button" class="btn btn-outline btn-sm inv-btn-lote" onclick="abrirModalVerLote(${p.id_producto})">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                                <span>Ver lote</span>
                            </button>
                            ${botonAccion}
                        </div>
                    </td>
                </tr>
            `;
      })
      .join("");

    filtrarInventario();
    cargarSolicitudesAprobadas();
  } catch (e) {
    console.error("Error al cargar inventario:", e);
    if (tbody) {
      tbody.innerHTML = `
                <tr id="inventario-error-row">
                    <td colspan="8" class="table-error-feedback table-empty-lg">
                        Error de conexión al cargar inventario. <button type="button" class="btn btn-ghost btn-sm" onclick="cargarInventario()">Reintentar</button>
                    </td>
                </tr>
            `;
    }
  }
}

function filtrarInventario() {
  const searchVal = (
    document.getElementById("inventario-search-input")?.value || ""
  )
    .toLowerCase()
    .trim();
  const catVal =
    document.getElementById("inventario-cat-select")?.value || "all";
  const estadoVal =
    document.getElementById("inventario-estado-select")?.value || "all";

  const filas = document.querySelectorAll("#inventario-table-body .inv-row");
  let visibles = 0;

  filas.forEach((row) => {
    const text = row.textContent.toLowerCase();
    const cat = row.getAttribute("data-cat") || "";
    const estado = row.getAttribute("data-estado") || "";

    const coincideSearch = !searchVal || text.includes(searchVal);
    const coincideCat = catVal === "all" || cat === catVal;
    const coincideEstado = estadoVal === "all" || estado === estadoVal;

    if (coincideSearch && coincideCat && coincideEstado) {
      row.style.display = "";
      visibles++;
    } else {
      row.style.display = "none";
    }
  });

  const countBadge = document.getElementById("inventario-count-badge");
  if (countBadge) {
    countBadge.textContent =
      visibles === 1 ? "1 producto" : `${visibles} productos`;
  }

  const noMatchesEl = document.getElementById("inventario-no-matches-row");
  if (filas.length > 0 && visibles === 0) {
    if (!noMatchesEl) {
      const tbody = document.getElementById("inventario-table-body");
      if (tbody) {
        const tr = document.createElement("tr");
        tr.id = "inventario-no-matches-row";
        tr.innerHTML = `<td colspan="8" class="table-empty-feedback table-empty-lg">No se encontraron productos que coincidan con los filtros aplicados.</td>`;
        tbody.appendChild(tr);
      }
    }
  } else if (noMatchesEl) {
    noMatchesEl.remove();
  }
}

function limpiarFiltrosInventario() {
  const search = document.getElementById("inventario-search-input");
  const cat = document.getElementById("inventario-cat-select");
  const estado = document.getElementById("inventario-estado-select");

  if (search) search.value = "";
  if (cat) cat.value = "all";
  if (estado) estado.value = "all";

  filtrarInventario();
}

// ── 14.1 MODAL DE DETALLE DE LOTE DINÁMICO DESDE MYSQL ───────────────────────
async function abrirModalVerLote(idOsku) {
  // 1. Mostrar estado de carga en el modal institucional existente
  const loadingHtml = `
        <div style="text-align:center;padding:40px 16px;">
            <div style="display:inline-flex;align-items:center;gap:10px;color:var(--color-muted,#7c766e);font-size:0.95rem;font-weight:500;">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                <span>Consultando información de lotes en MySQL...</span>
            </div>
        </div>
    `;
  const footerLoading = `<button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>`;
  abrirModal(
    "Detalle del Lote Farmacéutico",
    loadingHtml,
    footerLoading,
    false,
    "FARMACIA E INSUMOS ／ PET LAND",
  );

  try {
    // Resolver ID del producto (número directo o búsqueda por SKU en caché)
    let idProducto = Number(idOsku);
    if (!idProducto || isNaN(idProducto)) {
      const encontrado = inventarioCache.find(
        (p) =>
          String(p.sku).toLowerCase() === String(idOsku).toLowerCase() ||
          String(p.id_producto) === String(idOsku),
      );
      if (encontrado) {
        idProducto = Number(encontrado.id_producto);
      }
    }

    if (!idProducto || idProducto <= 0) {
      const bodyEmpty = `
                <div style="text-align:center;padding:32px 16px;">
                    <div style="width:48px;height:48px;margin:0 auto 16px;background:var(--color-washi-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--color-muted,#7c766e);">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                    </div>
                    <h4 style="margin:0 0 6px 0;font-family:var(--font-serif);font-size:1.1rem;color:var(--color-sumi,#1d1d1b)">Producto no identificado</h4>
                    <p style="margin:0;font-size:0.85rem;color:var(--color-muted,#7c766e)">No fue posible resolver el identificador del producto seleccionado.</p>
                </div>
            `;
      abrirModal(
        "Detalle de Lote",
        bodyEmpty,
        footerLoading,
        false,
        "FARMACIA E INSUMOS ／ PET LAND",
      );
      return;
    }

    const res = await fetch(
      `backend/recepcion/inventario.php?accion=lotes&id_producto=${encodeURIComponent(idProducto)}`,
      { credentials: "same-origin" },
    );
    const json = await res.json();

    if (!json.success || !json.data || !json.data.producto) {
      const bodyNotFound = `
                <div style="text-align:center;padding:32px 16px;">
                    <div style="width:48px;height:48px;margin:0 auto 16px;background:var(--color-washi-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--color-muted,#7c766e);">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                    </div>
                    <h4 style="margin:0 0 6px 0;font-family:var(--font-serif);font-size:1.1rem;color:var(--color-sumi,#1d1d1b)">Producto no encontrado</h4>
                    <p style="margin:0;font-size:0.85rem;color:var(--color-muted,#7c766e)">${escapeHTML(json.message || "No se encontró la información del producto en el servidor.")}</p>
                </div>
            `;
      abrirModal(
        "Detalle de Lote",
        bodyNotFound,
        footerLoading,
        false,
        "FARMACIA E INSUMOS ／ PET LAND",
      );
      return;
    }

    const prod = json.data.producto;
    const lotes = Array.isArray(json.data.lotes) ? json.data.lotes : [];

    let badgeEstadoHtml = "";
    if (prod.estado_stock === "Normal") {
      badgeEstadoHtml = `<span class="badge badge-stock-normal">Stock Normal (${Number(prod.stock_actual)} ${escapeHTML(prod.unidad_medida || "unid.")})</span>`;
    } else if (prod.estado_stock === "Bajo") {
      badgeEstadoHtml = `<span class="badge badge-stock-low">Stock Bajo (${Number(prod.stock_actual)} ${escapeHTML(prod.unidad_medida || "unid.")})</span>`;
    } else {
      badgeEstadoHtml = `<span class="badge badge-stock-out">Agotado (0 ${escapeHTML(prod.unidad_medida || "unid.")})</span>`;
    }

    let lotesHtml = "";
    if (lotes.length === 0) {
      lotesHtml = `
                <div style="text-align:center;padding:28px 16px;background:var(--color-washi-light,#fbf9f4);border:1px dashed var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);margin-top:8px;">
                    <div style="width:38px;height:38px;margin:0 auto 10px;border-radius:50%;background:var(--color-washi,#f3eee4);display:flex;align-items:center;justify-content:center;color:var(--color-muted,#7c766e);">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                    </div>
                    <h4 style="margin:0 0 4px 0;font-family:var(--font-serif);font-size:1.05rem;color:var(--color-sumi,#1d1d1b)">Sin lotes registrados</h4>
                    <p style="margin:0;font-size:0.85rem;color:var(--color-muted,#7c766e)">Este producto no tiene lotes registrados.</p>
                </div>
            `;
    } else {
      lotesHtml = lotes
        .map((lote, index) => {
          const esAgotado = Number(lote.cantidad_disponible) <= 0;
          return `
                    <div class="recep-lote-card" style="display:flex;flex-direction:column;gap:10px;background:var(--color-washi-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);padding:14px;position:relative;">
                        ${lotes.length > 1 ? `<div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--color-suna-light,#e8e0d4);padding-bottom:6px;"><span style="font-size:0.76rem;font-weight:700;color:var(--color-muted,#7c766e);text-transform:uppercase;letter-spacing:0.5px">Lote #${index + 1}</span><span style="font-size:0.78rem;font-weight:600;color:${esAgotado ? "var(--color-vermilion,#c63c32)" : "var(--color-koke,#2d5a27)"}">${esAgotado ? "Agotado" : "Disponible"}</span></div>` : ""}
                        <div class="recep-client-grid">
                            <div class="recep-client-field">
                                <label>Número de Lote</label>
                                <span style="font-family:var(--font-mono, monospace);font-weight:700;color:var(--color-vermilion,#c63c32);">${escapeHTML(lote.numero_lote)}</span>
                            </div>
                            <div class="recep-client-field">
                                <label>Proveedor</label>
                                <span>${escapeHTML(lote.proveedor || "No especificado")}</span>
                            </div>
                            <div class="recep-client-field">
                                <label>Cantidad Ingresada</label>
                                <span>${Number(lote.cantidad_ingresada)} ${escapeHTML(prod.unidad_medida || "unid.")}</span>
                            </div>
                            <div class="recep-client-field">
                                <label>Cantidad Disponible</label>
                                <span style="font-weight:700;color:${esAgotado ? "var(--color-vermilion,#c63c32)" : "var(--color-sumi,#1d1d1b)"}">${Number(lote.cantidad_disponible)} ${escapeHTML(prod.unidad_medida || "unid.")}</span>
                            </div>
                            <div class="recep-client-field">
                                <label>Fecha de Ingreso</label>
                                <span>${formatearFechaChile(lote.fecha_ingreso)}</span>
                            </div>
                            <div class="recep-client-field">
                                <label>Fecha de Vencimiento</label>
                                <span style="color:${esAgotado ? "var(--color-vermilion,#c63c32)" : "inherit"};font-weight:600;">${formatearFechaChile(lote.fecha_vencimiento)}</span>
                            </div>
                        </div>
                        ${
                          lote.observaciones
                            ? `
                            <div class="recep-client-field" style="margin-top:2px;">
                                <label>Observaciones y Conservación</label>
                                <div style="margin-top:4px;font-size:0.82rem;color:var(--color-sumi,#1d1d1b);background:#fff;padding:8px 10px;border-radius:var(--radius-sm,4px);border:1px solid var(--color-suna-light,#e8e0d4);line-height:1.45;">
                                    ${escapeHTML(lote.observaciones)}
                                </div>
                            </div>
                        `
                            : ""
                        }
                    </div>
                `;
        })
        .join("");
    }

    const bodyHtml = `
            <div style="display:flex;flex-direction:column;gap:14px">
                <!-- Encabezado del Producto -->
                <div class="recep-client-modal-card" style="background:var(--color-washi-light,#fbf9f4);border-left:4px solid var(--color-vermilion,#c63c32);">
                    <div style="display:flex;flex-direction:column;gap:4px">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <span style="font-family:var(--font-mono, monospace);font-size:0.78rem;font-weight:700;padding:2px 8px;background:var(--color-sumi,#1d1d1b);color:#fff;border-radius:4px;">${escapeHTML(prod.sku)}</span>
                            <span style="font-size:0.80rem;color:var(--color-muted,#7c766e);font-weight:600">${escapeHTML(prod.categoria)}</span>
                        </div>
                        <h4 style="margin:4px 0 2px 0;font-family:var(--font-serif);font-size:1.18rem;color:var(--color-sumi,#1d1d1b);line-height:1.3">${escapeHTML(prod.nombre)}</h4>
                        <span style="font-size:0.82rem;color:var(--color-muted,#7c766e)">Stock actual: <strong>${Number(prod.stock_actual)} ${escapeHTML(prod.unidad_medida || "unid.")}</strong> · Stock mínimo: ${Number(prod.stock_minimo)} ${escapeHTML(prod.unidad_medida || "unid.")}</span>
                    </div>
                    <div style="margin-top:8px">
                        ${badgeEstadoHtml}
                    </div>
                </div>

                <!-- Listado de Lotes -->
                <div style="display:flex;flex-direction:column;gap:10px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;">
                        <span style="font-weight:700;font-size:0.88rem;color:var(--color-sumi,#1d1d1b);font-family:var(--font-serif);">
                            ${lotes.length > 0 ? `Lotes registrados (${lotes.length})` : "Información de Lotes"}
                        </span>
                    </div>
                    ${lotesHtml}
                </div>
            </div>
        `;

    const btnSolicitar = `<button type="button" class="btn ${prod.estado_stock === "Agotado" ? "btn-primary" : "btn-outline"}" onclick="cerrarModal(); abrirModalSolicitarReposicion(${Number(prod.id_producto)})" title="Solicitar reposición de este insumo">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
            Solicitar reposición
           </button>`;

    const btnConsultarSolicitudes = `<button type="button" class="btn btn-outline" onclick="cerrarModal(); irASolicitudesReposicionRecep();" title="Consultar mercadería aprobada pendiente de recepción">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="2"/><path d="M9 14l2 2 4-4"/></svg>
            Consultar solicitudes
           </button>`;

    const footerHtml = `
            <div style="display:flex; justify-content:space-between; align-items:center; width:100%; flex-wrap:wrap; gap:8px;">
                <button type="button" class="btn btn-outline" onclick="cerrarModal()">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    Cerrar
                </button>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    ${btnConsultarSolicitudes}
                    ${btnSolicitar}
                </div>
            </div>
        `;

    abrirModal(
      "Detalle del Lote Farmacéutico",
      bodyHtml,
      footerHtml,
      lotes.length > 1,
      "FARMACIA E INSUMOS ／ PET LAND",
    );
  } catch (e) {
    console.error("Error al consultar lotes del producto:", e);
    const bodyError = `
            <div style="text-align:center;padding:32px 16px;">
                <div style="width:48px;height:48px;margin:0 auto 16px;background:var(--color-vermilion-soft,#fde8e8);border:1px solid rgba(198,60,50,0.2);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--color-vermilion,#c63c32);">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <h4 style="margin:0 0 6px 0;font-family:var(--font-serif);font-size:1.1rem;color:var(--color-sumi,#1d1d1b)">Error al consultar lotes</h4>
                <p style="margin:0;font-size:0.85rem;color:var(--color-muted,#7c766e)">No fue posible conectar con el servidor para consultar los lotes del producto.</p>
            </div>
        `;
    abrirModal(
      "Detalle de Lote",
      bodyError,
      footerLoading,
      false,
      "FARMACIA E INSUMOS ／ PET LAND",
    );
  }
}

function irASolicitudesReposicionRecep() {
  const cardAprobadas = document.getElementById("card-solicitudes-aprobadas");
  if (cardAprobadas && cardAprobadas.style.display !== "none") {
    cardAprobadas.scrollIntoView({ behavior: "smooth", block: "start" });
    cardAprobadas.style.transition = "box-shadow 0.4s ease, border-color 0.4s ease";
    cardAprobadas.style.borderColor = "var(--color-gold, #b28a4a)";
    cardAprobadas.style.boxShadow = "0 0 0 3px rgba(178, 138, 74, 0.25)";
    setTimeout(() => {
      cardAprobadas.style.borderColor = "";
      cardAprobadas.style.boxShadow = "";
    }, 2000);
  } else {
    showRecepToast(
      "No hay solicitudes aprobadas pendientes de recepción física en este momento.",
      "info",
    );
    const tableEl = document.getElementById("inventario-table");
    if (tableEl) {
      tableEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
}

function renderProductInfoBoxHtml(item) {
  if (!item) {
    return `
      <div class="recep-client-modal-card" style="background:var(--color-washi-light,#fbf9f4);border-left:4px solid var(--color-muted,#7c766e);padding:14px;">
        <span style="color:var(--color-muted,#7c766e);font-size:0.85rem;">Selecciona un producto del catálogo para visualizar sus niveles de inventario.</span>
      </div>
    `;
  }

  const stockActualNum = Number(item.stock_actual ?? 0);
  const stockMinimoNum = Number(item.stock_minimo ?? 0);
  const unidad = item.unidad_medida || "unid.";

  let badgeClass = "badge-stock-normal";
  let badgeTexto = "Stock Normal";
  let borderCol = "var(--color-gold,#b28a4a)";

  if (stockActualNum <= 0) {
    badgeClass = "badge-stock-out";
    badgeTexto = "Agotado";
    borderCol = "var(--color-vermilion,#c63c32)";
  } else if (stockActualNum <= stockMinimoNum) {
    badgeClass = "badge-stock-low";
    badgeTexto = "Stock Bajo";
    borderCol = "var(--color-gold-deep,#967339)";
  }

  return `
    <div class="recep-client-modal-card" style="background:var(--color-washi-light,#fbf9f4);border-left:4px solid ${borderCol};padding:12px 14px;">
      <div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
          <span style="font-family:var(--font-mono, monospace);font-size:0.75rem;font-weight:700;padding:2px 8px;background:var(--color-sumi,#1d1d1b);color:#fff;border-radius:4px;">${escapeHTML(item.sku || "S/SKU")}</span>
          <span class="badge ${badgeClass}">${badgeTexto} (${stockActualNum} ${escapeHTML(unidad)})</span>
          <span style="font-size:0.80rem;color:var(--color-muted,#7c766e);font-weight:600;">${escapeHTML(item.categoria || "Insumo clínico")}</span>
        </div>
        <h4 style="margin:2px 0;font-family:var(--font-serif);font-size:1.15rem;color:var(--color-sumi,#1d1d1b)">${escapeHTML(item.nombre || "Producto")}</h4>
        <span style="font-size:0.82rem;color:var(--color-muted,#7c766e)">Stock físico actual: <strong>${stockActualNum} ${escapeHTML(unidad)}</strong> · Stock mínimo de seguridad: <strong>${stockMinimoNum} ${escapeHTML(unidad)}</strong></span>
      </div>
    </div>
  `;
}

function onSelectProductoReposicionChange(val) {
  const item = Array.isArray(inventarioCache)
    ? inventarioCache.find(
        (x) =>
          String(x.id_producto) === String(val) ||
          String(x.sku).toLowerCase() === String(val).toLowerCase(),
      )
    : null;

  const cardContainer = document.getElementById("rep-card-producto-info");
  if (cardContainer) {
    cardContainer.innerHTML = renderProductInfoBoxHtml(item);
  }

  const hiddenId = document.getElementById("rep-id-producto");
  if (hiddenId && item) {
    hiddenId.value = item.id_producto;
  }

  if (item) {
    const stockActual = Number(item.stock_actual ?? 0);
    const stockMin = Number(item.stock_minimo ?? 0);
    const cantSugerida = Math.max(1, stockMin * 2 - stockActual) || 10;

    const cantInput = document.getElementById("rep-cantidad");
    if (cantInput) cantInput.value = cantSugerida;

    const prioSelect = document.getElementById("rep-prioridad");
    if (prioSelect) {
      if (stockActual <= 0) {
        prioSelect.value = "Urgente";
      } else if (stockActual <= stockMin) {
        prioSelect.value = "Alta";
      } else {
        prioSelect.value = "Normal";
      }
    }

    const obsInput = document.getElementById("rep-observaciones");
    if (obsInput) {
      if (stockActual <= 0) {
        obsInput.value = "Producto agotado en farmacia. Se requiere abastecimiento prioritario.";
      } else if (stockActual <= stockMin) {
        obsInput.value = "Reposición de stock para mantener nivel operativo de seguridad.";
      } else {
        obsInput.value = "Solicitud preventiva de abastecimiento para mantener inventario en nivel óptimo.";
      }
    }
  }
}

async function abrirModalSolicitarReposicion(idOsku = null) {
  // Asegurar que el catálogo de inventario esté cargado en memoria
  if (!Array.isArray(inventarioCache) || inventarioCache.length === 0) {
    try {
      const res = await fetch("backend/recepcion/inventario.php", {
        credentials: "same-origin",
      });
      const json = await res.json();
      if (json && json.success && Array.isArray(json.data?.productos)) {
        inventarioCache = json.data.productos;
      }
    } catch (e) {
      console.warn("No fue posible precargar inventario para el selector:", e);
    }
  }

  const productosActivos = (Array.isArray(inventarioCache) ? inventarioCache : []).filter(
    (p) => !p.estado || String(p.estado).toLowerCase() === "activo",
  );

  let item = null;
  if (idOsku !== null && idOsku !== undefined && String(idOsku).trim() !== "" && String(idOsku) !== "undefined") {
    item = productosActivos.find(
      (x) =>
        String(x.id_producto) === String(idOsku) ||
        String(x.sku).toLowerCase() === String(idOsku).toLowerCase(),
    ) || (Array.isArray(inventarioCache) && inventarioCache.find(
      (x) =>
        String(x.id_producto) === String(idOsku) ||
        String(x.sku).toLowerCase() === String(idOsku).toLowerCase(),
    ));
  }

  // Si no se proporcionó idOsku o no se encontró, seleccionar el primer producto activo
  if (!item && productosActivos.length > 0) {
    item = productosActivos[0];
  }

  const stockActualNum = item ? Number(item.stock_actual ?? 0) : 0;
  const stockMinimoNum = item ? Number(item.stock_minimo ?? 10) : 10;
  const cantSugerida = Math.max(1, stockMinimoNum * 2 - stockActualNum) || 10;
  const idProdReal = item ? item.id_producto : (idOsku || "");

  // Construir opciones del selector de productos
  const optionsHtml = productosActivos
    .map((p) => {
      const isSelected = item && String(p.id_producto) === String(item.id_producto);
      const stock = Number(p.stock_actual ?? 0);
      const est = stock <= 0 ? "Agotado" : stock <= Number(p.stock_minimo ?? 0) ? "Bajo" : "Normal";
      return `<option value="${escapeHTML(String(p.id_producto))}" ${isSelected ? "selected" : ""}>${escapeHTML(p.sku)} - ${escapeHTML(p.nombre)} (${est}: ${stock} ${escapeHTML(p.unidad_medida || "unid.")})</option>`;
    })
    .join("");

  const bodyHtml = `
        <form id="form-solicitar-reposicion" onsubmit="ejecutarSolicitudReposicion(event)">
            <input type="hidden" id="rep-id-producto" value="${escapeHTML(String(idProdReal))}">
            <div style="display:flex;flex-direction:column;gap:14px">
                <!-- Selector de Producto Activo -->
                <div class="form-group" style="margin-bottom:0;">
                    <label for="rep-select-producto" style="font-weight:600;color:var(--color-sumi,#1d1d1b);display:flex;align-items:center;gap:6px;">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>
                        <span>Seleccionar Producto de Farmacia o Insumos *</span>
                    </label>
                    <select id="rep-select-producto" class="form-control" style="width:100%;font-size:0.92rem;background:#fff;" onchange="onSelectProductoReposicionChange(this.value)">
                        ${optionsHtml || `<option value="${escapeHTML(String(idProdReal))}">${escapeHTML(item ? item.nombre : "Producto")}</option>`}
                    </select>
                </div>

                <!-- Tarjeta Resumen Dinámica del Producto -->
                <div id="rep-card-producto-info">
                    ${renderProductInfoBoxHtml(item)}
                </div>

                <!-- Contenedor para feedback de error si ocurre -->
                <div id="rep-feedback-error" style="display:none;padding:10px 14px;background:var(--color-vermilion-soft,#fdf2f0);color:var(--color-vermilion,#c63c32);border:1px solid rgba(198,60,50,0.25);border-radius:6px;font-size:0.85rem;font-weight:600;"></div>

                <!-- Campos de la Solicitud -->
                <div class="form-grid">
                    <div class="form-group">
                        <label for="rep-cantidad">Cantidad a Solicitar (unidades) *</label>
                        <input type="number" id="rep-cantidad" class="form-control" value="${cantSugerida}" min="1" max="10000" step="1" required>
                    </div>
                    <div class="form-group">
                        <label for="rep-prioridad">Prioridad de Reposición *</label>
                        <select id="rep-prioridad" class="form-control" required>
                            <option value="Urgente" ${stockActualNum <= 0 ? "selected" : ""}>Urgente (Agotado / Pabellón)</option>
                            <option value="Alta" ${stockActualNum > 0 && stockActualNum <= stockMinimoNum ? "selected" : ""}>Alta (Stock bajo el mínimo)</option>
                            <option value="Normal" ${stockActualNum > stockMinimoNum ? "selected" : ""}>Normal (Solicitud programada)</option>
                        </select>
                    </div>
                    <div class="form-group full-width">
                        <label for="rep-observaciones">Observaciones / Justificación de Compra</label>
                        <textarea id="rep-observaciones" class="form-control" rows="3" maxlength="1000" placeholder="Indica detalles adicionales para el encargado de compras o bodega...">${stockActualNum <= 0 ? "Producto agotado en farmacia. Se requiere abastecimiento prioritario." : (stockActualNum <= stockMinimoNum ? "Reposición de stock para mantener nivel operativo de seguridad." : "Solicitud preventiva de abastecimiento para mantener inventario en nivel óptimo.")}</textarea>
                    </div>
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Cancelar
        </button>
        <button type="submit" id="btn-submit-reposicion" form="form-solicitar-reposicion" class="btn btn-primary">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            Enviar solicitud
        </button>
    `;

  abrirModal(
    "Solicitar Reposición de Stock",
    bodyHtml,
    footerHtml,
    false,
    "GESTIÓN DE COMPRAS Y FARMACIA ／ PET LAND",
  );
}

async function ejecutarSolicitudReposicion(event, idOsku = null) {
  if (event && event.preventDefault) event.preventDefault();

  const errBox = document.getElementById("rep-feedback-error");
  if (errBox) {
    errBox.style.display = "none";
    errBox.textContent = "";
  }

  const submitBtn =
    document.getElementById("btn-submit-reposicion") ||
    document.querySelector('button[form="form-solicitar-reposicion"]') ||
    document.querySelector('#recep-modal-footer button[type="submit"]');

  // 1. Identificar producto a partir del select o hidden input
  const selectEl = document.getElementById("rep-select-producto");
  const hiddenEl = document.getElementById("rep-id-producto");
  const targetId = (selectEl && selectEl.value) ? selectEl.value : (hiddenEl?.value || idOsku);

  let item =
    Array.isArray(inventarioCache) &&
    inventarioCache.find(
      (x) =>
        String(x.id_producto) === String(targetId) ||
        String(x.sku).toLowerCase() === String(targetId).toLowerCase(),
    );

  let idProducto = item ? Number(item.id_producto) : parseInt(targetId, 10);

  if (!idProducto || isNaN(idProducto) || idProducto <= 0) {
    if (errBox) {
      errBox.textContent =
        "Por favor selecciona un producto válido de la lista.";
      errBox.style.display = "block";
    }
    return;
  }

  // 2. Obtener y validar cantidad
  const cantInput = document.getElementById("rep-cantidad");
  const rawCant = cantInput ? cantInput.value.trim() : "";
  const cant = parseInt(rawCant, 10);

  if (rawCant === "" || isNaN(cant) || cant <= 0) {
    if (errBox) {
      errBox.textContent = "Por favor ingresa una cantidad válida mayor a 0.";
      errBox.style.display = "block";
    }
    if (cantInput) cantInput.focus();
    return;
  }

  if (cant > 10000) {
    if (errBox) {
      errBox.textContent =
        "La cantidad máxima por solicitud es de 10.000 unidades.";
      errBox.style.display = "block";
    }
    if (cantInput) cantInput.focus();
    return;
  }

  // 3. Obtener prioridad y observaciones
  const prioridad = document.getElementById("rep-prioridad")?.value || "Alta";
  const obs = document.getElementById("rep-observaciones")?.value?.trim() || "";

  // 4. Bloquear botón de envío para evitar doble clic
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin" style="margin-right:6px">
                <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
            </svg>
            Enviando solicitud...
        `;
  }

  try {
    const response = await fetch("backend/recepcion/inventario.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({
        accion: "crear_solicitud",
        id_producto: idProducto,
        cantidad_solicitada: cant,
        prioridad: prioridad,
        observaciones: obs,
      }),
    });

    const json = await response.json().catch(() => null);

    if (!response.ok || !json || !json.success) {
      const errorMsg =
        json?.message || "No fue posible registrar la solicitud de reposición.";
      if (errBox) {
        errBox.textContent = errorMsg;
        errBox.style.display = "block";
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                    Enviar solicitud
                `;
      }
      return;
    }

    // Éxito:
    const solData = json.data || {};
    const idSolicitudReal = solData.id_solicitud || "S/N";
    const folioPadded = String(idSolicitudReal).padStart(4, "0");
    const nombreProducto =
      solData.nombre_producto || (item ? item.nombre : "Producto");
    const skuProducto = solData.sku || (item ? item.sku : "");

    // Refrescar inventario y recepciones pendientes en segundo plano
    cargarInventario().catch(() => {});
    if (typeof cargarSolicitudesAprobadas === "function") {
      cargarSolicitudesAprobadas().catch(() => {});
    }

    mostrarRespuestaModal(
      "Solicitud Registrada",
      `Se ha registrado exitosamente la orden de reposición con <strong>Folio #${folioPadded}</strong> para <strong>${escapeHTML(nombreProducto)}</strong> ${skuProducto ? `(SKU: <code>${escapeHTML(skuProducto)}</code>)` : ""}.<br><br>
            <strong>Detalles de la Solicitud:</strong><br>
            • Cantidad solicitada: <strong>${escapeHTML(String(cant))} unidades</strong><br>
            • Prioridad: <strong>${escapeHTML(prioridad)}</strong><br>
            • Estado: <span class="badge badge-stock-low">Pendiente</span><br>
            • Observación: <em>${escapeHTML(obs || "Sin observaciones adicionales")}</em><br><br>
            La orden quedó almacenada en el sistema con estado <strong>Pendiente</strong> y fue canalizada al área de compras. El stock físico del producto no se alterará hasta la recepción oficial del lote.`,
    );

    if (typeof showRecepToast === "function") {
      showRecepToast(
        `Solicitud #${folioPadded} registrada exitosamente`,
        "success",
      );
    }
  } catch (err) {
    console.error("Error al enviar solicitud de reposición:", err);
    if (errBox) {
      errBox.textContent =
        "Error de red o conexión al intentar comunicar con el servidor.";
      errBox.style.display = "block";
    }
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                Enviar solicitud
            `;
    }
  }
}

// ── 14.2 RECEPCIÓN DE MERCADERÍA (ETAPA 8) ──────────────────────────────────
let solicitudesAprobadasCache = [];

async function cargarSolicitudesAprobadas() {
  const cardEl = document.getElementById("card-solicitudes-aprobadas");
  const tbody = document.getElementById("solicitudes-aprobadas-table-body");
  const badgeTotal = document.getElementById("badge-total-aprobadas");

  try {
    const res = await fetch(
      "backend/recepcion/inventario.php?accion=solicitudes_aprobadas",
      { credentials: "same-origin" },
    );
    const json = await res.json();

    if (!json.success || !Array.isArray(json.data)) {
      if (cardEl) cardEl.style.display = "none";
      return;
    }

    const aprobadas = json.data;
    solicitudesAprobadasCache = aprobadas;

    if (aprobadas.length === 0) {
      if (cardEl) cardEl.style.display = "none";
      return;
    }

    if (cardEl) cardEl.style.display = "block";
    if (badgeTotal) {
      badgeTotal.textContent = `${aprobadas.length} pendiente${aprobadas.length === 1 ? "" : "s"}`;
    }

    if (tbody) {
      tbody.innerHTML = aprobadas
        .map((s) => {
          const idSol = s.id_solicitud;
          const folioPadded = String(idSol).padStart(4, "0");
          const prio = String(s.prioridad || "Alta");
          let badgePrio = '<span class="badge badge-stock-low">Alta</span>';
          if (prio.toLowerCase() === "urgente") {
            badgePrio =
              '<span class="badge badge-stock-out" style="font-weight:700">Urgente</span>';
          } else if (prio.toLowerCase() === "normal") {
            badgePrio = '<span class="badge badge-stock-normal">Normal</span>';
          }

          const rawFecha = s.fecha_solicitud || "";
          let fFecha = "—";
          let fHora = "";
          if (rawFecha) {
            const parts = String(rawFecha).trim().split(/[ T]/);
            const fParts = parts[0].split("-");
            if (fParts.length === 3) {
              fFecha = `${fParts[2]}/${fParts[1]}/${fParts[0]}`;
            } else {
              fFecha = parts[0];
            }
            if (parts[1]) {
              fHora = parts[1].substring(0, 5) + " hrs";
            }
          }

          const nombreSolicitante =
            s.nombre_solicitante || "Personal recepción";
          const cant = Number(s.cantidad_solicitada || 0);
          const unidad = s.unidad_medida || "unid.";

          return `
                    <tr class="sol-aprobada-row" data-id-solicitud="${idSol}">
                        <td><strong class="inv-folio-tag">#${escapeHTML(folioPadded)}</strong></td>
                        <td>
                            <div class="patient-info">
                                <strong>${escapeHTML(s.nombre_producto || "Producto")}</strong>
                                <span class="patient-sub" style="font-family:var(--font-mono, monospace)">SKU: ${escapeHTML(s.sku || "--")}</span>
                            </div>
                        </td>
                        <td><strong>${cant}</strong> <span style="font-size:0.8rem;color:var(--color-muted,#7c766e)">${escapeHTML(unidad)}</span></td>
                        <td>${badgePrio}</td>
                        <td>
                            <span style="font-size:0.86rem;font-weight:600;color:var(--color-sumi,#1d1d1b)">${escapeHTML(nombreSolicitante)}</span>
                        </td>
                        <td>
                            <div class="inv-date-block">
                                <span class="inv-date-day">${escapeHTML(fFecha)}</span>
                                ${fHora ? `<span class="inv-date-hour">${escapeHTML(fHora)}</span>` : ""}
                            </div>
                        </td>
                        <td><span class="badge badge-stock-normal" style="font-weight:600">Aprobada</span></td>
                        <td style="text-align: right">
                            <button type="button" class="btn btn-primary btn-sm inv-btn-recepcion" onclick="abrirModalRegistrarRecepcion(${idSol})">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                                <span>Registrar recepción</span>
                            </button>
                        </td>
                    </tr>
                `;
        })
        .join("");
    }
  } catch (err) {
    console.warn("Error al cargar solicitudes aprobadas:", err);
    if (cardEl) cardEl.style.display = "none";
  }
}

async function abrirModalRegistrarRecepcion(idSolicitud) {
  const s = solicitudesAprobadasCache.find(
    (x) => Number(x.id_solicitud) === Number(idSolicitud),
  );
  if (!s) {
    mostrarRespuestaModal(
      "Error",
      "No se encontró la información de la solicitud aprobada seleccionada.",
    );
    return;
  }

  // Cargar proveedores activos
  let proveedores = [];
  try {
    const resProv = await fetch(
      "backend/recepcion/inventario.php?accion=proveedores",
      { credentials: "same-origin" },
    );
    const jsonProv = await resProv.json();
    if (jsonProv.success && Array.isArray(jsonProv.data)) {
      proveedores = jsonProv.data;
    }
  } catch (e) {
    console.warn("Error al cargar proveedores:", e);
  }

  const folioPadded = String(s.id_solicitud).padStart(4, "0");
  const dHoy = new Date();
  const hoyStr = `${dHoy.getFullYear()}-${String(dHoy.getMonth() + 1).padStart(2, "0")}-${String(dHoy.getDate()).padStart(2, "0")}`;
  const cantSolicitada = Number(s.cantidad_solicitada || 0);
  const unidad = s.unidad_medida || "unidades";

  let provOptionsHtml = "";
  let provNoticeHtml = "";
  const hayProveedores = Array.isArray(proveedores) && proveedores.length > 0;

  if (hayProveedores) {
    provOptionsHtml = '<option value="">-- Seleccionar Proveedor --</option>';
    proveedores.forEach((p) => {
      const nombreMostrar = p.razon_social || p.nombre_comercial || p.nombre || "Proveedor";
      const rutMostrar = p.rut ? ` (RUT: ${escapeHTML(p.rut)})` : "";
      provOptionsHtml += `<option value="${escapeHTML(String(p.id_proveedor))}">${escapeHTML(nombreMostrar)}${rutMostrar}</option>`;
    });
  } else {
    provOptionsHtml = '<option value="" disabled selected>⚠️ Sin proveedores registrados en la base de datos</option>';
    provNoticeHtml = `
      <div style="margin-top:6px;padding:10px 12px;background:var(--color-washi-light,#fbf9f4);border-left:3px solid var(--color-gold,#b28a4a);border-radius:4px;font-size:0.80rem;color:var(--color-sumi,#1d1d1b);line-height:1.45;">
        <strong style="color:var(--color-gold-deep,#967339);display:block;margin-bottom:2px;">Aviso de Trazabilidad Farmacéutica:</strong>
        La tabla <code>proveedores</code> no contiene registros activos en la base de datos local (<code>petland_produccion</code>). Para registrar una recepción física oficial y asociar el lote al laboratorio distribuidor, se requiere incorporar proveedores en el sistema.
      </div>
    `;
  }

  const bodyHtml = `
        <form id="form-registrar-recepcion" onsubmit="validarYConfirmarRecepcion(event, ${s.id_solicitud})">
            <div style="display:flex;flex-direction:column;gap:14px">
                <!-- Tarjeta Resumen de la Solicitud Aprobada -->
                <div class="recep-client-modal-card" style="background:var(--color-washi-light,#fbf9f4);border-left:4px solid var(--color-koke,#65745a);">
                    <div style="display:flex;flex-direction:column;gap:4px">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <span style="font-family:var(--font-mono, monospace);font-size:0.75rem;font-weight:700;padding:2px 8px;background:var(--color-sumi,#1d1d1b);color:#fff;border-radius:4px;">SOLICITUD #${folioPadded}</span>
                            <span style="font-family:var(--font-mono, monospace);font-size:0.75rem;font-weight:700;padding:2px 6px;background:var(--color-washi,#f3eee4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:4px;color:var(--color-sumi)">SKU: ${escapeHTML(s.sku)}</span>
                            <span class="badge badge-stock-normal" style="font-weight:700">Aprobada</span>
                        </div>
                        <h4 style="margin:4px 0 2px 0;font-family:var(--font-serif);font-size:1.15rem;color:var(--color-sumi,#1d1d1b)">${escapeHTML(s.nombre_producto)}</h4>
                        <div style="font-size:0.82rem;color:var(--color-muted,#7c766e);line-height:1.4">
                            Cantidad autorizada: <strong>${cantSolicitada} ${escapeHTML(unidad)}</strong> · Prioridad: <strong>${escapeHTML(s.prioridad || "Alta")}</strong>
                        </div>
                    </div>
                </div>

                <div id="rec-feedback-error" style="display:none;padding:10px 14px;background:var(--color-vermilion-soft,#fdf2f0);color:var(--color-vermilion,#c63c32);border:1px solid rgba(198,60,50,0.25);border-radius:6px;font-size:0.85rem;font-weight:600;"></div>

                <!-- Formulario de Recepción -->
                <div class="form-grid">
                    <div class="form-group full-width">
                        <label for="rec-proveedor">Proveedor de la Mercadería <span style="color:var(--color-vermilion)">*</span></label>
                        <select id="rec-proveedor" class="form-control" ${hayProveedores ? "required" : "disabled"} style="background:#fff;">
                            ${provOptionsHtml}
                        </select>
                        ${provNoticeHtml}
                    </div>

                    <div class="form-group">
                        <label for="rec-numero-lote">Número de Lote Físico <span style="color:var(--color-vermilion)">*</span></label>
                        <input type="text" id="rec-numero-lote" class="form-control" placeholder="Ej: ATB-260918-01" maxlength="50" required>
                    </div>

                    <div class="form-group">
                        <label for="rec-cantidad-recibida">Cantidad Recibida (${escapeHTML(unidad)}) <span style="color:var(--color-vermilion)">*</span></label>
                        <input type="number" id="rec-cantidad-recibida" class="form-control" value="${cantSolicitada}" min="1" max="10000" step="1" required>
                    </div>

                    <div class="form-group">
                        <label for="rec-fecha-ingreso">Fecha de Ingreso / Recepción <span style="color:var(--color-vermilion)">*</span></label>
                        <input type="date" id="rec-fecha-ingreso" class="form-control" value="${hoyStr}" required>
                    </div>

                    <div class="form-group">
                        <label for="rec-fecha-vencimiento">Fecha de Vencimiento <span style="color:var(--color-vermilion)">*</span></label>
                        <input type="date" id="rec-fecha-vencimiento" class="form-control" required>
                    </div>

                    <div class="form-group full-width">
                        <label for="rec-observaciones">Observaciones de Recepción / Almacenamiento</label>
                        <textarea id="rec-observaciones" class="form-control" rows="2" maxlength="1000" placeholder="Ej: Mercadería recibida conforme a solicitud #${folioPadded}. Producto en óptimas condiciones térmicas.">Recepción de mercadería correspondiente a solicitud #${folioPadded}.</textarea>
                    </div>
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Cancelar
        </button>
        <button type="submit" id="btn-submit-recepcion" form="form-registrar-recepcion" class="btn btn-primary" ${!hayProveedores ? "disabled title='Debe existir al menos un proveedor registrado en el sistema para recibir mercadería'" : ""}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" pointer-events="none"><polyline points="20 6 9 17 4 12"/></svg>
            Continuar recepción
        </button>
    `;

  abrirModal(
    `Registrar Recepción — Solicitud #${folioPadded}`,
    bodyHtml,
    footerHtml,
    false,
    "GESTIÓN DE COMPRAS Y FARMACIA ／ PET LAND",
  );

  if (typeof initPetLandDatePicker === "function") {
    initPetLandDatePicker("rec-fecha-ingreso");
    initPetLandDatePicker("rec-fecha-vencimiento", { minDate: hoyStr });
  }
}

function validarYConfirmarRecepcion(event, idSolicitud) {
  if (event && event.preventDefault) event.preventDefault();

  const errBox = document.getElementById("rec-feedback-error");
  if (errBox) {
    errBox.style.display = "none";
    errBox.textContent = "";
  }

  const s = solicitudesAprobadasCache.find(
    (x) => Number(x.id_solicitud) === Number(idSolicitud),
  );
  if (!s) {
    mostrarRespuestaModal(
      "Error",
      "No se encontró la información de la solicitud aprobada.",
    );
    return;
  }

  const idProveedor = parseInt(
    document.getElementById("rec-proveedor")?.value || "0",
    10,
  );
  const numeroLote =
    document.getElementById("rec-numero-lote")?.value?.trim() || "";
  const fechaIngreso =
    document.getElementById("rec-fecha-ingreso")?.value || "";
  const fechaVencimiento =
    document.getElementById("rec-fecha-vencimiento")?.value || "";
  const rawCant =
    document.getElementById("rec-cantidad-recibida")?.value?.trim() || "";
  const cantidadRecibida = parseInt(rawCant, 10);
  const obs = document.getElementById("rec-observaciones")?.value?.trim() || "";

  if (!idProveedor || idProveedor <= 0) {
    if (errBox) {
      errBox.textContent = "Debe seleccionar un proveedor válido.";
      errBox.style.display = "block";
    }
    document.getElementById("rec-proveedor")?.focus();
    return;
  }

  if (!numeroLote) {
    if (errBox) {
      errBox.textContent = "El número de lote es obligatorio.";
      errBox.style.display = "block";
    }
    document.getElementById("rec-numero-lote")?.focus();
    return;
  }

  if (!fechaIngreso || !fechaVencimiento) {
    if (errBox) {
      errBox.textContent =
        "Debe ingresar fechas válidas de ingreso y vencimiento.";
      errBox.style.display = "block";
    }
    return;
  }

  if (fechaVencimiento < fechaIngreso) {
    if (errBox) {
      errBox.textContent =
        "La fecha de vencimiento no puede ser anterior a la fecha de ingreso.";
      errBox.style.display = "block";
    }
    document.getElementById("rec-fecha-vencimiento")?.focus();
    return;
  }

  if (rawCant === "" || isNaN(cantidadRecibida) || cantidadRecibida <= 0) {
    if (errBox) {
      errBox.textContent =
        "Por favor ingrese una cantidad recibida válida mayor a 0.";
      errBox.style.display = "block";
    }
    document.getElementById("rec-cantidad-recibida")?.focus();
    return;
  }

  const payload = {
    accion: "registrar_recepcion",
    id_solicitud: idSolicitud,
    id_proveedor: idProveedor,
    numero_lote: numeroLote,
    fecha_ingreso: fechaIngreso,
    fecha_vencimiento: fechaVencimiento,
    cantidad_recibida: cantidadRecibida,
    observaciones: obs,
  };

  const folioPadded = String(idSolicitud).padStart(4, "0");
  const nombreProducto = s.nombre_producto || "Producto";
  const unidad = s.unidad_medida || "unidades";

  // Modal de Confirmación Institucional
  const bodyConfirm = `
        <div style="padding: 10px 0; text-align: center;">
            <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(101, 116, 90, 0.12); border: 1.5px solid rgba(101, 116, 90, 0.3); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px;">
                <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-koke, #65745a)" stroke-width="2" width="24" height="24"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
            </div>
            <p style="font-size: 1.05rem; font-weight: 700; color: var(--color-sumi,#1d1d1b); margin-bottom: 6px;">
                ¿Confirmar recepción de mercadería?
            </p>
            <p style="font-size: 0.88rem; color: var(--color-muted,#7c766e); line-height: 1.5;">
                Se registrarán <strong>${cantidadRecibida} ${escapeHTML(unidad)}</strong> de <strong>${escapeHTML(nombreProducto)}</strong> con lote <strong><code>${escapeHTML(numeroLote)}</code></strong> y se actualizará el stock disponible en farmacia.
            </p>
        </div>
    `;

  const footerConfirm = `
        <div style="display: flex; justify-content: center; align-items: center; gap: 10px; width: 100%; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" onclick="abrirModalRegistrarRecepcion(${idSolicitud})">
                Cancelar
            </button>
            <button type="button" id="btn-confirmar-recepcion-final" class="btn btn-primary" onclick="ejecutarRecepcionMercaderia(${idSolicitud}, ${JSON.stringify(payload).replace(/"/g, "&quot;")})">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><polyline points="20 6 9 17 4 12"/></svg>
                Confirmar recepción
            </button>
        </div>
    `;

  abrirModal(
    `Confirmar Recepción #${folioPadded}`,
    bodyConfirm,
    footerConfirm,
    false,
    "RECEPCIÓN DE MERCADERÍA ／ PET LAND",
  );
}

let isRecepcionandoMercaderia = false;

async function ejecutarRecepcionMercaderia(idSolicitud, payload) {
  if (isRecepcionandoMercaderia) return;
  isRecepcionandoMercaderia = true;

  const btnConfirm = document.getElementById("btn-confirmar-recepcion-final");
  if (btnConfirm) {
    btnConfirm.disabled = true;
    btnConfirm.innerHTML = `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin" style="margin-right:6px">
                <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
            </svg>
            Registrando recepción...
        `;
  }

  try {
    const response = await fetch("backend/recepcion/inventario.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const json = await response.json().catch(() => null);

    if (!response.ok || !json || !json.success) {
      const errorMsg =
        json?.message || "No fue posible registrar la recepción de mercadería.";
      mostrarRespuestaModal("Error en Recepción", errorMsg);
      if (typeof showRecepToast === "function") {
        showRecepToast(errorMsg, "error");
      }
      return;
    }

    // Éxito:
    const folioPadded = String(idSolicitud).padStart(4, "0");
    const cantRecibida = payload.cantidad_recibida;
    const loteStr = payload.numero_lote;

    if (typeof showRecepToast === "function") {
      showRecepToast(
        `Recepción de solicitud #${folioPadded} completada exitosamente`,
        "success",
      );
    }

    // Recargar inventario, lotes y lista de pendientes
    await cargarInventario();

    mostrarRespuestaModal(
      "Recepción Registrada Exitosamente",
      `Se ha registrado el ingreso físico de <strong>${escapeHTML(String(cantRecibida))} unidades</strong> correspondiente a la <strong>Solicitud #${folioPadded}</strong>.<br><br>
            <strong>Resumen de Operación:</strong><br>
            • Lote asignado: <code>${escapeHTML(loteStr)}</code><br>
            • Estado de solicitud: <span class="badge badge-stock-normal">Recibida</span><br>
            • Stock en sistema: <strong>Actualizado automáticamente</strong><br><br>
            El producto ya se encuentra disponible para venta y prescripción clínica en farmacia.`,
    );
  } catch (err) {
    console.error("Error al registrar recepción:", err);
    mostrarRespuestaModal(
      "Error de Conexión",
      "Ocurrió un error de red al intentar registrar la recepción en el servidor.",
    );
  } finally {
    isRecepcionandoMercaderia = false;
  }
}

// ── Estado de Filtros Temporales para Reportes (Fase 12.3) ───────────────────
let repFiltroPeriodo = "mes";
let repFechaDesde = "";
let repFechaHasta = "";

function cambiarPeriodoReportes() {
  const sel = document.getElementById("rep-periodo-select");
  const customWrap = document.getElementById("rep-fechas-custom-wrap");
  if (!sel) return;

  const val = sel.value;
  repFiltroPeriodo = val;

  if (val === "personalizado") {
    if (customWrap) {
      customWrap.style.display = "inline-flex";
      const inputDesde = document.getElementById("rep-fecha-desde");
      const inputHasta = document.getElementById("rep-fecha-hasta");
      if (inputDesde && !inputDesde.value) {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        inputDesde.value = `${y}-${m}-01`;
      }
      if (inputHasta && !inputHasta.value) {
        const d = new Date();
        const y = d.getFullYear();
        const m = d.getMonth() + 1;
        const lastDay = new Date(y, m, 0).getDate();
        inputHasta.value = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
      }
      if (typeof initPetLandDatePicker === "function") {
        initPetLandDatePicker("rep-fecha-desde");
        initPetLandDatePicker("rep-fecha-hasta");
      }
    }
  } else {
    if (customWrap) {
      customWrap.style.display = "none";
    }
    cargarReportes();
  }
}

function restablecerFiltrosReportes() {
  const sel = document.getElementById("rep-periodo-select");
  const customWrap = document.getElementById("rep-fechas-custom-wrap");
  const inputDesde = document.getElementById("rep-fecha-desde");
  const inputHasta = document.getElementById("rep-fecha-hasta");

  if (sel) sel.value = "mes";
  repFiltroPeriodo = "mes";
  repFechaDesde = "";
  repFechaHasta = "";

  if (inputDesde) inputDesde.value = "";
  if (inputHasta) inputHasta.value = "";
  if (customWrap) customWrap.style.display = "none";

  cargarReportes();
}

function exportarReporteCSV() {
  try {
    const sel = document.getElementById("rep-periodo-select");
    const periodo = sel ? sel.value : repFiltroPeriodo;
    const params = new URLSearchParams({ accion: "exportar_csv", periodo });

    if (periodo === "personalizado") {
      const elDesde = document.getElementById("rep-fecha-desde");
      const elHasta = document.getElementById("rep-fecha-hasta");
      const fDesde = elDesde ? elDesde.value.trim() : repFechaDesde;
      const fHasta = elHasta ? elHasta.value.trim() : repFechaHasta;

      if (!fDesde || !fHasta) {
        showRecepToast("Selecciona un rango de fechas válido antes de exportar.", "warning");
        return;
      }
      if (fDesde > fHasta) {
        showRecepToast("La fecha inicial no puede ser posterior a la fecha final.", "warning");
        return;
      }
      params.set("fecha_desde", fDesde);
      params.set("fecha_hasta", fHasta);
    }

    const link = document.createElement("a");
    link.href = `backend/recepcion/reportes.php?${params.toString()}`;
    link.setAttribute("download", "");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showRecepToast("Descargando reporte en formato CSV...", "info");
  } catch (err) {
    console.error("Error al exportar CSV:", err);
    showRecepToast("Error al exportar el reporte CSV.", "error");
  }
}

function imprimirReporteRecepcion() {
  document.body.classList.remove("imprimiendo-comprobante");
  const elFecha = document.getElementById("report-print-emit-date");
  if (elFecha) {
    const hoy = new Date();
    const fFmt = hoy.toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const hFmt = hoy.toLocaleTimeString("es-CL", {
      hour: "2-digit",
      minute: "2-digit",
    });
    elFecha.textContent = `Fecha de emisión: ${fFmt} ${hFmt} hrs`;
  }
  window.print();
}

const exportarReportesRecepcion = imprimirReporteRecepcion;

let isCargandoReportes = false;

async function cargarReportes(event) {
  if (isCargandoReportes) return;
  const btn =
    document.getElementById("btn-actualizar-reportes") ||
    (event && event.currentTarget);
  const originalHtml = btn ? btn.innerHTML : null;

  const sel = document.getElementById("rep-periodo-select");
  const periodo = sel ? sel.value : repFiltroPeriodo;
  repFiltroPeriodo = periodo;

  const params = new URLSearchParams();
  params.set("periodo", periodo);

  if (periodo === "personalizado") {
    const elDesde = document.getElementById("rep-fecha-desde");
    const elHasta = document.getElementById("rep-fecha-hasta");
    const fDesde = elDesde ? elDesde.value.trim() : "";
    const fHasta = elHasta ? elHasta.value.trim() : "";

    if (!fDesde || !fHasta) {
      showRecepToast("Por favor selecciona las fechas Desde y Hasta.", "warning");
      return;
    }

    if (fDesde > fHasta) {
      showRecepToast("La fecha inicial no puede ser posterior a la fecha final.", "warning");
      return;
    }

    repFechaDesde = fDesde;
    repFechaHasta = fHasta;
    params.set("fecha_desde", fDesde);
    params.set("fecha_hasta", fHasta);
  }

  if (btn) {
    isCargandoReportes = true;
    btn.disabled = true;
    btn.innerHTML = `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin-smooth 0.8s linear infinite; display: inline-block; vertical-align: middle;">
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            Actualizando...
        `;
  }

  try {
    const res = await fetch(`backend/recepcion/reportes.php?${params.toString()}`, {
      credentials: "same-origin",
    });
    const json = await res.json();

    if (!json.success || !json.data) {
      throw new Error(json.message || "Error al consultar reportes");
    }

    const { kpis, citas_estado, medios_pago, prestaciones_clinicas, periodo: infoPeriodo } =
      json.data;

    // Actualizar badge y membrete de impresión de período
    if (infoPeriodo) {
      const badgeTxt = document.getElementById("rep-periodo-badge-txt");
      if (badgeTxt) {
        badgeTxt.textContent = `Período: ${infoPeriodo.etiqueta}`;
      }

      const printPeriodo = document.getElementById("report-print-periodo");
      if (printPeriodo) {
        if (infoPeriodo.fecha_desde && infoPeriodo.fecha_hasta) {
          printPeriodo.textContent = `Período: ${infoPeriodo.etiqueta} (${infoPeriodo.fecha_desde} al ${infoPeriodo.fecha_hasta})`;
        } else {
          printPeriodo.textContent = `Período: ${infoPeriodo.etiqueta}`;
        }
      }
    }

    // 1. KPIs Globales
    const elCitas = document.getElementById("rep-citas-total");
    const elCli = document.getElementById("rep-clientes-totales");
    const elRec = document.getElementById("rep-ingresos-total");
    const elPend = document.getElementById("rep-pagos-pendientes");

    if (elCitas) elCitas.textContent = String(kpis.total_citas ?? 0);
    if (elCli) elCli.textContent = String(kpis.total_clientes ?? 0);
    if (elRec)
      elRec.textContent = `$${Number(kpis.total_recaudado ?? 0).toLocaleString("es-CL")}`;
    if (elPend) elPend.textContent = String(kpis.pagos_pendientes ?? 0);

    // 2. Distribución de Estados de Citas Médicas
    if (citas_estado) {
      const comp = citas_estado.completadas || { cantidad: 0, porcentaje: 0 };
      const pend = citas_estado.pendientes_confirmadas || {
        cantidad: 0,
        porcentaje: 0,
      };
      const reprog = citas_estado.reprogramadas || {
        cantidad: 0,
        porcentaje: 0,
      };
      const canc = citas_estado.canceladas || { cantidad: 0, porcentaje: 0 };

      const elTxtComp = document.getElementById("rep-bar-completadas-txt");
      const elFillComp = document.getElementById("rep-bar-completadas-fill");
      const elTxtPend = document.getElementById("rep-bar-pendientes-txt");
      const elFillPend = document.getElementById("rep-bar-pendientes-fill");
      const elTxtReprog = document.getElementById("rep-bar-reprogramadas-txt");
      const elFillReprog = document.getElementById("rep-bar-reprogramadas-fill");
      const elTxtCanc = document.getElementById("rep-bar-canceladas-txt");
      const elFillCanc = document.getElementById("rep-bar-canceladas-fill");

      if (elTxtComp)
        elTxtComp.textContent = `${comp.cantidad} (${comp.porcentaje}%)`;
      if (elFillComp) elFillComp.style.width = `${comp.porcentaje}%`;

      if (elTxtPend)
        elTxtPend.textContent = `${pend.cantidad} (${pend.porcentaje}%)`;
      if (elFillPend) elFillPend.style.width = `${pend.porcentaje}%`;

      if (elTxtReprog)
        elTxtReprog.textContent = `${reprog.cantidad} (${reprog.porcentaje}%)`;
      if (elFillReprog) elFillReprog.style.width = `${reprog.porcentaje}%`;

      if (elTxtCanc)
        elTxtCanc.textContent = `${canc.cantidad} (${canc.porcentaje}%)`;
      if (elFillCanc) elFillCanc.style.width = `${canc.porcentaje}%`;
    }

    // 3. Balance de Medios de Pago
    if (medios_pago) {
      const tarj = medios_pago.tarjeta || { total: 0, porcentaje: 0 };
      const transf = medios_pago.transferencia || { total: 0, porcentaje: 0 };
      const efec = medios_pago.efectivo || { total: 0, porcentaje: 0 };

      const elTxtTarj = document.getElementById("rep-bar-tarjeta-txt");
      const elFillTarj = document.getElementById("rep-bar-tarjeta-fill");
      const elTxtTrans = document.getElementById("rep-bar-transferencia-txt");
      const elFillTrans = document.getElementById("rep-bar-transferencia-fill");
      const elTxtEfec = document.getElementById("rep-bar-efectivo-txt");
      const elFillEfec = document.getElementById("rep-bar-efectivo-fill");

      if (elTxtTarj)
        elTxtTarj.textContent = `$${Number(tarj.total).toLocaleString("es-CL")} (${tarj.porcentaje}%)`;
      if (elFillTarj) elFillTarj.style.width = `${tarj.porcentaje}%`;

      if (elTxtTrans)
        elTxtTrans.textContent = `$${Number(transf.total).toLocaleString("es-CL")} (${transf.porcentaje}%)`;
      if (elFillTrans) elFillTrans.style.width = `${transf.porcentaje}%`;

      if (elTxtEfec)
        elTxtEfec.textContent = `$${Number(efec.total).toLocaleString("es-CL")} (${efec.porcentaje}%)`;
      if (elFillEfec) elFillEfec.style.width = `${efec.porcentaje}%`;
    }

    // 4. Prestaciones Clínicas Reales
    const prestacionesEl = document.getElementById(
      "rep-prestaciones-container",
    );
    if (prestacionesEl) {
      if (
        Array.isArray(prestaciones_clinicas) &&
        prestaciones_clinicas.length > 0
      ) {
        prestacionesEl.innerHTML = prestaciones_clinicas
          .map(
            (p) => `
            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.8rem; padding: 6px 0; border-bottom: 1px dashed var(--color-suna-light);">
              <span>${escapeHTML(p.icono || "🩺")} ${escapeHTML(p.nombre_servicio)}</span>
              <strong style="color: var(--color-sumi);">${Number(p.total_citas)} ${p.total_citas === 1 ? "cita" : "citas"}</strong>
            </div>
          `,
          )
          .join("");
      } else {
        prestacionesEl.innerHTML = `
          <div style="text-align: center; padding: 14px; color: var(--color-muted); font-size: 0.8rem;">
            No hay prestaciones registradas en el período.
          </div>
        `;
      }
    }

    // Actualizar fecha para impresión
    const elFecha = document.getElementById("report-print-emit-date");
    if (elFecha) {
      const hoy = new Date();
      const fFmt = hoy.toLocaleDateString("es-CL", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
      const hFmt = hoy.toLocaleTimeString("es-CL", {
        hour: "2-digit",
        minute: "2-digit",
      });
      elFecha.textContent = `Fecha de emisión: ${fFmt} ${hFmt} hrs`;
    }

    if (event) {
      showRecepToast("Métricas y balance actualizados correctamente.", "info");
    }
  } catch (e) {
    console.error("Error al cargar reportes de recepción:", e);
    if (event) {
      showRecepToast(
        "Error al actualizar los reportes. Revisa tu conexión.",
        "error",
      );
    }
  } finally {
    isCargandoReportes = false;
    if (btn) {
      btn.disabled = false;
      if (originalHtml) {
        btn.innerHTML = originalHtml;
      } else {
        btn.innerHTML = `
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="23 4 23 10 17 10" />
                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                    </svg>
                    Actualizar
                `;
      }
    }
  }
}

// ── Exportación Global para Handlers ──────────────────────────────────────────
window.validarRutChilenoFront = validarRutChilenoFront;
window.formatearRutChilenoFront = formatearRutChilenoFront;
window.handleRutInputBlur = handleRutInputBlur;
window.mostrarAlertaModal = mostrarAlertaModal;
window.cambiarSeccionRecepcionista = cambiarSeccionRecepcionista;
window.abrirModal = abrirModal;
window.cerrarModal = cerrarModal;
window.mostrarRespuestaModal = mostrarRespuestaModal;
window.abrirModalCita = abrirModalCita;
window.abrirModalReprogramar = abrirModalReprogramar;
window.ejecutarReprogramarCita = ejecutarReprogramarCita;
window.abrirModalCancelar = abrirModalCancelar;
window.ejecutarCancelarCita = ejecutarCancelarCita;
window.confirmarCitaRecep = confirmarCitaRecep;
window.marcarLlegadaCitaRecep = marcarLlegadaCitaRecep;
window.abrirModalNuevoCliente = abrirModalNuevoCliente;
window.ejecutarCrearCliente = ejecutarCrearCliente;
window.abrirModalEditarCliente = abrirModalEditarCliente;
window.ejecutarEditarCliente = ejecutarEditarCliente;
window.abrirModalVerCliente = abrirModalVerCliente;
window.abrirModalVerMascotasDesdeCliente = abrirModalVerMascotasDesdeCliente;
window.abrirModalVerMascota = abrirModalVerMascota;
window.abrirModalEditarMascota = abrirModalEditarMascota;
window.ejecutarEditarMascota = ejecutarEditarMascota;
window.abrirModalVerMascotaDesdeCliente = abrirModalVerMascotaDesdeCliente;
window.abrirSubModal = abrirSubModal;
window.cerrarSubModal = cerrarSubModal;
window.abrirModalRegistrarPago = abrirModalRegistrarPago;
window.ejecutarRegistrarPago = ejecutarRegistrarPago;
window.abrirModalDetallePago = abrirModalDetallePago;
window.poblarMascotasPago = poblarMascotasPago;
window.actualizarMontoSugerido = actualizarMontoSugerido;
window.verTutorDesdeMascota = verTutorDesdeMascota;
window.verMascotasDesdeCliente = verMascotasDesdeCliente;
window.toggleEdicionPerfil = toggleEdicionPerfil;
window.limpiarFiltrosCitas = limpiarFiltrosCitas;
window.limpiarFiltrosClientes = limpiarFiltrosClientes;
window.cargarClientes = cargarClientes;
window.limpiarFiltrosMascotas = limpiarFiltrosMascotas;
window.cargarMascotas = cargarMascotas;
window.limpiarFiltrosPagos = limpiarFiltrosPagos;
window.limpiarFiltrosDisponibilidad = limpiarFiltrosDisponibilidad;
window.cargarDisponibilidad = cargarDisponibilidad;
window.navegarFechaDisponibilidad = navegarFechaDisponibilidad;
window.irAHoyDisponibilidad = irAHoyDisponibilidad;
window.filtrarInventario = filtrarInventario;
window.limpiarFiltrosInventario = limpiarFiltrosInventario;
window.exportarReportesRecepcion = exportarReportesRecepcion;
window.exportarReporteCSV = exportarReporteCSV;
window.imprimirReporteRecepcion = imprimirReporteRecepcion;
window.cargarReportes = cargarReportes;
window.cambiarPeriodoReportes = cambiarPeriodoReportes;
window.restablecerFiltrosReportes = restablecerFiltrosReportes;
window.seleccionarHorarioParaAgendar = seleccionarHorarioParaAgendar;
window.cerrarSesionRecepcionista = cerrarSesionRecepcionista;
window.toggleNotificacionesRecepcionista = toggleNotificacionesRecepcionista;
window.cerrarNotificacionesRecepcionista = cerrarNotificacionesRecepcionista;
window.marcarNotificacionesLeidasRecepcionista =
  marcarNotificacionesLeidasRecepcionista;
window.confirmarLimpiarLeidasRecepcionista =
  confirmarLimpiarLeidasRecepcionista;
window.ejecutarLimpiarLeidasRecepcionista = ejecutarLimpiarLeidasRecepcionista;
window.showRecepToast = showRecepToast;
// ═════════════════════════════════════════════════════════════════════
// POLLING AUTOMÁTICO DE MENSAJES DE CONTACTO (RECEPCIÓN - 12s)
// ═════════════════════════════════════════════════════════════════════
let recepContactPollingTimer = null;
let recepKnownMessageIds = new Set();
let recepKnownCitaIds = new Set();
let recepContactPollingInitialized = false;
let recepCitaPollingInitialized = false;

async function checkNewContactMessagesRecep() {
  try {
    const [resMsg, resCitas] = await Promise.all([
      fetch("backend/admin/mensajes.php", { credentials: "same-origin" }).catch(
        () => null,
      ),
      fetch("backend/recepcion/citas.php", {
        credentials: "same-origin",
      }).catch(() => null),
    ]);

    if (resMsg && resMsg.ok) {
      const json = await resMsg.json().catch(() => null);
      if (json && json.success && Array.isArray(json.data)) {
        const mensajes = json.data;
        const pendientes = mensajes.filter(
          (m) =>
            String(m.estado || "pendiente")
              .toLowerCase()
              .trim() === "pendiente",
        );

        const navBadge = document.getElementById("recep-mensajes-badge");
        if (navBadge) {
          if (pendientes.length > 0) {
            navBadge.textContent = String(pendientes.length);
            navBadge.style.display = "inline-flex";
          } else {
            navBadge.style.display = "none";
          }
        }

        if (!recepContactPollingInitialized) {
          mensajes.forEach((m) => {
            const id = String(m.id_mensaje || m.id);
            if (id) recepKnownMessageIds.add(id);
          });
          recepContactPollingInitialized = true;
        } else {
          let newMessagesFound = [];
          mensajes.forEach((m) => {
            const id = String(m.id_mensaje || m.id);
            if (id && !recepKnownMessageIds.has(id)) {
              recepKnownMessageIds.add(id);
              newMessagesFound.push(m);
            }
          });

          if (newMessagesFound.length > 0) {
            newMessagesFound.forEach((newMsg) => {
              const asunto = newMsg.asunto
                ? escapeHTML(newMsg.asunto)
                : "Sin asunto";
              const remitente = newMsg.nombre
                ? escapeHTML(newMsg.nombre)
                : "Remitente";
              if (typeof showRecepToast === "function") {
                showRecepToast(
                  `🔔 Nuevo mensaje de contacto de ${remitente}: "${asunto}"`,
                  "info",
                );
              }
            });
          }
        }
      }
    }

    // Detección de Nuevas Citas para Recepción (independientemente de id_usuario del profesional)
    if (resCitas && resCitas.ok) {
      const jsonC = await resCitas.json().catch(() => null);
      if (jsonC && jsonC.success && Array.isArray(jsonC.data)) {
        const citas = jsonC.data;
        const hoyStr = new Date().toISOString().split("T")[0];

        if (!recepCitaPollingInitialized) {
          // Baseline tick 1: incorporar silenciosamente todas las citas devueltas por citas.php a recepKnownCitaIds
          citas.forEach((c) => {
            const cId = String(c.id_cita || c.id || "");
            if (cId) recepKnownCitaIds.add(cId);

            // Si hay una cita activa existente que no estaba en el cache del dashboard, incorporarla como Cita hoy / Cita pendiente (sin Toast ni 'Nueva cita')
            if (
              cId &&
              (c.estado === "Pendiente" ||
                c.estado === "Confirmada" ||
                c.estado === "Reprogramada" ||
                c.estado === "En atención")
            ) {
              const notifId = `notif-cita-${cId}`;
              const yaExisteInCache =
                Array.isArray(notificacionesRecepCache) &&
                notificacionesRecepCache.some((n) => n.id === notifId);

              if (!yaExisteInCache) {
                const esHoy = c.fecha_cita === hoyStr;
                const fechaFmt =
                  typeof formatearFechaChile === "function"
                    ? formatearFechaChile(c.fecha_cita)
                    : c.fecha_cita;
                const horaFmt = formatHoraSimple(c.hora_cita);
                const tiempoTxt = esHoy
                  ? `${horaFmt} hrs`
                  : `${fechaFmt} · ${horaFmt} hrs`;

                const notifObj = {
                  id: notifId,
                  id_cita: c.id_cita || c.id,
                  titulo: esHoy
                    ? `Cita hoy (${horaFmt})`
                    : `Cita pendiente (${fechaFmt})`,
                  descripcion: `${escapeHTML(c.nombre_mascota || "Mascota")} · Tutor: ${escapeHTML(c.nombre_cliente || "Tutor")}`,
                  tiempo: tiempoTxt,
                  seccion: "seccion-citas",
                  icono: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
                };
                if (!Array.isArray(notificacionesRecepCache))
                  notificacionesRecepCache = [];
                notificacionesRecepCache.push(notifObj);
              }
            }
          });
          recepCitaPollingInitialized = true;
          if (typeof renderRecepTopbarNotifications === "function") {
            renderRecepTopbarNotifications();
          }
        } else {
          // Ticks posteriores: solo citas verdaderamente nuevas creadas DURANTE la sesión activa
          let newCitasFound = [];
          citas.forEach((c) => {
            const cId = String(c.id_cita || c.id || "");
            if (cId && !recepKnownCitaIds.has(cId)) {
              recepKnownCitaIds.add(cId);

              // Regla C: Citas pasadas o completadas/canceladas no se clasifican como 'Nueva cita'
              const esPasada = c.fecha_cita && c.fecha_cita < hoyStr;
              const esEstadoInvalido =
                c.estado === "Completada" || c.estado === "Cancelada";

              if (!esPasada && !esEstadoInvalido) {
                newCitasFound.push(c);
              }
            }
          });

          if (newCitasFound.length > 0) {
            newCitasFound.forEach((nc) => {
              const vet = nc.nombre_veterinario
                ? escapeHTML(nc.nombre_veterinario)
                : "Médico Veterinario";
              const masc = nc.nombre_mascota
                ? escapeHTML(nc.nombre_mascota)
                : "Mascota";
              const srv = nc.nombre_servicio
                ? escapeHTML(nc.nombre_servicio)
                : "Consulta Médica";
              const fec = nc.fecha_cita ? escapeHTML(nc.fecha_cita) : "";
              const hor = nc.hora_cita
                ? escapeHTML(String(nc.hora_cita).substring(0, 5))
                : "";
              if (typeof showRecepToast === "function") {
                showRecepToast(
                  `📅 Nueva cita agendada:\n${vet}\n${masc} · ${srv}${fec ? "\n" + fec + (hor ? " — " + hor : "") : ""}`,
                  "info",
                );
              }

              const notifId = `notif-cita-${nc.id_cita || nc.id}`;
              const notifObj = {
                id: notifId,
                id_cita: nc.id_cita || nc.id,
                titulo: `Nueva cita (${formatHoraSimple(nc.hora_cita)})`,
                descripcion: `${escapeHTML(nc.nombre_mascota || "Mascota")} · ${escapeHTML(nc.nombre_servicio || "Consulta")}`,
                tiempo: nc.fecha_cita
                  ? `${nc.fecha_cita} ${formatHoraSimple(nc.hora_cita)}`
                  : `${formatHoraSimple(nc.hora_cita)} hrs`,
                seccion: "seccion-citas",
                icono: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
              };

              const yaExisteInCache =
                Array.isArray(notificacionesRecepCache) &&
                notificacionesRecepCache.some((n) => n.id === notifId);
              if (!yaExisteInCache) {
                if (!Array.isArray(notificacionesRecepCache))
                  notificacionesRecepCache = [];
                notificacionesRecepCache.unshift(notifObj);
              }

              const dynamic = getRecepDynamicNotifs();
              if (!dynamic.some((n) => n.id === notifId)) {
                dynamic.unshift(notifObj);
                saveRecepDynamicNotifs(dynamic);
              }
            });

            if (typeof renderRecepTopbarNotifications === "function") {
              renderRecepTopbarNotifications();
            }
          }
        }
      }
    }
  } catch (e) {
    // Silencioso ante errores de red
  }
}

function startRecepContactMessagesPolling() {
  if (recepContactPollingTimer) return;
  checkNewContactMessagesRecep();
  recepContactPollingTimer = setInterval(checkNewContactMessagesRecep, 12000);
}

// ── 15. CENTRO DE PLANTILLAS RÁPIDAS DE MENSAJERÍA (PORTAPAPELES) ────────────
const PLANTILLAS_MENSAJERIA_RECEPCION = {
  confirmacion_cita: {
    nombre: "Confirmación de Cita Médica",
    canal: "whatsapp",
    texto: `Estimado/a [Nombre Tutor],

Confirmamos la cita médica de su mascota [Nombre Mascota] para el día [Fecha] a las [Hora] hrs en Clínica Veterinaria Pet Land con Dr(a). [Veterinario].

📍 Dirección: Av. Providencia 1234, Providencia, Santiago.
ℹ️ Por favor presentarse con 10 minutos de anticipación.
📞 Para reagendar o realizar consultas, responda a este mensaje o llame al +56 9 8765 4321.

¡Los esperamos!`
  },
  recordatorio_24h: {
    nombre: "Recordatorio 24 Horas Antes",
    canal: "whatsapp",
    texto: `Hola [Nombre Tutor], le recordamos que mañana [Fecha] a las [Hora] hrs está agendada la consulta de [Nombre Mascota] en Clínica Pet Land.

⚠️ Si su atención incluye exámenes en ayunas o sedación, recuerde suspender alimento sólido según las indicaciones previas.
🔄 En caso de requerir reagendar su hora, por favor infórmenos a la brevedad para disponer el horario para otro paciente.`
  },
  retiro_farmacia: {
    nombre: "Aviso de Retiro de Medicamentos",
    canal: "whatsapp",
    texto: `Estimado/a [Nombre Tutor], le informamos que los medicamentos / receta prescrita para [Nombre Mascota] ya se encuentran preparados y listos para retiro en la farmacia de Clínica Veterinaria Pet Land.

🕒 Horario de atención: Lunes a Sábado de 09:00 a 20:00 hrs · Domingo de 10:00 a 16:00 hrs.
Cualquier duda sobre la dosificación, nuestro equipo de recepción y farmacia está a su disposición.`
  },
  alta_paciente: {
    nombre: "Paciente Listo para Alta / Retiro",
    canal: "whatsapp",
    texto: `Estimado/a [Nombre Tutor], nos complace informarle que [Nombre Mascota] ha concluido satisfactoriamente su procedimiento médico y se encuentra despierto(a) y estable en recuperación.

🏥 Ya puede acercarse a nuestras instalaciones para su retiro y para recibir las indicaciones de cuidados post-atención de parte del equipo veterinario.`
  },
  presupuesto_emitido: {
    nombre: "Presupuesto Clínico Emitido",
    canal: "email",
    texto: `Estimado/a [Nombre Tutor],

Le informamos que el presupuesto clínico correspondiente al plan terapéutico de [Nombre Mascota] ha sido generado en Clínica Veterinaria Pet Land.

📋 Puede revisarlo directamente en nuestra recepción o solicitar el envío detallado en PDF respondiendo a este correo.
Quedamos atentos a sus consultas para coordinar los próximos pasos clínicos.`
  },
  control_seguimiento: {
    nombre: "Control y Seguimiento Post-Consulta",
    canal: "whatsapp",
    texto: `Hola [Nombre Tutor], desde Clínica Veterinaria Pet Land queremos saber cómo ha seguido [Nombre Mascota] tras su reciente atención médica.

🩺 ¿Cómo ha respondido a los medicamentos o indicaciones? Recuerde que si nota algún signo de decaimiento o molestia, puede comunicarse directamente con nosotros.`
  }
};

let feedbackTimerPlantilla = null;

function cambiarPlantillaMensaje(clave) {
  const tpl = PLANTILLAS_MENSAJERIA_RECEPCION[clave];
  if (!tpl) return;

  const txtArea = document.getElementById("plantilla-texto");
  const canalSelect = document.getElementById("plantilla-canal");

  if (txtArea) {
    txtArea.value = tpl.texto;
  }
  if (canalSelect && tpl.canal) {
    canalSelect.value = tpl.canal;
  }

  const fb = document.getElementById("plantilla-feedback-msg");
  if (fb) {
    fb.style.display = "none";
    fb.textContent = "";
  }
}

function restaurarPlantillaOriginal() {
  const select = document.getElementById("plantilla-select");
  const clave = select ? select.value : "confirmacion_cita";
  cambiarPlantillaMensaje(clave);
  mostrarFeedbackPlantilla("Texto base de la plantilla restaurado.", "info");
}

function actualizarCanalSugerido(canal) {
  // Función informativa de selección de canal
}

async function copiarPlantillaAlPortapapeles() {
  const txtArea = document.getElementById("plantilla-texto");
  if (!txtArea) return;
  const contenido = txtArea.value;

  if (!contenido || !contenido.trim()) {
    mostrarFeedbackPlantilla("El mensaje está vacío. Escriba o seleccione una plantilla antes de copiar.", "error");
    return;
  }

  const btnCopiar = document.getElementById("btn-copiar-plantilla");
  const textoOriginalBtn = btnCopiar ? btnCopiar.innerHTML : "";

  try {
    let copiadoExitoso = false;

    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(contenido);
      copiadoExitoso = true;
    } else {
      // Fallback para contextos no seguros o navegadores sin Clipboard API
      txtArea.focus();
      txtArea.select();
      copiadoExitoso = document.execCommand("copy");
    }

    if (copiadoExitoso) {
      mostrarFeedbackPlantilla("✓ ¡Plantilla copiada al portapapeles exitosamente! Lista para pegar en WhatsApp o correo.", "success");
      if (btnCopiar) {
        btnCopiar.classList.add("btn-copied-success");
        btnCopiar.innerHTML = `
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right:6px"><polyline points="20 6 9 17 4 12"/></svg>
          ¡Copiado!
        `;
        setTimeout(() => {
          btnCopiar.classList.remove("btn-copied-success");
          btnCopiar.innerHTML = textoOriginalBtn;
        }, 2200);
      }
    } else {
      throw new Error("No se pudo copiar el texto mediante el portapapeles del sistema.");
    }
  } catch (err) {
    console.warn("Fallo al copiar mediante Clipboard API:", err);
    txtArea.focus();
    txtArea.select();
    mostrarFeedbackPlantilla("No fue posible acceder al portapapeles automáticamente. El texto fue seleccionado: presiona Ctrl+C para copiar.", "warning");
  }
}

function mostrarFeedbackPlantilla(mensaje, tipo = "info") {
  const fb = document.getElementById("plantilla-feedback-msg");
  if (!fb) return;

  if (feedbackTimerPlantilla) {
    clearTimeout(feedbackTimerPlantilla);
    feedbackTimerPlantilla = null;
  }

  fb.className = `plantilla-feedback plantilla-feedback-${tipo}`;
  fb.textContent = mensaje;
  fb.style.display = "block";

  feedbackTimerPlantilla = setTimeout(() => {
    if (fb) fb.style.display = "none";
  }, 4500);
}

function initModuloPlantillasMensajeria() {
  const txtArea = document.getElementById("plantilla-texto");
  if (txtArea && !txtArea.value.trim()) {
    cambiarPlantillaMensaje("confirmacion_cita");
  }
}

// ── Inicialización al Cargar el DOM ───────────────────────────────────────────
document.addEventListener("DOMContentLoaded", async () => {
  // 1. Sidebar Toggle Responsive
  const sidebar = document.getElementById("sidebar");
  const toggleBtn = document.getElementById("sidebar-toggle");

  if (toggleBtn && sidebar) {
    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      sidebar.classList.toggle("open");
    });

    document.addEventListener("click", (e) => {
      if (
        window.innerWidth <= 992 &&
        sidebar.classList.contains("open") &&
        !sidebar.contains(e.target) &&
        !toggleBtn.contains(e.target)
      ) {
        sidebar.classList.remove("open");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && sidebar.classList.contains("open")) {
        sidebar.classList.remove("open");
      }
    });
  }

  // 1b. Cierre de Popover de Notificaciones al hacer clic fuera o ESC
  document.addEventListener("click", (e) => {
    const btnVerMascotas = e.target.closest(".btn-ver-mascotas-cliente");
    if (btnVerMascotas) {
      const idCliente = btnVerMascotas.dataset.idCliente;
      const nombre = btnVerMascotas.dataset.nombre || "";
      const rut = btnVerMascotas.dataset.rut || "";
      if (
        idCliente &&
        typeof abrirModalVerMascotasDesdeCliente === "function"
      ) {
        abrirModalVerMascotasDesdeCliente(idCliente, nombre, rut);
      }
    }

    const popover = document.getElementById("recep-notif-popover");
    const notifBtn = document.getElementById("topbar-btn-notif");
    if (
      popover &&
      (popover.classList.contains("active") ||
        popover.classList.contains("open"))
    ) {
      if (
        !popover.contains(e.target) &&
        notifBtn &&
        !notifBtn.contains(e.target)
      ) {
        cerrarNotificacionesRecepcionista();
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const popover = document.getElementById("recep-notif-popover");
      if (
        popover &&
        (popover.classList.contains("active") ||
          popover.classList.contains("open"))
      ) {
        cerrarNotificacionesRecepcionista();
      }
    }
  });

  // 2. Modales: Backdrop dismiss, ESC key y focus trap
  const backdrop = document.getElementById("recep-modal-backdrop");
  const subBackdrop = document.getElementById("recep-submodal-backdrop");

  if (subBackdrop) {
    subBackdrop.addEventListener("click", (e) => {
      if (e.target === subBackdrop) {
        cerrarSubModal();
      }
    });
  }

  if (backdrop) {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        cerrarModal();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (subBackdrop && subBackdrop.classList.contains("open")) {
        if (e.key === "Escape") {
          cerrarSubModal();
          return;
        }
      }

      if (!backdrop.classList.contains("open")) return;

      if (e.key === "Escape") {
        cerrarModal();
        return;
      }

      if (e.key === "Tab") {
        const modalBox = document.getElementById("recep-modal-box");
        if (!modalBox) return;

        const focusableElements = modalBox.querySelectorAll(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );

        if (focusableElements.length === 0) {
          e.preventDefault();
          return;
        }

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    });
  }

  // 3. Responsive resize handler
  window.addEventListener(
    "resize",
    () => {
      if (window.innerWidth > 992 && sidebar) {
        sidebar.classList.remove("open");
      }
    },
    { passive: true },
  );

  isRestoringScrollRecep = true;

  // Hash listener para navegación con botones atrás/adelante del navegador
  window.addEventListener("hashchange", () => {
    if (isRestoringScrollRecep) return;
    const hash = (window.location.hash || "").replace("#", "").trim();
    if (hash) {
      cambiarSeccionRecepcionista(hash);
    }
  });

  // 4. Inicializar Event Listeners de formularios y filtros
  initEventListeners();

  // 4b. Manejo del Dropdown de Perfil en Topbar
  const profileBtn = document.getElementById("recep-profile-btn");
  const profileMenu = document.getElementById("recep-profile-menu");
  const menuPerfilItem = document.getElementById("recep-menu-perfil");
  const menuLogoutItem = document.getElementById("recep-menu-logout");

  if (profileBtn && profileMenu) {
    profileBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = profileMenu.classList.toggle("open");
      profileBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });

    document.addEventListener("click", (e) => {
      if (!profileMenu.contains(e.target) && !profileBtn.contains(e.target)) {
        profileMenu.classList.remove("open");
        profileBtn.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && profileMenu.classList.contains("open")) {
        profileMenu.classList.remove("open");
        profileBtn.setAttribute("aria-expanded", "false");
      }
    });

    if (menuPerfilItem) {
      menuPerfilItem.addEventListener("click", (e) => {
        profileMenu.classList.remove("open");
        profileBtn.setAttribute("aria-expanded", "false");
        cambiarSeccionRecepcionista("seccion-perfil", e);
      });
    }

    if (menuLogoutItem) {
      menuLogoutItem.addEventListener("click", (e) => {
        profileMenu.classList.remove("open");
        profileBtn.setAttribute("aria-expanded", "false");
        cerrarSesionRecepcionista(e);
      });
    }
  }

  // 4c. Inicializar módulo de plantillas de mensajería
  initModuloPlantillasMensajeria();

  // 5. Validar sesión y cargar dashboard para inicializar notificaciones antes del polling
  await verificarSesionRecepcionista();
  await cargarDashboard();

  // 6. Iniciar polling una vez procesadas las notificaciones iniciales del dashboard
  startRecepContactMessagesPolling();

  // 7. Resolver sección inicial garantizada sin parpadeo F5
  const secInicial =
    window.__PETLAND_RECEP_INIT_SEC__ ||
    window.__RECEP_INIT_SEC__ ||
    sessionStorage.getItem("petland_recep_active_section") ||
    localStorage.getItem("petland_recep_active_section") ||
    sessionStorage.getItem("recep_seccion_activa") ||
    localStorage.getItem("recep_seccion_activa") ||
    "seccion-inicio";
  if (secInicial !== "seccion-inicio") {
    const loadPromise = cambiarSeccionRecepcionista(secInicial);
    if (loadPromise) {
      try {
        await loadPromise;
      } catch (e) {}
    }
  }
  restaurarScrollRecepcionista();
});

// ── EXPORTACIONES GLOBALES PARA MANEJADORES EN LÍNEA ────────────────────────
window.abrirModalVerCliente = abrirModalVerCliente;
window.abrirModalVerMascotasDesdeCliente = abrirModalVerMascotasDesdeCliente;
window.abrirModalEditarCliente = abrirModalEditarCliente;
window.abrirModalNuevoCliente = abrirModalNuevoCliente;
window.abrirModalVerMascota = abrirModalVerMascota;
window.abrirModalVerMascotaDesdeCliente = abrirModalVerMascotaDesdeCliente;
window.abrirSubModal = abrirSubModal;
window.cerrarSubModal = cerrarSubModal;
window.verTutorDesdeMascota = verTutorDesdeMascota;
window.verMascotasDesdeCliente = verMascotasDesdeCliente;
window.abrirModalVerLote = abrirModalVerLote;
window.irASolicitudesReposicionRecep = irASolicitudesReposicionRecep;
window.abrirModalSolicitarReposicion = abrirModalSolicitarReposicion;
window.onSelectProductoReposicionChange = onSelectProductoReposicionChange;
window.ejecutarSolicitudReposicion = ejecutarSolicitudReposicion;
window.cargarInventario = cargarInventario;
window.limpiarFiltrosInventario = limpiarFiltrosInventario;
window.cambiarSeccionRecepcionista = cambiarSeccionRecepcionista;
window.abrirModal = abrirModal;
window.cerrarModal = cerrarModal;
window.mostrarRespuestaModal = mostrarRespuestaModal;
window.confirmarLimpiarLeidasRecepcionista =
  confirmarLimpiarLeidasRecepcionista;
window.ejecutarLimpiarLeidasRecepcionista = ejecutarLimpiarLeidasRecepcionista;
window.showRecepToast = showRecepToast;
window.cargarSolicitudesAprobadas = cargarSolicitudesAprobadas;
window.abrirModalRegistrarRecepcion = abrirModalRegistrarRecepcion;
window.validarYConfirmarRecepcion = validarYConfirmarRecepcion;
window.ejecutarRecepcionMercaderia = ejecutarRecepcionMercaderia;
window.cargarServiciosRecepcion = cargarServiciosRecepcion;
window.abrirModalNuevoServicio = abrirModalNuevoServicio;
window.ejecutarGuardarNuevoServicio = ejecutarGuardarNuevoServicio;
window.agendarServicioDesdeCard = agendarServicioDesdeCard;
window.obtenerIconoServicio = obtenerIconoServicio;
window.actualizarMetodoPagoCampos = actualizarMetodoPagoCampos;
window.actualizarCalculoVuelto = actualizarCalculoVuelto;
window.abrirModalNuevaMascota = abrirModalNuevaMascota;
window.ejecutarCrearMascota = ejecutarCrearMascota;
window.previsualizarFotoMascota = previsualizarFotoMascota;
window.actualizarEspeciePreview = actualizarEspeciePreview;
window.abrirModalEditarServicio = abrirModalEditarServicio;
window.ejecutarActualizarServicio = ejecutarActualizarServicio;
window.confirmarDesactivarServicio = confirmarDesactivarServicio;
window.ejecutarDesactivarServicio = ejecutarDesactivarServicio;
window.confirmarReactivarServicio = confirmarReactivarServicio;
window.ejecutarReactivarServicio = ejecutarReactivarServicio;
window.limpiarFiltrosServicios = limpiarFiltrosServicios;
window.programarBusquedaServicios = programarBusquedaServicios;
window.renderizarServiciosFiltrados = renderizarServiciosFiltrados;
window.initPetLandDatePicker = initPetLandDatePicker;
window.initPetLandTimePicker = initPetLandTimePicker;
window.generarOpcionesHorasClinicas = generarOpcionesHorasClinicas;
window.cargarRecordatoriosRecepcion = cargarRecordatoriosRecepcion;
window.limpiarFiltrosRecordatorios = limpiarFiltrosRecordatorios;
window.programarBusquedaRecordatorios = programarBusquedaRecordatorios;
window.actualizarKpiRecordatoriosHoy = actualizarKpiRecordatoriosHoy;
window.programarBusquedaPagos = programarBusquedaPagos;
window.confirmarAnularPago = confirmarAnularPago;
window.alCambiarCitaPago = alCambiarCitaPago;
window.alCambiarClientePago = alCambiarClientePago;
window.renderPacientesRecientesDashboard = renderizarPacientesRecientesDashboard;
window.renderizarRecordatoriosDashboard = renderizarRecordatoriosDashboard;
window.cambiarPlantillaMensaje = cambiarPlantillaMensaje;
window.restaurarPlantillaOriginal = restaurarPlantillaOriginal;
window.actualizarCanalSugerido = actualizarCanalSugerido;
window.copiarPlantillaAlPortapapeles = copiarPlantillaAlPortapapeles;
window.initModuloPlantillasMensajeria = initModuloPlantillasMensajeria;
