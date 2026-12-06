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
  window.getCSRFTokenFront = getCSRFTokenFront;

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

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}
let isRestoringScrollVet = true;

// ── Estado Global Frontend ────────────────────────────────────────────────
let pacienteSeleccionadoId = null;

// Objeto de estado clínico global
window.VetData = window.VetData || {
  dashboard: null,
  citas: [],
  pacientes: [],
  pacienteActual: null,
  fichasActuales: [],
  tratamientos: [],
  recetas: [],
};
const VetData = window.VetData;

// Exposición reactiva de la variable global en window
try {
  Object.defineProperty(window, "pacienteSeleccionadoId", {
    get() {
      return pacienteSeleccionadoId;
    },
    set(val) {
      pacienteSeleccionadoId = val;
    },
    configurable: true,
  });
} catch (e) {
  window.pacienteSeleccionadoId = pacienteSeleccionadoId;
}

const titulos = {
  "seccion-inicio": "Panel principal",
  "seccion-citas": "Agenda & Citas",
  "seccion-pacientes": "Directorio de pacientes",
  "seccion-fichas": "Ficha clínica veterinaria",
  "seccion-tratamientos": "Vacunas & Tratamientos",
  "seccion-historial": "Historial médico",
  "seccion-reportes": "Reportes clínicos",
  "seccion-mensajeria": "Mensajería",
  "seccion-perfil": "Mi perfil",
  "seccion-configuracion": "Configuración",
};

/**
 * Función auxiliar para normalizar cadenas eliminando tildes y mayúsculas.
 */
function normalizarStr(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/**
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

/**
 * Resuelve el HTML para el avatar/fotografía de la mascota priorizando foto_url con fallback al icono SVG de especie.
 */
function resolvePetAvatarHTML(
  petObj,
  especie,
  nombre = "Paciente",
  containerClass = "vet-patient-avatar",
) {
  const foto =
    (petObj &&
      (petObj.foto_url ||
        petObj.foto_mascota ||
        petObj.foto ||
        petObj.imagen ||
        petObj.imagen_mascota ||
        petObj.avatar ||
        petObj.url_foto ||
        petObj.ruta_foto)) ||
    "";

  const especieIconSvg = getPetSpeciesIcon(especie);
  const safeNombre = escapeHTML(nombre || "Paciente");

  if (foto && typeof foto === "string" && foto.trim() !== "") {
    let cleanFoto = foto.trim();
    if (cleanFoto.startsWith("img/mascotas/")) {
      cleanFoto = cleanFoto.replace("img/mascotas/", "assets/images/mascotas/");
    }
    const safeFoto = escapeHTML(cleanFoto);
    return `
      <div class="${containerClass}" style="overflow:hidden; position:relative; display:flex; align-items:center; justify-content:center;">
        <img src="${safeFoto}" alt="${safeNombre}" style="width:100%; height:100%; object-fit:cover; border-radius:inherit; display:block;" onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';" />
        <div class="${containerClass}-fallback" style="display:none; width:100%; height:100%; align-items:center; justify-content:center;" title="${safeNombre}">
          ${especieIconSvg}
        </div>
      </div>
    `.trim();
  }

  return `
    <div class="${containerClass}">
      <div class="${containerClass}-fallback" title="${safeNombre}" style="width:100%; height:100%; display:flex; align-items:center; justify-content:center;">
        ${especieIconSvg}
      </div>
    </div>
  `.trim();
}
window.resolvePetAvatarHTML = resolvePetAvatarHTML;

/**
 * Resuelve el avatar/fotografía de la mascota buscando foto_url en el objeto dado,
 * o consultando en VetData.pacientes / VetData.pacienteActual por id_mascota.
 */
function resolverAvatarMascota(
  item,
  containerClass = "vet-table-patient-avatar",
) {
  if (!item) {
    return resolvePetAvatarHTML(null, "", "Paciente", containerClass);
  }

  let fotoPet = (
    item.foto_url ||
    item.foto_mascota ||
    item.foto ||
    item.imagen ||
    item.avatar ||
    item.url_foto ||
    item.ruta_foto ||
    ""
  ).trim();

  if (!fotoPet && item.id_mascota) {
    const idM = Number(item.id_mascota);
    let petInPacientes = (VetData.pacientes || []).find(
      (pac) => Number(pac.id_mascota) === idM,
    );
    if (!petInPacientes && (item.nombre_mascota || item.nombre)) {
      const nombreBuscado = normalizarStr(
        item.nombre_mascota || item.nombre || "",
      );
      if (nombreBuscado) {
        petInPacientes = (VetData.pacientes || []).find((pac) => {
          const nomPac = normalizarStr(pac.nombre || pac.nombre_mascota || "");
          if (nomPac !== nombreBuscado) return false;
          if (item.especie && pac.especie) {
            return normalizarStr(pac.especie) === normalizarStr(item.especie);
          }
          return true;
        });
      }
    }
    if (petInPacientes) {
      fotoPet = (
        petInPacientes.foto_url ||
        petInPacientes.foto_mascota ||
        petInPacientes.foto ||
        petInPacientes.imagen ||
        ""
      ).trim();
    } else if (
      VetData.pacienteActual &&
      (Number(VetData.pacienteActual.id_mascota) === idM ||
        normalizarStr(VetData.pacienteActual.nombre || "") ===
          normalizarStr(item.nombre_mascota || item.nombre || ""))
    ) {
      fotoPet = (
        VetData.pacienteActual.foto_url ||
        VetData.pacienteActual.foto_mascota ||
        VetData.pacienteActual.foto ||
        VetData.pacienteActual.imagen ||
        ""
      ).trim();
    } else if (VetData.citas && Array.isArray(VetData.citas)) {
      const citaInCitas = VetData.citas.find(
        (c) => Number(c.id_mascota) === idM,
      );
      if (citaInCitas) {
        fotoPet = (
          citaInCitas.foto_url ||
          citaInCitas.foto_mascota ||
          citaInCitas.foto ||
          citaInCitas.imagen ||
          ""
        ).trim();
      }
    }
  }

  const petParaAvatar = fotoPet ? { ...item, foto_url: fotoPet } : item;
  return resolvePetAvatarHTML(
    petParaAvatar,
    item.especie,
    item.nombre_mascota || item.nombre || "Paciente",
    containerClass,
  );
}
window.resolverAvatarMascota = resolverAvatarMascota;

/**
 * Función para limpiar la ficha clínica mostrando un estado vacío profesional.
 * Elimina cualquier artefacto o círculo residual cuando no hay paciente seleccionado.
 */
function resetFichaClinicaVacia() {
  const emptyState = document.getElementById("ficha-empty-state");
  const detailContent = document.getElementById("ficha-detail-content");

  if (emptyState) emptyState.style.display = "flex";
  if (detailContent) detailContent.style.display = "none";

  const elAvatarBox = document.getElementById("ficha-pet-avatar-box");
  if (elAvatarBox) elAvatarBox.innerHTML = getPetSpeciesIcon("");

  const elNombre = document.getElementById("ficha-paciente-nombre");
  if (elNombre) elNombre.textContent = "—";

  const elTutorHead = document.getElementById("ficha-paciente-tutor-head");
  if (elTutorHead) elTutorHead.textContent = "—";

  const elCodigo = document.getElementById("ficha-paciente-codigo");
  if (elCodigo) elCodigo.textContent = "—";

  const elEspecie = document.getElementById("ficha-paciente-especie");
  if (elEspecie) elEspecie.textContent = "—";

  const elRaza = document.getElementById("ficha-paciente-raza");
  if (elRaza) elRaza.textContent = "—";

  const elSexo = document.getElementById("ficha-paciente-sexo");
  if (elSexo) elSexo.textContent = "—";

  const elEdad = document.getElementById("ficha-paciente-edad");
  if (elEdad) elEdad.textContent = "—";

  const elPeso = document.getElementById("ficha-paciente-peso");
  if (elPeso) elPeso.textContent = "— kg";

  const elColor = document.getElementById("ficha-paciente-color");
  if (elColor) elColor.textContent = "—";

  const elChip = document.getElementById("ficha-paciente-microchip");
  if (elChip) elChip.textContent = "—";

  const elTutorGrid = document.getElementById("ficha-paciente-tutor-grid");
  if (elTutorGrid) elTutorGrid.textContent = "—";

  const elTelGrid = document.getElementById("ficha-paciente-tel-grid");
  if (elTelGrid) elTelGrid.textContent = "—";

  const elEmailGrid = document.getElementById("ficha-paciente-email-grid");
  if (elEmailGrid) elEmailGrid.textContent = "—";

  const wrapAlergias = document.getElementById("ficha-paciente-alergias-wrap");
  if (wrapAlergias) wrapAlergias.style.display = "none";

  const containerHistorial =
    document.getElementById("ficha-historial-cards-container") ||
    document.getElementById("ficha-historial-body");
  if (containerHistorial) {
    containerHistorial.innerHTML = `
      <div style="padding:24px;text-align:center;color:var(--color-muted);">
        Selecciona un paciente para consultar su historial.
      </div>
    `;
  }

  const tbodyVacunas = document.getElementById("ficha-vacunas-body");
  if (tbodyVacunas) {
    tbodyVacunas.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center;padding:24px;color:var(--color-muted);">
          Selecciona un paciente para consultar sus vacunas.
        </td>
      </tr>
    `;
  }

  const containerTratamientos =
    document.getElementById("ficha-tratamientos-cards-container") ||
    document.getElementById("ficha-tratamientos-body");
  if (containerTratamientos) {
    containerTratamientos.innerHTML = `
      <div style="padding:24px;text-align:center;color:var(--color-muted);">
        Selecciona un paciente para consultar sus tratamientos.
      </div>
    `;
  }

  const containerAlergias = document.getElementById("ficha-alergias-container");
  if (containerAlergias) {
    containerAlergias.innerHTML = `
      <div style="padding:24px;text-align:center;color:var(--color-muted);">
        Selecciona un paciente para consultar sus alergias.
      </div>
    `;
  }

  const containerGenerales = document.getElementById(
    "ficha-datos-generales-container",
  );
  if (containerGenerales) {
    containerGenerales.innerHTML = `
      <div style="padding:24px;text-align:center;color:var(--color-muted);">
        Selecciona un paciente para consultar sus datos generales.
      </div>
    `;
  }

  const searchFichasInput = document.getElementById("fichas-search-input");
  if (searchFichasInput) searchFichasInput.value = "";
  const dropdownFichas = document.getElementById("fichas-search-dropdown");
  if (dropdownFichas) {
    dropdownFichas.style.display = "none";
    dropdownFichas.innerHTML = "";
    if (searchFichasInput) {
      searchFichasInput.setAttribute("aria-expanded", "false");
      searchFichasInput.removeAttribute("aria-activedescendant");
    }
  }
}

/**
 * Renderiza la sección Alergias y Alertas Clínicas dentro de la Ficha Clínica (#ficha-alergias-container)
 */
function renderFichaAlergias(paciente) {
  const container = document.getElementById("ficha-alergias-container");
  if (!container) return;

  const rawNotas =
    paciente &&
    (paciente.observaciones !== undefined && paciente.observaciones !== null
      ? String(paciente.observaciones).trim()
      : paciente.alergias_notas !== undefined &&
          paciente.alergias_notas !== null
        ? String(paciente.alergias_notas).trim()
        : "");

  if (!rawNotas) {
    // ESTADO: NULL / Vacío
    container.innerHTML = `
      <div class="vet-alergia-empty-card" style="background: var(--color-shiro, #ffffff); border: 1px solid var(--color-suna, #e6ded0); border-radius: 12px; padding: 36px 24px; text-align: center; margin-top: 16px;">
        <div style="width: 52px; height: 52px; border-radius: 50%; background: var(--color-washi, #f4efe6); border: 1px solid var(--color-suna-light, #e8e0d4); color: var(--color-muted, #7f8c8d); display: inline-flex; align-items: center; justify-content: center; font-size: 1.3rem; margin: 0 auto 16px auto;">
          ⓘ
        </div>
        <h4 style="font-size: 1.05rem; font-weight: 700; color: var(--color-sumi, #2c2c2c); margin: 0 0 6px 0; font-family: var(--font-sans, 'Manrope', sans-serif);">
          Sin información registrada
        </h4>
        <p style="font-size: 0.88rem; color: var(--color-muted, #7f8c8d); max-width: 480px; margin: 0 auto; line-height: 1.5;">
          No existen alergias u observaciones registradas para este paciente.
        </p>
      </div>
    `;
    return;
  }

  const normalized = rawNotas.toLowerCase();
  const neutralPhrases = [
    "ninguna conocida",
    "ninguna",
    "sin alergias conocidas",
    "sin alergias",
    "sin observaciones",
    "sin alergias o contraindicaciones conocidas",
  ];

  const isNeutral = neutralPhrases.includes(normalized);

  if (isNeutral) {
    // ESTADO: Neutral ("Ninguna conocida")
    container.innerHTML = `
      <div class="vet-alergia-neutral-card" style="background: var(--color-shiro, #ffffff); border: 1px solid var(--color-suna, #e6ded0); border-radius: 12px; padding: 36px 24px; text-align: center; margin-top: 16px;">
        <div style="width: 52px; height: 52px; border-radius: 50%; background: #f0fdf4; border: 1px solid #bbf7d0; color: #16a34a; display: inline-flex; align-items: center; justify-content: center; font-size: 1.5rem; margin: 0 auto 16px auto;">
          ✓
        </div>
        <h4 style="font-size: 1.05rem; font-weight: 700; color: var(--color-sumi, #2c2c2c); margin: 0 0 6px 0; font-family: var(--font-sans, 'Manrope', sans-serif);">
          Sin alergias conocidas
        </h4>
        <p style="font-size: 0.88rem; color: var(--color-muted, #7f8c8d); max-width: 480px; margin: 0 auto; line-height: 1.5;">
          No se registran alergias o contraindicaciones conocidas para este paciente.
        </p>
      </div>
    `;
  } else {
    // ESTADO: Paciente con información (Alerta Clínica Destacada)
    container.innerHTML = `
      <div class="vet-alergia-card" style="border-left: 4px solid var(--brand-red, #c0392b); background: var(--color-washi, #faf8f5); border-top: 1px solid var(--color-suna, #e6ded0); border-right: 1px solid var(--color-suna, #e6ded0); border-bottom: 1px solid var(--color-suna, #e6ded0); border-radius: 12px; padding: 24px; margin-top: 16px; box-shadow: 0 2px 8px rgba(0,0,0,0.03);">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 14px; color: var(--brand-red, #c0392b); font-weight: 700; font-size: 0.82rem; letter-spacing: 0.06em; text-transform: uppercase;">
          <span style="font-size: 1.1rem; line-height: 1;">⚠</span>
          <span>ALERTA CLÍNICA</span>
        </div>
        <div style="font-size: 1.05rem; font-weight: 600; color: var(--color-sumi, #2c2c2c); line-height: 1.6; font-family: var(--font-serif, 'Shippori Mincho', serif); background: #ffffff; padding: 16px 20px; border-radius: 8px; border: 1px solid var(--color-suna-light, #f0eae1); margin-bottom: 16px;">
          ${escapeHTML(rawNotas)}
        </div>
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <span style="font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-muted, #7f8c8d);">INFORMACIÓN REGISTRADA</span>
          <span style="font-size: 0.82rem; color: var(--color-muted, #7f8c8d);">Alergias / observaciones de seguridad del paciente</span>
        </div>
      </div>
    `;
  }
}

/**
 * Renderiza la subpestaña Datos Generales (#ficha-datos-generales-container)
 */
function renderFichaDatosGenerales(paciente) {
  const container = document.getElementById("ficha-datos-generales-container");
  if (!container) return;

  if (!paciente || typeof paciente !== "object") {
    container.innerHTML = `
      <div style="padding:24px;text-align:center;color:var(--color-muted);">
        No hay datos disponibles para este paciente.
      </div>
    `;
    return;
  }

  // Auxiliar para formatear valores nulos o vacíos
  const val = (v, fallback = "No registrado") => {
    if (v === undefined || v === null) return fallback;
    const str = String(v).trim();
    return str !== "" ? escapeHTML(str) : fallback;
  };

  // Formatear Fecha de Nacimiento
  let fechaNac = val(paciente.fecha_nacimiento);
  if (
    paciente.fecha_nacimiento &&
    String(paciente.fecha_nacimiento).trim() !== ""
  ) {
    try {
      const parts = String(paciente.fecha_nacimiento).split("-");
      if (parts.length === 3) {
        fechaNac = `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
    } catch (e) {}
  }

  // Formatear Fecha de Registro de la Mascota
  let fechaReg = val(
    paciente.fecha_registro_mascota || paciente.fecha_creacion,
  );
  if (fechaReg !== "No registrado" && fechaReg.includes("-")) {
    try {
      const dPart = fechaReg.split(" ")[0].split("-");
      if (dPart.length === 3) {
        fechaReg = `${dPart[2]}/${dPart[1]}/${dPart[0]}`;
      }
    } catch (e) {}
  }

  // Peso actual
  const pesoTxt = paciente.peso_kg
    ? `${val(paciente.peso_kg)} kg`
    : "No registrado";

  // Estado paciente
  const estadoTxt =
    paciente.estado_mascota === "activo" || paciente.estado === "activo"
      ? "Activo"
      : val(paciente.estado_mascota || paciente.estado);

  // Código Ficha
  const codigoFicha = paciente.id_mascota
    ? `#00${val(paciente.id_mascota)}`
    : "No registrado";

  // Observaciones generales del paciente
  const rawObsMascota =
    paciente &&
    (paciente.observaciones !== undefined && paciente.observaciones !== null
      ? String(paciente.observaciones).trim()
      : paciente.alergias_notas !== undefined &&
          paciente.alergias_notas !== null
        ? String(paciente.alergias_notas).trim()
        : "");
  const obsTxt =
    rawObsMascota !== ""
      ? escapeHTML(rawObsMascota)
      : "Sin observaciones registradas.";

  container.innerHTML = `
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 20px; margin-top: 16px;">
      
      <!-- BLOQUE 1: DATOS DE LA MASCOTA -->
      <div style="background: var(--color-shiro, #ffffff); border: 1px solid var(--color-suna-light, #e8e0d4); border-radius: 12px; padding: 20px 24px; box-shadow: 0 1px 4px rgba(0,0,0,0.02);">
        <h4 style="font-size: 0.82rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-muted, #7f8c8d); margin: 0 0 16px 0; border-bottom: 1px solid var(--color-suna-light, #f0eae1); padding-bottom: 8px;">
          Datos de la Mascota
        </h4>
        <dl style="display: grid; grid-template-columns: 140px 1fr; row-gap: 10px; font-size: 0.88rem; margin: 0; align-items: baseline;">
          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Código de ficha</dt>
          <dd style="margin: 0; font-weight: 700; color: var(--color-sumi, #2c2c2c); font-family: monospace; font-size: 0.92rem;">${codigoFicha}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Nombre</dt>
          <dd style="margin: 0; font-weight: 600; color: var(--color-sumi, #2c2c2c);">${val(paciente.nombre)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Especie</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.especie)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Raza</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.raza)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Sexo</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.sexo)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Nacimiento</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${fechaNac}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Edad</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.edad_calculada)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Peso actual</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${pesoTxt}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Color</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.color)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Microchip</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.microchip)}</dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Estado</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);"><span class="vet-badge-status active" style="font-size:0.75rem; padding:2px 8px;">${estadoTxt}</span></dd>

          <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Observaciones</dt>
          <dd style="margin: 0; color: var(--color-sumi, #2c2c2c); line-height: 1.5; white-space: pre-wrap;">${obsTxt}</dd>
        </dl>
      </div>

      <!-- COLUMNA DERECHA: TUTOR + REGISTRO -->
      <div style="display: flex; flex-direction: column; gap: 20px;">
        
        <!-- BLOQUE 2: DATOS DEL TUTOR -->
        <div style="background: var(--color-shiro, #ffffff); border: 1px solid var(--color-suna-light, #e8e0d4); border-radius: 12px; padding: 20px 24px; box-shadow: 0 1px 4px rgba(0,0,0,0.02);">
          <h4 style="font-size: 0.82rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-muted, #7f8c8d); margin: 0 0 16px 0; border-bottom: 1px solid var(--color-suna-light, #f0eae1); padding-bottom: 8px;">
            Datos del Tutor
          </h4>
          <dl style="display: grid; grid-template-columns: 140px 1fr; row-gap: 10px; font-size: 0.88rem; margin: 0; align-items: baseline;">
            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Tutor responsable</dt>
            <dd style="margin: 0; font-weight: 600; color: var(--color-sumi, #2c2c2c);">${val(paciente.tutor_completo || (paciente.nombre_tutor ? `${paciente.nombre_tutor} ${paciente.apellido_tutor || ""}`.trim() : null))}</dd>

            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">RUT</dt>
            <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.rut_tutor)}</dd>

            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Teléfono</dt>
            <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.telefono_tutor)}</dd>

            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Correo</dt>
            <dd style="margin: 0; color: var(--color-sumi, #2c2c2c); word-break: break-all;">${val(paciente.email_tutor)}</dd>

            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Dirección</dt>
            <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.direccion_tutor)}</dd>

            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Comuna</dt>
            <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${val(paciente.comuna_tutor)}</dd>
          </dl>
        </div>

        <!-- BLOQUE 3: REGISTRO DEL PACIENTE -->
        <div style="background: var(--color-shiro, #ffffff); border: 1px solid var(--color-suna-light, #e8e0d4); border-radius: 12px; padding: 20px 24px; box-shadow: 0 1px 4px rgba(0,0,0,0.02);">
          <h4 style="font-size: 0.82rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-muted, #7f8c8d); margin: 0 0 16px 0; border-bottom: 1px solid var(--color-suna-light, #f0eae1); padding-bottom: 8px;">
            Registro del Paciente
          </h4>
          <dl style="display: grid; grid-template-columns: 140px 1fr; row-gap: 10px; font-size: 0.88rem; margin: 0; align-items: baseline;">
            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Fecha de registro</dt>
            <dd style="margin: 0; color: var(--color-sumi, #2c2c2c);">${fechaReg}</dd>

            <dt style="color: var(--color-muted, #7f8c8d); font-weight: 500;">Sistema</dt>
            <dd style="margin: 0; font-weight: 600; color: var(--color-sumi, #2c2c2c);">Pet Land Oficial</dd>
          </dl>
        </div>

      </div>
    </div>
  `;
}

/**
 * Función para volver limpiamente al directorio de pacientes desde una ficha.
 */
function volverADirectorioPacientes(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  pacienteSeleccionadoId = null;
  window.pacienteSeleccionadoId = null;
  VetData.pacienteActual = null;
  try {
    sessionStorage.removeItem("vet_paciente_id");
  } catch (e) {}
  resetFichaClinicaVacia();
  cambiarSeccionVeterinario("seccion-pacientes", event);
  renderizarPacientesGrid();
}

/**
 * Función central de navegación interna SPA del Panel Veterinario.
 * Alterna la visibilidad de las secciones sin recargar la página ni navegar a URLs externas.
 *
 * @param {string} sectionId - ID de la sección destino (ej. 'seccion-inicio')
 * @param {Event} [event] - Evento del cursor/clic opcional
 * @param {boolean} [preventFichaReload] - Evita recargar ficha si ya se está procesando
 */
function cambiarSeccionVeterinario(
  sectionId,
  event,
  preventFichaReload = false,
) {
  const isManualClick = Boolean(
    event && typeof event.preventDefault === "function",
  );
  if (isManualClick) {
    event.preventDefault();
    isRestoringScrollVet = false;
  }
  const f5Style =
    document.getElementById("petland-vet-f5-style") ||
    document.getElementById("vet-f5-init-style");
  if (f5Style && (isManualClick || !preventFichaReload)) {
    f5Style.remove();
  }

  const raw = (sectionId || "inicio").replace("seccion-", "");
  const validSections = [
    "inicio",
    "citas",
    "pacientes",
    "fichas",
    "tratamientos",
    "historial",
    "reportes",
    "mensajeria",
    "perfil",
    "configuracion",
  ];
  const shortKey = validSections.indexOf(raw) !== -1 ? raw : "inicio";
  const targetId = "seccion-" + shortKey;
  const hashName = shortKey;

  // 1. Ocultar todas las secciones
  const secciones = document.querySelectorAll(".panel-section");
  secciones.forEach((sec) => {
    sec.classList.remove("active");
  });

  // 2. Activar la sección seleccionada
  const targetSec = document.getElementById(targetId);
  if (targetSec) {
    targetSec.classList.add("active");
  }

  // 3. Quitar clase active de todos los enlaces del menú
  const links = document.querySelectorAll(".sidebar-link");
  links.forEach((link) => {
    link.classList.remove("active");
  });

  // 4. Marcar como activo el enlace correspondiente en sidebar
  const activeLink = document.getElementById(`nav-${targetId}`);
  if (activeLink) {
    activeLink.classList.add("active");
  }

  // 4b. Marcar como activo el enlace correspondiente en la navegación del Topbar
  const topbarLinks = document.querySelectorAll(".topbar-nav-link");
  topbarLinks.forEach((l) => l.classList.remove("is-active"));
  const activeTopLink = document.getElementById(`topbar-link-${shortKey}`);
  if (activeTopLink) {
    activeTopLink.classList.add("is-active");
  }

  // 5. Actualizar el título y breadcrumb del topbar
  const titleEl =
    document.getElementById("topbar-title") ||
    document.querySelector(".topbar h1");
  if (titleEl && titulos[targetId]) {
    titleEl.textContent = titulos[targetId];
  }

  const breadcrumbSec = document.getElementById("topbar-breadcrumb-sec");
  if (breadcrumbSec) {
    const secLabels = {
      inicio: "INICIO",
      citas: "AGENDA",
      pacientes: "PACIENTES",
      fichas: "FICHA CLÍNICA",
      tratamientos: "VACUNAS & TRATAMIENTOS",
      historial: "HISTORIAL",
      reportes: "REPORTES",
      mensajeria: "MENSAJERÍA",
      perfil: "MI PERFIL",
      configuracion: "CONFIGURACIÓN",
    };
    breadcrumbSec.textContent = secLabels[shortKey] || "INICIO";
  }

  // 6. Actualizar URL hash y sessionStorage/localStorage para persistencia F5
  try {
    sessionStorage.setItem("petland_vet_active_section", shortKey);
    localStorage.setItem("petland_vet_active_section", shortKey);
    sessionStorage.setItem("vet_seccion_activa", shortKey);
    localStorage.setItem("vet_seccion_activa", shortKey);
    sessionStorage.setItem("vet_active_section", shortKey);
    localStorage.setItem("vet_active_section", shortKey);
    if (window.location.hash !== "#" + hashName) {
      history.replaceState(null, "", "#" + hashName);
    }
  } catch (e) {}

  // Reset scroll al hacer clic explícito de navegación manual entre secciones
  if (isManualClick && !preventFichaReload) {
    window.scrollTo({ top: 0, behavior: "instant" });
    try {
      sessionStorage.setItem("petland_vet_scroll_y", "0");
      localStorage.setItem("petland_vet_scroll_y", "0");
    } catch (e) {}
  }

  // Si entra a fichas sin paciente seleccionado y no hay datos en memoria
  if (targetId === "seccion-fichas" && !preventFichaReload) {
    const storedPacId = sessionStorage.getItem("vet_paciente_id");
    if (
      storedPacId &&
      (!VetData.pacienteActual ||
        Number(VetData.pacienteActual.id_mascota) !== Number(storedPacId))
    ) {
      verFichaPaciente(storedPacId);
    } else if (!VetData.pacienteActual && !pacienteSeleccionadoId) {
      resetFichaClinicaVacia();
    }
  }

  // Carga reactiva de secciones complementarias integradas
  if (targetId === "seccion-historial") {
    cargarHistorialGeneralVeterinario();
  } else if (targetId === "seccion-reportes") {
    cargarReportesVeterinario();
  } else if (targetId === "seccion-mensajeria") {
    cargarMensajeriaVeterinario();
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
}

function irAPerfilVeterinario(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();
  cambiarSeccionVeterinario("seccion-perfil", event);
  window.scrollTo({ top: 0, behavior: "smooth" });
}
window.irAPerfilVeterinario = irAPerfilVeterinario;

function irACambiarPassword(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();
  cambiarSeccionVeterinario("seccion-perfil", event);
  setTimeout(() => {
    const passForm = document.getElementById("form-password-vet");
    if (passForm) {
      passForm.scrollIntoView({ behavior: "smooth", block: "center" });
      const passInput = document.getElementById("vet-pass-actual");
      if (passInput) passInput.focus();
    }
  }, 100);
}
window.irACambiarPassword = irACambiarPassword;

function guardarPreferenciasConfiguracion() {
  try {
    const urg = document.getElementById("cfg-notif-urgencias")?.checked ?? true;
    const vac = document.getElementById("cfg-notif-vacunas")?.checked ?? true;
    const avi = document.getElementById("cfg-notif-avisos")?.checked ?? true;
    localStorage.setItem(
      "petland_vet_notif_prefs",
      JSON.stringify({ urg, vac, avi }),
    );
  } catch (e) {}
}
window.guardarPreferenciasConfiguracion = guardarPreferenciasConfiguracion;

let cargandoFichaId = null;

/**
 * Función para navegar a la Ficha Clínica desde la sección Pacientes o Citas.
 * Consulta al backend el historial y datos médicos reales de la mascota.
 *
 * @param {string|number} idPaciente - ID de la mascota / paciente
 * @param {Event} [event] - Evento del cursor/clic opcional
 */
async function verFichaPaciente(idPaciente, event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }

  const idMascotaNum = Number(idPaciente || 0);
  if (!idMascotaNum) {
    console.warn("[PetLand] ID de paciente no válido.");
    return;
  }

  if (cargandoFichaId === idMascotaNum) {
    return; // Evitar llamadas concurrentes
  }
  cargandoFichaId = idMascotaNum;

  // Limpiar vista previa antes de cargar el nuevo paciente
  resetFichaClinicaVacia();

  pacienteSeleccionadoId = String(idMascotaNum);
  window.pacienteSeleccionadoId = pacienteSeleccionadoId;
  try {
    sessionStorage.setItem("vet_paciente_id", String(idMascotaNum));
  } catch (e) {}

  // Cambiar visualmente a la sección de Fichas (sin recarga redundante)
  cambiarSeccionVeterinario("seccion-fichas", event, true);

  const fichaCard =
    document.getElementById("ficha-clinica-card") ||
    document.querySelector(".ficha-clinica-card");
  const containerHistorial =
    document.getElementById("ficha-historial-cards-container") ||
    document.getElementById("ficha-historial-body");

  const elNombre = document.getElementById("ficha-paciente-nombre");
  if (elNombre) elNombre.textContent = "Cargando ficha del paciente...";

  if (containerHistorial) {
    containerHistorial.innerHTML = `
      <div style="padding:24px;text-align:center;color:var(--color-muted);">
        Cargando historial clínico de la mascota...
      </div>
    `;
  }

  try {
    const response = await fetch(
      `backend/vet/fichas.php?id_mascota=${idMascotaNum}`,
      {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      },
    );

    if (!response.ok) {
      const errRes = await response.json().catch(() => ({}));
      if (containerHistorial) {
        containerHistorial.innerHTML = `
          <div style="padding:24px;text-align:center;color:var(--brand-red);">
            ${escapeHTML(errRes.message || "No fue posible acceder a la ficha clínica solicitada.")}
          </div>
        `;
      }
      return;
    }

    const res = await response.json();
    if (!res.success || !res.data) {
      if (containerHistorial) {
        containerHistorial.innerHTML = `
          <div style="padding:24px;text-align:center;color:var(--brand-red);">
            ${escapeHTML(res.message || "No fue posible cargar el historial.")}
          </div>
        `;
      }
      return;
    }

    const paciente = res.data.paciente || {};
    const historial = res.data.historial || [];

    // Guardar en estado global
    VetData.pacienteActual = paciente;
    VetData.fichasActuales = historial;

    // Alternar visibilidad: Ocultar empty state y mostrar contenido completo
    const emptyState = document.getElementById("ficha-empty-state");
    const detailContent = document.getElementById("ficha-detail-content");
    if (emptyState) emptyState.style.display = "none";
    if (detailContent) detailContent.style.display = "block";

    // 1. Renderizar Cabecera de Datos del Paciente
    if (fichaCard) {
      fichaCard.setAttribute(
        "data-id-mascota",
        String(paciente.id_mascota || ""),
      );
      fichaCard.setAttribute("data-nombre", paciente.nombre || "");
      fichaCard.setAttribute("data-tutor", paciente.tutor_completo || "");
      fichaCard.setAttribute("data-codigo", `#00${paciente.id_mascota || ""}`);
    }

    const searchFichasInput = document.getElementById("fichas-search-input");
    if (searchFichasInput && paciente.nombre) {
      searchFichasInput.value = paciente.nombre;
    }

    const elAvatarBox = document.getElementById("ficha-pet-avatar-box");
    if (elAvatarBox) {
      let fotoPet =
        (paciente &&
          (paciente.foto_url ||
            paciente.foto_mascota ||
            paciente.foto ||
            paciente.imagen ||
            paciente.avatar ||
            paciente.url_foto ||
            paciente.ruta_foto)) ||
        "";

      // Si foto_url no viene en la respuesta de fichas.php, resolverla desde los cachés de pacientes/citas
      if (!fotoPet && paciente.id_mascota) {
        const idM = Number(paciente.id_mascota);

        // 1. Buscar en VetData.pacientes (cargados por backend/vet/pacientes.php)
        const petInPacientes = (VetData.pacientes || []).find(
          (p) => Number(p.id_mascota) === idM,
        );
        if (petInPacientes) {
          fotoPet = (
            petInPacientes.foto_url ||
            petInPacientes.foto_mascota ||
            petInPacientes.foto ||
            petInPacientes.imagen ||
            ""
          ).trim();
        }

        // 2. Buscar en VetData.citas (cargados por backend/vet/citas.php)
        if (!fotoPet) {
          const citaInCitas = (VetData.citas || []).find(
            (c) => Number(c.id_mascota) === idM,
          );
          if (citaInCitas) {
            fotoPet = (
              citaInCitas.foto_url ||
              citaInCitas.foto_mascota ||
              citaInCitas.foto ||
              citaInCitas.imagen ||
              ""
            ).trim();
          }
        }

        // 3. Buscar en VetData.dashboard (agenda_hoy)
        if (
          !fotoPet &&
          VetData.dashboard &&
          Array.isArray(VetData.dashboard.agenda_hoy)
        ) {
          const itemInDash = VetData.dashboard.agenda_hoy.find(
            (item) => Number(item.id_mascota) === idM,
          );
          if (itemInDash) {
            fotoPet = (
              itemInDash.foto_url ||
              itemInDash.foto_mascota ||
              itemInDash.foto ||
              itemInDash.imagen ||
              ""
            ).trim();
          }
        }

        // 4. Si no se encontró en memoria y VetData.pacientes no ha cargado, asegurar carga de pacientes
        if (
          !fotoPet &&
          (!VetData.pacientes || VetData.pacientes.length === 0)
        ) {
          try {
            await cargarPacientesVeterinario();
            const petInPacientes = (VetData.pacientes || []).find(
              (p) => Number(p.id_mascota) === idM,
            );
            if (petInPacientes) {
              fotoPet = (
                petInPacientes.foto_url ||
                petInPacientes.foto_mascota ||
                petInPacientes.foto ||
                petInPacientes.imagen ||
                ""
              ).trim();
            }
          } catch (e) {
            console.warn(
              "[PetLand] Error al intentar cargar pacientes para foto:",
              e,
            );
          }
        }
      }

      if (fotoPet) {
        paciente.foto_url = fotoPet;
      }

      // Reutilizar la función centralizada de resolución de avatares con recorte y fallback
      const avatarHtml = resolverAvatarMascota(paciente, "ficha-pet-avatar-box");
      const tempDiv = document.createElement("div");
      tempDiv.innerHTML = avatarHtml;
      const avatarEl = tempDiv.firstElementChild;
      if (avatarEl) {
        avatarEl.id = "ficha-pet-avatar-box";
        elAvatarBox.replaceWith(avatarEl);
      }
    }

    const elNombre = document.getElementById("ficha-paciente-nombre");
    if (elNombre) elNombre.textContent = paciente.nombre || "—";

    const elTutorHead = document.getElementById("ficha-paciente-tutor-head");
    if (elTutorHead) elTutorHead.textContent = paciente.tutor_completo || "—";

    const elCodigo = document.getElementById("ficha-paciente-codigo");
    if (elCodigo) elCodigo.textContent = `#00${paciente.id_mascota || ""}`;

    const elEspecie = document.getElementById("ficha-paciente-especie");
    if (elEspecie) elEspecie.textContent = paciente.especie || "—";

    const elRaza = document.getElementById("ficha-paciente-raza");
    if (elRaza) elRaza.textContent = paciente.raza || "Mestizo";

    const elSexo = document.getElementById("ficha-paciente-sexo");
    if (elSexo) elSexo.textContent = paciente.sexo || "—";

    const elEdad = document.getElementById("ficha-paciente-edad");
    if (elEdad) {
      elEdad.textContent = paciente.fecha_nacimiento
        ? `${formatFechaVet(paciente.fecha_nacimiento)} (${paciente.edad_calculada})`
        : "No registrada";
    }

    const elPeso = document.getElementById("ficha-paciente-peso");
    if (elPeso)
      elPeso.textContent = paciente.peso_kg ? `${paciente.peso_kg} kg` : "— kg";

    const elColor = document.getElementById("ficha-paciente-color");
    if (elColor) elColor.textContent = paciente.color || "No registrado";

    const elChip = document.getElementById("ficha-paciente-microchip");
    if (elChip) elChip.textContent = paciente.microchip || "Sin microchip";

    const elTutorGrid = document.getElementById("ficha-paciente-tutor-grid");
    if (elTutorGrid) elTutorGrid.textContent = paciente.tutor_completo || "—";

    const elTelGrid = document.getElementById("ficha-paciente-tel-grid");
    if (elTelGrid)
      elTelGrid.textContent = paciente.telefono_tutor || "Sin teléfono";

    const elEmailGrid = document.getElementById("ficha-paciente-email-grid");
    if (elEmailGrid)
      elEmailGrid.textContent = paciente.email_tutor || "Sin correo";

    const elUbicacionGrid = document.getElementById(
      "ficha-paciente-ubicacion-grid",
    );
    if (elUbicacionGrid) {
      const ubiParts = [paciente.comuna_tutor, paciente.direccion_tutor].filter(
        Boolean,
      );
      elUbicacionGrid.textContent =
        ubiParts.length > 0 ? ubiParts.join(", ") : "No registrada";
    }

    const wrapAlergias = document.getElementById(
      "ficha-paciente-alergias-wrap",
    );
    const elAlergias = document.getElementById("ficha-paciente-alergias");
    const elObservaciones = document.getElementById(
      "ficha-paciente-observaciones",
    );
    const rawObsMascotaFicha =
      paciente &&
      (paciente.observaciones !== undefined && paciente.observaciones !== null
        ? String(paciente.observaciones).trim()
        : paciente.alergias_notas !== undefined &&
            paciente.alergias_notas !== null
          ? String(paciente.alergias_notas).trim()
          : "");

    if (elObservaciones) {
      elObservaciones.textContent =
        rawObsMascotaFicha || "Sin observaciones registradas.";
    }

    if (wrapAlergias && elAlergias) {
      if (rawObsMascotaFicha !== "") {
        elAlergias.textContent = rawObsMascotaFicha;
        wrapAlergias.style.display = "flex";
      } else {
        elAlergias.textContent = "Sin observaciones registradas.";
        wrapAlergias.style.display = "none";
      }
    }

    renderFichaAlergias(paciente);
    renderFichaDatosGenerales(paciente);

    const elEstadoBadge = document.getElementById("ficha-paciente-estado");
    if (elEstadoBadge) {
      elEstadoBadge.textContent =
        paciente.estado_mascota === "activo"
          ? "Activo"
          : paciente.estado_mascota || "Activo";
    }

    // 2. Renderizar Historial Clínico (Tarjetas de Atención)
    if (containerHistorial) {
      if (historial.length === 0) {
        containerHistorial.innerHTML = `
          <div style="text-align:center;padding:36px 20px;color:var(--color-muted);background:var(--color-shiro, #ffffff);border:1px solid var(--color-suna, #e6ded0);border-radius:12px;">
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;">
              <div style="width:42px;height:42px;border-radius:50%;background:var(--color-washi, #f4efe6);border:1px solid var(--color-suna-light, #e8e0d4);display:flex;align-items:center;justify-content:center;font-size:1.2rem;color:var(--color-muted);">ⓘ</div>
              <strong style="color:var(--color-sumi);font-size:0.94rem;margin-top:4px;">No existen atenciones clínicas registradas para este paciente.</strong>
              <span style="font-size:0.82rem;max-width:440px;">Haz clic en "+ Nueva Atención" para registrar una nueva consulta o evaluación médica.</span>
              <button type="button" class="btn btn-primary btn-sm" onclick="abrirModalAtencionParaPacienteActual()" style="margin-top:8px;">+ Nueva Atención</button>
            </div>
          </div>
        `;
      } else {
        containerHistorial.innerHTML = historial
          .map((f) => {
            const fechaTxt = f.fecha_atencion
              ? `${formatFechaVet(f.fecha_atencion.substring(0, 10))} · ${f.fecha_atencion.substring(11, 16)} hrs`
              : "—";

            const tipoMotivo =
              f.nombre_servicio || f.motivo_consulta || "Consulta";
            let tipoBadgeClass = "badge-confirmed";
            if (tipoMotivo.toLowerCase().includes("control"))
              tipoBadgeClass = "badge-pending";
            if (
              tipoMotivo.toLowerCase().includes("urgenc") ||
              tipoMotivo.toLowerCase().includes("emergen")
            )
              tipoBadgeClass = "badge-canceled";

            const rawMotivo = f.motivo_consulta || "Consulta Médica General";
            let motivoShort = rawMotivo;
            if (motivoShort.length > 120) {
              motivoShort = motivoShort.substring(0, 120).trim() + "...";
            }

            const rawDiag = f.diagnostico || "Sin diagnóstico especificado";
            let diagShort = rawDiag;
            if (diagShort.length > 160) {
              diagShort = diagShort.substring(0, 160).trim() + "...";
            }

            const idFichaVal = f.id_ficha || f.id_atencion || f.id || 0;

            return `
              <div class="vet-historial-card" style="background:var(--color-shiro, #ffffff); border:1px solid var(--color-suna, #e6ded0); border-radius:12px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.03); display:flex; flex-direction:column; gap:12px;">
                <!-- Header: Fecha y Badge -->
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                  <div style="font-size:0.84rem; font-weight:700; color:var(--color-sumi); display:flex; align-items:center; gap:6px;">
                    <span style="color:var(--color-muted); font-weight:400;">📅</span> ${escapeHTML(fechaTxt)}
                  </div>
                  <div>
                    <span class="badge ${tipoBadgeClass}" style="font-size:0.75rem; padding:4px 12px; border-radius:20px; font-weight:600;">${escapeHTML(tipoMotivo)}</span>
                  </div>
                </div>

                <!-- Motivo y Diagnóstico -->
                <div style="display:flex; flex-direction:column; gap:8px;">
                  <div>
                    <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600; margin-bottom:2px;">Motivo de Consulta</div>
                    <div style="font-size:0.9rem; font-weight:600; color:var(--color-sumi); line-height:1.4;">
                      ${escapeHTML(motivoShort)}
                    </div>
                  </div>

                  <div>
                    <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600; margin-bottom:2px;">Diagnóstico</div>
                    <div style="font-size:0.88rem; color:var(--color-sumi); line-height:1.45;">
                      ${escapeHTML(diagShort)}
                    </div>
                  </div>
                </div>

                <div style="border-top:1px solid var(--color-suna, #e6ded0); margin:4px 0;"></div>

                <!-- Footer: Profesional y Botón Ver Detalle -->
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                  <div>
                    <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600;">Profesional</div>
                    <div style="font-size:0.88rem; font-weight:700; color:var(--color-sumi);">
                      ${escapeHTML(f.nombre_profesional || "Médico Veterinario")}
                      <span style="font-weight:400; font-size:0.8rem; color:var(--color-muted); margin-left:4px;">· ${escapeHTML(f.especialidad_profesional || "General")}</span>
                    </div>
                  </div>

                  <button type="button" class="btn btn-secondary btn-sm" onclick="verDetalleFichaClinicaCompleta(${idFichaVal}, event)" style="display:inline-flex; align-items:center; gap:6px; padding:8px 16px; font-size:0.84rem; font-weight:600; border-radius:6px; cursor:pointer;">
                    <span>👁️</span> Ver Detalle
                  </button>
                </div>
              </div>
            `;
          })
          .join("");
      }
    }

    // 3. Renderizar registros de vacunación del paciente (#ficha-vacunas-body)
    const tbodyVacunas = document.getElementById("ficha-vacunas-body");
    if (tbodyVacunas) {
      tbodyVacunas.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center;padding:24px;color:var(--color-muted);">
            Cargando registros de vacunación...
          </td>
        </tr>
      `;
      try {
        const resVac = await fetch(
          `backend/vet/vacunas.php?id_mascota=${idMascotaNum}`,
          {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
          },
        );
        if (resVac.ok) {
          const dataVac = await resVac.json();
          const listVac = dataVac.data || [];
          if (!listVac || listVac.length === 0) {
            tbodyVacunas.innerHTML = `
              <tr>
                <td colspan="6" style="text-align:center;padding:24px;color:var(--color-muted);">
                  No existen registros de vacunación para este paciente.
                </td>
              </tr>
            `;
          } else {
            tbodyVacunas.innerHTML = listVac
              .map(
                (v) => `
              <tr>
                <td><strong>${escapeHTML(v.fecha_aplicacion_fmt || v.fecha_aplicacion || "—")}</strong></td>
                <td><strong style="color:var(--color-sumi);">${escapeHTML(v.nombre_vacuna || "—")}</strong></td>
                <td>${escapeHTML(v.lote || "—")}</td>
                <td>${v.fecha_proxima_dosis_fmt || v.fecha_proxima_dosis ? `<strong>${escapeHTML(v.fecha_proxima_dosis_fmt || v.fecha_proxima_dosis)}</strong>` : '<span style="color:var(--color-muted);">Al día</span>'}</td>
                <td>${escapeHTML(v.profesional_nombre || "—")}</td>
                <td>${escapeHTML(v.observaciones || "—")}</td>
              </tr>
            `,
              )
              .join("");
          }
        }
      } catch (eVac) {
        console.warn(
          "[PetLand] Error al cargar vacunas en la ficha clínica del paciente:",
          eVac,
        );
        tbodyVacunas.innerHTML = `
          <tr>
            <td colspan="6" style="text-align:center;padding:24px;color:var(--color-muted);">
              No fue posible cargar los registros de vacunación.
            </td>
          </tr>
        `;
      }
    }

    // 4. Renderizar registros de tratamientos del paciente (#ficha-tratamientos-cards-container)
    const containerTrat =
      document.getElementById("ficha-tratamientos-cards-container") ||
      document.getElementById("ficha-tratamientos-body");
    if (containerTrat) {
      containerTrat.innerHTML = `
        <div style="padding:24px;text-align:center;color:var(--color-muted);">
          Cargando planes de tratamiento...
        </div>
      `;
      try {
        const resTrat = await fetch(
          `backend/vet/tratamientos.php?id_mascota=${idMascotaNum}`,
          {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
          },
        );
        if (resTrat.ok) {
          const dataTrat = await resTrat.json();
          const listTrat = dataTrat.data || [];
          if (!listTrat || listTrat.length === 0) {
            containerTrat.innerHTML = `
              <div style="padding:24px;text-align:center;color:var(--color-muted);">
                No existen tratamientos registrados para este paciente.
              </div>
            `;
          } else {
            containerTrat.innerHTML = listTrat
              .map((t) => {
                const fInicio = t.fecha_inicio
                  ? formatFechaVet(t.fecha_inicio)
                  : "—";
                const fTermino = t.fecha_termino
                  ? formatFechaVet(t.fecha_termino)
                  : "Vigente / Indefinido";

                let badgeClass = "badge-pending";
                if (t.estado === "Finalizado") badgeClass = "badge-confirmed";
                if (t.estado === "Suspendido") badgeClass = "badge-cancelled";
                if (t.estado === "En curso") badgeClass = "badge-pending";

                const rawDesc =
                  t.descripcion || "Sin indicaciones registradas.";

                return `
                <div class="vet-treatment-card" style="background:var(--color-shiro, #ffffff); border:1px solid var(--color-suna, #e6ded0); border-radius:12px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.03); display:flex; flex-direction:column; gap:14px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                    <div style="font-size:0.72rem; letter-spacing:0.06em; text-transform:uppercase; color:var(--color-muted); font-weight:600;">
                      Fecha de Inicio: <span style="color:var(--color-sumi); font-weight:700; margin-left:4px;">${escapeHTML(fInicio)}</span>
                    </div>
                    <div>
                      <span class="badge ${badgeClass}" style="font-size:0.75rem; padding:4px 12px; border-radius:20px; font-weight:600;">${escapeHTML(t.estado || "En curso")}</span>
                    </div>
                  </div>

                  <h4 style="font-family:var(--font-serif, Georgia, serif); font-size:1.15rem; font-weight:700; color:var(--color-sumi); margin:4px 0 0 0; line-height:1.35;">
                    ${escapeHTML(t.titulo || "Evaluación Clínica")}
                  </h4>

                  <div style="border-top:1px solid var(--color-suna, #e6ded0); margin:2px 0;"></div>

                  <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:12px; background:rgba(0,0,0,0.015); padding:12px 14px; border-radius:8px; border:1px solid rgba(0,0,0,0.03);">
                    <div>
                      <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600;">Inicio</div>
                      <div style="font-size:0.88rem; font-weight:600; color:var(--color-sumi); margin-top:2px;">${escapeHTML(fInicio)}</div>
                    </div>
                    <div>
                      <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600;">Término</div>
                      <div style="font-size:0.88rem; font-weight:600; color:var(--color-sumi); margin-top:2px;">${escapeHTML(fTermino)}</div>
                    </div>
                    <div>
                      <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600;">Profesional</div>
                      <div style="font-size:0.88rem; font-weight:600; color:var(--color-sumi); margin-top:2px;">${escapeHTML(t.veterinario_nombre || "—")}</div>
                    </div>
                  </div>

                  <div class="vet-treatment-indications-box">
                    <div class="vet-treatment-indications-label">
                      <span class="vet-treatment-indications-icon" aria-hidden="true">📋</span>
                      <span>Indicaciones / Descripción</span>
                    </div>
                    <div class="vet-treatment-indications-text">${escapeHTML(rawDesc)}</div>
                  </div>

                  <div style="display:flex; justify-content:flex-end; align-items:center; margin-top:4px;">
                    <button type="button" class="btn btn-secondary btn-sm" onclick="abrirModalDetalleTratamiento(${t.id_tratamiento})" style="display:inline-flex; align-items:center; gap:6px; padding:6px 14px; font-size:0.82rem; font-weight:600; border-radius:6px; cursor:pointer;">
                      <span>👁️</span> Ver Detalle
                    </button>
                  </div>
                </div>
              `;
              })
              .join("");
          }
        }
      } catch (eTrat) {
        console.warn(
          "[PetLand] Error al cargar tratamientos en la ficha clínica del paciente:",
          eTrat,
        );
        containerTrat.innerHTML = `
          <div style="padding:24px;text-align:center;color:var(--color-muted);">
            No fue posible cargar los tratamientos.
          </div>
        `;
      }
    }

    // 5. Renderizar registros de recetas del paciente (#ficha-recetas-cards-container)
    const containerRec =
      document.getElementById("ficha-recetas-cards-container") ||
      document.getElementById("ficha-recetas-body");
    if (containerRec) {
      containerRec.innerHTML = `
        <div style="padding:24px;text-align:center;color:var(--color-muted);">
          Cargando recetas médicas...
        </div>
      `;
      try {
        const resRec = await fetch(
          `backend/vet/recetas.php?id_mascota=${idMascotaNum}`,
          {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
          },
        );
        if (resRec.ok) {
          const dataRec = await resRec.json();
          const listRec = dataRec.data || [];
          if (!listRec || listRec.length === 0) {
            containerRec.innerHTML = `
              <div style="text-align:center;padding:36px 20px;color:var(--color-muted);background:var(--color-shiro, #ffffff);border:1px solid var(--color-suna, #e6ded0);border-radius:12px;">
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;">
                  <div style="width:42px;height:42px;border-radius:50%;background:var(--color-washi, #f4efe6);border:1px solid var(--color-suna-light, #e8e0d4);display:flex;align-items:center;justify-content:center;font-size:1.2rem;color:var(--color-muted);">💊</div>
                  <strong style="color:var(--color-sumi);font-size:0.94rem;margin-top:4px;">Sin recetas registradas</strong>
                  <span style="font-size:0.82rem;max-width:440px;">Este paciente todavía no tiene recetas médicas emitidas.</span>
                  <button type="button" class="btn btn-primary btn-sm" onclick="abrirModalReceta(${idMascotaNum})" style="margin-top:8px;">+ Emitir Receta Médica</button>
                </div>
              </div>
            `;
          } else {
            containerRec.innerHTML = listRec
              .map((r) => {
                const fechaFmt = r.fecha_emision
                  ? formatFechaVet(r.fecha_emision.substring(0, 10))
                  : "—";
                const estadoBadge = getBadgeEstadoReceta(r.estado);
                const vetNombre = r.veterinario_nombre
                  ? `Dr(a). ${escapeHTML(r.veterinario_nombre)}`
                  : "Médico Veterinario";

                return `
                <div class="vet-prescription-card" style="background:var(--color-shiro, #ffffff); border:1px solid var(--color-suna, #e6ded0); border-radius:12px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.03); display:flex; flex-direction:column; gap:12px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                    <div style="font-size:0.72rem; letter-spacing:0.06em; text-transform:uppercase; color:var(--color-muted); font-weight:600;">
                      Código Receta: <strong style="color:var(--color-sumi); font-size:0.85rem; margin-left:4px;">${escapeHTML(r.codigo_receta)}</strong>
                    </div>
                    <div>
                      ${estadoBadge}
                    </div>
                  </div>

                  <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-top:-4px;">
                    <div style="font-size:0.84rem; font-weight:700; color:var(--color-sumi); display:flex; align-items:center; gap:6px;">
                      <span style="color:var(--color-muted); font-weight:400;">📅 Emisión:</span> ${escapeHTML(fechaFmt)}
                    </div>
                    <div style="font-size:0.78rem; color:var(--color-muted);">
                      Vigencia: <strong style="color:var(--color-sumi);">${r.vigencia_dias || 30} días</strong>
                    </div>
                  </div>

                  <div style="border-top:1px solid var(--color-suna, #e6ded0); margin:2px 0;"></div>

                  <div>
                    <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600; margin-bottom:4px;">Medicamento / Prescripción Médica</div>
                    <div style="font-size:0.95rem; font-weight:700; color:var(--color-sumi); line-height:1.4;">
                      ${escapeHTML(r.medicamentos)}
                    </div>
                  </div>

                  ${
                    r.indicaciones
                      ? `
                    <div>
                      <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600; margin-bottom:2px;">Indicaciones de Administración</div>
                      <div style="font-size:0.86rem; color:var(--color-sumi); line-height:1.5; white-space:pre-wrap;">
                        ${escapeHTML(r.indicaciones)}
                      </div>
                    </div>
                  `
                      : ""
                  }

                  <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-top:4px;">
                    <div>
                      <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600;">Profesional Responsable</div>
                      <div style="font-size:0.88rem; font-weight:700; color:var(--color-sumi); margin-top:2px;">
                        ${vetNombre}
                      </div>
                    </div>

                    <button type="button" class="btn btn-secondary btn-sm" onclick="abrirModalImprimirReceta(${r.id_receta})" style="display:inline-flex; align-items:center; gap:6px; padding:6px 14px; font-size:0.82rem; font-weight:600; border-radius:6px; cursor:pointer;">
                      <span>👁️</span> VER DETALLE
                    </button>
                  </div>
                </div>
              `;
              })
              .join("");
          }
        }
      } catch (eRec) {
        console.warn(
          "[PetLand] Error al cargar recetas en la ficha clínica del paciente:",
          eRec,
        );
        containerRec.innerHTML = `
          <div style="padding:24px;text-align:center;color:var(--color-muted);">
            No fue posible cargar las recetas médicas.
          </div>
        `;
      }
    }

    // 6. Renderizar registros de documentos y exámenes del paciente (#ficha-documentos-cards-container)
    const containerDoc =
      document.getElementById("ficha-documentos-cards-container") ||
      document.getElementById("ficha-documentos-body");
    if (containerDoc) {
      containerDoc.innerHTML = `
        <div style="padding:24px;text-align:center;color:var(--color-muted);">
          Cargando documentos y exámenes...
        </div>
      `;
      try {
        const resDoc = await fetch(
          `backend/cliente/documentos_mascota.php?id_mascota=${idMascotaNum}`,
          {
            headers: { Accept: "application/json" },
            credentials: "same-origin",
          },
        );
        if (resDoc.ok) {
          const dataDoc = await resDoc.json();
          const listDoc = dataDoc.data || [];
          if (!listDoc || listDoc.length === 0) {
            containerDoc.innerHTML = `
              <div class="vet-document-empty-card">
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;">
                  <div class="vet-document-empty-icon-box" aria-hidden="true">📂</div>
                  <h4 class="vet-document-empty-title">Sin documentos registrados</h4>
                  <p class="vet-document-empty-desc">Este paciente todavía no tiene documentos o exámenes adjuntos en su ficha clínica.</p>
                </div>
              </div>
            `;
          } else {
            containerDoc.innerHTML = listDoc
              .map((doc) => {
                const fileIcon = doc.es_pdf
                  ? "📄"
                  : doc.es_imagen
                    ? "🖼️"
                    : "📁";
                const nomOriginal =
                  doc.nombre_original || doc.descripcion || "Documento adjunto";
                const fechaTxt = doc.fecha_formateada || "—";
                const tamanoTxt = doc.tamano_formateado || "";
                const tipoBadgeTxt = doc.tipo_corto || "ADJUNTO";

                return `
                <div class="vet-document-card">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
                    <div style="display:flex; align-items:center; gap:14px; min-width:0;">
                      <div style="width:44px; height:44px; min-width:44px; border-radius:10px; background:var(--color-washi, #f4efe6); border:1px solid var(--color-suna-light, #e8e0d4); display:flex; align-items:center; justify-content:center; font-size:1.35rem;">
                        ${fileIcon}
                      </div>
                      <div style="min-width:0;">
                        <h4 style="margin:0 0 3px 0; font-family:var(--font-serif, Georgia, serif); font-size:1.08rem; font-weight:700; color:var(--color-sumi); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                          ${escapeHTML(nomOriginal)}
                        </h4>
                        <span style="font-size:0.78rem; color:var(--color-muted); font-weight:500;">
                          ${escapeHTML(fechaTxt)}${tamanoTxt ? " · " + escapeHTML(tamanoTxt) : ""}
                        </span>
                      </div>
                    </div>
                    <span class="badge badge-confirmed" style="font-size:0.75rem; padding:4px 12px; border-radius:20px; font-weight:600;">
                      ${escapeHTML(tipoBadgeTxt)}
                    </span>
                  </div>

                  ${
                    doc.descripcion &&
                    doc.descripcion.trim() !== "" &&
                    doc.descripcion !== doc.nombre_original
                      ? `
                    <div style="border-top:1px solid var(--color-suna, #e6ded0); margin:2px 0;"></div>
                    <div>
                      <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--color-muted); font-weight:600; margin-bottom:2px;">Descripción / Detalle</div>
                      <div style="font-size:0.86rem; color:var(--color-sumi); line-height:1.5;">
                        ${escapeHTML(doc.descripcion)}
                      </div>
                    </div>
                  `
                      : ""
                  }

                  <div class="vet-document-card-actions" style="display:flex; justify-content:flex-end; align-items:center; gap:8px; margin-top:4px; flex-wrap:wrap;">
                    <a href="${escapeHTML(doc.url_ver)}" target="_blank" class="btn btn-secondary btn-sm" style="display:inline-flex; align-items:center; gap:6px; padding:7px 16px; font-size:0.82rem; font-weight:600; border-radius:6px; text-decoration:none;">
                      <span>👁️</span> VER DOCUMENTO
                    </a>
                    <a href="${escapeHTML(doc.url_descargar)}" download class="btn btn-outline btn-sm" style="display:inline-flex; align-items:center; gap:6px; padding:7px 16px; font-size:0.82rem; font-weight:600; border-radius:6px; text-decoration:none;">
                      <span>📥</span> DESCARGAR
                    </a>
                  </div>
                </div>
              `;
              })
              .join("");
          }
        }
      } catch (eDoc) {
        console.warn(
          "[PetLand] Error al cargar documentos en la ficha clínica del paciente:",
          eDoc,
        );
        containerDoc.innerHTML = `
          <div style="padding:24px;text-align:center;color:var(--color-muted);">
            No fue posible cargar los documentos médicos.
          </div>
        `;
      }
    }
  } catch (err) {
    console.error("[PetLand] Error al cargar ficha del paciente:", err);
    if (tbodyHistorial) {
      tbodyHistorial.innerHTML = `
                <tr>
                    <td colspan="6" style="text-align:center;padding:24px;color:var(--brand-red)">
                        Error de conexión al cargar la ficha clínica.
                    </td>
                </tr>
            `;
    }
  } finally {
    cargandoFichaId = null;
  }
}

// ── Sistema de Modales Reutilizables ────────────────────────────────────────
function abrirModal(
  title,
  bodyHtml,
  footerHtml = "",
  isLarge = false,
  kicker = "FICHA DE ATENCIÓN ／ PET LAND",
) {
  const backdrop = document.getElementById("vet-modal-backdrop");
  const modalBox = document.getElementById("vet-modal-box");
  const titleEl = document.getElementById("vet-modal-title");
  const kickerEl = document.getElementById("vet-modal-kicker");
  const bodyEl = document.getElementById("vet-modal-body");
  const footerEl = document.getElementById("vet-modal-footer");

  if (!backdrop || !modalBox || !bodyEl) return;

  if (titleEl) titleEl.textContent = title;
  if (kickerEl) kickerEl.textContent = kicker;
  bodyEl.innerHTML = bodyHtml;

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
}

function cerrarModal() {
  if (window.PetLandDatePicker && typeof window.PetLandDatePicker.closeAll === "function") {
    window.PetLandDatePicker.closeAll();
  }
  const backdrop = document.getElementById("vet-modal-backdrop");
  if (backdrop) {
    backdrop.classList.remove("open");
  }
  const modalBox = document.getElementById("vet-modal-box");
  if (modalBox) {
    modalBox.classList.remove("modal-vacunacion");
  }
  document.body.style.overflow = "";
  if (typeof VetData !== "undefined") {
    VetData.vacunaDetalleActual = null;
  }
}

/**
 * Muestra mensaje de confirmación visual dentro del modal tras validar los campos.
 * No simula persistencia en base de datos.
 */
function mostrarFeedbackModal(
  formId,
  mensaje = "Acción preparada. La información quedará disponible al conectar el backend.",
) {
  const form = document.getElementById(formId);
  if (!form) return;

  // Deshabilitar campos para evitar envíos dobles
  const inputs = form.querySelectorAll("input, select, textarea, button");
  inputs.forEach((el) => el.setAttribute("disabled", "true"));

  // Insertar alerta visual accesible dentro del cuerpo del modal
  let alertEl = form.querySelector(".modal-feedback-alert");
  if (!alertEl) {
    alertEl = document.createElement("div");
    alertEl.className = "modal-feedback-alert";
    form.appendChild(alertEl);
  }
  alertEl.innerHTML = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        <span>${mensaje}</span>
    `;

  // Actualizar footer con botón para cerrar normalmente
  const footerEl = document.getElementById("vet-modal-footer");
  if (footerEl) {
    footerEl.innerHTML =
      '<button type="button" class="btn btn-primary" onclick="cerrarModal()">Cerrar</button>';
    footerEl.style.display = "flex";
  }
}

// ── Helpers de Formateo y Estado Clínico ─────────────────────────────────
function toISODateStr(str) {
  if (!str) return null;
  const s = String(str).trim().split("T")[0].split(" ")[0];
  if (!s) return null;

  const separator = s.includes("-") ? "-" : s.includes("/") ? "/" : null;
  if (!separator) return s;

  const parts = s.split(separator);
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // YYYY-MM-DD
      return `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
    } else if (parts[2].length === 4) {
      // DD-MM-YYYY -> YYYY-MM-DD
      return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
    }
  }
  return s;
}

function formatFechaVet(fechaStr) {
  if (!fechaStr) return "—";

  const cleanStr = String(fechaStr).trim().split("T")[0].split(" ")[0];
  if (!cleanStr) return "—";

  const separator = cleanStr.includes("-")
    ? "-"
    : cleanStr.includes("/")
      ? "/"
      : null;
  if (!separator) return cleanStr;

  const parts = cleanStr.split(separator);
  if (parts.length !== 3) return cleanStr;

  let day, month, year;

  if (parts[0].length === 4) {
    // Format: YYYY-MM-DD or YYYY/MM/DD -> DD/MM/YYYY
    year = parts[0];
    month = parts[1].padStart(2, "0");
    day = parts[2].padStart(2, "0");
  } else if (parts[2].length === 4) {
    // Format: DD-MM-YYYY or DD/MM/YYYY -> DD/MM/YYYY
    day = parts[0].padStart(2, "0");
    month = parts[1].padStart(2, "0");
    year = parts[2];
  } else {
    return cleanStr;
  }

  return `${day}/${month}/${year}`;
}

function formatHoraVet(horaStr) {
  if (!horaStr) return "—";
  return horaStr.substring(0, 5);
}

function getBadgeEstadoVet(estado) {
  const norm = normalizarStr(estado);
  switch (norm) {
    case "confirmada":
      return '<span class="badge badge-confirmed">Confirmada</span>';
    case "en atencion":
      return '<span class="badge badge-progress">En atención</span>';
    case "completada":
      return '<span class="badge badge-completed">Completada</span>';
    case "cancelada":
      return '<span class="badge badge-cancelled" style="background:#fee2e2;color:#dc2626;border:1px solid rgba(220,38,38,0.2)">Cancelada</span>';
    case "reprogramada":
      return '<span class="badge badge-pending" style="background:#fef3c7;color:#b45309;border:1px solid rgba(180,83,9,0.2)">Reprogramada</span>';
    case "pendiente":
    default:
      return '<span class="badge badge-pending">Pendiente</span>';
  }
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

/**
 * Notificaciones Toast Accesibles del Panel Veterinario (Pet Land)
 */
function showVetToast(mensaje, tipo = "info", duracionMs = 3500) {
  let container = document.getElementById("vet-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "vet-toast-container";
    container.className = "vet-toast-container";
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `vet-toast ${tipo}`;
  const icon = tipo === "success" ? "✓" : tipo === "error" ? "✕" : tipo === "warning" ? "⚠" : "ℹ";
  toast.innerHTML = `
    <span style="display:inline-flex;align-items:center;margin-right:4px;font-size:1rem;font-weight:700;">
      ${icon}
    </span>
    <span>${escapeHTML(mensaje).replace(/\n/g, "<br>")}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(12px)";
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 280);
  }, duracionMs);
}
window.showVetToast = showVetToast;

