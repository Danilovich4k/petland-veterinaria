/**
 * Pet Land — Panel Cliente Script Oficial
 * Control de Navegación SPA, Conexión a Backend PHP/MySQL, Gestión de Mascotas, Citas, Historial y Ficha Clínica.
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
  "seccion-mascotas": "Mis mascotas",
  "seccion-citas": "Mis citas",
  "seccion-agendar": "Agendar hora",
  "seccion-historial": "Historial clínico",
  "seccion-perfil": "Mi perfil",
  "seccion-ficha-mascota": "Ficha clínica",
};

// Estado global reactivo en memoria
let clienteActual = null;
let listaMascotasCliente = [];
let idMascotaFichaActual = 0;

// Helper centralizado para persistencia de la mascota activa seleccionada
function obtenerIdMascotaSeleccionada() {
  if (idMascotaFichaActual > 0) {
    return idMascotaFichaActual;
  }
  if (
    window.__PETLAND_CLIENTE_INIT_PET_ID__ &&
    !isNaN(Number(window.__PETLAND_CLIENTE_INIT_PET_ID__)) &&
    parseInt(window.__PETLAND_CLIENTE_INIT_PET_ID__, 10) > 0
  ) {
    return parseInt(window.__PETLAND_CLIENTE_INIT_PET_ID__, 10);
  }
  try {
    const saved =
      sessionStorage.getItem("petland_cliente_ficha_pet_id") ||
      sessionStorage.getItem("cliente_ficha_pet_id");
    if (saved && !isNaN(Number(saved)) && parseInt(saved, 10) > 0) {
      return parseInt(saved, 10);
    }
  } catch (e) {}
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const qPet = urlParams.get("id_mascota") || urlParams.get("pet");
    if (qPet && !isNaN(Number(qPet)) && parseInt(qPet, 10) > 0) {
      return parseInt(qPet, 10);
    }
  } catch (e) {}
  return 0;
}

function guardarIdMascotaSeleccionada(idMascota) {
  const numId = parseInt(idMascota, 10);
  if (!isNaN(numId) && numId > 0) {
    idMascotaFichaActual = numId;
    window.__PETLAND_CLIENTE_INIT_PET_ID__ = numId;
    try {
      sessionStorage.setItem("petland_cliente_ficha_pet_id", String(numId));
      sessionStorage.setItem("cliente_ficha_pet_id", String(numId));
    } catch (e) {}
  }
}

// Inicializar valor de mascota desde almacenamiento persistente
idMascotaFichaActual = obtenerIdMascotaSeleccionada();

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}
let isRestoringScrollCliente = true;

/**
 * ── 0. HELPER CENTRALIZADO DE PETICIONES JSON CON LOGGING ───────────────────────
 */
async function fetchJsonCliente(url, options = {}) {
  const method = options.method || "GET";
  console.log(`[PetLand][Cliente] ${method}:`, url);

  const resp = await fetch(url, {
    credentials: "same-origin",
    ...options,
  });

  const text = await resp.text();

  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    console.error("[PetLand][Cliente] Respuesta no JSON:", url, text);
    throw new Error(`Respuesta inválida desde ${url}`);
  }

  console.log("[PetLand][Cliente] HTTP:", resp.status, url);
  console.log("[PetLand][Cliente] JSON:", data);

  if (!resp.ok) {
    const errorMsg = (data && data.message) ? data.message : `HTTP ${resp.status} en ${url}`;
    const err = new Error(errorMsg);
    err.data = data;
    err.status = resp.status;
    throw err;
  }

  return data;
}

/**
 * Helper para resolver la sección inicial (Hash URL > SessionStorage > Default 'seccion-inicio')
 */
function obtenerSeccionInicial() {
  const hash = (window.location.hash || "").replace("#", "").trim();
  if (hash) {
    const secId = hash.startsWith("seccion-") ? hash : `seccion-${hash}`;
    if (titulos[secId]) {
      return secId;
    }
  }
  const saved =
    window.__PETLAND_CLIENTE_INIT_SEC__ ||
    window.__INITIAL_CLIENTE_SECTION__ ||
    sessionStorage.getItem("petland_cliente_active_section") ||
    sessionStorage.getItem("cliente_seccion_activa");
  if (saved) {
    const secId = saved.startsWith("seccion-") ? saved : `seccion-${saved}`;
    if (titulos[secId]) {
      return secId;
    }
  }
  return "seccion-inicio";
}

// ── GESTIÓN Y PERSISTENCIA DEL SCROLL PARA RECARGAS CON F5 ──
let scrollSaveTimerCliente = null;
window.addEventListener(
  "scroll",
  () => {
    if (isRestoringScrollCliente) return;
    if (scrollSaveTimerCliente) clearTimeout(scrollSaveTimerCliente);
    scrollSaveTimerCliente = setTimeout(() => {
      if (isRestoringScrollCliente) return;
      try {
        const y = window.scrollY || window.pageYOffset || 0;
        sessionStorage.setItem("petland_cliente_scroll_y", String(y));
      } catch (e) {}
    }, 50);
  },
  { passive: true },
);

function guardarEstadoClienteAntesDeSalir() {
  if (isRestoringScrollCliente) return;
  try {
    const activeSec = document.querySelector(".panel-section.active");
    const secId = activeSec ? activeSec.id : obtenerSeccionInicial();
    sessionStorage.setItem("petland_cliente_active_section", secId);
    sessionStorage.setItem("cliente_seccion_activa", secId);
    const currentPet = idMascotaFichaActual || obtenerIdMascotaSeleccionada();
    if (currentPet > 0) {
      sessionStorage.setItem(
        "petland_cliente_ficha_pet_id",
        String(currentPet),
      );
      sessionStorage.setItem("cliente_ficha_pet_id", String(currentPet));
    }
    const y = window.scrollY || window.pageYOffset || 0;
    sessionStorage.setItem("petland_cliente_scroll_y", String(y));
  } catch (e) {}
}

window.addEventListener("pagehide", guardarEstadoClienteAntesDeSalir);
window.addEventListener("beforeunload", guardarEstadoClienteAntesDeSalir);

function restaurarScrollCliente() {
  try {
    const saved = sessionStorage.getItem("petland_cliente_scroll_y");
    const targetY =
      saved !== null && !isNaN(Number(saved))
        ? Math.max(0, parseInt(saved, 10))
        : 0;

    if (targetY > 0) {
      window.scrollTo({ top: targetY, behavior: "instant" });
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }

    const f5Style = document.getElementById("petland-cliente-f5-style");
    if (f5Style) f5Style.remove();

    setTimeout(() => {
      if (targetY > 0) {
        window.scrollTo({ top: targetY, behavior: "instant" });
      }
      isRestoringScrollCliente = false;
    }, 50);
  } catch (e) {
    isRestoringScrollCliente = false;
  }
}

/**
 * ── 1. NAVEGACIÓN SPA Y CONTROL DE SECCIONES ──────────────────────────────────
 *
 * @param {string} sectionId - ID de la sección (ej: 'seccion-inicio' o 'inicio')
 * @param {Event} [event] - Evento opcional de click
 * @param {number} [targetPetId] - ID opcional de mascota para abrir su ficha médica
 */
function cambiarSeccionCliente(sectionId, event, targetPetId = 0) {
  const isManualClick = Boolean(
    event && typeof event.preventDefault === "function",
  );
  if (isManualClick) {
    event.preventDefault();
    isRestoringScrollCliente = false;
  }
  const f5Style = document.getElementById("petland-cliente-f5-style");
  if (f5Style && (isManualClick || !targetPetId)) {
    f5Style.remove();
  }

  const secIdLimpio = String(sectionId).startsWith("seccion-")
    ? String(sectionId)
    : `seccion-${sectionId}`;
  if (!titulos[secIdLimpio]) {
    return;
  }

  // 1. Ocultar todas las secciones
  const secciones = document.querySelectorAll(".panel-section");
  secciones.forEach((sec) => sec.classList.remove("active"));

  // 2. Activar la sección objetivo
  const targetSec = document.getElementById(secIdLimpio);
  if (targetSec) {
    targetSec.classList.add("active");
  }

  // 3. Actualizar enlaces del sidebar
  const links = document.querySelectorAll(".sidebar-link");
  links.forEach((link) => link.classList.remove("active"));

  const activeLink = document.getElementById(`nav-${secIdLimpio}`);
  if (activeLink) {
    activeLink.classList.add("active");
  }

  // 3b. Actualizar enlaces del topbar
  const hashName = secIdLimpio.replace("seccion-", "");
  const topbarLinks = document.querySelectorAll(".topbar-nav-link");
  topbarLinks.forEach((link) => link.classList.remove("is-active"));
  const activeTopbarLink = document.getElementById(`topbar-link-${hashName}`);
  if (activeTopbarLink) {
    activeTopbarLink.classList.add("is-active");
  }

  // 4. Actualizar título y miga de pan central del topbar
  const titleEl =
    document.getElementById("topbar-title") ||
    document.querySelector(".topbar h1");
  if (titleEl && titulos[secIdLimpio]) {
    titleEl.textContent = titulos[secIdLimpio];
  }
  const breadcrumbCurrentEl = document.getElementById(
    "topbar-breadcrumb-current",
  );
  if (breadcrumbCurrentEl) {
    const nombreSecMap = {
      "seccion-inicio": "INICIO",
      "seccion-mascotas": "MIS MASCOTAS",
      "seccion-citas": "MIS CITAS",
      "seccion-agendar": "AGENDAR HORA",
      "seccion-historial": "HISTORIAL",
      "seccion-perfil": "MI PERFIL",
      "seccion-ficha-mascota": "FICHA CLÍNICA",
    };
    breadcrumbCurrentEl.textContent =
      nombreSecMap[secIdLimpio] ||
      (titulos[secIdLimpio] || "INICIO").toUpperCase();
  }

  // 5. Persistir sección activa y actualizar hash URL
  try {
    sessionStorage.setItem("petland_cliente_active_section", secIdLimpio);
    sessionStorage.setItem("cliente_seccion_activa", secIdLimpio);
    if (window.location.hash !== `#${hashName}`) {
      history.replaceState(null, "", `#${hashName}`);
    }
  } catch (e) {}

  // 6. Cerrar sidebar en pantallas móviles al navegar
  const sidebar = document.getElementById("sidebar");
  if (
    sidebar &&
    sidebar.classList.contains("open") &&
    window.innerWidth <= 992
  ) {
    sidebar.classList.remove("open");
  }

  if (
    targetPetId &&
    !isNaN(Number(targetPetId)) &&
    parseInt(targetPetId, 10) > 0
  ) {
    guardarIdMascotaSeleccionada(targetPetId);
  }

  // 7. Carga reactiva de datos según la sección activada
  let loadPromise = null;
  if (secIdLimpio === "seccion-inicio") {
    loadPromise = cargarDashboardCliente();
  } else if (secIdLimpio === "seccion-mascotas") {
    loadPromise = cargarMascotasCliente();
  } else if (secIdLimpio === "seccion-citas") {
    loadPromise = cargarCitasCliente();
  } else if (secIdLimpio === "seccion-agendar") {
    loadPromise = cargarOpcionesAgendar();
  } else if (secIdLimpio === "seccion-historial") {
    loadPromise = cargarHistorialCliente();
  } else if (secIdLimpio === "seccion-perfil") {
    loadPromise = cargarPerfilCliente();
  } else if (secIdLimpio === "seccion-ficha-mascota") {
    const petParaFicha =
      targetPetId ||
      idMascotaFichaActual ||
      obtenerIdMascotaSeleccionada() ||
      0;
    loadPromise = cargarFichaMascota(petParaFicha);
  }

  // 8. Control del scroll: solo volver arriba si fue un click explícito del usuario
  if (isManualClick) {
    window.scrollTo({ top: 0, behavior: "instant" });
    try {
      sessionStorage.setItem("petland_cliente_scroll_y", "0");
    } catch (e) {}
  }

  return loadPromise;
}

window.cambiarSeccionCliente = cambiarSeccionCliente;

/**
 * ── 2. AUTENTICACIÓN Y VERIFICACIÓN DE SESIÓN ─────────────────────────────────
 */
async function inicializarSesionCliente() {
  try {
    const res = await fetchJsonCliente("backend/cliente/session.php");

    if (!res.success || !res.data) {
      console.warn("[PetLand][Cliente] Sesión no válida o no autorizada para portal cliente");
      if (res.autenticado && res.id_rol && Number(res.id_rol) !== 4) {
        const staffMap = { 1: "panel-admin.html", 2: "panel-recepcionista.html", 3: "panel-veterinario.html" };
        window.location.href = staffMap[Number(res.id_rol)] || "login.html";
        return false;
      }
      window.location.href = "login.html";
      return false;
    }

    clienteActual = res.data;

    // Renderizar identidad en Sidebar y Banner
    const avatarEl = document.getElementById("sidebar-user-avatar");
    const nameEl = document.getElementById("sidebar-user-name");
    const emailEl = document.getElementById("sidebar-user-email");
    const welcomeEl = document.getElementById("welcome-user-name");

    const nombre = (clienteActual.nombre || "").trim();
    const apellido = (clienteActual.apellido || "").trim();
    const nombreCompleto =
      (clienteActual.nombre_completo || `${nombre} ${apellido}`).trim() ||
      "Tutor Pet Land";
    const iniciales =
      (
        (nombre ? nombre.charAt(0) : "") + (apellido ? apellido.charAt(0) : "")
      ).toUpperCase() || "PL";

    if (avatarEl) avatarEl.textContent = iniciales;
    if (nameEl) nameEl.textContent = nombreCompleto;
    if (emailEl) emailEl.textContent = clienteActual.email || "";
    if (welcomeEl)
      welcomeEl.innerHTML = `Bienvenido(a), <em>${escapeHtml(nombre || nombreCompleto)}</em>`;

    const topbarGreeting = document.getElementById("topbar-greeting-name");
    if (topbarGreeting) topbarGreeting.textContent = nombreCompleto;

    const topbarName = document.querySelector(".topbar-user-name");
    if (topbarName) topbarName.textContent = nombreCompleto;

    const topbarAvatar = document.querySelector(".topbar-user-avatar");
    if (topbarAvatar) topbarAvatar.textContent = iniciales;

    console.info("[PetLand][Cliente] Sesión inicializada:", {
      id_usuario: clienteActual?.id_usuario,
      id_cliente: clienteActual?.id_cliente,
    });

    // Pre-cargar todos los submódulos de manera independiente con su propio manejo de errores
    await Promise.allSettled([
      cargarDashboardCliente(),
      cargarMascotasCliente(),
      cargarCitasCliente(),
      cargarOpcionesAgendar(),
      cargarHistorialCliente(),
      cargarPerfilCliente(),
    ]);

    // Mantener la sección inicial activa tras la carga de datos
    const seccionActiva = obtenerSeccionInicial();
    const petIdPersistido = obtenerIdMascotaSeleccionada();
    cambiarSeccionCliente(seccionActiva, null, petIdPersistido);

    if (document.body) {
      document.body.classList.remove("panel-preload-hidden");
    }

    return true;
  } catch (err) {
    console.error(
      "[PetLand][Cliente] Error al inicializar sesión del cliente:",
      err,
    );
    window.location.href = "login.html";
    return false;
  }
}

/**
 * ── 2.5 HELPER DE ICONOS DINÁMICOS SEGÚN ESPECIE ──────────────────────────────
 * Normaliza y clasifica la especie de la mascota para renderizar el icono adecuado:
 * Felino/Gato, Canino/Perro, Conejo, Ave o Huella genérica institucional.
 *
 * @param {string} especie - Nombre o denominación de la especie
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
    espNorm.includes("michi")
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
    espNorm.includes("cachorro")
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
    espNorm.includes("liebre")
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
    espNorm.includes("perico")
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

  // 5. Neutro / Especies Desconocidas (Huella veterinaria Pet Land)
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

const PET_ID_PHOTO_MAP_CLIENTE = {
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
 * Helper centralizado para obtener la ruta de la fotografía real de una mascota
 */
function obtenerFotoMascota(pet) {
  if (!pet) return null;

  // PRIORIDAD 1: Fotografía actual guardada en el registro de la mascota
  let fotoRaw = pet.foto_url || pet.imagen || pet.foto || "";
  if (typeof fotoRaw === "string" && fotoRaw.trim() !== "") {
    let url = fotoRaw.trim();
    if (url !== "null" && url !== "undefined" && url !== "0") {
      if (url.startsWith("img/mascotas/")) {
        url = url.replace("img/mascotas/", "assets/images/mascotas/");
      }
      if (url && !url.includes("?v=")) {
        const vVal =
          pet.updated_at ||
          pet.fecha_creacion ||
          (url.split("/").pop() || "").replace(/[^a-zA-Z0-9]/g, "");
        if (vVal) {
          const vClean = String(vVal).replace(/[^a-zA-Z0-9]/g, "");
          url +=
            (url.includes("?") ? "&" : "?") + "v=" + encodeURIComponent(vClean);
        }
      }
      return url;
    }
  }

  // PRIORIDAD 2: Fotografía individual oficial si existe (PET_ID_PHOTO_MAP_CLIENTE)
  const petId = parseInt(pet.id_mascota || pet.id || 0, 10);
  if (petId > 0 && PET_ID_PHOTO_MAP_CLIENTE[petId]) {
    return PET_ID_PHOTO_MAP_CLIENTE[petId];
  }

  // PRIORIDAD 3: Fotografía representativa por raza
  const normalizeStr = (str) => {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  };

  const nombreNorm = normalizeStr(pet.nombre);
  const razaNorm = normalizeStr(pet.raza);
  const espNorm = normalizeStr(pet.especie);

  const isFelino = espNorm.includes("felin") || espNorm.includes("gato");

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

    // FALLBACK GENÉRICO FELINO
    return "assets/images/mascotas/generic-cat.jpg";
  } else {
    // Canino / Default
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
    if (razaNorm.includes("pomerania")) {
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

    // FALLBACK GENÉRICO CANINO
    return "assets/images/mascotas/generic-dog.jpg";
  }
}
window.obtenerFotoMascota = obtenerFotoMascota;

/**
 * Renderiza el HTML del avatar/icono de mascota con soporte de foto y fallback a SVG
 */
function renderPetIconHTML(pet, containerClass = "pet-icon") {
  const especie = pet ? pet.especie || "" : "";
  const nombre = pet ? pet.nombre || "Mascota" : "Mascota";
  const iconSvg = getPetSpeciesIcon(especie);
  const fotoUrl = obtenerFotoMascota(pet);

  if (fotoUrl) {
    return `
            <div class="${containerClass}" aria-hidden="true">
                <img src="${escapeHtml(fotoUrl)}" 
                     alt="${escapeHtml(nombre)}" 
                     class="pet-photo-img" 
                     onerror="this.onerror=null; this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';" />
                <div class="pet-photo-fallback" style="display:none; width:100%; height:100%; align-items:center; justify-content:center;">
                    ${iconSvg}
                </div>
            </div>
        `.trim();
  }

  return `
        <div class="${containerClass}" aria-hidden="true">
            ${iconSvg}
        </div>
    `.trim();
}
window.renderPetIconHTML = renderPetIconHTML;

/**
 * Helper para renderizar tarjetas de mascotas consistentes
 */
function renderPetCardHTML(pet) {
  const especie = escapeHtml(pet.especie || "Mascota");
  const petIconHTML = renderPetIconHTML(pet, "pet-icon");
  const edadTexto = pet.edad
    ? `${pet.edad} ${pet.edad === 1 ? "año" : "años"}`
    : pet.fecha_nacimiento
      ? calcularEdadTexto(pet.fecha_nacimiento)
      : "3 años";
  const pesoTexto = pet.peso_kg
    ? `${parseFloat(pet.peso_kg)} kg`
    : pet.peso
      ? `${pet.peso} kg`
      : "8.5 kg";
  const sexoTexto = escapeHtml(pet.sexo || "Macho");
  const estadoTexto = escapeHtml(
    pet.estado_salud ||
      (pet.estado === "inactivo" ? "Inactivo" : "Activo") ||
      "Activo",
  );

  const nombreTexto = escapeHtml(pet.nombre || "Mascota");
  const razaEspecieTexto = `${escapeHtml(pet.raza || "Mestizo")} · ${especie}`;

  return `
        <div class="pet-card">
            <div class="pet-card-top">
                ${petIconHTML}
                <div class="pet-card-header-info">
                    <h3 class="pet-card-name" title="${nombreTexto}">${nombreTexto}</h3>
                    <span class="pet-card-breed" title="${razaEspecieTexto}">${razaEspecieTexto}</span>
                </div>
            </div>
            <div class="pet-info-grid">
                <div class="pet-info-item">
                    <label>EDAD</label>
                    <strong>${edadTexto}</strong>
                </div>
                <div class="pet-info-item">
                    <label>PESO</label>
                    <strong>${pesoTexto}</strong>
                </div>
                <div class="pet-info-item">
                    <label>SEXO</label>
                    <strong>${sexoTexto}</strong>
                </div>
                <div class="pet-info-item">
                    <label>ESTADO</label>
                    <strong style="color: #2E7D32;">${estadoTexto}</strong>
                </div>
            </div>
            <div style="display: flex; gap: 8px; margin-top: 10px;">
                <button type="button" class="btn btn-outline btn-sm pet-card-btn" style="flex: 1;" onclick="cambiarSeccionCliente('seccion-ficha-mascota', event, ${pet.id_mascota})">
                    VER FICHA MÉDICA
                </button>
                <button type="button" class="btn btn-outline btn-sm pet-card-btn" style="padding: 6px 12px;" title="Editar datos de la mascota" onclick="abrirModalEditarMascota(${pet.id_mascota}, event)">
                    ✏️
                </button>
            </div>
        </div>
    `;
}

/**
 * ── 3. DASHBOARD GENERAL (KPIs, Mascotas y Citas) ─────────────────────────────
 */
async function cargarDashboardCliente() {
  const elProximaCitaCount = document.getElementById("stat-proxima-cita-count");
  const elMascotasCount = document.getElementById("stat-mascotas-count");
  const elCitasCount = document.getElementById("stat-citas-count");
  const elAtencCount = document.getElementById("stat-atenciones-count");
  const petsGrid = document.getElementById("dashboard-pets-grid");
  const citasTbody = document.getElementById("dashboard-citas-tbody");
  const nextCard = document.getElementById("dashboard-next-appointment-card");
  const recentHistList = document.getElementById("dashboard-recent-history-list");

  try {
    const res = await fetchJsonCliente("backend/cliente/dashboard.php");

    if (!res.success || !res.data) {
      console.warn("[PetLand][Cliente] Dashboard sin datos válidos:", res);
      if (elProximaCitaCount) elProximaCitaCount.textContent = "00";
      if (petsGrid)
        petsGrid.innerHTML =
          '<p style="color:var(--color-muted);padding:16px;">No hay datos disponibles.</p>';
      if (citasTbody)
        citasTbody.innerHTML =
          '<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--color-muted);">No hay datos disponibles.</td></tr>';
      if (nextCard) {
        nextCard.innerHTML = `
          <div class="card-header-badge">
            <span class="kicker-appointment">PRÓXIMA CITA</span>
            <span class="badge badge-completed">AL DÍA</span>
          </div>
          <div class="empty-state-compact" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:22px 16px;text-align:center;color:var(--color-muted);background:var(--color-washi-light);border:1px dashed var(--color-suna);border-radius:var(--radius-sm);margin:12px 0;">
            <div style="font-size:1.6rem;" aria-hidden="true">🐾</div>
            <strong style="color:var(--color-sumi);font-size:0.9rem;">Sin citas agendadas</strong>
            <span style="font-size:0.8rem;">No tienes citas médicas próximas programadas.</span>
          </div>
          <div class="appointment-actions" style="margin-top:10px;">
            <button type="button" class="btn btn-primary btn-sm btn-block" onclick="cambiarSeccionCliente('seccion-agendar', event)">+ AGENDAR NUEVA CITA</button>
          </div>
        `;
      }
      if (recentHistList) {
        recentHistList.innerHTML = `
          <div class="empty-state-compact" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:22px 16px;text-align:center;color:var(--color-muted);background:var(--color-washi-light);border:1px dashed var(--color-suna);border-radius:var(--radius-sm);">
            <div style="font-size:1.4rem;margin-bottom:2px;" aria-hidden="true">📋</div>
            <strong style="color:var(--color-sumi);font-size:0.88rem;">Todavía no tienes atenciones registradas</strong>
            <span style="font-size:0.78rem;line-height:1.35;">El historial de consultas y diagnósticos se actualizará aquí tras cada atención médica.</span>
          </div>
        `;
      }
      return;
    }

    const {
      kpis,
      mascotas_destacadas,
      proximas_citas,
      proxima_cita_destacada,
      historial_reciente,
      recordatorios,
    } = res.data;

    // Actualizar KPIs numéricos con formato de 2 dígitos
    const numMascotas = parseInt(kpis.total_mascotas ?? 0, 10);
    const numCitas = parseInt(kpis.citas_pendientes ?? 0, 10);
    const listaRecordatorios = recordatorios || [];
    const numRecordatorios = listaRecordatorios.length;

    if (elMascotasCount)
      elMascotasCount.textContent = String(numMascotas).padStart(2, "0");
    if (elCitasCount)
      elCitasCount.textContent = String(numCitas).padStart(2, "0");
    if (elAtencCount)
      elAtencCount.textContent = String(numRecordatorios).padStart(2, "0");

    // Actualizar texto y contador KPI Próxima Cita
    const elProximaCitaKPI = document.getElementById("dash-kpi-proxima-cita");
    const nextAppt =
      proxima_cita_destacada ||
      (proximas_citas && proximas_citas.length > 0 ? proximas_citas[0] : null);

    if (elProximaCitaCount) {
      elProximaCitaCount.textContent = nextAppt ? "01" : "00";
    }

    if (elProximaCitaKPI) {
      if (nextAppt) {
        elProximaCitaKPI.textContent = `${nextAppt.fecha_formateada || nextAppt.fecha_cita} · ${nextAppt.hora_formateada || nextAppt.hora_cita} →`;
      } else {
        elProximaCitaKPI.textContent = "Sin citas agendadas";
      }
    }

    // Renderizar Tarjeta Destacada de Próxima Cita con datos reales o Empty State
    if (nextCard) {
      if (!nextAppt) {
        nextCard.innerHTML = `
          <div class="card-header-badge">
            <span class="kicker-appointment">PRÓXIMA CITA</span>
            <span class="badge badge-completed">AL DÍA</span>
          </div>
          <div class="empty-state-compact" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px 16px;text-align:center;color:var(--color-muted);background:var(--color-washi-light);border:1px dashed var(--color-suna);border-radius:var(--radius-sm);margin:12px 0;">
            <div style="font-size:1.8rem;" aria-hidden="true">🐾</div>
            <strong style="color:var(--color-sumi);font-size:0.92rem;">Sin citas agendadas</strong>
            <span style="font-size:0.8rem;line-height:1.4;">No tienes citas médicas próximas programadas.</span>
          </div>
          <div class="appointment-actions" style="margin-top:12px;">
            <button type="button" class="btn btn-primary btn-sm btn-block" onclick="cambiarSeccionCliente('seccion-agendar', event)">
              + AGENDAR NUEVA CITA
            </button>
          </div>
        `;
      } else {
        const diaNum = escapeHtml(
          String(
            nextAppt.fecha_dia ||
              (nextAppt.fecha_cita
                ? nextAppt.fecha_cita.split("-")[2]
                : "01"),
          ),
        );
        const mesAnioTxt = escapeHtml(
          String(
            nextAppt.mes_anio || nextAppt.fecha_formateada || "Próxima cita",
          ),
        );
        const horaTxt = escapeHtml(
          String(
            nextAppt.hora_formateada ||
              (nextAppt.hora_cita
                ? nextAppt.hora_cita.substring(0, 5)
                : ""),
          ),
        );
        const mascotaTxt = escapeHtml(
          String(nextAppt.nombre_mascota || "Mascota"),
        );
        const servicioTxt = escapeHtml(
          String(nextAppt.nombre_servicio || "Consulta Veterinaria"),
        );
        const profTxt = escapeHtml(
          String(nextAppt.profesional || "Médico Veterinario Pet Land"),
        );
        const estadoBadgeHTML = renderBadgeEstado(nextAppt.estado);

        nextCard.innerHTML = `
          <div class="card-header-badge">
            <span class="kicker-appointment">PRÓXIMA CITA</span>
            ${estadoBadgeHTML}
          </div>

          <div class="appointment-datetime-box">
            <div class="date-large-num">${diaNum}</div>
            <div class="date-text-meta">
              <span class="date-month-year">${mesAnioTxt}</span>
              <span class="date-time-slot">⏰ ${horaTxt} hrs</span>
            </div>
          </div>

          <div class="appointment-meta-details">
            <div class="meta-detail-row">
              <span class="detail-label">Mascota:</span>
              <span class="detail-value"><strong>${mascotaTxt}</strong> · ${servicioTxt}</span>
            </div>
            <div class="meta-detail-row">
              <span class="detail-label">Profesional:</span>
              <span class="detail-value">${profTxt}</span>
            </div>
          </div>

          <div class="appointment-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm btn-block"
              onclick="cambiarSeccionCliente('seccion-citas', event)"
            >
              VER DETALLE →
            </button>
            <div class="appointment-sub-actions">
              <button
                type="button"
                class="btn btn-outline btn-sm"
                style="flex: 1"
                onclick="cambiarSeccionCliente('seccion-agendar', event)"
              >
                NUEVA CITA
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                style="flex: 1"
                onclick="cambiarSeccionCliente('seccion-citas', event)"
              >
                VER CITAS
              </button>
            </div>
          </div>
        `;
      }
    }

    // Renderizar Historial Reciente de Atenciones Médicas Reales
    if (recentHistList) {
      const listaHistorial = Array.isArray(historial_reciente)
        ? historial_reciente
        : [];
      if (listaHistorial.length === 0) {
        recentHistList.innerHTML = `
          <div class="empty-state-compact" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:22px 16px;text-align:center;color:var(--color-muted);background:var(--color-washi-light);border:1px dashed var(--color-suna);border-radius:var(--radius-sm);">
            <div style="font-size:1.4rem;margin-bottom:2px;" aria-hidden="true">📋</div>
            <strong style="color:var(--color-sumi);font-size:0.88rem;">Todavía no tienes atenciones registradas</strong>
            <span style="font-size:0.78rem;line-height:1.35;">El historial de consultas y diagnósticos se actualizará aquí tras cada atención médica.</span>
          </div>
        `;
      } else {
        recentHistList.innerHTML = listaHistorial
          .map((item) => {
            const fechaTag = escapeHtml(
              String(item.fecha_tag || item.fecha_formateada || ""),
            );
            const tituloAtencion = escapeHtml(
              String(item.motivo || item.diagnostico || "Atención médica"),
            );
            const descAtencion = `${escapeHtml(String(item.nombre_mascota || "Mascota"))} · ${escapeHtml(String(item.profesional || "Veterinario Pet Land"))}`;

            return `
              <div class="history-item-mini" onclick="cambiarSeccionCliente('seccion-historial', event)" style="cursor: pointer;" title="Ver ficha en historial clínico">
                <div class="history-date-mini">${fechaTag}</div>
                <div class="history-content-mini">
                  <div class="history-title-mini">${tituloAtencion}</div>
                  <div class="history-vet-mini">${descAtencion}</div>
                </div>
              </div>
            `;
          })
          .join("");
      }
    }

    // Renderizar Módulo Recordatorios con datos reales y orden cronológico
    const remindersBox = document.getElementById("dashboard-reminders-list");
    const badgeRecTotal = document.getElementById("badge-recordatorios-total");

    if (badgeRecTotal) {
      badgeRecTotal.textContent = `${numRecordatorios} ${numRecordatorios === 1 ? "pendiente" : "pendientes"}`;
      badgeRecTotal.className =
        numRecordatorios > 0 ? "badge badge-warning" : "badge badge-completed";
    }

    if (remindersBox) {
      if (numRecordatorios === 0) {
        remindersBox.innerHTML = `
                    <div class="empty-state-compact" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 22px 16px; text-align: center; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm);">
                        <div style="font-size: 1.4rem; margin-bottom: 2px;" aria-hidden="true">🔔</div>
                        <strong style="color: var(--color-sumi); font-size: 0.88rem;">Sin recordatorios pendientes</strong>
                        <span style="font-size: 0.78rem; line-height: 1.35;">No tienes recordatorios veterinarios próximos registrados.</span>
                    </div>
                `;
      } else {
        remindersBox.innerHTML = listaRecordatorios
          .map(
            (rec) => `
                    <div class="reminder-item" onclick="cambiarSeccionCliente('${rec.modulo_destino}', event, ${rec.id_mascota})" title="Ver detalle de ${escapeHtml(rec.nombre_mascota)}">
                        <div class="reminder-icon-circle" aria-hidden="true">${rec.icono}</div>
                        <div class="reminder-content">
                            <div class="reminder-header-row">
                                <div class="reminder-title" title="${escapeHtml(rec.titulo)}">${escapeHtml(rec.titulo)}</div>
                                <span class="badge ${rec.badge_class}">${escapeHtml(rec.estado_badge)}</span>
                            </div>
                            <div class="reminder-meta-row">
                                <div class="reminder-desc" title="${escapeHtml(rec.nombre_mascota)} · ${escapeHtml(rec.descripcion)}">
                                    <strong>${escapeHtml(rec.nombre_mascota)}</strong> · ${escapeHtml(rec.descripcion)}
                                </div>
                                <span class="reminder-date-tag">${escapeHtml(rec.fecha)}</span>
                            </div>
                        </div>
                    </div>
                `,
          )
          .join("");
      }
    }

    // Renderizar Mascotas Destacadas
    if (petsGrid) {
      if (!mascotas_destacadas || mascotas_destacadas.length === 0) {
        petsGrid.innerHTML = `
                    <div style="grid-column:1/-1;text-align:center;padding:24px;background:#FAF7F0;border-radius:8px;border:1px dashed var(--color-suna);">
                        <p style="color:var(--color-muted);margin:0 0 12px 0;font-size:14px;">Aún no tienes mascotas registradas en la clínica.</p>
                        <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-primary btn-sm" onclick="abrirNuevaMascotaDesdeDashboard(event)">+ Registrar mascota</button>
                          <button type="button" class="btn btn-outline btn-sm" onclick="cambiarSeccionCliente('seccion-agendar', event)">+ Agendar primera atención</button>
                        </div>
                    </div>
                `;
      } else {
        petsGrid.innerHTML = mascotas_destacadas
          .map((pet) => renderPetCardHTML(pet))
          .join("");
      }
    }

    // Renderizar Próximas Citas (6 columnas legibles)
    if (citasTbody) {
      if (!proximas_citas || proximas_citas.length === 0) {
        citasTbody.innerHTML = `
                    <tr>
                        <td colspan="6" style="text-align:center;padding:24px;color:var(--color-muted);">
                            No tienes citas médicas próximas agendadas.
                        </td>
                    </tr>
                `;
      } else {
        citasTbody.innerHTML = proximas_citas
          .map(
            (c) => `
                    <tr>
                        <td><strong style="white-space:nowrap;">${escapeHtml(c.fecha_formateada || c.fecha_cita)}</strong></td>
                        <td style="white-space:nowrap;">${escapeHtml(c.hora_formateada || c.hora_cita)}</td>
                        <td class="cell-name">${escapeHtml(c.nombre_mascota)} <small style="color:var(--color-muted);">(${escapeHtml(c.especie_mascota || "")})</small></td>
                        <td>${escapeHtml(c.nombre_servicio || "Consulta General")}</td>
                        <td>${escapeHtml(c.profesional || "Veterinario Pet Land")}</td>
                        <td>${renderBadgeEstado(c.estado)}</td>
                    </tr>
                `,
          )
          .join("");
      }
    }

    restaurarScrollCliente();
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cargar dashboard:", err);
    if (petsGrid)
      petsGrid.innerHTML =
        '<p style="color:var(--color-muted);padding:16px;">Error de conexión al cargar dashboard.</p>';
    if (citasTbody)
      citasTbody.innerHTML =
        '<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--color-muted);">Error de conexión al cargar citas.</td></tr>';
    if (nextCard) {
      nextCard.innerHTML = `
        <div class="card-header-badge">
          <span class="kicker-appointment">PRÓXIMA CITA</span>
          <span class="badge badge-cancelled">ERROR</span>
        </div>
        <p style="color:var(--color-vermilion);padding:14px;font-size:13px;text-align:center;">No fue posible conectar con el servicio de citas.</p>
      `;
    }
    if (recentHistList) {
      recentHistList.innerHTML = `
        <p style="color:var(--color-muted);padding:14px;font-size:13px;text-align:center;">No fue posible conectar con el historial clínico.</p>
      `;
    }
  }
}

/**
 * Scroll suave hacia el panel de Recordatorios
 */
function scrollToRecordatorios(event) {
  if (event && event.preventDefault) event.preventDefault();
  cambiarSeccionCliente("seccion-inicio");
  setTimeout(() => {
    const el = document.getElementById("card-recordatorios");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.style.transition = "box-shadow 0.3s ease";
      el.style.boxShadow = "0 0 0 3px rgba(198, 60, 50, 0.4)";
      setTimeout(() => {
        el.style.boxShadow = "";
      }, 1200);
    }
  }, 120);
}
window.scrollToRecordatorios = scrollToRecordatorios;

/**
 * ── 4. CATÁLOGO DE MASCOTAS ──────────────────────────────────────────────────
 */