// ── Carga de Directorio de Pacientes ──────────────────────────────────────
let cargandoPacientesPromise = null;

async function cargarPacientesVeterinario() {
  if (cargandoPacientesPromise) {
    return cargandoPacientesPromise;
  }
  const grid = document.getElementById("pacientes-grid");
  cargandoPacientesPromise = (async () => {
    try {
      const response = await fetch("backend/vet/pacientes.php", {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });

      if (!response.ok) {
        if (grid && (!VetData.pacientes || VetData.pacientes.length === 0)) {
          grid.innerHTML =
            '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--brand-red)">No fue posible cargar el directorio de pacientes.</div>';
        }
        return;
      }

      const res = await response.json();
      if (!res.success) {
        if (grid && (!VetData.pacientes || VetData.pacientes.length === 0)) {
          grid.innerHTML =
            '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--brand-red)">No fue posible cargar los pacientes.</div>';
        }
        return;
      }

      VetData.pacientes = res.data || [];
      poblarOpcionesEspeciePacientes(VetData.pacientes);
      renderizarPacientesGrid();

      // Sincronizar fotografías en «Pacientes recientes» del dashboard una vez disponibles en memoria
      if (
        VetData.dashboard &&
        VetData.dashboard.pacientes_recientes &&
        VetData.dashboard.pacientes_recientes.length > 0 &&
        typeof renderizarPacientesRecientesDashboard === "function"
      ) {
        renderizarPacientesRecientesDashboard(
          VetData.dashboard.pacientes_recientes,
        );
      }

      // Sincronizar fotografías en «Tratamientos Activos» una vez disponibles en memoria
      if (
        VetData.tratamientos &&
        VetData.tratamientos.length > 0 &&
        typeof renderizarTratamientosTabla === "function"
      ) {
        renderizarTratamientosTabla();
      }

      // Sincronizar fotografías en «Vacunación y Desparasitación» una vez disponibles en memoria
      if (
        VetData.vacunas &&
        VetData.vacunas.length > 0 &&
        typeof renderizarVacunacionesTabla === "function"
      ) {
        renderizarVacunacionesTabla();
      }

      // Sincronizar fotografía en modal «Detalle de Registro de Inmunización» si está abierto
      if (VetData.vacunaDetalleActual) {
        const modalHeroCard = document.querySelector(".vet-vacuna-hero-card");
        if (modalHeroCard) {
          const avatarActual = modalHeroCard.querySelector(
            ".vet-vacuna-hero-avatar",
          );
          if (avatarActual) {
            avatarActual.outerHTML = resolverAvatarMascota(
              VetData.vacunaDetalleActual,
              "vet-vacuna-hero-avatar",
            );
          }
        }
      }
    } catch (err) {
      console.error("[PetLand] Error al cargar pacientes:", err);
      if (grid && (!VetData.pacientes || VetData.pacientes.length === 0)) {
        grid.innerHTML =
          '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--brand-red)">Error de conexión al cargar pacientes.</div>';
      }
    } finally {
      cargandoPacientesPromise = null;
    }
  })();
  return cargandoPacientesPromise;
}