async function cargarMascotasCliente() {
  const grid = document.getElementById("mascotas-grid-full");
  if (!grid) return;

  try {
    const res = await fetchJsonCliente("backend/cliente/mascotas.php");

    if (!res.success) {
      grid.innerHTML =
        '<p style="color:var(--color-muted);padding:16px;">No se encontraron mascotas registradas.</p>';
      return;
    }

    listaMascotasCliente = res.data || [];

    if (listaMascotasCliente.length === 0) {
      grid.innerHTML = `
                <div style="grid-column:1/-1;text-align:center;padding:36px 20px;background:#ffffff;border-radius:14px;border:1px dashed var(--color-suna);">
                    <p style="color:var(--color-muted);font-size:15px;margin:0 0 14px 0;">No tienes mascotas registradas actualmente.</p>
                    <button type="button" class="btn btn-primary btn-sm" onclick="toggleFormularioNuevaMascota(event, true)">+ Añadir mi primera mascota</button>
                </div>
            `;
      return;
    }

    // Respetar mascota seleccionada previamente o asignar la primera si no existe selección
    const persistedPetId = obtenerIdMascotaSeleccionada();
    if (
      persistedPetId &&
      listaMascotasCliente.some(
        (m) => Number(m.id_mascota) === Number(persistedPetId),
      )
    ) {
      idMascotaFichaActual = persistedPetId;
    } else if (!idMascotaFichaActual && listaMascotasCliente.length > 0) {
      idMascotaFichaActual = parseInt(listaMascotasCliente[0].id_mascota, 10);
      guardarIdMascotaSeleccionada(idMascotaFichaActual);
    }

    grid.innerHTML = listaMascotasCliente
      .map((pet) => renderPetCardHTML(pet))
      .join("");
    restaurarScrollCliente();
  } catch (err) {
    console.error(
      "[PetLand][Cliente] Error al cargar catálogo de mascotas:",
      err,
    );
    grid.innerHTML =
      '<p style="color:var(--color-muted);padding:16px;">Error de conexión al cargar mascotas.</p>';
  }
}

/**
 * Control del Formulario Integrado para Añadir Mascota
 */
function toggleFormularioNuevaMascota(event, forceOpen = null) {
  if (event && event.preventDefault) event.preventDefault();
  const cardForm = document.getElementById("card-form-nueva-mascota");
  const btnAbrir = document.getElementById("btn-abrir-form-mascota");
  if (!cardForm) return;

  const isCurrentlyOpen = cardForm.style.display !== "none";
  const willOpen = forceOpen !== null ? forceOpen : !isCurrentlyOpen;

  if (willOpen) {
    cardForm.style.display = "block";
    if (btnAbrir) btnAbrir.style.display = "none";
    const inputNombre = document.getElementById("nueva-pet-nombre");
    if (inputNombre) inputNombre.focus();
  } else {
    cardForm.style.display = "none";
    if (btnAbrir) btnAbrir.style.display = "inline-flex";
    const alertBox = document.getElementById("nueva-pet-alert-box");
    if (alertBox) alertBox.style.display = "none";
    quitarFotoMascotaPanel();
  }
}
window.toggleFormularioNuevaMascota = toggleFormularioNuevaMascota;

/**
 * Actualiza la vista previa genérica según la especie seleccionada cuando el usuario no ha subido una foto
 */
function actualizarPreviewEspecieNuevaMascota() {
  const fileInput = document.getElementById("nueva-pet-foto-input");
  const previewImg = document.getElementById("nueva-pet-foto-img-preview");
  if (!previewImg) return;

  if (fileInput && fileInput.files && fileInput.files.length > 0) {
    return;
  }

  const especieVal = String(
    document.getElementById("nueva-pet-especie")?.value || "",
  ).toLowerCase();
  if (especieVal.includes("felin") || especieVal.includes("gato")) {
    previewImg.src = "assets/images/mascotas/generic-cat.jpg";
  } else {
    previewImg.src = "assets/images/mascotas/generic-dog.jpg";
  }
}
window.actualizarPreviewEspecieNuevaMascota =
  actualizarPreviewEspecieNuevaMascota;

/**
 * Maneja la selección de archivo de foto para la nueva mascota con validación previa
 */
function handleFileSelectMascotaPanel(event) {
  const fileInput = event.target;
  const previewImg = document.getElementById("nueva-pet-foto-img-preview");
  const btnQuitar = document.getElementById("btn-quitar-pet-foto");
  const alertBox = document.getElementById("nueva-pet-alert-box");

  if (!fileInput.files || fileInput.files.length === 0) {
    quitarFotoMascotaPanel();
    return;
  }

  const file = fileInput.files[0];
  const fileName = (file.name || "").toLowerCase();
  const ext = fileName.split(".").pop();
  const validExts = ["jpg", "jpeg", "png", "webp"];
  const forbiddenExts = [
    "php",
    "phtml",
    "exe",
    "bat",
    "cmd",
    "sh",
    "js",
    "html",
    "htm",
  ];

  if (
    !validExts.includes(ext) ||
    forbiddenExts.some((f) => fileName.includes("." + f))
  ) {
    mostrarAlerta(
      alertBox,
      "Formato no permitido. Solo se aceptan imágenes JPG, PNG y WEBP.",
      "error",
    );
    fileInput.value = "";
    quitarFotoMascotaPanel();
    return;
  }

  if (file.size > 5242880) {
    mostrarAlerta(
      alertBox,
      "La foto excede el tamaño máximo permitido de 5MB.",
      "error",
    );
    fileInput.value = "";
    quitarFotoMascotaPanel();
    return;
  }

  const reader = new FileReader();
  reader.onload = function (e) {
    if (previewImg) previewImg.src = e.target.result;
    if (btnQuitar) btnQuitar.style.display = "inline-flex";
    const statusBadge = document.getElementById("nueva-pet-foto-status");
    if (statusBadge) statusBadge.style.display = "inline-flex";
    const btnText = document.getElementById("btn-subir-pet-foto-text");
    if (btnText) btnText.textContent = "Cambiar fotografía";
  };
  reader.readAsDataURL(file);
}
window.handleFileSelectMascotaPanel = handleFileSelectMascotaPanel;

/**
 * Quita la foto seleccionada y restaura la vista previa genérica
 */
function quitarFotoMascotaPanel(event) {
  if (event && event.preventDefault) event.preventDefault();
  const fileInput = document.getElementById("nueva-pet-foto-input");
  const btnQuitar = document.getElementById("btn-quitar-pet-foto");
  const statusBadge = document.getElementById("nueva-pet-foto-status");
  const btnText = document.getElementById("btn-subir-pet-foto-text");

  if (fileInput) fileInput.value = "";
  if (btnQuitar) btnQuitar.style.display = "none";
  if (statusBadge) statusBadge.style.display = "none";
  if (btnText) btnText.textContent = "Subir fotografía";

  actualizarPreviewEspecieNuevaMascota();
}
window.quitarFotoMascotaPanel = quitarFotoMascotaPanel;

/**
 * Acceso directo desde el Dashboard para abrir Mis Mascotas y expandir el formulario
 */
function abrirNuevaMascotaDesdeDashboard(event) {
  if (event && event.preventDefault) event.preventDefault();
  cambiarSeccionCliente("seccion-mascotas", event);
  setTimeout(() => {
    toggleFormularioNuevaMascota(event, true);
  }, 40);
}
window.abrirNuevaMascotaDesdeDashboard = abrirNuevaMascotaDesdeDashboard;

/**
 * Guardar Mascota del Tutor en backend/cliente/mascotas.php
 */
async function guardarMascotaPanel(event) {
  if (event && event.preventDefault) event.preventDefault();

  const alertBox = document.getElementById("nueva-pet-alert-box");
  const submitBtn = document.getElementById("btn-guardar-pet-panel");
  const formEl = document.getElementById("form-nueva-mascota-panel");

  const nombre =
    document.getElementById("nueva-pet-nombre")?.value.trim() || "";
  const especie = document.getElementById("nueva-pet-especie")?.value || "";
  const raza =
    document.getElementById("nueva-pet-raza")?.value.trim() || "Mestizo";
  const sexo = document.getElementById("nueva-pet-sexo")?.value || "Macho";
  const pesoVal = document.getElementById("nueva-pet-peso")?.value;
  const edadVal = document.getElementById("nueva-pet-edad")?.value;
  const notas = document.getElementById("nueva-pet-notas")?.value.trim() || "";
  const fileInput = document.getElementById("nueva-pet-foto-input");

  if (!nombre || !especie) {
    mostrarAlerta(
      alertBox,
      "El nombre y la especie son obligatorios.",
      "error",
    );
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Guardando mascota...";
  }

  try {
    let res;
    if (fileInput && fileInput.files && fileInput.files.length > 0) {
      const formData = new FormData();
      formData.append("nombre", nombre);
      formData.append("especie", especie);
      formData.append("raza", raza || "Mestizo");
      formData.append("sexo", sexo);
      if (pesoVal) formData.append("peso", pesoVal);
      if (edadVal) formData.append("edad", edadVal);
      if (notas) formData.append("observaciones", notas);
      formData.append("foto", fileInput.files[0]);

      const resp = await fetch("backend/cliente/mascotas.php", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });
      res = await resp.json();
    } else {
      const payload = {
        nombre: nombre,
        especie: especie,
        raza: raza || "Mestizo",
        sexo: sexo,
        peso: pesoVal ? parseFloat(pesoVal) : null,
        edad:
          edadVal !== undefined &&
          edadVal !== "" &&
          !isNaN(parseInt(edadVal, 10))
            ? parseInt(edadVal, 10)
            : null,
        observaciones: notas,
      };

      res = await fetchJsonCliente("backend/cliente/mascotas.php", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });
    }

    if (res.success && res.data) {
      const newPetId = res.data.id_mascota || res.data.id;
      if (newPetId) {
        idMascotaFichaActual = parseInt(newPetId, 10);
        guardarIdMascotaSeleccionada(idMascotaFichaActual);
      }

      // Cerrar el modal inmediatamente sin demoras artificiales
      toggleFormularioNuevaMascota(null, false);
      if (formEl) formEl.reset();
      quitarFotoMascotaPanel();

      // Refrescar catálogo de mascotas, dashboard y opciones de agendamiento
      await Promise.allSettled([
        cargarMascotasCliente(),
        cargarDashboardCliente(),
        cargarOpcionesAgendar(),
      ]);
    } else {
      mostrarAlerta(
        alertBox,
        res.message || "No fue posible registrar la mascota.",
        "error",
      );
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al guardar mascota:", err);
    mostrarAlerta(
      alertBox,
      err.message || "Error al comunicarse con el servidor.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Guardar mascota";
    }
  }
}
window.guardarMascotaPanel = guardarMascotaPanel;

/**
 * ── EDICIÓN DE MASCOTA DEL TUTOR (MODAL REACTIVO) ───────────────────────────
 */
async function abrirModalEditarMascota(idMascota, event) {
  if (event && event.preventDefault) event.preventDefault();
  const id = Number(idMascota || idMascotaFichaActual);
  if (!id) return;

  const modal = document.getElementById("modal-editar-mascota-backdrop");
  const alertBox = document.getElementById("modal-editar-mascota-alert-box");
  if (!modal) return;

  if (alertBox) {
    alertBox.style.display = "none";
    alertBox.textContent = "";
  }

  // Buscar en lista local o cargar por endpoint
  let pet = (listaMascotasCliente || []).find((m) => Number(m.id_mascota) === id);
  if (!pet) {
    try {
      const res = await fetchJsonCliente(`backend/cliente/mascotas.php?id=${id}`);
      if (res && res.success && res.data) {
        pet = res.data;
      }
    } catch (err) {
      console.error("[PetLand][Cliente] Error al cargar mascota para edición:", err);
    }
  }

  if (!pet) {
    mostrarToastCliente("No se pudo cargar la información de la mascota seleccionada.", "error");
    return;
  }

  // Cargar valores en formulario
  const idInput = document.getElementById("edit-pet-id");
  const nombreInput = document.getElementById("edit-pet-nombre");
  const especieSelect = document.getElementById("edit-pet-especie");
  const razaInput = document.getElementById("edit-pet-raza");
  const sexoSelect = document.getElementById("edit-pet-sexo");
  const pesoInput = document.getElementById("edit-pet-peso");
  const colorInput = document.getElementById("edit-pet-color");
  const fechaInput = document.getElementById("edit-pet-fecha-nacimiento");
  const fotoInput = document.getElementById("edit-pet-foto-url");
  const notasInput = document.getElementById("edit-pet-notas");

  if (idInput) idInput.value = pet.id_mascota;
  if (nombreInput) nombreInput.value = pet.nombre || "";
  if (especieSelect) {
    const espVal = pet.especie || "Canino";
    especieSelect.value = (espVal.toLowerCase().includes("felin") || espVal.toLowerCase().includes("gato")) ? "Felino" : ((espVal.toLowerCase().includes("canin") || espVal.toLowerCase().includes("perro")) ? "Canino" : "Exótico");
  }
  if (razaInput) razaInput.value = pet.raza || "";
  if (sexoSelect) sexoSelect.value = (pet.sexo && pet.sexo.toLowerCase() === "hembra") ? "Hembra" : "Macho";
  if (pesoInput) pesoInput.value = pet.peso_kg !== null && pet.peso_kg !== undefined ? pet.peso_kg : (pet.peso || "");
  if (colorInput) colorInput.value = pet.color || "";
  if (fechaInput) fechaInput.value = pet.fecha_nacimiento ? pet.fecha_nacimiento.split(" ")[0] : "";
  if (fotoInput) fotoInput.value = pet.foto_url || "";
  if (notasInput) notasInput.value = pet.alergias_notas || "";

  modal.style.display = "flex";
  document.body.style.overflow = "hidden";
  if (nombreInput) nombreInput.focus();
}
window.abrirModalEditarMascota = abrirModalEditarMascota;

function cerrarModalEditarMascota(event) {
  if (event && event.preventDefault) event.preventDefault();
  const modal = document.getElementById("modal-editar-mascota-backdrop");
  if (modal) {
    modal.style.display = "none";
    document.body.style.overflow = "";
  }
}
window.cerrarModalEditarMascota = cerrarModalEditarMascota;

async function guardarEdicionMascota(event) {
  if (event && event.preventDefault) event.preventDefault();

  const id = document.getElementById("edit-pet-id")?.value;
  const nombre = document.getElementById("edit-pet-nombre")?.value.trim() || "";
  const especie = document.getElementById("edit-pet-especie")?.value || "";
  const raza = document.getElementById("edit-pet-raza")?.value.trim() || "";
  const sexo = document.getElementById("edit-pet-sexo")?.value || "Macho";
  const peso = document.getElementById("edit-pet-peso")?.value.trim() || "";
  const color = document.getElementById("edit-pet-color")?.value.trim() || "";
  const fechaNacimiento = document.getElementById("edit-pet-fecha-nacimiento")?.value || "";
  const fotoUrl = document.getElementById("edit-pet-foto-url")?.value.trim() || "";
  const notas = document.getElementById("edit-pet-notas")?.value.trim() || "";

  const alertBox = document.getElementById("modal-editar-mascota-alert-box");
  const btnSubmit = document.getElementById("btn-guardar-edicion-mascota");

  if (!nombre) {
    if (typeof mostrarAlerta === "function") {
      mostrarAlerta(alertBox, "El nombre de la mascota es obligatorio.", "error");
    }
    return;
  }

  if (peso !== "" && (isNaN(Number(peso)) || Number(peso) <= 0)) {
    if (typeof mostrarAlerta === "function") {
      mostrarAlerta(alertBox, "El peso debe ser un número positivo válido.", "error");
    }
    return;
  }

  const payload = {
    id_mascota: Number(id),
    nombre: nombre,
    especie: especie,
    raza: raza,
    sexo: sexo,
    peso_kg: peso !== "" ? Number(peso) : null,
    color: color || null,
    fecha_nacimiento: fechaNacimiento || null,
    foto_url: fotoUrl || null,
    alergias_notas: notas || null
  };

  try {
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.textContent = "Guardando cambios...";
    }

    const res = await fetchJsonCliente(`backend/cliente/mascotas.php?id=${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    if (res && res.success) {
      cerrarModalEditarMascota();
      // Refrescar catálogo, dashboard y ficha activa
      await Promise.allSettled([
        cargarMascotasCliente(),
        cargarDashboardCliente(),
        cargarOpcionesAgendar()
      ]);
      if (typeof cambiarMascotaFicha === "function" && Number(idMascotaFichaActual) === Number(id)) {
        await cambiarMascotaFicha(id);
      }
    } else {
      if (typeof mostrarAlerta === "function") {
        mostrarAlerta(alertBox, res.message || "No fue posible actualizar la mascota.", "error");
      }
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al editar mascota:", err);
    if (typeof mostrarAlerta === "function") {
      mostrarAlerta(alertBox, err.message || "Error al comunicarse con el servidor.", "error");
    }
  } finally {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.textContent = "Guardar Cambios";
    }
  }
}
window.guardarEdicionMascota = guardarEdicionMascota;

/**
 * ── 5. LISTADO DE CITAS DEL CLIENTE ───────────────────────────────────────────
 */
let ultimasCitasCliente = [];
let cancelHorasConfiguradas = 24;

/**
 * Calcula la diferencia en horas entre la fecha/hora de la cita y el momento actual.
 */
function calcularHorasRestantesCita(fechaStr, horaStr) {
  if (!fechaStr || !horaStr) return 0;
  const horaNorm = horaStr.length === 5 ? (horaStr + ":00") : horaStr;
  const partesFecha = fechaStr.split("-");
  const partesHora = horaNorm.split(":");
  if (partesFecha.length !== 3 || partesHora.length < 2) return 0;

  const ano = parseInt(partesFecha[0], 10);
  const mes = parseInt(partesFecha[1], 10) - 1;
  const dia = parseInt(partesFecha[2], 10);
  const hora = parseInt(partesHora[0], 10);
  const min = parseInt(partesHora[1], 10);
  const sec = parseInt(partesHora[2] || "0", 10);

  const fechaCita = new Date(ano, mes, dia, hora, min, sec);
  const ahora = new Date();
  const diffMs = fechaCita.getTime() - ahora.getTime();
  return diffMs / (1000 * 60 * 60);
}

async function cargarCitasCliente() {
  const tbody = document.getElementById("citas-table-tbody");
  if (!tbody) return;

  try {
    const res = await fetchJsonCliente("backend/cliente/citas.php");

    if (!res.success) {
      tbody.innerHTML =
        '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--color-muted);">No hay citas disponibles.</td></tr>';
      return;
    }

    const citas = res.data || [];
    ultimasCitasCliente = citas;
    cancelHorasConfiguradas = Number(res.cancel_horas) || 24;

    if (citas.length === 0) {
      tbody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align:center;padding:28px;color:var(--color-muted);">
                        Aún no registras citas veterinarias.
                    </td>
                </tr>
            `;
      return;
    }

    const estadosCancelables = ["pendiente", "confirmada", "reprogramada"];

    tbody.innerHTML = citas
      .map(
        (c) => {
          const estadoNorm = (c.estado || "").toLowerCase().trim();
          const esCancelable = estadosCancelables.includes(estadoNorm);
          let accionHtml = '<span style="color:var(--color-muted);font-size:0.85rem;">—</span>';

          if (esCancelable) {
            const horasRestantes = calcularHorasRestantesCita(c.fecha_cita, c.hora_cita);
            if (horasRestantes >= cancelHorasConfiguradas) {
              accionHtml = `
                <button
                  type="button"
                  class="btn btn-outline btn-xs btn-cancelar-cita"
                  onclick="abrirModalCancelarCita(${Number(c.id_cita)})"
                  title="Cancelar cita de ${escapeHtml(c.nombre_mascota)}"
                  aria-label="Cancelar cita médica"
                >
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                  <span>Cancelar</span>
                </button>
              `;
            } else {
              accionHtml = `
                <span
                  class="badge-no-cancelable"
                  title="No cancelable online con menos de ${cancelHorasConfiguradas}h de anticipación. Contacta directamente a recepción."
                  aria-label="No cancelable con menos de ${cancelHorasConfiguradas}h"
                >
                  &lt; ${cancelHorasConfiguradas}h
                </span>
              `;
            }
          }

          return `
            <tr>
                <td><strong style="white-space:nowrap;">${escapeHtml(c.fecha_formateada || c.fecha_cita)}</strong></td>
                <td style="white-space:nowrap;">${escapeHtml(c.hora_formateada || c.hora_cita)}</td>
                <td class="cell-name">${escapeHtml(c.nombre_mascota)}</td>
                <td>${escapeHtml(c.nombre_servicio || "Consulta General")}</td>
                <td>${escapeHtml(c.profesional || "Veterinario Pet Land")}</td>
                <td>${renderBadgeEstado(c.estado)}</td>
                <td style="text-align:right;white-space:nowrap;">${accionHtml}</td>
            </tr>
          `;
        }
      )
      .join("");

    restaurarScrollCliente();
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cargar citas del cliente:", err);
    tbody.innerHTML =
      '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--color-muted);">Error de conexión al cargar citas.</td></tr>';
  }
}

/**
 * Abre el modal de confirmación de cancelación de cita con los datos cargados.
 */
function abrirModalCancelarCita(idCita) {
  const modal = document.getElementById("modal-confirmar-cancelar-cita");
  if (!modal) return;

  const cita = ultimasCitasCliente.find((c) => Number(c.id_cita) === Number(idCita));
  if (!cita) {
    console.warn("[PetLand][Cliente] Cita no encontrada en memoria:", idCita);
    return;
  }

  const idInput = document.getElementById("modal-cancelar-cita-id");
  if (idInput) idInput.value = cita.id_cita;

  const srvEl = document.getElementById("modal-cancelar-cita-servicio");
  if (srvEl) srvEl.textContent = cita.nombre_servicio || "Consulta General";

  const petEl = document.getElementById("modal-cancelar-cita-mascota");
  if (petEl) petEl.textContent = cita.nombre_mascota || "Mascota";

  const fhEl = document.getElementById("modal-cancelar-cita-fechahora");
  if (fhEl) fhEl.textContent = `${cita.fecha_formateada || cita.fecha_cita} a las ${cita.hora_formateada || cita.hora_cita}`;

  const profEl = document.getElementById("modal-cancelar-cita-profesional");
  if (profEl) profEl.textContent = cita.profesional || "Veterinario Pet Land";

  const motivoEl = document.getElementById("modal-cancelar-cita-motivo");
  if (motivoEl) motivoEl.value = "";

  const alertBox = document.getElementById("modal-cancelar-cita-alert");
  if (alertBox) {
    alertBox.style.display = "none";
    alertBox.textContent = "";
  }

  const btnConfirm = document.getElementById("btn-confirmar-cancelar-cita");
  if (btnConfirm) {
    btnConfirm.disabled = false;
    btnConfirm.textContent = "CONFIRMAR CANCELACIÓN";
  }

  modal.style.display = "flex";
  document.body.style.overflow = "hidden";
}

/**
 * Cierra el modal de confirmación de cancelación de cita.
 */
function cerrarModalCancelarCita(e) {
  if (e && e.stopPropagation) e.stopPropagation();
  const modal = document.getElementById("modal-confirmar-cancelar-cita");
  if (!modal) return;
  modal.style.display = "none";
  document.body.style.overflow = "";
}

/**
 * Ejecuta la llamada al endpoint para cancelar la cita médica.
 */
async function confirmarCancelarCita(e) {
  if (e && e.preventDefault) e.preventDefault();

  const idCita = Number(document.getElementById("modal-cancelar-cita-id")?.value);
  if (!idCita) return;

  const motivoVal = (document.getElementById("modal-cancelar-cita-motivo")?.value || "").trim();
  const btnConfirm = document.getElementById("btn-confirmar-cancelar-cita");
  const alertBox = document.getElementById("modal-cancelar-cita-alert");

  if (btnConfirm) {
    btnConfirm.disabled = true;
    btnConfirm.textContent = "Cancelando...";
  }

  try {
    const res = await fetchJsonCliente("backend/cliente/citas.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        action: "cancel",
        id_cita: idCita,
        motivo_cancelacion: motivoVal
      })
    });

    if (res && res.success) {
      if (alertBox) {
        mostrarAlerta(alertBox, "Cita cancelada con éxito.", "success");
      }
      setTimeout(() => {
        cerrarModalCancelarCita();
        cargarCitasCliente();
        cargarDashboardCliente();
        cargarNotificacionesCliente();
      }, 700);
    } else {
      if (btnConfirm) {
        btnConfirm.disabled = false;
        btnConfirm.textContent = "CONFIRMAR CANCELACIÓN";
      }
      const msg = (res && res.message) ? res.message : "No fue posible cancelar la cita.";
      if (alertBox) {
        mostrarAlerta(alertBox, msg, "error");
      } else {
        mostrarToastCliente(msg, "error");
      }
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cancelar cita:", err);
    if (btnConfirm) {
      btnConfirm.disabled = false;
      btnConfirm.textContent = "CONFIRMAR CANCELACIÓN";
    }
    const msg = err.message || "Ocurrió un error al procesar la cancelación. Por favor intenta nuevamente.";
    if (alertBox) {
      mostrarAlerta(alertBox, msg, "error");
    } else {
      mostrarToastCliente(msg, "error");
    }
  }
}

window.abrirModalCancelarCita = abrirModalCancelarCita;
window.cerrarModalCancelarCita = cerrarModalCancelarCita;
window.confirmarCancelarCita = confirmarCancelarCita;

/**
 * ── 6. FORMULARIO Y MODAL DE AGENDAMIENTO DE CITAS ────────────────────────────
 */
let reqDisponibilidadSectionCount = 0;
let reqDisponibilidadModalCount = 0;
let catalogoServiciosCliente = [];
let catalogoProfesionalesCliente = [];

/**
 * Determina si el servicio requiere una especialidad médica concreta,
 * replicando exactamente la regla heurística de backend/cliente/citas.php y disponibilidad.php.
 */
function obtenerKeywordRequeridaServicio(nombreServicio) {
  if (!nombreServicio) return null;
  const srvLower = String(nombreServicio).toLowerCase();

  if (srvLower.includes("dermatol")) {
    return "dermatol";
  } else if (
    srvLower.includes("quirúrgic") ||
    srvLower.includes("quirurgic") ||
    srvLower.includes("cirug") ||
    srvLower.includes("esterilizac")
  ) {
    return "cirug";
  } else if (srvLower.includes("neurol")) {
    return "neurol";
  } else if (
    srvLower.includes("felin") &&
    (srvLower.includes("medicina") || srvLower.includes("consulta"))
  ) {
    return "felin";
  }
  return null;
}

/**
 * Valida si un profesional es clínicamente compatible con el servicio.
 */
function esProfesionalCompatibleConServicio(profesional, nombreServicio) {
  const reqKeyword = obtenerKeywordRequeridaServicio(nombreServicio);
  if (!reqKeyword) return true;
  const esp = String(profesional.especialidad || "").toLowerCase();
  return esp.includes(reqKeyword);
}

/**
 * Filtra el selector de profesionales para mostrar únicamente los profesionales compatibles
 * según las reglas clínicas vigentes en el backend. Si el profesional seleccionado previamente
 * deja de ser compatible, revierte a "Cualquier profesional disponible" y notifica al tutor.
 *
 * @param {'section'|'modal'} scope - Contexto del formulario
 * @param {boolean} notificarIncompatibilidad - Si debe mostrar aviso en caso de reajuste
 */
function actualizarProfesionalesSegunServicio(scope = "section", notificarIncompatibilidad = true) {
  const isModal = scope === "modal";
  const prefix = isModal ? "modal-booking-" : "booking-";
  const srvEl = document.getElementById(`${prefix}servicio`);
  const profEl = document.getElementById(`${prefix}profesional`);
  const hintProfEl = document.getElementById(`${prefix}profesional-hint`);

  if (!profEl) return;

  const idServicio = srvEl ? parseInt(srvEl.value, 10) : 0;
  const servicioObj = catalogoServiciosCliente.find(
    (s) => parseInt(s.id_servicio, 10) === idServicio,
  );
  const nombreServicio = servicioObj ? servicioObj.nombre_servicio : "";

  // Filtrar según compatibilidad clínica
  const compatibles = catalogoProfesionalesCliente.filter((p) =>
    esProfesionalCompatibleConServicio(p, nombreServicio),
  );

  const profPrevia = profEl.value ? parseInt(profEl.value, 10) : 0;
  const sigueCompatible =
    profPrevia > 0 &&
    compatibles.some((p) => parseInt(p.id_profesional, 10) === profPrevia);

  const cambioIncompatible = profPrevia > 0 && !sigueCompatible;

  if (compatibles.length === 0 && idServicio > 0) {
    profEl.innerHTML =
      '<option value="" disabled selected>— Sin profesionales habilitados —</option>';
    profEl.disabled = true;
    if (hintProfEl) {
      hintProfEl.textContent =
        "No hay profesionales registrados con la especialidad requerida para este servicio.";
      hintProfEl.style.color = "var(--color-vermilion, #C63C32)";
    }
  } else {
    profEl.disabled = false;
    let html = '<option value="">Cualquier profesional disponible</option>';
    compatibles.forEach((p) => {
      html += `<option value="${p.id_profesional}">${escapeHtml(p.nombre_profesional)} (${escapeHtml(p.especialidad)})</option>`;
    });
    profEl.innerHTML = html;

    if (sigueCompatible) {
      profEl.value = String(profPrevia);
      if (hintProfEl) {
        hintProfEl.textContent = "";
      }
    } else {
      profEl.value = "";
      if (cambioIncompatible && notificarIncompatibilidad && hintProfEl) {
        hintProfEl.textContent =
          'El profesional anterior no atiende este servicio. Se seleccionó "Cualquier profesional disponible".';
        hintProfEl.style.color = "var(--color-vermilion, #C63C32)";
      } else if (hintProfEl) {
        hintProfEl.textContent = "";
      }
    }
  }

  actualizarPreviewProfesional(scope);
}
window.actualizarProfesionalesSegunServicio = actualizarProfesionalesSegunServicio;

/**
 * Actualiza el badge visual del profesional seleccionado en el formulario
 * @param {'section'|'modal'} scope
 */
function actualizarPreviewProfesional(scope = "section") {
  const isModal = scope === "modal";
  const prefix = isModal ? "modal-booking-" : "booking-";
  const profEl = document.getElementById(`${prefix}profesional`);
  const previewEl = document.getElementById(`${prefix}prof-preview`);
  if (!previewEl || !profEl) return;

  const idProf = profEl.value ? parseInt(profEl.value, 10) : 0;
  if (!idProf) {
    previewEl.style.display = "none";
    previewEl.innerHTML = "";
    return;
  }

  const profObj = catalogoProfesionalesCliente.find(
    (p) => parseInt(p.id_profesional, 10) === idProf,
  );
  if (!profObj) {
    previewEl.style.display = "none";
    previewEl.innerHTML = "";
    return;
  }

  const fotoSrc = profObj.foto_url || "assets/images/logo/avatar-default.svg";
  const nombre = escapeHtml(profObj.nombre_profesional);
  const especialidad = escapeHtml(profObj.especialidad || "Veterinario");

  previewEl.innerHTML = `
    <div class="booking-prof-badge-inner">
      <img src="${fotoSrc}" alt="${nombre}" class="booking-prof-badge-img" onerror="this.onerror=null; this.src='assets/images/logo/avatar-default.svg';">
      <div class="booking-prof-badge-info">
        <span class="booking-prof-badge-name">${nombre}</span>
        <span class="booking-prof-badge-esp">${especialidad}</span>
      </div>
    </div>
  `;
  previewEl.style.display = "block";
}

/**
 * Consulta la disponibilidad real desde backend/cliente/disponibilidad.php
 * y actualiza el <select> de horarios de la sección principal o del modal.
 *
 * @param {'section'|'modal'} scope - Contexto del formulario
 */
async function actualizarHorariosDisponibles(scope = "section") {
  const isModal = scope === "modal";
  const prefix = isModal ? "modal-booking-" : "booking-";
  const btnId = isModal ? "btn-modal-submit-cita" : "btn-submit-cita";
  const hintId = isModal ? "modal-booking-hora-hint" : "booking-hora-hint";

  const srvEl = document.getElementById(`${prefix}servicio`);
  const fecEl = document.getElementById(`${prefix}fecha`);
  const profEl = document.getElementById(`${prefix}profesional`);
  const horaEl = document.getElementById(`${prefix}hora`);
  const submitBtn = document.getElementById(btnId);
  const hintEl = document.getElementById(hintId);

  if (!horaEl) return;

  const idServicio = srvEl ? parseInt(srvEl.value, 10) : 0;
  const fechaVal = fecEl ? fecEl.value.trim() : "";
  const idProf = profEl && profEl.value ? parseInt(profEl.value, 10) : 0;

  // Si aún no se selecciona fecha o servicio válido
  if (!idServicio || !fechaVal) {
    horaEl.innerHTML = '<option value="">Selecciona fecha y servicio...</option>';
    horaEl.disabled = true;
    if (hintEl) {
      hintEl.textContent = "Indica el servicio y la fecha para consultar horarios disponibles.";
      hintEl.style.color = "var(--color-muted)";
    }
    return;
  }

  const reqId = isModal
    ? ++reqDisponibilidadModalCount
    : ++reqDisponibilidadSectionCount;

  // Estado visual de carga y bloqueo preventivo
  horaEl.disabled = true;
  horaEl.innerHTML = '<option value="">Consultando disponibilidad real...</option>';
  if (hintEl) {
    hintEl.textContent = "Verificando turnos y disponibilidad con el equipo veterinario...";
    hintEl.style.color = "var(--color-muted)";
  }
  if (submitBtn) {
    submitBtn.disabled = true;
  }

  try {
    const url = `backend/cliente/disponibilidad.php?id_servicio=${encodeURIComponent(idServicio)}&fecha=${encodeURIComponent(fechaVal)}&id_profesional=${encodeURIComponent(idProf)}`;
    const res = await fetchJsonCliente(url);

    // Evitar que respuestas desfasadas sobrescriban una selección posterior
    const latestReqId = isModal
      ? reqDisponibilidadModalCount
      : reqDisponibilidadSectionCount;
    if (reqId !== latestReqId) return;

    if (!res || !res.success || !Array.isArray(res.horarios_disponibles)) {
      throw new Error(res?.message || "Error al obtener horarios.");
    }

    const disponibles = res.horarios_disponibles;

    if (disponibles.length === 0) {
      horaEl.innerHTML = '<option value="" disabled selected>— Sin horarios disponibles —</option>';
      horaEl.disabled = true;
      if (hintEl) {
        if (idProf > 0) {
          const profNombre =
            profEl && profEl.selectedIndex > 0
              ? profEl.options[profEl.selectedIndex].text.split("(")[0].trim()
              : "El profesional seleccionado";
          hintEl.textContent = `${profNombre} no atiende turnos en la fecha seleccionada. Elige otro día o selecciona "Cualquier profesional disponible".`;
        } else {
          hintEl.textContent =
            "No hay turnos disponibles para este servicio en la fecha seleccionada. Por favor elige otro día.";
        }
        hintEl.style.color = "var(--color-vermilion, #C63C32)";
      }
      if (submitBtn) {
        submitBtn.disabled = true;
      }
      return;
    }

    // Poblar con las horas reales disponibles
    const horaPrevia = horaEl.value;
    const horaSigueDisponible = disponibles.includes(horaPrevia);

    horaEl.innerHTML =
      '<option value="">Selecciona un horario disponible...</option>' +
      disponibles
        .map(
          (h) => `<option value="${escapeHtml(h)}">${escapeHtml(h)} hrs</option>`,
        )
        .join("");

    if (horaSigueDisponible) {
      horaEl.value = horaPrevia;
    } else {
      horaEl.value = "";
    }

    horaEl.disabled = false;

    if (hintEl) {
      const sufijo = idProf > 0 ? " con el profesional seleccionado." : " para atención.";
      hintEl.textContent = `${disponibles.length} horario(s) disponible(s)${sufijo}`;
      hintEl.style.color = "#2E7D32";
    }

    if (submitBtn) {
      submitBtn.disabled = false;
    }
  } catch (err) {
    const latestReqId = isModal
      ? reqDisponibilidadModalCount
      : reqDisponibilidadSectionCount;
    if (reqId !== latestReqId) return;

    console.error(`[PetLand][Cliente] Error al consultar disponibilidad (${scope}):`, err);
    horaEl.innerHTML = '<option value="" disabled selected>— Error al cargar disponibilidad —</option>';
    horaEl.disabled = true;
    if (hintEl) {
      hintEl.textContent = "No fue posible conectar con el servicio de horarios. Intenta nuevamente.";
      hintEl.style.color = "var(--color-vermilion, #C63C32)";
    }
    if (submitBtn) {
      submitBtn.disabled = true;
    }
  }
}
window.actualizarHorariosDisponibles = actualizarHorariosDisponibles;

function inicializarListenersDisponibilidad() {
  if (window.__petland_disponibilidad_listeners_init) return;
  window.__petland_disponibilidad_listeners_init = true;

  // 1. Listeners para la sección principal
  const srvSection = document.getElementById("booking-servicio");
  if (srvSection) {
    srvSection.addEventListener("change", () => {
      actualizarProfesionalesSegunServicio("section", true);
      actualizarHorariosDisponibles("section");
    });
  }

  const profSection = document.getElementById("booking-profesional");
  if (profSection) {
    profSection.addEventListener("change", () => {
      const hint = document.getElementById("booking-profesional-hint");
      if (hint) hint.textContent = "";
      actualizarPreviewProfesional("section");
      actualizarHorariosDisponibles("section");
    });
  }

  ["booking-fecha", "booking-mascota"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("change", () => actualizarHorariosDisponibles("section"));
    }
  });

  // 2. Listeners para el modal
  const srvModal = document.getElementById("modal-booking-servicio");
  if (srvModal) {
    srvModal.addEventListener("change", () => {
      actualizarProfesionalesSegunServicio("modal", true);
      actualizarHorariosDisponibles("modal");
    });
  }

  const profModal = document.getElementById("modal-booking-profesional");
  if (profModal) {
    profModal.addEventListener("change", () => {
      const hint = document.getElementById("modal-booking-profesional-hint");
      if (hint) hint.textContent = "";
      actualizarPreviewProfesional("modal");
      actualizarHorariosDisponibles("modal");
    });
  }

  ["modal-booking-fecha", "modal-booking-mascota"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("change", () => actualizarHorariosDisponibles("modal"));
    }
  });
}