function poblarOpcionesEspeciePacientes(pacientes) {
  const select = document.getElementById("pacientes-filtro-especie");
  if (!select) return;
  const currentVal = select.value || "all";

  const especies = Array.from(
    new Set((pacientes || []).map((p) => (p.especie || "").trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));

  if (!especies.includes("Canino")) especies.unshift("Canino");
  if (!especies.includes("Felino")) especies.splice(1, 0, "Felino");

  let html = '<option value="all">Todas</option>';
  especies.forEach((esp) => {
    html += `<option value="${escapeHTML(esp)}">${escapeHTML(esp)}</option>`;
  });
  select.innerHTML = html;
  if (especies.includes(currentVal) || currentVal === "all") {
    select.value = currentVal;
  }
}
window.poblarOpcionesEspeciePacientes = poblarOpcionesEspeciePacientes;

function renderizarPacientesGrid() {
  const grid = document.getElementById("pacientes-grid");
  if (!grid) return;

  const searchInput = document.getElementById("pacientes-search-input");
  const filtroEspecie = document.getElementById("pacientes-filtro-especie");
  const filtroSexo = document.getElementById("pacientes-filtro-sexo");
  const filtroOrden = document.getElementById("pacientes-filtro-orden");
  const counterEl = document.getElementById("pacientes-counter");
  const badgeEl = document.getElementById("pacientes-filtro-badge");
  const btnToggle = document.getElementById("btn-toggle-filtros-pacientes");

  const rawQ = (searchInput?.value || "").trim();
  const normQ = normalizarStr(rawQ);
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

  const selEspecie = filtroEspecie?.value || "all";
  const selSexo = filtroSexo?.value || "all";
  const selOrden = filtroOrden?.value || "nombre-asc";

  // Calcular cantidad de filtros activos
  let activeFiltersCount = 0;
  if (selEspecie !== "all") activeFiltersCount++;
  if (selSexo !== "all") activeFiltersCount++;
  if (selOrden !== "nombre-asc") activeFiltersCount++;

  if (badgeEl) {
    if (activeFiltersCount > 0) {
      badgeEl.textContent = String(activeFiltersCount);
      badgeEl.style.display = "inline-flex";
    } else {
      badgeEl.style.display = "none";
    }
  }

  if (btnToggle) {
    btnToggle.classList.toggle("active-filters", activeFiltersCount > 0);
  }

  const todos = VetData.pacientes || [];
  const totalPacientes = todos.length;

  // Filtrado AND (Tokens de texto + Especie + Sexo)
  const filtrados = todos.filter((p) => {
    // 1. Criterio de búsqueda textual
    if (tokens.length > 0) {
      const nombre = normalizarStr(p.nombre);
      const especie = normalizarStr(p.especie);
      const raza = normalizarStr(p.raza);
      const tutor = normalizarStr(p.tutor_completo);
      const chip = normalizarStr(p.microchip);
      const sexo = normalizarStr(p.sexo);
      const codigoRaw = String(p.id_mascota || "");
      const codigoFmt = `#00${codigoRaw}`.toLowerCase();

      const matchText = tokens.every(
        (token) =>
          nombre.includes(token) ||
          especie.includes(token) ||
          raza.includes(token) ||
          tutor.includes(token) ||
          chip.includes(token) ||
          sexo.includes(token) ||
          codigoRaw.includes(token) ||
          codigoFmt.includes(token),
      );
      if (!matchText) return false;
    }

    // 2. Criterio Especie
    if (selEspecie !== "all") {
      const esp = normalizarStr(p.especie);
      const targetEsp = normalizarStr(selEspecie);
      if (esp !== targetEsp) return false;
    }

    // 3. Criterio Sexo
    if (selSexo !== "all") {
      const sx = normalizarStr(p.sexo);
      const targetSx = normalizarStr(selSexo);
      if (!sx || sx !== targetSx) return false;
    }

    return true;
  });

  // Orden alfabético
  filtrados.sort((a, b) => {
    const nomA = String(a.nombre || "").trim();
    const nomB = String(b.nombre || "").trim();
    const cmp = nomA.localeCompare(nomB, "es", { sensitivity: "base" });
    return selOrden === "nombre-desc" ? -cmp : cmp;
  });

  // Actualización del contador
  if (counterEl) {
    const cant = filtrados.length;
    if (tokens.length > 0 || activeFiltersCount > 0) {
      counterEl.innerHTML = `<strong>${cant}</strong> ${cant === 1 ? "paciente encontrado" : "pacientes encontrados"} <span style="color:var(--color-muted);font-weight:400;">(de ${totalPacientes})</span>`;
    } else {
      counterEl.innerHTML = `Mostrando <strong>${cant}</strong> ${cant === 1 ? "paciente" : "pacientes"}`;
    }
  }

  // Estado vacío editorial
  if (filtrados.length === 0) {
    if (totalPacientes === 0) {
      grid.innerHTML = `
        <div id="pacientes-empty-msg" class="jp-status-box" style="grid-column: 1 / -1; margin: 16px 0; padding: 48px 24px;">
          <span class="jp-status-stamp stamp-empty">PET LAND · 患者なし</span>
          <h4 style="font-family: var(--font-serif, 'DM Serif Display', serif); font-size: 1.15rem; color: var(--color-sumi, #1d1d1b); margin: 6px 0 4px 0;">
            Directorio sin pacientes asignados
          </h4>
          <p style="font-size: 0.85rem; color: var(--color-muted, #6f6961); max-width: 420px; margin: 0 auto; line-height: 1.5;">
            Actualmente no tienes pacientes asignados en tu agenda médica.
          </p>
        </div>
      `;
    } else {
      const tieneFiltros = activeFiltersCount > 0;
      grid.innerHTML = `
        <div id="pacientes-empty-msg" class="jp-status-box" style="grid-column: 1 / -1; margin: 16px 0; padding: 42px 24px;">
          <span class="jp-status-stamp stamp-empty">PET LAND · 検索結果</span>
          <h4 style="font-family: var(--font-serif, 'DM Serif Display', serif); font-size: 1.15rem; color: var(--color-sumi, #1d1d1b); margin: 6px 0 6px 0;">
            No se encontraron pacientes
          </h4>
          <p style="font-size: 0.85rem; color: var(--color-muted, #6f6961); max-width: 440px; margin: 0 auto 16px auto; line-height: 1.5;">
            No hay pacientes que coincidan con los criterios seleccionados${rawQ ? ` («<strong>${escapeHTML(rawQ)}</strong>»)` : ""}.
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            ${tieneFiltros ? `<button type="button" class="btn btn-outline btn-sm" onclick="limpiarFiltrosPacientes()" style="padding: 6px 16px; font-size: 0.78rem; font-weight: 700;">Restablecer filtros</button>` : ""}
            <button type="button" class="btn btn-outline btn-sm" onclick="limpiarTodaBusquedaPacientes()" style="padding: 6px 16px; font-size: 0.78rem; font-weight: 700;">Limpiar búsqueda completa</button>
          </div>
        </div>
      `;
    }
    return;
  }

  grid.innerHTML = filtrados
    .map((p) => {
      const pesoTxt = p.peso_kg ? `${escapeHTML(p.peso_kg)} kg` : "—";
      const edadTxt =
        p.edad_calculada ||
        (p.fecha_nacimiento
          ? `${formatFechaVet(p.fecha_nacimiento)}`
          : "No registrada");
      const microchipTxt = p.microchip
        ? escapeHTML(p.microchip)
        : "Sin microchip";
      const sexoTxt = p.sexo || "—";
      const razaTxt = p.raza || "Mestizo";
      const totalCitas = p.total_citas_medico || p.total_citas || 0;
      const totalFichas = p.total_fichas_medico || p.total_fichas || 0;
      const especieIconSvg = getPetSpeciesIcon(p.especie);

      return `
        <div class="vet-patient-card-full" 
             data-id-mascota="${p.id_mascota}" 
             data-nombre="${escapeHTML(p.nombre)}" 
             data-especie="${escapeHTML(p.especie)}" 
             data-raza="${escapeHTML(razaTxt)}" 
             data-sexo="${escapeHTML(sexoTxt)}" 
             data-peso="${escapeHTML(pesoTxt)}" 
             data-tutor="${escapeHTML(p.tutor_completo)}" 
             data-codigo="#00${p.id_mascota}">
          <div class="vet-card-header-row">
            ${resolverAvatarMascota(p, "vet-pet-icon-circle")}
            <div style="flex: 1; min-width: 0;">
              <h3 style="margin: 0 0 2px 0; font-family: var(--font-serif); font-size: 1.15rem; color: var(--color-sumi); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                ${escapeHTML(p.nombre)}
              </h3>
              <span style="font-size: 0.74rem; color: var(--color-muted);">${escapeHTML(p.especie)} · ${escapeHTML(razaTxt)}</span>
            </div>
            <span class="badge badge-confirmed" style="font-size: 0.68rem;">#00${p.id_mascota}</span>
          </div>

          <div class="vet-patient-table-box">
            <div class="vet-table-box-cell">
              <label><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="margin-right:4px;vertical-align:-2px;"><circle cx="12" cy="12" r="4"/><path d="M12 2v6"/><path d="M12 16v6"/><path d="M9 19h6"/></svg>Sexo</label>
              <strong>${escapeHTML(sexoTxt)}</strong>
            </div>
            <div class="vet-table-box-cell">
              <label><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="margin-right:4px;vertical-align:-2px;"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h18"/></svg>Peso</label>
              <strong>${escapeHTML(pesoTxt)}</strong>
            </div>
            <div class="vet-table-box-cell">
              <label><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="margin-right:4px;vertical-align:-2px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>Nacimiento</label>
              <strong>${escapeHTML(edadTxt)}</strong>
            </div>
            <div class="vet-table-box-cell">
              <label><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="margin-right:4px;vertical-align:-2px;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>Tutor</label>
              <strong>${escapeHTML(p.tutor_completo || "—")}</strong>
            </div>
          </div>

          <div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 2px; margin-bottom: 12px; font-size: 0.74rem; color: var(--color-muted);">
            <span style="display:inline-flex;align-items:center;gap:4px;"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>Chip: <strong style="color: var(--color-sumi);">${escapeHTML(microchipTxt)}</strong></span>
            <span style="display:inline-flex;align-items:center;gap:4px;"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg><strong style="color: var(--color-vermilion);">${totalCitas} citas</strong> · ${totalFichas} ficha${totalFichas === 1 ? "" : "s"}</span>
          </div>

          <button type="button" class="btn btn-outline btn-block vet-btn-ver-ficha" onclick="verFichaPaciente(${p.id_mascota}, event)" title="Ver ficha clínica de ${escapeHTML(p.nombre)}">
            <svg class="vet-btn-ficha-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/>
              <line x1="16" y1="17" x2="8" y2="17"/>
              <line x1="10" y1="9" x2="8" y2="9"/>
            </svg>
            <span>VER FICHA CLÍNICA</span>
            <span class="vet-btn-ficha-arrow">→</span>
          </button>
        </div>
      `;
    })
    .join("");
}

function togglePanelFiltrosPacientes() {
  const panel = document.getElementById("panel-filtros-pacientes");
  const btn = document.getElementById("btn-toggle-filtros-pacientes");
  if (!panel || !btn) return;
  const isHidden = panel.style.display === "none" || !panel.style.display;
  panel.style.display = isHidden ? "block" : "none";
  btn.setAttribute("aria-expanded", isHidden ? "true" : "false");
  btn.classList.toggle("is-open", isHidden);
}
window.togglePanelFiltrosPacientes = togglePanelFiltrosPacientes;

function limpiarFiltrosPacientes() {
  const filtroEspecie = document.getElementById("pacientes-filtro-especie");
  const filtroSexo = document.getElementById("pacientes-filtro-sexo");
  const filtroOrden = document.getElementById("pacientes-filtro-orden");

  if (filtroEspecie) filtroEspecie.value = "all";
  if (filtroSexo) filtroSexo.value = "all";
  if (filtroOrden) filtroOrden.value = "nombre-asc";

  renderizarPacientesGrid();
}
window.limpiarFiltrosPacientes = limpiarFiltrosPacientes;

function limpiarTodaBusquedaPacientes() {
  const searchInput = document.getElementById("pacientes-search-input");
  if (searchInput) searchInput.value = "";
  limpiarFiltrosPacientes();
  if (searchInput) searchInput.focus();
}
window.limpiarTodaBusquedaPacientes = limpiarTodaBusquedaPacientes;

function limpiarBusquedaPacientes() {
  const searchInput = document.getElementById("pacientes-search-input");
  if (searchInput) {
    searchInput.value = "";
    renderizarPacientesGrid();
    searchInput.focus();
  }
}
window.limpiarBusquedaPacientes = limpiarBusquedaPacientes;

// ── Carga y Renderizado de Mis Citas ──────────────────────────────────────
async function cargarCitasVeterinario() {
  const tbody = document.getElementById("citas-table-body");
  try {
    const response = await fetch("backend/vet/citas.php", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--brand-red)">No fue posible cargar las citas asignadas.</td></tr>';
      }
      return;
    }

    const res = await response.json();
    if (!res.success) {
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--brand-red)">No fue posible cargar las citas asignadas.</td></tr>';
      }
      return;
    }

    VetData.citas = res.data || [];
    renderizarCitasTabla();
  } catch (err) {
    console.error("[PetLand] Error al cargar citas:", err);
    if (tbody) {
      tbody.innerHTML =
        '<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--brand-red)">Error de conexión con el servidor.</td></tr>';
    }
  }
}

function renderizarCitasTabla() {
  const tableBody = document.getElementById("citas-table-body");
  if (!tableBody) return;

  const searchInput = document.getElementById("citas-search-input");
  const estadoSelect = document.getElementById("citas-estado-select");
  const fechaInput = document.getElementById("citas-fecha-input");

  const q = (searchInput?.value || "").toLowerCase().trim();
  const est = estadoSelect?.value || "all";
  const fec = fechaInput?.value || "";

  const normQ = normalizarStr(q);
  const normEst = normalizarStr(est);

  const filtradas = VetData.citas.filter((c) => {
    const mascota = normalizarStr(c.nombre_mascota);
    const tutor = normalizarStr(c.tutor_completo);
    const servicio = normalizarStr(c.nombre_servicio);
    const motivo = normalizarStr(c.motivo);
    const estado = normalizarStr(c.estado);
    const fecha = c.fecha_cita || "";

    const matchText =
      !normQ ||
      mascota.includes(normQ) ||
      tutor.includes(normQ) ||
      servicio.includes(normQ) ||
      motivo.includes(normQ);
    const matchEstado =
      est === "all" || normEst === "all" || estado === normEst;
    const matchFecha = !fec || fecha === fec;

    return matchText && matchEstado && matchFecha;
  });

  if (filtradas.length === 0) {
    tableBody.innerHTML = `
            <tr id="citas-empty-row">
                <td colspan="7" style="text-align:center;padding:28px;color:var(--vet-text-muted);font-weight:500">
                    No se encontraron citas con los filtros seleccionados.
                </td>
            </tr>
        `;
    return;
  }

  tableBody.innerHTML = filtradas
    .map((c) => {
      const especieIconSvg = getPetSpeciesIcon(c.especie);
      const especieTxt = escapeHTML(c.especie || "Paciente");
      const razaVal = c.raza ? escapeHTML(c.raza) : "";
      const pesoVal = c.peso_kg ? ` (${escapeHTML(c.peso_kg)} kg)` : "";
      const breedAndWeight = razaVal
        ? `${razaVal}${pesoVal}`
        : pesoVal
          ? pesoVal.trim()
          : "";

      const fechaFmt = formatFechaVet(c.fecha_cita);
      const horaFmt = formatHoraVet(c.hora_cita);

      const statusColor =
        c.estado === "Confirmada"
          ? "var(--color-vermilion)"
          : c.estado === "Completada" || c.estado === "Atendida"
            ? "var(--color-koke)"
            : "var(--color-gold)";

      return `
            <tr class="cita-row" data-id-cita="${c.id_cita}" style="border-left: 3.5px solid ${statusColor};">
                <td>
                    <div class="vet-table-datetime">
                        <strong class="vet-table-time">${horaFmt}</strong>
                        <span class="vet-table-date">${fechaFmt}</span>
                    </div>
                </td>
                <td class="cell-name">
                    <div class="vet-table-patient">
                        ${resolvePetAvatarHTML(c, c.especie, c.nombre_mascota, "vet-table-patient-avatar")}
                        <div class="vet-table-patient-info">
                            <div class="vet-table-patient-main" title="${escapeHTML(c.nombre_mascota)}">${escapeHTML(c.nombre_mascota)}</div>
                            <div class="vet-table-patient-meta">
                                <span class="vet-pet-species">${especieTxt}</span>
                                ${breedAndWeight ? `<span class="vet-pet-separator"> · </span><span class="vet-pet-breed" title="${breedAndWeight}">${breedAndWeight}</span>` : ""}
                            </div>
                        </div>
                    </div>
                </td>
                <td>
                    <div class="vet-table-owner">
                        <div class="vet-table-owner-name">${escapeHTML(c.tutor_completo || "—")}</div>
                        <div class="vet-table-owner-phone">${escapeHTML(c.telefono_tutor || "Sin teléfono")}</div>
                    </div>
                </td>
                <td>
                    <div class="vet-table-service">
                        <div class="vet-table-service-name">${escapeHTML(c.nombre_servicio || "Consulta General")}</div>
                        <div class="vet-table-service-detail">${escapeHTML(c.motivo || "Atención médica")}</div>
                    </div>
                </td>
                <td>
                    <div class="vet-table-status">
                        ${getBadgeEstadoVet(c.estado)}
                    </div>
                </td>
                <td style="text-align: right;">
                    <div class="vet-table-actions">
                        <button type="button" class="btn btn-outline btn-sm vet-action-detail" onclick="abrirModalCita(${c.id_cita})" title="Ver detalles de la cita">VER DETALLE</button>
                        <button type="button" class="vet-action-icon" onclick="verFichaPaciente(${c.id_mascota}, event)" title="Abrir ficha clínica de ${escapeHTML(c.nombre_mascota)}">🩺</button>
                    </div>
                </td>
            </tr>
        `;
    })
    .join("");
}

/**
 * Restablece los filtros de búsqueda, estado y fecha de la tabla de citas
 * y vuelve a mostrar las citas asignadas al veterinario autenticado.
 */
function limpiarFiltrosCitasVet() {
  const searchInput = document.getElementById("citas-search-input");
  const estadoSelect = document.getElementById("citas-estado-select");
  const fechaInput = document.getElementById("citas-fecha-input");

  if (searchInput) searchInput.value = "";
  if (estadoSelect) estadoSelect.value = "all";
  if (fechaInput) {
    fechaInput.value = "";
    if (fechaInput._petlandDatepicker && typeof fechaInput._petlandDatepicker.close === "function") {
      fechaInput._petlandDatepicker.close();
    }
  }

  renderizarCitasTabla();
}
window.limpiarFiltrosCitasVet = limpiarFiltrosCitasVet;

// ── Modales Clínicos y Acciones Médicas Reales ────────────────────────────
function calcularEdadMascota(fechaNac) {
  if (!fechaNac) return null;
  try {
    const nac = new Date(fechaNac);
    if (isNaN(nac.getTime())) return null;
    const hoy = new Date();
    let anios = hoy.getFullYear() - nac.getFullYear();
    let meses = hoy.getMonth() - nac.getMonth();
    if (meses < 0 || (meses === 0 && hoy.getDate() < nac.getDate())) {
      anios--;
      meses += 12;
    }
    if (anios > 0) {
      return anios === 1
        ? meses > 0
          ? `1 año ${meses} m.`
          : `1 año`
        : meses > 0
          ? `${anios} años ${meses} m.`
          : `${anios} años`;
    }
    if (meses > 0) {
      return meses === 1 ? `1 mes` : `${meses} meses`;
    }
    const dias = Math.floor((hoy - nac) / (1000 * 60 * 60 * 24));
    return dias > 0 ? `${dias} días` : `Recién nacido`;
  } catch (e) {
    return null;
  }
}