async function cargarOpcionesAgendar() {
  try {
    const res = await fetchJsonCliente(
      "backend/cliente/citas.php?action=options",
    );

    if (!res.success || !res.data) return;

    const { mascotas, servicios, profesionales } = res.data;
    catalogoServiciosCliente = Array.isArray(servicios) ? servicios : [];
    catalogoProfesionalesCliente = Array.isArray(profesionales) ? profesionales : [];

    const selMascota = document.getElementById("booking-mascota");
    const alertBox = document.getElementById("agendar-alert-box");
    const submitBtn = document.getElementById("btn-submit-cita");

    const modalSelMascota = document.getElementById("modal-booking-mascota");
    const modalAlertBox = document.getElementById("modal-agendar-alert-box");
    const modalSubmitBtn = document.getElementById("btn-modal-submit-cita");

    // Helper para rellenar selector de mascotas
    const rellenarMascotas = (selectEl, alertEl, btnEl) => {
      if (!selectEl) return;
      if (!mascotas || mascotas.length === 0) {
        selectEl.innerHTML =
          '<option value="" disabled selected>— Sin mascotas registradas —</option>';
        if (alertEl) {
          alertEl.className = "alert alert-info";
          alertEl.style.display = "flex";
          alertEl.style.alignItems = "center";
          alertEl.style.justifyContent = "space-between";
          alertEl.style.flexWrap = "wrap";
          alertEl.style.gap = "10px";
          alertEl.innerHTML = `
                        <span>No tienes mascotas registradas. Registra una mascota antes de solicitar una hora.</span>
                        <button type="button" class="btn btn-primary btn-sm" onclick="cerrarModalAgendarCitaCliente(); cambiarSeccionCliente('seccion-mascotas', event); setTimeout(() => toggleFormularioNuevaMascota(null, true), 100);">+ Registrar mascota</button>
                    `;
        }
        if (btnEl) btnEl.disabled = true;
      } else {
        selectEl.innerHTML =
          '<option value="">Selecciona tu mascota...</option>' +
          mascotas
            .map(
              (m) =>
                `<option value="${m.id_mascota}">${escapeHtml(m.nombre)} — ${escapeHtml(m.especie)} — ${escapeHtml(m.raza || "Mestizo")}</option>`,
            )
            .join("");
        if (alertEl) alertEl.style.display = "none";
        if (btnEl) btnEl.disabled = false;
      }
    };

    rellenarMascotas(selMascota, alertBox, submitBtn);
    rellenarMascotas(modalSelMascota, modalAlertBox, modalSubmitBtn);

    // Helper para rellenar servicios
    const rellenarServicios = (selectEl) => {
      if (!selectEl) return;
      selectEl.innerHTML =
        '<option value="">Seleccione servicio requerido...</option>' +
        servicios
          .map(
            (s) =>
              `<option value="${s.id_servicio}">${escapeHtml(s.nombre_servicio)} ($${formatMoney(s.precio)})</option>`,
          )
          .join("");
    };
    rellenarServicios(document.getElementById("booking-servicio"));
    rellenarServicios(document.getElementById("modal-booking-servicio"));

    // Inicializar listas de profesionales compatibles
    actualizarProfesionalesSegunServicio("section", false);
    actualizarProfesionalesSegunServicio("modal", false);

    // Establecer fecha mínima hoy
    const hoy = new Date().toISOString().split("T")[0];
    const inputFecha = document.getElementById("booking-fecha");
    if (inputFecha) {
      inputFecha.min = hoy;
      if (!inputFecha.value) inputFecha.value = hoy;
      if (typeof initPetLandDatePicker === "function") {
        initPetLandDatePicker(inputFecha, { minDate: hoy });
      }
    }
    const modalInputFecha = document.getElementById("modal-booking-fecha");
    if (modalInputFecha) {
      modalInputFecha.min = hoy;
      if (!modalInputFecha.value) modalInputFecha.value = hoy;
      if (typeof initPetLandDatePicker === "function") {
        initPetLandDatePicker(modalInputFecha, { minDate: hoy });
      }
    }

    // Inicializar escuchadores y consultar disponibilidad inicial
    inicializarListenersDisponibilidad();
    actualizarHorariosDisponibles("section");
  } catch (err) {
    console.error(
      "[PetLand][Cliente] Error al cargar opciones de agendamiento:",
      err,
    );
  }
}

/**
 * Control del Modal de Agendamiento de Citas (Sin abandonar la vista actual)
 */
async function abrirModalAgendarCitaCliente(event) {
  if (event && event.preventDefault) event.preventDefault();

  const modal = document.getElementById("modal-agendar-cita-cliente");
  const form =
    document.getElementById("form-modal-solicitar-cita") ||
    document.getElementById("form-modal-agendar-cita");
  const alertBox = document.getElementById("modal-agendar-alert-box");

  if (form && typeof form.reset === "function") form.reset();
  if (alertBox) {
    alertBox.style.display = "none";
    alertBox.textContent = "";
  }

  // Cargar opciones actualizadas
  await cargarOpcionesAgendar();

  // Si tenemos una mascota seleccionada en ficha, preseleccionarla
  if (idMascotaFichaActual) {
    const modalSelMascota = document.getElementById("modal-booking-mascota");
    if (modalSelMascota) {
      modalSelMascota.value = idMascotaFichaActual;
    }
  }

  // Limpiar avisos residuales de profesionales en modal
  const modalProfHint = document.getElementById("modal-booking-profesional-hint");
  if (modalProfHint) modalProfHint.textContent = "";

  // Sincronizar profesionales del modal según el servicio seleccionado
  actualizarProfesionalesSegunServicio("modal", false);

  // Consultar disponibilidad del modal
  actualizarHorariosDisponibles("modal");

  if (modal) {
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
  }
}

function cerrarModalAgendarCitaCliente(event) {
  if (window.PetLandDatePicker && typeof window.PetLandDatePicker.closeAll === "function") {
    window.PetLandDatePicker.closeAll();
  }
  if (event && event.preventDefault) event.preventDefault();
  const modal = document.getElementById("modal-agendar-cita-cliente");
  if (modal) {
    modal.style.display = "none";
    document.body.style.overflow = "";
  }
}

function handleBackdropClickAgendar(event) {
  if (event.target && event.target.id === "modal-agendar-cita-cliente") {
    cerrarModalAgendarCitaCliente(event);
  }
}

async function solicitarCitaModalCliente(event) {
  if (event && event.preventDefault) event.preventDefault();

  const alertBox = document.getElementById("modal-agendar-alert-box");
  const submitBtn = document.getElementById("btn-modal-submit-cita");

  const idMascota = document.getElementById("modal-booking-mascota")?.value;
  const idServicio = document.getElementById("modal-booking-servicio")?.value;
  const idProfesional = document.getElementById(
    "modal-booking-profesional",
  )?.value;
  const fechaCita = document.getElementById("modal-booking-fecha")?.value;
  const horaCita = document.getElementById("modal-booking-hora")?.value;
  const motivo = document.getElementById("modal-booking-motivo")?.value?.trim();
  const observaciones = document
    .getElementById("modal-booking-obs")
    ?.value?.trim();

  const modalHoraEl = document.getElementById("modal-booking-hora");

  if (!idMascota || !idServicio || !fechaCita || !horaCita || !motivo) {
    mostrarAlerta(
      alertBox,
      "Por favor completa todos los campos obligatorios.",
      "error",
    );
    return;
  }

  if (!horaCita || (modalHoraEl && modalHoraEl.disabled)) {
    mostrarAlerta(
      alertBox,
      "Por favor selecciona una fecha y horario disponible válido.",
      "error",
    );
    return;
  }

  const originalBtnText = submitBtn
    ? submitBtn.textContent
    : "Confirmar y solicitar hora";
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Enviando solicitud...";
  }

  try {
    const res = await fetchJsonCliente("backend/cliente/citas.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id_mascota: parseInt(idMascota, 10),
        id_servicio: parseInt(idServicio, 10),
        id_profesional: idProfesional ? parseInt(idProfesional, 10) : null,
        fecha_cita: fechaCita,
        hora_cita: horaCita,
        motivo: motivo,
        observaciones: observaciones,
      }),
    });

    if (res.success) {
      mostrarAlerta(
        alertBox,
        res.message || "¡Cita solicitada exitosamente!",
        "success",
      );

      const formModal =
        document.getElementById("form-modal-solicitar-cita") ||
        document.getElementById("form-modal-agendar-cita");
      if (formModal && typeof formModal.reset === "function") {
        formModal.reset();
      }

      if (modalHoraEl) {
        modalHoraEl.innerHTML = '<option value="">Selecciona fecha y servicio...</option>';
        modalHoraEl.disabled = true;
      }
      const modalHint = document.getElementById("modal-booking-hora-hint");
      if (modalHint) modalHint.textContent = "";
      const modalProfHint = document.getElementById("modal-booking-profesional-hint");
      if (modalProfHint) modalProfHint.textContent = "";
      actualizarProfesionalesSegunServicio("modal", false);

      // Actualizar citas y notificaciones en segundo plano
      cargarCitasCliente();
      cargarNotificacionesCliente();
      cargarDashboardCliente();

      setTimeout(() => {
        cerrarModalAgendarCitaCliente();
        if (alertBox) alertBox.style.display = "none";
      }, 1200);
    } else {
      mostrarAlerta(
        alertBox,
        res.message || "No fue posible registrar la cita.",
        "error",
      );
    }
  } catch (err) {
    console.error(
      "[PetLand][Cliente] Error al solicitar cita desde modal:",
      err,
    );
    mostrarAlerta(
      alertBox,
      "Ocurrió un error al procesar la reserva. Intenta nuevamente.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  }
}

async function solicitarCitaCliente(event) {
  if (event && event.preventDefault) event.preventDefault();

  const alertBox = document.getElementById("agendar-alert-box");
  const submitBtn = document.getElementById("btn-submit-cita");

  const idMascota = document.getElementById("booking-mascota").value;
  const idServicio = document.getElementById("booking-servicio").value;
  const idProfesional = document.getElementById("booking-profesional").value;
  const fechaCita = document.getElementById("booking-fecha").value;
  const horaCita = document.getElementById("booking-hora").value;
  const motivo = document.getElementById("booking-motivo").value.trim();
  const observaciones = document.getElementById("booking-obs").value.trim();

  const horaEl = document.getElementById("booking-hora");

  if (!idMascota || !idServicio || !fechaCita || !horaCita || !motivo) {
    mostrarAlerta(
      alertBox,
      "Por favor completa todos los campos obligatorios.",
      "error",
    );
    return;
  }

  if (!horaCita || (horaEl && horaEl.disabled)) {
    mostrarAlerta(
      alertBox,
      "Por favor selecciona una fecha y horario disponible válido.",
      "error",
    );
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Enviando solicitud...";
  }

  try {
    const res = await fetchJsonCliente("backend/cliente/citas.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id_mascota: parseInt(idMascota, 10),
        id_servicio: parseInt(idServicio, 10),
        id_profesional: idProfesional ? parseInt(idProfesional, 10) : null,
        fecha_cita: fechaCita,
        hora_cita: horaCita,
        motivo: motivo,
        observaciones: observaciones,
      }),
    });

    if (res.success) {
      mostrarAlerta(
        alertBox,
        res.message || "¡Cita solicitada exitosamente!",
        "success",
      );
      document.getElementById("form-solicitar-cita").reset();

      if (horaEl) {
        horaEl.innerHTML = '<option value="">Selecciona fecha y servicio...</option>';
        horaEl.disabled = true;
      }
      const hint = document.getElementById("booking-hora-hint");
      if (hint) hint.textContent = "";
      const profHint = document.getElementById("booking-profesional-hint");
      if (profHint) profHint.textContent = "";
      actualizarProfesionalesSegunServicio("section", false);

      // Actualizar citas y notificaciones
      cargarCitasCliente();
      cargarNotificacionesCliente();
      cargarDashboardCliente();

      setTimeout(() => {
        cambiarSeccionCliente("seccion-citas");
        if (alertBox) alertBox.style.display = "none";
      }, 1400);
    } else {
      mostrarAlerta(
        alertBox,
        res.message || "No fue posible registrar la cita.",
        "error",
      );
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al solicitar cita:", err);
    mostrarAlerta(
      alertBox,
      "Ocurrió un error al procesar la reserva. Intenta nuevamente.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Solicitar hora";
    }
  }
}
window.solicitarCitaCliente = solicitarCitaCliente;
window.abrirModalAgendarCitaCliente = abrirModalAgendarCitaCliente;
window.cerrarModalAgendarCitaCliente = cerrarModalAgendarCitaCliente;
window.handleBackdropClickAgendar = handleBackdropClickAgendar;
window.solicitarCitaModalCliente = solicitarCitaModalCliente;

/**
 * ── 7. HISTORIAL CLÍNICO ─────────────────────────────────────────────────────
 */
async function cargarHistorialCliente() {
  const tbody = document.getElementById("historial-table-tbody");
  if (!tbody) return;

  try {
    const res = await fetchJsonCliente("backend/cliente/historial.php");

    if (!res.success) {
      tbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--color-muted);">No hay historial disponible.</td></tr>';
      return;
    }

    const historial = res.data || [];

    if (historial.length === 0) {
      tbody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align:center;padding:28px;color:var(--color-muted);">
                        No hay antecedentes clínicos registrados aún para tus mascotas.
                    </td>
                </tr>
            `;
      return;
    }

    tbody.innerHTML = historial
      .map(
        (h) => `
            <tr>
                <td><strong>${escapeHtml(h.fecha_formateada || h.fecha_atencion)}</strong></td>
                <td class="cell-name">${escapeHtml(h.nombre_mascota)} <small style="color:var(--color-muted);">(${escapeHtml(h.especie_mascota)})</small></td>
                <td><strong>${escapeHtml(h.motivo || "Atención general")}</strong><br><small style="color:var(--color-muted);">${escapeHtml(h.diagnostico || "")}</small></td>
                <td>${escapeHtml(h.profesional)}</td>
                <td>${escapeHtml(h.indicaciones || "Control de rutina")}</td>
            </tr>
        `,
      )
      .join("");

    restaurarScrollCliente();
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cargar historial clínico:", err);
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--color-muted);">Error de conexión al cargar historial.</td></tr>';
  }
}

/**
 * ── 8. PERFIL DEL TUTOR & CONFIGURACIÓN ───────────────────────────────────────
 */
async function cargarPerfilCliente() {
  const alertBox = document.getElementById("perfil-alert-box");
  const passAlertBox = document.getElementById("password-alert-box");
  if (alertBox) alertBox.style.display = "none";
  if (passAlertBox) passAlertBox.style.display = "none";

  try {
    const res = await fetchJsonCliente("backend/cliente/perfil.php");

    if (!res.success || !res.data) return;

    const p = res.data;
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val || "";
    };

    setVal("perfil-nombre", p.nombre);
    setVal("perfil-apellido", p.apellido);
    setVal("perfil-rut", p.rut);
    setVal("perfil-email", p.email);
    setVal("perfil-telefono", p.telefono);
    setVal("perfil-direccion", p.direccion);
    setVal("perfil-comuna", p.comuna || "");

    // Actualizar tarjeta de resumen
    const nombreCompleto =
      `${p.nombre || ""} ${p.apellido || ""}`.trim() || "Tutor Pet Land";
    const iniciales =
      (
        (p.nombre ? p.nombre.charAt(0) : "") +
        (p.apellido ? p.apellido.charAt(0) : "")
      ).toUpperCase() || "PL";

    const cardNombre = document.getElementById("perfil-card-nombre");
    const cardEmail = document.getElementById("perfil-card-email");
    const cardRut = document.getElementById("perfil-card-rut");
    const cardAvatar = document.getElementById("perfil-card-avatar");
    const cardEstado = document.getElementById("perfil-card-estado");

    if (cardNombre) cardNombre.textContent = nombreCompleto;
    if (cardEmail) cardEmail.textContent = p.email || "—";
    if (cardRut) cardRut.textContent = p.rut || "—";
    if (cardAvatar) cardAvatar.textContent = iniciales;
    if (cardEstado)
      cardEstado.textContent = p.estado ? p.estado.toUpperCase() : "ACTIVA";

    restaurarScrollCliente();
  } catch (err) {
    console.error(
      "[PetLand][Cliente] Error al cargar perfil del cliente:",
      err,
    );
  }
}
window.cargarPerfilCliente = cargarPerfilCliente;

async function guardarPerfilCliente(event) {
  if (event && event.preventDefault) event.preventDefault();

  const alertBox = document.getElementById("perfil-alert-box");
  const submitBtn = document.getElementById("btn-submit-perfil");

  const nombre = document.getElementById("perfil-nombre").value.trim();
  const apellido = document.getElementById("perfil-apellido").value.trim();
  const telefono = document.getElementById("perfil-telefono").value.trim();
  const direccion = document.getElementById("perfil-direccion").value.trim();
  const comuna = document.getElementById("perfil-comuna").value.trim();

  if (!nombre || !apellido) {
    mostrarAlerta(alertBox, "El nombre y apellido son obligatorios.", "error");
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "GUARDANDO...";
  }

  try {
    const res = await fetchJsonCliente("backend/cliente/perfil.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_profile",
        nombre,
        apellido,
        telefono,
        direccion,
        comuna,
      }),
    });

    if (res.success) {
      mostrarAlerta(alertBox, "Cambios guardados correctamente.", "success");

      const nombreCompleto = `${nombre} ${apellido}`.trim();
      const iniciales = (
        (nombre.charAt(0) || "M") + (apellido.charAt(0) || "G")
      ).toUpperCase();

      const nameEl = document.getElementById("sidebar-user-name");
      const avatarEl = document.getElementById("sidebar-user-avatar");
      const welcomeEl = document.getElementById("welcome-user-name");
      const greetingEl = document.getElementById("topbar-greeting-name");
      const cardNombre = document.getElementById("perfil-card-nombre");
      const cardAvatar = document.getElementById("perfil-card-avatar");

      if (nameEl) nameEl.textContent = nombreCompleto;
      if (avatarEl) avatarEl.textContent = iniciales;
      if (welcomeEl) welcomeEl.textContent = `¡Hola, ${nombre}!`;
      if (greetingEl) greetingEl.textContent = nombreCompleto;
      if (cardNombre) cardNombre.textContent = nombreCompleto;
      if (cardAvatar) cardAvatar.textContent = iniciales;
    } else {
      mostrarAlerta(
        alertBox,
        res.message || "No fue posible actualizar el perfil.",
        "error",
      );
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al guardar perfil:", err);
    mostrarAlerta(
      alertBox,
      "Ocurrió un error al actualizar los datos.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "GUARDAR CAMBIOS";
    }
  }
}
window.guardarPerfilCliente = guardarPerfilCliente;

async function cambiarPasswordCliente(event) {
  if (event && event.preventDefault) event.preventDefault();

  const alertBox = document.getElementById("password-alert-box");
  const submitBtn = document.getElementById("btn-submit-password");

  const passActual = document.getElementById("pass-actual").value;
  const passNueva = document.getElementById("pass-nueva").value;
  const passConfirmar = document.getElementById("pass-confirmar").value;

  if (!passActual || !passNueva || !passConfirmar) {
    mostrarAlerta(
      alertBox,
      "Por favor completa todos los campos de contraseña.",
      "error",
    );
    return;
  }

  if (passActual === passNueva) {
    mostrarAlerta(
      alertBox,
      "La nueva contraseña no puede ser idéntica a la contraseña actual.",
      "error",
    );
    return;
  }

  if (passNueva !== passConfirmar) {
    mostrarAlerta(
      alertBox,
      "La nueva contraseña y su confirmación no coinciden.",
      "error",
    );
    return;
  }

  if (passNueva.trim() === "") {
    mostrarAlerta(
      alertBox,
      "La nueva contraseña no puede estar compuesta solo por espacios.",
      "error",
    );
    return;
  }

  if (passNueva.length < 8 || passNueva.length > 128) {
    mostrarAlerta(
      alertBox,
      "La nueva contraseña debe tener entre 8 y 128 caracteres.",
      "error",
    );
    return;
  }

  if (!/[A-Z]/.test(passNueva) || !/[a-z]/.test(passNueva) || !/[0-9]/.test(passNueva) || !/[^A-Za-z0-9]/.test(passNueva)) {
    mostrarAlerta(
      alertBox,
      "La nueva contraseña debe incluir al menos una mayúscula, una minúscula, un número y un carácter especial.",
      "error",
    );
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "CAMBIANDO...";
  }

  try {
    const res = await fetchJsonCliente("backend/cliente/perfil.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "change_password",
        password_actual: passActual,
        password_nueva: passNueva,
        password_confirmar: passConfirmar,
      }),
    });

    if (res.success) {
      mostrarAlerta(
        alertBox,
        res.message || "¡Contraseña actualizada correctamente!",
        "success",
      );
      document.getElementById("form-password-cliente").reset();
    } else {
      mostrarAlerta(
        alertBox,
        res.message || "No fue posible actualizar la contraseña.",
        "error",
      );
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cambiar contraseña:", err);
    mostrarAlerta(
      alertBox,
      "Ocurrió un error al cambiar la contraseña.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "CAMBIAR CONTRASEÑA";
    }
  }
}
window.cambiarPasswordCliente = cambiarPasswordCliente;

function togglePassVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isPassword = input.type === "password";
  input.type = isPassword ? "text" : "password";

  if (btn) {
    btn.innerHTML = isPassword
      ? `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
                <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
        `
      : `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
            </svg>
        `;
  }
}
window.togglePassVisibility = togglePassVisibility;

/**
 * Helper para formatear badges de estado en tratamientos médicos
 */
function renderBadgeTratamiento(estado) {
  const est = String(estado || "Activo").toLowerCase();
  if (est.includes("act") || est.includes("curso") || est.includes("vigent")) {
    return '<span class="badge badge-confirmed">Activo</span>';
  } else if (
    est.includes("fin") ||
    est.includes("comp") ||
    est.includes("term")
  ) {
    return '<span class="badge badge-completed">Finalizado</span>';
  } else if (est.includes("pend") || est.includes("prog")) {
    return '<span class="badge badge-pending">Pendiente</span>';
  }
  return `<span class="badge badge-confirmed">${escapeHtml(estado || "Activo")}</span>`;
}

/**
 * ── 9. MÓDULO VACUNAS & TRATAMIENTOS (FICHA MÉDICA DE LA MASCOTA) ─────────────
 */
async function cargarFichaMascota(idMascota = 0) {
  const nameEl = document.getElementById("ficha-pet-nombre");
  const infoEl = document.getElementById("ficha-pet-tutor-info");
  const tagsEl = document.getElementById("ficha-pet-tags");
  const estadoEl = document.getElementById("ficha-pet-estado");
  const selectorEl = document.getElementById("ficha-pet-selector");
  const iconEl = document.getElementById("ficha-pet-icon");
  const vacunasBox = document.getElementById("ficha-vacunas-container");
  const tratBox = document.getElementById("ficha-tratamientos-container");

  try {
    if (listaMascotasCliente.length === 0) {
      try {
        const resM = await fetchJsonCliente("backend/cliente/mascotas.php");
        listaMascotasCliente = resM.data || [];
      } catch (e) {}
    }

    let targetId =
      idMascota || idMascotaFichaActual || obtenerIdMascotaSeleccionada() || 0;
    if (listaMascotasCliente.length > 0) {
      const petValida = listaMascotasCliente.find(
        (m) => Number(m.id_mascota) === Number(targetId),
      );
      if (!petValida) {
        targetId = parseInt(listaMascotasCliente[0].id_mascota, 10);
        guardarIdMascotaSeleccionada(targetId);
      }
    }

    const url = targetId
      ? `backend/cliente/ficha.php?id_mascota=${targetId}`
      : "backend/cliente/ficha.php";

    let res;
    try {
      res = await fetchJsonCliente(url);
    } catch (err) {
      if (err.message && err.message.includes("403")) {
        console.warn(
          "[PetLand][Cliente] Mascota no pertenece a este tutor, fallback a primera mascota",
        );
        sessionStorage.removeItem("petland_cliente_ficha_pet_id");
        sessionStorage.removeItem("cliente_ficha_pet_id");
        if (listaMascotasCliente.length > 0) {
          const fallbackId = parseInt(listaMascotasCliente[0].id_mascota, 10);
          guardarIdMascotaSeleccionada(fallbackId);
          return cargarFichaMascota(fallbackId);
        }
        cambiarSeccionCliente("seccion-mascotas");
        return;
      }
      throw err;
    }

    if (!res.success || !res.data) {
      if (nameEl) nameEl.textContent = "Sin mascota seleccionada";
      if (infoEl)
        infoEl.textContent =
          "Selecciona una mascota del catálogo para revisar sus vacunas y tratamientos.";
      if (iconEl) iconEl.innerHTML = getPetSpeciesIcon("");
      return;
    }

    const { mascota, nombre_tutor, ultima_consulta, vacunas, tratamientos } =
      res.data;
    idMascotaFichaActual = parseInt(mascota.id_mascota, 10);
    guardarIdMascotaSeleccionada(idMascotaFichaActual);

    // 1. Selector de mascotas en cabecera
    if (selectorEl) {
      if (listaMascotasCliente.length === 0) {
        const resM = await fetchJsonCliente("backend/cliente/mascotas.php");
        listaMascotasCliente = resM.data || [];
      }
      selectorEl.innerHTML = listaMascotasCliente
        .map(
          (m) => `
                <option value="${m.id_mascota}" ${Number(m.id_mascota) === Number(mascota.id_mascota) ? "selected" : ""}>
                    ${escapeHtml(m.nombre)} — ${escapeHtml(m.especie || "Mascota")}
                </option>
            `,
        )
        .join("");
    }

    // 2. Banner de Paciente e Icono/Foto Dinámico
    if (iconEl) {
      const fotoUrl = obtenerFotoMascota(mascota);
      const iconSvg = getPetSpeciesIcon(mascota ? mascota.especie : "");
      if (fotoUrl) {
        iconEl.innerHTML = `
                    <img src="${escapeHtml(fotoUrl)}" 
                         alt="${escapeHtml(mascota.nombre || "Mascota")}" 
                         class="pet-photo-img" 
                         onerror="this.onerror=null; this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';" />
                    <div class="pet-photo-fallback" style="display:none; width:100%; height:100%; align-items:center; justify-content:center;">
                        ${iconSvg}
                    </div>
                `.trim();
      } else {
        iconEl.innerHTML = iconSvg;
      }
    }
    if (nameEl) nameEl.textContent = mascota.nombre;
    if (estadoEl)
      estadoEl.textContent =
        (mascota.estado || "Activo").charAt(0).toUpperCase() +
        (mascota.estado || "Activo").slice(1);
    const tutorFicha =
      nombre_tutor ||
      (clienteActual ? clienteActual.nombre_completo : "") ||
      "Tutor";
    if (infoEl)
      infoEl.textContent = `Tutor: ${tutorFicha} · Paciente #${String(mascota.id_mascota).padStart(4, "0")}`;
    if (tagsEl) {
      tagsEl.innerHTML = `
                <span class="pet-tag">${escapeHtml(mascota.especie || "Mascota")}</span>
                <span class="pet-tag">${escapeHtml(mascota.raza || "Mestizo")}</span>
                <span class="pet-tag">${escapeHtml(mascota.sexo || "—")}</span>
                ${mascota.microchip ? `<span class="pet-tag">Microchip: ${escapeHtml(mascota.microchip)}</span>` : ""}
            `;
    }

    // 3. Grilla de especificaciones rápidas
    const setSpec = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text || "—";
    };

    setSpec("ficha-spec-especie", mascota.especie || "Canino");
    setSpec("ficha-spec-raza", mascota.raza || "Mestizo");
    setSpec("ficha-spec-edad", calcularEdadTexto(mascota.fecha_nacimiento));
    setSpec(
      "ficha-spec-peso",
      mascota.peso_kg ? `${parseFloat(mascota.peso_kg)} kg` : "—",
    );
    setSpec("ficha-spec-sexo", mascota.sexo || "—");
    setSpec(
      "ficha-spec-ultima-consulta",
      ultima_consulta || "Sin atenciones registradas",
    );

    // 4. Sección Vacunación y Desparasitación
    if (vacunasBox) {
      if (!vacunas || vacunas.length === 0) {
        vacunasBox.innerHTML = `
                    <div class="empty-state-compact" style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 28px 16px; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm); margin: 4px 0;">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-gold); flex-shrink: 0;" aria-hidden="true">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                        </svg>
                        <span style="font-weight: 600; font-size: 0.88rem;">Sin registros de vacunación.</span>
                    </div>
                `;
      } else {
        vacunasBox.innerHTML = `
                    <div class="table-wrap">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th style="white-space: nowrap;">Fecha</th>
                                    <th>Vacuna</th>
                                    <th>Lote</th>
                                    <th>Próximo refuerzo</th>
                                    <th>Profesional</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${vacunas
                                  .map(
                                    (v) => `
                                    <tr>
                                        <td><strong style="white-space: nowrap;">${escapeHtml(v.fecha_aplicacion)}</strong></td>
                                        <td>${escapeHtml(v.nombre_vacuna)}</td>
                                        <td>${escapeHtml(v.lote || "—")}</td>
                                        <td>${v.fecha_proxima_dosis ? `<strong>${escapeHtml(v.fecha_proxima_dosis)}</strong>` : '<span style="color:var(--color-muted);">Al día</span>'}</td>
                                        <td>${escapeHtml(v.profesional)}</td>
                                    </tr>
                                `,
                                  )
                                  .join("")}
                            </tbody>
                        </table>
                    </div>
                `;
      }
    }

    // 5. Sección Tratamientos Activos
    if (tratBox) {
      if (!tratamientos || tratamientos.length === 0) {
        tratBox.innerHTML = `
                    <div class="empty-state-compact" style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 28px 16px; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm); margin: 4px 0;">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-gold); flex-shrink: 0;" aria-hidden="true">
                            <rect x="2" y="7" width="20" height="14" rx="2" ry="2"/>
                            <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>
                        </svg>
                        <span style="font-weight: 600; font-size: 0.88rem;">Sin tratamientos activos.</span>
                    </div>
                `;
      } else {
        tratBox.innerHTML = `
                    <div class="table-wrap">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th style="white-space: nowrap;">Fecha de inicio</th>
                                    <th>Tratamiento</th>
                                    <th>Descripción</th>
                                    <th>Término</th>
                                    <th>Estado</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tratamientos
                                  .map(
                                    (t) => `
                                    <tr>
                                        <td><strong style="white-space: nowrap;">${escapeHtml(t.fecha_inicio)}</strong></td>
                                        <td><strong>${escapeHtml(t.titulo)}</strong></td>
                                        <td>${escapeHtml(t.descripcion)}</td>
                                        <td>${escapeHtml(t.fecha_termino || "Indefinido")}</td>
                                        <td>${renderBadgeTratamiento(t.estado)}</td>
                                    </tr>
                                `,
                                  )
                                  .join("")}
                            </tbody>
                        </table>
                    </div>
                `;
      }
    }

    // 6. Sección Documentos de la Mascota (RF-9)
    await cargarDocumentosMascota(idMascotaFichaActual);

    restaurarScrollCliente();
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cargar ficha de mascota:", err);
    if (nameEl) nameEl.textContent = "Error al cargar ficha";
  }
}

/**
 * ── 9.1 GESTIÓN DE DOCUMENTOS Y ANTECEDENTES (RF-9) ──────────────────────────
 */
async function cargarDocumentosMascota(idMascota) {
  const docsBox = document.getElementById("ficha-documentos-container");
  if (!docsBox) return;

  if (!idMascota) {
    docsBox.innerHTML = `
            <div class="empty-state-compact" style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 28px 16px; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm); margin: 4px 0;">
                <span style="font-weight: 600; font-size: 0.88rem;">Selecciona una mascota para ver sus antecedentes.</span>
            </div>
        `;
    return;
  }

  try {
    const res = await fetchJsonCliente(
      `backend/cliente/documentos_mascota.php?id_mascota=${idMascota}`,
    );
    const documentos = res.data || [];

    if (documentos.length === 0) {
      docsBox.innerHTML = `
                <div class="empty-state-compact" style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 28px 16px; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm); margin: 4px 0;">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-gold); flex-shrink: 0;" aria-hidden="true">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                        <polyline points="14 2 14 8 20 8"/>
                        <line x1="16" y1="13" x2="8" y2="13"/>
                        <line x1="16" y1="17" x2="8" y2="17"/>
                        <polyline points="10 9 9 9 8 9"/>
                    </svg>
                    <span style="font-weight: 600; font-size: 0.88rem;">Aún no hay documentos asociados a los antecedentes médicos de esta mascota.</span>
                </div>
            `;
      return;
    }

    docsBox.innerHTML = `
            <div class="docs-list">
                ${documentos
                  .map(
                    (d) => `
                    <div class="doc-item-card" id="doc-item-${d.id_documento}">
                        <div class="doc-item-left">
                            <div class="doc-icon-badge ${d.es_pdf ? "pdf" : "img"}" aria-hidden="true">
                                ${d.es_pdf ? "📄" : "🖼️"}
                            </div>
                            <div class="doc-item-info">
                                <div class="doc-item-title">
                                    <span>${escapeHtml(d.descripcion)}</span>
                                    <span class="doc-type-tag ${d.es_pdf ? "pdf" : "img"}">${escapeHtml(d.tipo_corto)}</span>
                                </div>
                                <div class="doc-item-meta">
                                    <span>${escapeHtml(d.tipo_corto)} · ${escapeHtml(d.tamano_formateado)}</span>
                                    <span class="doc-meta-separator">·</span>
                                    <span>${escapeHtml(d.fecha_formateada)}</span>
                                    ${d.nombre_original && d.nombre_original !== d.descripcion ? `<span class="doc-meta-separator">·</span><span style="font-style: italic; opacity: 0.85;">${escapeHtml(d.nombre_original)}</span>` : ""}
                                </div>
                            </div>
                        </div>
                        <div class="doc-item-actions">
                            <a
                                href="${escapeHtml(d.url_ver)}"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="btn-doc-ver"
                                title="Visualizar documento en nueva pestaña"
                                aria-label="Visualizar ${escapeHtml(d.descripcion)}"
                            >
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                                    <circle cx="12" cy="12" r="3"/>
                                </svg>
                                Ver
                            </a>
                            <button
                                type="button"
                                class="btn-doc-eliminar"
                                data-id-documento="${d.id_documento}"
                                data-descripcion="${escapeHtml(d.descripcion)}"
                                title="Eliminar documento"
                                aria-label="Eliminar ${escapeHtml(d.descripcion)}"
                            >
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <polyline points="3 6 5 6 21 6"/>
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                                </svg>
                                Eliminar
                            </button>
                        </div>
                    </div>
                `,
                  )
                  .join("")}
            </div>
        `;
  } catch (err) {
    console.error(
      "[PetLand][Cliente] Error al cargar documentos de mascota:",
      err,
    );
    docsBox.innerHTML = `
            <div class="empty-state-compact" style="padding: 20px; color: var(--color-vermilion); text-align: center;">
                No fue posible cargar los documentos de la mascota.
            </div>
        `;
  }
}

/**
 * Control del Modal de Subida de Documentos
 */
function abrirModalSubirDocumento(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (!idMascotaFichaActual) {
    mostrarToastCliente("Por favor selecciona una mascota activa primero.", "warning");
    return;
  }

  const modal = document.getElementById("modal-subir-documento");
  const inputMascotaId = document.getElementById("modal-doc-id-mascota");
  const petSubtitle = document.getElementById("modal-subir-doc-paciente");
  const form = document.getElementById("form-subir-documento-mascota");
  const alertBox = document.getElementById("modal-doc-alert-box");
  const dropzone = document.getElementById("modal-doc-drop-zone");
  const filenameLabel = document.getElementById("modal-doc-selected-filename");

  if (form) form.reset();
  if (inputMascotaId) inputMascotaId.value = idMascotaFichaActual;
  if (alertBox) {
    alertBox.style.display = "none";
    alertBox.textContent = "";
  }
  if (dropzone) dropzone.classList.remove("has-file");
  if (filenameLabel)
    filenameLabel.textContent =
      "Haz clic para buscar o arrastra tu archivo aquí";

  const petNameEl = document.getElementById("ficha-pet-nombre");
  const petName = petNameEl ? petNameEl.textContent.trim() : "tu mascota";
  if (petSubtitle)
    petSubtitle.textContent = `Asocia este documento a los antecedentes médicos de ${petName}.`;

  if (modal) {
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
  }
}

function cerrarModalSubirDocumento(event) {
  if (event && event.preventDefault) event.preventDefault();
  const modal = document.getElementById("modal-subir-documento");
  if (modal) {
    modal.style.display = "none";
    document.body.style.overflow = "";
  }
}

function handleBackdropClickDoc(event) {
  if (event.target && event.target.id === "modal-subir-documento") {
    cerrarModalSubirDocumento(event);
  }
}

function handleFileSelectDoc(input) {
  const dropzone = document.getElementById("modal-doc-drop-zone");
  const filenameLabel = document.getElementById("modal-doc-selected-filename");
  const descInput = document.getElementById("modal-doc-descripcion");

  if (input.files && input.files[0]) {
    const file = input.files[0];
    if (filenameLabel) {
      filenameLabel.textContent = `📄 ${file.name} (${(file.size / 1024).toFixed(0)} KB)`;
    }
    if (dropzone) dropzone.classList.add("has-file");

    // Si la descripción está vacía, sugerir el nombre sin extensión
    if (descInput && !descInput.value.trim()) {
      const baseName =
        file.name.substring(0, file.name.lastIndexOf(".")) || file.name;
      descInput.value = baseName;
    }
  }
}