async function abrirModalCita(idCita) {
  let cita = VetData.citas.find((c) => Number(c.id_cita) === Number(idCita));

  if (!cita) {
    try {
      const res = await fetch(`backend/vet/citas.php?id=${idCita}`, {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const data = await res.json();
      if (data.success && data.data) {
        cita = data.data;
      }
    } catch (e) {}
  }

  if (!cita) {
    showVetToast("No fue posible cargar el detalle de la cita médica.", "error");
    return;
  }

  const badgeHTML = getBadgeEstadoVet(cita.estado);
  const edadCalculada = calcularEdadMascota(cita.fecha_nacimiento);

  // Resolución segura de fotografía con fallback elegante
  const avatarHtml = resolvePetAvatarHTML(
    cita,
    cita.especie,
    cita.nombre_mascota || "Paciente",
    "vet-patient-avatar",
  );

  const nroCitaFmt = String(cita.id_cita).padStart(4, "0");

  const bodyHtml = `
        <div class="vet-clinical-modal">
            <!-- 1. Tarjeta Principal de Identificación del Paciente -->
            <div class="vet-patient-card">
                ${avatarHtml}
                <div class="vet-patient-main">
                    <span class="vet-patient-kicker">IDENTIFICACIÓN DEL PACIENTE</span>
                    <h3 class="vet-patient-name">${escapeHTML(cita.nombre_mascota || "Paciente sin nombre")}</h3>
                    <div class="vet-patient-tags">
                        <span class="vet-patient-pill">🐾 ${escapeHTML(cita.especie || "Especie no reg.")}</span>
                        <span class="vet-patient-pill">${escapeHTML(cita.raza || "Mestizo")}</span>
                        <span class="vet-patient-pill">${escapeHTML(cita.sexo || "Sexo no reg.")}</span>
                        <span class="vet-patient-pill">⚖️ ${cita.peso_kg ? Number(cita.peso_kg).toFixed(2).replace(".", ",") + " kg" : "Peso no reg."}</span>
                        ${edadCalculada ? `<span class="vet-patient-pill">🎂 ${escapeHTML(edadCalculada)}</span>` : ""}
                    </div>
                </div>
                <div class="vet-patient-status-box">
                    <span class="vet-patient-service-highlight">${escapeHTML(cita.nombre_servicio || "Consulta Veterinaria")}</span>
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
                            <span class="vet-info-val-highlight">${escapeHTML(cita.tutor_completo || cita.nombre_tutor || "Sin tutor asignado")}</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Teléfono</label>
                            <span>${escapeHTML(cita.telefono_tutor || "No registrado")}</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Correo Electrónico</label>
                            <span>${escapeHTML(cita.email_tutor || "No registrado")}</span>
                        </div>
                        ${
                          cita.direccion_tutor
                            ? `
                        <div class="vet-info-field">
                            <label>Dirección</label>
                            <span class="vet-info-meta">${escapeHTML(cita.direccion_tutor)}${cita.comuna_tutor ? " · " + escapeHTML(cita.comuna_tutor) : ""}</span>
                        </div>
                        `
                            : ""
                        }
                    </div>
                </div>

                <!-- Columna Derecha: Datos de la Atención Clínica -->
                <div class="vet-info-card">
                    <div class="vet-info-card-header">
                        <span class="vet-info-card-icon">🩺</span>
                        <h4>DATOS DE LA ATENCIÓN</h4>
                    </div>
                    <div class="vet-info-card-body">
                        <div class="vet-info-field">
                            <label>Fecha y Hora</label>
                            <span class="vet-info-val-highlight">${formatFechaVet(cita.fecha_cita)} · ${formatHoraVet(cita.hora_cita)} hrs</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Servicio Veterinario</label>
                            <span>${escapeHTML(cita.nombre_servicio || "Consulta Veterinaria")}</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Valor de la Atención</label>
                            <span class="vet-info-price-val">$${Number(cita.precio || 0).toLocaleString("es-CL")} CLP</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Profesional Asignado</label>
                            <span class="vet-info-val-highlight">${escapeHTML(cita.nombre_veterinario || "Profesional no disponible")}</span>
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
                    <p>${escapeHTML(cita.motivo || "Sin motivo de consulta especificado.")}</p>
                </div>
            </div>

            ${
              cita.observaciones && String(cita.observaciones).trim() !== ""
                ? `
            <!-- 4. Observaciones Clínicas Adicionales -->
            <div class="vet-clinical-section">
                <div class="vet-clinical-sec-header">
                    <span class="vet-clinical-sec-icon">📋</span>
                    <h4>OBSERVACIONES CLÍNICAS</h4>
                </div>
                <div class="vet-clinical-sec-body">
                    <p>${escapeHTML(String(cita.observaciones).trim())}</p>
                </div>
            </div>
            `
                : ""
            }
        </div>
    `;

  let footerHtml =
    '<button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>';

  if (cita.estado === "Pendiente") {
    footerHtml += `
            <button type="button" class="btn btn-outline" style="color:var(--color-vermilion)" onclick="cerrarModal(); abrirModalCancelar(${cita.id_cita})">Cancelar cita</button>
            <button type="button" class="btn btn-primary" onclick="cambiarEstadoCita(${cita.id_cita}, 'Confirmada')">Confirmar cita</button>
        `;
  } else if (cita.estado === "Confirmada") {
    footerHtml += `
            <button type="button" class="btn btn-outline" style="color:var(--color-vermilion)" onclick="cerrarModal(); abrirModalCancelar(${cita.id_cita})">Cancelar cita</button>
            <button type="button" class="btn btn-outline" onclick="cambiarEstadoCita(${cita.id_cita}, 'Completada')">Marcar completada</button>
            <button type="button" class="btn btn-primary" onclick="cerrarModal(); abrirModalAtencion(${cita.id_mascota}, ${cita.id_cita})">Iniciar atención clínica</button>
        `;
  } else if (cita.estado === "En atención") {
    footerHtml += `
            <button type="button" class="btn btn-primary" onclick="cambiarEstadoCita(${cita.id_cita}, 'Completada')">Finalizar y marcar completada</button>
        `;
  } else if (cita.estado === "Reprogramada") {
    footerHtml += `
            <button type="button" class="btn btn-outline" style="color:var(--color-vermilion)" onclick="cerrarModal(); abrirModalCancelar(${cita.id_cita})">Cancelar cita</button>
            <button type="button" class="btn btn-outline" onclick="cambiarEstadoCita(${cita.id_cita}, 'Completada')">Marcar completada</button>
            <button type="button" class="btn btn-primary" onclick="cerrarModal(); abrirModalAtencion(${cita.id_mascota}, ${cita.id_cita})">Iniciar atención clínica</button>
        `;
  }

  abrirModal(
    "Detalle de la Cita Médica",
    bodyHtml,
    footerHtml,
    true,
    "FICHA DE ATENCIÓN ／ PET LAND",
  );
}

async function cambiarEstadoCita(idCita, nuevoEstado, observaciones = "") {
  try {
    const payload = { estado: nuevoEstado };
    if (observaciones) payload.observaciones = observaciones;

    const response = await fetch(`backend/vet/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();
    if (response.ok && res.success) {
      cerrarModal();
      await Promise.all([
        cargarCitasVeterinario(),
        cargarDashboardVeterinario(),
      ]);
    } else {
      showVetToast(res.message || "No fue posible actualizar el estado de la cita.", "error");
    }
  } catch (err) {
    console.error("[PetLand] Error al actualizar estado:", err);
    showVetToast("Error de conexión al actualizar la cita.", "error");
  }
}

function abrirModalReprogramar(idCita) {
  const cita = VetData.citas.find((c) => Number(c.id_cita) === Number(idCita));
  const fechaActual = cita?.fecha_cita || "";
  const horaActual = cita?.hora_cita ? cita.hora_cita.substring(0, 5) : "";
  const nombreMascota = cita?.nombre_mascota || "[Mascota]";
  const nombreTutor = cita?.tutor_completo || "[Cliente]";
  const servicio = cita?.nombre_servicio || "[Servicio]";

  const bodyHtml = `
        <form id="form-reprogramar-cita" onsubmit="handleReprogramarCita(event, ${idCita})">
            <div style="margin-bottom:16px;padding:12px;border-radius:var(--vet-radius-md);background:var(--vet-bg)">
                <span style="font-size:12px;color:var(--vet-text-muted)">Cita #00${idCita} — ${escapeHTML(nombreMascota)}</span>
                <p style="margin:4px 0 0 0;font-size:13px;font-weight:600;color:var(--brand-navy)">Cliente: ${escapeHTML(nombreTutor)} · ${escapeHTML(servicio)}</p>
            </div>
            <div class="form-grid">
                <div class="form-group">
                    <label for="rep-fecha">Nueva Fecha *</label>
                    <input type="date" id="rep-fecha" class="form-control" value="${fechaActual}" required>
                </div>
                <div class="form-group">
                    <label for="rep-hora">Nueva Hora *</label>
                    <input type="time" id="rep-hora" class="form-control" value="${horaActual}" required>
                </div>
                <div class="form-group full-width">
                    <label for="rep-motivo">Motivo de Reprogramación (Opcional)</label>
                    <textarea id="rep-motivo" class="form-control" rows="2" placeholder="Indicar razón del cambio de fecha/hora..."></textarea>
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
        <button type="submit" form="form-reprogramar-cita" class="btn btn-primary">Confirmar reprogramación</button>
    `;

  abrirModal("Reprogramar Cita Médica", bodyHtml, footerHtml);
  if (typeof initPetLandDatePicker === "function") {
    setTimeout(() => initPetLandDatePicker("rep-fecha"), 50);
  }
}

async function handleReprogramarCita(event, idCita) {
  if (event) event.preventDefault();
  const form = document.getElementById("form-reprogramar-cita");
  if (!form) return;

  const fecha = document.getElementById("rep-fecha")?.value;
  const hora = document.getElementById("rep-hora")?.value;
  const motivo = document.getElementById("rep-motivo")?.value.trim() || "";

  if (!fecha || !hora) {
    if (form.reportValidity) form.reportValidity();
    return;
  }

  try {
    const payload = {
      fecha_cita: fecha,
      hora_cita: hora,
      estado: "Reprogramada",
    };
    if (motivo) {
      payload.observaciones = `Reprogramada por médico: ${motivo}`;
    }

    const response = await fetch(`backend/vet/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();
    if (response.ok && res.success) {
      cerrarModal();
      await Promise.all([
        cargarCitasVeterinario(),
        cargarDashboardVeterinario(),
      ]);
    } else {
      showVetToast(res.message || "No fue posible reprogramar la cita.", "error");
    }
  } catch (err) {
    console.error("[PetLand] Error al reprogramar:", err);
    showVetToast("Error de conexión al reprogramar la cita.", "error");
  }
}

function abrirModalCancelar(idCita) {
  const cita = VetData.citas.find((c) => Number(c.id_cita) === Number(idCita));
  const nombreMascota = cita?.nombre_mascota || "[Mascota]";
  const nombreTutor = cita?.tutor_completo || "[Cliente]";

  const bodyHtml = `
        <form id="form-cancelar-cita" onsubmit="handleCancelarCita(event, ${idCita})">
            <div style="margin-bottom:16px;padding:14px;border-radius:var(--vet-radius-md);background:var(--brand-red-light);border:1px solid rgba(220,38,38,0.2)">
                <strong style="color:var(--brand-red);display:block;margin-bottom:4px">¿Estás seguro de cancelar esta cita médica?</strong>
                <span style="font-size:12px;color:var(--vet-text-main)">Cita #00${idCita} — ${escapeHTML(nombreMascota)} (Tutor: ${escapeHTML(nombreTutor)}).</span>
            </div>
            <div class="form-group">
                <label for="canc-motivo">Motivo de Cancelación</label>
                <textarea id="canc-motivo" class="form-control" rows="2" placeholder="Indicar causa de anulación médica..."></textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">Volver</button>
        <button type="submit" form="form-cancelar-cita" class="btn btn-danger">Confirmar cancelación</button>
    `;

  abrirModal("Cancelar Cita Médica", bodyHtml, footerHtml);
}

async function handleCancelarCita(event, idCita) {
  if (event) event.preventDefault();
  const motivo = document.getElementById("canc-motivo")?.value.trim() || "";

  try {
    const payload = {
      estado: "Cancelada",
      motivo_cancelacion: motivo,
    };

    const response = await fetch(`backend/vet/citas.php?id=${idCita}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();
    if (response.ok && res.success) {
      cerrarModal();
      await Promise.all([
        cargarCitasVeterinario(),
        cargarDashboardVeterinario(),
      ]);
    } else {
      showVetToast(res.message || "No fue posible cancelar la cita.", "error");
    }
  } catch (err) {
    console.error("[PetLand] Error al cancelar cita:", err);
    showVetToast("Error de conexión al cancelar la cita.", "error");
  }
}

function abrirModalAtencionParaPacienteActual() {
  const idMascota =
    VetData.pacienteActual?.id_mascota || pacienteSeleccionadoId;
  abrirModalAtencion(idMascota);
}

function abrirModalAtencion(idMascotaOpcional = null, idCitaOpcional = null) {
  const pacientes = VetData.pacientes || [];

  // Race condition: si los pacientes aún están cargando, mostrar modal de espera
  if (cargandoPacientesPromise && pacientes.length === 0) {
    abrirModal(
      "Registrar Atención Clínica",
      `<div style="text-align:center;padding:32px 16px;color:var(--vet-text-muted)">
        <svg style="width:36px;height:36px;margin-bottom:12px;color:var(--brand-teal)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
        <div style="font-weight:600;margin-bottom:6px">Cargando pacientes asignados...</div>
        <div style="font-size:13px">Por favor espera unos segundos e inténtalo nuevamente.</div>
      </div>`,
      `<button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>`,
      false,
    );
    return;
  }

  let pacientePre = null;

  if (idMascotaOpcional) {
    pacientePre = pacientes.find(
      (p) => Number(p.id_mascota) === Number(idMascotaOpcional),
    );
  }

  // Determinar si el select de paciente debe ser de sólo lectura (viene de cita específica)
  const vinculadoACita = idCitaOpcional && Number(idCitaOpcional) > 0;
  const nombrePacientePre = pacientePre
    ? `${pacientePre.nombre} (${pacientePre.especie} · ${pacientePre.raza || "Mestizo"}) — Tutor: ${pacientePre.tutor_completo}`
    : "";

  let optionsHtml;
  if (vinculadoACita && pacientePre) {
    // Cuando viene de una cita, solo mostrar la opción del paciente correcto y bloquear el select
    optionsHtml = `<option value="${pacientePre.id_mascota}" selected>${escapeHTML(nombrePacientePre)}</option>`;
  } else if (pacientes.length > 0) {
    optionsHtml = pacientes
      .map((p) => {
        const isSelected =
          idMascotaOpcional &&
          Number(p.id_mascota) === Number(idMascotaOpcional)
            ? "selected"
            : "";
        return `<option value="${p.id_mascota}" ${isSelected}>${escapeHTML(p.nombre)} (${escapeHTML(p.especie)} · ${escapeHTML(p.raza || "Mestizo")}) — Tutor: ${escapeHTML(p.tutor_completo)}</option>`;
      })
      .join("");
  } else {
    optionsHtml =
      '<option value="">No hay pacientes asignados disponibles</option>';
  }

  const bodyHtml = `
        <form id="form-registrar-atencion" class="vet-atencion-form" onsubmit="handleRegistrarAtencion(event)">
            <input type="hidden" id="reg-id-cita" value="${idCitaOpcional ? Number(idCitaOpcional) : ""}">
            
            ${
              idCitaOpcional
                ? `
            <div class="vet-atencion-alert">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="flex-shrink:0;">
                    <circle cx="12" cy="12" r="10"/>
                    <line x1="12" y1="16" x2="12" y2="12"/>
                    <line x1="12" y1="8" x2="12.01" y2="8"/>
                </svg>
                <div>
                    <strong>Atención originada desde Cita Médica #00${idCitaOpcional}</strong>. Al guardar, la cita se marcará automáticamente como completada.
                </div>
            </div>
            `
                : ""
            }

            <!-- BLOQUE A: DATOS DEL PACIENTE -->
            <div class="vet-form-card">
                <div class="vet-form-card-header">
                    <span class="vet-form-card-badge">A</span>
                    <h4 class="vet-form-card-title">DATOS DEL PACIENTE</h4>
                </div>
                <div class="vet-form-card-body">
                    <div class="form-group full-width">
                        <label for="reg-paciente" class="vet-form-label">Paciente / Mascota <span class="vet-required">*</span></label>
                        <select id="reg-paciente" class="form-control vet-input" required${vinculadoACita ? ' disabled style="background:#f1f5f9;cursor:default;color:#64748b"' : ""}>
                            <option value="">Seleccione paciente...</option>
                            ${optionsHtml}
                        </select>
                        ${vinculadoACita && pacientePre ? `<input type="hidden" id="reg-paciente-hidden" value="${pacientePre.id_mascota}">` : ""}
                    </div>
                </div>
            </div>

            <!-- BLOQUE B: MOTIVO Y ANAMNESIS -->
            <div class="vet-form-card">
                <div class="vet-form-card-header">
                    <span class="vet-form-card-badge">B</span>
                    <h4 class="vet-form-card-title">MOTIVO Y ANAMNESIS</h4>
                </div>
                <div class="vet-form-card-body">
                    <div class="form-group full-width">
                        <label for="reg-motivo" class="vet-form-label">Motivo de consulta médica <span class="vet-required">*</span></label>
                        <textarea id="reg-motivo" class="form-control vet-input" rows="2" placeholder="Ej: Claudicación, control general, inapetencia, vómitos" required></textarea>
                    </div>
                    <div class="form-group full-width">
                        <label for="reg-anamnesis" class="vet-form-label">Anamnesis clínica</label>
                        <textarea id="reg-anamnesis" class="form-control vet-input" rows="2" placeholder="Antecedentes, tiempo de evolución reportado por el tutor..."></textarea>
                    </div>
                </div>
            </div>

            <!-- BLOQUE C: SIGNOS VITALES -->
            <div class="vet-form-card">
                <div class="vet-form-card-header">
                    <span class="vet-form-card-badge">C</span>
                    <h4 class="vet-form-card-title">SIGNOS VITALES</h4>
                </div>
                <div class="vet-form-card-body">
                    <div class="vet-vital-grid">
                        <div class="form-group">
                            <label for="reg-temperatura" class="vet-form-label">Temperatura (°C)</label>
                            <div class="vet-input-unit-wrap">
                                <input type="number" step="0.1" min="30" max="45" id="reg-temperatura" class="form-control vet-input" placeholder="Ej: 38.5">
                                <span class="vet-input-unit">°C</span>
                            </div>
                        </div>
                        <div class="form-group">
                            <label for="reg-peso" class="vet-form-label">Peso Actual (kg)</label>
                            <div class="vet-input-unit-wrap">
                                <input type="number" step="0.01" min="0" max="250" id="reg-peso" class="form-control vet-input" placeholder="Ej: 14.20" value="${pacientePre?.peso_kg ? pacientePre.peso_kg : ""}">
                                <span class="vet-input-unit">kg</span>
                            </div>
                        </div>
                        <div class="form-group">
                            <label for="reg-frecuencia" class="vet-form-label">Frecuencia Cardíaca (lpm)</label>
                            <div class="vet-input-unit-wrap">
                                <input type="number" step="1" min="0" max="400" id="reg-frecuencia" class="form-control vet-input" placeholder="Ej: 120">
                                <span class="vet-input-unit">lpm</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- BLOQUE D: EVALUACIÓN CLÍNICA -->
            <div class="vet-form-card">
                <div class="vet-form-card-header">
                    <span class="vet-form-card-badge">D</span>
                    <h4 class="vet-form-card-title">EVALUACIÓN CLÍNICA</h4>
                </div>
                <div class="vet-form-card-body">
                    <div class="form-group full-width">
                        <label for="reg-diagnostico" class="vet-form-label">Diagnóstico clínico <span class="vet-required">*</span></label>
                        <input type="text" id="reg-diagnostico" class="form-control vet-input" placeholder="Diagnóstico presuntivo o confirmatorio" required>
                    </div>
                    <div class="form-group full-width">
                        <label for="reg-obs" class="vet-form-label">Observaciones clínicas y próximo control</label>
                        <textarea id="reg-obs" class="form-control vet-input" rows="2" placeholder="Notas internas, fecha sugerida de control, evolución esperada..."></textarea>
                    </div>
                </div>
            </div>

            <!-- BLOQUE E: TRATAMIENTO E INDICACIONES -->
            <div class="vet-form-card">
                <div class="vet-form-card-header">
                    <span class="vet-form-card-badge">E</span>
                    <h4 class="vet-form-card-title">TRATAMIENTO E INDICACIONES</h4>
                </div>
                <div class="vet-form-card-body">
                    <div class="form-group full-width">
                        <label for="reg-indicaciones" class="vet-form-label">Tratamiento e indicaciones médicas para el tutor</label>
                        <textarea id="reg-indicaciones" class="form-control vet-input" rows="3" placeholder="Pautas farmacológicas, reposo, dieta, cuidados del hogar..."></textarea>
                    </div>
                </div>
            </div>

            <div id="reg-atencion-error" class="vet-form-error" style="display:none;"></div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
        <button type="submit" form="form-registrar-atencion" class="btn btn-primary" id="btn-submit-atencion">Guardar atención médica</button>
    `;

  abrirModal(
    "Registrar Atención Clínica",
    bodyHtml,
    footerHtml,
    true,
    "REGISTRO CLÍNICO ／ PET LAND",
  );
}

async function handleRegistrarAtencion(event) {
  if (event) event.preventDefault();
  const form = document.getElementById("form-registrar-atencion");
  if (!form) return;

  const errorDiv = document.getElementById("reg-atencion-error");
  if (errorDiv) errorDiv.style.display = "none";

  // Cuando el select está disabled (vinculado a cita), leer el campo hidden en su lugar
  const selectPaciente = document.getElementById("reg-paciente");
  const hiddenPaciente = document.getElementById("reg-paciente-hidden");
  const pacienteId =
    selectPaciente?.disabled && hiddenPaciente
      ? hiddenPaciente.value
      : selectPaciente?.value;
  const motivo = document.getElementById("reg-motivo")?.value.trim();
  const diagnostico = document.getElementById("reg-diagnostico")?.value.trim();
  const anamnesis = document.getElementById("reg-anamnesis")?.value.trim();
  const tratamiento = document.getElementById("reg-indicaciones")?.value.trim();
  const temperatura = document.getElementById("reg-temperatura")?.value;
  const peso = document.getElementById("reg-peso")?.value;
  const frecuencia = document.getElementById("reg-frecuencia")?.value;
  const observaciones = document.getElementById("reg-obs")?.value.trim();
  const idCitaVal = document.getElementById("reg-id-cita")?.value;

  if (!pacienteId) {
    if (errorDiv) {
      errorDiv.textContent = "Debe seleccionar un paciente.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!motivo) {
    if (errorDiv) {
      errorDiv.textContent = "El motivo de consulta es obligatorio.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!diagnostico) {
    if (errorDiv) {
      errorDiv.textContent = "El diagnóstico clínico es obligatorio.";
      errorDiv.style.display = "block";
    }
    return;
  }

  // Validar rangos numéricos si se completaron
  if (
    temperatura !== "" &&
    (isNaN(Number(temperatura)) ||
      Number(temperatura) <= 0 ||
      Number(temperatura) > 50)
  ) {
    if (errorDiv) {
      errorDiv.textContent = "Temperatura clínica no válida.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (peso !== "" && (isNaN(Number(peso)) || Number(peso) < 0)) {
    if (errorDiv) {
      errorDiv.textContent = "El peso no puede ser negativo.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (
    frecuencia !== "" &&
    (isNaN(Number(frecuencia)) || Number(frecuencia) < 0)
  ) {
    if (errorDiv) {
      errorDiv.textContent = "Frecuencia cardíaca no válida.";
      errorDiv.style.display = "block";
    }
    return;
  }

  const payload = {
    id_mascota: Number(pacienteId),
    motivo_consulta: motivo,
    diagnostico: diagnostico,
    tratamiento: tratamiento || "",
    anamnesis: anamnesis || null,
    temperatura: temperatura !== "" ? Number(temperatura) : null,
    peso_actual: peso !== "" ? Number(peso) : null,
    frecuencia_cardiaca: frecuencia !== "" ? Number(frecuencia) : null,
    observaciones: observaciones || null,
  };

  if (idCitaVal && Number(idCitaVal) > 0) {
    payload.id_cita = Number(idCitaVal);
  }

  const btnSubmit = document.getElementById("btn-submit-atencion");
  if (btnSubmit) {
    btnSubmit.setAttribute("disabled", "true");
    btnSubmit.textContent = "Guardando atención...";
  }

  try {
    const response = await fetch("backend/vet/fichas.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();

    if (response.ok && res.success) {
      cerrarModal();

      // Recargar datos en segundo plano
      await Promise.all([
        cargarDashboardVeterinario(),
        cargarCitasVeterinario(),
        cargarPacientesVeterinario(),
      ]);

      // Si la ficha del paciente está abierta, recargarla de inmediato
      if (
        pacienteSeleccionadoId &&
        Number(pacienteSeleccionadoId) === Number(pacienteId)
      ) {
        await verFichaPaciente(pacienteId);
      }
    } else {
      if (errorDiv) {
        errorDiv.textContent =
          res.message || "No fue posible registrar la atención clínica.";
        errorDiv.style.display = "block";
      } else {
        showVetToast(res.message || "No fue posible registrar la atención clínica.", "error");
      }
      if (btnSubmit) {
        btnSubmit.removeAttribute("disabled");
        btnSubmit.textContent = "Guardar atención médica";
      }
    }
  } catch (err) {
    console.error("[PetLand] Error al registrar atención:", err);
    if (errorDiv) {
      errorDiv.textContent =
        "Error de conexión con el servidor al registrar atención.";
      errorDiv.style.display = "block";
    } else {
      showVetToast("Error de conexión con el servidor.", "error");
    }
    if (btnSubmit) {
      btnSubmit.removeAttribute("disabled");
      btnSubmit.textContent = "Guardar atención médica";
    }
  }
}

// ── Tratamientos Médicos (FASE 4: Backend & Persistencia MySQL) ───────────
async function cargarTratamientosVeterinario() {
  const tbody = document.getElementById("tratamientos-table-body");
  try {
    const response = await fetch("backend/vet/tratamientos.php", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      console.warn("[PetLand] Error al cargar tratamientos.");
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--brand-red)">No fue posible cargar los tratamientos. Intenta nuevamente.</td></tr>';
      }
      return;
    }

    const res = await response.json();
    if (res.success && Array.isArray(res.data)) {
      VetData.tratamientos = res.data;
      renderizarTratamientosTabla();
    } else {
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--vet-text-muted)">No fue posible cargar los tratamientos.</td></tr>';
      }
    }
  } catch (err) {
    console.error("[PetLand] Error de red al cargar tratamientos:", err);
    if (tbody) {
      tbody.innerHTML =
        '<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--brand-red)">Error de conexión al cargar tratamientos. Intenta nuevamente.</td></tr>';
    }
  }
}

function getBadgeEstadoTratamiento(estado) {
  switch (estado) {
    case "En curso":
      return '<span class="badge badge-progress">En curso</span>';
    case "Finalizado":
      return '<span class="badge badge-completed">Finalizado</span>';
    case "Suspendido":
      return '<span class="badge badge-cancelled">Suspendido</span>';
    default:
      return `<span class="badge">${escapeHTML(estado || "En curso")}</span>`;
  }
}

function renderizarTratamientosTabla() {
  const tbody = document.getElementById("tratamientos-table-body");
  const tratamientos = VetData.tratamientos || [];

  // Si aún no se han cargado pacientes en memoria, sincronizarlos en segundo plano
  if (
    (!VetData.pacientes || VetData.pacientes.length === 0) &&
    typeof cargarPacientesVeterinario === "function"
  ) {
    cargarPacientesVeterinario();
  }

  // Actualizar 4 mini KPIs de Tratamientos
  const elTotal = document.getElementById("trat-kpi-activos");
  const elEnCurso = document.getElementById("trat-kpi-en-curso");
  const elSusp = document.getElementById("trat-kpi-suspendidos");
  const elFin = document.getElementById("trat-kpi-finalizados");

  const totalActivos = tratamientos.length;
  const enCurso = tratamientos.filter(
    (t) => (t.estado || "").toLowerCase() === "en curso",
  ).length;
  const suspendidos = tratamientos.filter(
    (t) => (t.estado || "").toLowerCase() === "suspendido",
  ).length;
  const finalizados = tratamientos.filter(
    (t) => (t.estado || "").toLowerCase() === "finalizado",
  ).length;

  if (elTotal) elTotal.textContent = String(totalActivos).padStart(2, "0");
  if (elEnCurso) elEnCurso.textContent = String(enCurso).padStart(2, "0");
  if (elSusp) elSusp.textContent = String(suspendidos).padStart(2, "0");
  if (elFin) elFin.textContent = String(finalizados).padStart(2, "0");

  if (!tbody) return;

  if (tratamientos.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center;padding:32px;color:var(--color-muted);font-weight:500;">
          No existen planes de tratamiento registrados.
        </td>
      </tr>
    `;
    if (!VetData.vacunas) {
      cargarVacunacionesVeterinario();
    }
    return;
  }

  tbody.innerHTML = tratamientos
    .map((t) => {
      const fechaTxt = t.fecha_inicio ? formatFechaVet(t.fecha_inicio) : "—";
      const diagnosticoTxt = t.diagnostico_ficha || "Evaluación Clínica";
      const progreso = Math.min(
        100,
        Math.max(0, Number(t.progreso_porcentaje || 0)),
      );
      const avatarHtml = resolverAvatarMascota(t, "vet-table-patient-avatar");

      return `
        <tr data-id-tratamiento="${t.id_tratamiento}">
          <td>
            <div class="vet-table-datetime">
              <strong class="vet-table-date" style="font-weight: 700; color: var(--color-sumi); font-size: 0.84rem;">${fechaTxt}</strong>
            </div>
          </td>
          <td>
            <div class="vet-table-patient">
              ${avatarHtml}
              <div class="vet-table-patient-info">
                <div class="vet-table-patient-main">${escapeHTML(t.nombre_mascota)}</div>
                <div class="vet-table-patient-meta">${escapeHTML(t.especie || "")} · ${escapeHTML(t.raza || "Mestizo")}</div>
                <span style="font-size:0.72rem;color:var(--color-muted);">Tutor: ${escapeHTML(t.tutor_completo || "—")}</span>
              </div>
            </div>
          </td>
          <td>
            <span style="font-size:0.84rem;color:var(--color-sumi);line-height:1.35;font-weight:600;">${escapeHTML(diagnosticoTxt)}</span>
          </td>
          <td>
            <strong style="font-size:0.84rem;color:var(--color-sumi);line-height:1.35;">${escapeHTML(t.titulo)}</strong>
          </td>
          <td>
            <span style="display:block;font-size:0.76rem;color:var(--color-muted);line-height:1.35;white-space:normal;overflow-wrap:break-word;">${escapeHTML(t.descripcion || "Sin indicaciones adicionales")}</span>
          </td>
          <td>
            <div class="vet-treatment-progress-wrap">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                ${getBadgeEstadoTratamiento(t.estado)}
                <span style="font-size:0.72rem;font-weight:700;color:var(--color-sumi);">${progreso}%</span>
              </div>
              <div class="vet-progress-bar-bg">
                <div class="vet-progress-bar-fill" style="width:${progreso}%; background: ${t.estado === "Finalizado" ? "var(--color-koke)" : t.estado === "Suspendido" ? "var(--color-vermilion)" : "var(--color-koke)"};"></div>
              </div>
            </div>
          </td>
          <td style="text-align:right;">
            <div class="vet-table-actions">
              <button type="button" class="btn btn-outline btn-sm vet-action-detail" onclick="abrirModalDetalleTratamiento(${t.id_tratamiento})" title="Ver detalles del tratamiento">VER DETALLE</button>
              <button type="button" class="vet-action-icon" onclick="verFichaPaciente(${t.id_mascota}, event)" title="Abrir ficha clínica">🩺</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  if (!VetData.vacunas) {
    cargarVacunacionesVeterinario();
  }
}

// ── Renderizado de Esquemas de Vacunación y Desparasitación ──────────────
function renderizarVacunacionesTabla() {
  const tbody = document.getElementById("vacunaciones-table-body");
  const elProx = document.getElementById("vac-kpi-proximas");
  const elPend = document.getElementById("vac-kpi-pendientes");
  const elDesp = document.getElementById("vac-kpi-desparasitaciones");
  const elVenc = document.getElementById("vac-kpi-vencidas");

  const vacs = VetData.vacunas || [];

  // Si aún no se han cargado pacientes en memoria, sincronizarlos en segundo plano
  if (
    (!VetData.pacientes || VetData.pacientes.length === 0) &&
    typeof cargarPacientesVeterinario === "function"
  ) {
    cargarPacientesVeterinario();
  }

  // Calcular mini KPIs
  const today = new Date().toISOString().split("T")[0];
  const desparasitaciones = vacs.filter(
    (v) =>
      (v.tipo || "").toLowerCase() === "desparasitación" ||
      normalizarStr(v.nombre_vacuna || "").includes("desparasit"),
  ).length;
  const conProximoRefuerzo = vacs.filter(
    (v) => v.fecha_proxima_dosis && v.fecha_proxima_dosis >= today,
  ).length;
  const vencidas = vacs.filter(
    (v) => v.fecha_proxima_dosis && v.fecha_proxima_dosis < today,
  ).length;
  const sinRefuerzoOPendientes = vacs.filter(
    (v) => !v.fecha_proxima_dosis,
  ).length;

  if (elProx)
    elProx.textContent = String(conProximoRefuerzo).padStart(2, "0");
  if (elPend)
    elPend.textContent = String(sinRefuerzoOPendientes).padStart(2, "0");
  if (elDesp) elDesp.textContent = String(desparasitaciones).padStart(2, "0");
  if (elVenc) elVenc.textContent = String(vencidas).padStart(2, "0");

  if (!tbody) return;

  if (vacs.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center;padding:32px;color:var(--color-muted);font-weight:500;">
          No hay registros de vacunación o desparasitación aplicados.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = vacs
    .map((v) => {
      const isDesp =
        (v.tipo || "").toLowerCase() === "desparasitación" ||
        normalizarStr(v.nombre_vacuna || "").includes("desparasit");
      const tipoBadge = isDesp
        ? '<span class="badge badge-progress" style="font-size:0.7rem;background:#f0fdf4;color:#166534;border-color:rgba(22,101,52,0.25);">Desparasitación</span>'
        : '<span class="badge badge-confirmed" style="font-size:0.7rem;">Vacunación</span>';

      const proximoRefuerzoHtml = v.fecha_proxima_dosis_fmt
        ? `<strong style="color:var(--color-sumi);font-size:0.82rem;">${escapeHTML(v.fecha_proxima_dosis_fmt)}</strong>`
        : `<span style="color:var(--color-muted);font-size:0.8rem;">—</span>`;

      const avatarHtml = resolverAvatarMascota(v, "vet-table-patient-avatar");

      return `
        <tr data-id-vacuna="${v.id_vacuna}">
          <td>
            <div class="vet-table-datetime">
              <strong class="vet-table-date" style="font-weight: 700; color: var(--color-sumi); font-size: 0.84rem;">${escapeHTML(v.fecha_aplicacion_fmt || formatFechaVet(v.fecha_aplicacion))}</strong>
            </div>
          </td>
          <td>
            <div class="vet-table-patient">
              ${avatarHtml}
              <div class="vet-table-patient-info">
                <div class="vet-table-patient-main">${escapeHTML(v.nombre_mascota)}</div>
                <div class="vet-table-patient-meta">${escapeHTML(v.especie || "")} · ${escapeHTML(v.raza || "Mestizo")}</div>
              </div>
            </div>
          </td>
          <td>
            <div class="vet-table-owner">
              <div class="vet-table-owner-name">${escapeHTML(v.tutor_completo || "—")}</div>
            </div>
          </td>
          <td>
            ${tipoBadge}
          </td>
          <td>
            <div class="vet-table-service">
              <strong class="vet-table-service-name" style="font-weight:600;color:var(--color-sumi);">${escapeHTML(v.nombre_vacuna)}</strong>
            </div>
          </td>
          <td>
            <span style="font-family:monospace;font-size:0.8rem;color:var(--color-sumi);font-weight:600;">${escapeHTML(v.lote || "—")}</span>
          </td>
          <td>
            ${proximoRefuerzoHtml}
          </td>
          <td>
            <span style="font-size:0.82rem;color:var(--color-sumi);">${escapeHTML(v.profesional_nombre || "Dr. Veterinario")}</span>
          </td>
          <td style="text-align:right;">
            <div class="vet-table-actions">
              <button type="button" class="btn btn-outline btn-sm vet-action-detail" onclick="abrirModalDetalleVacunacion(${v.id_vacuna})" title="Ver detalles de la vacunación">VER DETALLE</button>
              <button type="button" class="vet-action-icon" onclick="verFichaPaciente(${v.id_mascota}, event)" title="Ver ficha clínica">🩺</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}
window.renderizarVacunacionesTabla = renderizarVacunacionesTabla;

// ── Carga de Esquemas de Vacunación y Desparasitación (FASE REAL MYSQL) ──
async function cargarVacunacionesVeterinario() {
  const tbody = document.getElementById("vacunaciones-table-body");
  try {
    const response = await fetch("backend/vet/vacunas.php", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      console.warn("[PetLand] Error al cargar vacunas.");
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--brand-red)">No fue posible cargar las vacunaciones. Intenta nuevamente.</td></tr>';
      }
      return;
    }

    const res = await response.json();
    const vacs = res.success && Array.isArray(res.data) ? res.data : [];
    VetData.vacunas = vacs;

    renderizarVacunacionesTabla();
  } catch (err) {
    console.error("[PetLand] Error al cargar vacunas:", err);
    if (tbody) {
      tbody.innerHTML =
        '<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--brand-red)">Error de conexión al cargar vacunaciones.</td></tr>';
    }
  }
}

// ── Modal: Registrar Nueva Vacunación / Desparasitación ──────────────────
const VACCINE_OPTIONS = [
  "Vacuna Séxtuple Canina",
  "Vacuna Antirrábica",
  "Vacuna Triple Felina",
  "Vacuna Puppy / Parvovirus",
  "Vacuna Leucemia Felina (FeLV)",
  "Vacuna KC / Tos de las Perreras",
  "Vacuna Óctuple Canina",
];

const DESPARASITACION_OPTIONS = [
  "Desparasitación Interna (Antiparasitario Oral)",
  "Desparasitación Externa (Pipeta / Spot-on)",
  "Desparasitación Integral (Comprimido Masticable)",
  "Bravecto (Fluralaner)",
  "NexGard Spectra",
  "Simparica Trio",
  "Drontal Plus",
  "Advocate Felino",
  "Revolution Plus",
];

window.vetCustomOptionsData = {
  "wrap-vac-producto": VACCINE_OPTIONS,
};

function renderVetCustomOptions(wrapId, filterText = "") {
  const optionsContainer = document.getElementById("options-vac-producto");
  const inputTarget = document.getElementById("vac-producto");
  if (!optionsContainer || !inputTarget) return;

  const currentVal = inputTarget.value.trim();
  const allOptions = window.vetCustomOptionsData[wrapId] || VACCINE_OPTIONS;
  const filtered = allOptions.filter((opt) =>
    opt.toLowerCase().includes(filterText.toLowerCase().trim()),
  );

  if (filtered.length === 0) {
    optionsContainer.innerHTML = `<div class="vet-custom-select-no-results">Sin resultados coincidentes</div>`;
    return;
  }

  optionsContainer.innerHTML = filtered
    .map((opt) => {
      const isSelected = opt === currentVal ? "selected" : "";
      return `<button type="button" class="vet-custom-select-option ${isSelected}" onclick="selectVetCustomOption('${wrapId}', '${escapeHTML(opt)}')">
      <span>${escapeHTML(opt)}</span>
      ${isSelected ? '<span style="color:var(--color-vermilion);">✓</span>' : ""}
    </button>`;
    })
    .join("");
}

function toggleVetCustomDropdown(wrapId) {
  const wrap = document.getElementById(wrapId);
  const dropdown = document.getElementById("dropdown-vac-producto");
  const searchInput = document.getElementById("search-vac-producto");
  if (!wrap || !dropdown) return;

  const isOpen = wrap.classList.contains("open");
  if (isOpen) {
    wrap.classList.remove("open");
    dropdown.style.display = "none";
  } else {
    document.querySelectorAll(".vet-custom-select-wrap.open").forEach((el) => {
      el.classList.remove("open");
      const d = el.querySelector(".vet-custom-select-dropdown");
      if (d) d.style.display = "none";
    });

    wrap.classList.add("open");
    dropdown.style.display = "flex";
    if (searchInput) {
      searchInput.value = "";
      renderVetCustomOptions(wrapId, "");
      setTimeout(() => searchInput.focus(), 50);
    }
  }
}

function selectVetCustomOption(wrapId, val) {
  const input = document.getElementById("vac-producto");
  const wrap = document.getElementById(wrapId);
  const dropdown = document.getElementById("dropdown-vac-producto");
  if (input) {
    input.value = val;
  }
  if (wrap) wrap.classList.remove("open");
  if (dropdown) dropdown.style.display = "none";
}

function filtrarVetCustomDropdownOptions(wrapId) {
  const searchInput = document.getElementById("search-vac-producto");
  const query = searchInput ? searchInput.value : "";
  renderVetCustomOptions(wrapId, query);
}

function renderModalVacunacionPacientePreview(pacienteId) {
  const previewDiv = document.getElementById("vac-paciente-preview-card");
  if (!previewDiv) return;

  if (!pacienteId) {
    previewDiv.style.display = "none";
    previewDiv.innerHTML = "";
    return;
  }

  const paciente = (VetData.pacientes || []).find(
    (p) => Number(p.id_mascota) === Number(pacienteId),
  );
  if (!paciente) {
    previewDiv.style.display = "none";
    previewDiv.innerHTML = "";
    return;
  }

  const tutorName =
    paciente.tutor_completo || paciente.tutor || "Tutor no asignado";
  const razaTxt = paciente.raza || "Mestizo";
  const avatarHtml = resolvePetAvatarHTML(
    paciente,
    paciente.especie,
    paciente.nombre,
    "vet-patient-preview-avatar",
  );

  previewDiv.innerHTML = `
    <div class="vet-patient-preview-card">
      ${avatarHtml}
      <div class="vet-patient-preview-info">
        <strong>${escapeHTML(paciente.nombre)}</strong>
        <span>${escapeHTML(paciente.especie)} · ${escapeHTML(razaTxt)} — Tutor: ${escapeHTML(tutorName)}</span>
      </div>
      <span class="badge badge-confirmed" style="font-size:0.68rem;">#00${paciente.id_mascota}</span>
    </div>
  `;
  previewDiv.style.display = "flex";
}

if (!window.hasSetupVetCustomSelectOutsideClick) {
  window.hasSetupVetCustomSelectOutsideClick = true;
  document.addEventListener("click", function (e) {
    const openWraps = document.querySelectorAll(".vet-custom-select-wrap.open");
    openWraps.forEach((wrap) => {
      if (!wrap.contains(e.target)) {
        wrap.classList.remove("open");
        const dropdown = wrap.querySelector(".vet-custom-select-dropdown");
        if (dropdown) dropdown.style.display = "none";
      }
    });
  });
}

async function abrirModalNuevaVacunacion(
  idMascotaOpcional = null,
  idCitaOpcional = null,
) {
  if (!VetData.pacientes || VetData.pacientes.length === 0) {
    if (typeof cargarPacientesVeterinario === "function") {
      await cargarPacientesVeterinario();
    }
  }

  const pacientes = VetData.pacientes || [];
  const todayStr = new Date().toISOString().split("T")[0];

  const optionsHtml =
    pacientes.length > 0
      ? pacientes
          .map((p) => {
            const isSelected =
              idMascotaOpcional &&
              Number(p.id_mascota) === Number(idMascotaOpcional)
                ? "selected"
                : "";
            return `<option value="${p.id_mascota}" ${isSelected}>${escapeHTML(p.nombre)} — ${escapeHTML(p.especie)} · ${escapeHTML(p.raza || "Mestizo")} — Tutor: ${escapeHTML(p.tutor_completo || "—")}</option>`;
          })
          .join("")
      : '<option value="">Cargando pacientes del catálogo...</option>';

  const vetNombre =
    VetData.perfil?.nombre_completo ||
    (currentVetSession
      ? `${currentVetSession.nombre} ${currentVetSession.apellido}`
      : "Médico Veterinario Activo");

  const bodyHtml = `
    <form id="form-nueva-vacunacion" onsubmit="handleNuevaVacunacion(event)">
      <input type="hidden" id="vac-id-cita" value="${idCitaOpcional ? Number(idCitaOpcional) : ""}">
      
      <div class="form-grid">
        <!-- Fila 1: Paciente / Mascota -->
        <div class="form-group full-width">
          <label for="vac-paciente">Paciente / Mascota *</label>
          <select id="vac-paciente" class="form-control" onchange="renderModalVacunacionPacientePreview(this.value)" required>
            <option value="">Seleccione mascota...</option>
            ${optionsHtml}
          </select>
          <div id="vac-paciente-preview-card" style="display:none;"></div>
        </div>

        <!-- Fila 2: Tipo de Registro & Vacuna / Producto -->
        <div class="form-group">
          <label for="vac-tipo">Tipo de Registro *</label>
          <select id="vac-tipo" class="form-control" onchange="actualizarSugerenciasVacuna(this.value)" required>
            <option value="Vacunación" selected>Vacunación</option>
            <option value="Desparasitación">Desparasitación</option>
          </select>
        </div>

        <div class="form-group">
          <label for="vac-producto" id="lbl-vac-producto">Vacuna / Producto Aplicado *</label>
          <div class="vet-custom-select-wrap" id="wrap-vac-producto">
            <div class="vet-custom-select-input-box">
              <input type="text" id="vac-producto" class="form-control vet-custom-select-input" placeholder="Seleccione vacuna..." required maxlength="120" autocomplete="off" readonly onclick="toggleVetCustomDropdown('wrap-vac-producto')">
              <button type="button" class="vet-custom-select-arrow-btn" onclick="toggleVetCustomDropdown('wrap-vac-producto')" tabindex="-1">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
            </div>
            <div class="vet-custom-select-dropdown" id="dropdown-vac-producto" style="display:none;">
              <div class="vet-custom-select-search-wrap">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" class="vet-search-icon"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input type="text" class="vet-custom-select-search-input" id="search-vac-producto" placeholder="Buscar vacuna..." oninput="filtrarVetCustomDropdownOptions('wrap-vac-producto')" autocomplete="off">
              </div>
              <div class="vet-custom-select-options" id="options-vac-producto"></div>
            </div>
          </div>
        </div>

        <!-- Fila 3: Fecha de Aplicación & Número de Lote -->
        <div class="form-group">
          <label for="vac-fecha-aplicacion">Fecha de Aplicación *</label>
          <input type="date" id="vac-fecha-aplicacion" class="form-control" value="${todayStr}" max="${todayStr}" required>
        </div>

        <div class="form-group">
          <label for="vac-lote">Número de Lote (Opcional)</label>
          <input type="text" id="vac-lote" class="form-control" placeholder="Ej: VAX-260919-01" maxlength="60">
        </div>

        <!-- Fila 4: Próximo Refuerzo & Profesional Responsable -->
        <div class="form-group">
          <label for="vac-fecha-proxima">Fecha de Próximo Refuerzo (Opcional)</label>
          <input type="date" id="vac-fecha-proxima" class="form-control">
        </div>

        <div class="form-group">
          <label>Profesional Responsable</label>
          <div class="vet-readonly-prof-card">
            <div class="vet-readonly-prof-avatar">🩺</div>
            <div class="vet-readonly-prof-info">
              <strong>${escapeHTML(vetNombre)}</strong>
              <span>Médico Veterinario · <span class="vet-status-dot-mini">●</span> Sesión Activa</span>
            </div>
          </div>
        </div>

        <!-- Fila 5: Observaciones (ancho completo) -->
        <div class="form-group full-width">
          <label for="vac-observaciones">Observaciones</label>
          <textarea id="vac-observaciones" class="form-control" rows="3" maxlength="255" placeholder="Ej: Aplicación preventiva. Paciente sin reacciones adversas inmediatas."></textarea>
        </div>
      </div>

      <div id="vac-error-msg" style="display:none;margin-top:14px;padding:10px 14px;background:#fef2f2;border:1px solid rgba(239,68,68,0.2);border-radius:var(--vet-radius-sm, 6px);color:#dc2626;font-size:13px;font-weight:600"></div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
    <button type="submit" form="form-nueva-vacunacion" class="btn btn-primary" id="btn-submit-vacunacion" style="font-weight:600;">Guardar vacunación</button>
  `;

  abrirModal(
    "Registrar Vacunación",
    bodyHtml,
    footerHtml,
    false,
    "CONTROL PREVENTIVO E INMUNIZACIÓN ／ PET LAND",
  );

  const modalBox = document.getElementById("vet-modal-box");
  if (modalBox) {
    modalBox.classList.add("modal-vacunacion");
  }

  window.vetCustomOptionsData["wrap-vac-producto"] = VACCINE_OPTIONS;
  renderVetCustomOptions("wrap-vac-producto", "");

  if (typeof initPetLandDatePicker === "function") {
    initPetLandDatePicker("vac-fecha-aplicacion", { maxDate: todayStr });
    initPetLandDatePicker("vac-fecha-proxima", { minDate: todayStr });
  }

  if (idMascotaOpcional) {
    const sel = document.getElementById("vac-paciente");
    if (sel) sel.value = idMascotaOpcional;
    renderModalVacunacionPacientePreview(idMascotaOpcional);
  }
}

const abrirModalVacunacion = abrirModalNuevaVacunacion;

function actualizarSugerenciasVacuna(tipo) {
  const lbl = document.getElementById("lbl-vac-producto");
  const input = document.getElementById("vac-producto");
  const searchInput = document.getElementById("search-vac-producto");

  if (tipo === "Desparasitación") {
    if (lbl) lbl.textContent = "Producto Antiparasitario Aplicado *";
    if (input) {
      input.placeholder = "Seleccione antiparasitario...";
      input.value = "";
    }
    if (searchInput) searchInput.placeholder = "Buscar antiparasitario...";
    window.vetCustomOptionsData["wrap-vac-producto"] = DESPARASITACION_OPTIONS;
  } else {
    if (lbl) lbl.textContent = "Vacuna / Producto Aplicado *";
    if (input) {
      input.placeholder = "Seleccione vacuna...";
      input.value = "";
    }
    if (searchInput) searchInput.placeholder = "Buscar vacuna...";
    window.vetCustomOptionsData["wrap-vac-producto"] = VACCINE_OPTIONS;
  }
  renderVetCustomOptions("wrap-vac-producto", "");
}

async function handleNuevaVacunacion(event) {
  if (event) event.preventDefault();
  const form = document.getElementById("form-nueva-vacunacion");
  if (!form) return;

  const errorDiv = document.getElementById("vac-error-msg");
  if (errorDiv) errorDiv.style.display = "none";

  const pacienteId = document.getElementById("vac-paciente")?.value;
  const tipo = document.getElementById("vac-tipo")?.value || "Vacunación";
  const nombreVacuna = document.getElementById("vac-producto")?.value.trim();
  const fechaAplicacion = document.getElementById(
    "vac-fecha-aplicacion",
  )?.value;
  const lote = document.getElementById("vac-lote")?.value.trim() || null;
  const fechaProxima =
    document.getElementById("vac-fecha-proxima")?.value || null;
  const observaciones =
    document.getElementById("vac-observaciones")?.value.trim() || null;
  const idCita = document.getElementById("vac-id-cita")?.value;

  if (!pacienteId) {
    if (errorDiv) {
      errorDiv.textContent = "Debe seleccionar un paciente / mascota.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!nombreVacuna) {
    if (errorDiv) {
      errorDiv.textContent =
        "Debe indicar el nombre de la vacuna o producto aplicado.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!fechaAplicacion) {
    if (errorDiv) {
      errorDiv.textContent = "La fecha de aplicación es obligatoria.";
      errorDiv.style.display = "block";
    }
    return;
  }

  const todayIso = new Date().toISOString().split("T")[0];
  if (fechaAplicacion > todayIso) {
    if (errorDiv) {
      errorDiv.textContent =
        "La fecha de aplicación no puede ser posterior a la fecha actual.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (observaciones && observaciones.length > 255) {
    if (errorDiv) {
      errorDiv.textContent =
        "Las observaciones no deben superar los 255 caracteres.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (fechaProxima && fechaProxima <= fechaAplicacion) {
    if (errorDiv) {
      errorDiv.textContent =
        "La fecha de próximo refuerzo debe ser posterior a la fecha de aplicación.";
      errorDiv.style.display = "block";
    }
    return;
  }

  const payload = {
    id_mascota: Number(pacienteId),
    tipo: tipo,
    nombre_vacuna: nombreVacuna,
    fecha_aplicacion: fechaAplicacion,
    lote: lote,
    fecha_proxima_dosis: fechaProxima,
    observaciones: observaciones,
  };

  if (idCita && Number(idCita) > 0) {
    payload.id_cita = Number(idCita);
  }

  const btnSubmit = document.getElementById("btn-submit-vacunacion");
  if (btnSubmit) {
    btnSubmit.setAttribute("disabled", "true");
    btnSubmit.textContent = "Guardando vacunación...";
  }

  try {
    const response = await fetch("backend/vet/vacunas.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();

    if (response.ok && res.success) {
      cerrarModal();
      await cargarVacunacionesVeterinario();
    } else {
      if (errorDiv) {
        errorDiv.textContent =
          res.message || "No fue posible registrar la vacunación.";
        errorDiv.style.display = "block";
      } else {
        showVetToast(res.message || "No fue posible registrar la vacunación.", "error");
      }
      if (btnSubmit) {
        btnSubmit.removeAttribute("disabled");
        btnSubmit.textContent = "Guardar vacunación";
      }
    }
  } catch (err) {
    console.error("[PetLand] Error al registrar vacunación:", err);
    if (errorDiv) {
      errorDiv.textContent = "Error de conexión con el servidor.";
      errorDiv.style.display = "block";
    }
    if (btnSubmit) {
      btnSubmit.removeAttribute("disabled");
      btnSubmit.textContent = "Guardar vacunación";
    }
  }
}

async function abrirModalDetalleVacunacion(idVacuna) {
  if (!idVacuna) return;

  try {
    const response = await fetch(`backend/vet/vacunas.php?id=${idVacuna}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      showVetToast("No fue posible cargar los detalles del registro de vacunación.", "error");
      return;
    }

    const res = await response.json();
    if (!res.success || !res.data) {
      showVetToast(res.message || "Registro de vacunación no encontrado.", "error");
      return;
    }

    const v = res.data;
    VetData.vacunaDetalleActual = v;

    // Si aún no se han cargado pacientes en memoria, sincronizarlos en segundo plano
    if (
      (!VetData.pacientes || VetData.pacientes.length === 0) &&
      typeof cargarPacientesVeterinario === "function"
    ) {
      cargarPacientesVeterinario();
    }

    const isDesp =
      (v.tipo || "").toLowerCase() === "desparasitación" ||
      normalizarStr(v.nombre_vacuna || "").includes("desparasit");
    const tipoBadge = isDesp
      ? '<span class="badge badge-progress" style="background:#f0fdf4;color:#166534;border-color:rgba(22,101,52,0.25);">Desparasitación</span>'
      : '<span class="badge badge-confirmed">Vacunación</span>';

    const fechaAplicada =
      v.fecha_aplicacion_fmt || formatFechaVet(v.fecha_aplicacion);
    const proximaDosis =
      v.fecha_proxima_dosis_fmt ||
      (v.fecha_proxima_dosis
        ? formatFechaVet(v.fecha_proxima_dosis)
        : "— (No requerida)");

    const avatarHtml = resolverAvatarMascota(v, "vet-vacuna-hero-avatar");

    const bodyHtml = `
      <div class="vet-vacuna-detail-wrap">
        <!-- Tarjeta del Paciente -->
        <div class="vet-vacuna-hero-card">
          ${avatarHtml}
          <div class="vet-vacuna-hero-info">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <span class="vet-vacuna-hero-title">${escapeHTML(v.nombre_mascota)}</span>
              ${tipoBadge}
            </div>
            <div class="vet-vacuna-hero-meta">
              ${escapeHTML(v.especie || "")} · ${escapeHTML(v.raza || "Mestizo")} ${v.sexo ? `(${escapeHTML(v.sexo)})` : ""} · Peso: ${v.peso_kg ? `${v.peso_kg} kg` : "No registrado"}
            </div>
            <div style="font-size:0.8rem;color:var(--color-sumi);margin-top:2px;">
              <strong>Tutor:</strong> ${escapeHTML(v.tutor_completo || "—")} ${v.telefono_tutor ? `· 📞 ${escapeHTML(v.telefono_tutor)}` : ""}
            </div>
          </div>
        </div>

        <!-- Grid de Información de Inmunización -->
        <div class="vet-vacuna-grid-2col">
          <div class="vet-vacuna-item full-width">
            <span class="vet-vacuna-label">Vacuna / Producto Aplicado</span>
            <span class="vet-vacuna-val val-highlight">${escapeHTML(v.nombre_vacuna)}</span>
          </div>
          <div class="vet-vacuna-item">
            <span class="vet-vacuna-label">Fecha de Aplicación</span>
            <span class="vet-vacuna-val">📅 ${escapeHTML(fechaAplicada)}</span>
          </div>
          <div class="vet-vacuna-item">
            <span class="vet-vacuna-label">Número de Lote</span>
            <span class="vet-vacuna-val" style="font-family:monospace;">${escapeHTML(v.lote || "—")}</span>
          </div>
          <div class="vet-vacuna-item">
            <span class="vet-vacuna-label">Próximo Refuerzo</span>
            <span class="vet-vacuna-val">${escapeHTML(proximaDosis)}</span>
          </div>
          <div class="vet-vacuna-item">
            <span class="vet-vacuna-label">Profesional Responsable</span>
            <span class="vet-vacuna-val">🩺 ${escapeHTML(v.profesional_nombre || "Médico Veterinario")}</span>
          </div>
        </div>

        <!-- Observaciones Clínicas -->
        <div class="vet-vacuna-obs-card">
          <span class="vet-vacuna-label" style="color:var(--color-vermilion);">Observaciones Clínicas</span>
          <p style="margin:0;font-size:0.86rem;color:var(--color-sumi);line-height:1.5;">
            ${escapeHTML(v.observaciones || "Sin observaciones adicionales registradas en el procedimiento.")}
          </p>
        </div>
      </div>
    `;

    const footerHtml = `
      <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>
      <button type="button" class="btn btn-primary" onclick="verFichaPaciente(${v.id_mascota}); cerrarModal();" style="display:inline-flex;align-items:center;gap:6px;">
        <span>🩺</span> Ver Ficha Clínica
      </button>
    `;

    abrirModal(
      "Detalle de Registro de Inmunización",
      bodyHtml,
      footerHtml,
      false,
      "REGISTRO CLÍNICO OFICIAL ／ PET LAND",
    );
  } catch (err) {
    console.error("[PetLand] Error al cargar detalle de vacunación:", err);
    showVetToast("Error de conexión al cargar los detalles de la vacunación.", "error");
  }
}

// ── Carga de Historial Médico General ───────────────────────────────────
function cargarHistorialGeneralVeterinario() {
  const tbody = document.getElementById("historial-general-table-body");
  if (!tbody) return;

  const searchInput = document.getElementById("historial-search-input");
  const q = (searchInput?.value || "").toLowerCase().trim();
  const normQ = normalizarStr(q);

  const citas = VetData.citas || [];
  const atendidas = citas.filter((c) => {
    const matchText =
      !normQ ||
      normalizarStr(c.nombre_mascota).includes(normQ) ||
      normalizarStr(c.tutor_completo).includes(normQ) ||
      normalizarStr(c.nombre_servicio).includes(normQ) ||
      normalizarStr(c.motivo).includes(normQ);

    return matchText;
  });

  if (atendidas.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center;padding:28px;color:var(--color-muted);">
          No se registran atenciones clínicas con los filtros aplicados.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = atendidas
    .map((h) => {
      const fechaTxt = h.fecha_cita ? formatFechaVet(h.fecha_cita) : "—";
      const estadoBadge = getBadgeEstadoVet(h.estado);

      return `
        <tr>
          <td><strong>${fechaTxt}</strong></td>
          <td>
            <strong style="color:var(--color-sumi);">${escapeHTML(h.nombre_mascota)}</strong>
            <span style="display:block;font-size:0.72rem;color:var(--color-muted);">${escapeHTML(h.especie || "")} · ${escapeHTML(h.raza || "Mestizo")}</span>
          </td>
          <td>${escapeHTML(h.tutor_completo || "—")}</td>
          <td>${escapeHTML(h.motivo || h.nombre_servicio || "Consulta General")}</td>
          <td>${escapeHTML(h.nombre_servicio || "Evaluación Clínica")}</td>
          <td>${estadoBadge}</td>
          <td>${escapeHTML(h.nombre_veterinario || h.profesional || (typeof currentVetSession !== "undefined" && currentVetSession ? `Dr(a). ${currentVetSession.nombre} ${currentVetSession.apellido}`.trim() : (VetData.perfil?.nombre_completo || "Dr(a). Veterinario/a")))}</td>
          <td style="text-align:center;">
            <button type="button" class="btn-action-ficha" onclick="verFichaPaciente(${h.id_mascota}, event)" title="Ver ficha clínica">🩺</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

// ── Carga de Reportes y Estadísticas ────────────────────────────────────
function cargarReportesVeterinario() {
  const citas = VetData.citas || [];
  const pacientes = VetData.pacientes || [];
  const tratamientos = VetData.tratamientos || [];

  const elAtenciones = document.getElementById("rep-kpi-atenciones");
  const elTrat = document.getElementById("rep-kpi-tratamientos");
  const elVac = document.getElementById("rep-kpi-vacunas");
  const elFichas = document.getElementById("rep-kpi-fichas");

  const totalAtenciones = citas.filter(
    (c) => c.estado === "Completada" || c.estado === "Atendida",
  ).length;
  const totalTrat = tratamientos.length;
  const totalVac = citas.filter((c) => {
    const s = normalizarStr((c.nombre_servicio || "") + " " + (c.motivo || ""));
    return s.includes("vacun") || s.includes("desparasit");
  }).length;
  const totalFichas = pacientes.length;

  if (elAtenciones)
    elAtenciones.textContent = String(totalAtenciones).padStart(2, "0");
  if (elTrat) elTrat.textContent = String(totalTrat).padStart(2, "0");
  if (elVac) elVac.textContent = String(totalVac).padStart(2, "0");
  if (elFichas) elFichas.textContent = String(totalFichas).padStart(2, "0");
}

// ── Carga de Mensajería Médica ──────────────────────────────────────────
function cargarMensajeriaVeterinario() {
  const container = document.getElementById("chat-conversations-list");
  if (!container) return;

  const pacientes = VetData.pacientes || [];
  const tutoresMap = new Map();
  pacientes.forEach((p) => {
    if (p.tutor_completo && !tutoresMap.has(p.tutor_completo)) {
      tutoresMap.set(p.tutor_completo, {
        nombre: p.tutor_completo,
        mascota: p.nombre,
        id_mascota: p.id_mascota || null,
        telefono: p.telefono_tutor || "",
        email: p.email_tutor || "",
      });
    }
  });

  const tutoresList = Array.from(tutoresMap.values());
  if (tutoresList.length === 0) {
    container.innerHTML = `
      <div style="text-align:center;padding:24px 14px;color:var(--color-muted);font-size:0.8rem;">
        No hay tutores vinculados a pacientes activos.
      </div>
    `;
    return;
  }

  container.innerHTML = tutoresList
    .map(
      (t) => `
    <div class="vet-chat-conv-item" onclick="seleccionarConversacion('${escapeHTML(t.nombre)}', '${escapeHTML(t.mascota)}', event, ${t.id_mascota ? Number(t.id_mascota) : 'null'}, '${escapeHTML(t.telefono)}', '${escapeHTML(t.email)}')">
      <div style="width:36px;height:36px;border-radius:50%;background:var(--color-shiro);border:1px solid var(--color-suna);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.8rem;color:var(--color-vermilion);flex-shrink:0;">
        ${t.nombre.charAt(0).toUpperCase()}
      </div>
      <div style="flex:1;min-width:0;">
        <strong style="display:block;font-size:0.82rem;color:var(--color-sumi);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${escapeHTML(t.nombre)}
        </strong>
        <span style="font-size:0.72rem;color:var(--color-muted);">Tutor de ${escapeHTML(t.mascota)}</span>
      </div>
    </div>
  `,
    )
    .join("");
}

function seleccionarConversacion(nombreTutor, nombreMascota, event, idMascota, telefono, email) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  const mainArea = document.getElementById("chat-main-area");
  if (!mainArea) return;

  const initial = (nombreTutor ? nombreTutor.charAt(0) : "T").toUpperCase();
  const telTxt = telefono || "No registrado";
  const emailTxt = email || "No registrado";

  mainArea.innerHTML = `
    <div style="display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:16px;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid var(--color-suna-light);">
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="width:40px;height:40px;border-radius:50%;background:var(--color-vermilion);color:#FFF;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:0.92rem;">
            ${initial}
          </div>
          <div>
            <strong style="font-size:0.95rem;color:var(--color-sumi);">${escapeHTML(nombreTutor)}</strong>
            <span style="display:block;font-size:0.75rem;color:var(--color-muted);">Tutor(a) responsable de ${escapeHTML(nombreMascota)}</span>
          </div>
        </div>
        <span class="badge badge-confirmed">Paciente registrado</span>
      </div>

      <div style="flex:1;min-height:220px;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:24px;background:var(--color-washi-light);border-radius:var(--radius-sm);border:1px solid var(--color-suna-light);text-align:center;">
        <div style="width:48px;height:48px;border-radius:50%;background:var(--color-shiro);border:1px solid var(--color-suna);display:flex;align-items:center;justify-content:center;font-size:1.4rem;margin-bottom:12px;">
          📋
        </div>
        <h4 style="margin:0 0 6px 0;font-size:0.96rem;color:var(--color-sumi);">Canal Clínico & Comunicación Directa</h4>
        <p style="margin:0 0 14px 0;font-size:0.82rem;color:var(--color-muted);max-width:440px;line-height:1.45;">
          Por trazabilidad médica y cumplimiento de normativas de salud animal, las indicaciones se emiten directamente en la Ficha Clínica y Recetas Oficiales del paciente.
        </p>

        <div style="background:var(--color-shiro);border:1px solid var(--color-suna);border-radius:var(--radius-sm);padding:10px 18px;display:inline-flex;gap:18px;font-size:0.8rem;color:var(--color-sumi);margin-bottom:16px;">
          <span><strong>📞 Teléfono:</strong> ${escapeHTML(telTxt)}</span>
          <span><strong>✉ Correo:</strong> ${escapeHTML(emailTxt)}</span>
        </div>

        ${idMascota ? `
          <button type="button" class="btn btn-primary" onclick="verFichaPaciente(${Number(idMascota)}, event)" style="font-size:0.82rem;padding:7px 16px;">
            🩺 Abrir Ficha Clínica de ${escapeHTML(nombreMascota)}
          </button>
        ` : ''}
      </div>

      <div style="padding:10px 14px;background:var(--color-shiro);border:1px solid var(--color-suna-light);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="font-size:0.78rem;color:var(--color-muted);">
          Para contactar al tutor por recordatorios o avisos administrativos, solicite la gestión al área de Recepción.
        </span>
        <button type="button" class="btn btn-outline" style="font-size:0.78rem;padding:5px 12px;" onclick="showVetToast('Para coordinar contacto telefónico o presencial con el tutor, el personal de recepción gestiona la comunicación oficial.', 'info')">
          ℹ Protocolo
        </button>
      </div>
    </div>
  `;
}
window.seleccionarConversacion = seleccionarConversacion;

function sincronizarEstadoProgresoTratamiento(estado) {
  const progInput = document.getElementById("trat-progreso");
  if (!progInput) return;
  if (estado === "Finalizado") {
    progInput.value = "100";
  } else if (estado === "En curso" && Number(progInput.value) >= 100) {
    progInput.value = "0";
  }
}

function sincronizarProgresoEstadoTratamiento(valor) {
  const estadoSelect = document.getElementById("trat-estado");
  if (!estadoSelect) return;
  const num = Number(valor);
  if (num >= 100) {
    estadoSelect.value = "Finalizado";
  } else if (num < 100 && estadoSelect.value === "Finalizado") {
    estadoSelect.value = "En curso";
  }
}

function abrirModalTratamiento(
  idMascotaOpcional = null,
  idFichaOpcional = null,
) {
  const pacientes = VetData.pacientes || [];
  const todayStr = new Date().toISOString().split("T")[0];

  const optionsHtml =
    pacientes.length > 0
      ? pacientes
          .map((p) => {
            const isSelected =
              idMascotaOpcional &&
              Number(p.id_mascota) === Number(idMascotaOpcional)
                ? "selected"
                : "";
            return `<option value="${p.id_mascota}" ${isSelected}>${escapeHTML(p.nombre)} (${escapeHTML(p.especie)} · ${escapeHTML(p.raza || "Mestizo")}) — Tutor: ${escapeHTML(p.tutor_completo)}</option>`;
          })
          .join("")
      : '<option value="">Cargando pacientes asignados...</option>';

  const bodyHtml = `
        <form id="form-nuevo-tratamiento" onsubmit="handleNuevoTratamiento(event)">
            <input type="hidden" id="trat-id-ficha" value="${idFichaOpcional ? Number(idFichaOpcional) : ""}">
            
            <div class="form-grid">
                <div class="form-group full-width">
                    <label for="trat-paciente">Paciente / Mascota *</label>
                    <select id="trat-paciente" class="form-control" required>
                        <option value="">Seleccione paciente...</option>
                        ${optionsHtml}
                    </select>
                </div>
                <div class="form-group full-width">
                    <label for="trat-nombre">Título del plan de tratamiento *</label>
                    <input type="text" id="trat-nombre" class="form-control" placeholder="Ej: Terapia antibiótica y protector gástrico por 14 días" required maxlength="150">
                </div>
                <div class="form-group full-width">
                    <label for="trat-indicaciones">Descripción e indicaciones terapéuticas *</label>
                    <textarea id="trat-indicaciones" class="form-control" rows="3" placeholder="Pautas farmacológicas, posología, reposo, dieta médica, cuidados..." required></textarea>
                </div>
                <div class="form-group">
                    <label for="trat-inicio">Fecha de inicio *</label>
                    <input type="date" id="trat-inicio" class="form-control" value="${todayStr}" required>
                </div>
                <div class="form-group">
                    <label for="trat-termino">Fecha estimada de término</label>
                    <input type="date" id="trat-termino" class="form-control">
                </div>
                <div class="form-group">
                    <label for="trat-estado">Estado inicial</label>
                    <select id="trat-estado" class="form-control" onchange="sincronizarEstadoProgresoTratamiento(this.value)">
                        <option value="En curso" selected>En curso</option>
                        <option value="Finalizado">Finalizado</option>
                        <option value="Suspendido">Suspendido</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="trat-progreso">Progreso inicial (%)</label>
                    <input type="number" min="0" max="100" id="trat-progreso" class="form-control" value="0" oninput="sincronizarProgresoEstadoTratamiento(this.value)">
                </div>
            </div>
            <div id="trat-error-msg" style="display:none;margin-top:12px;padding:10px 14px;background:#fef2f2;border:1px solid rgba(239,68,68,0.2);border-radius:var(--vet-radius-sm);color:#dc2626;font-size:13px;font-weight:600"></div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cancelar</button>
        <button type="submit" form="form-nuevo-tratamiento" class="btn btn-primary" id="btn-submit-tratamiento">Guardar tratamiento</button>
    `;

  abrirModal("Nuevo Plan de Tratamiento", bodyHtml, footerHtml);

  if (typeof initPetLandDatePicker === "function") {
    initPetLandDatePicker("trat-inicio");
    initPetLandDatePicker("trat-termino", { minDate: todayStr });
  }
}

async function handleNuevoTratamiento(event) {
  if (event) event.preventDefault();
  const form = document.getElementById("form-nuevo-tratamiento");
  if (!form) return;

  const errorDiv = document.getElementById("trat-error-msg");
  if (errorDiv) errorDiv.style.display = "none";

  const pacienteId = document.getElementById("trat-paciente")?.value;
  const titulo = document.getElementById("trat-nombre")?.value.trim();
  const descripcion = document
    .getElementById("trat-indicaciones")
    ?.value.trim();
  const fechaInicio = toISODateStr(
    document.getElementById("trat-inicio")?.value,
  );
  const fechaTermino = toISODateStr(
    document.getElementById("trat-termino")?.value,
  );
  const estado = document.getElementById("trat-estado")?.value || "En curso";
  const progreso = document.getElementById("trat-progreso")?.value || 0;
  const idFicha = document.getElementById("trat-id-ficha")?.value;

  if (!pacienteId) {
    if (errorDiv) {
      errorDiv.textContent = "Debe seleccionar un paciente.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!titulo) {
    if (errorDiv) {
      errorDiv.textContent = "El título del tratamiento es obligatorio.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (titulo.length > 150) {
    if (errorDiv) {
      errorDiv.textContent = "El título del tratamiento no puede exceder los 150 caracteres.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!descripcion) {
    if (errorDiv) {
      errorDiv.textContent = "La descripción e indicaciones son obligatorias.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!fechaInicio) {
    if (errorDiv) {
      errorDiv.textContent = "La fecha de inicio es obligatoria.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (fechaTermino && fechaInicio && fechaTermino < fechaInicio) {
    if (errorDiv) {
      errorDiv.textContent = "La fecha de término no puede ser anterior a la fecha de inicio.";
      errorDiv.style.display = "block";
    }
    return;
  }

  // Coherencia estado y progreso en frontend
  let numProgreso = Math.max(0, Math.min(100, Number(progreso) || 0));
  let estadoFinal = estado;
  if (estadoFinal === "Finalizado") {
    numProgreso = 100;
  } else if (numProgreso >= 100 && estadoFinal === "En curso") {
    estadoFinal = "Finalizado";
    numProgreso = 100;
  }

  const payload = {
    id_mascota: Number(pacienteId),
    titulo: titulo,
    descripcion: descripcion,
    fecha_inicio: fechaInicio,
    fecha_termino: fechaTermino,
    estado: estadoFinal,
    progreso_porcentaje: numProgreso,
  };

  if (idFicha && Number(idFicha) > 0) {
    payload.id_ficha = Number(idFicha);
  }

  const btnSubmit = document.getElementById("btn-submit-tratamiento");
  if (btnSubmit) {
    btnSubmit.setAttribute("disabled", "true");
    btnSubmit.textContent = "Guardando tratamiento...";
  }

  try {
    const response = await fetch("backend/vet/tratamientos.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();

    if (response.ok && res.success) {
      cerrarModal();
      await cargarTratamientosVeterinario();
    } else {
      if (errorDiv) {
        errorDiv.textContent =
          res.message || "No fue posible registrar el tratamiento.";
        errorDiv.style.display = "block";
      } else {
        showVetToast(res.message || "No fue posible registrar el tratamiento.", "error");
      }
      if (btnSubmit) {
        btnSubmit.removeAttribute("disabled");
        btnSubmit.textContent = "Guardar tratamiento";
      }
    }
  } catch (err) {
    console.error("[PetLand] Error al registrar tratamiento:", err);
    if (errorDiv) {
      errorDiv.textContent = "Error de conexión con el servidor.";
      errorDiv.style.display = "block";
    } else {
      showVetToast("Error de conexión con el servidor.", "error");
    }
    if (btnSubmit) {
      btnSubmit.removeAttribute("disabled");
      btnSubmit.textContent = "Guardar tratamiento";
    }
  }
}

async function abrirModalDetalleTratamiento(idTratamiento) {
  let t = (VetData.tratamientos || []).find(
    (item) => Number(item.id_tratamiento) === Number(idTratamiento),
  );

  if (!t) {
    try {
      const res = await fetch(
        `backend/vet/tratamientos.php?id=${idTratamiento}`,
        {
          headers: { Accept: "application/json" },
          credentials: "same-origin",
        },
      );
      const data = await res.json();
      if (data.success && data.data) {
        t = data.data;
      }
    } catch (e) {}
  }

  if (!t) {
    showVetToast("No fue posible cargar la información del tratamiento.", "error");
    return;
  }

  const progreso = Math.min(
    100,
    Math.max(0, Number(t.progreso_porcentaje || 0)),
  );
  const badgeHTML = getBadgeEstadoTratamiento(t.estado);
  const especieIconSvg = getPetSpeciesIcon(t.especie);

  // Resolver la fotografía del paciente reutilizando datos en memoria
  let fotoPet =
    (t &&
      (t.foto_url ||
        t.foto_mascota ||
        t.foto ||
        t.imagen ||
        t.avatar ||
        t.url_foto ||
        t.ruta_foto)) ||
    "";

  if (!fotoPet && t.id_mascota) {
    const idM = Number(t.id_mascota);
    const petInPacientes = (VetData.pacientes || []).find(
      (p) => Number(p.id_mascota) === idM,
    );
    if (petInPacientes) {
      fotoPet = (
        petInPacientes.foto_url ||
        petInPacientes.foto_mascota ||
        petInPacientes.foto ||
        petInPacientes.imagen ||
        ""
      ).trim();
    } else if (
      VetData.pacienteActual &&
      Number(VetData.pacienteActual.id_mascota) === idM
    ) {
      fotoPet = (
        VetData.pacienteActual.foto_url ||
        VetData.pacienteActual.foto_mascota ||
        VetData.pacienteActual.foto ||
        VetData.pacienteActual.imagen ||
        ""
      ).trim();
    }
  }

  const petParaAvatar = fotoPet ? { ...t, foto_url: fotoPet } : t;

  const avatarHtml = resolvePetAvatarHTML(
    petParaAvatar,
    t.especie,
    t.nombre_mascota || "Paciente",
    "vet-patient-avatar",
  );

  const bodyHtml = `
        <div class="vet-clinical-modal">
            <!-- 1. Tarjeta Destacada del Paciente -->
            <div class="vet-patient-card">
                ${avatarHtml}
                <div class="vet-patient-main">
                    <span class="vet-patient-kicker">IDENTIFICACIÓN DEL PACIENTE</span>
                    <h3 class="vet-patient-name">${escapeHTML(t.nombre_mascota || "Paciente")}</h3>
                    <div class="vet-patient-tags">
                        <span class="vet-patient-pill">🐾 ${escapeHTML(t.especie || "Especie no reg.")}</span>
                        <span class="vet-patient-pill">${escapeHTML(t.raza || "Mestizo")}</span>
                        <span class="vet-patient-pill">👤 Tutor: ${escapeHTML(t.tutor_completo || "—")}</span>
                    </div>
                </div>
                <div class="vet-patient-status-box">
                    <span class="vet-patient-service-highlight">${escapeHTML(t.titulo || "Plan de Tratamiento")}</span>
                    <div class="vet-patient-status-row">
                        <span class="vet-patient-folio">#00${t.id_tratamiento}</span>
                        ${badgeHTML}
                    </div>
                </div>
            </div>

            <!-- 2. Cuadrícula de Información: Tutor y Fechas -->
            <div class="vet-info-grid">
                <!-- Columna Izquierda: Tutor / Contacto -->
                <div class="vet-info-card">
                    <div class="vet-info-card-header">
                        <span class="vet-info-card-icon">👤</span>
                        <h4>TUTOR / CONTACTO</h4>
                    </div>
                    <div class="vet-info-card-body">
                        <div class="vet-info-field">
                            <label>Nombre Completo</label>
                            <span class="vet-info-val-highlight">${escapeHTML(t.tutor_completo || "Sin tutor registrado")}</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Teléfono de Contacto</label>
                            <span>${escapeHTML(t.telefono_tutor || "No registrado")}</span>
                        </div>
                    </div>
                </div>

                <!-- Columna Derecha: Fechas -->
                <div class="vet-info-card">
                    <div class="vet-info-card-header">
                        <span class="vet-info-card-icon">📅</span>
                        <h4>CRONOGRAMA</h4>
                    </div>
                    <div class="vet-info-card-body">
                        <div class="vet-info-field">
                            <label>Fecha de Inicio</label>
                            <span class="vet-info-val-highlight">${t.fecha_inicio ? formatFechaVet(t.fecha_inicio) : "—"}</span>
                        </div>
                        <div class="vet-info-field">
                            <label>Fecha Estimada de Término</label>
                            <span>${t.fecha_termino ? formatFechaVet(t.fecha_termino) : "En evolución"}</span>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 3. Barra Visual de Progreso del Tratamiento -->
            <div class="vet-clinical-section">
                <div class="vet-clinical-sec-header" style="display:flex;align-items:center;justify-content:space-between;width:100%;">
                    <div style="display:flex;align-items:center;gap:6px;">
                        <span class="vet-clinical-sec-icon">📊</span>
                        <h4>PROGRESO DEL TRATAMIENTO</h4>
                    </div>
                    <span style="font-weight:800;font-size:0.92rem;color:var(--color-sumi,#1d1d1b);">${progreso}%</span>
                </div>
                <div style="width:100%;height:10px;background:var(--color-suna-light,#e8e0d4);border-radius:5px;overflow:hidden;margin-top:4px;">
                    <div style="width:${progreso}%;height:100%;background:${t.estado === "Finalizado" ? "var(--color-koke, #2e7d32)" : t.estado === "Suspendido" ? "var(--color-vermilion, #c63c32)" : "var(--color-koke, #2e7d32)"};border-radius:5px;transition:width 0.3s ease;"></div>
                </div>
            </div>

            <!-- 4. Descripción e Indicaciones Médicas -->
            <div class="vet-clinical-section">
                <div class="vet-clinical-sec-header">
                    <span class="vet-clinical-sec-icon">📝</span>
                    <h4>DESCRIPCIÓN E INDICACIONES MÉDICAS</h4>
                </div>
                <div class="vet-clinical-sec-body">
                    <p style="margin:0;font-size:0.88rem;color:var(--color-sumi,#1d1d1b);line-height:1.6;white-space:pre-wrap;">
                        ${escapeHTML(t.descripcion || "Sin indicaciones adicionales registradas.")}
                    </p>
                </div>
            </div>

            ${
              t.diagnostico_ficha
                ? `
            <!-- 5. Diagnóstico Ficha Clínica -->
            <div class="vet-clinical-section">
                <div class="vet-clinical-sec-header">
                    <span class="vet-clinical-sec-icon">🩺</span>
                    <h4>DIAGNÓSTICO EN FICHA CLÍNICA VINCULADA</h4>
                </div>
                <div class="vet-clinical-sec-body">
                    <p style="margin:0;font-size:0.88rem;color:var(--color-sumi,#1d1d1b);line-height:1.5;">
                        ${escapeHTML(t.diagnostico_ficha)}
                    </p>
                </div>
            </div>
            `
                : ""
            }

            <!-- 6. Modificar Estado Rápido -->
            <div style="padding:12px 16px;background:var(--color-washi-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
                <span style="font-size:0.82rem;font-weight:700;color:var(--color-sumi,#1d1d1b);">Actualizar estado del tratamiento:</span>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    ${t.estado !== "En curso" ? `<button type="button" class="btn btn-outline btn-sm" onclick="cambiarEstadoTratamiento(${t.id_tratamiento}, 'En curso', 50)">Marcar En Curso</button>` : ""}
                    ${t.estado !== "Finalizado" ? `<button type="button" class="btn btn-primary btn-sm" onclick="cambiarEstadoTratamiento(${t.id_tratamiento}, 'Finalizado', 100)">Marcar Finalizado</button>` : ""}
                    ${t.estado !== "Suspendido" ? `<button type="button" class="btn btn-outline btn-sm" style="color:var(--color-vermilion,#c63c32);border-color:rgba(198,60,50,0.4);" onclick="cambiarEstadoTratamiento(${t.id_tratamiento}, 'Suspendido')">Suspender</button>` : ""}
                </div>
            </div>
        </div>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>
    `;

  abrirModal(
    "Detalle del Plan de Tratamiento",
    bodyHtml,
    footerHtml,
    true,
    "PLAN TERAPÉUTICO ／ PET LAND",
  );
}

async function cambiarEstadoTratamiento(
  idTratamiento,
  nuevoEstado,
  nuevoProgreso = null,
) {
  try {
    const payload = {
      id_tratamiento: Number(idTratamiento),
      accion: "actualizar",
      estado: nuevoEstado,
    };
    if (nuevoProgreso !== null) {
      payload.progreso_porcentaje = Number(nuevoProgreso);
    }

    const response = await fetch("backend/vet/tratamientos.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();
    if (response.ok && res.success) {
      cerrarModal();
      await cargarTratamientosVeterinario();
    } else {
      showVetToast(
        res.message || "No fue posible actualizar el estado del tratamiento.",
        "error"
      );
    }
  } catch (err) {
    console.error("[PetLand] Error al actualizar tratamiento:", err);
    showVetToast("Error de conexión con el servidor.", "error");
  }
}

// ── Recetas Médicas Veterinarias (FASE 4: Backend & Impresión Real) ───────
async function cargarRecetasVeterinario() {
  const tbody = document.getElementById("recetas-table-body");
  try {
    const response = await fetch("backend/vet/recetas.php", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      console.warn("[PetLand] Error al cargar recetas.");
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--brand-red)">No fue posible cargar las recetas. Intenta nuevamente.</td></tr>';
      }
      return;
    }

    const res = await response.json();
    if (res.success && Array.isArray(res.data)) {
      VetData.recetas = res.data;
      renderizarRecetasTabla();
    } else {
      if (tbody) {
        tbody.innerHTML =
          '<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--vet-text-muted)">No fue posible cargar las recetas.</td></tr>';
      }
    }
  } catch (err) {
    console.error("[PetLand] Error de red al cargar recetas:", err);
    if (tbody) {
      tbody.innerHTML =
        '<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--brand-red)">Error de conexión al cargar recetas. Intenta nuevamente.</td></tr>';
    }
  }
}

function getBadgeEstadoReceta(estado) {
  switch (estado) {
    case "Emitida":
      return '<span class="badge badge-completed">Emitida</span>';
    case "Dispensada":
      return '<span class="badge badge-progress">Dispensada</span>';
    case "Vencida":
      return '<span class="badge badge-cancelled">Vencida</span>';
    default:
      return `<span class="badge">${escapeHTML(estado || "Emitida")}</span>`;
  }
}

function renderizarRecetasTabla() {
  const tbody = document.getElementById("recetas-table-body");
  if (!tbody) return;

  const recetas = VetData.recetas || [];

  if (recetas.length === 0) {
    tbody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align:center;padding:32px;color:var(--vet-text-muted);font-weight:500">
                    No existen recetas médicas registradas.
                </td>
            </tr>
        `;
    return;
  }

  tbody.innerHTML = recetas
    .map((r) => {
      const fechaTxt = r.fecha_emision
        ? formatFechaVet(r.fecha_emision.substring(0, 10))
        : "—";

      return `
            <tr data-id-receta="${r.id_receta}">
                <td><strong>${escapeHTML(r.codigo_receta)}</strong></td>
                <td>${fechaTxt}</td>
                <td class="cell-name">
                    <strong>${escapeHTML(r.nombre_mascota)}</strong>
                    <span style="display:block;font-size:11px;color:var(--vet-text-muted)">${escapeHTML(r.especie || "")}</span>
                </td>
                <td>${escapeHTML(r.tutor_completo || "—")}</td>
                <td style="max-width:240px;white-space:normal;font-size:12.5px"><strong>${escapeHTML(r.medicamentos)}</strong></td>
                <td>${r.vigencia_dias || 30} días</td>
                <td>${getBadgeEstadoReceta(r.estado)}</td>
                <td>
                    <div class="cell-actions">
                        <button type="button" class="btn btn-outline btn-sm" onclick="abrirModalImprimirReceta(${r.id_receta})">Vista previa / Imprimir</button>
                    </div>
                </td>
            </tr>
        `;
    })
    .join("");
}

function abrirModalReceta(idMascotaOpcional = null, idFichaOpcional = null) {
  const pacientes = VetData.pacientes || [];

  const optionsHtml =
    pacientes.length > 0
      ? pacientes
          .map((p) => {
            const isSelected =
              idMascotaOpcional &&
              Number(p.id_mascota) === Number(idMascotaOpcional)
                ? "selected"
                : "";
            return `<option value="${p.id_mascota}" ${isSelected}>${escapeHTML(p.nombre)} (${escapeHTML(p.especie)} · ${escapeHTML(p.raza || "Mestizo")}) — Tutor: ${escapeHTML(p.tutor_completo)}</option>`;
          })
          .join("")
      : '<option value="">Cargando pacientes asignados...</option>';

  const bodyHtml = `
    <form id="form-nueva-receta" onsubmit="handleNuevaReceta(event)" class="vet-clinical-form">
      <input type="hidden" id="rec-id-ficha" value="${idFichaOpcional ? Number(idFichaOpcional) : ""}">

      <!-- BLOQUE 1: IDENTIFICACIÓN DEL PACIENTE -->
      <div class="vet-form-card" style="background: var(--color-washi-light, #faf8f5); border: 1px solid var(--color-suna-light, #e8dfd5); border-radius: var(--radius-sm, 8px); padding: 18px 20px; margin-bottom: 16px;">
        <div class="form-group full-width" style="margin-bottom: 0;">
          <label for="rec-paciente" style="display: flex; align-items: center; justify-content: space-between; font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px;">
            <span>PACIENTE / MASCOTA <span style="color: var(--color-vermilion, #c63c32);">*</span></span>
            <span style="font-size: 0.7rem; font-weight: normal; color: var(--color-muted, #7a7267);">SELECCIÓN DEL PACIENTE</span>
          </label>
          <select id="rec-paciente" class="form-control" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
            <option value="">-- Seleccionar paciente / mascota --</option>
            ${optionsHtml}
          </select>
        </div>
      </div>

      <!-- BLOQUE 2: PRESCRIPCIÓN MÉDICA -->
      <div class="vet-form-card" style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd5); border-radius: var(--radius-sm, 8px); padding: 18px 20px; margin-bottom: 16px;">
        <div style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 14px; display: flex; align-items: center; gap: 6px;">
          <span style="color: var(--color-gold, #b28a4a);">💊</span>
          <span>PRESCRIPCIÓN MÉDICA</span>
        </div>

        <div class="form-group full-width" style="margin-bottom: 14px;">
          <label for="rec-medicamento" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
            MEDICAMENTO / FÁRMACO PRESCRITO <span style="color: var(--color-vermilion, #c63c32);">*</span>
          </label>
          <input type="text" id="rec-medicamento" class="form-control" placeholder="Ej: Meloxicam 2.5mg tabletas / Amoxicilina 250mg" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 14px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label for="rec-dosis" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
              DOSIS
            </label>
            <input type="text" id="rec-dosis" class="form-control" placeholder="Ej: 1/2 comprimido / 1.5 ml" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);">
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label for="rec-frecuencia" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
              FRECUENCIA
            </label>
            <input type="text" id="rec-frecuencia" class="form-control" placeholder="Ej: Cada 24 horas / Cada 12 hrs" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);">
          </div>
        </div>

        <div class="form-group full-width" style="margin-bottom: 14px;">
          <label for="rec-duracion" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
            DURACIÓN DEL TRATAMIENTO
          </label>
          <input type="text" id="rec-duracion" class="form-control" placeholder="Ej: Por 5 días continuos" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);">
        </div>

        <div class="form-group full-width" style="margin-bottom: 0;">
          <label for="rec-obs" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
            INDICACIONES ESPECIALES DE ADMINISTRACIÓN <span style="color: var(--color-vermilion, #c63c32);">*</span>
          </label>
          <textarea id="rec-obs" class="form-control" rows="2" placeholder="Administrar siempre junto con alimentos. Mantener hidratación abundante..." style="width: 100%; font-size: 0.86rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825); resize: vertical;" required></textarea>
        </div>
      </div>

      <!-- BLOQUE 3: CONFIGURACIÓN DE LA RECETA -->
      <div class="vet-form-card" style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd5); border-radius: var(--radius-sm, 8px); padding: 16px 20px;">
        <div style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 12px; display: flex; align-items: center; gap: 6px;">
          <span style="color: var(--color-gold, #b28a4a);">⚙️</span>
          <span>CONFIGURACIÓN DE LA RECETA</span>
        </div>

        <div class="form-group full-width" style="margin-bottom: 0;">
          <label for="rec-vigencia" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
            VIGENCIA DE LA RECETA (DÍAS)
          </label>
          <input type="number" min="1" max="180" id="rec-vigencia" class="form-control" value="30" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);">
          <span style="font-size: 0.74rem; color: var(--color-muted, #7a7267); display: block; margin-top: 4px;">Define por cuántos días estará vigente la receta.</span>
        </div>
      </div>

      <div id="rec-error-msg" style="display:none; margin-top:14px; padding:10px 14px; background:#fdf2f2; border:1px solid #f8b4b4; border-radius:6px; color:#9b1c1c; font-size:0.84rem; font-weight:600"></div>
    </form>
  `;

  const footerHtml = `
    <div style="display: flex; align-items: center; justify-content: flex-end; gap: 10px; width: 100%;">
      <button type="button" class="btn btn-outline" style="padding: 8px 18px; font-size: 0.82rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;" onclick="cerrarModal()">CANCELAR</button>
      <button type="submit" form="form-nueva-receta" class="btn btn-primary" id="btn-submit-receta" style="padding: 8px 22px; font-size: 0.82rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; background-color: var(--color-vermilion, #c63c32); border-color: var(--color-vermilion, #c63c32);">EMITIR RECETA MÉDICA</button>
    </div>
  `;

  abrirModal(
    "Emitir Receta Médica",
    bodyHtml,
    footerHtml,
    false,
    "FICHA DE ATENCIÓN ／ PET LAND",
  );
}

async function handleNuevaReceta(event) {
  if (event) event.preventDefault();
  const form = document.getElementById("form-nueva-receta");
  if (!form) return;

  const errorDiv = document.getElementById("rec-error-msg");
  if (errorDiv) errorDiv.style.display = "none";

  const pacienteId = document.getElementById("rec-paciente")?.value;
  const medicamento = document.getElementById("rec-medicamento")?.value.trim();
  const dosis = document.getElementById("rec-dosis")?.value.trim();
  const frecuencia = document.getElementById("rec-frecuencia")?.value.trim();
  const duracion = document.getElementById("rec-duracion")?.value.trim();
  const vigencia = document.getElementById("rec-vigencia")?.value || 30;
  const observaciones = document.getElementById("rec-obs")?.value.trim();
  const idFicha = document.getElementById("rec-id-ficha")?.value;

  if (!pacienteId) {
    if (errorDiv) {
      errorDiv.textContent = "Debe seleccionar un paciente.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!medicamento) {
    if (errorDiv) {
      errorDiv.textContent = "El medicamento prescrito es obligatorio.";
      errorDiv.style.display = "block";
    }
    return;
  }

  if (!observaciones) {
    if (errorDiv) {
      errorDiv.textContent =
        "Las indicaciones de administración son obligatorias.";
      errorDiv.style.display = "block";
    }
    return;
  }

  const payload = {
    id_mascota: Number(pacienteId),
    medicamentos: medicamento,
    dosis: dosis,
    frecuencia: frecuencia,
    duracion: duracion,
    vigencia_dias: Number(vigencia),
    observaciones: observaciones,
  };

  if (idFicha && Number(idFicha) > 0) {
    payload.id_ficha = Number(idFicha);
  }

  const btnSubmit = document.getElementById("btn-submit-receta");
  if (btnSubmit) {
    btnSubmit.setAttribute("disabled", "true");
    btnSubmit.textContent = "Emitiendo receta...";
  }

  try {
    const response = await fetch("backend/vet/recetas.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

    const res = await response.json();

    if (response.ok && res.success) {
      cerrarModal();
      await cargarRecetasVeterinario();
      if (res.data?.id_receta) {
        await abrirModalImprimirReceta(res.data.id_receta);
      }
    } else {
      if (errorDiv) {
        errorDiv.textContent =
          res.message || "No fue posible emitir la receta médica.";
        errorDiv.style.display = "block";
      } else {
        showVetToast(res.message || "No fue posible emitir la receta médica.", "error");
      }
      if (btnSubmit) {
        btnSubmit.removeAttribute("disabled");
        btnSubmit.textContent = "Emitir receta médica";
      }
    }
  } catch (err) {
    console.error("[PetLand] Error al emitir receta:", err);
    if (errorDiv) {
      errorDiv.textContent = "Error de conexión con el servidor.";
      errorDiv.style.display = "block";
    } else {
      showVetToast("Error de conexión con el servidor.", "error");
    }
    if (btnSubmit) {
      btnSubmit.removeAttribute("disabled");
      btnSubmit.textContent = "Emitir receta médica";
    }
  }
}

async function abrirModalImprimirReceta(idReceta) {
  let r = (VetData.recetas || []).find(
    (item) => Number(item.id_receta) === Number(idReceta),
  );

  if (!r || !r.veterinario_matricula) {
    try {
      const res = await fetch(`backend/vet/recetas.php?id=${idReceta}`, {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const data = await res.json();
      if (data.success && data.data) {
        r = data.data;
      }
    } catch (e) {}
  }

  if (!r) {
    showVetToast("No fue posible cargar la receta médica.", "error");
    return;
  }

  const fechaTxt = r.fecha_emision
    ? formatFechaVet(r.fecha_emision.substring(0, 10))
    : "—";

  const vetNombreRaw =
    r.veterinario_nombre ||
    (currentVetSession
      ? `${currentVetSession.nombre} ${currentVetSession.apellido}`
      : "Médico Veterinario");

  const vetClean = vetNombreRaw
    .replace(/^Dr\(a\)\.\s*/i, "")
    .replace(/^Dr\.\s*/i, "")
    .replace(/^Dra\.\s*/i, "")
    .trim();
  const vetNombre = `Dr(a). ${vetClean}`;

  const vetMatricula =
    r.veterinario_matricula ||
    r.veterinario_colegiatura ||
    r.nro_colegiatura ||
    currentVetSession?.nro_colegiatura ||
    currentVetSession?.matricula_profesional ||
    "";

  const vetEspecialidad =
    r.veterinario_especialidad ||
    r.especialidad ||
    currentVetSession?.especialidad ||
    "";

  const bodyHtml = `
        <div class="prescription-sheet" id="receta-print-area" style="background:#ffffff; padding:24px; border-radius:12px; border:1px solid var(--color-suna,#e6ded0); font-family:var(--font-sans, sans-serif);">
            <!-- Encabezado Institucional Unificado de Receta Médica -->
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
                    <span class="cp-doc-kicker">RECETA MÉDICA VETERINARIA</span>
                    <span class="cp-folio-num">Folio ${escapeHTML(r.codigo_receta)}</span>
                    <span class="cp-emit-date">Fecha: ${fechaTxt}</span>
                </div>
            </div>

            <div class="cp-divider"></div>
            
            <!-- Resumen del Paciente y Tutor -->
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:0.84rem; padding:14px; background:var(--color-washi-light, #faf8f5); border:1px solid var(--color-suna-light, #e8dfd5); border-radius:8px; margin-bottom:16px;">
                <div><strong style="color:var(--color-sumi, #1d1d1b);">Médico Tratante:</strong> ${escapeHTML(vetNombre)}</div>
                ${vetMatricula ? `<div><strong style="color:var(--color-sumi, #1d1d1b);">Matrícula / Colegiatura:</strong> ${escapeHTML(vetMatricula)}</div>` : ""}
                ${vetEspecialidad ? `<div><strong style="color:var(--color-sumi, #1d1d1b);">Especialidad:</strong> ${escapeHTML(vetEspecialidad)}</div>` : ""}
                <div><strong style="color:var(--color-sumi, #1d1d1b);">Vigencia:</strong> ${r.vigencia_dias || 30} días</div>
                <div><strong style="color:var(--color-sumi, #1d1d1b);">Paciente:</strong> ${escapeHTML(r.nombre_mascota)} (${escapeHTML(r.especie || "")} · ${escapeHTML(r.raza || "Mestizo")})</div>
                <div><strong style="color:var(--color-sumi, #1d1d1b);">Tutor:</strong> ${escapeHTML(r.tutor_completo || "—")}</div>
                ${r.peso_kg ? `<div><strong style="color:var(--color-sumi, #1d1d1b);">Peso Paciente:</strong> ${r.peso_kg} kg</div>` : ""}
                ${r.microchip ? `<div><strong style="color:var(--color-sumi, #1d1d1b);">Microchip:</strong> ${escapeHTML(r.microchip)}</div>` : ""}
            </div>

            <!-- Rp. Prescripción e Indicaciones -->
            <div style="background:#ffffff; padding:18px; border-radius:8px; border:1px solid var(--color-suna-light, #e8dfd5); margin:16px 0;">
                <span style="font-size:0.75rem; font-weight:700; letter-spacing:0.06em; color:var(--color-vermilion, #c63c32); text-transform:uppercase; display:block; margin-bottom:8px;">Rp. Prescripción Médica</span>
                <h4 style="margin:0 0 10px 0; color:var(--color-sumi, #1d1d1b); font-size:1.05rem; line-height:1.4; font-family:var(--font-serif, 'DM Serif Display', Georgia, serif); font-weight:700;">${escapeHTML(r.medicamentos)}</h4>
                <div style="font-size:0.86rem; color:var(--color-sumi, #1d1d1b); display:flex; flex-direction:column; gap:6px;">
                    <div style="font-weight:700; color:var(--color-muted, #7c766e); font-size:0.76rem; text-transform:uppercase; letter-spacing:0.04em;">• Indicaciones y Pautas de Administración:</div>
                    <div style="white-space:pre-wrap; color:var(--color-sumi, #1d1d1b); line-height:1.5; padding-left:8px;">${escapeHTML(r.indicaciones)}</div>
                </div>
            </div>

            <!-- Bloque de Firma e Identificación Profesional -->
            <div class="prescription-signature-container" style="margin-top:28px; padding-top:20px; border-top:1px dashed var(--color-suna, #e6ded0); display:flex; flex-direction:column; align-items:center; justify-content:center; page-break-inside:avoid; break-inside:avoid;">
              <div class="prescription-signature-box" style="text-align:center; min-width:240px; max-width:320px; width:100%;">
                <div style="border-bottom:1.5px solid var(--color-sumi, #1d1d1b); width:180px; margin:0 auto 10px auto;"></div>
                <span style="font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--color-muted, #7c766e); display:block; margin-bottom:4px;">FIRMA E IDENTIFICACIÓN PROFESIONAL</span>
                
                <h4 style="margin:4px 0 2px 0; font-family:var(--font-serif, 'DM Serif Display', Georgia, serif); font-size:1.1rem; font-weight:700; color:var(--color-sumi, #1d1d1b); line-height:1.3;">
                  ${escapeHTML(vetNombre)}
                </h4>
                
                ${
                  vetEspecialidad
                    ? `
                  <span style="display:block; font-family:var(--font-sans, sans-serif); font-size:0.84rem; font-weight:600; color:var(--color-sumi, #2c2825); margin-bottom:2px;">
                    ${escapeHTML(vetEspecialidad)}
                  </span>
                `
                    : ""
                }
                
                ${
                  vetMatricula
                    ? `
                  <span style="display:block; font-family:var(--font-sans, sans-serif); font-size:0.78rem; color:var(--color-muted, #7c766e);">
                    Colegiatura / Matrícula: <strong>${escapeHTML(vetMatricula)}</strong>
                  </span>
                `
                    : ""
                }
              </div>
            </div>

            <div class="prescription-footer" style="margin-top:20px; padding-top:12px; border-top:1px solid var(--color-suna-light, #e8e0d4); display:flex; align-items:center; justify-content:space-between; font-size:0.74rem; color:var(--color-muted, #7c766e);">
              <div>
                Validez de receta según normativa sanitaria veterinaria vigente.
              </div>
              <div style="font-weight:600; color:var(--color-sumi, #1d1d1b);">
                Pet Land Clinic — Sanidad Animal
              </div>
            </div>
        </div>
    `;

  const footerHtml = `
        <button type="button" class="btn btn-outline" onclick="cerrarModal()">Cerrar</button>
        <button type="button" class="btn btn-primary" onclick="window.print()">Imprimir receta</button>
    `;

  abrirModal("Vista Previa de Receta", bodyHtml, footerHtml);
}

// ── Gestión de Edición de Perfil (Readonly & Disabled Toggle) ──────────────
let modoEdicionPerfilActivo = false;
const valoresOriginalesPerfil = {};

function guardarValoresOriginalesPerfil() {
  const inputs = document.querySelectorAll("#form-perfil-vet input");
  inputs.forEach((input) => {
    valoresOriginalesPerfil[input.id] = input.value;
  });
}

function toggleEdicionPerfil() {
  const editableInputs = [
    document.getElementById("vet-nombre"),
    document.getElementById("vet-apellido"),
    document.getElementById("vet-telefono")
  ].filter(Boolean);
  const btnAction = document.getElementById("btn-editar-perfil-action");
  const btnGuardar = document.getElementById("btn-guardar-perfil");
  const feedback = document.getElementById("perfil-feedback-msg");

  if (!modoEdicionPerfilActivo) {
    // Entrar a Modo Edición
    guardarValoresOriginalesPerfil();
    editableInputs.forEach((input) => input.removeAttribute("readonly"));

    if (btnGuardar) btnGuardar.removeAttribute("disabled");
    if (btnAction) btnAction.textContent = "Cancelar edición";

    const primerInput = document.getElementById("vet-nombre");
    if (primerInput) primerInput.focus();

    if (feedback) {
      feedback.style.display = "block";
      feedback.textContent =
        "Modo edición activado. Modifica tu nombre, apellido o teléfono de contacto.";
      feedback.style.background = "var(--color-washi-light)";
      feedback.style.color = "var(--color-sumi)";
    }
    modoEdicionPerfilActivo = true;
  } else {
    // Cancelar Modo Edición (Restaurar)
    const allInputs = document.querySelectorAll("#form-perfil-vet input");
    allInputs.forEach((input) => {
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
let vetSearchFrameId = null;

function programarRenderBusquedaVet(callback) {
  if (vetSearchFrameId) {
    cancelAnimationFrame(vetSearchFrameId);
  }
  vetSearchFrameId = requestAnimationFrame(() => {
    callback();
    vetSearchFrameId = null;
  });
}
window.programarRenderBusquedaVet = programarRenderBusquedaVet;

// ── Filtros Frontend para Mis Citas, Pacientes y Fichas ───────────────────
function initFiltrosFrontend() {
  /* 1. Filtros de Mis Citas (Reactivo a datos reales) */
  const searchCitas = document.getElementById("citas-search-input");
  const estadoSelect = document.getElementById("citas-estado-select");
  const fechaInput = document.getElementById("citas-fecha-input");

  if (searchCitas)
    searchCitas.addEventListener("input", () =>
      programarRenderBusquedaVet(renderizarCitasTabla),
    );
  if (estadoSelect)
    estadoSelect.addEventListener("change", renderizarCitasTabla);
  if (fechaInput)
    fechaInput.addEventListener("input", () =>
      programarRenderBusquedaVet(renderizarCitasTabla),
    );

  /* 2. Buscador de Pacientes (Filtro Reactivo con datos reales) */
  const searchPacientes = document.getElementById("pacientes-search-input");
  if (searchPacientes) {
    searchPacientes.addEventListener("input", () =>
      programarRenderBusquedaVet(renderizarPacientesGrid),
    );
  }

  /* 3. Buscador de Tratamientos */
  const searchTratamientos =
    document.getElementById("tratamientos-search-input") ||
    document.getElementById("tratamientos-search");
  if (searchTratamientos) {
    searchTratamientos.addEventListener("input", () =>
      programarRenderBusquedaVet(renderizarTratamientosTabla),
    );
  }

  /* 4. Buscador de Fichas Clínicas — Filtra y autocompleta con datos reales */
  initBuscadorFichaClinica();
}

/**
 * Inicializa el autocompletado visual y la búsqueda en tiempo real de Ficha Clínica.
 * Reutiliza VetData.pacientes en memoria, sin peticiones de red por pulsación.
 */
function initBuscadorFichaClinica() {
  const searchInput = document.getElementById("fichas-search-input");
  const dropdown = document.getElementById("fichas-search-dropdown");
  if (!searchInput || !dropdown) return;
  if (searchInput._fichasAutocompleteInitialized) return;
  searchInput._fichasAutocompleteInitialized = true;

  let activeIndex = -1;
  let currentResults = [];

  function cerrarDropdown() {
    dropdown.style.display = "none";
    dropdown.innerHTML = "";
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
    activeIndex = -1;
    currentResults = [];
  }

  function actualizarSeleccionVisual() {
    const items = dropdown.querySelectorAll(".vet-fichas-dropdown-item");
    items.forEach((item, idx) => {
      const isSelected = idx === activeIndex;
      item.classList.toggle("is-active", isSelected);
      item.setAttribute("aria-selected", isSelected ? "true" : "false");
      if (isSelected) {
        searchInput.setAttribute("aria-activedescendant", item.id);
        item.scrollIntoView({ block: "nearest" });
      }
    });
    if (activeIndex === -1) {
      searchInput.removeAttribute("aria-activedescendant");
    }
  }

  function seleccionarPaciente(idMascota) {
    if (!idMascota) return;
    const p = (VetData.pacientes || []).find(
      (pac) => Number(pac.id_mascota) === Number(idMascota),
    );
    cerrarDropdown();
    if (p && p.nombre) {
      searchInput.value = p.nombre;
    }
    verFichaPaciente(idMascota);
  }

  function buscarYRenderizar() {
    const rawVal = searchInput.value.trim();
    if (!rawVal) {
      cerrarDropdown();
      return;
    }

    const normQ = normalizarStr(rawVal);
    const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];
    const pacientes = VetData.pacientes || [];

    if (pacientes.length === 0) {
      dropdown.innerHTML = `
        <div class="vet-fichas-dropdown-empty">
          <span style="font-size:0.8rem; color:var(--color-muted);">Cargando directorio de pacientes... Espera un momento.</span>
        </div>
      `;
      dropdown.style.display = "flex";
      searchInput.setAttribute("aria-expanded", "true");
      activeIndex = -1;
      currentResults = [];
      return;
    }

    const coincidencias = pacientes.filter((p) => {
      const nombre = normalizarStr(p.nombre);
      const especie = normalizarStr(p.especie);
      const raza = normalizarStr(p.raza);
      const tutor = normalizarStr(p.tutor_completo);
      const chip = normalizarStr(p.microchip);
      const codigoRaw = String(p.id_mascota || "");
      const codigoFmt = `#00${codigoRaw}`.toLowerCase();
      const searchTarget = `${nombre} ${especie} ${raza} ${tutor} ${chip} ${codigoRaw} ${codigoFmt}`;
      return tokens.every((token) => searchTarget.includes(token));
    });

    currentResults = coincidencias;
    activeIndex = -1;

    if (coincidencias.length === 0) {
      dropdown.innerHTML = `
        <div class="vet-fichas-dropdown-empty">
          <span class="jp-status-stamp stamp-empty" style="font-size: 0.65rem; margin-bottom: 2px;">PET LAND · 該当なし</span>
          <span style="font-size:0.82rem; color:var(--color-muted); line-height: 1.4;">
            No se encontraron pacientes para «<strong>${escapeHTML(rawVal)}</strong>»
          </span>
        </div>
      `;
      dropdown.style.display = "flex";
      searchInput.setAttribute("aria-expanded", "true");
      return;
    }

    // Renderizar sugerencias (máximo 8 sugerencias visuales)
    const itemsHTML = coincidencias
      .slice(0, 8)
      .map((p, idx) => {
        const codigo = `#00${p.id_mascota}`;
        const especie = p.especie ? escapeHTML(p.especie) : "Mascota";
        const raza = p.raza ? escapeHTML(p.raza) : "Mestizo";
        const tutor = p.tutor_completo
          ? escapeHTML(p.tutor_completo)
          : "Sin tutor registrado";
        const avatarHTML = resolvePetAvatarHTML(
          p,
          p.especie,
          p.nombre,
          "vet-fichas-dropdown-avatar",
        );

        return `
          <div class="vet-fichas-dropdown-item"
               id="ficha-sug-${p.id_mascota}"
               role="option"
               aria-selected="false"
               data-id="${p.id_mascota}"
               data-index="${idx}">
            ${avatarHTML}
            <div class="vet-fichas-dropdown-info">
              <div class="vet-fichas-dropdown-header">
                <span class="vet-fichas-dropdown-name">${escapeHTML(p.nombre || "Sin nombre")}</span>
                <span class="vet-fichas-dropdown-code">${codigo}</span>
              </div>
              <div class="vet-fichas-dropdown-meta">
                <span>${especie} · ${raza}</span>
                <span style="color:var(--color-border,#dcd6cd);margin:0 4px;">•</span>
                <span style="color:var(--color-sumi,#1d1d1b);">${tutor}</span>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    dropdown.innerHTML = itemsHTML;
    dropdown.style.display = "flex";
    searchInput.setAttribute("aria-expanded", "true");

    // Eventos en sugerencias
    dropdown.querySelectorAll(".vet-fichas-dropdown-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = item.getAttribute("data-id");
        seleccionarPaciente(id);
      });
      item.addEventListener("mouseenter", () => {
        const idx = Number(item.getAttribute("data-index"));
        if (!isNaN(idx)) {
          activeIndex = idx;
          actualizarSeleccionVisual();
        }
      });
    });
  }

  // Evento input reactivo
  searchInput.addEventListener("input", () => {
    programarRenderBusquedaVet(buscarYRenderizar);
  });

  // Evento focus
  searchInput.addEventListener("focus", () => {
    if (searchInput.value.trim() && dropdown.style.display === "none") {
      programarRenderBusquedaVet(buscarYRenderizar);
    }
  });

  // Navegación por teclado
  searchInput.addEventListener("keydown", (e) => {
    const isDropdownVisible =
      dropdown.style.display === "flex" || dropdown.style.display === "block";

    if (e.key === "ArrowDown") {
      if (!isDropdownVisible) {
        if (searchInput.value.trim()) {
          buscarYRenderizar();
        }
        return;
      }
      e.preventDefault();
      const max = Math.min(currentResults.length, 8);
      if (max > 0) {
        activeIndex = (activeIndex + 1) % max;
        actualizarSeleccionVisual();
      }
    } else if (e.key === "ArrowUp") {
      if (!isDropdownVisible) return;
      e.preventDefault();
      const max = Math.min(currentResults.length, 8);
      if (max > 0) {
        activeIndex = activeIndex <= 0 ? max - 1 : activeIndex - 1;
        actualizarSeleccionVisual();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isDropdownVisible && currentResults.length > 0) {
        const itemIdx = activeIndex >= 0 ? activeIndex : 0;
        const target = currentResults[itemIdx];
        if (target) {
          seleccionarPaciente(target.id_mascota);
        }
      } else if (searchInput.value.trim()) {
        const qNorm = normalizarStr(searchInput.value.trim());
        const matched = (VetData.pacientes || []).find((p) => {
          return (
            normalizarStr(p.nombre).includes(qNorm) ||
            String(p.id_mascota) === qNorm.replace(/\D/g, "")
          );
        });
        if (matched) {
          seleccionarPaciente(matched.id_mascota);
        }
      }
    } else if (e.key === "Escape") {
      if (isDropdownVisible) {
        e.preventDefault();
        cerrarDropdown();
      }
    }
  });

  // Cerrar al hacer clic fuera
  document.addEventListener("click", (e) => {
    if (!searchInput.contains(e.target) && !dropdown.contains(e.target)) {
      cerrarDropdown();
    }
  });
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

/**
 * Notificaciones Toast Accesibles del Panel Veterinario (Pet Land)
 */
function showVetToast(mensaje, tipo = "info", duracionMs = 3500) {
  let container = document.getElementById("vet-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "vet-toast-container";
    container.className = "vet-toast-container";
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `vet-toast ${tipo}`;
  const icon = tipo === "success" ? "✓" : tipo === "error" ? "✕" : tipo === "warning" ? "⚠" : "ℹ";
  toast.innerHTML = `
    <span style="display:inline-flex;align-items:center;margin-right:4px;font-size:1rem;font-weight:700;">
      ${icon}
    </span>
    <span>${escapeHTML(mensaje).replace(/\n/g, "<br>")}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(12px)";
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 280);
  }, duracionMs);
}
window.showVetToast = showVetToast;
window.escapeHTML = escapeHTML;

function renderBadgeEstado(estado) {
  const st = String(estado || "").trim();
  switch (st) {
    case "Confirmada":
      return '<span class="badge badge-confirmed">Confirmada</span>';
    case "Completada":
    case "Atendida":
      return '<span class="badge badge-completed">Atendida</span>';
    case "En atención":
      return '<span class="badge badge-warning">En atención</span>';
    case "Cancelada":
      return '<span class="badge badge-cancelled">Cancelada</span>';
    case "Reprogramada":
      return '<span class="badge badge-warning">Reprogramada</span>';
    case "Pendiente":
    default:
      return '<span class="badge badge-pending">Pendiente</span>';
  }
}
window.renderBadgeEstado = renderBadgeEstado;

// ── GESTIÓN Y PERSISTENCIA DEL SCROLL PARA RECARGAS CON F5 EN PANEL VETERINARIO ──
let scrollSaveTimerVet = null;
window.addEventListener(
  "scroll",
  () => {
    if (isRestoringScrollVet) return;

    if (scrollSaveTimerVet) clearTimeout(scrollSaveTimerVet);
    scrollSaveTimerVet = setTimeout(() => {
      if (isRestoringScrollVet) return;
      try {
        const y =
          window.scrollY ||
          window.pageYOffset ||
          document.documentElement.scrollTop ||
          0;
        const seccion = obtenerSeccionActivaActual();
        sessionStorage.setItem("petland_vet_scroll_y", String(y));
        localStorage.setItem("petland_vet_scroll_y", String(y));
        sessionStorage.setItem("petland_vet_active_section", seccion);
        localStorage.setItem("petland_vet_active_section", seccion);
        sessionStorage.setItem("vet_active_section", seccion);
        localStorage.setItem("vet_active_section", seccion);
        sessionStorage.setItem("vet_seccion_activa", seccion);
        localStorage.setItem("vet_seccion_activa", seccion);
      } catch (e) {}
    }, 40);
  },
  { passive: true },
);

function obtenerSeccionActivaActual() {
  const activeSec = document.querySelector(".panel-section.active");
  if (activeSec && activeSec.id) return activeSec.id.replace("seccion-", "");
  const rawHash = (window.location.hash || "").replace("#", "").trim();
  if (rawHash) return rawHash.replace("seccion-", "");
  return "inicio";
}

function guardarEstadoAntesDeSalir() {
  if (isRestoringScrollVet) return;
  try {
    const seccion = obtenerSeccionActivaActual();
    sessionStorage.setItem("petland_vet_active_section", seccion);
    localStorage.setItem("petland_vet_active_section", seccion);
    sessionStorage.setItem("vet_active_section", seccion);
    localStorage.setItem("vet_active_section", seccion);
    sessionStorage.setItem("vet_seccion_activa", seccion);
    localStorage.setItem("vet_seccion_activa", seccion);

    const y =
      window.scrollY ||
      window.pageYOffset ||
      document.documentElement.scrollTop ||
      0;
    sessionStorage.setItem("petland_vet_scroll_y", String(y));
    localStorage.setItem("petland_vet_scroll_y", String(y));
  } catch (e) {}
}

window.addEventListener("pagehide", guardarEstadoAntesDeSalir);
window.addEventListener("beforeunload", guardarEstadoAntesDeSalir);

function restaurarEstadoF5Veterinario() {
  try {
    const savedY =
      sessionStorage.getItem("petland_vet_scroll_y") ||
      localStorage.getItem("petland_vet_scroll_y");
    const targetScrollY =
      savedY !== null && !isNaN(Number(savedY))
        ? Math.max(0, parseInt(savedY, 10))
        : 0;

    const applyScroll = () => {
      if (targetScrollY > 0) {
        window.scrollTo({ top: targetScrollY, behavior: "instant" });
        document.documentElement.scrollTop = targetScrollY;
        if (document.body) document.body.scrollTop = targetScrollY;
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
          const initStyle =
            document.getElementById("petland-vet-f5-style") ||
            document.getElementById("vet-f5-init-style");
          if (initStyle) initStyle.remove();
          setTimeout(() => {
            applyScroll();
            isRestoringScrollVet = false;
          }, 50);
        }, 60);
      });
    });
  } catch (e) {
    isRestoringScrollVet = false;
  }
}
window.restaurarEstadoF5Veterinario = restaurarEstadoF5Veterinario;
window.restaurarScrollVeterinarioDefinitivo = restaurarEstadoF5Veterinario;
window.restaurarEstadoVeterinario = restaurarEstadoF5Veterinario;
window.restaurarScrollVeterinario = restaurarEstadoF5Veterinario;

function toggleSidebarVeterinario() {
  const sidebar = document.getElementById("sidebar");
  if (sidebar) {
    sidebar.classList.toggle("open");
  }
}
window.toggleSidebarVeterinario = toggleSidebarVeterinario;

function scrollToAlertas(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();
  cambiarSeccionVeterinario("seccion-inicio");
  setTimeout(() => {
    const el = document.getElementById("card-alertas-clinicas");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("highlight-pulse");
      setTimeout(() => el.classList.remove("highlight-pulse"), 1400);
    }
  }, 80);
}
window.scrollToAlertas = scrollToAlertas;

/**
 * Carga el Dashboard Veterinario en tiempo real desde backend/vet/dashboard.php
 */
async function cargarDashboardVeterinario() {
  try {
    const res = await fetch("backend/vet/dashboard.php", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!res.ok) {
      console.error(
        "[PetLand][Vet] Error HTTP al cargar dashboard:",
        res.status,
      );
      return;
    }

    const json = await res.json();
    if (!json || !json.success || !json.data) {
      console.error("[PetLand][Vet] Respuesta inválida del dashboard:", json);
      return;
    }

    VetData.dashboard = json.data;
    const { profesional, kpis, agenda_hoy, pacientes_recientes, alertas } =
      json.data;

    // 1. Identidad en Topbar, Sidebar y Header
    if (profesional) {
      const nombreDr =
        profesional.nombre_completo ||
        `Dr. ${profesional.nombre} ${profesional.apellido}`;
      const iniciales = profesional.iniciales || "DR";

      const topbarNombre = document.getElementById("topbar-dr-nombre");
      const topbarFullname = document.getElementById("topbar-user-fullname");
      const topbarAvatar = document.getElementById("topbar-user-avatar");
      const dashDrTitle = document.getElementById("dash-dr-title");
      const sidebarName = document.getElementById("sidebar-user-name");
      const sidebarAvatar = document.getElementById("sidebar-user-avatar");

      if (topbarNombre) topbarNombre.textContent = nombreDr;
      if (topbarFullname) topbarFullname.textContent = nombreDr;
      if (topbarAvatar) topbarAvatar.textContent = iniciales;
      if (dashDrTitle) dashDrTitle.textContent = nombreDr;
      if (sidebarName) sidebarName.textContent = nombreDr;
      if (sidebarAvatar) sidebarAvatar.textContent = iniciales;
    }

    // 2. Actualizar 5 KPIs en tiempo real con formato 2 dígitos
    const kpiCitasHoy = document.getElementById("kpi-citas-hoy");
    const kpiPendientes = document.getElementById("kpi-citas-pendientes");
    const kpiAtendidos = document.getElementById("kpi-pacientes-atendidos");
    const kpiUrgencias = document.getElementById("kpi-urgencias-hoy");
    const kpiRecordatorios = document.getElementById("kpi-recordatorios");

    if (kpiCitasHoy)
      kpiCitasHoy.textContent = String(kpis.citas_hoy || 0).padStart(2, "0");
    if (kpiPendientes)
      kpiPendientes.textContent = String(kpis.citas_pendientes || 0).padStart(
        2,
        "0",
      );
    if (kpiAtendidos)
      kpiAtendidos.textContent = String(kpis.pacientes_atendidos || 0).padStart(
        2,
        "0",
      );
    if (kpiUrgencias)
      kpiUrgencias.textContent = String(kpis.urgencias_hoy || 0).padStart(
        2,
        "0",
      );
    if (kpiRecordatorios)
      kpiRecordatorios.textContent = String(
        kpis.total_recordatorios || 0,
      ).padStart(2, "0");

    // 3. Renderizar Agenda de Hoy
    const tbodyAgenda = document.getElementById("agenda-hoy-tbody");
    if (tbodyAgenda) {
      if (!agenda_hoy || agenda_hoy.length === 0) {
        tbodyAgenda.innerHTML = `
          <tr>
            <td colspan="6" style="text-align: center; padding: 28px 16px;">
              <div class="empty-state-compact" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 24px 16px; text-align: center; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm);">
                <div style="font-size: 1.4rem; margin-bottom: 2px;" aria-hidden="true">📅</div>
                <strong style="color: var(--color-sumi); font-size: 0.88rem;">Sin citas programadas para hoy</strong>
                <span style="font-size: 0.78rem; line-height: 1.35;">No tienes pacientes en agenda para el día de hoy.</span>
              </div>
            </td>
          </tr>
        `;
      } else {
        tbodyAgenda.innerHTML = agenda_hoy
          .map((c) => {
            const especieIcon = getPetSpeciesIcon(c.especie);
            const edadTxt =
              c.edad_anios !== null && c.edad_anios !== undefined
                ? `${escapeHTML(c.edad_anios)} años`
                : "Edad n/d";
            const razaTxt = c.raza || "Mestizo";
            const estadoBadge = renderBadgeEstado(c.estado);

            return `
            <tr>
              <td><strong style="white-space: nowrap; font-size: 0.88rem; color: var(--color-vermilion);">${escapeHTML(c.hora_formateada || c.hora_cita)}</strong></td>
              <td>
                <div class="agenda-pet-cell">
                  ${resolvePetAvatarHTML(c, c.especie, c.nombre_mascota, "agenda-pet-avatar")}
                  <div class="agenda-pet-details">
                    <span class="agenda-pet-name">${escapeHTML(c.nombre_mascota)}</span>
                    <span class="agenda-pet-meta">${escapeHTML(c.especie)} · ${escapeHTML(razaTxt)}</span>
                  </div>
                </div>
              </td>
              <td>
                <span style="font-weight: 600; font-size: 0.84rem; color: var(--color-sumi);">${escapeHTML(c.tutor_completo || "—")}</span>
              </td>
              <td>
                <span style="font-size: 0.82rem;">${escapeHTML(c.nombre_servicio || c.motivo || "Consulta")}</span>
              </td>
              <td>${estadoBadge}</td>
              <td style="text-align: center;">
                <button type="button" class="btn-action-ficha" onclick="verFichaPaciente(${c.id_mascota}, event)" title="Abrir ficha clínica de ${escapeHTML(c.nombre_mascota)}">
                  🩺
                </button>
              </td>
            </tr>
          `;
          })
          .join("");
      }
    }

    // 4. Renderizar Pacientes Recientes
    if (
      (!VetData.pacientes || VetData.pacientes.length === 0) &&
      cargandoPacientesPromise
    ) {
      try {
        await cargandoPacientesPromise;
      } catch (e) {}
    }
    renderizarPacientesRecientesDashboard(pacientes_recientes);

    // 5. Renderizar Alertas Importantes y alimentar Centro de Notificaciones
    const listAlertas = document.getElementById("dash-alertas-list");
    const badgeAlertas = document.getElementById("dash-alertas-total-badge");
    const listaAlertas = alertas || [];
    const numAlertas = listaAlertas.length;

    if (badgeAlertas) {
      badgeAlertas.textContent = `${numAlertas} ${numAlertas === 1 ? "alerta" : "alertas"}`;
      badgeAlertas.className =
        numAlertas > 0 ? "badge badge-warning" : "badge badge-confirmed";
    }

    if (listAlertas) {
      if (numAlertas === 0) {
        listAlertas.innerHTML = `
          <div class="empty-state-compact" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 20px 14px; text-align: center; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm);">
            <div style="font-size: 1.3rem;" aria-hidden="true">✓</div>
            <strong style="color: var(--color-sumi); font-size: 0.84rem;">Sin alertas pendientes</strong>
            <span style="font-size: 0.76rem; line-height: 1.3;">No hay situaciones que requieran atención en este momento.</span>
          </div>
        `;
      } else {
        listAlertas.innerHTML = listaAlertas
          .map(
            (a) => `
          <div class="vet-alert-item" onclick="${a.id_mascota ? `verFichaPaciente(${a.id_mascota}, event)` : `cambiarSeccionVeterinario('${a.modulo || "seccion-citas"}', event)`}" title="Ir a ${escapeHTML(a.titulo)}">
            <div class="vet-alert-icon-box" aria-hidden="true">${a.icono}</div>
            <div class="vet-alert-content">
              <div class="vet-alert-top">
                <span class="vet-alert-title">${escapeHTML(a.titulo)}</span>
                <span class="badge ${a.badge_class || "badge-warning"}" style="font-size: 0.68rem; padding: 2px 6px;">${escapeHTML(a.badge || "Atención")}</span>
              </div>
              <p class="vet-alert-desc" style="margin: 0;">${escapeHTML(a.descripcion)}</p>
            </div>
          </div>
        `,
          )
          .join("");
      }
    }

    // 6. Sincronizar centro de notificaciones del veterinario
    fetchNotificacionesVeterinario(true);
  } catch (err) {
    console.error(
      "[PetLand][Vet] Excepción al cargar dashboard veterinario:",
      err,
    );
  }
}
window.cargarDashboardVeterinario = cargarDashboardVeterinario;

/**
 * Renderiza la sección «Pacientes recientes» en el inicio del Panel Veterinario.
 * Resuelve la fotografía real de cada mascota priorizando datos de la API o en memoria (VetData.pacientes / VetData.pacienteActual)
 * y manteniendo fallback al icono de especie cuando no existe foto o falla la carga.
 */
function renderizarPacientesRecientesDashboard(pacientes_recientes) {
  const listPacientes = document.getElementById(
    "dash-pacientes-recientes-list",
  );
  if (!listPacientes) return;

  const lista =
    pacientes_recientes ||
    (VetData.dashboard && VetData.dashboard.pacientes_recientes) ||
    [];

  if (!lista || lista.length === 0) {
    listPacientes.innerHTML = `
      <div class="empty-state-compact" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 18px 12px; text-align: center; color: var(--color-muted); background: var(--color-washi-light); border: 1px dashed var(--color-suna); border-radius: var(--radius-sm);">
        <strong style="color: var(--color-sumi); font-size: 0.82rem;">Sin pacientes recientes</strong>
        <span style="font-size: 0.74rem;">Aún no has registrado atenciones médicas completadas.</span>
      </div>
    `;
    return;
  }

  listPacientes.innerHTML = lista
    .map((p) => {
      // 1. Obtener fotografía desde el objeto p si ya viene provista
      let fotoPet =
        (p &&
          (p.foto_url ||
            p.foto_mascota ||
            p.foto ||
            p.imagen ||
            p.avatar ||
            p.url_foto ||
            p.ruta_foto)) ||
        "";

      // 2. Si no viene en p, resolver desde VetData.pacientes o VetData.pacienteActual en memoria
      if (!fotoPet && p.id_mascota) {
        const idM = Number(p.id_mascota);
        const petInPacientes = (VetData.pacientes || []).find(
          (pac) => Number(pac.id_mascota) === idM,
        );
        if (petInPacientes) {
          fotoPet = (
            petInPacientes.foto_url ||
            petInPacientes.foto_mascota ||
            petInPacientes.foto ||
            petInPacientes.imagen ||
            ""
          ).trim();
        } else if (
          VetData.pacienteActual &&
          Number(VetData.pacienteActual.id_mascota) === idM
        ) {
          fotoPet = (
            VetData.pacienteActual.foto_url ||
            VetData.pacienteActual.foto_mascota ||
            VetData.pacienteActual.foto ||
            VetData.pacienteActual.imagen ||
            ""
          ).trim();
        }
      }

      const petParaAvatar = fotoPet ? { ...p, foto_url: fotoPet } : p;
      const edadTxt =
        p.edad_anios !== null && p.edad_anios !== undefined
          ? `${escapeHTML(p.edad_anios)} años`
          : "Edad n/d";
      const razaTxt = p.raza || "Mestizo";
      const fechaTxt = p.ultima_atencion_formateada || "Reciente";

      return `
      <div class="vet-patient-card-mini" onclick="verFichaPaciente(${p.id_mascota}, event)" title="Abrir ficha clínica de ${escapeHTML(p.nombre_mascota)}">
        <div class="vet-patient-left">
          ${resolvePetAvatarHTML(petParaAvatar, p.especie, p.nombre_mascota, "vet-patient-avatar-mini")}
          <div class="vet-patient-info-mini">
            <span class="vet-patient-title-mini">${escapeHTML(p.nombre_mascota)}</span>
            <span class="vet-patient-meta-mini">${escapeHTML(p.especie)} · ${escapeHTML(razaTxt)} · ${escapeHTML(edadTxt)}</span>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-size: 0.72rem; color: var(--color-muted); white-space: nowrap;">${escapeHTML(fechaTxt)}</span>
          <span class="vet-patient-arrow">→</span>
        </div>
      </div>
    `;
    })
    .join("");
}
window.renderizarPacientesRecientesDashboard = renderizarPacientesRecientesDashboard;

// ── Centro de Notificaciones del Panel Veterinario (Etapa 1) ───────────────
let notificacionesVetCache = [];
const VET_READ_NOTIFS_KEY = "petland_vet_read_notifs";
const VET_HIDDEN_NOTIFS_KEY = "petland_vet_hidden_notifs";

function getVetReadNotifIds() {
  try {
    const raw =
      localStorage.getItem(VET_READ_NOTIFS_KEY) ||
      sessionStorage.getItem(VET_READ_NOTIFS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveVetReadNotifIds(ids) {
  try {
    const list = Array.isArray(ids) ? ids : Array.from(ids || []);
    localStorage.setItem(VET_READ_NOTIFS_KEY, JSON.stringify(list));
    sessionStorage.setItem(VET_READ_NOTIFS_KEY, JSON.stringify(list));
  } catch (e) {}
}

function getVetHiddenNotifIds() {
  try {
    const raw =
      localStorage.getItem(VET_HIDDEN_NOTIFS_KEY) ||
      sessionStorage.getItem(VET_HIDDEN_NOTIFS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveVetHiddenNotifIds(ids) {
  try {
    const list = Array.isArray(ids) ? ids : Array.from(ids || []);
    localStorage.setItem(VET_HIDDEN_NOTIFS_KEY, JSON.stringify(list));
    sessionStorage.setItem(VET_HIDDEN_NOTIFS_KEY, JSON.stringify(list));
  } catch (e) {}
}

function isVetNotifRead(item) {
  if (!item || !item.id) return false;
  const readIds = getVetReadNotifIds();
  return readIds.includes(item.id);
}

function isVetNotifHidden(item) {
  if (!item || !item.id) return false;
  const hiddenIds = getVetHiddenNotifIds();
  return hiddenIds.includes(item.id);
}

let vetKnownCitaIds = new Set();
let vetPollingInitialized = false;
let vetPollingTimer = null;

function startVetPolling() {
  if (vetPollingTimer) return;
  vetPollingTimer = setInterval(() => {
    fetchNotificacionesVeterinario(true);
  }, 12000);
}
window.startVetPolling = startVetPolling;

/**
 * Función independiente para consultar y actualizar notificaciones del veterinario.
 * Desacoplada de cargarDashboardVeterinario() para funcionar en cualquier sección.
 */
async function fetchNotificacionesVeterinario(force = false) {
  if (!force && notificacionesVetCache && notificacionesVetCache.length > 0) {
    renderVetTopbarNotifications();
    return;
  }

  const listEl = document.getElementById("vet-notif-list");
  if (
    listEl &&
    (!notificacionesVetCache || notificacionesVetCache.length === 0)
  ) {
    listEl.innerHTML = `
      <div class="vet-notif-state-box">
        <div class="vet-notif-spinner"></div>
        <span>Cargando notificaciones...</span>
      </div>
    `;
  }

  try {
    const res = await fetch("backend/vet/dashboard.php", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!res.ok) {
      console.warn(
        "[PetLand][Vet] Error HTTP al consultar notificaciones:",
        res.status,
      );
      renderVetTopbarNotifications();
      return;
    }

    const json = await res.json();
    if (!json || !json.success || !json.data) {
      renderVetTopbarNotifications();
      return;
    }

    const { alertas = [], agenda_hoy = [], proximas_citas_pendientes = [] } = json.data;
    const notifs = [];

    // 1. Alertas clínicas exclusivas del profesional autenticado
    if (Array.isArray(alertas)) {
      alertas.forEach((a, idx) => {
        const idKey = a.id_alerta
          ? `alerta_${a.id_alerta}`
          : `alerta_${a.modulo || "clinica"}_${idx}_${(a.titulo || "").toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
        notifs.push({
          id: idKey,
          tipo: "alerta",
          titulo: a.titulo || "Alerta médica",
          descripcion: a.descripcion || "",
          tiempo: "Hoy",
          icono: a.icono || "⚠️",
          seccion: a.modulo || "citas",
          badge: a.badge || "Atención",
          badge_class: a.badge_class || "badge-warning",
        });
      });
    }

    // 2. Unificar agenda_hoy y proximas_citas_pendientes por id_cita
    const citasMap = new Map();
    if (Array.isArray(agenda_hoy)) {
      agenda_hoy.forEach((c) => {
        if (c && c.id_cita) citasMap.set(String(c.id_cita), c);
      });
    }
    if (Array.isArray(proximas_citas_pendientes)) {
      proximas_citas_pendientes.forEach((c) => {
        if (c && c.id_cita && !citasMap.has(String(c.id_cita))) {
          citasMap.set(String(c.id_cita), c);
        }
      });
    }

    const todasCitas = Array.from(citasMap.values());
    const citasPendientes = todasCitas.filter(
      (c) =>
        c.estado === "Pendiente" ||
        c.estado === "Confirmada" ||
        c.estado === "Reprogramada" ||
        c.estado === "En atención",
    );

    // Mantenimiento de baseline vetKnownCitaIds
    if (!vetPollingInitialized) {
      citasPendientes.forEach((c) => {
        if (c && c.id_cita) vetKnownCitaIds.add(String(c.id_cita));
      });
      vetPollingInitialized = true;
    } else {
      citasPendientes.forEach((c) => {
        const cId = String(c.id_cita);
        if (cId && !vetKnownCitaIds.has(cId)) {
          vetKnownCitaIds.add(cId);
        }
      });
    }

    citasPendientes.slice(0, 10).forEach((c) => {
      const idKey = `cita_${c.id_cita}`;
      const fechaStr = c.fecha_formateada || c.fecha_cita || "";
      const horaStr = c.hora_formateada || (c.hora_cita ? String(c.hora_cita).substring(0, 5) : "");
      const tiempoStr = fechaStr ? `${fechaStr} · ${horaStr}` : horaStr;

      notifs.push({
        id: idKey,
        tipo: "cita",
        titulo: "Cita pendiente",
        descripcion: `${c.nombre_mascota || "Paciente"} · ${c.nombre_servicio || "Consulta"}`,
        tiempo: tiempoStr,
        icono: "📅",
        seccion: "citas",
        id_mascota: c.id_mascota,
        id_cita: c.id_cita,
      });
    });

    notificacionesVetCache = notifs;
    renderVetTopbarNotifications();
  } catch (err) {
    console.warn("[PetLand][Vet] Excepción al obtener notificaciones:", err);
    renderVetTopbarNotifications();
  }
}
window.fetchNotificacionesVeterinario = fetchNotificacionesVeterinario;

function renderVetTopbarNotifications() {
  const badgeEl = document.getElementById("topbar-notif-count");
  const listEl = document.getElementById("vet-notif-list");
  const headerCountEl = document.getElementById("vet-notif-header-count");
  if (!listEl) return;

  const readIds = getVetReadNotifIds();
  const hiddenIds = getVetHiddenNotifIds();

  // Filtrar notificaciones que NO hayan sido ocultadas por el veterinario
  const notificacionesVisibles = (notificacionesVetCache || []).filter(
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
      badgeEl.style.display = "none";
      badgeEl.textContent = "0";
    }
  }

  if (headerCountEl) {
    if (unreadCount > 0) {
      headerCountEl.textContent =
        unreadCount === 1 ? "1 nueva" : `${unreadCount} nuevas`;
      headerCountEl.className = "vet-notif-badge-pill unread";
    } else {
      headerCountEl.textContent = visibleCount > 0 ? "Al día" : "Sin avisos";
      headerCountEl.className = "vet-notif-badge-pill";
    }
  }

  if (visibleCount === 0) {
    listEl.innerHTML = `
      <div class="vet-notif-state-box">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-koke);">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
          <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        <strong style="color: var(--color-sumi); font-size: 0.88rem;">Sin notificaciones pendientes</strong>
        <span style="font-size: 0.78rem; color: var(--color-muted);">Tu agenda y alertas clínicas están al día.</span>
      </div>
    `;
    return;
  }

  listEl.innerHTML = notificacionesVisibles
    .map((n) => {
      const isUnread = !readIds.includes(n.id);
      return `
        <div class="vet-notif-item ${isUnread ? "unread" : ""}" onclick="handleVetNotifClick('${n.seccion || "citas"}', '${n.id}', ${n.id_mascota || 0})">
          <div class="vet-notif-icon-box" aria-hidden="true">${n.icono || "🔔"}</div>
          <div class="vet-notif-content">
            <div class="vet-notif-title-row">
              <span class="vet-notif-item-title">${escapeHTML(n.titulo)}</span>
              <span class="vet-notif-time">${escapeHTML(n.tiempo || "")}</span>
            </div>
            <span class="vet-notif-desc">${escapeHTML(n.descripcion)}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function toggleNotificacionesVeterinario(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (event && event.stopPropagation) event.stopPropagation();

  const popover = document.getElementById("vet-notif-popover");
  const btn = document.getElementById("topbar-btn-notif");
  if (!popover) return;

  const isOpen =
    popover.classList.contains("active") || popover.classList.contains("open");
  if (isOpen) {
    popover.classList.remove("active", "open");
    if (btn) {
      btn.classList.remove("active");
      btn.setAttribute("aria-expanded", "false");
    }
  } else {
    popover.classList.add("active", "open");
    if (btn) {
      btn.classList.add("active");
      btn.setAttribute("aria-expanded", "true");
    }
    if (!notificacionesVetCache || notificacionesVetCache.length === 0) {
      fetchNotificacionesVeterinario(true);
    } else {
      renderVetTopbarNotifications();
    }
  }
}

function cerrarNotificacionesVeterinario() {
  const popover = document.getElementById("vet-notif-popover");
  const btn = document.getElementById("topbar-btn-notif");
  if (popover) {
    popover.classList.remove("active", "open");
  }
  if (btn) {
    btn.classList.remove("active");
    btn.setAttribute("aria-expanded", "false");
  }
}

function marcarNotificacionesLeidasVeterinario(event) {
  if (event && event.preventDefault) event.preventDefault();
  const readIds = getVetReadNotifIds();
  const hiddenIds = getVetHiddenNotifIds();

  (notificacionesVetCache || []).forEach((n) => {
    if (!hiddenIds.includes(n.id) && !readIds.includes(n.id)) {
      readIds.push(n.id);
    }
  });

  saveVetReadNotifIds(readIds);
  renderVetTopbarNotifications();
}

/**
 * Modal de confirmación para ocultar notificaciones leídas
 */
function confirmarLimpiarLeidasVeterinario(event) {
  if (event && event.preventDefault) event.preventDefault();
  cerrarNotificacionesVeterinario();

  const readIds = getVetReadNotifIds();
  const hiddenIds = getVetHiddenNotifIds();
  const leidasVisibles = (notificacionesVetCache || []).filter(
    (n) => readIds.includes(n.id) && !hiddenIds.includes(n.id),
  );

  if (leidasVisibles.length === 0) {
    showVetToast(
      "No hay notificaciones leídas pendientes de ocultar en esta bandeja.",
      "info"
    );
    return;
  }

  const confirmBody = `
    <div style="padding: 12px 6px; text-align: center;">
      <div style="font-size: 2.2rem; margin-bottom: 12px;" aria-hidden="true">🧹</div>
      <h4 style="margin: 0 0 8px 0; color: var(--color-sumi); font-size: 1.05rem; font-weight: 700;">
        ¿Deseas ocultar las notificaciones ya leídas de esta bandeja?
      </h4>
      <p style="margin: 0 0 16px 0; color: var(--color-muted); font-size: 0.86rem; line-height: 1.5;">
        Esta acción ocultará visualmente las notificaciones leídas y no modificará ningún registro de la base de datos.
      </p>
    </div>
  `;

  const confirmFooter = `
    <div style="display:flex;justify-content:center;align-items:center;gap:10px;width:100%;flex-wrap:wrap">
      <button type="button" class="btn btn-outline btn-sm" onclick="cerrarModal()">
        Cancelar
      </button>
      <button type="button" class="btn btn-primary btn-sm" onclick="cerrarModal(); ejecutarLimpiarLeidasVeterinario();">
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
    "NOTIFICACIONES ／ PET LAND",
  );
}

/**
 * Ejecuta la ocultación persistente en localStorage de las notificaciones leídas
 */
function ejecutarLimpiarLeidasVeterinario() {
  const readIds = getVetReadNotifIds();
  const hiddenIds = getVetHiddenNotifIds();

  (notificacionesVetCache || []).forEach((n) => {
    if (readIds.includes(n.id) && !hiddenIds.includes(n.id)) {
      hiddenIds.push(n.id);
    }
  });

  saveVetHiddenNotifIds(hiddenIds);
  renderVetTopbarNotifications();
}

function handleVetNotifClick(seccionDestino, notifId, idMascota = 0) {
  const readIds = getVetReadNotifIds();
  if (!readIds.includes(notifId)) {
    readIds.push(notifId);
    saveVetReadNotifIds(readIds);
  }
  cerrarNotificacionesVeterinario();
  renderVetTopbarNotifications();

  if (idMascota) {
    verFichaPaciente(idMascota);
  } else if (seccionDestino) {
    cambiarSeccionVeterinario(seccionDestino);
  }
}

// ── Modal de Consulta / Agenda Rápida ─────────────────────────────────────
function abrirModalAgendaRapidaVet(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();

  const agenda =
    VetData.dashboard && VetData.dashboard.agenda_hoy
      ? VetData.dashboard.agenda_hoy
      : [];

  let contentHtml = "";
  if (agenda.length === 0) {
    contentHtml = `
      <div style="text-align: center; padding: 28px 16px; color: var(--color-muted);">
        <div style="font-size: 2rem; margin-bottom: 8px;">📅</div>
        <strong style="color: var(--color-sumi); font-size: 0.95rem; display: block; margin-bottom: 4px;">Sin citas programadas para hoy</strong>
        <p style="font-size: 0.82rem; margin: 0 0 16px 0;">No tienes pacientes en agenda para el día de hoy.</p>
        <button type="button" class="btn btn-outline btn-sm" onclick="cerrarModal(); cambiarSeccionVeterinario('citas');">Ir a Agenda Completa →</button>
      </div>
    `;
  } else {
    contentHtml = `
      <div style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">
        <span style="font-size: 0.82rem; color: var(--color-muted);">Citas asignadas para hoy (${agenda.length})</span>
        <button type="button" class="btn btn-outline btn-sm" style="font-size: 0.76rem; padding: 4px 10px;" onclick="cerrarModal(); cambiarSeccionVeterinario('citas');">Ver agenda completa →</button>
      </div>
      <div class="vet-quick-agenda-list" style="max-height: 380px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px;">
        ${agenda
          .map((c) => {
            const especieIcon = getPetSpeciesIcon(c.especie);
            const horaFmt = formatHoraVet(c.hora_cita);
            const badge = getBadgeEstadoVet(c.estado);
            return `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px; background: var(--color-washi-light); border: 1px solid var(--color-suna-light); border-radius: var(--radius-sm);">
              <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                <div style="width: 36px; height: 36px; min-width: 36px; border-radius: 50%; overflow: hidden; background: var(--color-shiro); border: 1px solid var(--color-suna); display: flex; align-items: center; justify-content: center; color: var(--color-sumi);">
                  ${resolvePetAvatarHTML(c, c.especie, c.nombre_mascota, "agenda-quick-avatar")}
                </div>
                <div style="min-width: 0;">
                  <strong style="display: block; font-size: 0.88rem; color: var(--color-sumi); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHTML(c.nombre_mascota)} <span style="font-size: 0.75rem; font-weight: 500; color: var(--color-muted);">(${escapeHTML(c.especie)})</span></strong>
                  <span style="font-size: 0.78rem; color: var(--color-muted);">${escapeHTML(c.tutor_completo || "Tutor")} · ${escapeHTML(c.nombre_servicio || "Consulta")}</span>
                </div>
              </div>
              <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                <span style="font-weight: 700; font-size: 0.84rem; color: var(--color-vermilion);">${horaFmt} hrs</span>
                ${badge}
                <button type="button" class="btn btn-primary btn-sm" style="font-size: 0.74rem; padding: 4px 8px;" onclick="cerrarModal(); abrirModalCita(${c.id_cita});">Detalle</button>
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
    <button type="button" class="btn btn-primary" onclick="cerrarModal(); cambiarSeccionVeterinario('citas');">Ir a Gestión de Citas</button>
  `;

  abrirModal(
    "Agenda Rápida del Día",
    contentHtml,
    footerHtml,
    true,
    "CONSULTA MÉDICA ／ PET LAND",
  );
}

async function abrirModalNuevaCita(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }

  let mascotas = [];
  let servicios = [];
  try {
    const res = await fetch("backend/vet/citas.php?action=options");
    const json = await res.json();
    if (json && json.success && json.data) {
      mascotas = json.data.mascotas || [];
      servicios = json.data.servicios || [];
    }
  } catch (err) {
    console.error("[PetLand] Error al obtener opciones de agendamiento:", err);
  }

  const optionsMascotas =
    mascotas.length > 0
      ? mascotas
          .map((m) => {
            const detEspecie = m.especie
              ? `${escapeHTML(m.especie)}${m.raza ? " - " + escapeHTML(m.raza) : ""}`
              : "";
            const detTutor = m.nombre_tutor
              ? ` — Tutor: ${escapeHTML(m.nombre_tutor)}`
              : "";
            return `<option value="${m.id_mascota}">${escapeHTML(m.nombre_mascota)} ${detEspecie ? "(" + detEspecie + ")" : ""}${detTutor}</option>`;
          })
          .join("")
      : '<option value="">Sin pacientes disponibles</option>';

  const optionsServicios =
    servicios.length > 0
      ? servicios
          .map((s) => {
            const precioFmt = new Intl.NumberFormat("es-CL", {
              style: "currency",
              currency: "CLP",
            }).format(s.precio || 0);
            return `<option value="${s.id_servicio}">${escapeHTML(s.nombre_servicio)} (${precioFmt} — ${s.duracion_minutos || 30} min)</option>`;
          })
          .join("")
      : '<option value="">Sin servicios disponibles</option>';

  const todayStr = new Date().toISOString().split("T")[0];
  const now = new Date();
  let defaultHour = String(now.getHours() + 1).padStart(2, "0");
  if (Number(defaultHour) > 20 || Number(defaultHour) < 8) defaultHour = "09";
  const defaultTimeStr = `${defaultHour}:00`;

  const bodyHtml = `
    <form id="form-nueva-cita-vet" onsubmit="guardarNuevaCitaVet(event)" class="vet-clinical-form">
      <div class="vet-form-card" style="background: var(--color-washi-light, #faf8f5); border: 1px solid var(--color-suna-light, #e8dfd5); border-radius: var(--radius-sm, 8px); padding: 18px 20px; margin-bottom: 16px;">
        <div class="form-group full-width" style="margin-bottom: 16px;">
          <label for="form-nueva-cita-mascota" style="display: flex; align-items: center; justify-content: space-between; font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px;">
            <span>PACIENTE / MASCOTA <span style="color: var(--color-vermilion, #c63c32);">*</span></span>
            <span style="font-size: 0.7rem; font-weight: normal; color: var(--color-muted, #7a7267);">Seleccione del catálogo activo</span>
          </label>
          <select id="form-nueva-cita-mascota" class="form-control" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
            <option value="">-- Seleccionar paciente / mascota --</option>
            ${optionsMascotas}
          </select>
        </div>

        <div class="form-group full-width" style="margin-bottom: 0;">
          <label for="form-nueva-cita-servicio" style="display: flex; align-items: center; justify-content: space-between; font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px;">
            <span>SERVICIO VETERINARIO <span style="color: var(--color-vermilion, #c63c32);">*</span></span>
            <span style="font-size: 0.7rem; font-weight: normal; color: var(--color-muted, #7a7267);">Prestación médica a realizar</span>
          </label>
          <select id="form-nueva-cita-servicio" class="form-control" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
            <option value="">-- Seleccionar servicio --</option>
            ${optionsServicios}
          </select>
        </div>
      </div>

      <div class="vet-form-card" style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd5); border-radius: var(--radius-sm, 8px); padding: 18px 20px; margin-bottom: 16px;">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 16px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label for="form-nueva-cita-fecha" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
              FECHA <span style="color: var(--color-vermilion, #c63c32);">*</span>
            </label>
            <input type="date" id="form-nueva-cita-fecha" class="form-control" value="${todayStr}" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label for="form-nueva-cita-hora" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
              HORA <span style="color: var(--color-vermilion, #c63c32);">*</span>
            </label>
            <input type="time" id="form-nueva-cita-hora" class="form-control" value="${defaultTimeStr}" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
          </div>
        </div>

        <div class="form-group full-width" style="margin-bottom: 0;">
          <label for="form-nueva-cita-motivo" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
            MOTIVO DE LA ATENCIÓN <span style="color: var(--color-vermilion, #c63c32);">*</span>
          </label>
          <input type="text" id="form-nueva-cita-motivo" class="form-control" placeholder="Ej: Control sano, vacunación anual, evaluación clínica" style="width: 100%; font-size: 0.88rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825);" required>
        </div>
      </div>

      <div class="vet-form-card" style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd5); border-radius: var(--radius-sm, 8px); padding: 16px 20px;">
        <div class="form-group full-width" style="margin-bottom: 0;">
          <label for="form-nueva-cita-obs" style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-sumi, #2c2825); margin-bottom: 6px; display: block;">
            OBSERVACIONES
          </label>
          <textarea id="form-nueva-cita-obs" class="form-control" rows="2" placeholder="Observaciones preliminares u orientación para la atención (opcional)" style="width: 100%; font-size: 0.86rem; padding: 9px 12px; background: #ffffff; border: 1px solid var(--color-suna, #d8cdbb); border-radius: 6px; color: var(--color-sumi, #2c2825); resize: vertical;"></textarea>
        </div>
      </div>

      <div id="form-nueva-cita-error" class="alert alert-danger" style="display: none; margin-top: 14px; padding: 10px 14px; font-size: 0.84rem; border-radius: 6px; background: #fdf2f2; color: #9b1c1c; border: 1px solid #f8b4b4;"></div>
    </form>
  `;

  const footerHtml = `
    <div style="display: flex; align-items: center; justify-content: flex-end; gap: 10px; width: 100%;">
      <button type="button" class="btn btn-outline" style="padding: 8px 18px; font-size: 0.82rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;" onclick="cerrarModal()">CANCELAR</button>
      <button type="button" class="btn btn-primary" id="btn-guardar-cita-vet" style="padding: 8px 22px; font-size: 0.82rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; background-color: var(--color-vermilion, #c63c32); border-color: var(--color-vermilion, #c63c32);" onclick="guardarNuevaCitaVet(event)">GUARDAR CITA</button>
    </div>
  `;

  abrirModal(
    "Nueva Cita Médica",
    bodyHtml,
    footerHtml,
    false,
    "AGENDA MÉDICA ／ PET LAND",
  );

  if (typeof initPetLandDatePicker === "function") {
    initPetLandDatePicker("form-nueva-cita-fecha", { minDate: todayStr });
  }
}

async function guardarNuevaCitaVet(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }

  const elError = document.getElementById("form-nueva-cita-error");
  const btnSave = document.getElementById("btn-guardar-cita-vet");

  const hideError = () => {
    if (elError) {
      elError.style.display = "none";
      elError.textContent = "";
    }
  };

  const showError = (msg) => {
    if (elError) {
      elError.style.display = "block";
      elError.textContent = msg;
    }
  };

  hideError();

  const idMascota = (
    document.getElementById("form-nueva-cita-mascota")?.value || ""
  ).trim();
  const idServicio = (
    document.getElementById("form-nueva-cita-servicio")?.value || ""
  ).trim();
  const fechaCita = (
    document.getElementById("form-nueva-cita-fecha")?.value || ""
  ).trim();
  const horaCita = (
    document.getElementById("form-nueva-cita-hora")?.value || ""
  ).trim();
  const motivo = (
    document.getElementById("form-nueva-cita-motivo")?.value || ""
  ).trim();
  const observaciones = (
    document.getElementById("form-nueva-cita-obs")?.value || ""
  ).trim();

  if (!idMascota) {
    showError("Por favor, seleccione un paciente / mascota.");
    return;
  }
  if (!idServicio) {
    showError("Por favor, seleccione un servicio veterinario.");
    return;
  }
  if (!fechaCita) {
    showError("Por favor, ingrese la fecha de la cita.");
    return;
  }
  if (!horaCita) {
    showError("Por favor, ingrese la hora de la cita.");
    return;
  }
  if (!motivo) {
    showError("Por favor, ingrese el motivo de la atención.");
    return;
  }

  if (btnSave) {
    btnSave.disabled = true;
    btnSave.textContent = "Guardando...";
  }

  try {
    const res = await fetch("backend/vet/citas.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id_mascota: Number(idMascota),
        id_servicio: Number(idServicio),
        fecha_cita: fechaCita,
        hora_cita: horaCita,
        motivo: motivo,
        observaciones: observaciones,
      }),
    });

    const json = await res.json();

    if (!res.ok || !json.success) {
      if (btnSave) {
        btnSave.disabled = false;
        btnSave.textContent = "GUARDAR CITA";
      }
      showError(json.message || "Error al registrar la cita médica.");
      return;
    }

    cerrarModal();

    if (typeof cargarCitasVeterinario === "function") {
      await cargarCitasVeterinario();
    }
    if (typeof cargarDashboardVeterinario === "function") {
      await cargarDashboardVeterinario();
    }
  } catch (err) {
    if (btnSave) {
      btnSave.disabled = false;
      btnSave.textContent = "GUARDAR CITA";
    }
    showError("Error de conexión al guardar la cita. Intente nuevamente.");
    console.error("[PetLand] Excepción al guardar nueva cita:", err);
  }
}

window.toggleNotificacionesVeterinario = toggleNotificacionesVeterinario;
window.cerrarNotificacionesVeterinario = cerrarNotificacionesVeterinario;
window.marcarNotificacionesLeidasVeterinario =
  marcarNotificacionesLeidasVeterinario;
window.confirmarLimpiarLeidasVeterinario = confirmarLimpiarLeidasVeterinario;
window.ejecutarLimpiarLeidasVeterinario = ejecutarLimpiarLeidasVeterinario;
window.handleVetNotifClick = handleVetNotifClick;
window.renderVetTopbarNotifications = renderVetTopbarNotifications;
window.fetchNotificacionesVeterinario = fetchNotificacionesVeterinario;
window.abrirModalAgendaRapidaVet = abrirModalAgendaRapidaVet;
window.abrirModalNuevaCita = abrirModalNuevaCita;
window.guardarNuevaCitaVet = guardarNuevaCitaVet;

/**
 * Cambia la pestaña activa dentro de la Ficha Clínica.
 */
function switchFichaSubTab(tabName, btnEl) {
  const container = document.getElementById("ficha-detail-content");
  if (!container) return;

  const buttons = container.querySelectorAll(".vet-tab-btn");
  buttons.forEach((b) => b.classList.remove("active"));

  const panes = container.querySelectorAll(".vet-subtab-pane");
  panes.forEach((p) => p.classList.remove("active"));

  if (btnEl) {
    btnEl.classList.add("active");
  } else {
    const defaultBtn = container.querySelector(
      `.vet-tab-btn[data-tab="${tabName}"]`,
    );
    if (defaultBtn) defaultBtn.classList.add("active");
  }

  const targetPane = document.getElementById(`subtab-${tabName}`);
  if (targetPane) targetPane.classList.add("active");
}

/**
 * Muestra el modal interactivo de edición de información del tutor.
 */
function abrirModalEdicionTutor(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();

  const paciente = VetData.pacienteActual || {};

  const elTutor = document.getElementById("ficha-paciente-tutor-grid");
  const elTel = document.getElementById("ficha-paciente-tel-grid");
  const elEmail = document.getElementById("ficha-paciente-email-grid");
  const elUbi = document.getElementById("ficha-paciente-ubicacion-grid");

  const valNombre = (
    paciente.tutor_completo ||
    paciente.nombre_tutor ||
    (elTutor ? elTutor.textContent : "") ||
    ""
  )
    .replace(/^—$/, "")
    .trim();
  const valRut = (paciente.rut_tutor || paciente.rut || "").trim();
  const valTel = (
    paciente.telefono_tutor ||
    (elTel ? elTel.textContent : "") ||
    ""
  )
    .replace(/^Sin teléfono$|^—$/i, "")
    .trim();
  const valEmail = (
    paciente.email_tutor ||
    (elEmail ? elEmail.textContent : "") ||
    ""
  )
    .replace(/^Sin correo$|^—$/i, "")
    .trim();
  const valDireccion = (
    paciente.direccion_tutor ||
    (elUbi ? elUbi.textContent : "") ||
    ""
  )
    .replace(/^—$/, "")
    .trim();

  const bodyHtml = `
    <div class="edit-tutor-container">
      <p class="edit-tutor-description">
        Actualiza los datos de contacto del tutor.
      </p>

      <form id="form-editar-tutor" onsubmit="guardarEdicionTutor(event)">
        <div class="edit-tutor-grid">
          <div class="edit-tutor-field">
            <label for="edit-tutor-nombre" class="edit-tutor-label">Nombre completo</label>
            <input type="text" id="edit-tutor-nombre" class="edit-tutor-input" value="${escapeHTML(valNombre)}" required placeholder="Ej. Camila Valenzuela" />
          </div>

          <div class="edit-tutor-field">
            <label for="edit-tutor-rut" class="edit-tutor-label">RUT</label>
            <input type="text" id="edit-tutor-rut" class="edit-tutor-input" value="${escapeHTML(valRut)}" placeholder="Ej. 12.345.678-9" />
          </div>

          <div class="edit-tutor-field">
            <label for="edit-tutor-telefono" class="edit-tutor-label">Teléfono</label>
            <input type="tel" id="edit-tutor-telefono" class="edit-tutor-input" value="${escapeHTML(valTel)}" placeholder="Ej. +56 9 1234 5678" />
          </div>

          <div class="edit-tutor-field">
            <label for="edit-tutor-email" class="edit-tutor-label">Email</label>
            <input type="email" id="edit-tutor-email" class="edit-tutor-input" value="${escapeHTML(valEmail)}" placeholder="Ej. tutor@ejemplo.com" />
          </div>

          <div class="edit-tutor-field full-width">
            <label for="edit-tutor-direccion" class="edit-tutor-label">Dirección / Comuna</label>
            <input type="text" id="edit-tutor-direccion" class="edit-tutor-input" value="${escapeHTML(valDireccion)}" placeholder="Ej. Av. Providencia 1234, Providencia" />
          </div>
        </div>
        <div id="edit-tutor-error" class="edit-tutor-error-msg" style="display:none; color:var(--brand-red, #C63C32); font-size:0.85rem; margin-top:10px;"></div>
      </form>
    </div>
  `.trim();

  const footerHtml = `
    <div class="edit-tutor-actions-footer" style="width:100%;">
      <button type="button" class="btn-edit-tutor-cancel" onclick="cerrarModal()">Cancelar</button>
      <button type="button" class="btn-edit-tutor-save" onclick="guardarEdicionTutor(event)">Guardar cambios</button>
    </div>
  `.trim();

  abrirModal(
    "Editar información",
    bodyHtml,
    footerHtml,
    false,
    "INFORMACIÓN DEL TUTOR ／ PET LAND",
  );
}

/**
 * Guarda los cambios realizados en el formulario del tutor en la Ficha Clínica.
 */
function guardarEdicionTutor(event) {
  if (event && typeof event.preventDefault === "function")
    event.preventDefault();

  const inputNombre = document.getElementById("edit-tutor-nombre");
  const inputRut = document.getElementById("edit-tutor-rut");
  const inputTel = document.getElementById("edit-tutor-telefono");
  const inputEmail = document.getElementById("edit-tutor-email");
  const inputDir = document.getElementById("edit-tutor-direccion");
  const errEl = document.getElementById("edit-tutor-error");

  const nombre = inputNombre ? inputNombre.value.trim() : "";
  const rut = inputRut ? inputRut.value.trim() : "";
  const telefono = inputTel ? inputTel.value.trim() : "";
  const email = inputEmail ? inputEmail.value.trim() : "";
  const direccion = inputDir ? inputDir.value.trim() : "";

  if (!nombre) {
    if (errEl) {
      errEl.textContent = "El nombre del tutor es obligatorio.";
      errEl.style.display = "block";
    }
    return;
  }
  if (errEl) errEl.style.display = "none";

  // Actualizar la vista en la Ficha Clínica
  const elTutorHead = document.getElementById("ficha-paciente-tutor-head");
  if (elTutorHead) elTutorHead.textContent = nombre || "—";

  const elTutorGrid = document.getElementById("ficha-paciente-tutor-grid");
  if (elTutorGrid) elTutorGrid.textContent = nombre || "—";

  const elTelGrid = document.getElementById("ficha-paciente-tel-grid");
  if (elTelGrid) elTelGrid.textContent = telefono || "Sin teléfono";

  const elEmailGrid = document.getElementById("ficha-paciente-email-grid");
  if (elEmailGrid) elEmailGrid.textContent = email || "Sin correo";

  const elUbiGrid = document.getElementById("ficha-paciente-ubicacion-grid");
  if (elUbiGrid) elUbiGrid.textContent = direccion || "—";

  // Actualizar en el estado global
  if (VetData.pacienteActual) {
    VetData.pacienteActual.tutor_completo = nombre;
    VetData.pacienteActual.rut_tutor = rut;
    VetData.pacienteActual.telefono_tutor = telefono;
    VetData.pacienteActual.email_tutor = email;
    VetData.pacienteActual.direccion_tutor = direccion;
  }

  cerrarModal();

  if (typeof Swal !== "undefined") {
    Swal.fire({
      icon: "success",
      title: "Información actualizada",
      text: "Los datos de contacto del tutor se han actualizado correctamente en la ficha.",
      confirmButtonColor: "#C63C32",
      timer: 2000,
      timerProgressBar: true,
    });
  }
}

/**
 * Muestra el detalle completo de una atención clínica del historial.
 */
function verDetalleFichaClinicaCompleta(idFicha, event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }

  // 1. Buscar la atención en el estado global VetData.fichasActuales
  let f = (VetData.fichasActuales || []).find(
    (item) =>
      Number(item.id_ficha || item.id_atencion || item.id) === Number(idFicha),
  );

  // Fallback: si solo hay 1 elemento en fichasActuales y se pasó 0 o id no coincide
  if (
    !f &&
    (VetData.fichasActuales || []).length === 1 &&
    (!idFicha || Number(idFicha) === 0)
  ) {
    f = VetData.fichasActuales[0];
  }

  if (!f) {
    showVetToast("No fue posible cargar el detalle de esta atención clínica.", "error");
    return;
  }

  const paciente = VetData.pacienteActual || {};
  const petName = paciente.nombre || f.nombre_mascota || "Paciente";
  const especie = paciente.especie || f.especie || "Mascota";
  const raza = paciente.raza || f.raza || "Mestizo";
  const tutor = paciente.tutor_completo || f.tutor_completo || "No registrado";

  const fechaFmt = f.fecha_atencion
    ? `${formatFechaVet(f.fecha_atencion.substring(0, 10))} ${f.fecha_atencion.substring(11, 16)} hrs`
    : "No registrada";

  const motivoTxt = f.motivo_consulta
    ? f.motivo_consulta.trim()
    : "No registrado";
  const anamnesisTxt = f.anamnesis ? f.anamnesis.trim() : "No registrado";
  const tempTxt = f.temperatura ? `${f.temperatura} °C` : "No registrada";
  const pesoTxt = f.peso_actual ? `${f.peso_actual} kg` : "No registrado";
  const fcTxt = f.frecuencia_cardiaca
    ? `${f.frecuencia_cardiaca} lpm`
    : "No registrada";
  const diagTxt = f.diagnostico ? f.diagnostico.trim() : "No registrado";
  const obsTxt = f.observaciones ? f.observaciones.trim() : "No registrado";
  const tratTxt = f.tratamiento ? f.tratamiento.trim() : "No registrado";
  const profNombre = f.nombre_profesional
    ? f.nombre_profesional.trim()
    : "No registrado";
  const profEspecialidad = f.especialidad_profesional
    ? f.especialidad_profesional.trim()
    : "Médico Veterinario";

  const bodyHtml = `
    <div class="vet-clinical-modal">
      <!-- 1. Tarjeta Destacada del Paciente -->
      <div class="vet-patient-card" style="margin-bottom:16px;">
        <div class="vet-patient-main">
          <span class="vet-patient-kicker">FICHA DE ATENCIÓN CLÍNICA</span>
          <h3 class="vet-patient-name" style="margin:4px 0;">${escapeHTML(petName)}</h3>
          <div class="vet-patient-tags" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
            <span class="vet-patient-pill" style="font-size:0.78rem;background:rgba(0,0,0,0.04);padding:3px 10px;border-radius:12px;">🐾 ${escapeHTML(especie)}</span>
            <span class="vet-patient-pill" style="font-size:0.78rem;background:rgba(0,0,0,0.04);padding:3px 10px;border-radius:12px;">${escapeHTML(raza)}</span>
            <span class="vet-patient-pill" style="font-size:0.78rem;background:rgba(0,0,0,0.04);padding:3px 10px;border-radius:12px;">👤 Tutor: ${escapeHTML(tutor)}</span>
          </div>
        </div>
        <div class="vet-patient-status-box" style="text-align:right;">
          <span class="vet-patient-service-highlight" style="font-size:0.85rem;font-weight:700;color:var(--color-sumi);display:block;">${escapeHTML(f.nombre_servicio || "Consulta Médica")}</span>
          <div class="vet-patient-status-row" style="margin-top:4px;">
            <span class="vet-patient-folio" style="font-size:0.8rem;color:var(--color-muted);margin-right:8px;">#00${f.id_ficha || 0}</span>
            <span class="badge badge-confirmed" style="font-size:0.75rem;padding:3px 10px;">${escapeHTML(fechaFmt)}</span>
          </div>
        </div>
      </div>

      <!-- 2. Motivo de Consulta -->
      <div class="vet-clinical-section" style="margin-bottom:14px;background:var(--color-shiro,#fff);border:1px solid var(--color-suna,#e6ded0);border-radius:8px;padding:14px;">
        <div style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--color-muted);font-weight:700;margin-bottom:6px;">📋 MOTIVO DE CONSULTA</div>
        <div style="font-size:0.92rem;color:var(--color-sumi);line-height:1.5;font-weight:600;">
          ${escapeHTML(motivoTxt)}
        </div>
      </div>

      <!-- 3. Anamnesis / Historia Clínica -->
      <div class="vet-clinical-section" style="margin-bottom:14px;background:var(--color-shiro,#fff);border:1px solid var(--color-suna,#e6ded0);border-radius:8px;padding:14px;">
        <div style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--color-muted);font-weight:700;margin-bottom:6px;">📖 ANAMNESIS / HISTORIA CLÍNICA</div>
        <div style="font-size:0.88rem;color:var(--color-sumi);line-height:1.6;white-space:pre-wrap;">
          ${escapeHTML(anamnesisTxt)}
        </div>
      </div>

      <!-- 4. Signos Vitales -->
      <div class="vet-clinical-section" style="margin-bottom:14px;background:var(--color-shiro,#fff);border:1px solid var(--color-suna,#e6ded0);border-radius:8px;padding:14px;">
        <div style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--color-muted);font-weight:700;margin-bottom:10px;">🩺 SIGNOS VITALES</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:12px;">
          <div style="background:var(--color-sand-light, #fbf9f4);padding:10px 12px;border-radius:8px;border:1px solid var(--color-suna-light, #e8e0d4);">
            <span style="font-size:0.7rem;text-transform:uppercase;color:var(--color-muted);font-weight:600;display:block;">Temperatura</span>
            <strong style="font-size:0.92rem;color:var(--color-sumi);">${escapeHTML(tempTxt)}</strong>
          </div>
          <div style="background:var(--color-sand-light, #fbf9f4);padding:10px 12px;border-radius:8px;border:1px solid var(--color-suna-light, #e8e0d4);">
            <span style="font-size:0.7rem;text-transform:uppercase;color:var(--color-muted);font-weight:600;display:block;">Peso Actual</span>
            <strong style="font-size:0.92rem;color:var(--color-sumi);">${escapeHTML(pesoTxt)}</strong>
          </div>
          <div style="background:var(--color-sand-light, #fbf9f4);padding:10px 12px;border-radius:8px;border:1px solid var(--color-suna-light, #e8e0d4);">
            <span style="font-size:0.7rem;text-transform:uppercase;color:var(--color-muted);font-weight:600;display:block;">Freq. Cardíaca</span>
            <strong style="font-size:0.92rem;color:var(--color-sumi);">${escapeHTML(fcTxt)}</strong>
          </div>
        </div>
      </div>

      <!-- 5. Evaluación Clínica & Diagnóstico -->
      <div class="vet-clinical-section" style="margin-bottom:14px;background:var(--color-shiro,#fff);border:1px solid var(--color-suna,#e6ded0);border-radius:8px;padding:14px;">
        <div style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--color-muted);font-weight:700;margin-bottom:8px;">🔬 EVALUACIÓN CLÍNICA</div>
        <div style="margin-bottom:10px;">
          <strong style="font-size:0.74rem;text-transform:uppercase;color:var(--color-muted);display:block;margin-bottom:2px;">Diagnóstico:</strong>
          <div style="font-size:0.92rem;font-weight:700;color:var(--color-sumi);line-height:1.5;">
            ${escapeHTML(diagTxt)}
          </div>
        </div>
        <div>
          <strong style="font-size:0.74rem;text-transform:uppercase;color:var(--color-muted);display:block;margin-bottom:2px;">Observaciones:</strong>
          <div style="font-size:0.88rem;color:var(--color-sumi);line-height:1.5;">
            ${escapeHTML(obsTxt)}
          </div>
        </div>
      </div>

      <!-- 6. Tratamiento / Indicaciones -->
      <div class="vet-clinical-section" style="margin-bottom:14px;background:var(--color-shiro,#fff);border:1px solid var(--color-suna,#e6ded0);border-radius:8px;padding:14px;">
        <div style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--color-muted);font-weight:700;margin-bottom:6px;">💊 TRATAMIENTO / INDICACIONES</div>
        <div style="font-size:0.88rem;color:var(--color-sumi);line-height:1.6;white-space:pre-wrap;">
          ${escapeHTML(tratTxt)}
        </div>
      </div>

      <!-- 7. Profesional Responsable -->
      <div style="padding:12px 16px;background:var(--color-sand-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:8px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div>
          <span style="font-size:0.7rem;text-transform:uppercase;color:var(--color-muted);font-weight:600;display:block;">Profesional Responsable</span>
          <strong style="font-size:0.92rem;color:var(--color-sumi);">${escapeHTML(profNombre)}</strong>
          <span style="font-size:0.8rem;color:var(--color-muted);display:block;">${escapeHTML(profEspecialidad)}</span>
        </div>
        <div style="font-size:0.82rem;color:var(--color-muted);text-align:right;">
          Fecha: <strong style="color:var(--color-sumi);">${escapeHTML(fechaFmt)}</strong>
        </div>
      </div>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-secondary" onclick="cerrarModal()">Cerrar</button>
  `;

  abrirModal(
    "Detalle de Atención Clínica",
    bodyHtml,
    footerHtml,
    true,
    "REGISTRO CLÍNICO ／ PET LAND",
  );
}

window.switchFichaSubTab = switchFichaSubTab;
window.abrirModalEdicionTutor = abrirModalEdicionTutor;
window.guardarEdicionTutor = guardarEdicionTutor;
window.verDetalleFichaClinicaCompleta = verDetalleFichaClinicaCompleta;

// ── Exportación Global para Handlers Inline ────────────────────────────────
window.cambiarSeccionVeterinario = cambiarSeccionVeterinario;
window.verFichaPaciente = verFichaPaciente;
window.abrirModal = abrirModal;
window.cerrarModal = cerrarModal;
window.abrirModalCita = abrirModalCita;
window.abrirModalAtencion = abrirModalAtencion;
window.abrirModalAtencionParaPacienteActual =
  abrirModalAtencionParaPacienteActual;
window.abrirModalReprogramar = abrirModalReprogramar;
window.abrirModalCancelar = abrirModalCancelar;
window.abrirModalTratamiento = abrirModalTratamiento;
window.abrirModalDetalleTratamiento = abrirModalDetalleTratamiento;
window.cambiarEstadoTratamiento = cambiarEstadoTratamiento;
window.sincronizarEstadoProgresoTratamiento = sincronizarEstadoProgresoTratamiento;
window.sincronizarProgresoEstadoTratamiento = sincronizarProgresoEstadoTratamiento;
window.abrirModalNuevaVacunacion = abrirModalNuevaVacunacion;
window.abrirModalDetalleVacunacion = abrirModalDetalleVacunacion;
window.actualizarSugerenciasVacuna = actualizarSugerenciasVacuna;
window.handleNuevaVacunacion = handleNuevaVacunacion;
window.cargarVacunacionesVeterinario = cargarVacunacionesVeterinario;
window.abrirModalReceta = abrirModalReceta;
window.abrirModalImprimirReceta = abrirModalImprimirReceta;
window.handleRegistrarAtencion = handleRegistrarAtencion;
window.handleReprogramarCita = handleReprogramarCita;
window.handleCancelarCita = handleCancelarCita;
window.handleNuevoTratamiento = handleNuevoTratamiento;
window.handleNuevaReceta = handleNuevaReceta;
window.toggleEdicionPerfil = toggleEdicionPerfil;
window.cerrarSesionVeterinario = cerrarSesionVeterinario;
window.verificarSesionVeterinario = verificarSesionVeterinario;
window.cargarCitasVeterinario = cargarCitasVeterinario;
window.cargarPacientesVeterinario = cargarPacientesVeterinario;
window.cargarTratamientosVeterinario = cargarTratamientosVeterinario;
window.renderizarTratamientosTabla = renderizarTratamientosTabla;
window.cargarRecetasVeterinario = cargarRecetasVeterinario;
window.renderizarRecetasTabla = renderizarRecetasTabla;
window.renderizarPacientesGrid = renderizarPacientesGrid;
window.renderizarCitasTabla = renderizarCitasTabla;
window.cambiarEstadoCita = cambiarEstadoCita;
window.volverADirectorioPacientes = volverADirectorioPacientes;

// ── Estado Global de Sesión del Veterinario ───────────────────────────────
let currentVetSession = null;
window.currentVetSession = null;

/**
 * Consulta la sesión activa en el backend.
 * Si no existe sesión válida con id_rol === 3 (Veterinario), redirige a login.html.
 */
async function verificarSesionVeterinario() {
  try {
    const response = await fetch("backend/auth/session.php", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      window.location.replace("login.html");
      return null;
    }

    const resData = await response.json();

    if (!resData || !resData.success || !resData.autenticado) {
      window.location.replace("login.html");
      return null;
    }

    // Validar rol Veterinario (id_rol = 3)
    if (Number(resData.id_rol) !== 3) {
      window.location.replace("login.html");
      return null;
    }

    // Validar estado del profesional
    if (resData.activo === false) {
      showVetToast(
        "Tu cuenta médica se encuentra inactiva. Contacta al administrador.",
        "error"
      );
      window.location.replace("login.html");
      return null;
    }

    const vet = resData.data;
    currentVetSession = vet;
    window.currentVetSession = vet;

    cargarIdentidadVeterinario(vet);
    if (document.body) {
      document.body.classList.remove("panel-preload-hidden");
    }
    return vet;
  } catch (err) {
    console.error("[PetLand] Error al verificar sesión médica:", err);
    window.location.replace("login.html");
    return null;
  }
}

/**
 * Carga los datos reales del veterinario autenticado en la interfaz.
 * @param {Object} vet - Datos del profesional
 */
function cargarIdentidadVeterinario(vet) {
  if (!vet) return;

  const nombre = vet.nombre || "";
  const apellido = vet.apellido || "";
  const nombreCompleto =
    vet.nombre_completo ||
    `${nombre} ${apellido}`.trim() ||
    "Médico Veterinario";
  const email = vet.email || "";
  const telefono = vet.telefono || "";
  const especialidad = vet.especialidad || "Medicina Veterinaria";
  const matricula = vet.nro_colegiatura || vet.matricula_profesional || "";
  const foto = vet.foto || vet.imagen || vet.avatar || "";

  // Detección de género para trato personalizado Dr. / Dra. y Bienvenido / Bienvenida
  const isFemale =
    /camila|maria|elena|carolina|valeria|daniela|patricia|laura|ana|paula|andrea|sofia|fernanda|claudia/i.test(
      nombre,
    ) ||
    (vet.genero && /f|fem/i.test(vet.genero));
  const prefix = isFemale ? "Dra." : "Dr.";
  const saludoWord = isFemale ? "Bienvenida" : "Bienvenido";

  // Formatear nombre con título médico sin duplicaciones
  let cleanName = nombreCompleto
    .replace(/^Dr\(a\)\.\s*/i, "")
    .replace(/^Dr\.\s*/i, "")
    .replace(/^Dra\.\s*/i, "")
    .trim();
  const formattedDr = `${prefix} ${cleanName}`;

  const initials =
    (
      (nombre ? nombre.charAt(0) : "") + (apellido ? apellido.charAt(0) : "")
    ).toUpperCase() || (isFemale ? "CH" : "AM");

  // 1. Sidebar - Usuario
  const avatarEl = document.getElementById("sidebar-user-avatar");
  if (avatarEl) {
    if (foto) {
      avatarEl.innerHTML = `<img src="${escapeHTML(foto)}" alt="${escapeHTML(formattedDr)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
    } else {
      avatarEl.textContent = initials;
    }
  }

  const nameEl = document.getElementById("sidebar-user-name");
  if (nameEl) {
    nameEl.textContent = formattedDr;
  }

  const emailEl = document.getElementById("sidebar-user-email");
  if (emailEl) {
    emailEl.textContent = email;
  }

  // 2. Topbar - Usuario y Saludos
  const topbarDrNombre = document.getElementById("topbar-dr-nombre");
  if (topbarDrNombre) {
    topbarDrNombre.textContent = `${saludoWord}, ${formattedDr}`;
  }

  const topbarFullname = document.getElementById("topbar-user-fullname");
  if (topbarFullname) {
    topbarFullname.textContent = formattedDr;
  }

  const topbarAvatar = document.getElementById("topbar-user-avatar");
  if (topbarAvatar) {
    if (foto) {
      topbarAvatar.innerHTML = `<img src="${escapeHTML(foto)}" alt="${escapeHTML(formattedDr)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
    } else {
      topbarAvatar.textContent = initials;
    }
  }

  // 3. Dashboard - Hero y Saludos
  const dashDrTitle = document.getElementById("dash-dr-title");
  if (dashDrTitle) {
    dashDrTitle.textContent = formattedDr;
  }

  const dashWelcomeHeading = document.getElementById("dash-dr-welcome-heading");
  if (dashWelcomeHeading) {
    dashWelcomeHeading.innerHTML = `${saludoWord}, <em id="dash-dr-title">${escapeHTML(formattedDr)}</em>`;
  }

  // 4. Sección Mi Perfil - Cabecera y Tarjeta
  const perfilHeaderNombre = document.getElementById("perfil-nombre-header");
  if (perfilHeaderNombre) {
    perfilHeaderNombre.textContent = formattedDr;
  }

  const perfilCardEmail = document.getElementById("perfil-card-email");
  if (perfilCardEmail) {
    perfilCardEmail.textContent = email;
  }

  const perfilCardRut = document.getElementById("perfil-card-rut");
  if (perfilCardRut) {
    perfilCardRut.textContent = matricula || "—";
  }

  const perfilAvatarPreview = document.getElementById("perfil-avatar-preview");
  if (perfilAvatarPreview) {
    if (foto) {
      perfilAvatarPreview.innerHTML = `<img src="${escapeHTML(foto)}" alt="${escapeHTML(formattedDr)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
    } else {
      perfilAvatarPreview.textContent = initials;
    }
  }

  // 5. Sección Mi Perfil - Inputs
  const inputNom = document.getElementById("vet-nombre");
  if (inputNom) inputNom.value = nombre;

  const inputApe = document.getElementById("vet-apellido");
  if (inputApe) inputApe.value = apellido;

  const inputEmail = document.getElementById("vet-correo");
  if (inputEmail) inputEmail.value = email;

  const inputTel = document.getElementById("vet-telefono");
  if (inputTel) inputTel.value = telefono;

  const inputEsp = document.getElementById("vet-esp");
  if (inputEsp) inputEsp.value = especialidad;

  const inputMat = document.getElementById("vet-mat");
  if (inputMat) inputMat.value = matricula;

  // Actualizar valores originales para cancelaciones en modo edición
  guardarValoresOriginalesPerfil();
}

/**
 * Cierra la sesión activa en el backend y redirige al login.
 */
async function cerrarSesionVeterinario(e) {
  if (e && typeof e.preventDefault === "function") {
    e.preventDefault();
  }
  try {
    const headers = { Accept: "application/json" };
    if (typeof window.getCSRFTokenFront === "function") {
      const token = await window.getCSRFTokenFront();
      if (token) {
        headers["X-CSRF-Token"] = token;
      }
    }
    await fetch("backend/auth/session.php?action=logout", {
      method: "POST",
      headers: headers,
      credentials: "same-origin",
    });
  } catch (err) {
    console.error("[PetLand] Error al cerrar sesión:", err);
  } finally {
    window.location.replace("login.html");
  }
}

// ── Inicialización al Cargar el DOM ────────────────────────────────────────
document.addEventListener("DOMContentLoaded", async () => {
  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }
  isRestoringScrollVet = true;

  /* ── 0. Activar de inmediato la sección correspondiente (Evita parpadeo F5) ── */
  const rawHash = (window.location.hash || "").replace("#", "").trim();
  const storedSec =
    sessionStorage.getItem("petland_vet_active_section") ||
    localStorage.getItem("petland_vet_active_section") ||
    sessionStorage.getItem("vet_active_section") ||
    localStorage.getItem("vet_active_section") ||
    sessionStorage.getItem("vet_seccion_activa") ||
    localStorage.getItem("vet_seccion_activa");

  let initialSec =
    window.__PETLAND_VET_INIT_SEC__ ||
    window.__VET_INIT_SEC__ ||
    rawHash ||
    storedSec ||
    "inicio";
  initialSec = initialSec.replace("seccion-", "");
  const validSections = [
    "inicio",
    "citas",
    "pacientes",
    "fichas",
    "tratamientos",
    "historial",
    "reportes",
    "mensajeria",
    "perfil",
    "configuracion",
  ];
  if (validSections.indexOf(initialSec) === -1) {
    initialSec = "inicio";
  }

  cambiarSeccionVeterinario(initialSec, null, true);

  /* ── 1. Sidebar Toggle Responsive ───────────────────────────── */
  const sidebar = document.getElementById("sidebar");
  const toggleBtn = document.getElementById("sidebar-toggle");

  if (toggleBtn && sidebar) {
    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      sidebar.classList.toggle("open");
    });

    // Cerrar sidebar al hacer clic fuera en dispositivos móviles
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
  }

  /* ── 2. Cierre de Modales, Popovers y Sidebar al hacer clic en el backdrop o tecla Escape ── */
  const backdrop = document.getElementById("vet-modal-backdrop");
  if (backdrop) {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        cerrarModal();
      }
    });
  }

  // Cierre de notificaciones al hacer clic fuera
  document.addEventListener("click", (e) => {
    const notifWrapper = document.getElementById("vet-notif-wrapper");
    if (notifWrapper && !notifWrapper.contains(e.target)) {
      cerrarNotificacionesVeterinario();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (sidebar && sidebar.classList.contains("open")) {
        sidebar.classList.remove("open");
      }
      if (backdrop && backdrop.classList.contains("open")) {
        cerrarModal();
      }
      cerrarNotificacionesVeterinario();
    }
  });

  /* ── 3. Responsive: Cerrar sidebar y popover al redimensionar a escritorio ─ */
  window.addEventListener(
    "resize",
    () => {
      if (window.innerWidth > 992 && sidebar) {
        sidebar.classList.remove("open");
      }
      cerrarNotificacionesVeterinario();
    },
    { passive: true },
  );

  function initFiltrosFrontend() {
    const pacSearch = document.getElementById("pacientes-search-input");
    if (pacSearch) {
      pacSearch.addEventListener("input", () =>
        programarRenderBusquedaVet(() => renderizarPacientesGrid()),
      );
      pacSearch.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          limpiarBusquedaPacientes();
        }
      });
      pacSearch.addEventListener("search", () => {
        if (!pacSearch.value) {
          renderizarPacientesGrid();
        }
      });
    }

    const citasSearch = document.getElementById("citas-search-input");
    const citasEstado = document.getElementById("citas-estado-select");
    const citasFecha = document.getElementById("citas-fecha-input");

    if (citasSearch)
      citasSearch.addEventListener("input", () =>
        programarRenderBusquedaVet(() => renderizarCitasTabla()),
      );
    if (citasEstado)
      citasEstado.addEventListener("change", () => renderizarCitasTabla());
    if (citasFecha) {
      citasFecha.addEventListener("change", () => renderizarCitasTabla());
      if (typeof initPetLandDatePicker === "function") {
        initPetLandDatePicker(citasFecha);
      }
    }

    const tratSearch =
      document.getElementById("tratamientos-search-input") ||
      document.getElementById("tratamientos-search");
    if (tratSearch) {
      tratSearch.addEventListener("input", () =>
        programarRenderBusquedaVet(() => renderizarTratamientosTabla()),
      );
    }

    const histSearch = document.getElementById("historial-search-input");
    if (histSearch)
      histSearch.addEventListener("input", () =>
        programarRenderBusquedaVet(() => cargarHistorialGeneralVeterinario()),
      );

    const chatSearch =
      document.getElementById("chat-tutor-search") ||
      document.getElementById("mensajes-search-input");
    if (chatSearch) {
      chatSearch.addEventListener("input", (e) => {
        const q = normalizarStr(e.target.value);
        programarRenderBusquedaVet(() => {
          const items = document.querySelectorAll(".vet-chat-conv-item");
          items.forEach((it) => {
            const txt = normalizarStr(it.textContent);
            it.style.display = !q || txt.includes(q) ? "flex" : "none";
          });
        });
      });
    }

    /* 4. Buscador de Fichas Clínicas — Autocompletado reactivo en tiempo real */
    initBuscadorFichaClinica();
  }

  /* ── 4. Guardar valores iniciales e inicializar filtros ─────── */
  guardarValoresOriginalesPerfil();
  initFiltrosFrontend();

  const formPerfilVet = document.getElementById("form-perfil-vet");
  if (formPerfilVet) {
    formPerfilVet.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nom = document.getElementById("vet-nombre")?.value.trim() || "";
      const ape = document.getElementById("vet-apellido")?.value.trim() || "";
      const tel = document.getElementById("vet-telefono")?.value.trim() || "";
      const btnGuardar = document.getElementById("btn-guardar-perfil");
      const btnAction = document.getElementById("btn-editar-perfil-action");

      if (!nom || !ape || !tel) {
        showVetToast("Nombre, apellido y teléfono son obligatorios.", "warning");
        return;
      }

      if (btnGuardar) {
        btnGuardar.setAttribute("disabled", "true");
        btnGuardar.textContent = "Guardando...";
      }

      try {
        let csrfToken = "";
        if (typeof window.getCSRFTokenFront === "function") {
          csrfToken = await window.getCSRFTokenFront();
        }

        const res = await fetch("backend/vet/perfil.php", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify({
            nombre: nom,
            apellido: ape,
            telefono: tel,
          }),
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
          showVetToast(data.message || "No fue posible actualizar el perfil médico.", "error");
          if (btnGuardar) {
            btnGuardar.removeAttribute("disabled");
            btnGuardar.textContent = "Guardar cambios";
          }
          return;
        }

        // Actualizar sesión en memoria
        if (typeof currentVetSession !== "undefined" && currentVetSession) {
          currentVetSession.nombre = nom;
          currentVetSession.apellido = ape;
          currentVetSession.telefono = tel;
          cargarIdentidadVeterinario(currentVetSession);
        }

        guardarValoresOriginalesPerfil();
        const inputs = document.querySelectorAll("#form-perfil-vet input");
        inputs.forEach((input) => input.setAttribute("readonly", "true"));
        if (btnGuardar) {
          btnGuardar.setAttribute("disabled", "true");
          btnGuardar.textContent = "Guardar cambios";
        }
        if (btnAction) btnAction.textContent = "Editar perfil";
        modoEdicionPerfilActivo = false;

        const feedback = document.getElementById("perfil-feedback-msg");
        if (feedback) {
          feedback.style.display = "block";
          feedback.style.background = "var(--color-washi-light)";
          feedback.style.color = "var(--color-koke)";
          feedback.textContent =
            "✓ Información profesional actualizada correctamente.";
          setTimeout(() => {
            if (feedback) feedback.style.display = "none";
          }, 4000);
        }

        showVetToast("✓ Perfil médico actualizado correctamente.", "success");
      } catch (err) {
        console.error("[PetLand] Error al guardar perfil vet:", err);
        showVetToast("Error de conexión al guardar el perfil médico.", "error");
        if (btnGuardar) {
          btnGuardar.removeAttribute("disabled");
          btnGuardar.textContent = "Guardar cambios";
        }
      }
    });
  }

  /* ── 5. Escuchar cambios de hash para navegación del navegador ─ */
  window.addEventListener("hashchange", () => {
    if (isRestoringScrollVet) return;
    const rHash = (window.location.hash || "").replace("#", "").trim();
    if (rHash) {
      cambiarSeccionVeterinario(rHash, null, false);
    }
  });

  /* ── 6. Guardia de Seguridad y Carga de Identidad / Datos Reales ───────────── */
  const vet = await verificarSesionVeterinario();
  if (vet) {
    // Cargar datos reales del Dashboard, Citas, Pacientes, Tratamientos, Recetas y Notificaciones
    await Promise.all([
      cargarDashboardVeterinario(),
      fetchNotificacionesVeterinario(true),
      cargarCitasVeterinario(),
      cargarPacientesVeterinario(),
      cargarTratamientosVeterinario(),
      cargarRecetasVeterinario(),
    ]);

    // Cargar módulos derivados de los datos clínicos
    cargarVacunacionesVeterinario();
    cargarHistorialGeneralVeterinario();
    cargarReportesVeterinario();
    cargarMensajeriaVeterinario();

    // Iniciar polling de notificaciones (cada 12s)
    startVetPolling();

    // Si la sección activa es Fichas Clínicas y hay un paciente previo, cargarlo
    if (initialSec === "seccion-fichas" || initialSec === "fichas") {
      const storedPacId = sessionStorage.getItem("vet_paciente_id");
      if (storedPacId) {
        await verFichaPaciente(storedPacId);
      }
    }

    // Restaurar preferencias de configuración guardadas
    try {
      const rawPrefs = localStorage.getItem("petland_vet_notif_prefs");
      if (rawPrefs) {
        const prefs = JSON.parse(rawPrefs);
        const chkUrg = document.getElementById("cfg-notif-urgencias");
        const chkVac = document.getElementById("cfg-notif-vacunas");
        const chkAvi = document.getElementById("cfg-notif-avisos");
        if (chkUrg && prefs.urg !== undefined) chkUrg.checked = !!prefs.urg;
        if (chkVac && prefs.vac !== undefined) chkVac.checked = !!prefs.vac;
        if (chkAvi && prefs.avi !== undefined) chkAvi.checked = !!prefs.avi;
      }
    } catch (e) {}

    // Restaurar posición vertical del scroll y estado DEFINITIVO tras renderizado completo del DOM
    restaurarEstadoF5Veterinario();
  } else {
    isRestoringScrollVet = false;
  }
});