function handleDragOverDoc(event) {
  event.preventDefault();
  const dropzone = document.getElementById("modal-doc-drop-zone");
  if (dropzone) dropzone.classList.add("dragover");
}

function handleDragLeaveDoc(event) {
  event.preventDefault();
  const dropzone = document.getElementById("modal-doc-drop-zone");
  if (dropzone) dropzone.classList.remove("dragover");
}

function handleDropDoc(event) {
  event.preventDefault();
  const dropzone = document.getElementById("modal-doc-drop-zone");
  if (dropzone) dropzone.classList.remove("dragover");

  const fileInput = document.getElementById("modal-doc-archivo-input");
  if (
    event.dataTransfer &&
    event.dataTransfer.files &&
    event.dataTransfer.files.length > 0
  ) {
    fileInput.files = event.dataTransfer.files;
    handleFileSelectDoc(fileInput);
  }
}

/**
 * Enviar Subida de Documento
 */
async function subirDocumentoMascota(event) {
  if (event && event.preventDefault) event.preventDefault();

  const fileInput = document.getElementById("modal-doc-archivo-input");
  const descInput = document.getElementById("modal-doc-descripcion");
  const alertBox = document.getElementById("modal-doc-alert-box");
  const submitBtn = document.getElementById("btn-modal-submit-doc");

  const mostrarAlertaModal = (msg, tipo = "error") => {
    if (!alertBox) return;
    alertBox.style.display = "block";
    alertBox.textContent = msg;
    if (tipo === "success") {
      alertBox.style.backgroundColor = "#EBF2E8";
      alertBox.style.color = "#38522E";
      alertBox.style.border = "1px solid #C8DEC3";
    } else {
      alertBox.style.backgroundColor = "#FDF3F2";
      alertBox.style.color = "#A92F27";
      alertBox.style.border = "1px solid #F5C6C3";
    }
  };

  if (!fileInput.files || !fileInput.files[0]) {
    mostrarAlertaModal("Por favor selecciona un archivo para subir.", "error");
    return;
  }

  const file = fileInput.files[0];

  // Validación de tamaño en frontend (5 MB)
  if (file.size > 5 * 1024 * 1024) {
    mostrarAlertaModal(
      "El archivo supera el tamaño máximo permitido.",
      "error",
    );
    return;
  }

  // Validación de tipo de archivo en frontend
  const allowedExtensions = ["pdf", "jpg", "jpeg", "png", "webp"];
  const ext = file.name.split(".").pop().toLowerCase();
  if (!allowedExtensions.includes(ext)) {
    mostrarAlertaModal("Tipo de archivo no permitido.", "error");
    return;
  }

  const formData = new FormData();
  formData.append("id_mascota", String(idMascotaFichaActual));
  formData.append("descripcion", descInput.value.trim());
  formData.append("archivo", file);

  const originalBtnText = submitBtn ? submitBtn.textContent : "Subir documento";
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Subiendo archivo...";
  }

  try {
    const resp = await fetch("backend/cliente/documentos_mascota.php", {
      method: "POST",
      body: formData,
      credentials: "same-origin",
    });

    const data = await resp.json();

    if (!resp.ok || !data.success) {
      mostrarAlertaModal(
        data.message || "Error al subir el documento.",
        "error",
      );
      return;
    }

    mostrarAlertaModal("Documento subido correctamente.", "success");

    // Actualizar listado de documentos reactivamente sin recargar la página
    setTimeout(async () => {
      cerrarModalSubirDocumento();
      await cargarDocumentosMascota(idMascotaFichaActual);
    }, 600);
  } catch (err) {
    console.error("[PetLand][Cliente] Error en subida de documento:", err);
    mostrarAlertaModal(
      "Error de conexión al servidor al subir el archivo.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  }
}

let pendingDeleteDocId = null;

/**
 * Control del Modal de Confirmación de Eliminación de Documentos (Pet Land)
 */
function abrirModalEliminarDocumento(idDocumento, nombreDoc) {
  pendingDeleteDocId = idDocumento;
  const nombreEl = document.getElementById("modal-eliminar-doc-nombre");
  if (nombreEl) {
    nombreEl.textContent = nombreDoc || "Documento adjunto";
  }
  const modal = document.getElementById("modal-confirmar-eliminar-documento");
  if (modal) {
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
  }
}

function cerrarModalEliminarDocumento(event) {
  if (event && event.preventDefault) event.preventDefault();
  pendingDeleteDocId = null;
  const modal = document.getElementById("modal-confirmar-eliminar-documento");
  if (modal) {
    modal.style.display = "none";
    document.body.style.overflow = "";
  }
}

async function ejecutarEliminarDocumentoCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (!pendingDeleteDocId) {
    cerrarModalEliminarDocumento();
    return;
  }
  const targetId = pendingDeleteDocId;
  cerrarModalEliminarDocumento();
  await confirmarYEjecutarEliminarDocumento(targetId);
}

/**
 * Ejecutar Eliminación de Documento en Backend (Misma lógica previa)
 */
async function confirmarYEjecutarEliminarDocumento(idDocumento) {
  try {
    const resp = await fetch(
      `backend/cliente/documentos_mascota.php?id_documento=${idDocumento}&id_mascota=${idMascotaFichaActual}&action=eliminar`,
      {
        method: "DELETE",
        credentials: "same-origin",
      },
    );

    const data = await resp.json();

    if (!resp.ok || !data.success) {
      mostrarToastCliente(data.message || "No fue posible eliminar el documento.", "error");
      return;
    }

    // Eliminación visual inmediata con animación o recarga reactiva
    const cardEl = document.getElementById(`doc-item-${idDocumento}`);
    if (cardEl) {
      cardEl.style.transition = "opacity 0.2s ease, transform 0.2s ease";
      cardEl.style.opacity = "0";
      cardEl.style.transform = "scale(0.95)";
      setTimeout(async () => {
        await cargarDocumentosMascota(idMascotaFichaActual);
      }, 220);
    } else {
      await cargarDocumentosMascota(idMascotaFichaActual);
    }
  } catch (err) {
    console.error("[PetLand][Cliente] Error al eliminar documento:", err);
    mostrarToastCliente("Ocurrió un error al intentar eliminar el documento.", "error");
  }
}

function eliminarDocumentoMascota(idDocumento, nombreDoc) {
  abrirModalEliminarDocumento(idDocumento, nombreDoc);
}

// Exponer funciones en el ámbito global para eventos inline
window.abrirModalSubirDocumento = abrirModalSubirDocumento;
window.cerrarModalSubirDocumento = cerrarModalSubirDocumento;
window.abrirModalEliminarDocumento = abrirModalEliminarDocumento;
window.cerrarModalEliminarDocumento = cerrarModalEliminarDocumento;
window.ejecutarEliminarDocumentoCliente = ejecutarEliminarDocumentoCliente;
window.handleBackdropClickDoc = handleBackdropClickDoc;
window.handleFileSelectDoc = handleFileSelectDoc;
window.handleDragOverDoc = handleDragOverDoc;
window.handleDragLeaveDoc = handleDragLeaveDoc;
window.handleDropDoc = handleDropDoc;
window.subirDocumentoMascota = subirDocumentoMascota;
window.eliminarDocumentoMascota = eliminarDocumentoMascota;
window.cargarDocumentosMascota = cargarDocumentosMascota;

function cambiarMascotaFicha(idMascota) {
  if (idMascota) {
    const petId = parseInt(idMascota, 10);
    if (!isNaN(petId) && petId > 0) {
      guardarIdMascotaSeleccionada(petId);
      cargarFichaMascota(petId);
    }
  }
}
window.cambiarMascotaFicha = cambiarMascotaFicha;

function scrollToRecordatorios(event) {
  if (event && event.preventDefault) event.preventDefault();
  cambiarSeccionCliente("seccion-inicio");
  setTimeout(() => {
    const el = document.getElementById("card-recordatorios");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("highlight-pulse");
      setTimeout(() => el.classList.remove("highlight-pulse"), 1400);
    }
  }, 80);
}
window.scrollToRecordatorios = scrollToRecordatorios;

/**
 * ── 10. CERRAR SESIÓN ────────────────────────────────────────────────────────
 */
async function cerrarSesionCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  try {
    await fetch("backend/auth/session.php?action=logout", {
      credentials: "same-origin",
    });
  } catch (e) {}
  try {
    sessionStorage.removeItem("cliente_seccion_activa");
    sessionStorage.removeItem("petland_cliente_active_section");
    sessionStorage.removeItem("petland_cliente_ficha_pet_id");
    sessionStorage.removeItem("cliente_ficha_pet_id");
    sessionStorage.removeItem("petland_cliente_scroll_y");
  } catch (e) {}
  window.location.href = "login.html";
}
window.cerrarSesionCliente = cerrarSesionCliente;

/**
 * ── 11. UTILIDADES DE FORMATO Y SANITIZACIÓN ──────────────────────────────────
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatMoney(amount) {
  const num = parseInt(amount, 10) || 0;
  return num.toLocaleString("es-CL");
}

function calcularEdadTexto(fechaNac) {
  if (!fechaNac) return "—";
  const partes = String(fechaNac).split("T")[0].split("-");
  if (partes.length !== 3) return "—";
  const anio = parseInt(partes[0], 10);
  const mes = parseInt(partes[1], 10) - 1;
  const dia = parseInt(partes[2], 10);
  if (isNaN(anio) || isNaN(mes) || isNaN(dia)) return "—";
  const nac = new Date(anio, mes, dia);
  const hoy = new Date();
  let edad = hoy.getFullYear() - nac.getFullYear();
  const m = hoy.getMonth() - nac.getMonth();
  if (m < 0 || (m === 0 && hoy.getDate() < nac.getDate())) {
    edad--;
  }
  if (edad <= 0) {
    return "Cachorro (<1 año)";
  }
  return `${edad} ${edad === 1 ? "año" : "años"}`;
}

function renderBadgeEstado(estado) {
  const est = String(estado || "Pendiente").toLowerCase();
  if (est === "confirmada") {
    return '<span class="badge badge-confirmed">Confirmada</span>';
  } else if (est === "pendiente") {
    return '<span class="badge badge-pending">Pendiente</span>';
  } else if (est === "en atencion" || est === "en atención") {
    return '<span class="badge badge-in-progress">En atención</span>';
  } else if (est === "completada") {
    return '<span class="badge badge-completed">Completada</span>';
  } else if (est === "cancelada") {
    return '<span class="badge badge-cancelled">Cancelada</span>';
  } else if (est === "reprogramada") {
    return '<span class="badge badge-rescheduled">Reprogramada</span>';
  }
  return `<span class="badge badge-pending">${escapeHtml(estado)}</span>`;
}

function mostrarAlerta(box, mensaje, tipo = "error") {
  if (!box) return;
  box.style.display = "block";
  box.style.background =
    tipo === "success" ? "var(--brand-green-light)" : "var(--brand-red-light)";
  box.style.color =
    tipo === "success" ? "var(--brand-green)" : "var(--brand-red)";
  box.style.border = `1px solid ${tipo === "success" ? "var(--brand-green-border)" : "var(--brand-red-border)"}`;
  box.textContent = mensaje;
}

/**
 * Muestra una notificación toast visual y accesible en el portal del cliente.
 * Reemplaza de forma no bloqueante y moderna a la función nativa alert().
 *
 * @param {string} mensaje - Texto descriptivo de la notificación.
 * @param {'info'|'success'|'warning'|'error'} tipo - Categoría semántica.
 * @param {number} duracionMs - Tiempo antes del auto-cierre (default 3500ms).
 */
function mostrarToastCliente(mensaje, tipo = "info", duracionMs = 3500) {
  let container = document.getElementById("client-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "client-toast-container";
    container.className = "client-toast-container";
    container.setAttribute("aria-live", "polite");
    container.setAttribute("role", "status");
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `client-toast ${tipo}`;
  toast.setAttribute("role", tipo === "error" ? "alert" : "status");

  const iconos = {
    success: "✓",
    error: "✕",
    warning: "⚠",
    info: "ℹ",
  };

  const icono = iconos[tipo] || "ℹ";
  const safeMsg = (typeof escapeHtml === "function" ? escapeHtml(mensaje) : mensaje)
    .replace(/\n/g, "<br>");

  toast.innerHTML = `
    <span class="client-toast-icon" aria-hidden="true" style="font-weight:700;font-size:1.05rem;">${icono}</span>
    <span class="client-toast-text" style="flex:1;line-height:1.4;">${safeMsg}</span>
  `;

  container.appendChild(toast);

  const timer = setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 300);
  }, duracionMs);

  toast.addEventListener("click", () => {
    clearTimeout(timer);
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 200);
  });
}
window.mostrarToastCliente = mostrarToastCliente;

/**
 * ── 11.5 CENTRO DE NOTIFICACIONES CLIENTE ─────────────────────────────────────
 */
let notificacionesClienteCache = [];

function getClienteNotifsStoragePrefix() {
  const idCli =
    typeof clienteActual !== "undefined" && clienteActual && clienteActual.id_cliente
      ? clienteActual.id_cliente
      : sessionStorage.getItem("petland_cli_id") || "global";
  return `petland_cli_${idCli}_notifs_`;
}

function getClientReadNotifIds() {
  try {
    const key = `${getClienteNotifsStoragePrefix()}read`;
    const raw =
      localStorage.getItem(key) ||
      sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveClientReadNotifIds(ids) {
  try {
    const key = `${getClienteNotifsStoragePrefix()}read`;
    const list = Array.isArray(ids) ? ids : Array.from(ids || []);
    localStorage.setItem(key, JSON.stringify(list));
    sessionStorage.setItem(key, JSON.stringify(list));
  } catch (e) {}
}

function getClientHiddenNotifIds() {
  try {
    const key = `${getClienteNotifsStoragePrefix()}hidden`;
    const raw =
      localStorage.getItem(key) ||
      sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveClientHiddenNotifIds(ids) {
  try {
    const key = `${getClienteNotifsStoragePrefix()}hidden`;
    const list = Array.isArray(ids) ? ids : Array.from(ids || []);
    localStorage.setItem(key, JSON.stringify(list));
    sessionStorage.setItem(key, JSON.stringify(list));
  } catch (e) {}
}

function isClientNotifRead(item) {
  if (!item || !item.id) return false;
  const readIds = getClientReadNotifIds();
  return readIds.includes(item.id);
}

function isClientNotifHidden(item) {
  if (!item || !item.id) return false;
  const hiddenIds = getClientHiddenNotifIds();
  return hiddenIds.includes(item.id);
}

async function cargarNotificacionesCliente() {
  const listEl =
    document.getElementById("cli-notif-list") ||
    document.getElementById("cli-topbar-notif-list");
  const badgeEl = document.getElementById("cli-notif-badge");
  const countPill = document.getElementById("cli-notif-header-count");

  try {
    const res = await fetchJsonCliente("backend/cliente/dashboard.php");
    if (!res.success || !res.data) {
      renderEmptyNotificaciones("No hay notificaciones disponibles.");
      return;
    }

    const { recordatorios = [], proximas_citas = [] } = res.data;
    const notifs = [];
    const seenIds = new Set();

    // 1. Convertir recordatorios clínicos legítimos (exclusivamente vacunas y tratamientos médicos)
    recordatorios.forEach((r) => {
      // Omitir cualquier cita de recordatorios (las citas se procesan con distinción precisa en el paso 2)
      if (r.id && String(r.id).startsWith("cita_")) return;
      if (r.modulo_destino === "seccion-citas") return;
      const tipoLower = String(r.tipo || "").toLowerCase();
      if (
        tipoLower === "cita médica" ||
        tipoLower === "control preventivo" ||
        tipoLower === "desparasitación"
      )
        return;

      const isTrat = tipoLower === "medicamento" || tipoLower === "tratamiento";
      const tipo = isTrat ? "tratamiento" : "vacuna";
      const idKey =
        r.id ||
        `rec_${tipo}_${r.id_mascota || 0}_${r.fecha_raw || r.fecha || "prog"}`;

      if (seenIds.has(idKey)) return;
      seenIds.add(idKey);

      notifs.push({
        id: idKey,
        tipo: tipo,
        titulo:
          r.titulo ||
          (isTrat ? "Tratamiento activo" : "Próxima Vacunación"),
        descripcion:
          r.descripcion ||
          (isTrat
            ? `${r.nombre_mascota}: administrar según indicación médica`
            : `${r.nombre_mascota} tiene programado su refuerzo de ${r.titulo || "vacuna"}`),
        fecha: r.fecha || r.fecha_formateada || "Próximamente",
        nombre_mascota: r.nombre_mascota,
        id_mascota: r.id_mascota,
        seccion_destino: "seccion-ficha-mascota",
      });
    });

    // 2. Convertir citas médicas con clara distinción de eventos (reservas en revisión vs recordatorios de citas)
    proximas_citas.forEach((c) => {
      const estadoRaw = String(c.estado || "Confirmada").trim();
      const estadoLower = estadoRaw.toLowerCase();
      const idKey = `cita_${c.id_cita}_${estadoLower}`;

      if (seenIds.has(idKey)) return;
      seenIds.add(idKey);

      let titulo = `Cita ${estadoRaw}`;
      let descripcion = "";

      if (estadoLower === "pendiente") {
        titulo = "Cita en Revisión";
        descripcion = `${c.nombre_mascota}: ${c.nombre_servicio || "Consulta Veterinaria"} del ${c.fecha_formateada || c.fecha_cita} a las ${c.hora_formateada || c.hora_cita} (solicitud recibida, en revisión).`;
      } else if (estadoLower === "confirmada") {
        titulo = "Recordatorio: Cita Confirmada";
        const profTxt = c.profesional ? ` con ${c.profesional}` : "";
        descripcion = `${c.nombre_mascota}: ${c.nombre_servicio || "Consulta Médica"} el ${c.fecha_formateada || c.fecha_cita} a las ${c.hora_formateada || c.hora_cita}${profTxt}.`;
      } else if (estadoLower === "reprogramada") {
        titulo = "Cita Reprogramada";
        descripcion = `${c.nombre_mascota}: ${c.nombre_servicio || "Consulta Médica"} reprogramada para el ${c.fecha_formateada || c.fecha_cita} a las ${c.hora_formateada || c.hora_cita}.`;
      } else {
        descripcion = `${c.nombre_mascota}: ${c.nombre_servicio || "Consulta"} el ${c.fecha_formateada || c.fecha_cita} a las ${c.hora_formateada || c.hora_cita}.`;
      }

      notifs.push({
        id: idKey,
        tipo: "cita",
        titulo: titulo,
        descripcion: descripcion,
        fecha: c.fecha_formateada || c.fecha_cita,
        nombre_mascota: c.nombre_mascota,
        id_mascota: c.id_mascota,
        seccion_destino: "seccion-citas",
      });
    });

    notificacionesClienteCache = notifs;
    renderClientTopbarNotifications();
  } catch (err) {
    console.error("[PetLand][Cliente] Error al cargar notificaciones:", err);
    renderEmptyNotificaciones("No fue posible cargar las notificaciones.");
  }
}

function renderEmptyNotificaciones(
  msg = "No tienes notificaciones pendientes.",
) {
  const listEl =
    document.getElementById("cli-notif-list") ||
    document.getElementById("cli-topbar-notif-list");
  const badgeEl = document.getElementById("cli-notif-badge");
  const countPill = document.getElementById("cli-notif-header-count");

  if (badgeEl) {
    badgeEl.textContent = "0";
    badgeEl.style.display = "none";
  }
  if (countPill) {
    countPill.textContent = "Al día";
    countPill.className = "cli-notif-badge-pill";
  }
  if (listEl) {
    listEl.innerHTML = `
            <div class="cli-notif-state-box" style="padding: 32px 16px; text-align: center;">
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color:var(--color-gold); margin-bottom: 6px;">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                </svg>
                <div style="font-weight: 700; color: var(--color-sumi); font-size: 0.9rem; margin-bottom: 3px;">Bandeja al día</div>
                <div style="font-size: 0.8rem; color: var(--color-muted);">${escapeHtml(msg)}</div>
            </div>
        `;
  }
}

function renderClientTopbarNotifications() {
  const listEl =
    document.getElementById("cli-notif-list") ||
    document.getElementById("cli-topbar-notif-list");
  const badgeEl = document.getElementById("cli-notif-badge");
  const countPill = document.getElementById("cli-notif-header-count");
  if (!listEl) return;

  const readIds = getClientReadNotifIds();
  const hiddenIds = getClientHiddenNotifIds();

  // Filtrar notificaciones que NO hayan sido ocultadas por el cliente
  const notificacionesVisibles = (notificacionesClienteCache || []).filter(
    (n) => !hiddenIds.includes(n.id),
  );

  const unreadList = notificacionesVisibles.filter(
    (n) => !readIds.includes(n.id),
  );
  const unreadCount = unreadList.length;
  const visibleCount = notificacionesVisibles.length;

  if (badgeEl) {
    if (unreadCount > 0) {
      badgeEl.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
      badgeEl.style.display = "inline-flex";
    } else {
      badgeEl.textContent = "0";
      badgeEl.style.display = "none";
    }
  }

  if (countPill) {
    if (unreadCount > 0) {
      countPill.textContent =
        unreadCount === 1 ? "1 nueva" : `${unreadCount} nuevas`;
      countPill.className = "cli-notif-badge-pill";
    } else {
      countPill.textContent = visibleCount > 0 ? "Al día" : "Bandeja al día";
      countPill.className = "cli-notif-badge-pill";
    }
  }

  if (visibleCount === 0) {
    renderEmptyNotificaciones("No tienes notificaciones pendientes.");
    return;
  }

  listEl.innerHTML = notificacionesVisibles
    .map((n) => {
      const isUnread = !readIds.includes(n.id);
      let iconSvg = "";

      if (n.tipo === "vacuna") {
        iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
      } else if (n.tipo === "tratamiento") {
        iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>`;
      } else {
        iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
      }

      return `
            <div class="cli-notif-item ${isUnread ? "unread" : ""}" onclick="handleClientNotifClick('${n.seccion_destino}', '${n.id}', ${n.id_mascota || 0})">
                <div class="cli-notif-icon-box">
                    ${iconSvg}
                </div>
                <div class="cli-notif-content">
                    <div class="cli-notif-title-row">
                        <span class="cli-notif-item-title">${escapeHtml(n.titulo)}</span>
                        <span class="cli-notif-time">${escapeHtml(n.fecha)}</span>
                    </div>
                    <div class="cli-notif-desc">${escapeHtml(n.descripcion)}</div>
                    ${n.nombre_mascota ? `<div class="cli-notif-pet-tag">🐾 ${escapeHtml(n.nombre_mascota)}</div>` : ""}
                </div>
            </div>
        `;
    })
    .join("");
}

function toggleNotificacionesCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (event && event.stopPropagation) event.stopPropagation();

  const popover = document.getElementById("cli-notif-popover");
  const btn = document.getElementById("cli-btn-notifs");
  if (!popover) return;

  const isOpen =
    popover.classList.contains("active") || popover.classList.contains("open");
  if (isOpen) {
    popover.classList.remove("active", "open");
    if (btn) btn.classList.remove("active");
  } else {
    popover.classList.add("active", "open");
    if (btn) btn.classList.add("active");
    if (
      !notificacionesClienteCache ||
      notificacionesClienteCache.length === 0
    ) {
      cargarNotificacionesCliente();
    } else {
      renderClientTopbarNotifications();
    }
  }
}

function cerrarNotificacionesCliente() {
  const popover = document.getElementById("cli-notif-popover");
  const btn = document.getElementById("cli-btn-notifs");
  if (popover) {
    popover.classList.remove("active", "open");
  }
  if (btn) {
    btn.classList.remove("active");
  }
}

function marcarNotificacionesLeidasCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  const readIds = getClientReadNotifIds();
  const hiddenIds = getClientHiddenNotifIds();

  (notificacionesClienteCache || []).forEach((n) => {
    if (!hiddenIds.includes(n.id) && !readIds.includes(n.id)) {
      readIds.push(n.id);
    }
  });

  saveClientReadNotifIds(readIds);
  renderClientTopbarNotifications();
}

/**
 * Modal de confirmación para limpiar (ocultar) notificaciones leídas en cliente
 */
function confirmarLimpiarLeidasCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  cerrarNotificacionesCliente();

  const readIds = getClientReadNotifIds();
  const hiddenIds = getClientHiddenNotifIds();
  const leidasVisibles = (notificacionesClienteCache || []).filter(
    (n) => readIds.includes(n.id) && !hiddenIds.includes(n.id),
  );

  if (leidasVisibles.length === 0) {
    mostrarToastCliente("No hay notificaciones leídas para ocultar.", "info");
    return;
  }

  const modal = document.getElementById("modal-confirmar-limpiar-cliente");
  if (modal) {
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
  }
}

function cerrarModalConfirmarLimpiarCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  const modal = document.getElementById("modal-confirmar-limpiar-cliente");
  if (modal) {
    modal.style.display = "none";
    document.body.style.overflow = "";
  }
}

/**
 * Ocultar con persistencia en localStorage las notificaciones leídas
 */
function ejecutarLimpiarLeidasCliente(event) {
  if (event && event.preventDefault) event.preventDefault();
  const readIds = getClientReadNotifIds();
  const hiddenIds = getClientHiddenNotifIds();

  (notificacionesClienteCache || []).forEach((n) => {
    if (readIds.includes(n.id) && !hiddenIds.includes(n.id)) {
      hiddenIds.push(n.id);
    }
  });

  saveClientHiddenNotifIds(hiddenIds);
  cerrarModalConfirmarLimpiarCliente();
  renderClientTopbarNotifications();
}

function handleClientNotifClick(seccionDestino, notifId, idMascota = 0) {
  const readIds = getClientReadNotifIds();
  if (!readIds.includes(notifId)) {
    readIds.push(notifId);
    saveClientReadNotifIds(readIds);
  }

  cerrarNotificacionesCliente();
  renderClientTopbarNotifications();

  if (seccionDestino === "seccion-ficha-mascota" && idMascota) {
    cambiarSeccionCliente("seccion-ficha-mascota", null, idMascota);
  } else if (seccionDestino) {
    cambiarSeccionCliente(seccionDestino);
  }
}

window.getClientReadNotifIds = getClientReadNotifIds;
window.saveClientReadNotifIds = saveClientReadNotifIds;
window.getClientHiddenNotifIds = getClientHiddenNotifIds;
window.saveClientHiddenNotifIds = saveClientHiddenNotifIds;
window.isClientNotifRead = isClientNotifRead;
window.isClientNotifHidden = isClientNotifHidden;
window.toggleNotificacionesCliente = toggleNotificacionesCliente;
window.cerrarNotificacionesCliente = cerrarNotificacionesCliente;
window.marcarNotificacionesLeidasCliente = marcarNotificacionesLeidasCliente;
window.confirmarLimpiarLeidasCliente = confirmarLimpiarLeidasCliente;
window.cerrarModalConfirmarLimpiarCliente = cerrarModalConfirmarLimpiarCliente;
window.ejecutarLimpiarLeidasCliente = ejecutarLimpiarLeidasCliente;
window.handleClientNotifClick = handleClientNotifClick;
window.cargarNotificacionesCliente = cargarNotificacionesCliente;
window.renderClientTopbarNotifications = renderClientTopbarNotifications;

/**
 * ── 11.6 GENERACIÓN Y EXPORTACIÓN DE PDF DE HISTORIAL MÉDICO (DATOS REALES) ───
 */
async function generarPDFHistorialMascota(idMascota = 0) {
  const printContainer = document.getElementById("historial-print-container");
  if (!printContainer) return;

  const targetId =
    idMascota ||
    idMascotaFichaActual ||
    (listaMascotasCliente[0] ? listaMascotasCliente[0].id_mascota : 0);

  if (!targetId) {
    mostrarToastCliente(
      "Por favor selecciona una mascota para exportar su historial clínico.",
      "warning"
    );
    return;
  }

  try {
    // Cargar ficha completa y antecedentes desde endpoints oficiales
    const [resFicha, resHist] = await Promise.all([
      fetchJsonCliente(`backend/cliente/ficha.php?id_mascota=${targetId}`),
      fetchJsonCliente("backend/cliente/historial.php"),
    ]);

    if (!resFicha.success || !resFicha.data) {
      mostrarToastCliente(
        "No fue posible recuperar la información médica de la mascota seleccionada.",
        "error"
      );
      return;
    }

    const {
      mascota,
      nombre_tutor,
      vacunas = [],
      tratamientos = [],
    } = resFicha.data;
    const allHistorial = resHist.success && resHist.data ? resHist.data : [];
    const atencionesMascota = allHistorial.filter(
      (h) =>
        Number(h.id_mascota) === Number(mascota.id_mascota) ||
        String(h.nombre_mascota).toLowerCase() ===
          String(mascota.nombre).toLowerCase(),
    );

    const fechaHoy = new Date().toLocaleDateString("es-CL", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    printContainer.innerHTML = `
            <div class="historial-print-document">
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
                        <span class="cp-doc-kicker">INFORME CLÍNICO OFICIAL</span>
                        <span class="cp-folio-num">Ficha N°: PAC-${String(mascota.id_mascota).padStart(4, "0")}</span>
                        <span class="cp-emit-date">Emisión: ${escapeHtml(fechaHoy)}</span>
                    </div>
                </div>

                <div class="cp-divider"></div>

                <div class="print-patient-card">
                    <div class="print-patient-grid">
                        <div class="print-patient-item">
                            <span class="label">Paciente:</span>
                            <span class="val">${escapeHtml(mascota.nombre)}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Especie:</span>
                            <span class="val">${escapeHtml(mascota.especie || "Canino")}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Raza:</span>
                            <span class="val">${escapeHtml(mascota.raza || "Mestizo")}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Sexo:</span>
                            <span class="val">${escapeHtml(mascota.sexo || "—")}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Edad estimada:</span>
                            <span class="val">${calcularEdadTexto(mascota.fecha_nacimiento)}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Peso registrado:</span>
                            <span class="val">${mascota.peso_kg ? `${parseFloat(mascota.peso_kg)} kg` : "—"}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Microchip:</span>
                            <span class="val">${escapeHtml(mascota.microchip || "No registrado")}</span>
                        </div>
                        <div class="print-patient-item">
                            <span class="label">Tutor responsable:</span>
                            <span class="val">${escapeHtml(nombre_tutor || "Tutor Pet Land")}</span>
                        </div>
                    </div>
                </div>

                <div class="print-section-title">1. Registro de Vacunación e Inmunizaciones</div>
                ${
                  vacunas.length === 0
                    ? `
                    <div class="print-empty">No se registran vacunas aplicadas en la ficha clínica oficial.</div>
                `
                    : `
                    <table class="print-table">
                        <thead>
                            <tr>
                                <th style="width: 15%;">Fecha</th>
                                <th style="width: 30%;">Vacuna / Inmunización</th>
                                <th style="width: 15%;">Lote</th>
                                <th style="width: 20%;">Próxima Dosis</th>
                                <th style="width: 20%;">Profesional</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${vacunas
                              .map(
                                (v) => `
                                <tr>
                                    <td><strong>${escapeHtml(v.fecha_aplicacion)}</strong></td>
                                    <td>${escapeHtml(v.nombre_vacuna)}</td>
                                    <td>${escapeHtml(v.lote || "—")}</td>
                                    <td>${v.fecha_proxima_dosis ? `<strong>${escapeHtml(v.fecha_proxima_dosis)}</strong>` : "Al día"}</td>
                                    <td>${escapeHtml(v.profesional)}</td>
                                </tr>
                            `,
                              )
                              .join("")}
                        </tbody>
                    </table>
                `
                }

                <div class="print-section-title">2. Tratamientos Médicos y Prescripciones</div>
                ${
                  tratamientos.length === 0
                    ? `
                    <div class="print-empty">No se registran tratamientos activos o finalizados.</div>
                `
                    : `
                    <table class="print-table">
                        <thead>
                            <tr>
                                <th style="width: 15%;">Fecha Inicio</th>
                                <th style="width: 25%;">Tratamiento</th>
                                <th style="width: 35%;">Descripción / Posología</th>
                                <th style="width: 15%;">Término</th>
                                <th style="width: 10%;">Estado</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${tratamientos
                              .map(
                                (t) => `
                                <tr>
                                    <td><strong>${escapeHtml(t.fecha_inicio)}</strong></td>
                                    <td><strong>${escapeHtml(t.titulo)}</strong></td>
                                    <td>${escapeHtml(t.descripcion)}</td>
                                    <td>${escapeHtml(t.fecha_termino || "Indefinido")}</td>
                                    <td>${escapeHtml(t.estado || "Activo")}</td>
                                </tr>
                            `,
                              )
                              .join("")}
                        </tbody>
                    </table>
                `
                }

                <div class="print-section-title">3. Historial Cronológico de Atenciones Médicas</div>
                ${
                  atencionesMascota.length === 0
                    ? `
                    <div class="print-empty">No existen atenciones médicas completadas registradas para este paciente.</div>
                `
                    : `
                    <table class="print-table">
                        <thead>
                            <tr>
                                <th style="width: 15%;">Fecha</th>
                                <th style="width: 25%;">Motivo / Diagnóstico</th>
                                <th style="width: 20%;">Profesional</th>
                                <th style="width: 40%;">Indicaciones Clínicas</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${atencionesMascota
                              .map(
                                (a) => `
                                <tr>
                                    <td><strong>${escapeHtml(a.fecha_formateada || a.fecha_atencion)}</strong></td>
                                    <td>
                                        <strong>${escapeHtml(a.motivo || "Atención general")}</strong>
                                        ${a.diagnostico ? `<div style="font-size:0.78rem;color:#475569;margin-top:2px;">Dx: ${escapeHtml(a.diagnostico)}</div>` : ""}
                                    </td>
                                    <td>${escapeHtml(a.profesional)}</td>
                                    <td>${escapeHtml(a.indicaciones || "Control de rutina")}</td>
                                </tr>
                            `,
                              )
                              .join("")}
                        </tbody>
                    </table>
                `
                }

                <div class="print-signature-area">
                    <div class="print-signature-line">
                        <div class="sign-title">Firma Médico Veterinario Tratante</div>
                        <div class="sign-sub">Clínica Veterinaria Pet Land</div>
                    </div>
                    <div class="print-signature-line">
                        <div class="sign-title">Conformidad del Tutor / Responsable</div>
                        <div class="sign-sub">${escapeHtml(nombre_tutor || "Tutor")}</div>
                    </div>
                </div>
            </div>
        `;

    // Ejecutar impresión nativa
    setTimeout(() => {
      window.print();
    }, 150);
  } catch (err) {
    console.error("[PetLand][Cliente] Error al generar PDF de historial:", err);
    mostrarToastCliente("Ocurrió un error al compilar el historial médico para exportación.", "error");
  }
}
window.generarPDFHistorialMascota = generarPDFHistorialMascota;

/**
 * ── 12. INICIALIZACIÓN PRINCIPAL DEL DOM ──────────────────────────────────────
 */
async function bootstrapCliente() {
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

  // 1b. Listener global para cerrar centro de notificaciones al hacer clic fuera
  document.addEventListener("click", (e) => {
    const btnEliminarDoc = e.target.closest(".btn-doc-eliminar");
    if (btnEliminarDoc) {
      const idDoc = btnEliminarDoc.dataset.idDocumento;
      const desc = btnEliminarDoc.dataset.descripcion || "";
      if (idDoc && typeof eliminarDocumentoMascota === "function") {
        eliminarDocumentoMascota(idDoc, desc);
      }
    }

    const popover = document.getElementById("cli-notif-popover");
    const notifWrapper = document.getElementById("cli-notif-wrapper");
    if (
      popover &&
      (popover.classList.contains("active") ||
        popover.classList.contains("open"))
    ) {
      if (notifWrapper && !notifWrapper.contains(e.target)) {
        cerrarNotificacionesCliente();
      }
    }
  });

  // 1c. Cerrar modal o notificaciones con tecla Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      cerrarModalAgendarCitaCliente();
      cerrarModalSubirDocumento();
      cerrarModalEliminarDocumento();
      cerrarModalConfirmarLimpiarCliente();
      cerrarNotificacionesCliente();
    }
  });

  window.addEventListener(
    "resize",
    () => {
      if (window.innerWidth > 992 && sidebar) {
        sidebar.classList.remove("open");
      }
    },
    { passive: true },
  );

  isRestoringScrollCliente = true;

  // 2. Activar inmediatamente la vista de la sección inicial (SPA)
  const seccionInicial = obtenerSeccionInicial();
  cambiarSeccionCliente(seccionInicial);

  // 3. Iniciar sesión y renderizar datos reales de forma prioritaria
  const sesionOk = await inicializarSesionCliente();
  if (!sesionOk) return;

  // 4. Escuchar cambios de hash en la barra de navegación del navegador (Atrás / Adelante)
  window.addEventListener("hashchange", () => {
    if (isRestoringScrollCliente) return;
    const hash = (window.location.hash || "").replace("#", "").trim();
    if (hash) {
      const secId = hash.startsWith("seccion-") ? hash : `seccion-${hash}`;
      if (titulos[secId]) {
        const targetPet =
          secId === "seccion-ficha-mascota"
            ? obtenerIdMascotaSeleccionada()
            : 0;
        cambiarSeccionCliente(secId, null, targetPet);
      }
    }
  });

  // 5. Cargar notificaciones del cliente
  cargarNotificacionesCliente();

  restaurarScrollCliente();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrapCliente);
} else {
  bootstrapCliente();
}
