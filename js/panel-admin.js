/**
 * Pet Land — Panel de Administracion
 * Gestion Clinica Veterinaria Pet Land
 *
 * Capa de frontend conectada exclusivamente a las tablas reales de pet_land:
 * - usuarios
 * - clientes
 * - profesionales
 * - mascotas
 * - servicios
 * - horarios
 * - citas
 */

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

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}
let isRestoringScrollAdmin = true;

// ==========================================================================
// 1. Configuracion de Endpoints API (Tablas Reales)
// ==========================================================================
const API_ENDPOINTS = {
  dashboard: "backend/admin/dashboard.php",
  citas: "backend/admin/citas.php",
  clientes: "backend/admin/clientes.php",
  mascotas: "backend/admin/mascotas.php",
  profesionales: "backend/admin/profesionales.php",
  servicios: "backend/admin/servicios.php",
  horarios: "backend/admin/horarios.php",
  usuarios: "backend/admin/usuarios.php",
  solicitudes: "backend/admin/solicitudes_reposicion.php",
  productos: "backend/admin/productos.php",
  opiniones: "backend/admin/opiniones.php",
  mensajes: "backend/admin/mensajes.php",
  reportes: "backend/admin/reportes.php",
};

// ==========================================================================
// 2. Utilidades de Sanitizacion y Formateo
// ==========================================================================
/**
 * Sanitiza valores contra inyecciones XSS antes de renderizar en el DOM.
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

const DIAS_SEMANA = {
  1: "Lunes",
  2: "Martes",
  3: "Miercoles",
  4: "Jueves",
  5: "Viernes",
  6: "Sabado",
  7: "Domingo",
};

function getNombreDiaSemana(num) {
  const n = Number(num);
  return (
    DIAS_SEMANA[n] || (typeof num === "string" && num ? num : `Dia ${num}`)
  );
}

const ESTADOS_CITA_MAP = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  reprogrammed: "Reprogramada",
  cancelled: "Cancelada",
  completed: "Completada",
  pendiente: "Pendiente",
  confirmada: "Confirmada",
  reprogramada: "Reprogramada",
  cancelada: "Cancelada",
  completada: "Completada",
  "en atencion": "En atención",
  "en atención": "En atención",
};

function formatEstadoCita(estado) {
  if (!estado || String(estado).trim() === "") return "En atención";
  const key = String(estado).trim().toLowerCase();
  return ESTADOS_CITA_MAP[key] || String(estado).trim();
}

function getEstadoClass(estado) {
  const s = String(estado || "en-atencion")
    .toLowerCase()
    .trim();
  if (s === "pending" || s === "pendiente") return "pendiente";
  if (s === "confirmed" || s === "confirmada") return "confirmada";
  if (s === "reprogrammed" || s === "reprogramada") return "reprogramada";
  if (s === "cancelled" || s === "cancelada") return "cancelada";
  if (s === "completed" || s === "completada") return "completada";
  if (s === "en atención" || s === "en atencion") return "en-atencion";
  return s.replace(/\s+/g, "-");
}

function formatFechaVisual(fechaStr) {
  if (!fechaStr || fechaStr === "--") return "--";
  const s = String(fechaStr).trim();
  const cleanDate = s.replace("T", " ").split(" ")[0];
  const parts = cleanDate.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return s;
}

function formatFechaHora(fechaStr) {
  if (!fechaStr || fechaStr === "--") return "--";
  const s = String(fechaStr).trim();
  const parts = s.replace("T", " ").split(" ");
  const fecha = formatFechaVisual(parts[0]);
  const hora = parts[1] ? parts[1].slice(0, 5) + " hrs" : "";
  return hora ? `${fecha}, ${hora}` : fecha;
}

function formatActividadItem(actOrText) {
  let act = {};
  if (typeof actOrText === "string") {
    act = { texto: actOrText };
  } else if (typeof actOrText === "object" && actOrText !== null) {
    act = actOrText;
  }

  const raw = String(act.texto || act.descripcion || "").trim();
  let estado = act.estado || "";
  let mascota = act.mascota || act.nombre_mascota || "";
  let servicio = act.servicio || act.nombre_servicio || "";
  let profesional = act.profesional || act.nombre_profesional || "";
  let tutor = act.cliente || act.nombre_cliente || "";

  // If fields weren't explicitly separate, parse from raw text
  if (!mascota || !servicio || !estado) {
    const match = raw.match(
      /^(?:Cita\s+([A-Za-zÁÉÍÓÚáéíóúñÑ]+):\s*)?([^()]+?)(?:\s*\(([^)]+)\))?(?:\s+con\s+(.+))?$/i,
    );
    if (match) {
      if (!estado && match[1]) estado = match[1].trim();
      if (!mascota && match[2]) mascota = match[2].trim();
      if (!servicio && match[3]) servicio = match[3].trim();
      if (!profesional && match[4]) profesional = match[4].trim();
    }
  }

  // Título natural y profesional
  let title = "Actividad en el sistema";
  const estLower = String(estado || raw).toLowerCase();
  if (estLower.includes("cancelad")) {
    title = "Cita cancelada";
  } else if (estLower.includes("confirmad")) {
    title = "Cita confirmada";
  } else if (estLower.includes("completad")) {
    title = "Cita completada";
  } else if (estLower.includes("reprogramad")) {
    title = "Cita reprogramada";
  } else if (estLower.includes("pendient")) {
    title = "Cita pendiente";
  } else if (raw.toLowerCase().includes("pago")) {
    title = "Pago registrado";
  } else if (raw.toLowerCase().includes("mascota")) {
    title = "Mascota registrada";
  } else if (raw) {
    title = raw.split(":")[0] || raw;
  }

  // Segunda línea: Mascota · Servicio
  const secondaryParts = [];
  if (mascota) secondaryParts.push(mascota);
  if (servicio) secondaryParts.push(servicio);
  const subtitle = secondaryParts.join(" · ");

  // Tercera línea opcional (profesional / tutor)
  let detail = "";
  if (profesional && !profesional.toLowerCase().includes("sin asignar")) {
    detail = `Atención con ${profesional}`;
  } else if (tutor) {
    detail = `Tutor: ${tutor}`;
  }

  return { title, subtitle, detail };
}

function formatObservacionesCita(obsRaw) {
  if (
    !obsRaw ||
    obsRaw === "--" ||
    obsRaw === "Sin observaciones registradas."
  ) {
    return {
      principal: "Sin observaciones registradas.",
      historial: [],
      tieneTecnico: false,
    };
  }

  const s = String(obsRaw).trim();
  const brackets = [];
  const bracketRegex = /\[([^\]]+)\]/g;
  let match;
  while ((match = bracketRegex.exec(s)) !== null) {
    brackets.push(match[1].trim());
  }

  let cleanBase = s.replace(/\[([^\]]+)\]/g, "").trim();
  if (
    cleanBase.toLowerCase().includes("agendado por protocolo") ||
    cleanBase.toLowerCase().includes("pago validado en runner")
  ) {
    cleanBase = "";
  }

  let notaVisible = cleanBase;
  const logsTecnicos = [];

  for (const b of brackets) {
    const bLower = b.toLowerCase();
    if (
      bLower.startsWith("cancelación") ||
      bLower.startsWith("cancelacion") ||
      bLower.startsWith("motivo cancelación")
    ) {
      const parts = b.split(":");
      const motivo = parts.slice(1).join(":").trim();
      if (motivo) notaVisible = motivo;
      logsTecnicos.push(b);
    } else if (
      bLower.startsWith("reprogramación") ||
      bLower.startsWith("reprogramacion")
    ) {
      const parts = b.split(":");
      const motivo = parts.slice(1).join(":").trim();
      if (!notaVisible && motivo) notaVisible = motivo;
      logsTecnicos.push(b);
    } else if (bLower.startsWith("comprobante:")) {
      logsTecnicos.push(b);
    } else {
      if (!notaVisible) {
        notaVisible = b;
      } else {
        logsTecnicos.push(b);
      }
    }
  }

  if (!notaVisible && logsTecnicos.length > 0) {
    const lastLog = logsTecnicos[logsTecnicos.length - 1];
    const parts = lastLog.split(":");
    notaVisible = parts.length > 1 ? parts.slice(1).join(":").trim() : lastLog;
  }

  if (!notaVisible) {
    notaVisible = "Atención estándar registrada.";
  }

  return {
    principal: notaVisible,
    historial: logsTecnicos,
    tieneTecnico: logsTecnicos.length > 0,
  };
}

function getActivityIconHtml(act) {
  const text = String(act.texto || act.descripcion || "").toLowerCase();
  const icon = String(act.icon || "").toLowerCase();

  if (text.includes("cancelad") || icon === "red") {
    return `<div class="admin-activity-icon cancelada" title="Cita Cancelada">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="15" y1="9" x2="9" y2="15" />
        <line x1="9" y1="9" x2="15" y2="15" />
      </svg>
    </div>`;
  }
  if (text.includes("reprogramad") || icon === "purple") {
    return `<div class="admin-activity-icon reprogramada" title="Cita Reprogramada">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="1 4 1 10 7 10" />
        <polyline points="23 20 23 14 17 14" />
        <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" />
      </svg>
    </div>`;
  }
  if (text.includes("completad") || icon === "teal") {
    return `<div class="admin-activity-icon completada" title="Cita Completada">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
        <polyline points="22 4 12 14.01 9 11.01" />
      </svg>
    </div>`;
  }
  return `<div class="admin-activity-icon pendiente" title="Cita Pendiente">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  </div>`;
}

function calcularEdad(fechaStr) {
  if (!fechaStr || fechaStr === "--") return "No registrada";
  const cleanStr = String(fechaStr).trim().split("T")[0];
  const parts = cleanStr.split("-");
  if (parts.length !== 3) return "No registrada";

  const anio = parseInt(parts[0], 10);
  const mes = parseInt(parts[1], 10) - 1;
  const dia = parseInt(parts[2], 10);

  const fechaNac = new Date(anio, mes, dia);
  if (isNaN(fechaNac.getTime())) return "No registrada";

  const hoy = new Date();
  let anios = hoy.getFullYear() - fechaNac.getFullYear();
  let meses = hoy.getMonth() - fechaNac.getMonth();
  let dias = hoy.getDate() - fechaNac.getDate();

  if (dias < 0) {
    meses--;
  }
  if (meses < 0) {
    anios--;
    meses += 12;
  }

  if (anios < 0) return "No registrada";

  if (anios === 0 && meses === 0) {
    return "Recién nacido";
  } else if (anios === 0) {
    return `${meses} ${meses === 1 ? "mes" : "meses"}`;
  } else if (meses === 0) {
    return `${anios} ${anios === 1 ? "año" : "años"}`;
  } else {
    return `${anios} ${anios === 1 ? "año" : "años"}, ${meses} ${meses === 1 ? "mes" : "meses"}`;
  }
}

function getPetIcon(especie) {
  if (!especie) return "🐕";
  const esp = String(especie)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (
    esp.includes("felin") ||
    esp.includes("gato") ||
    esp.includes("cat") ||
    esp.includes("michi")
  ) {
    return "🐈";
  }
  return "🐕";
}

const PET_ID_PHOTO_MAP_ADMIN = {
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

function resolveBreedPhotoClient(especie, raza) {
  const normalize = (str) =>
    (str || "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  const espNorm = normalize(especie);
  const razaNorm = normalize(raza);

  const isFelino = espNorm.includes("felin") || espNorm.includes("gato");

  if (isFelino) {
    if (razaNorm.includes("siames"))
      return {
        url: "assets/images/mascotas/siames.jpg",
        isSpecific: true,
        breedName: "Siamés",
      };
    if (razaNorm.includes("persa"))
      return {
        url: "assets/images/mascotas/persa.jpg",
        isSpecific: true,
        breedName: "Persa",
      };
    if (razaNorm.includes("angora"))
      return {
        url: "assets/images/mascotas/angora.jpg",
        isSpecific: true,
        breedName: "Angora",
      };
    if (razaNorm.includes("maine") || razaNorm.includes("coon"))
      return {
        url: "assets/images/mascotas/maine-coon.jpg",
        isSpecific: true,
        breedName: "Maine Coon",
      };
    if (razaNorm.includes("bengal"))
      return {
        url: "assets/images/mascotas/bengali.jpg",
        isSpecific: true,
        breedName: "Bengalí",
      };
    if (
      razaNorm.includes("europeo") ||
      razaNorm.includes("comun") ||
      razaNorm.includes("domestico") ||
      razaNorm.includes("shorthair")
    )
      return {
        url: "assets/images/mascotas/gato-europeo.jpg",
        isSpecific: true,
        breedName: "Gato Europeo / Doméstico",
      };
    return {
      url: "assets/images/mascotas/generic-cat.jpg",
      isSpecific: false,
      breedName: "Genérico Felino",
    };
  } else {
    // Canino
    if (razaNorm.includes("rottweiler"))
      return {
        url: "assets/images/mascotas/rottweiler.jpg",
        isSpecific: true,
        breedName: "Rottweiler",
      };
    if (razaNorm.includes("labrador"))
      return {
        url: "assets/images/mascotas/labrador-retriever.jpg",
        isSpecific: true,
        breedName: "Labrador Retriever",
      };
    if (razaNorm.includes("golden"))
      return {
        url: "assets/images/mascotas/golden-retriever.jpg",
        isSpecific: true,
        breedName: "Golden Retriever",
      };
    if (razaNorm.includes("beagle"))
      return {
        url: "assets/images/mascotas/beagle.jpg",
        isSpecific: true,
        breedName: "Beagle",
      };
    if (
      razaNorm.includes("pastor") ||
      razaNorm.includes("aleman") ||
      razaNorm.includes("shepherd") ||
      razaNorm.includes("ovejero")
    )
      return {
        url: "assets/images/mascotas/pastor-aleman.jpg",
        isSpecific: true,
        breedName: "Pastor Alemán",
      };
    if (razaNorm.includes("husky") || razaNorm.includes("siberiano"))
      return {
        url: "assets/images/mascotas/husky.jpg",
        isSpecific: true,
        breedName: "Husky Siberiano",
      };
    if (razaNorm.includes("boxer"))
      return {
        url: "assets/images/mascotas/boxer.jpg",
        isSpecific: true,
        breedName: "Bóxer",
      };
    if (razaNorm.includes("pomerania") || razaNorm.includes("pomeranian"))
      return {
        url: "assets/images/mascotas/pomerania.jpg",
        isSpecific: true,
        breedName: "Pomerania",
      };
    if (razaNorm.includes("border") || razaNorm.includes("collie"))
      return {
        url: "assets/images/mascotas/border-collie.jpg",
        isSpecific: true,
        breedName: "Border Collie",
      };
    if (razaNorm.includes("schnauzer"))
      return {
        url: "assets/images/mascotas/schnauzer.jpg",
        isSpecific: true,
        breedName: "Schnauzer",
      };
    if (razaNorm.includes("bulldog"))
      return {
        url: "assets/images/mascotas/bulldog-frances.jpg",
        isSpecific: true,
        breedName: "Bulldog Francés",
      };
    if (razaNorm.includes("poodle") || razaNorm.includes("caniche"))
      return {
        url: "assets/images/mascotas/poodle.jpg",
        isSpecific: true,
        breedName: "Poodle",
      };
    if (razaNorm.includes("chihuahua"))
      return {
        url: "assets/images/mascotas/chihuahua.jpg",
        isSpecific: true,
        breedName: "Chihuahua",
      };
    if (
      razaNorm.includes("dachshund") ||
      razaNorm.includes("teckel") ||
      razaNorm.includes("salchicha")
    )
      return {
        url: "assets/images/mascotas/dachshund.jpg",
        isSpecific: true,
        breedName: "Dachshund",
      };
    if (razaNorm.includes("akita"))
      return {
        url: "assets/images/mascotas/akita-inu.jpg",
        isSpecific: true,
        breedName: "Akita Inu",
      };
    if (razaNorm.includes("xolo") || razaNorm.includes("xoloitzcuintle"))
      return {
        url: "assets/images/mascotas/xoloitzcuintle.jpg",
        isSpecific: true,
        breedName: "Xoloitzcuintle",
      };
    return {
      url: "assets/images/mascotas/generic-dog.jpg",
      isSpecific: false,
      breedName: "Genérico Canino",
    };
  }
}
window.resolveBreedPhotoClient = resolveBreedPhotoClient;

function getPetAvatarUrl(petOrEspecie, raza = "", sexo = "") {
  let especie = "";
  let breed = "";
  let customPhoto = null;
  let petId = 0;

  if (typeof petOrEspecie === "object" && petOrEspecie !== null) {
    especie = String(petOrEspecie.especie || "").trim();
    breed = String(petOrEspecie.raza || "").trim();
    petId = parseInt(petOrEspecie.id_mascota || (petOrEspecie.tipo === "mascota" || !petOrEspecie.id_cita ? petOrEspecie.id : 0) || 0, 10);
    const rawPhoto = petOrEspecie.foto_url || petOrEspecie.foto || petOrEspecie.foto_mascota || petOrEspecie.imagen;
    if (rawPhoto && typeof rawPhoto === "string" && rawPhoto.trim()) {
      customPhoto = rawPhoto.trim();
    }
  } else {
    especie = String(petOrEspecie || "").trim();
    breed = String(raza || "").trim();
  }

  if (customPhoto) {
    let url = customPhoto.replace(/^\/+/, "");
    if (url.startsWith("PetLand_Oficial/")) {
      url = url.substring("PetLand_Oficial/".length);
    }
    if (url.startsWith("img/mascotas/")) {
      url = url.replace("img/mascotas/", "assets/images/mascotas/");
    }
    return url;
  }

  if (petId > 0 && PET_ID_PHOTO_MAP_ADMIN[petId]) {
    return PET_ID_PHOTO_MAP_ADMIN[petId];
  }

  const res = resolveBreedPhotoClient(especie, breed).url;
  return res.startsWith("img/mascotas/")
    ? res.replace("img/mascotas/", "assets/images/mascotas/")
    : res;
}

function getPetAvatarHtml(pet, size = 36) {
  const imgUrl = getPetAvatarUrl(pet);
  const nombre =
    typeof pet === "object" && pet
      ? pet.nombre_mascota || pet.nombre || pet.mascota || "Mascota"
      : "Mascota";
  const icon = getPetIcon(typeof pet === "object" && pet ? pet.especie : pet);

  return `
    <div class="patient-avatar-mini" style="width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;background:#faf7f0;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 1px 3px rgba(0,0,0,0.08);border:1px solid var(--admin-border, #cbd5e1);">
        <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(nombre)}" style="width:100%;height:100%;object-fit:cover;object-position:center;display:block;border-radius:50%;" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';">
        <div style="display:none;width:100%;height:100%;align-items:center;justify-content:center;font-size:${Math.round(size * 0.5)}px;">
            ${icon}
        </div>
    </div>
  `;
}

function ensureArray(data) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    if (Array.isArray(data.solicitudes)) return data.solicitudes;
    if (Array.isArray(data.productos)) return data.productos;
    if (Array.isArray(data.items)) return data.items;
    if (Array.isArray(data.rows)) return data.rows;
    if (Array.isArray(data.data)) return data.data;
    if (data.data && typeof data.data === "object") {
      if (Array.isArray(data.data.solicitudes)) return data.data.solicitudes;
      if (Array.isArray(data.data.productos)) return data.data.productos;
      if (Array.isArray(data.data.items)) return data.data.items;
      if (Array.isArray(data.data.rows)) return data.data.rows;
    }
  }
  return [];
}

/**
 * Formatea valores numericos al formato visual estandar de Pesos Chilenos (CLP).
 * Ej: 18000 -> "$18.000", 33 -> "$33", 35000 -> "$35.000"
 */
function formatPrecioCLP(val) {
  if (val === null || val === undefined || val === "") return "$0";
  const num =
    typeof val === "number" ? val : parseFloat(String(val).replace(/,/g, "."));
  if (isNaN(num)) return "$0";
  return "$" + Math.round(num).toLocaleString("es-CL");
}

// ==========================================================================
// 3. Capa ApiService y Peticiones HTTP Asincronas
// ==========================================================================
/**
 * Funcion centralizada para realizar peticiones HTTP a la API PHP.
 */
async function request(url, options = {}) {
  const defaultHeaders = {
    Accept: "application/json",
  };

  if (
    options.body &&
    typeof options.body === "object" &&
    !(options.body instanceof FormData)
  ) {
    defaultHeaders["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }

  const config = {
    cache: "no-store",
    credentials: "same-origin",
    ...options,
    headers: {
      ...defaultHeaders,
      ...options.headers,
    },
  };

  try {
    const response = await fetch(url, config);

    let data = null;
    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      try {
        data = await response.json();
      } catch (jsonErr) {
        console.warn("Advertencia: Respuesta no es JSON valido", jsonErr);
      }
    }

    if (!response.ok) {
      const errorMessage =
        data && (data.message || data.error)
          ? data.message || data.error
          : `Error del servidor HTTP ${response.status}: ${response.statusText}`;
      console.error(
        `[API Error ${response.status}] ${config.method || "GET"} ${url}:`,
        errorMessage,
        data,
      );
      const error = new Error(errorMessage);
      error.status = response.status;
      error.data = data;
      throw error;
    }

    if (
      data &&
      typeof data === "object" &&
      "data" in data &&
      (data.status === "success" ||
        data.success === true ||
        data.status === 200)
    ) {
      return data.data;
    }

    return data;
  } catch (err) {
    console.error(`[ApiService Error] Peticion a ${url} fallo:`, err.message);
    throw err;
  }
}

/**
 * Servicio Centralizado de API
 * Métodos preparados para interactuar exclusivamente con las tablas reales de pet_land
 */
const ApiService = {
  // ── Reportes y Estadísticas (RF-11) ──────────────────────────────────
  async getReports(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.reportes}?${queryString}`
      : API_ENDPOINTS.reportes;
    return await request(url);
  },

  // ── Dashboard ─────────────────────────────────────────────────────────
  async getDashboard(periodo = "hoy") {
    const url = `${API_ENDPOINTS.dashboard}?periodo=${encodeURIComponent(periodo)}`;
    return await request(url);
  },

  // ── Citas (tabla: citas) ──────────────────────────────────────────────
  async getAppointments(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.citas}?${queryString}`
      : API_ENDPOINTS.citas;
    return await request(url);
  },

  async getAppointmentById(id_cita) {
    return await request(
      `${API_ENDPOINTS.citas}?id=${encodeURIComponent(id_cita)}`,
    );
  },

  async createAppointment(appointmentData) {
    return await request(API_ENDPOINTS.citas, {
      method: "POST",
      body: appointmentData,
    });
  },

  async updateAppointment(id_cita, appointmentData) {
    return await request(
      `${API_ENDPOINTS.citas}?id=${encodeURIComponent(id_cita)}`,
      {
        method: "PUT",
        body: appointmentData,
      },
    );
  },

  async cancelAppointment(id_cita, motivo = "") {
    return await request(
      `${API_ENDPOINTS.citas}?id=${encodeURIComponent(id_cita)}&action=cancel`,
      {
        method: "PATCH",
        body: { estado: "Cancelada", motivo_cancelacion: motivo },
      },
    );
  },

  // ── Clientes (tabla: clientes) ────────────────────────────────────────
  async getClients(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.clientes}?${queryString}`
      : API_ENDPOINTS.clientes;
    return await request(url);
  },

  async createClient(clientData) {
    return await request(API_ENDPOINTS.clientes, {
      method: "POST",
      body: clientData,
    });
  },

  async updateClient(id_cliente, clientData) {
    return await request(
      `${API_ENDPOINTS.clientes}?id=${encodeURIComponent(id_cliente)}`,
      {
        method: "PUT",
        body: clientData,
      },
    );
  },

  // ── Mascotas (tabla: mascotas) ─────────────────────────────────────────
  async getPets(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.mascotas}?${queryString}`
      : API_ENDPOINTS.mascotas;
    return await request(url);
  },

  async createPet(petData) {
    return await request(API_ENDPOINTS.mascotas, {
      method: "POST",
      body: petData,
    });
  },

  async updatePet(id_mascota, petData) {
    if (petData instanceof FormData) {
      return await request(
        `${API_ENDPOINTS.mascotas}?id=${encodeURIComponent(id_mascota)}&_method=PUT`,
        {
          method: "POST",
          body: petData,
        },
      );
    }
    return await request(
      `${API_ENDPOINTS.mascotas}?id=${encodeURIComponent(id_mascota)}`,
      {
        method: "PUT",
        body: petData,
      },
    );
  },

  // ── Profesionales (tabla: profesionales) ──────────────────────────────
  async getProfessionals(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.profesionales}?${queryString}`
      : API_ENDPOINTS.profesionales;
    return await request(url);
  },

  async createProfessional(professionalData) {
    return await request(API_ENDPOINTS.profesionales, {
      method: "POST",
      body: professionalData,
    });
  },

  async updateProfessional(id_profesional, professionalData) {
    return await request(
      `${API_ENDPOINTS.profesionales}?id=${encodeURIComponent(id_profesional)}`,
      {
        method: "PUT",
        body: professionalData,
      },
    );
  },

  async toggleProfessionalStatus(id_profesional, activo) {
    return await request(
      `${API_ENDPOINTS.profesionales}?id=${encodeURIComponent(id_profesional)}&action=toggle`,
      {
        method: "PATCH",
        body: { activo: activo ? 1 : 0 },
      },
    );
  },

  // ── Servicios (tabla: servicios) ──────────────────────────────────────
  async getServices(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.servicios}?${queryString}`
      : API_ENDPOINTS.servicios;
    return await request(url);
  },

  async createService(serviceData) {
    return await request(API_ENDPOINTS.servicios, {
      method: "POST",
      body: serviceData,
    });
  },

  async updateService(id_servicio, serviceData) {
    return await request(
      `${API_ENDPOINTS.servicios}?id=${encodeURIComponent(id_servicio)}`,
      {
        method: "PUT",
        body: serviceData,
      },
    );
  },

  async toggleServiceStatus(id_servicio, activo) {
    return await request(
      `${API_ENDPOINTS.servicios}?id=${encodeURIComponent(id_servicio)}&action=toggle`,
      {
        method: "PATCH",
        body: { activo: activo ? 1 : 0 },
      },
    );
  },

  // ── Horarios (tabla: horarios) ────────────────────────────────────────
  async getSchedules(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.horarios}?${queryString}`
      : API_ENDPOINTS.horarios;
    return await request(url);
  },

  async createSchedule(scheduleData) {
    return await request(API_ENDPOINTS.horarios, {
      method: "POST",
      body: scheduleData,
    });
  },

  async updateSchedule(id_horario, scheduleData) {
    return await request(
      `${API_ENDPOINTS.horarios}?id=${encodeURIComponent(id_horario)}`,
      {
        method: "PUT",
        body: scheduleData,
      },
    );
  },

  async deleteSchedule(id_horario) {
    return await request(
      `${API_ENDPOINTS.horarios}?id=${encodeURIComponent(id_horario)}`,
      {
        method: "DELETE",
      },
    );
  },

  async toggleScheduleStatus(id_horario, activo) {
    return await request(
      `${API_ENDPOINTS.horarios}?id=${encodeURIComponent(id_horario)}&action=toggle`,
      {
        method: "PATCH",
        body: { activo: activo ? 1 : 0 },
      },
    );
  },

  // ── Usuarios (tabla: usuarios) ────────────────────────────────────────
  async getUsers(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.usuarios}?${queryString}`
      : API_ENDPOINTS.usuarios;
    return await request(url);
  },

  async createUser(userData) {
    return await request(API_ENDPOINTS.usuarios, {
      method: "POST",
      body: userData,
    });
  },

  async updateUser(id_usuario, userData) {
    return await request(
      `${API_ENDPOINTS.usuarios}?id=${encodeURIComponent(id_usuario)}`,
      {
        method: "PUT",
        body: userData,
      },
    );
  },

  async toggleUserStatus(id_usuario, activo) {
    return await request(
      `${API_ENDPOINTS.usuarios}?id=${encodeURIComponent(id_usuario)}&action=toggle`,
      {
        method: "POST",
        body: { action: "toggle", activo: activo ? 1 : 0 },
      },
    );
  },

  // ── Opiniones (tabla: opiniones) ──────────────────────────────────────
  async getOpinions(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.opiniones}?${queryString}`
      : API_ENDPOINTS.opiniones;
    return await request(url);
  },

  async updateOpinion(id_opinion, opinionData) {
    return await request(
      `${API_ENDPOINTS.opiniones}?id=${encodeURIComponent(id_opinion)}`,
      {
        method: "PATCH",
        body: opinionData,
      },
    );
  },

  // ── Mensajes de Contacto (tabla: mensajes_contacto) ───────────────────
  async getMessages(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.mensajes}?${queryString}`
      : API_ENDPOINTS.mensajes;
    return await request(url);
  },

  async getMessageById(id_mensaje) {
    return await request(
      `${API_ENDPOINTS.mensajes}?id=${encodeURIComponent(id_mensaje)}`,
    );
  },

  async updateMessageStatus(id_mensaje, estado) {
    return await request(
      `${API_ENDPOINTS.mensajes}?id=${encodeURIComponent(id_mensaje)}`,
      {
        method: "PATCH",
        body: { estado },
      },
    );
  },

  // ── Solicitudes de Reposición (tabla: solicitudes_reposicion) ────────
  async getReplenishmentRequests(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.solicitudes}?${queryString}`
      : API_ENDPOINTS.solicitudes;
    return await request(url);
  },

  async getReplenishmentRequestById(id_solicitud) {
    return await request(
      `${API_ENDPOINTS.solicitudes}?id=${encodeURIComponent(id_solicitud)}`,
    );
  },

  async resolveReplenishmentRequest(id_solicitud, accion) {
    return await request(API_ENDPOINTS.solicitudes, {
      method: "PATCH",
      body: {
        id_solicitud: parseInt(id_solicitud, 10),
        accion: String(accion).toLowerCase().trim(),
      },
    });
  },

  async approveReplenishmentRequest(id_solicitud) {
    return await this.resolveReplenishmentRequest(id_solicitud, "aprobar");
  },

  async rejectReplenishmentRequest(id_solicitud) {
    return await this.resolveReplenishmentRequest(id_solicitud, "rechazar");
  },

  // ── Catálogo de Productos (tabla: productos) ─────────────────────────
  async getProducts(params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString
      ? `${API_ENDPOINTS.productos}?${queryString}`
      : API_ENDPOINTS.productos;
    return await request(url);
  },

  async getProductById(id_producto) {
    return await request(
      `${API_ENDPOINTS.productos}?id=${encodeURIComponent(id_producto)}`,
    );
  },

  async createProduct(productData) {
    return await request(API_ENDPOINTS.productos, {
      method: "POST",
      body: productData,
    });
  },

  async updateProduct(id_producto, productData) {
    return await request(API_ENDPOINTS.productos, {
      method: "PUT",
      body: { ...productData, id_producto: parseInt(id_producto, 10) },
    });
  },

  async toggleProductStatus(id_producto, estado = null) {
    const body = { id_producto: parseInt(id_producto, 10) };
    if (estado) body.estado = estado;
    return await request(API_ENDPOINTS.productos, {
      method: "PATCH",
      body,
    });
  },
};

// ==========================================================================
// 4. Estado de la Interfaz (UI State)
// ==========================================================================
const AdminUI = {
  currentModule: "dashboard",
  searchQuery: "",
  filters: {},
  reportFilters: {
    fecha_desde: "",
    fecha_hasta: "",
  },

  // Cache de sesion de los datos recibidos de la API
  activeData: {
    citas: [],
    clientes: [],
    mascotas: [],
    profesionales: [],
    servicios: [],
    horarios: [],
    usuarios: [],
    solicitudes: [],
    productos: [],
    opiniones: [],
    mensajes: [],
    dashboard: null,
    reportes: null,
  },
};

// ==========================================================================
const VALID_MODULES = [
  "dashboard",
  "citas",
  "clientes",
  "mascotas",
  "profesionales",
  "servicios",
  "horarios",
  "usuarios",
  "solicitudes",
  "inventario",
  "productos",
  "opiniones",
  "mensajes",
  "reportes",
  "configuracion",
];

// ==========================================================================
// 5. Inicializacion del Aplicativo
// ==========================================================================
function syncSidebarActive(moduleName) {
  let target = (moduleName || "").trim().toLowerCase();
  if (target === "productos" || target === "inventario") {
    target = "solicitudes";
  }
  const navItems = document.querySelectorAll(".admin-nav-item[data-module]");
  navItems.forEach((item) => {
    const itemMod = (item.getAttribute("data-module") || "")
      .trim()
      .toLowerCase();
    if (itemMod === target) {
      item.classList.add("active");
    } else {
      item.classList.remove("active");
    }
  });
}

let adminUsuarioSesion = null;

/**
 * 5.1 Verificación de Sesión de Administrador
 * Garantiza que el usuario esté autenticado con id_rol === 1 antes de cargar módulos.
 */
async function verificarSesionAdmin() {
  try {
    const response = await fetch("backend/auth/session.php", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (!response.ok) {
      window.location.href = "login.html";
      return false;
    }

    const res = await response.json();
    if (!res.success || !res.autenticado || Number(res.id_rol) !== 1) {
      window.location.href = "login.html";
      return false;
    }

    adminUsuarioSesion = res.data || {};
    cargarIdentidadAdmin(adminUsuarioSesion);
    if (document.body) {
      document.body.classList.remove("panel-preload-hidden");
    }
    return true;
  } catch (err) {
    console.error("[PetLand] Error al verificar sesión de administrador:", err);
    window.location.href = "login.html";
    return false;
  }
}

/**
 * 5.2 Dinamizar Identidad del Administrador en DOM
 * Actualiza el avatar, nombre y correo en sidebar y topbar con los datos de la sesión activa.
 */
function cargarIdentidadAdmin(data) {
  if (!data) return;
  const nombre = data.nombre || "Danilo";
  const apellido = data.apellido || "Arias";
  const email = data.email || data.correo || "admin@petland.cl";
  const nombreCompleto = (nombre + " " + apellido).trim() || "Danilo Arias";

  const iniciales = (
    (nombre.charAt(0) || "D") + (apellido.charAt(0) || "A")
  ).toUpperCase();

  // Sidebar identity
  const sidebarAvatar = document.querySelector(".admin-user-avatar");
  if (sidebarAvatar) sidebarAvatar.textContent = iniciales;

  document.querySelectorAll(".admin-user-name").forEach((el) => {
    el.textContent = nombreCompleto;
  });

  const sidebarRole = document.querySelector(".admin-user-role");
  if (sidebarRole) sidebarRole.textContent = email;

  // Topbar welcome greeting (saludo neutro dinámico)
  const welcomeMsg = document.getElementById("admin-welcome-msg");
  if (welcomeMsg) {
    welcomeMsg.innerHTML = `Hola, <strong class="admin-user-name" id="admin-topbar-user-name">${escapeHtml(nombreCompleto)}</strong>`;
  }

  // Topbar chip identity
  const chipAvatar = document.querySelector(".admin-user-chip-avatar");
  if (chipAvatar) chipAvatar.textContent = iniciales;

  const chipName = document.querySelector(".admin-user-chip-name");
  if (chipName) chipName.textContent = nombreCompleto;
}

/**
 * 5.3 Cierre de Sesión Seguro
 * Destruye la sesión en el servidor PHP y redirige al login.
 */
async function handleAdminLogout(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  try {
    await fetch("backend/auth/logout.php", {
      method: "POST",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });
  } catch (e) {
    console.warn("Error al cerrar sesión:", e);
  } finally {
    window.location.href = "login.html";
  }
}

// ── GESTIÓN Y PERSISTENCIA DEL SCROLL PARA RECARGAS CON F5 EN PANEL ADMIN ──
let scrollSaveTimerAdmin = null;
window.addEventListener(
  "scroll",
  () => {
    if (isRestoringScrollAdmin) return;
    if (scrollSaveTimerAdmin) clearTimeout(scrollSaveTimerAdmin);
    scrollSaveTimerAdmin = setTimeout(() => {
      if (isRestoringScrollAdmin) return;
      try {
        const y = window.scrollY || window.pageYOffset || 0;
        sessionStorage.setItem("petland_admin_scroll_y", String(y));
      } catch (e) {}
    }, 50);
  },
  { passive: true },
);

function guardarEstadoAdminAntesDeSalir() {
  if (isRestoringScrollAdmin) return;
  try {
    const mod =
      AdminUI.currentModule || window.__PETLAND_ADMIN_INIT_MOD__ || "dashboard";
    sessionStorage.setItem("petland_admin_active_section", mod);
    sessionStorage.setItem("petland_admin_module", mod);
    localStorage.setItem("petland_admin_module", mod);
    const y = window.scrollY || window.pageYOffset || 0;
    sessionStorage.setItem("petland_admin_scroll_y", String(y));
  } catch (e) {}
}

window.addEventListener("pagehide", guardarEstadoAdminAntesDeSalir);
window.addEventListener("beforeunload", guardarEstadoAdminAntesDeSalir);

function restaurarScrollAdmin() {
  try {
    const saved = sessionStorage.getItem("petland_admin_scroll_y");
    const targetY =
      saved !== null && !isNaN(Number(saved))
        ? Math.max(0, parseInt(saved, 10))
        : 0;

    if (targetY > 0) {
      window.scrollTo({ top: targetY, behavior: "instant" });
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }

    const f5Style = document.getElementById("petland-admin-f5-style");
    if (f5Style) f5Style.remove();

    setTimeout(() => {
      if (targetY > 0) {
        window.scrollTo({ top: targetY, behavior: "instant" });
      }
      isRestoringScrollAdmin = false;
    }, 50);
  } catch (e) {
    isRestoringScrollAdmin = false;
  }
}
window.restaurarScrollAdmin = restaurarScrollAdmin;

document.addEventListener("DOMContentLoaded", async () => {
  // Inicialización inmediata de listeners de interfaz (sidebar, navegación, modales)
  // para que los clics funcionen de forma instantánea sin depender de la latencia de red.
  initSidebar();
  initNavigation();
  initGlobalSearch();
  initNotificationCenter();
  initModalSystem();

  // Hash listener para navegación con historial
  window.addEventListener("hashchange", () => {
    const rHash = (window.location.hash || "")
      .replace(/^#/, "")
      .replace(/^seccion-/, "")
      .trim()
      .toLowerCase();
    if (rHash && VALID_MODULES.includes(rHash)) {
      navegarASeccion(rHash);
    }
  });

  const autenticado = await verificarSesionAdmin();
  if (!autenticado) return;

  let initialModule = "dashboard";
  try {
    const hashModule = window.location.hash
      ? window.location.hash
          .replace(/^#/, "")
          .replace(/^seccion-/, "")
          .trim()
          .toLowerCase()
      : null;
    const storedModule =
      sessionStorage.getItem("petland_admin_active_section") ||
      sessionStorage.getItem("petland_admin_module") ||
      localStorage.getItem("petland_admin_module");

    if (
      window.__PETLAND_ADMIN_INIT_MOD__ &&
      VALID_MODULES.includes(window.__PETLAND_ADMIN_INIT_MOD__)
    ) {
      initialModule = window.__PETLAND_ADMIN_INIT_MOD__;
    } else if (hashModule && VALID_MODULES.includes(hashModule)) {
      initialModule = hashModule;
    } else if (storedModule && VALID_MODULES.includes(storedModule)) {
      initialModule = storedModule;
    }
  } catch (e) {
    console.warn("Error al leer módulo inicial:", e);
  }

  syncSidebarActive(initialModule);
  fetchNotifications();
  const loadPromise = loadModule(initialModule, false, false);
  if (loadPromise) {
    try {
      await loadPromise;
    } catch (e) {}
  }
  restaurarScrollAdmin();
});

// ==========================================================================
// 6. Sidebar, Contador de Citas y Responsive
// ==========================================================================
async function updateSidebarCitasCount(count) {
  const badge =
    document.getElementById("sidebar-citas-badge") ||
    document.querySelector('.admin-nav-item[data-module="citas"] .nav-pill');
  if (!badge) return;

  if (count !== undefined && count !== null && !isNaN(Number(count))) {
    badge.textContent = String(count);
    badge.style.display = "inline-flex";
    return;
  }

  try {
    const rawCitas = await ApiService.getAppointments();
    const citas = ensureArray(rawCitas);
    AdminUI.activeData.citas = citas;
    badge.textContent = String(citas.length);
    badge.style.display = "inline-flex";
  } catch (e) {
    if (AdminUI.activeData.citas && Array.isArray(AdminUI.activeData.citas)) {
      badge.textContent = String(AdminUI.activeData.citas.length);
      badge.style.display = "inline-flex";
    }
  }
}

async function actualizarBadgeMensajesPendientes(mensajesList) {
  const badge =
    document.getElementById("sidebar-mensajes-badge") ||
    document.querySelector('.admin-nav-item[data-module="mensajes"] .nav-pill');
  if (!badge) return;

  if (Array.isArray(mensajesList)) {
    const pendientes = mensajesList.filter(
      (m) => String(m.estado || "").toLowerCase() === "pendiente",
    ).length;
    if (pendientes > 0) {
      badge.textContent = String(pendientes);
      badge.style.display = "inline-flex";
    } else {
      badge.textContent = "0";
      badge.style.display = "none";
    }
    return;
  }

  try {
    const rawMensajes = await ApiService.getMessages();
    const mensajes = ensureArray(rawMensajes);
    AdminUI.activeData.mensajes = mensajes;
    const pendientes = mensajes.filter(
      (m) => String(m.estado || "").toLowerCase() === "pendiente",
    ).length;
    if (pendientes > 0) {
      badge.textContent = String(pendientes);
      badge.style.display = "inline-flex";
    } else {
      badge.textContent = "0";
      badge.style.display = "none";
    }
  } catch (e) {
    if (
      AdminUI.activeData.mensajes &&
      Array.isArray(AdminUI.activeData.mensajes)
    ) {
      const pendientes = AdminUI.activeData.mensajes.filter(
        (m) => String(m.estado || "").toLowerCase() === "pendiente",
      ).length;
      if (pendientes > 0) {
        badge.textContent = String(pendientes);
        badge.style.display = "inline-flex";
      } else {
        badge.style.display = "none";
      }
    }
  }
}

function initSidebar() {
  const sidebar = document.getElementById("admin-sidebar");
  const toggleBtn = document.getElementById("admin-sidebar-toggle");
  const overlay = document.getElementById("admin-sidebar-overlay");

  if (toggleBtn && sidebar) {
    toggleBtn.addEventListener("click", () => {
      sidebar.classList.toggle("open");
      if (overlay) overlay.classList.toggle("open");
    });
  }

  if (overlay) {
    overlay.addEventListener("click", () => {
      sidebar.classList.remove("open");
      overlay.classList.remove("open");
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebar && sidebar.classList.contains("open")) {
      sidebar.classList.remove("open");
      if (overlay) overlay.classList.remove("open");
    }
  });

  window.addEventListener(
    "resize",
    () => {
      if (window.innerWidth > 900 && sidebar) {
        sidebar.classList.remove("open");
        if (overlay) overlay.classList.remove("open");
      }
    },
    { passive: true },
  );

  updateSidebarCitasCount();
  actualizarBadgeMensajesPendientes();
  if (typeof startAdminContactMessagesPolling === "function") {
    startAdminContactMessagesPolling();
  }

  const logoutBtn = document.querySelector(".admin-logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", handleAdminLogout);
  }
}

// ==========================================================================
// 7. Router SPA y Navegacion
// ==========================================================================
/**
 * 7.1 Enrutador de Navegación Universal SPA (Admin)
 * Soporta nombres de módulo directos ("reportes", "citas"), IDs ("seccion-reportes"),
 * hashes ("#reportes"), elementos del DOM y eventos de clic.
 */
function navegarASeccion(target, event) {
  if (event) {
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (typeof event.stopPropagation === "function") event.stopPropagation();
  }

  isRestoringScrollAdmin = false;

  let raw = "";
  if (typeof target === "string") {
    raw = target;
  } else if (target && target.getAttribute) {
    raw =
      target.getAttribute("data-module") ||
      target.getAttribute("data-section") ||
      target.getAttribute("href") ||
      "";
  }

  let cleanModule = String(raw || "")
    .replace(/^#/, "")
    .replace(/^seccion-/, "")
    .replace(/^nav-item-/, "")
    .replace(/^admin-/, "")
    .trim()
    .toLowerCase();

  if (!VALID_MODULES.includes(cleanModule)) {
    cleanModule = "dashboard";
  }

  const sidebar = document.getElementById("admin-sidebar");
  const overlay = document.getElementById("admin-sidebar-overlay");
  if (sidebar && sidebar.classList.contains("open")) {
    sidebar.classList.remove("open");
  }
  if (overlay && overlay.classList.contains("open")) {
    overlay.classList.remove("open");
  }

  return loadModule(cleanModule, false, true);
}

function initNavigation() {
  const navItems = document.querySelectorAll(
    ".admin-nav-item[data-module], .admin-nav-item[href]",
  );

  navItems.forEach((item) => {
    item.addEventListener("click", (e) => {
      const targetModule =
        item.getAttribute("data-module") || item.getAttribute("href");
      if (targetModule) {
        navegarASeccion(targetModule, e);
      }
    });
  });
}

function updateBreadcrumb(moduleName, title) {
  const breadcrumbEl = document.getElementById("admin-topbar-breadcrumb");
  const titleEl = document.getElementById("admin-topbar-title");
  if (breadcrumbEl) breadcrumbEl.textContent = `Pet Land / ${moduleName}`;
  if (titleEl) titleEl.textContent = title;
}

function loadModule(moduleName, keepSearch = false, isManualClick = false) {
  if (!VALID_MODULES.includes(moduleName)) {
    moduleName = "dashboard";
  }

  if (AdminUI.currentModule !== moduleName && !keepSearch) {
    AdminUI.searchQuery = "";
  }

  AdminUI.currentModule = moduleName;

  try {
    sessionStorage.setItem("petland_admin_active_section", moduleName);
    sessionStorage.setItem("petland_admin_module", moduleName);
    localStorage.setItem("petland_admin_module", moduleName);
    if (window.location.hash !== `#${moduleName}`) {
      history.replaceState(null, "", `#${moduleName}`);
    }
  } catch (e) {
    console.warn("Error guardando petland_admin_module en storage:", e);
  }

  // Sincronizar clase active en el menu lateral
  syncSidebarActive(moduleName);

  if (isManualClick) {
    isRestoringScrollAdmin = false;
    const f5Style = document.getElementById("petland-admin-f5-style");
    if (f5Style) f5Style.remove();
    window.scrollTo({ top: 0, behavior: "instant" });
    try {
      sessionStorage.setItem("petland_admin_scroll_y", "0");
    } catch (e) {}
  }

  const globalSearchInput = document.getElementById(
    "admin-global-search-input",
  );
  if (globalSearchInput && !AdminUI.searchQuery) {
    globalSearchInput.value = "";
  }

  switch (moduleName) {
    case "dashboard":
      updateBreadcrumb("Panel", "INICIO");
      return cargarDashboard();
    case "citas":
      updateBreadcrumb("Agenda", "GESTIÓN DE CITAS");
      return cargarCitas();
    case "clientes":
      updateBreadcrumb("Directorio", "GESTIÓN DE CLIENTES");
      return cargarClientes();
    case "mascotas":
      updateBreadcrumb("Pacientes", "GESTIÓN DE MASCOTAS");
      return cargarMascotas();
    case "profesionales":
      updateBreadcrumb("Equipo", "EQUIPO MÉDICO");
      return cargarProfesionales();
    case "servicios":
      updateBreadcrumb("Catálogo", "SERVICIOS VETERINARIOS");
      return cargarServicios();
    case "horarios":
      updateBreadcrumb("Atención", "HORARIOS DE ATENCIÓN");
      return cargarHorarios();
    case "usuarios":
      updateBreadcrumb("Seguridad", "USUARIOS DEL SISTEMA");
      return cargarUsuarios();
    case "solicitudes":
    case "inventario":
    case "productos":
      updateBreadcrumb("Inventario", "INVENTARIO Y REPOSICIÓN");
      return cargarModuloInventario();
    case "opiniones":
      updateBreadcrumb("Calidad", "OPINIONES Y TESTIMONIOS");
      return cargarOpiniones();
    case "mensajes":
      updateBreadcrumb("Contacto", "MENSAJES DE CONTACTO");
      return cargarMensajes();
    case "reportes":
      updateBreadcrumb("Métricas", "REPORTES Y ESTADÍSTICAS");
      return cargarReportes();
    case "configuracion":
      updateBreadcrumb("Sistema", "CONFIGURACIÓN DEL SISTEMA");
      return cargarConfiguracion();
    default:
      updateBreadcrumb("Panel", "INICIO");
      return cargarDashboard();
  }
}

// ==========================================================================
// 8. Estados de Interfaz Reutilizables (Loading, Empty, Error, Pending)
// ==========================================================================
function renderAdminEditorialHeader({
  hanko = "管理",
  kicker = "管理 ／ PET LAND",
  title = "Panel de administración",
  subtitle = "Gestión general y métricas de Clínica Veterinaria Pet Land",
  artType = "dashboard",
  actionsHtml = "",
}) {
  const artSvgMap = {
    dashboard: `
      <!-- Monte Fuji + Sol naciente + Sakura -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="130" cy="55" r="32" fill="#C63C32" fill-opacity="0.12" stroke="none" />
        <path d="M40 100 L115 35 L145 35 L220 100 Z" stroke="#B28A4A" stroke-width="1.4" />
        <path d="M115 35 L125 48 L135 44 L145 35" fill="none" stroke="#C63C32" stroke-width="1.2" />
        <path d="M10 95 Q 60 70 110 95 T 210 95" stroke="#B28A4A" stroke-width="1" stroke-dasharray="3 3" />
        <circle cx="210" cy="30" r="3" fill="#C63C32" opacity="0.6" />
        <circle cx="225" cy="45" r="2.5" fill="#C63C32" opacity="0.5" />
        <circle cx="195" cy="50" r="2" fill="#C63C32" opacity="0.4" />
      </svg>
    `,
    citas: `
      <!-- Calendario + Sakura + Fuji -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <rect x="150" y="25" width="55" height="50" rx="4" stroke="#B28A4A" stroke-width="1.4" fill="rgba(255,253,248,0.5)" />
        <line x1="150" y1="40" x2="205" y2="40" stroke="#C63C32" stroke-width="1.5" />
        <circle cx="165" cy="52" r="2" fill="#C63C32" />
        <circle cx="178" cy="52" r="2" fill="#B28A4A" />
        <circle cx="190" cy="52" r="2" fill="#B28A4A" />
        <circle cx="165" cy="64" r="2" fill="#B28A4A" />
        <circle cx="178" cy="64" r="2" fill="#C63C32" />
        <path d="M60 95 L110 50 L130 50 L180 95 Z" stroke="#B28A4A" stroke-width="1" opacity="0.4" />
        <circle cx="120" cy="30" r="16" fill="#C63C32" fill-opacity="0.10" stroke="none" />
      </svg>
    `,
    clientes: `
      <!-- Abanico Sensu + Sakura -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <path d="M120 85 L80 40 A60 60 0 0 1 200 40 L160 85 Z" stroke="#B28A4A" stroke-width="1.4" fill="rgba(198,60,50,0.06)" />
        <line x1="140" y1="85" x2="140" y2="25" stroke="#B28A4A" stroke-width="1" />
        <line x1="140" y1="85" x2="110" y2="32" stroke="#B28A4A" stroke-width="1" />
        <line x1="140" y1="85" x2="170" y2="32" stroke="#B28A4A" stroke-width="1" />
        <circle cx="140" cy="85" r="3" fill="#C63C32" />
        <circle cx="215" cy="35" r="3" fill="#C63C32" opacity="0.6" />
        <circle cx="230" cy="50" r="2" fill="#C63C32" opacity="0.5" />
      </svg>
    `,
    mascotas: `
      <!-- Huellas + Sakura + Fuji -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="160" cy="65" r="9" fill="#C63C32" fill-opacity="0.16" stroke="#B28A4A" stroke-width="1.2" />
        <circle cx="148" cy="48" r="4.5" fill="#C63C32" fill-opacity="0.2" stroke="#B28A4A" />
        <circle cx="158" cy="43" r="4.5" fill="#C63C32" fill-opacity="0.2" stroke="#B28A4A" />
        <circle cx="168" cy="48" r="4.5" fill="#C63C32" fill-opacity="0.2" stroke="#B28A4A" />
        <path d="M50 95 L100 55 L120 55 L170 95 Z" stroke="#B28A4A" stroke-width="1" opacity="0.35" />
        <circle cx="110" cy="35" r="14" fill="#C63C32" fill-opacity="0.10" stroke="none" />
      </svg>
    `,
    profesionales: `
      <!-- Monte Fuji + Estetoscopio + Sakura -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="130" cy="50" r="30" fill="#C63C32" fill-opacity="0.12" stroke="none" />
        <path d="M45 95 L115 35 L145 35 L215 95 Z" stroke="#B28A4A" stroke-width="1.4" />
        <path d="M115 35 L125 45 L135 42 L145 35" stroke="#C63C32" stroke-width="1.2" />
        <path d="M175 40 C175 60 195 65 195 78 A8 8 0 0 1 179 78" stroke="#B28A4A" stroke-width="1.2" />
        <circle cx="179" cy="78" r="4" fill="#B28A4A" />
        <circle cx="220" cy="30" r="3" fill="#C63C32" opacity="0.6" />
      </svg>
    `,
    servicios: `
      <!-- Estetoscopio + Pulso clínico + Seigaiha -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <path d="M30 65 L80 65 L90 40 L100 85 L110 55 L120 70 L130 65 L170 65" stroke="#C63C32" stroke-width="1.5" />
        <circle cx="170" cy="65" r="5" fill="#B28A4A" />
        <path d="M180 85 A20 20 0 0 1 220 85" stroke="#B28A4A" stroke-width="1" />
        <path d="M190 85 A10 10 0 0 1 210 85" stroke="#B28A4A" stroke-width="1" />
      </svg>
    `,
    horarios: `
      <!-- Reloj + Seigaiha -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="160" cy="55" r="28" stroke="#B28A4A" stroke-width="1.4" fill="rgba(255,253,248,0.5)" />
        <polyline points="160 38 160 55 174 62" stroke="#C63C32" stroke-width="1.6" stroke-linecap="round" />
        <circle cx="160" cy="55" r="2.5" fill="#C63C32" />
        <path d="M60 90 A25 25 0 0 1 110 90" stroke="#B28A4A" stroke-width="1" opacity="0.4" />
        <path d="M70 90 A15 15 0 0 1 100 90" stroke="#B28A4A" stroke-width="1" opacity="0.4" />
      </svg>
    `,
    usuarios: `
      <!-- Silueta humana + Sakura -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="150" cy="40" r="14" stroke="#B28A4A" stroke-width="1.4" fill="rgba(198,60,50,0.08)" />
        <path d="M125 85 C125 68 135 60 150 60 C165 60 175 68 175 85" stroke="#B28A4A" stroke-width="1.4" />
        <circle cx="195" cy="35" r="3" fill="#C63C32" opacity="0.6" />
        <circle cx="210" cy="50" r="2" fill="#C63C32" opacity="0.5" />
      </svg>
    `,
    solicitudes: `
      <!-- Caja de medicamentos / Insumos de Farmacia + Flor de Sakura -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <rect x="145" y="32" width="64" height="48" rx="4" stroke="#B28A4A" stroke-width="1.4" fill="rgba(255,253,248,0.5)" />
        <line x1="145" y1="48" x2="209" y2="48" stroke="#C63C32" stroke-width="1.4" />
        <line x1="177" y1="32" x2="177" y2="80" stroke="#B28A4A" stroke-width="1.2" stroke-dasharray="3 3" />
        <circle cx="177" cy="48" r="3" fill="#C63C32" />
        <path d="M45 95 L95 55 L115 55 L165 95 Z" stroke="#B28A4A" stroke-width="1" opacity="0.35" />
        <circle cx="105" cy="35" r="14" fill="#C63C32" fill-opacity="0.10" stroke="none" />
        <circle cx="225" cy="38" r="3" fill="#C63C32" opacity="0.6" />
        <circle cx="238" cy="52" r="2" fill="#C63C32" opacity="0.4" />
      </svg>
    `,
    opiniones: `
      <!-- Abanico + Flores Sakura -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <path d="M140 85 L105 45 A50 50 0 0 1 205 45 L170 85 Z" stroke="#B28A4A" stroke-width="1.3" fill="rgba(178,138,74,0.08)" />
        <circle cx="155" cy="50" r="2.5" fill="#C63C32" />
        <circle cx="215" cy="40" r="3" fill="#C63C32" opacity="0.6" />
        <circle cx="230" cy="55" r="2" fill="#C63C32" opacity="0.4" />
      </svg>
    `,
    mensajes: `
      <!-- Carta / Bandeja de entrada + Sakura + Sol naciente -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <rect x="140" y="32" width="70" height="48" rx="4" stroke="#B28A4A" stroke-width="1.4" fill="rgba(255,253,248,0.5)" />
        <polyline points="140 34 175 58 210 34" stroke="#C63C32" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="175" cy="58" r="2.5" fill="#C63C32" />
        <path d="M45 95 L95 55 L115 55 L165 95 Z" stroke="#B28A4A" stroke-width="1" opacity="0.35" />
        <circle cx="105" cy="35" r="14" fill="#C63C32" fill-opacity="0.10" stroke="none" />
        <circle cx="225" cy="40" r="3" fill="#C63C32" opacity="0.6" />
        <circle cx="238" cy="55" r="2" fill="#C63C32" opacity="0.4" />
      </svg>
    `,
    reportes: `
      <!-- Gráfico + Sol naciente -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="165" cy="45" r="28" fill="#C63C32" fill-opacity="0.12" stroke="none" />
        <line x1="80" y1="85" x2="200" y2="85" stroke="#B28A4A" stroke-width="1.2" />
        <rect x="95" y="55" width="16" height="30" fill="rgba(178,138,74,0.3)" stroke="#B28A4A" />
        <rect x="120" y="40" width="16" height="45" fill="rgba(198,60,50,0.3)" stroke="#C63C32" />
        <rect x="145" y="30" width="16" height="55" fill="rgba(101,116,90,0.3)" stroke="#65745A" />
        <rect x="170" y="45" width="16" height="40" fill="rgba(178,138,74,0.3)" stroke="#B28A4A" />
      </svg>
    `,
    configuracion: `
      <!-- Engranaje + Seigaiha + Fuji -->
      <svg class="admin-header-art-svg" viewBox="0 0 260 110" fill="none" stroke="#B28A4A" stroke-width="1.2" aria-hidden="true">
        <circle cx="155" cy="55" r="22" stroke="#B28A4A" stroke-width="1.4" stroke-dasharray="4 2" />
        <circle cx="155" cy="55" r="9" stroke="#C63C32" stroke-width="1.4" fill="rgba(198,60,50,0.12)" />
        <path d="M50 95 L95 60 L115 60 L160 95 Z" stroke="#B28A4A" stroke-width="1" opacity="0.35" />
      </svg>
    `,
  };

  const artSvg = artSvgMap[artType] || artSvgMap.dashboard;

  return `
    <div class="admin-module-header admin-module-header-${artType}">
        <div class="admin-module-title-area">
            <div class="admin-header-kicker">
                <span class="admin-hanko-seal" title="Sello oficial">${escapeHtml(hanko)}</span>
                <span class="admin-kicker-text">${escapeHtml(kicker)}</span>
            </div>
            <h2 class="admin-header-title">${escapeHtml(title)}</h2>
            <div class="admin-header-divider-vermilion" aria-hidden="true"></div>
            <p class="admin-header-subtitle">${escapeHtml(subtitle)}</p>
        </div>
        ${
          actionsHtml
            ? `<div class="admin-module-controls">${actionsHtml}</div>`
            : ""
        }
        <div class="admin-header-art-wrap" aria-hidden="true">
            ${artSvg}
        </div>
    </div>
  `;
}

function renderLoadingState(text = "Cargando información...") {
  return `
        <div class="admin-state-container loading">
            <div class="admin-spinner"></div>
            <div class="admin-state-hanko-sub">Pet Land · 読込中</div>
            <p>${escapeHtml(text)}</p>
        </div>
    `;
}

function renderEmptyState(
  title = "Sin registros",
  text = "No se encontraron registros que coincidan con la búsqueda o filtros.",
) {
  return `
        <div class="admin-state-container empty">
            <div class="admin-state-icon-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="12" cy="12" r="10"/><path d="M8 12h8"/><path d="M12 8v8"/>
                </svg>
            </div>
            <div class="admin-state-hanko-tag">無記録 ／ REGISTRO</div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(text)}</p>
        </div>
    `;
}

function renderErrorState(text = "No fue posible cargar la información.") {
  return `
        <div class="admin-state-container error">
            <div class="admin-state-icon-box" style="border-color:rgba(198,60,50,0.3)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:var(--color-vermilion)">
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
            </div>
            <div class="admin-state-hanko-tag" style="background:rgba(198,60,50,0.1);color:var(--color-vermilion)">接続障害 ／ ERROR</div>
            <h3>Error de conexión con el servidor</h3>
            <p>${escapeHtml(text)}</p>
            <button class="admin-btn admin-btn-outline" onclick="loadModule('${AdminUI.currentModule}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                Reintentar
            </button>
        </div>
    `;
}

function renderPendingModule(moduloNombre, descripcion) {
  return `
        ${renderAdminEditorialHeader({
          hanko: "準備",
          kicker: "管理 ／ PET LAND",
          title: moduloNombre,
          subtitle: descripcion,
          artType: "dashboard",
        })}
        <div class="admin-card">
            <div class="admin-state-container empty" style="padding:48px 24px">
                <div class="admin-state-icon-box">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:var(--color-gold)">
                        <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
                    </svg>
                </div>
                <div class="admin-state-hanko-tag">開発中 ／ PENDIENTE</div>
                <h3>Módulo pendiente de conexión</h3>
                <p style="max-width:520px;margin:8px auto 0;color:var(--color-muted)">
                    La tabla correspondiente a este módulo no está definida actualmente en la base de datos <code>pet_land</code>. Estará disponible cuando se implemente en el backend PHP.
                </p>
            </div>
        </div>
    `;
}

// ==========================================================================
// 9. Controladores de Renderizado de Módulos
/* ── 9.1 Cargar Dashboard (RF-11) ── */
async function cambiarPeriodoDashboard(periodo) {
  AdminUI.dashboardPeriodo = periodo;

  const selector = document.querySelector(".admin-period-selector");
  const citasValEl = document.getElementById("dash-kpi-citas-val");
  const ingresosValEl = document.getElementById("dash-kpi-ingresos-val");
  const citasTitleEl = document.getElementById("dash-kpi-citas-title");
  const ingresosTitleEl = document.getElementById("dash-kpi-ingresos-title");

  // Si el dashboard ya está montado en el DOM, actualizamos solo los datos de forma reactiva sin parpadeo
  if (selector && citasValEl && ingresosValEl) {
    // 1. Marcar pestaña activa inmediatamente
    selector.querySelectorAll(".admin-period-btn").forEach((btn) => {
      const isSelected =
        btn.getAttribute("data-period") === periodo ||
        (btn.getAttribute("onclick") || "").includes(`'${periodo}'`);
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
    });

    // 2. Transición suave en los valores numéricos
    citasValEl.style.opacity = "0.35";
    ingresosValEl.style.opacity = "0.35";
    const donutBox = document.getElementById("dash-donut-container");
    const topServBox = document.getElementById("dash-topserv-container");
    const medicosBox = document.getElementById("dash-medicos-container");
    if (donutBox) donutBox.style.opacity = "0.35";
    if (topServBox) topServBox.style.opacity = "0.35";
    if (medicosBox) medicosBox.style.opacity = "0.35";

    try {
      const dashboardData = await ApiService.getDashboard(periodo);
      AdminUI.activeData.dashboard = dashboardData || {};

      const periodoLabel =
        dashboardData?.periodo_label ||
        (periodo === "hoy"
          ? "Hoy"
          : periodo === "semana"
            ? "Últimos 7 días"
            : periodo === "mes"
              ? "Este mes"
              : "Histórico");

      const kpis = dashboardData?.kpis || {
        citas_periodo: dashboardData?.stats?.citasHoy ?? 0,
        ingresos_formateados: dashboardData?.stats?.ingresosPeriodo ?? "$0",
        total_pacientes: dashboardData?.stats?.totalMascotas ?? 0,
        profesionales_activos: dashboardData?.stats?.profesionalesActivos ?? 0,
      };

      const distribucionEstados = ensureArray(
        dashboardData?.distribucion_estados,
      );
      const topServicios = ensureArray(dashboardData?.top_servicios);
      const actividadProfesionales = ensureArray(
        dashboardData?.actividad_profesionales,
      );

      // 3. Actualizar textos y valores de KPIs
      if (citasTitleEl) citasTitleEl.textContent = `Citas (${periodoLabel})`;
      if (ingresosTitleEl)
        ingresosTitleEl.textContent = `Ingresos (${periodoLabel})`;
      citasValEl.textContent = escapeHtml(kpis.citas_periodo);
      ingresosValEl.textContent = escapeHtml(kpis.ingresos_formateados);

      // 4. Actualizar gráficos analíticos
      if (donutBox) {
        donutBox.innerHTML = renderDonutEstadosSvg(
          distribucionEstados,
          kpis.citas_periodo,
        );
        const donutKicker = document.getElementById("dash-donut-kicker");
        if (donutKicker) donutKicker.textContent = `ESTADOS ／ ${periodoLabel}`;
        const donutBadge = document.getElementById("dash-donut-count-badge");
        if (donutBadge)
          donutBadge.textContent = `${kpis.citas_periodo} registradas`;
      }

      if (topServBox) {
        topServBox.innerHTML = renderTopServiciosBars(topServicios);
        const topServKicker = document.getElementById("dash-topserv-kicker");
        if (topServKicker)
          topServKicker.textContent = `DEMANDA ／ ${periodoLabel}`;
      }

      if (medicosBox) {
        medicosBox.innerHTML = renderActividadProfesionales(
          actividadProfesionales,
        );
        const medKicker = document.getElementById("dash-medicos-kicker");
        if (medKicker) medKicker.textContent = `MÉDICOS ／ ${periodoLabel}`;
        const medBadge = document.getElementById("dash-medicos-count-badge");
        if (medBadge)
          medBadge.textContent = `${actividadProfesionales.length} profesionales`;
      }

      updateSidebarCitasCount();
    } catch (err) {
      console.error(
        "[PetLand] Error al actualizar período del dashboard:",
        err,
      );
      showToast("Error al actualizar datos del período seleccionado.", "error");
    } finally {
      citasValEl.style.opacity = "1";
      ingresosValEl.style.opacity = "1";
      if (donutBox) donutBox.style.opacity = "1";
      if (topServBox) topServBox.style.opacity = "1";
      if (medicosBox) medicosBox.style.opacity = "1";
    }
    return;
  }

  await cargarDashboard(periodo);
}

function renderDonutEstadosSvg(distribucionEstados, totalCitas) {
  const total = Number(totalCitas) || 0;
  if (total === 0) {
    return `
      <div class="admin-donut-layout" style="justify-content: center; min-height: 220px; align-items: center;">
        <div class="admin-donut-svg-box">
          <svg viewBox="0 0 180 180" width="160" height="160" role="img" aria-label="Sin citas registradas en este período">
            <circle cx="90" cy="90" r="68" fill="none" stroke="var(--color-suna-light)" stroke-width="20"/>
            <text x="90" y="86" text-anchor="middle" font-family="var(--font-serif)" font-size="24" font-weight="700" fill="var(--color-sumi)">0</text>
            <text x="90" y="104" text-anchor="middle" font-size="11" font-weight="600" fill="var(--color-muted)" text-transform="uppercase" letter-spacing="0.5">Sin citas</text>
          </svg>
        </div>
        <div style="font-size: 0.85rem; color: var(--color-muted); text-align: center; max-width: 220px;">
          No se registran citas en el período seleccionado.
        </div>
      </div>
    `;
  }

  const radius = 68;
  const circumference = 2 * Math.PI * radius; // ~427.256
  let cumulativeOffset = 0;

  const activeSlices = distribucionEstados.filter(
    (d) => Number(d.cantidad) > 0,
  );

  const circlesSvg = activeSlices
    .map((d) => {
      const qty = Number(d.cantidad);
      const dashLength = (qty / total) * circumference;
      const gapLength = circumference - dashLength;
      const strokeOffset = -cumulativeOffset;
      cumulativeOffset += dashLength;

      return `<circle cx="90" cy="90" r="${radius}" fill="none" stroke="${escapeHtml(d.color)}" stroke-width="20" stroke-dasharray="${dashLength.toFixed(2)} ${gapLength.toFixed(2)}" stroke-dashoffset="${strokeOffset.toFixed(2)}" stroke-linecap="butt" transform="rotate(-90 90 90)" aria-label="${escapeHtml(d.label)}: ${qty} (${d.porcentaje}%)"/>`;
    })
    .join("");

  return `
    <div class="admin-donut-layout">
      <div class="admin-donut-svg-box">
        <svg viewBox="0 0 180 180" width="160" height="160" role="img" aria-label="Gráfico Donut: Distribución de ${total} citas por estado">
          <circle cx="90" cy="90" r="${radius}" fill="none" stroke="var(--color-suna-light)" stroke-width="20"/>
          ${circlesSvg}
          <text x="90" y="84" text-anchor="middle" font-family="var(--font-serif)" font-size="26" font-weight="700" fill="var(--color-sumi)">${total}</text>
          <text x="90" y="102" text-anchor="middle" font-size="11" font-weight="700" fill="var(--color-muted)" text-transform="uppercase" letter-spacing="0.5">Total citas</text>
        </svg>
      </div>
      <div class="admin-donut-legend">
        ${distribucionEstados
          .map((d) => {
            const qty = Number(d.cantidad);
            return `
            <div class="admin-donut-legend-item ${qty === 0 ? "muted-item" : ""}">
              <div class="admin-donut-legend-left">
                <span class="admin-donut-dot" style="background: ${escapeHtml(d.color)};"></span>
                <span class="admin-donut-legend-name">${escapeHtml(d.label)}</span>
              </div>
              <div class="admin-donut-legend-right">
                <strong>${qty}</strong>
                <span class="admin-donut-pct">(${d.porcentaje}%)</span>
              </div>
            </div>
          `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function renderTopServiciosBars(topServicios) {
  if (!topServicios || topServicios.length === 0) {
    return `
      <div style="padding: 28px 16px; text-align: center; color: var(--color-muted); background: var(--color-washi-light); border-radius: var(--radius-sm); border: 1px dashed var(--color-suna);">
        <p style="font-size: 0.88rem; font-weight: 600;">No hay servicios registrados en este período.</p>
      </div>
    `;
  }

  return `
    <div class="admin-top-srv-list">
      ${topServicios
        .map((s, idx) => {
          const rank = idx + 1;
          return `
          <div class="admin-srv-bar-row">
            <div class="admin-srv-bar-header">
              <div class="admin-srv-bar-title">
                <span class="admin-srv-rank">#${rank}</span>
                <span class="admin-srv-name">${escapeHtml(s.nombre_servicio)}</span>
              </div>
              <div class="admin-srv-bar-meta">
                <strong class="admin-srv-count">${escapeHtml(s.total_citas)} ${s.total_citas === 1 ? "cita" : "citas"}</strong>
                <span class="admin-srv-rev">${escapeHtml(s.ingresos_formateados)}</span>
                <span class="admin-srv-pct">(${escapeHtml(s.porcentaje)}%)</span>
              </div>
            </div>
            <div class="admin-srv-track" role="progressbar" aria-valuenow="${s.porcentaje_relativo}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeHtml(s.nombre_servicio)}: ${s.total_citas} citas">
              <div class="admin-srv-fill" style="width: ${s.porcentaje_relativo}%;"></div>
            </div>
          </div>
        `;
        })
        .join("")}
    </div>
  `;
}

function renderActividadProfesionales(actividadProfesionales) {
  if (!actividadProfesionales || actividadProfesionales.length === 0) {
    return `
      <div style="padding: 20px; text-align: center; color: var(--color-muted); font-size: 0.88rem;">
        No hay registros de actividad médica para este período.
      </div>
    `;
  }

  return `
    <div class="admin-profs-summary-list">
      ${actividadProfesionales
        .map((p) => {
          const citas = Number(p.total_citas) || 0;
          const completadas = Number(p.citas_completadas) || 0;
          return `
          <div class="admin-prof-summary-row">
            <div class="admin-prof-summary-avatar" aria-hidden="true">🩺</div>
            <div class="admin-prof-summary-info">
              <div class="admin-prof-summary-name">${escapeHtml(p.nombre_profesional)}</div>
              <div class="admin-prof-summary-spec">${escapeHtml(p.especialidad || "Medicina General")}</div>
            </div>
            <div class="admin-prof-summary-stats">
              <span class="admin-prof-badge-citas"><strong>${citas}</strong> ${citas === 1 ? "cita" : "citas"}</span>
              <span class="admin-prof-badge-comp">${completadas} completadas</span>
            </div>
          </div>
        `;
        })
        .join("")}
    </div>
  `;
}

// ── Sistema y Dropdown de Notificaciones ──────────────────────────────────
const ADMIN_HIDDEN_NOTIFS_KEY = "petland_admin_hidden_notifs";
const ADMIN_READ_NOTIFS_KEY = "petland_admin_read_notifs";

function getAdminHiddenNotifsSet() {
  try {
    const raw =
      localStorage.getItem(ADMIN_HIDDEN_NOTIFS_KEY) ||
      sessionStorage.getItem(ADMIN_HIDDEN_NOTIFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.map(String));
      }
    }
  } catch (e) {
    console.warn("Error leyendo petland_admin_hidden_notifs:", e);
  }
  return new Set();
}

function saveAdminHiddenNotifsSet(setOrArray) {
  try {
    const arr = Array.from(setOrArray || []).map(String);
    localStorage.setItem(ADMIN_HIDDEN_NOTIFS_KEY, JSON.stringify(arr));
    sessionStorage.setItem(ADMIN_HIDDEN_NOTIFS_KEY, JSON.stringify(arr));
  } catch (e) {
    console.warn("Error guardando petland_admin_hidden_notifs:", e);
  }
}

function getAdminReadNotifsSet() {
  try {
    const raw =
      localStorage.getItem(ADMIN_READ_NOTIFS_KEY) ||
      sessionStorage.getItem(ADMIN_READ_NOTIFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.map(String));
      }
    }
  } catch (e) {
    console.warn("Error leyendo petland_admin_read_notifs:", e);
  }
  return new Set();
}

function saveAdminReadNotifsSet(setOrArray) {
  try {
    const arr = Array.from(setOrArray || []).map(String);
    localStorage.setItem(ADMIN_READ_NOTIFS_KEY, JSON.stringify(arr));
    sessionStorage.setItem(ADMIN_READ_NOTIFS_KEY, JSON.stringify(arr));
  } catch (e) {
    console.warn("Error guardando petland_admin_read_notifs:", e);
  }
}

AdminUI.notifications = [];
AdminUI.notifStatus = "idle";
AdminUI.notifsReadSet = getAdminReadNotifsSet();
AdminUI.notifsHiddenSet = getAdminHiddenNotifsSet();

function isNotificationHidden(item) {
  if (!item) return false;
  if (!AdminUI.notifsHiddenSet) {
    AdminUI.notifsHiddenSet = getAdminHiddenNotifsSet();
  }
  const isMensaje = item.tipo === "mensaje" || Boolean(item.id_mensaje);
  const key =
    item.notifKey ||
    (isMensaje
      ? item.id_mensaje
        ? `msg_${item.id_mensaje}`
        : ""
      : item.id_cita
        ? `cita_${item.id_cita}`
        : "");
  if (!key) return false;
  return AdminUI.notifsHiddenSet.has(String(key));
}

function isNotificationRead(item) {
  if (!item) return true;
  if (!AdminUI.notifsReadSet) {
    AdminUI.notifsReadSet = getAdminReadNotifsSet();
  }
  const isMensaje = item.tipo === "mensaje" || Boolean(item.id_mensaje);
  const key =
    item.notifKey ||
    (isMensaje
      ? item.id_mensaje
        ? `msg_${item.id_mensaje}`
        : ""
      : item.id_cita
        ? `cita_${item.id_cita}`
        : "");
  if (!key) return true;
  if (AdminUI.notifsReadSet.has(String(key))) return true;
  if (
    !isMensaje &&
    item.id_cita &&
    AdminUI.notifsReadSet.has(`cita_${item.id_cita}`)
  )
    return true;
  if (
    isMensaje &&
    item.id_mensaje &&
    AdminUI.notifsReadSet.has(`msg_${item.id_mensaje}`)
  )
    return true;
  return false;
}

function formatTiempoRelativo(fechaStr) {
  if (!fechaStr || fechaStr === "--") return "Reciente";
  let d = null;
  const str = String(fechaStr).trim();
  const ddmmyyyyMatch = str.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?$/,
  );
  if (ddmmyyyyMatch) {
    const [, dia, mes, anio, hora = "0", min = "0"] = ddmmyyyyMatch;
    d = new Date(
      parseInt(anio, 10),
      parseInt(mes, 10) - 1,
      parseInt(dia, 10),
      parseInt(hora, 10),
      parseInt(min, 10),
    );
  } else {
    d = new Date(str.replace(/-/g, "/"));
  }

  if (!d || isNaN(d.getTime())) return escapeHtml(str);

  const ahora = new Date();
  const diffSeg = Math.floor((ahora.getTime() - d.getTime()) / 1000);

  if (diffSeg < 60) return "Hace un momento";
  if (diffSeg < 3600) {
    const m = Math.max(1, Math.floor(diffSeg / 60));
    return `Hace ${m} ${m === 1 ? "minuto" : "minutos"}`;
  }
  if (diffSeg < 86400 && ahora.getDate() === d.getDate()) {
    const h = Math.floor(diffSeg / 3600);
    return `Hace ${h} ${h === 1 ? "hora" : "horas"}`;
  }
  if (diffSeg < 172800) {
    return (
      "Ayer a las " +
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0")
    );
  }
  return formatFechaVisual(str);
}

function getNotificationIconSvg(iconClass, estado = "", tipo = "") {
  const icon = String(iconClass || "").toLowerCase();
  const est = String(estado || "").toLowerCase();

  if (
    tipo === "mensaje" ||
    icon === "gold" ||
    icon === "mail" ||
    icon === "mensaje"
  ) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>`;
  }
  if (icon === "teal" || est.includes("completad")) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><polyline points="20 6 9 17 4 12"/></svg>`;
  }
  if (icon === "blue" || est.includes("confirmad")) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`;
  }
  if (icon === "purple" || est.includes("reprogramad")) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`;
  }
  if (icon === "red" || est.includes("cancelad")) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
}

async function fetchNotifications(force = false) {
  const notifListEl = document.getElementById("admin-topbar-notif-list");

  // Re-sincronizar conjuntos desde localStorage en cada consulta
  AdminUI.notifsHiddenSet = getAdminHiddenNotifsSet();
  AdminUI.notifsReadSet = getAdminReadNotifsSet();

  if (
    !force &&
    AdminUI.notifications &&
    AdminUI.notifications.length > 0 &&
    AdminUI.notifStatus === "success"
  ) {
    renderTopbarNotifications(AdminUI.notifications);
    return;
  }

  AdminUI.notifStatus = "loading";
  if (notifListEl) {
    notifListEl.innerHTML = `
      <div class="admin-notif-state-box">
        <div class="admin-notif-spinner"></div>
        <span>Cargando notificaciones...</span>
      </div>
    `;
  }

  try {
    const [dashboardData, rawMensajes] = await Promise.all([
      ApiService.getDashboard("hoy").catch((e) => {
        console.warn("Error consultando actividad de citas:", e);
        return null;
      }),
      ApiService.getMessages({ estado: "pendiente" }).catch((e) => {
        console.warn("Error consultando mensajes de contacto pendientes:", e);
        return [];
      }),
    ]);

    const actividadCitas = ensureArray(
      dashboardData?.actividad ||
        dashboardData?.actividadReciente ||
        dashboardData?.actividad_reciente,
    ).map((act) => {
      const citaId = act.id_cita || act.id || "";
      const notifKey = citaId
        ? `cita_${citaId}`
        : `cita_${act.fecha_creacion || act.texto || Date.now()}`;
      return {
        ...act,
        tipo: "cita",
        id_cita: citaId,
        notifKey: notifKey,
      };
    });

    const mensajesPendientes = ensureArray(rawMensajes).map((m) => {
      const msgId = m.id_mensaje || m.id || "";
      const notifKey = msgId
        ? `msg_${msgId}`
        : `msg_${m.fecha_envio || m.fecha || Date.now()}`;
      return {
        tipo: "mensaje",
        id_mensaje: msgId,
        nombre: m.nombre || "Contacto",
        asunto: m.asunto || "Consulta de atención",
        email: m.email || "",
        mensaje: m.mensaje || "",
        fecha_creacion: m.fecha_envio || m.fecha || "",
        fecha: m.fecha_envio || m.fecha || "",
        estado: m.estado || "pendiente",
        icon: "gold",
        notifKey: notifKey,
      };
    });

    const todasNotificaciones = [...mensajesPendientes, ...actividadCitas].sort(
      (a, b) => {
        const dateA =
          new Date(
            (a.fecha_creacion || a.fecha || "").replace(/-/g, "/"),
          ).getTime() || 0;
        const dateB =
          new Date(
            (b.fecha_creacion || b.fecha || "").replace(/-/g, "/"),
          ).getTime() || 0;
        return dateB - dateA;
      },
    );

    AdminUI.notifications = todasNotificaciones;
    AdminUI.notifStatus = todasNotificaciones.length > 0 ? "success" : "empty";
    renderTopbarNotifications(todasNotificaciones);
  } catch (err) {
    console.warn("Error al cargar notificaciones:", err);
    AdminUI.notifStatus = "error";
    if (notifListEl) {
      notifListEl.innerHTML = `
        <div class="admin-notif-state-box">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="admin-notif-state-icon error">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <p>No se pudieron cargar las notificaciones.</p>
          <button type="button" class="admin-notif-retry-btn" onclick="fetchNotifications(true)">Reintentar</button>
        </div>
      `;
    }
  }
}

function updateNotificationBadge() {
  const notifBadgeEl = document.getElementById("admin-notif-badge");
  const notifCountEl = document.getElementById("admin-notif-header-count");

  const items = Array.isArray(AdminUI.notifications)
    ? AdminUI.notifications
    : [];
  const unreadCount = items.filter(
    (item) => !isNotificationHidden(item) && !isNotificationRead(item),
  ).length;
  const visibleCount = items.filter(
    (item) => !isNotificationHidden(item),
  ).length;

  if (notifBadgeEl) {
    if (unreadCount > 0) {
      notifBadgeEl.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
      notifBadgeEl.style.display = "inline-flex";
    } else {
      notifBadgeEl.textContent = "0";
      notifBadgeEl.style.display = "none";
    }
  }

  if (notifCountEl) {
    if (unreadCount > 0) {
      notifCountEl.textContent = `${unreadCount} ${unreadCount === 1 ? "nueva" : "nuevas"}`;
      notifCountEl.className = "admin-notif-badge-pill unread";
    } else {
      notifCountEl.textContent = visibleCount > 0 ? "Al día" : "Sin avisos";
      notifCountEl.className = "admin-notif-badge-pill";
    }
  }
}

function markAllNotificationsAsRead() {
  const items = Array.isArray(AdminUI.notifications)
    ? AdminUI.notifications
    : [];
  items.forEach((item) => {
    const isMensaje = item.tipo === "mensaje" || Boolean(item.id_mensaje);
    const notifKey =
      item.notifKey ||
      (isMensaje
        ? item.id_mensaje
          ? `msg_${item.id_mensaje}`
          : ""
        : item.id_cita
          ? `cita_${item.id_cita}`
          : "");
    if (notifKey) {
      AdminUI.notifsReadSet.add(String(notifKey));
    }
    if (!isMensaje && item.id_cita) {
      AdminUI.notifsReadSet.add(`cita_${item.id_cita}`);
    }
    if (isMensaje && item.id_mensaje) {
      AdminUI.notifsReadSet.add(`msg_${item.id_mensaje}`);
      // Actualizar automáticamente a leído en MySQL si estaba pendiente
      if (item.estado === "pendiente" || !item.estado) {
        ApiService.updateMessageStatus(item.id_mensaje, "leido").catch((e) => {
          console.warn("Error al marcar mensaje como leído en backend:", e);
        });
        if (
          AdminUI.activeData.mensajes &&
          Array.isArray(AdminUI.activeData.mensajes)
        ) {
          const found = AdminUI.activeData.mensajes.find(
            (msg) =>
              String(msg.id_mensaje || msg.id) === String(item.id_mensaje),
          );
          if (found && (found.estado === "pendiente" || !found.estado)) {
            found.estado = "leido";
          }
        }
      }
    }
  });

  saveAdminReadNotifsSet(AdminUI.notifsReadSet);
  actualizarBadgeMensajesPendientes(AdminUI.activeData.mensajes);
  updateNotificationBadge();
  renderTopbarNotifications(AdminUI.notifications);
  showToast("Notificaciones marcadas como leídas", "info");
}

function onNotificationClick(targetId, notifKey, tipo = "cita") {
  if (notifKey) {
    AdminUI.notifsReadSet.add(String(notifKey));
    if (tipo !== "mensaje" && targetId) {
      AdminUI.notifsReadSet.add(`cita_${targetId}`);
    }
    if (tipo === "mensaje" && targetId) {
      AdminUI.notifsReadSet.add(`msg_${targetId}`);
    }
    saveAdminReadNotifsSet(AdminUI.notifsReadSet);
    updateNotificationBadge();
    renderTopbarNotifications(AdminUI.notifications);
  }
  closeNotifications();

  if (tipo === "mensaje") {
    if (typeof loadModule === "function") {
      const p = loadModule("mensajes");
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (targetId && typeof openViewMessageModal === "function") {
            openViewMessageModal(targetId);
          }
        });
      } else {
        if (targetId && typeof openViewMessageModal === "function") {
          openViewMessageModal(targetId);
        }
      }
    } else {
      window.location.hash = "#mensajes";
      if (targetId && typeof openViewMessageModal === "function") {
        openViewMessageModal(targetId);
      }
    }
  } else {
    if (targetId && typeof openAppointmentDetails === "function") {
      openAppointmentDetails(targetId);
    }
  }
}

function markSingleNotificationRead(notifKey) {
  if (notifKey) {
    AdminUI.notifsReadSet.add(String(notifKey));
    saveAdminReadNotifsSet(AdminUI.notifsReadSet);
    updateNotificationBadge();
    renderTopbarNotifications(AdminUI.notifications);
  }
}

function closeNotifications() {
  const popover = document.getElementById("admin-notif-popover");
  const btn = document.getElementById("admin-btn-notifs");
  if (popover) popover.classList.remove("open");
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function openNotifications() {
  const popover = document.getElementById("admin-notif-popover");
  const btn = document.getElementById("admin-btn-notifs");
  if (popover) {
    popover.classList.add("open");
    if (btn) btn.setAttribute("aria-expanded", "true");
    if (
      !AdminUI.notifications ||
      AdminUI.notifications.length === 0 ||
      AdminUI.notifStatus === "error"
    ) {
      fetchNotifications();
    }
  }
}

function toggleNotifications() {
  const popover = document.getElementById("admin-notif-popover");
  if (popover && popover.classList.contains("open")) {
    closeNotifications();
  } else {
    openNotifications();
  }
}

function renderTopbarNotifications(itemsToRender) {
  const notifListEl = document.getElementById("admin-topbar-notif-list");
  if (!notifListEl) return;

  const items = Array.isArray(itemsToRender) ? itemsToRender : [];
  AdminUI.notifications = items;
  updateNotificationBadge();

  // Filtrar notificaciones ocultadas visualmente por el usuario
  const visibleItems = items.filter((item) => !isNotificationHidden(item));

  if (visibleItems.length === 0) {
    notifListEl.innerHTML = `
      <div class="admin-notif-state-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="admin-notif-state-icon">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
        </svg>
        <p>No tienes notificaciones nuevas.</p>
      </div>
    `;
    return;
  }

  notifListEl.innerHTML = visibleItems
    .map((item) => {
      const isMensaje = item.tipo === "mensaje" || Boolean(item.id_mensaje);
      const notifKey = String(
        item.notifKey ||
          (isMensaje
            ? `msg_${item.id_mensaje}`
            : item.id_cita
              ? `cita_${item.id_cita}`
              : item.id || item.fecha_creacion || item.texto || ""),
      );
      const isUnread = !isNotificationRead(item);

      let title = "";
      let subtitle = "";
      let detail = "";
      let iconClass = "teal";
      let iconSvg = "";
      let targetId = "";
      let tipoParam = "cita";

      if (isMensaje) {
        tipoParam = "mensaje";
        targetId = item.id_mensaje || item.id || "";
        title = "Nuevo mensaje de contacto";
        const remitente = item.nombre || "Contacto";
        const asunto = item.asunto || "Consulta de atención";
        subtitle = `${remitente} · ${asunto}`;
        detail = item.email ? `Correo: ${item.email}` : "";
        iconClass = "gold";
        iconSvg = getNotificationIconSvg("gold", "", "mensaje");
      } else {
        tipoParam = "cita";
        targetId = item.id_cita || "";
        const formatted = formatActividadItem(item);
        title = formatted.title;
        subtitle = formatted.subtitle;
        detail = formatted.detail;
        iconClass = escapeHtml(item.icon || "teal");
        iconSvg = getNotificationIconSvg(iconClass, item.estado, "cita");
      }

      const timeStr = formatTiempoRelativo(
        item.fecha_creacion || item.fecha || "",
      );

      return `
      <div class="admin-notif-item ${isUnread ? "unread" : ""}" onclick="onNotificationClick('${escapeHtml(targetId)}', '${escapeHtml(notifKey)}', '${tipoParam}')" role="button" tabindex="0">
        <div class="admin-notif-icon ${iconClass}">
          ${iconSvg}
        </div>
        <div class="admin-notif-content">
          <div class="admin-notif-item-header">
            <p class="admin-notif-title">${escapeHtml(title)}</p>
            ${isUnread ? '<span class="admin-notif-unread-dot" title="No leída"></span>' : ""}
          </div>
          ${subtitle ? `<p class="admin-notif-desc">${escapeHtml(subtitle)}</p>` : ""}
          ${detail ? `<p class="admin-notif-subdetail">${escapeHtml(detail)}</p>` : ""}
          <time class="admin-notif-time">${escapeHtml(timeStr)}</time>
        </div>
      </div>
    `;
    })
    .join("");
}

function confirmarLimpiarLeidas() {
  const items = Array.isArray(AdminUI.notifications)
    ? AdminUI.notifications
    : [];
  const readItems = items.filter(
    (item) => isNotificationRead(item) && !isNotificationHidden(item),
  );

  if (readItems.length === 0) {
    showToast("No hay notificaciones leídas para ocultar.", "info");
    return;
  }

  const confirmBody = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:14px;padding:8px 16px 4px;text-align:center">
      <div style="
        width:52px;height:52px;border-radius:50%;
        background:color-mix(in srgb,var(--color-ai) 12%,transparent);
        border:1.5px solid color-mix(in srgb,var(--color-ai) 30%,transparent);
        display:flex;align-items:center;justify-content:center;flex-shrink:0
      ">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-ai)" stroke-width="2" width="24" height="24">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      </div>

      <div style="display:flex;flex-direction:column;gap:6px;max-width:340px">
        <p style="margin:0;font-size:0.94rem;font-weight:700;color:var(--color-sumi);line-height:1.4">
          ¿Deseas ocultar las notificaciones ya leídas de esta bandeja?
        </p>
        <p style="margin:0;font-size:0.81rem;color:var(--admin-text-muted);line-height:1.55">
          Esta acción ocultará visualmente las notificaciones leídas. Las pendientes permanecerán visibles y no se modificará ningún registro en la base de datos.
        </p>
      </div>
    </div>
  `;

  const confirmFooter = `
    <div style="display:flex;justify-content:center;align-items:center;gap:10px;width:100%;flex-wrap:wrap">
      <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="closeModal()">
        Cancelar
      </button>
      <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" onclick="closeModal(); ejecutarLimpiarLeidas()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
        Ocultar leídas
      </button>
    </div>
  `;

  openModal("Limpiar notificaciones leídas", confirmBody, confirmFooter);
}

function ejecutarLimpiarLeidas() {
  const items = Array.isArray(AdminUI.notifications)
    ? AdminUI.notifications
    : [];
  items.forEach((item) => {
    if (isNotificationRead(item)) {
      const isMensaje = item.tipo === "mensaje" || Boolean(item.id_mensaje);
      const notifKey =
        item.notifKey ||
        (isMensaje
          ? item.id_mensaje
            ? `msg_${item.id_mensaje}`
            : ""
          : item.id_cita
            ? `cita_${item.id_cita}`
            : "");
      if (notifKey) {
        AdminUI.notifsHiddenSet.add(String(notifKey));
      }
      if (!isMensaje && item.id_cita) {
        AdminUI.notifsHiddenSet.add(`cita_${item.id_cita}`);
      }
      if (isMensaje && item.id_mensaje) {
        AdminUI.notifsHiddenSet.add(`msg_${item.id_mensaje}`);
      }
    }
  });

  saveAdminHiddenNotifsSet(AdminUI.notifsHiddenSet);
  renderTopbarNotifications(AdminUI.notifications);
  showToast("Notificaciones leídas ocultadas", "info");
}

function resetAdminNotificationsStorage() {
  try {
    localStorage.removeItem(ADMIN_HIDDEN_NOTIFS_KEY);
    sessionStorage.removeItem(ADMIN_HIDDEN_NOTIFS_KEY);
    localStorage.removeItem(ADMIN_READ_NOTIFS_KEY);
    sessionStorage.removeItem(ADMIN_READ_NOTIFS_KEY);
    AdminUI.notifsHiddenSet = new Set();
    AdminUI.notifsReadSet = new Set();
    fetchNotifications(true);
    console.info(
      "Almacenamiento de notificaciones de administración restablecido correctamente.",
    );
  } catch (e) {
    console.warn("Error restableciendo almacenamiento de notificaciones:", e);
  }
}

async function cargarDashboard(periodo = "hoy") {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  AdminUI.dashboardPeriodo = periodo;

  container.innerHTML = renderLoadingState(
    "Cargando indicadores de la clinica...",
  );

  try {
    const dashboardData = await ApiService.getDashboard(periodo);
    AdminUI.activeData.dashboard = dashboardData || {};
    updateSidebarCitasCount();

    const periodoActual = dashboardData?.periodo || periodo;
    const periodoLabel = dashboardData?.periodo_label || "Hoy";

    const kpis = dashboardData?.kpis || {
      citas_periodo: dashboardData?.stats?.citasHoy ?? 0,
      ingresos_formateados: dashboardData?.stats?.ingresosPeriodo ?? "$0",
      total_pacientes: dashboardData?.stats?.totalMascotas ?? 0,
      profesionales_activos: dashboardData?.stats?.profesionalesActivos ?? 0,
      citas_hoy: dashboardData?.stats?.citasHoy ?? 0,
      citas_pendientes: dashboardData?.stats?.citasPendientes ?? 0,
      total_clientes: dashboardData?.stats?.totalClientes ?? 0,
      total_usuarios: dashboardData?.stats?.totalUsuarios ?? 0,
      total_servicios: dashboardData?.stats?.totalServicios ?? 0,
      total_citas: dashboardData?.estadisticas?.citas ?? 0,
    };

    const distribucionEstados = ensureArray(
      dashboardData?.distribucion_estados,
    );
    const topServicios = ensureArray(dashboardData?.top_servicios);
    const actividadProfesionales = ensureArray(
      dashboardData?.actividad_profesionales,
    );
    const actividad = ensureArray(
      dashboardData?.actividad ||
        dashboardData?.actividadReciente ||
        dashboardData?.actividad_reciente,
    );

    const citasHoy = ensureArray(
      dashboardData?.citas ||
        dashboardData?.citasHoyList ||
        dashboardData?.citas_hoy_lista,
    );
    const proximasCitas = ensureArray(
      dashboardData?.proximas_citas || dashboardData?.proximasCitas,
    );

    AdminUI.activeData.citasHoyList = citasHoy;
    AdminUI.activeData.proximas_citas = proximasCitas;
    AdminUI.activeData.actividad = actividad;

    // Sincronizar notificaciones unificadas (citas + mensajes pendientes)
    fetchNotifications(true);

    container.innerHTML = `
      ${renderAdminEditorialHeader({
        hanko: "概要",
        kicker: "管理 ／ PET LAND",
        title: "Panel de control",
        subtitle: "Métricas operativas, balance y agenda en tiempo real",
        artType: "dashboard",
        actionsHtml: `
          <!-- Selector Dinámico de Período (RF-11) -->
          <div class="admin-period-selector" role="tablist" aria-label="Filtro de período del dashboard">
            <button
              type="button"
              class="admin-period-btn ${periodoActual === "hoy" ? "active" : ""}"
              onclick="cambiarPeriodoDashboard('hoy')"
              role="tab"
              data-period="hoy"
              aria-selected="${periodoActual === "hoy"}"
            >
              Hoy
            </button>
            <button
              type="button"
              class="admin-period-btn ${periodoActual === "semana" ? "active" : ""}"
              onclick="cambiarPeriodoDashboard('semana')"
              role="tab"
              data-period="semana"
              aria-selected="${periodoActual === "semana"}"
            >
              Últimos 7 días
            </button>
            <button
              type="button"
              class="admin-period-btn ${periodoActual === "mes" ? "active" : ""}"
              onclick="cambiarPeriodoDashboard('mes')"
              role="tab"
              data-period="mes"
              aria-selected="${periodoActual === "mes"}"
            >
              Este mes
            </button>
            <button
              type="button"
              class="admin-period-btn ${periodoActual === "total" ? "active" : ""}"
              onclick="cambiarPeriodoDashboard('total')"
              role="tab"
              data-period="total"
              aria-selected="${periodoActual === "total"}"
            >
              Histórico
            </button>
          </div>

          <button class="admin-btn admin-btn-outline" onclick="loadModule('reportes')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
            Ver reportes
          </button>
          <button class="admin-btn admin-btn-primary" onclick="openNewAppointmentModal()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            + Nueva cita
          </button>
        `,
      })}

      <!-- 1. KPI Cards Ejecutivas (Paleta Oficial Pet Land) -->
      <div class="admin-kpis-grid">
        <!-- KPI 1: Citas del Período -->
        <div class="admin-kpi-card teal" id="dash-kpi-card-citas">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title" id="dash-kpi-citas-title">Citas (${escapeHtml(periodoLabel)})</span>
            <div class="admin-kpi-icon teal" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value" id="dash-kpi-citas-val">${escapeHtml(kpis.citas_periodo)}</div>
          <div class="admin-kpi-trend positive">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
            Atenciones en período
          </div>
        </div>

        <!-- KPI 2: Ingresos Reales -->
        <div class="admin-kpi-card gold" id="dash-kpi-card-ingresos">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title" id="dash-kpi-ingresos-title">Ingresos (${escapeHtml(periodoLabel)})</span>
            <div class="admin-kpi-icon gold" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value" id="dash-kpi-ingresos-val">${escapeHtml(kpis.ingresos_formateados)}</div>
          <div class="admin-kpi-trend positive">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
            Servicios completados
          </div>
        </div>

        <!-- KPI 3: Pacientes Registrados -->
        <div class="admin-kpi-card blue">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Pacientes activos</span>
            <div class="admin-kpi-icon blue" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="4"/><path d="M7 6.5C7 5.12 5.88 4 4.5 4S2 5.12 2 6.5C2 7.88 3.12 9 4.5 9"/><path d="M19.5 4C18.12 4 17 5.12 17 6.5c0 1.38 1.12 2.5 2.5 2.5S22 7.88 22 6.5C22 5.12 20.88 4 19.5 4z"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value">${escapeHtml(kpis.total_pacientes)}</div>
          <div class="admin-kpi-trend positive">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
            Mascotas en sistema
          </div>
        </div>

        <!-- KPI 4: Profesionales Activos -->
        <div class="admin-kpi-card koke">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Equipo médico</span>
            <div class="admin-kpi-icon koke" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value">${escapeHtml(kpis.profesionales_activos)}</div>
          <div class="admin-kpi-trend neutral">
            Veterinarios activos
          </div>
        </div>
      </div>

      <!-- 2. Quick Stats Row -->
      <div class="pro-quick-stats">
        <div class="pro-quick-stat">
          <div class="pro-quick-stat-icon" style="background:var(--color-ai-light);color:var(--color-ai)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          </div>
          <div class="pro-quick-stat-info">
            <div class="pro-quick-stat-value">${escapeHtml(kpis.total_usuarios)}</div>
            <div class="pro-quick-stat-label">Usuarios del sistema</div>
          </div>
        </div>

        <div class="pro-quick-stat">
          <div class="pro-quick-stat-icon" style="background:var(--color-gold-soft);color:var(--color-gold-dark)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
          </div>
          <div class="pro-quick-stat-info">
            <div class="pro-quick-stat-value">${escapeHtml(kpis.total_servicios)}</div>
            <div class="pro-quick-stat-label">Servicios en catálogo</div>
          </div>
        </div>

        <div class="pro-quick-stat">
          <div class="pro-quick-stat-icon" style="background:var(--color-koke-light);color:var(--color-koke)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </div>
          <div class="pro-quick-stat-info">
            <div class="pro-quick-stat-value">${escapeHtml(kpis.total_citas)}</div>
            <div class="pro-quick-stat-label">Total citas históricas</div>
          </div>
        </div>
      </div>

      <!-- 3. Gráficos Analíticos Nativos SVG (RF-11) -->
      <div class="admin-charts-grid" style="margin-top: 24px;">
        <!-- Gráfico 1: Donut de Distribución de Citas por Estado -->
        <div class="admin-card admin-dashboard-card">
          <div class="admin-dashboard-card-header">
            <div class="admin-card-header-left">
              <div class="admin-card-hanko" title="状態">状態</div>
              <div class="admin-card-title-group">
                <span class="admin-card-kicker" id="dash-donut-kicker">ESTADOS ／ ${escapeHtml(periodoLabel)}</span>
                <h3 class="admin-card-title">Distribución de citas por estado</h3>
                <div class="admin-card-divider" aria-hidden="true"></div>
              </div>
            </div>
            <div class="admin-card-header-right">
              <span class="admin-card-count-badge" id="dash-donut-count-badge">${escapeHtml(kpis.citas_periodo)} registradas</span>
            </div>
          </div>
          <div class="admin-card-body" id="dash-donut-container" style="padding: 16px 20px 20px;">
            ${renderDonutEstadosSvg(distribucionEstados, kpis.citas_periodo)}
          </div>
        </div>

        <!-- Gráfico 2: Top 5 Servicios Más Solicitados -->
        <div class="admin-card admin-dashboard-card">
          <div class="admin-dashboard-card-header">
            <div class="admin-card-header-left">
              <div class="admin-card-hanko" title="人気">人気</div>
              <div class="admin-card-title-group">
                <span class="admin-card-kicker" id="dash-topserv-kicker">DEMANDA ／ ${escapeHtml(periodoLabel)}</span>
                <h3 class="admin-card-title">Servicios más solicitados</h3>
                <div class="admin-card-divider" aria-hidden="true"></div>
              </div>
            </div>
            <div class="admin-card-header-right">
              <span class="admin-card-count-badge">Top 5 servicios</span>
            </div>
          </div>
          <div class="admin-card-body" id="dash-topserv-container" style="padding: 16px 20px 20px;">
            ${renderTopServiciosBars(topServicios)}
          </div>
        </div>
      </div>

      <!-- 4. Resumen de Médicos + Actividad Reciente -->
      <div class="admin-charts-grid" style="margin-top: 24px;">
        <!-- Actividad del Equipo Médico -->
        <div class="admin-card admin-dashboard-card">
          <div class="admin-dashboard-card-header">
            <div class="admin-card-header-left">
              <div class="admin-card-hanko" title="医師">医師</div>
              <div class="admin-card-title-group">
                <span class="admin-card-kicker" id="dash-medicos-kicker">MÉDICOS ／ ${escapeHtml(periodoLabel)}</span>
                <h3 class="admin-card-title">Actividad del equipo médico</h3>
                <div class="admin-card-divider" aria-hidden="true"></div>
              </div>
            </div>
            <div class="admin-card-header-right">
              <span class="admin-card-count-badge" id="dash-medicos-count-badge">${actividadProfesionales.length} profesionales</span>
            </div>
          </div>
          <div class="admin-card-body" id="dash-medicos-container" style="padding: 12px 20px 16px;">
            ${renderActividadProfesionales(actividadProfesionales)}
          </div>
        </div>

        <!-- Actividad Reciente del Sistema -->
        <div class="admin-card admin-activity-card">
          <div class="admin-activity-header">
            <div class="admin-activity-header-left">
              <div class="admin-activity-hanko" title="活動">活動</div>
              <div class="admin-activity-title-group">
                <span class="admin-activity-kicker">REGISTRO ／ PET LAND</span>
                <h3 class="admin-activity-title">Actividad reciente</h3>
                <div class="admin-activity-divider" aria-hidden="true"></div>
              </div>
            </div>
            <div class="admin-activity-jp-art" aria-hidden="true">
              <svg viewBox="0 0 120 60" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="95" cy="25" r="18" fill="#C63C32" fill-opacity="0.08"/>
                <path d="M50 60 C65 50 80 52 95 50 C110 48 115 50 120 60 Z" fill="#D8CDBB" fill-opacity="0.2"/>
                <circle cx="75" cy="22" r="3" fill="#C63C32" fill-opacity="0.3"/>
                <circle cx="88" cy="15" r="2.5" fill="#E8A39A" fill-opacity="0.4"/>
              </svg>
            </div>
          </div>
          <div class="admin-card-body" style="padding: 4px 0 0 0;">
            ${
              actividad.length > 0
                ? `
                <div class="admin-activity-timeline">
                  ${actividad
                    .map((act) => {
                      const { title, subtitle } = formatActividadItem(
                        act.texto || act.descripcion,
                      );
                      const rawFecha = String(
                        act.fecha || act.hora || "Reciente",
                      );
                      const fechaFmt = rawFecha.includes(" ")
                        ? rawFecha.replace(" ", " · ")
                        : rawFecha;
                      const iconHtml = getActivityIconHtml(act);
                      return `
                        <div class="admin-activity-row">
                          <div class="admin-activity-icon-wrap">${iconHtml}</div>
                          <div class="admin-activity-content">
                            <div class="admin-activity-main">
                              <h4 class="admin-activity-row-title">${escapeHtml(title)}</h4>
                              ${subtitle ? `<p class="admin-activity-row-sub">${escapeHtml(subtitle)}</p>` : ""}
                            </div>
                            <div class="admin-activity-meta">
                              <time class="admin-activity-time">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                ${escapeHtml(fechaFmt)}
                              </time>
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>`
                : renderEmptyState(
                    "Sin actividad",
                    "No hay registros de actividad reciente en el sistema.",
                  )
            }
          </div>
        </div>
      </div>

      <!-- 5. Agenda de Hoy + Próximas Citas (Grid Equilibrado de 2 Columnas) -->
      <div class="admin-dashboard-grid" style="margin-top: 24px;">
        <!-- Columna 1: Agenda de Hoy -->
        <div class="admin-card admin-dashboard-card">
          <div class="admin-dashboard-card-header">
            <div class="admin-card-header-left">
              <div class="admin-card-hanko" title="本日">本日</div>
              <div class="admin-card-title-group">
                <span class="admin-card-kicker">AGENDA ／ HOY</span>
                <h3 class="admin-card-title">Agenda de hoy</h3>
                <div class="admin-card-divider" aria-hidden="true"></div>
              </div>
            </div>
            <div class="admin-card-header-right">
              <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="openTodayAgendaModal()" title="Ver agenda completa de hoy">
                Ver todas →
              </button>
              <div class="admin-card-icon-jp" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </div>
            </div>
          </div>
          <div class="admin-table-container" style="margin-top: 14px; margin-bottom: 0;">
            ${
              citasHoy.length > 0
                ? `
                <table class="admin-table">
                  <thead>
                    <tr>
                      <th>Hora</th>
                      <th>Cliente / Mascota</th>
                      <th>Servicio</th>
                      <th>Profesional</th>
                      <th>Estado</th>
                      <th style="text-align:right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${citasHoy
                      .slice(0, 5)
                      .map((c) => {
                        const citaId = c.id_cita || c.id;
                        const hora = c.hora || c.hora_cita || "--:--";
                        const mascotaNombre =
                          c.nombre_mascota || c.mascota || "Mascota";
                        const clienteNombre =
                          c.nombre_cliente || c.cliente || "Tutor";
                        const servicioNombre =
                          c.nombre_servicio || c.servicio || "Consulta";
                        const profesionalNombre =
                          c.nombre_profesional ||
                          c.profesional ||
                          "Por asignar";
                        const estadoStr = formatEstadoCita(c.estado);
                        const estadoClass = getEstadoClass(c.estado);

                        return `
                          <tr>
                            <td><strong>${escapeHtml(hora)}</strong></td>
                            <td>
                              <div class="cell-patient">
                                <div class="patient-avatar-mini">${getPetIcon(c.especie)}</div>
                                <div class="patient-info-text">
                                  <strong>${escapeHtml(mascotaNombre)}</strong>
                                  <span>${escapeHtml(clienteNombre)}</span>
                                </div>
                              </div>
                            </td>
                            <td>${escapeHtml(servicioNombre)}</td>
                            <td>${escapeHtml(profesionalNombre)}</td>
                            <td><span class="badge-status ${estadoClass}">${escapeHtml(estadoStr)}</span></td>
                            <td style="text-align:right">
                              <div class="cell-actions" style="justify-content:flex-end">
                                <button class="admin-btn-icon" title="Ver detalles" onclick="openAppointmentDetails('${escapeHtml(citaId)}')">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                </button>
                                <button class="admin-btn-icon" title="Editar cita" onclick="openEditAppointmentModal('${escapeHtml(citaId)}')">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                </button>
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join("")}
                  </tbody>
                </table>`
                : renderEmptyState(
                    "Sin citas programadas para hoy",
                    "No hay citas registradas en la agenda de hoy.",
                  )
            }
          </div>
        </div>

        <!-- Columna 2: Próximas Citas -->
        <div class="admin-card admin-dashboard-card">
          <div class="admin-dashboard-card-header">
            <div class="admin-card-header-left">
              <div class="admin-card-hanko" title="予約">予約</div>
              <div class="admin-card-title-group">
                <span class="admin-card-kicker">PRÓXIMAS ／ PET LAND</span>
                <h3 class="admin-card-title">Próximas citas</h3>
                <div class="admin-card-divider" aria-hidden="true"></div>
              </div>
            </div>
            <div class="admin-card-header-right">
              <span class="admin-card-count-badge">${proximasCitas.length} programadas</span>
              <div class="admin-card-icon-jp" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              </div>
            </div>
          </div>
          ${
            proximasCitas.length > 0
              ? `
              <div class="admin-proximas-list" style="margin-top: 6px;">
                ${proximasCitas
                  .slice(0, 5)
                  .map((pc) => {
                    const pcEstado = formatEstadoCita(pc.estado);
                    const pcClass = getEstadoClass(pc.estado);
                    const fechaVisual = formatFechaVisual(pc.fecha_cita);
                    const horaStr = String(
                      pc.hora || pc.hora_cita || "",
                    ).slice(0, 5);
                    const mascotaNom =
                      pc.nombre_mascota || pc.mascota || "Mascota";
                    const clienteNom =
                      pc.nombre_cliente || pc.cliente || "Tutor";
                    const servicioNom =
                      pc.nombre_servicio || pc.servicio || "Consulta";
                    const profesionalNom =
                      pc.nombre_profesional || pc.profesional || "";
                    const metaInfo = [
                      clienteNom,
                      servicioNom,
                      profesionalNom ? `Dr(a). ${profesionalNom}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return `
                      <div class="admin-proxima-row" onclick="openAppointmentDetails('${escapeHtml(pc.id_cita || pc.id)}')" role="button" tabindex="0" title="Ver detalle de la cita #${escapeHtml(pc.id_cita || pc.id)}">
                        <div class="admin-proxima-time">
                          <span class="proxima-date">${escapeHtml(fechaVisual)}</span>
                          <span class="proxima-hour">${escapeHtml(horaStr)} hrs</span>
                        </div>
                        ${getPetAvatarHtml(pc, 32)}
                        <div class="admin-proxima-info">
                          <h4 class="admin-proxima-name">${escapeHtml(mascotaNom)}</h4>
                          <p class="admin-proxima-sub">${escapeHtml(metaInfo)}</p>
                        </div>
                        <div class="admin-proxima-status">
                          <span class="badge-status ${pcClass}">${escapeHtml(pcEstado)}</span>
                        </div>
                        <div class="admin-proxima-action-arrow" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="9 18 15 12 9 6"/></svg>
                        </div>
                      </div>`;
                  })
                  .join("")}
              </div>`
              : renderEmptyState(
                  "Sin citas próximas",
                  "No hay atenciones futuras programadas en la agenda.",
                )
          }
        </div>
      </div>
    `;
  } catch (err) {
    console.error("[PetLand Admin Error] Fallo al cargar Dashboard:", err);
    container.innerHTML = renderErrorState(
      "No fue posible cargar la información del Dashboard desde la base de datos. Verifica la conexión con el servidor e inténtalo nuevamente.",
    );
  }
}

function renderCitaRowHtml(c) {
  const citaId = c.id_cita || c.id || "";
  const estadoStr = formatEstadoCita(c.estado);
  const estadoClass = getEstadoClass(c.estado);
  const clienteNom =
    c.nombre_cliente || c.cliente || `Cliente #${c.id_cliente || ""}`;
  const mascotaNom =
    c.nombre_mascota || c.mascota || `Mascota #${c.id_mascota || ""}`;
  const servicioNom =
    c.nombre_servicio || c.servicio || `Servicio #${c.id_servicio || ""}`;
  const profesionalNom =
    c.nombre_profesional || c.profesional || `Prof #${c.id_profesional || ""}`;
  const fechaVisual = formatFechaVisual(c.fecha_cita || c.fecha);
  const horaStr = String(c.hora || c.hora_cita || "").slice(0, 5) || "--:--";

  return `
    <tr style="height: 54px;">
        <td><strong>#${escapeHtml(citaId)}</strong></td>
        <td>
            <div style="font-weight:700;color:var(--color-sumi)">${escapeHtml(fechaVisual)}</div>
            <span style="font-size:11px;color:var(--color-muted)">${escapeHtml(horaStr)} hrs</span>
        </td>
        <td>
            <div class="cell-patient" style="display:flex;align-items:center;gap:10px;">
                ${getPetAvatarHtml(c, 32)}
                <div class="patient-info-text">
                    <strong style="font-size:13px;color:var(--color-sumi);display:block;line-height:1.2;">${escapeHtml(mascotaNom)}</strong>
                    <div style="font-size:11px;color:var(--color-muted);line-height:1.2;margin-top:1px;">${escapeHtml(c.raza || c.especie || "")}</div>
                </div>
            </div>
        </td>
        <td>
            <div style="font-weight:600;color:var(--color-sumi)">${escapeHtml(clienteNom)}</div>
            <span style="font-size:11px;color:var(--color-muted)">${escapeHtml(c.rut || "")}</span>
        </td>
        <td>${escapeHtml(profesionalNom)}</td>
        <td>${escapeHtml(servicioNom)}</td>
        <td><span class="badge-status ${estadoClass}">${escapeHtml(estadoStr)}</span></td>
        <td style="text-align:right">
            <div class="cell-actions" style="justify-content:flex-end">
                <button class="admin-btn-icon" title="Ver detalles" onclick="openAppointmentDetails('${escapeHtml(citaId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
                <button class="admin-btn-icon" title="Editar cita" onclick="openEditAppointmentModal('${escapeHtml(citaId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                ${
                  estadoStr === "Pendiente"
                    ? `
                <button class="admin-btn-icon" style="color:var(--color-koke)" title="Confirmar cita" onclick="confirmAppointmentDirect('${escapeHtml(citaId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                </button>`
                    : ""
                }
                ${
                  estadoStr === "Confirmada" ||
                  estadoStr === "Reprogramada" ||
                  estadoStr === "En atención" ||
                  estadoStr === "En atencion"
                    ? `
                <button class="admin-btn-icon" style="color:var(--color-ai)" title="Marcar como completada" onclick="completeAppointmentDirect('${escapeHtml(citaId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                </button>`
                    : ""
                }
                ${
                  estadoStr !== "Cancelada" && estadoStr !== "Completada"
                    ? `
                <button class="admin-btn-icon danger" title="Cancelar cita" onclick="cancelAppointmentPrompt('${escapeHtml(citaId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                </button>`
                    : ""
                }
            </div>
        </td>
    </tr>
    `;
}

async function completeAppointmentDirect(id_cita) {
  try {
    await ApiService.updateAppointment(id_cita, { estado: "Completada" });
    showToast(`Cita #${id_cita} marcada como Completada`, "success");
    await updateSidebarCitasCount();
    if (AdminUI.currentModule === "dashboard") cargarDashboard();
    else cargarCitas();
  } catch (err) {
    showToast("No fue posible completar la cita en el servidor.", "error");
  }
}

/**
 * Normaliza cadenas de texto para búsqueda y filtrado de citas (minúsculas, sin tildes/diacríticos).
 */
function normalizarTextoCita(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Evalúa si una cita cumple con los filtros activos y la consulta de búsqueda.
 */
function citaCoincideConFiltrosYBusqueda(
  c,
  filterEstado,
  filterProfesional,
  query,
) {
  if (!c) return false;

  // 1. Filtro por Estado (insensible a tildes: "En atención" coincide con "En atencion")
  if (filterEstado && filterEstado !== "all") {
    const estadoRealNorm = normalizarTextoCita(c.estado) || "en atencion";
    const estadoFiltroNorm = normalizarTextoCita(filterEstado);
    if (estadoRealNorm !== estadoFiltroNorm) {
      return false;
    }
  }

  // 2. Filtro por Profesional
  if (filterProfesional && filterProfesional !== "all") {
    const profStr = String(c.nombre_profesional || c.profesional || "");
    if (profStr !== filterProfesional) {
      return false;
    }
  }

  // 3. Búsqueda por ID o texto (con normalización NFD)
  if (query && query.trim() !== "") {
    const qRaw = query.trim();
    const citaIdStr = String(c.id_cita || c.id || "").trim();

    // Búsqueda por ID con prefijo # o numérico puro
    if (qRaw.startsWith("#")) {
      const cleanId = qRaw.slice(1).trim();
      return cleanId !== "" && citaIdStr === cleanId;
    }
    if (/^\d+$/.test(qRaw)) {
      if (citaIdStr === qRaw) {
        return true;
      }
    }

    // Búsqueda textual insensible a tildes en mascota, cliente y profesional
    const qNorm = normalizarTextoCita(qRaw);
    const mascotaNorm = normalizarTextoCita(c.nombre_mascota || c.mascota);
    const clienteNorm = normalizarTextoCita(c.nombre_cliente || c.cliente);
    const profNorm = normalizarTextoCita(c.nombre_profesional || c.profesional);

    const matchesText =
      mascotaNorm.includes(qNorm) ||
      clienteNorm.includes(qNorm) ||
      profNorm.includes(qNorm);

    if (!matchesText) {
      return false;
    }
  }

  return true;
}

function limpiarFiltrosCitasAdmin() {
  AdminUI.searchQuery = "";
  if (!AdminUI.filters) AdminUI.filters = {};
  AdminUI.filters.citasEstado = "all";
  AdminUI.filters.citasProfesional = "all";
  const searchInput = document.getElementById("input-search-citas");
  if (searchInput) searchInput.value = "";
  const selects = document.querySelectorAll(".admin-filter-group select.admin-select");
  selects.forEach((sel) => {
    sel.value = "all";
  });
  renderCitasRowsOnly();
}

function renderCitasRowsOnly() {
  const tbody = document.getElementById("citas-table-body");
  if (!tbody) return;

  const query = AdminUI.searchQuery || "";
  const filterEstado = AdminUI.filters.citasEstado || "all";
  const filterProfesional = AdminUI.filters.citasProfesional || "all";
  const citas = AdminUI.activeData.citas || [];

  const filtered = citas.filter((c) =>
    citaCoincideConFiltrosYBusqueda(c, filterEstado, filterProfesional, query),
  );

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron citas que coincidan con los filtros o busqueda.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((c) => renderCitaRowHtml(c)).join("");
}

/* ── 9.2 Cargar Citas (tabla: citas) ── */
async function cargarCitas() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando agenda de citas desde el servidor...",
  );

  try {
    const rawCitas = await ApiService.getAppointments();
    const citas = ensureArray(rawCitas);
    AdminUI.activeData.citas = citas;
    updateSidebarCitasCount(citas.length);

    let profesionales = [];
    try {
      const rawProfs = await ApiService.getProfessionals();
      profesionales = ensureArray(rawProfs);
      AdminUI.activeData.profesionales = profesionales;
    } catch (e) {
      console.warn(
        "No se pudo cargar lista de profesionales para filtro de citas",
      );
    }

    const filterEstado = AdminUI.filters.citasEstado || "all";
    const filterProfesional = AdminUI.filters.citasProfesional || "all";
    const searchQuery = AdminUI.searchQuery || "";

    const filteredCitas = citas.filter((c) =>
      citaCoincideConFiltrosYBusqueda(
        c,
        filterEstado,
        filterProfesional,
        searchQuery,
      ),
    );

    container.innerHTML = `
      <div class="admin-module-citas" id="admin-module-citas">
            ${renderAdminEditorialHeader({
              hanko: "予約",
              kicker: "ADMINISTRACIÓN ／ PET LAND",
              title: "Gestión de citas",
              subtitle: "Administración integral de atenciones y estados",
              artType: "citas",
              actionsHtml: `
                <button class="admin-btn admin-btn-primary" onclick="openNewAppointmentModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    ＋ Agendar nueva cita
                </button>
              `,
            })}

            <div class="admin-toolbar admin-toolbar-citas">
                <div class="admin-filter-group">
                    <div class="admin-search-input">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-citas" placeholder="Buscar mascota, cliente o veterinario..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'citas')">
                    </div>

                    <select class="admin-select" id="select-citas-estado" onchange="handleFilterChange('citasEstado', this.value, 'citas')">
                        <option value="all" ${filterEstado === "all" ? "selected" : ""}>Todos los estados</option>
                        <option value="Pendiente" ${filterEstado === "Pendiente" ? "selected" : ""}>Pendiente</option>
                        <option value="Confirmada" ${filterEstado === "Confirmada" ? "selected" : ""}>Confirmada</option>
                        <option value="En atención" ${filterEstado === "En atención" || filterEstado === "En atencion" ? "selected" : ""}>En atención</option>
                        <option value="Reprogramada" ${filterEstado === "Reprogramada" ? "selected" : ""}>Reprogramada</option>
                        <option value="Completada" ${filterEstado === "Completada" ? "selected" : ""}>Completada</option>
                        <option value="Cancelada" ${filterEstado === "Cancelada" ? "selected" : ""}>Cancelada</option>
                    </select>

                    <select class="admin-select" id="select-citas-profesional" onchange="handleFilterChange('citasProfesional', this.value, 'citas')">
                        <option value="all">Todos los profesionales</option>
                        ${profesionales
                          .map((p) => {
                            const profNom =
                              `${p.nombre || ""} ${p.apellido || ""}`.trim() ||
                              p.email;
                            return `<option value="${escapeHtml(profNom)}" ${filterProfesional === profNom ? "selected" : ""}>${escapeHtml(profNom)}</option>`;
                          })
                          .join("")}
                    </select>

                    <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="btn-limpiar-filtros-citas-admin" onclick="limpiarFiltrosCitasAdmin()" title="Restablecer filtros de citas">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 6px;"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg>
                        Limpiar filtros
                    </button>
                </div>

                <div class="admin-toolbar-actions">
                    <button class="admin-btn admin-btn-outline" id="btn-exportar-citas-admin" onclick="exportAppointmentsCsv()">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        Exportar
                    </button>
                </div>
            </div>

            <div class="admin-card" style="padding: 0; overflow: hidden; border: 1px solid var(--color-suna); border-radius: 10px; background: var(--color-shiro);">
                <div class="admin-table-container" style="margin-bottom: 0; border: none; border-radius: 0;">
                    <table class="admin-table admin-table-citas">
                        <thead>
                            <tr style="background: #FAF7F0;">
                                <th class="col-cita-codigo">Código</th>
                                <th class="col-cita-fecha">Fecha / Hora</th>
                                <th class="col-cita-mascota">Mascota</th>
                                <th class="col-cita-cliente">Cliente / Tutor</th>
                                <th class="col-cita-veterinario">Veterinario</th>
                                <th class="col-cita-servicio">Servicio</th>
                                <th class="col-cita-estado">Estado</th>
                                <th class="col-cita-acciones" style="text-align:right">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="citas-table-body">
                            <!-- Filas renderizadas por renderCitasRowsOnly() -->
                        </tbody>
                    </table>
                </div>
            </div>
      </div>
    `;
    renderCitasRowsOnly();
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar el listado de citas desde el servidor.",
    );
  }
}

function renderClienteRowHtml(c) {
  const clientId = c.id_cliente || c.id;
  const nombreCompleto =
    `${c.nombre || ""} ${c.apellido || ""}`.trim() || "Cliente";

  const emailVal = c.email || c.correo || "--";
  const dirVal = c.direccion || "Sin dirección";
  const fechaVal =
    formatFechaVisual(
      c.fecha_registro || c.fecha_creacion || c.fechaRegistro || c.created_at,
    ) || "--";

  return `
    <tr>
        <td class="col-cliente-nombre">
            <strong>${escapeHtml(nombreCompleto)}</strong>
        </td>
        <td class="col-cliente-rut"><span class="cell-nowrap">${escapeHtml(c.rut || "--")}</span></td>
        <td class="col-cliente-tel"><span class="cell-nowrap">${escapeHtml(c.telefono || "--")}</span></td>
        <td class="col-cliente-email"><span class="cell-ellipsis" title="${escapeHtml(emailVal)}">${escapeHtml(emailVal)}</span></td>
        <td class="col-cliente-dir"><span class="cell-ellipsis" title="${escapeHtml(dirVal)}">${escapeHtml(dirVal)}</span></td>
        <td class="col-cliente-fecha"><span class="cell-nowrap">${escapeHtml(fechaVal)}</span></td>
        <td class="col-cliente-acciones">
            <div class="cell-actions">
                <button class="admin-btn-icon" title="Ver perfil" onclick="openClientProfileModal('${escapeHtml(clientId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                </button>
                <button class="admin-btn-icon" title="Editar cliente" onclick="openEditClientModal('${escapeHtml(clientId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button class="admin-btn-icon" title="Ver mascotas" onclick="openClientPetsModal('${escapeHtml(clientId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="4"/><path d="M7 6.5C7 5.12 5.88 4 4.5 4S2 5.12 2 6.5C2 7.88 3.12 9 4.5 9"/><path d="M19.5 4C18.12 4 17 5.12 17 6.5c0 1.38 1.12 2.5 2.5 2.5S22 7.88 22 6.5C22 5.12 20.88 4 19.5 4z"/></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

/**
 * Pet Land — Validación de RUT Chileno (Algoritmo Módulo 11)
 * Equivalente a la implementación del registro público y backend/utils/rut.php.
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
 * Pet Land — Manejador del evento blur para inputs de RUT en Clientes
 */
function handleRutInputBlur(inputEl) {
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
    showToast("El RUT ingresado no es válido.", "warning");
  }
}

function normalizarRutBusqueda(val) {
  if (!val) return "";
  return String(val)
    .replace(/[^0-9kK]/g, "")
    .toUpperCase();
}

function normalizarTextoBusqueda(val) {
  if (!val) return "";
  return String(val)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function clienteCoincideConBusqueda(cliente, rawQuery) {
  if (!rawQuery) return true;
  const q = String(rawQuery).toLowerCase().trim();
  if (!q) return true;
  const qNorm = normalizarTextoBusqueda(rawQuery);

  const nombreCompleto =
    `${cliente.nombre || ""} ${cliente.apellido || ""}`.toLowerCase();
  const nombreNorm = normalizarTextoBusqueda(nombreCompleto);
  const rutOriginal = String(cliente.rut || "").toLowerCase();
  const email = String(cliente.email || cliente.correo || "").toLowerCase();
  const emailNorm = normalizarTextoBusqueda(email);
  const tel = String(cliente.telefono || "").toLowerCase();
  const dir = String(cliente.direccion || "").toLowerCase();
  const dirNorm = normalizarTextoBusqueda(dir);

  // 1. Coincidencia textual estándar e insensible a tildes/acentos
  if (
    nombreCompleto.includes(q) ||
    nombreNorm.includes(qNorm) ||
    rutOriginal.includes(q) ||
    email.includes(q) ||
    emailNorm.includes(qNorm) ||
    tel.includes(q) ||
    dir.includes(q) ||
    dirNorm.includes(qNorm)
  ) {
    return true;
  }

  // 2. Coincidencia flexible de RUT (permite buscar con o sin puntos, guiones o espacios)
  const esPosibleRut = /^[0-9kK.\s-]+$/.test(q) && /[0-9kK]/.test(q);
  if (esPosibleRut) {
    const qNormRut = normalizarRutBusqueda(q);
    const rutNorm = normalizarRutBusqueda(cliente.rut);
    if (qNormRut && rutNorm && rutNorm.includes(qNormRut)) {
      return true;
    }
  }

  return false;
}

function renderClientesRowsOnly() {
  let tbody = document.getElementById("clientes-table-body");
  const query = AdminUI.searchQuery || "";
  const clientes = AdminUI.activeData.clientes || [];
  const filtered = clientes.filter((c) => clienteCoincideConBusqueda(c, query));

  if (!tbody) {
    const card = document.querySelector("#admin-main-content .admin-card");
    if (!card || clientes.length === 0) return;
    card.innerHTML = `
      <div class="admin-table-container">
          <table class="admin-table admin-table-clientes">
              <thead>
                  <tr>
                      <th class="col-cliente-nombre">Nombre y Apellido</th>
                      <th class="col-cliente-rut">RUT</th>
                      <th class="col-cliente-tel">Teléfono</th>
                      <th class="col-cliente-email">Correo electrónico</th>
                      <th class="col-cliente-dir">Dirección</th>
                      <th class="col-cliente-fecha">Fecha Registro</th>
                      <th class="col-cliente-acciones">Acciones</th>
                  </tr>
              </thead>
              <tbody id="clientes-table-body"></tbody>
          </table>
      </div>
    `;
    tbody = document.getElementById("clientes-table-body");
    if (!tbody) return;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron clientes que coincidan con "${escapeHtml(AdminUI.searchQuery)}".</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((c) => renderClienteRowHtml(c)).join("");
}

/* ── 9.3 Cargar Clientes (tabla: clientes) ── */
async function cargarClientes() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando directorio de clientes desde el servidor...",
  );

  try {
    const rawClientes = await ApiService.getClients();
    const clientes = ensureArray(rawClientes);
    AdminUI.activeData.clientes = clientes;

    const searchQuery = AdminUI.searchQuery || "";
    const filteredClientes = clientes.filter((c) =>
      clienteCoincideConBusqueda(c, searchQuery),
    );

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "顧客",
              kicker: "管理 ／ PET LAND",
              title: "Directorio de clientes",
              subtitle:
                "Gestión de tutores registrados, datos de contacto y fichas asociadas",
              artType: "clientes",
              actionsHtml: `
                <button class="admin-btn admin-btn-primary" onclick="openNewClientModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    + Nuevo cliente
                </button>
              `,
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group">
                    <div class="admin-search-input">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-clientes" placeholder="Buscar por nombre, RUT, email o telefono..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'clientes')">
                    </div>
                </div>
            </div>

            <div class="admin-card">
                ${
                  clientes.length > 0
                    ? `
                <div class="admin-table-container">
                    <table class="admin-table admin-table-clientes">
                        <thead>
                            <tr>
                                <th class="col-cliente-nombre">Nombre y Apellido</th>
                                <th class="col-cliente-rut">RUT</th>
                                <th class="col-cliente-tel">Teléfono</th>
                                <th class="col-cliente-email">Correo electrónico</th>
                                <th class="col-cliente-dir">Dirección</th>
                                <th class="col-cliente-fecha">Fecha Registro</th>
                                <th class="col-cliente-acciones">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="clientes-table-body">
                            ${
                              filteredClientes.length > 0
                                ? filteredClientes
                                    .map((c) => renderClienteRowHtml(c))
                                    .join("")
                                : `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron clientes que coincidan con "${escapeHtml(AdminUI.searchQuery || "")}".</td></tr>`
                            }
                        </tbody>
                    </table>
                </div>`
                    : renderEmptyState(
                        "Sin clientes registrados",
                        "No se hallaron clientes registrados en el sistema.",
                      )
                }
            </div>
        `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar el directorio de clientes desde el servidor.",
    );
  }
}

function renderMascotaRowHtml(m) {
  const petId = m.id_mascota || m.id;
  const tutorNom =
    m.nombre_tutor || m.tutor || `Cliente #${m.id_cliente || ""}`;
  const edadCalculada = calcularEdad(m.fecha_nacimiento);
  const pesoVal =
    m.peso_kg !== undefined && m.peso_kg !== null && m.peso_kg !== ""
      ? m.peso_kg
      : m.peso || "";
  const pesoStr = pesoVal ? `${Number(pesoVal).toFixed(2)} kg` : "-- kg";

  return `
    <tr>
        <td>
            <div class="cell-patient">
                ${getPetAvatarHtml(m, 36)}
                <div class="patient-info-text">
                    <strong>${escapeHtml(m.nombre)}</strong>
                    <span>ID: #${escapeHtml(petId)}</span>
                </div>
            </div>
        </td>
        <td><strong>${escapeHtml(tutorNom)}</strong></td>
        <td>
            <div>${escapeHtml(m.especie || "Canino")}</div>
            <span style="font-size:11px;color:var(--admin-text-muted)">${escapeHtml(m.raza || "--")}</span>
        </td>
        <td>${escapeHtml(formatFechaVisual(m.fecha_nacimiento) || "--")}</td>
        <td>${escapeHtml(m.sexo || "--")}</td>
        <td>
            <strong>${escapeHtml(edadCalculada)}</strong>
            <div style="font-size:11px;color:var(--admin-text-muted)">${escapeHtml(pesoStr)}</div>
        </td>
        <td style="max-width:200px;font-size:12px;color:var(--admin-text-muted)">${escapeHtml(m.alergias_notas || m.observaciones || "Sin observaciones")}</td>
        <td>
            <div class="cell-actions">
                <button class="admin-btn-icon" title="Ver Ficha" onclick="openPetClinicalRecord('${escapeHtml(petId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                </button>
                <button class="admin-btn-icon" title="Editar mascota" onclick="openEditPetModal('${escapeHtml(petId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

/**
 * Pet Land — Filtro de Búsqueda de Mascotas (Catálogo de Mascotas)
 * Permite búsquedas exactas por ID (#ID o ID numérico), y coincidencias
 * por nombre, tutor, raza y microchip tolerantes a tildes y mayúsculas/minúsculas.
 */
function mascotaCoincideConNombre(mascota, rawQuery) {
  if (!rawQuery) return true;
  const q = String(rawQuery).toLowerCase().trim();
  if (!q) return true;

  const petId = String(mascota.id_mascota || mascota.id || "").trim();

  // 1. Regla: Consulta con formato '#' seguido únicamente de dígitos (ej: "#4", "#310")
  // Búsqueda exclusiva y exacta por ID
  if (/^#\d+$/.test(q)) {
    const cleanId = q.slice(1);
    return petId === cleanId;
  }

  // 2. Regla: Consulta compuesta únicamente por dígitos (ej: "4", "310", "981098123")
  if (/^\d+$/.test(q)) {
    // 2.1 Prioridad: Coincidencia exacta por ID
    if (petId === q) {
      return true;
    }

    // 2.2 Nombre que contenga el número (ej: "Perro 4", "Thor 2")
    const nombre = String(mascota.nombre || "")
      .toLowerCase()
      .trim();
    if (nombre.includes(q)) {
      return true;
    }

    // 2.3 Búsqueda parcial de microchip cuando la consulta tenga al menos 5 dígitos
    // (evita que números cortos como "4" o "12" devuelvan masivamente mascotas por su microchip de 15 dígitos)
    const microchip = String(mascota.microchip || "")
      .toLowerCase()
      .trim();
    if (q.length >= 5 && microchip && microchip.includes(q)) {
      return true;
    }

    return false;
  }

  // 3. Regla: Consultas de texto general (nombre, tutor, raza, microchip)
  const normQ = q.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // 3.1 Nombre de la mascota (tolerante a tildes)
  const nombre = String(mascota.nombre || "")
    .toLowerCase()
    .trim();
  const normNombre = nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (nombre.includes(q) || normNombre.includes(normQ)) return true;

  // 3.2 Tutor (nombre, apellido o razón social)
  const tutor = String(
    mascota.tutor ||
      mascota.nombre_tutor ||
      `${mascota.tutor_nombre || ""} ${mascota.tutor_apellido || ""}`.trim() ||
      "",
  )
    .toLowerCase()
    .trim();
  const normTutor = tutor.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (tutor && (tutor.includes(q) || normTutor.includes(normQ))) return true;

  // 3.3 Raza
  const raza = String(mascota.raza || "")
    .toLowerCase()
    .trim();
  const normRaza = raza.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (raza && (raza.includes(q) || normRaza.includes(normQ))) return true;

  // 3.4 Microchip (para consultas de texto o alfanuméricas)
  const microchip = String(mascota.microchip || "")
    .toLowerCase()
    .trim();
  if (microchip && microchip.includes(q)) return true;

  return false;
}

function renderMascotasRowsOnly() {
  const tbody = document.getElementById("mascotas-table-body");
  if (!tbody) {
    cargarMascotas();
    return;
  }
  const query = (AdminUI.searchQuery || "").toLowerCase().trim();
  const mascotas = AdminUI.activeData.mascotas || [];
  const filtered = mascotas.filter((m) => mascotaCoincideConNombre(m, query));

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron mascotas que coincidan con "${escapeHtml(AdminUI.searchQuery)}".</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((m) => renderMascotaRowHtml(m)).join("");
}

/* ── 9.4 Cargar Mascotas (tabla: mascotas) ── */
async function cargarMascotas() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando registro de pacientes desde el servidor...",
  );

  try {
    const rawMascotas = await ApiService.getPets();
    const mascotas = ensureArray(rawMascotas);
    AdminUI.activeData.mascotas = mascotas;

    const searchQuery = (AdminUI.searchQuery || "").toLowerCase().trim();
    const filteredMascotas = mascotas.filter((m) =>
      mascotaCoincideConNombre(m, searchQuery),
    );

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "患者",
              kicker: "管理 ／ PET LAND",
              title: "Catálogo de mascotas",
              subtitle:
                "Registro de pacientes caninos y felinos, fichas clínicas y tutores",
              artType: "mascotas",
              actionsHtml: `
                <button class="admin-btn admin-btn-primary" onclick="openNewPetModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    + Nueva mascota
                </button>
              `,
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group">
                    <div class="admin-search-input">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-mascotas" placeholder="Buscar por nombre, tutor, raza, microchip o ID..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'mascotas')">
                    </div>
                </div>
            </div>

            <div class="admin-card">
                ${
                  mascotas.length > 0
                    ? `
                <div class="admin-table-container">
                    <table class="admin-table admin-table-mascotas">
                        <thead>
                            <tr>
                                <th class="col-mascota-nombre">Mascota</th>
                                <th class="col-mascota-tutor">Tutor</th>
                                <th class="col-mascota-especie">Especie / Raza</th>
                                <th class="col-mascota-nacimiento">Fecha de Nacimiento</th>
                                <th class="col-mascota-sexo">Sexo</th>
                                <th class="col-mascota-edad-peso">Edad / Peso</th>
                                <th class="col-mascota-observaciones">Observaciones</th>
                                <th class="col-mascota-acciones">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="mascotas-table-body">
                            ${
                              filteredMascotas.length > 0
                                ? filteredMascotas
                                    .map((m) => renderMascotaRowHtml(m))
                                    .join("")
                                : `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron mascotas que coincidan con "${escapeHtml(AdminUI.searchQuery)}".</td></tr>`
                            }
                        </tbody>
                    </table>
                </div>`
                    : renderEmptyState(
                        "Sin mascotas registradas",
                        "No hay pacientes registrados en el sistema.",
                      )
                }
            </div>
        `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar el listado de mascotas desde el servidor.",
    );
  }
}

function getProfessionalPhotoUrl(p) {
  if (!p) return "img/demo/vet-male.jpg";
  const profId = Number(p.id_profesional || p.id);
  const nom = (p.nombre || "").toLowerCase();
  const ape = (p.apellido || "").toLowerCase();

  // Prioridad Máxima: Sincronización exacta con fuente de verdad única en assets/images/profesionales/
  if (
    profId === 1 ||
    nom.includes("andrés") ||
    nom.includes("andres") ||
    ape.includes("muñoz") ||
    ape.includes("munoz")
  ) {
    return "assets/images/profesionales/vet-1.jpg";
  }
  if (
    profId === 2 ||
    ape.includes("herrera") ||
    (nom.includes("camila") &&
      !nom.includes("fuentes") &&
      !ape.includes("fuentes"))
  ) {
    return "assets/images/profesionales/vet-2.jpg";
  }

  const raw = (p.foto_url || p.foto || p.imagen || p.avatar || "").trim();
  if (
    raw &&
    !raw.includes("avatar-default") &&
    !raw.includes("placeholder") &&
    !raw.includes("default.svg")
  ) {
    if (
      raw === "img/vet-1.jpg" ||
      raw === "assets/images/profesionales/vet-1.jpg"
    )
      return "assets/images/profesionales/vet-1.jpg";
    if (
      raw === "img/vet-2.jpg" ||
      raw === "assets/images/profesionales/vet-2.jpg"
    )
      return "assets/images/profesionales/vet-2.jpg";
    return raw;
  }

  const knownPhotos = {
    1: "assets/images/profesionales/vet-1.jpg",
    2: "assets/images/profesionales/vet-2.jpg",
    3: "assets/images/profesionales/valentina-morales.jpg",
    4: "assets/images/profesionales/matias-silva.jpg",
    5: "assets/images/profesionales/camila-fuentes.jpg",
    6: "assets/images/profesionales/dr-nicolas-rojas.jpg",
    7: "assets/images/profesionales/valentina-morales.jpg",
    8: "assets/images/profesionales/matias-silva.jpg",
    9: "assets/images/profesionales/camila-fuentes.jpg",
    10: "assets/images/profesionales/dr-nicolas-rojas.jpg",
  };
  if (knownPhotos[profId]) return knownPhotos[profId];
  if (nom.includes("valentina") || nom.includes("morales")) {
    return "assets/images/profesionales/valentina-morales.jpg";
  }
  if (
    nom.includes("matías") ||
    nom.includes("matias") ||
    nom.includes("silva")
  ) {
    return "assets/images/profesionales/matias-silva.jpg";
  }
  if (nom.includes("fuentes")) {
    return "assets/images/profesionales/camila-fuentes.jpg";
  }
  return "img/demo/vet-male.jpg";
}

function renderProPaginationHtml(totalItems, currentPage = 1, pageSize = 8) {
  if (totalItems <= pageSize) {
    return "";
  }
  const totalPages = Math.ceil(totalItems / pageSize);
  if (totalPages <= 1) {
    return "";
  }
  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, totalItems);

  let pageButtons = "";
  for (let i = 1; i <= totalPages; i++) {
    pageButtons += `<button class="admin-page-btn ${i === currentPage ? "active" : ""}">${i}</button>`;
  }

  return `
    <div class="admin-pagination-editorial">
        <span class="admin-pagination-info">Mostrando ${start} a ${end} de ${totalItems} profesionales</span>
        <div class="admin-pagination-controls">
            <button class="admin-page-btn" ${currentPage === 1 ? "disabled" : ""}>Anterior</button>
            ${pageButtons}
            <button class="admin-page-btn" ${currentPage === totalPages ? "disabled" : ""}>Siguiente</button>
        </div>
    </div>
  `;
}

function switchProView(mode, btn) {
  const targetMode = mode === "table" ? "table" : "cards";
  try {
    localStorage.setItem("petland_admin_profesionales_view", targetMode);
  } catch (e) {}

  const cardsEl = document.getElementById("pro-view-cards");
  const tableEl = document.getElementById("pro-view-table");
  if (btn && btn.parentElement) {
    btn.parentElement
      .querySelectorAll("button")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  }
  if (targetMode === "cards") {
    if (cardsEl) cardsEl.style.display = "block";
    if (tableEl) tableEl.style.display = "none";
  } else {
    if (cardsEl) cardsEl.style.display = "none";
    if (tableEl) tableEl.style.display = "block";
  }
}
window.switchProView = switchProView;

function renderProfesionalRowHtml(p) {
  const profId = p.id_profesional || p.id;
  const rawNom =
    `${p.nombre || ""} ${p.apellido || ""}`.trim() || "Profesional";
  let nombreDisplay = rawNom;
  if (!rawNom.startsWith("Dr.") && !rawNom.startsWith("Dra.")) {
    const isFemale =
      /^(Valentina|Camila|María|Maria|Sofía|Sofia|Ana|Lucía|Lucia)\b/i.test(
        p.nombre || "",
      );
    nombreDisplay = isFemale ? `Dra. ${rawNom}` : `Dr. ${rawNom}`;
  }
  const initials =
    `${(p.nombre || "?")[0]}${(p.apellido || "?")[0]}`.toUpperCase();
  const estadoProf = String(p.estado || "")
    .toLowerCase()
    .trim();
  const isActivo =
    estadoProf === "activo" ||
    p.activo === 1 ||
    p.activo === true ||
    p.activo === "1";
  const badgeClass = isActivo ? "activo" : "inactivo";
  const estadoTexto = isActivo ? "Activo" : "Inactivo";
  const photoUrl = getProfessionalPhotoUrl(p);

  return `
    <tr>
        <td>
            <div class="cell-patient">
                ${
                  photoUrl
                    ? `
                <div class="patient-avatar-mini" style="padding:0;overflow:hidden">
                    <img src="${photoUrl}" alt="${escapeHtml(nombreDisplay)}" style="width:100%;height:100%;object-fit:cover" data-initials="${escapeHtml(initials)}" onerror="this.onerror=null;this.parentElement.textContent=this.dataset.initials;">
                </div>
                `
                    : `
                <div class="patient-avatar-mini" style="background:linear-gradient(135deg,var(--color-sumi),#3d3a35);color:#fff;font-size:11px;font-weight:700">${escapeHtml(initials)}</div>
                `
                }
                <div class="patient-info-text">
                    <strong>${escapeHtml(nombreDisplay)}</strong>
                    <span>ID: #${escapeHtml(profId)}</span>
                </div>
            </div>
        </td>
        <td><strong>${escapeHtml(p.especialidad || "Medicina General")}</strong></td>
        <td><code style="font-size:11px">${escapeHtml(p.matricula_profesional || p.nro_colegiatura || "--")}</code></td>
        <td>
            <div>${escapeHtml(p.email || p.correo || "--")}</div>
            <span style="font-size:11px;color:var(--color-muted)">${escapeHtml(p.telefono || "--")}</span>
        </td>
        <td><span class="badge-status ${badgeClass}">● ${escapeHtml(estadoTexto)}</span></td>
        <td>
            <div class="cell-actions">
                <button class="admin-btn-icon" title="Editar profesional" onclick="openEditProfessionalModal('${escapeHtml(profId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button class="admin-btn-icon" title="${isActivo ? "Desactivar profesional" : "Activar profesional"}" onclick="toggleProfessionalStatus('${escapeHtml(profId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

function renderProfesionalCardHtml(p) {
  const profId = p.id_profesional || p.id;
  const rawNom =
    `${p.nombre || ""} ${p.apellido || ""}`.trim() || "Profesional";
  let nombreDisplay = rawNom;
  if (!rawNom.startsWith("Dr.") && !rawNom.startsWith("Dra.")) {
    const isFemale =
      /^(Valentina|Camila|María|Maria|Sofía|Sofia|Ana|Lucía|Lucia)\b/i.test(
        p.nombre || "",
      );
    nombreDisplay = isFemale ? `Dra. ${rawNom}` : `Dr. ${rawNom}`;
  }
  const estadoProf = String(p.estado || "")
    .toLowerCase()
    .trim();
  const isActivo =
    estadoProf === "activo" ||
    p.activo === 1 ||
    p.activo === true ||
    p.activo === "1";
  const badgeClass = isActivo ? "activo" : "inactivo";
  const estadoTexto = isActivo ? "Activo" : "Inactivo";
  const photoUrl = getProfessionalPhotoUrl(p);

  const especialidadRaw = p.especialidad || "Medicina General";
  const especialidadUpper = especialidadRaw.toUpperCase();

  // Experiencia y Universidad reales (sin inventar datos)
  const expYears = p.experiencia_anos ? Number(p.experiencia_anos) : null;
  const expTexto = expYears ? `${expYears} años de experiencia` : "Sin registro";
  const universidadTexto =
    p.universidad && String(p.universidad).trim() !== ""
      ? String(p.universidad).trim()
      : "Universidad no registrada";
  const citasSemana =
    typeof p.citas_semana !== "undefined" && p.citas_semana !== null
      ? Number(p.citas_semana)
      : 0;

  return `
    <div class="pro-card">
        <!-- 1. Decoración superior: Sakura izquierda + Indicador estado derecha -->
        <div class="pro-card-decor-sakura" aria-hidden="true">
            <svg viewBox="0 0 28 28" fill="none" stroke="#B28A4A" stroke-width="1.2">
                <path d="M14 6 C12 2, 8 2, 7 6 C6 10, 10 13, 14 14 Z" fill="#C63C32" fill-opacity="0.4" />
                <path d="M22 14 C26 12, 26 8, 22 7 C18 6, 15 10, 14 14 Z" fill="#C63C32" fill-opacity="0.4" />
                <path d="M14 22 C16 26, 20 26, 21 22 C22 18, 18 15, 14 14 Z" fill="#C63C32" fill-opacity="0.4" />
                <path d="M6 14 C2 16, 2 20, 6 21 C10 22, 13 18, 14 14 Z" fill="#C63C32" fill-opacity="0.4" />
                <circle cx="14" cy="14" r="2.5" fill="#B28A4A" />
            </svg>
        </div>
        <div class="pro-card-status-dot ${badgeClass}" title="Estado: ${escapeHtml(estadoTexto)}"></div>

        <!-- 2. Fotografía circular centrada controlada de 150px -->
        <div class="pro-card-photo-box">
            <img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(nombreDisplay)}">
        </div>

        <!-- 3. Identidad: Nombre, Especialidad, Profesión -->
        <h3 class="pro-card-name">${escapeHtml(nombreDisplay)}</h3>
        <div class="pro-card-specialty">${escapeHtml(especialidadUpper)}</div>
        <div class="pro-card-role-sub">Médico Veterinario</div>

        <!-- 4. Información profesional con iconos Kin Gold -->
        <div class="pro-card-credentials">
            <div class="pro-cred-item">
                <svg class="pro-cred-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                <span>${escapeHtml(expTexto)}</span>
            </div>
            <div class="pro-cred-item">
                <svg class="pro-cred-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z"/>
                    <path d="M6 12v5c3 3 9 3 12 0v-5"/>
                </svg>
                <span>${escapeHtml(universidadTexto)}</span>
            </div>
        </div>

        <!-- 5. Divisor 1 -->
        <div class="pro-card-divider"></div>

        <!-- 6. Estadísticas y Estado (2 columnas) -->
        <div class="pro-card-stats-grid">
            <div class="pro-card-stat-col">
                <span class="pro-card-stat-title">Citas asignadas</span>
                <strong class="pro-card-stat-val">${escapeHtml(citasSemana)}</strong>
                <span class="pro-card-stat-sub">Esta semana</span>
            </div>
            <div class="pro-card-stat-col">
                <span class="pro-card-stat-title">Estado</span>
                <span class="pro-card-badge ${badgeClass}">${escapeHtml(estadoTexto)}</span>
            </div>
        </div>

        <!-- 7. Divisor 2 -->
        <div class="pro-card-divider"></div>

        <!-- 8. Botones de acción perfectamente alineados abajo -->
        <div class="pro-card-actions">
            <button type="button" class="pro-btn-profile" onclick="openEditProfessionalModal('${escapeHtml(profId)}')">
                Ver perfil
            </button>
            <button type="button" class="pro-btn-more" title="${isActivo ? "Desactivar profesional" : "Activar profesional"}" onclick="toggleProfessionalStatus('${escapeHtml(profId)}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="5" cy="12" r="1.5" fill="currentColor"/>
                    <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
                    <circle cx="19" cy="12" r="1.5" fill="currentColor"/>
                </svg>
            </button>
        </div>
    </div>`;
}

function renderProfesionalesRowsOnly() {
  const tbody = document.getElementById("profesionales-table-body");
  const cardsContainer = document.getElementById("pro-view-cards");
  if (!tbody && !cardsContainer) return;

  const query = (AdminUI.searchQuery || "").toLowerCase().trim();
  const filterEstado = (AdminUI.filters.profsEstado || "all").toLowerCase();
  const filterEspecialidad = (
    AdminUI.filters.profsEspecialidad || "all"
  ).toLowerCase();
  const filterSort = (AdminUI.filters.profsSort || "az").toLowerCase();

  const profesionales = [...(AdminUI.activeData.profesionales || [])];

  // Sorting
  profesionales.sort((a, b) => {
    const nomA = `${a.nombre || ""} ${a.apellido || ""}`.toLowerCase().trim();
    const nomB = `${b.nombre || ""} ${b.apellido || ""}`.toLowerCase().trim();
    if (filterSort === "za") return nomB.localeCompare(nomA);
    if (filterSort === "esp")
      return String(a.especialidad || "").localeCompare(
        String(b.especialidad || ""),
      );
    return nomA.localeCompare(nomB);
  });

  const filtered = profesionales.filter((p) => {
    const nombreCompleto =
      `${p.nombre || ""} ${p.apellido || ""}`.toLowerCase();
    const esp = String(p.especialidad || "").toLowerCase();
    const mat = String(
      p.matricula_profesional || p.nro_colegiatura || "",
    ).toLowerCase();
    const email = String(p.email || p.correo || "").toLowerCase();
    const uni = String(p.universidad || "").toLowerCase();
    const estado = String(
      p.estado || (p.activo ? "activo" : "inactivo"),
    ).toLowerCase();

    const matchesSearch =
      !query ||
      nombreCompleto.includes(query) ||
      esp.includes(query) ||
      mat.includes(query) ||
      uni.includes(query) ||
      email.includes(query);

    const matchesEstado = filterEstado === "all" || estado === filterEstado;
    const matchesEsp = (() => {
      if (filterEspecialidad === "all") return true;
      if (esp.includes(filterEspecialidad)) return true;
      // Normalización para especialidades compuestas (ej. 'medicina interna & felina' vs 'medicina felina')
      const espNorm = esp.replace(/&/g, " ").replace(/\s+/g, " ");
      const filterNorm = filterEspecialidad
        .replace(/&/g, " ")
        .replace(/\s+/g, " ");
      if (espNorm.includes(filterNorm)) return true;
      const filterWords = filterNorm.split(" ").filter(Boolean);
      return (
        filterWords.length > 0 && filterWords.every((w) => espNorm.includes(w))
      );
    })();

    return matchesSearch && matchesEstado && matchesEsp;
  });

  if (tbody) {
    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--color-muted)">No se encontraron profesionales que coincidan con los filtros.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map((p) => renderProfesionalRowHtml(p))
        .join("");
    }
  }

  if (cardsContainer) {
    if (filtered.length === 0) {
      cardsContainer.innerHTML = renderEmptyState(
        "Sin profesionales encontrados",
        "No se encontraron profesionales que coincidan con los filtros seleccionados.",
      );
    } else {
      cardsContainer.innerHTML = `
        <div class="pro-cards-grid">${filtered.map((p) => renderProfesionalCardHtml(p)).join("")}</div>
        ${renderProPaginationHtml(filtered.length)}
      `;
    }
  }
}

/* ── 9.5 Cargar Profesionales (tabla: profesionales) ── */
async function cargarProfesionales() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando equipo médico desde el servidor...",
  );

  try {
    const rawProfs = await ApiService.getProfessionals();
    const profesionales = ensureArray(rawProfs);
    AdminUI.activeData.profesionales = profesionales;

    const searchQuery = (AdminUI.searchQuery || "").toLowerCase().trim();
    const filterEstado = (AdminUI.filters.profsEstado || "all").toLowerCase();
    const filterEspecialidad = (
      AdminUI.filters.profsEspecialidad || "all"
    ).toLowerCase();
    const filterSort = (AdminUI.filters.profsSort || "az").toLowerCase();

    // Ordenamiento inicial
    profesionales.sort((a, b) => {
      const nomA = `${a.nombre || ""} ${a.apellido || ""}`.toLowerCase().trim();
      const nomB = `${b.nombre || ""} ${b.apellido || ""}`.toLowerCase().trim();
      if (filterSort === "za") return nomB.localeCompare(nomA);
      if (filterSort === "esp")
        return String(a.especialidad || "").localeCompare(
          String(b.especialidad || ""),
        );
      return nomA.localeCompare(nomB);
    });

    const filteredProfs = profesionales.filter((p) => {
      const nombreCompleto = `${p.nombre || ""} ${p.apellido || ""}`
        .trim()
        .toLowerCase();
      const esp = String(p.especialidad || "").toLowerCase();
      const mat = String(
        p.matricula_profesional || p.nro_colegiatura || "",
      ).toLowerCase();
      const email = String(p.email || p.correo || "").toLowerCase();
      const uni = String(p.universidad || "").toLowerCase();
      const estado = String(
        p.estado || (p.activo ? "activo" : "inactivo"),
      ).toLowerCase();

      const matchesSearch =
        !searchQuery ||
        nombreCompleto.includes(searchQuery) ||
        esp.includes(searchQuery) ||
        mat.includes(searchQuery) ||
        email.includes(searchQuery) ||
        uni.includes(searchQuery) ||
        String(p.telefono || "")
          .toLowerCase()
          .includes(searchQuery);

      const matchesEstado = filterEstado === "all" || estado === filterEstado;
      const matchesEsp = (() => {
        if (filterEspecialidad === "all") return true;
        if (esp.includes(filterEspecialidad)) return true;
        const espNorm = esp.replace(/&/g, " ").replace(/\s+/g, " ");
        const filterNorm = filterEspecialidad
          .replace(/&/g, " ")
          .replace(/\s+/g, " ");
        if (espNorm.includes(filterNorm)) return true;
        const filterWords = filterNorm.split(" ").filter(Boolean);
        return (
          filterWords.length > 0 &&
          filterWords.every((w) => espNorm.includes(w))
        );
      })();

      return matchesSearch && matchesEstado && matchesEsp;
    });

    const cardsFiltered = filteredProfs.filter((p) =>
      Boolean(getProfessionalPhotoUrl(p)),
    );
    const cardsHtml = cardsFiltered
      .map((p) => renderProfesionalCardHtml(p))
      .join("");

    // Determinar la vista activa (persistencia mediante localStorage)
    let activeProView = "cards";
    try {
      const savedView = localStorage.getItem(
        "petland_admin_profesionales_view",
      );
      if (savedView === "table" || savedView === "cards") {
        activeProView = savedView;
      }
    } catch (e) {}
    const isCardsView = activeProView === "cards";

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "獣医",
              kicker: "管理 ／ PET LAND",
              title: "Equipo médico veterinario",
              subtitle: "Profesionales de la salud y especialistas médicos",
              artType: "profesionales",
              actionsHtml: `
                <div class="pro-view-toggle">
                    <button class="${isCardsView ? "active" : ""}" onclick="switchProView('cards', this)" title="Vista tarjetas">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
                        Tarjetas
                    </button>
                    <button class="${!isCardsView ? "active" : ""}" onclick="switchProView('table', this)" title="Vista lista">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
                        Lista
                    </button>
                </div>
                <button class="admin-btn admin-btn-primary" onclick="openNewProfessionalModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    + Nuevo profesional
                </button>
              `,
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group">
                    <div class="admin-search-input">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-profesionales" placeholder="Buscar profesional..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'profesionales')">
                    </div>

                    <select class="admin-select" onchange="handleFilterChange('profsEstado', this.value, 'profesionales')">
                        <option value="all" ${filterEstado === "all" ? "selected" : ""}>Todos los estados</option>
                        <option value="activo" ${filterEstado === "activo" ? "selected" : ""}>Activo</option>
                        <option value="inactivo" ${filterEstado === "inactivo" ? "selected" : ""}>Inactivo</option>
                    </select>

                    <select class="admin-select" onchange="handleFilterChange('profsEspecialidad', this.value, 'profesionales')">
                        <option value="all" ${filterEspecialidad === "all" ? "selected" : ""}>Todas las especialidades</option>
                        <option value="Cirugía" ${filterEspecialidad === "cirugía" ? "selected" : ""}>Cirugía & Traumatología</option>
                        <option value="Medicina Felina" ${filterEspecialidad === "medicina felina" ? "selected" : ""}>Medicina Felina & Preventiva</option>
                        <option value="Medicina Interna" ${filterEspecialidad === "medicina interna" ? "selected" : ""}>Medicina Interna & Felina</option>
                        <option value="Dermatología" ${filterEspecialidad === "dermatología" ? "selected" : ""}>Dermatología & Nutrición</option>
                    </select>

                    <select class="admin-select" onchange="handleFilterChange('profsSort', this.value, 'profesionales')">
                        <option value="az" ${filterSort === "az" ? "selected" : ""}>Ordenar por: Nombre (A-Z)</option>
                        <option value="za" ${filterSort === "za" ? "selected" : ""}>Ordenar por: Nombre (Z-A)</option>
                        <option value="esp" ${filterSort === "esp" ? "selected" : ""}>Ordenar por: Especialidad</option>
                    </select>
                </div>
            </div>

            <!-- Card View -->
            <div id="pro-view-cards" style="${isCardsView ? "display:block" : "display:none"}">
                ${
                  cardsFiltered.length > 0
                    ? `
                <div class="pro-cards-grid">${cardsHtml}</div>
                ${renderProPaginationHtml(cardsFiltered.length)}
                `
                    : renderEmptyState(
                        "Sin profesionales encontrados",
                        "No se encontraron profesionales con fotografía válida para mostrar.",
                      )
                }
            </div>

            <!-- Table View -->
            <div id="pro-view-table" style="${!isCardsView ? "display:block" : "display:none"}">
                <div class="admin-card">
                    ${
                      filteredProfs.length > 0
                        ? `
                    <div class="admin-table-container">
                        <table class="admin-table admin-table-profesionales">
                            <thead>
                                <tr>
                                    <th class="col-prof-table-profesional">Profesional</th>
                                    <th class="col-prof-table-especialidad">Especialidad</th>
                                    <th class="col-prof-table-matricula">Matricula Profesional</th>
                                    <th class="col-prof-table-contacto">Contacto</th>
                                    <th class="col-prof-table-estado">Estado</th>
                                    <th class="col-prof-table-acciones">Acciones</th>
                                </tr>
                            </thead>
                            <tbody id="profesionales-table-body">
                                ${filteredProfs.map((p) => renderProfesionalRowHtml(p)).join("")}
                            </tbody>
                        </table>
                    </div>`
                        : renderEmptyState(
                            "Sin profesionales encontrados",
                            "No se encontraron coincidencias en el equipo médico.",
                          )
                    }
                </div>
            </div>
        `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar el equipo médico desde el servidor.",
    );
  }
}

function renderServicioRowHtml(s) {
  const servId = s.id_servicio || s.id;
  const estadoServ = String(s.estado || "")
    .toLowerCase()
    .trim();
  const isActivo =
    estadoServ === "activo" ||
    s.activo === 1 ||
    s.activo === true ||
    s.activo === "1";

  return `
    <tr>
        <td><strong>${escapeHtml(s.nombre_servicio || s.nombre)}</strong></td>
        <td style="max-width:320px">${escapeHtml(s.descripcion || "--")}</td>
        <td><strong style="color:var(--brand-teal)">${formatPrecioCLP(s.precio)}</strong></td>
        <td>${escapeHtml(s.duracion_minutos || "--")} min</td>
        <td class="center-col status-cell"><span class="badge-status ${isActivo ? "activo" : "inactivo"}">● ${isActivo ? "Activo" : "Inactivo"}</span></td>
        <td>
            <div class="cell-actions">
                <button class="admin-btn-icon" title="Editar servicio" onclick="openEditServiceModal('${escapeHtml(servId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button class="admin-btn-icon" title="${isActivo ? "Desactivar servicio" : "Activar servicio"}" onclick="toggleServiceStatus('${escapeHtml(servId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

function handleFilterServiciosEstado(estado) {
  AdminUI.filters.serviciosEstado = (estado || "all").toLowerCase().trim();
  renderServiciosRowsOnly();
}

/**
 * Pet Land — Filtro por Nombre de Servicio (Catálogo de Servicios)
 * Realiza coincidencia por prefijo (desde el inicio del nombre), insensible
 * a mayúsculas/minúsculas y tolerante a tildes/acentos.
 */
function servicioCoincideConNombre(servicio, rawQuery) {
  if (!rawQuery) return true;
  const q = String(rawQuery).toLowerCase().trim();
  if (!q) return true;

  const nombre = String(servicio.nombre_servicio || servicio.nombre || "")
    .toLowerCase()
    .trim();
  if (!nombre) return false;

  // 1. Coincidencia directa por prefijo (insensible a mayúsculas/minúsculas)
  if (nombre.startsWith(q)) return true;

  // 2. Coincidencia por prefijo tolerante a tildes/acentos (ej: "ecografia" -> "Ecografía")
  const normNombre = nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const normQ = q.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return normNombre.startsWith(normQ);
}

function renderServiciosRowsOnly() {
  const tbody = document.getElementById("servicios-table-body");
  if (!tbody) {
    cargarServicios();
    return;
  }

  const query = (AdminUI.searchQuery || "").toLowerCase().trim();
  const filterEstado = (AdminUI.filters.serviciosEstado || "all")
    .toLowerCase()
    .trim();
  const servicios = AdminUI.activeData.servicios || [];

  const filtered = servicios.filter((s) => {
    if (query && !servicioCoincideConNombre(s, query)) {
      return false;
    }
    if (filterEstado !== "all") {
      const estado = String(s.estado || (s.activo ? "activo" : "inactivo"))
        .toLowerCase()
        .trim();
      const isActivo =
        estado === "activo" ||
        s.activo === 1 ||
        s.activo === true ||
        s.activo === "1";
      const sEstado = isActivo ? "activo" : "inactivo";
      if (sEstado !== filterEstado) {
        return false;
      }
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--color-muted)">No se encontraron servicios que coincidan con los filtros seleccionados.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((s) => renderServicioRowHtml(s)).join("");
}

/* ── 9.6 Cargar Servicios (tabla: servicios) ── */
async function cargarServicios() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando catálogo de servicios desde el servidor...",
  );

  try {
    const rawServicios = await ApiService.getServices();
    const servicios = ensureArray(rawServicios);
    AdminUI.activeData.servicios = servicios;

    const filterEstado = (AdminUI.filters.serviciosEstado || "all")
      .toLowerCase()
      .trim();
    const searchQuery = (AdminUI.searchQuery || "").toLowerCase().trim();

    const filteredServicios = servicios.filter((s) => {
      if (searchQuery && !servicioCoincideConNombre(s, searchQuery)) {
        return false;
      }
      if (filterEstado !== "all") {
        const estado = String(s.estado || (s.activo ? "activo" : "inactivo"))
          .toLowerCase()
          .trim();
        const isActivo =
          estado === "activo" ||
          s.activo === 1 ||
          s.activo === true ||
          s.activo === "1";
        const sEstado = isActivo ? "activo" : "inactivo";
        if (sEstado !== filterEstado) {
          return false;
        }
      }
      return true;
    });

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "診療",
              kicker: "ADMINISTRACIÓN ／ PET LAND",
              title: "Servicios veterinarios",
              subtitle:
                "Catálogo de prestaciones clínicas, tarifas y tiempos de atención",
              artType: "servicios",
              actionsHtml: `
                <button class="admin-btn admin-btn-primary" onclick="openNewServiceModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    + Nuevo servicio
                </button>
              `,
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group" style="flex-wrap: wrap; gap: 12px;">
                    <div class="admin-search-input" style="min-width: 240px;">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-servicios" placeholder="Buscar por nombre de servicio..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'servicios')">
                    </div>

                    <!-- Filtro Reactivo por Estado (RF-10) -->
                    <select class="admin-select" id="filter-servicios-estado" onchange="handleFilterServiciosEstado(this.value)" aria-label="Filtrar por estado del servicio">
                        <option value="all" ${filterEstado === "all" ? "selected" : ""}>Todos los estados</option>
                        <option value="activo" ${filterEstado === "activo" ? "selected" : ""}>Activos</option>
                        <option value="inactivo" ${filterEstado === "inactivo" ? "selected" : ""}>Inactivos</option>
                    </select>
                </div>
            </div>

            <div class="admin-card">
                ${
                  servicios.length > 0
                    ? `
                <div class="admin-table-container admin-table-container-servicios">
                    <table class="admin-table admin-table-servicios">
                        <thead>
                            <tr>
                                <th class="col-servicio-nombre">Servicio</th>
                                <th class="col-servicio-desc">Descripcion</th>
                                <th class="col-servicio-precio">Precio</th>
                                <th class="col-servicio-duracion">Duracion</th>
                                <th class="center-col status-col col-servicio-estado">Estado</th>
                                <th class="col-servicio-acciones">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="servicios-table-body">
                            ${
                              filteredServicios.length > 0
                                ? filteredServicios
                                    .map((s) => renderServicioRowHtml(s))
                                    .join("")
                                : `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--color-muted)">No se encontraron servicios que coincidan con los filtros seleccionados.</td></tr>`
                            }
                        </tbody>
                    </table>
                </div>`
                    : renderEmptyState(
                        "Sin servicios disponibles",
                        "No hay servicios registrados en el catálogo.",
                      )
                }
            </div>
        `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar el catálogo de servicios desde la base de datos.",
    );
  }
}

function renderHorarioRowHtml(h) {
  const idHorario = h.id_horario || h.id;
  const diaNombre = h.dia_semana || getNombreDiaSemana(h.dia_semana);
  const horaApertura =
    String(h.hora_inicio || h.hora_apertura || "").slice(0, 5) || "--:--";
  const horaCierre =
    String(h.hora_fin || h.hora_cierre || "").slice(0, 5) || "--:--";
  const profesionalNom = h.nombre_profesional || "Por asignar";
  const especialidad = h.especialidad || "Medicina General";
  const isActivo =
    Number(h.activo) === 1 || h.activo === true || h.activo === "1";

  return `
    <tr>
        <td><strong>${escapeHtml(diaNombre)}</strong></td>
        <td>
            <div class="professional-cell">
                <div class="professional-avatar" aria-hidden="true">Dr</div>
                <div class="professional-info">
                    <strong>${escapeHtml(profesionalNom)}</strong>
                    <span>${escapeHtml(especialidad)}</span>
                </div>
            </div>
        </td>
        <td><strong>${escapeHtml(horaApertura)}</strong> hrs</td>
        <td><strong>${escapeHtml(horaCierre)}</strong> hrs</td>
        <td>
            <span class="badge-status ${isActivo ? "activo" : "inactivo"}">
                ● ${isActivo ? "Abierto" : "Cerrado"}
            </span>
        </td>
        <td style="text-align:right">
            <div class="horarios-actions">
                <button type="button" class="admin-btn admin-btn-outline admin-btn-sm btn-editar-horario" onclick="openEditScheduleModal('${escapeHtml(idHorario)}')">
                    Editar
                </button>
                <span class="horario-toggle-wrapper">
                    <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm btn-toggle-horario" onclick="toggleDayStatus('${escapeHtml(idHorario)}')">
                        ${isActivo ? "Cerrar" : "Abrir"}
                    </button>
                </span>
                <button type="button" class="btn-delete-horario" title="Eliminar horario" onclick="confirmDeleteSchedule('${escapeHtml(idHorario)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

function handleFilterHorariosProf(profId) {
  AdminUI.filters.horarioProf = profId;
  renderHorariosRowsOnly();
}

function handleFilterHorariosDia(dia) {
  AdminUI.filters.horarioDia = dia;
  renderHorariosRowsOnly();
}

function renderHorariosRowsOnly() {
  const tbody = document.getElementById("horarios-table-body");
  if (!tbody) {
    cargarHorarios();
    return;
  }

  const query = (AdminUI.searchQuery || "").toLowerCase().trim();
  const filterProf = AdminUI.filters.horarioProf || "all";
  const filterDia = AdminUI.filters.horarioDia || "all";
  const horarios = AdminUI.activeData.horarios || [];

  const filtered = horarios.filter((h) => {
    if (query) {
      const dia = String(h.dia_semana || "").toLowerCase();
      const prof = String(h.nombre_profesional || "").toLowerCase();
      const ini = String(h.hora_inicio || "").toLowerCase();
      const fin = String(h.hora_fin || "").toLowerCase();
      if (
        !dia.includes(query) &&
        !prof.includes(query) &&
        !ini.includes(query) &&
        !fin.includes(query)
      ) {
        return false;
      }
    }
    if (
      filterProf !== "all" &&
      String(h.id_profesional) !== String(filterProf)
    ) {
      return false;
    }
    if (
      filterDia !== "all" &&
      String(h.dia_semana).toLowerCase() !== String(filterDia).toLowerCase()
    ) {
      return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--color-muted)">No se encontraron horarios que coincidan con los criterios seleccionados.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((h) => renderHorarioRowHtml(h)).join("");
}

/* ── 9.7 Cargar Horarios (tabla: horarios) (RF-10) ── */
async function cargarHorarios() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando horarios de atención desde el servidor...",
  );

  try {
    const [rawHorarios, rawProfs] = await Promise.all([
      ApiService.getSchedules(),
      ApiService.getProfessionals().catch(() => []),
    ]);

    const horarios = ensureArray(rawHorarios);
    const profesionales = ensureArray(rawProfs);

    AdminUI.activeData.horarios = horarios;
    AdminUI.activeData.profesionales = profesionales;

    const filterProf = AdminUI.filters.horarioProf || "all";
    const filterDia = AdminUI.filters.horarioDia || "all";
    const searchQuery = (AdminUI.searchQuery || "").toLowerCase().trim();

    const filteredHorarios = horarios.filter((h) => {
      if (searchQuery) {
        const dia = String(h.dia_semana || "").toLowerCase();
        const prof = String(h.nombre_profesional || "").toLowerCase();
        const ini = String(h.hora_inicio || "").toLowerCase();
        const fin = String(h.hora_fin || "").toLowerCase();
        if (
          !dia.includes(searchQuery) &&
          !prof.includes(searchQuery) &&
          !ini.includes(searchQuery) &&
          !fin.includes(searchQuery)
        ) {
          return false;
        }
      }
      if (
        filterProf !== "all" &&
        String(h.id_profesional) !== String(filterProf)
      ) {
        return false;
      }
      if (
        filterDia !== "all" &&
        String(h.dia_semana).toLowerCase() !== String(filterDia).toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    const profOptionsHtml = profesionales
      .filter(
        (p) =>
          String(p.estado || "").toLowerCase() === "activo" || p.activo == 1,
      )
      .map((p) => {
        const pId = p.id_profesional || p.id;
        const pNom =
          `${p.nombre || ""} ${p.apellido || ""}`.trim() || `Dr. #${pId}`;
        const isSelected = String(pId) === String(filterProf);
        return `<option value="${escapeHtml(pId)}" ${isSelected ? "selected" : ""}>${escapeHtml(pNom)}</option>`;
      })
      .join("");

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "時間",
              kicker: "ADMINISTRACIÓN ／ PET LAND",
              title: "Horarios de atención",
              subtitle:
                "Gestión de disponibilidad semanal, turnos médicos y bloqueos de agenda",
              artType: "horarios",
              actionsHtml: `
                <button class="admin-btn admin-btn-primary" onclick="openNewScheduleModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    + Nuevo horario
                </button>
                <button class="admin-btn admin-btn-outline" onclick="saveSchedulesChanges()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                    Sincronizar
                </button>
              `,
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group" style="flex-wrap: wrap; gap: 12px;">
                    <div class="admin-search-input" style="min-width: 240px;">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-horarios" placeholder="Buscar por día, profesional u hora..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'horarios')">
                    </div>

                    <!-- Filtro Reactivo por Profesional (RF-10) -->
                    <select class="admin-select" id="filter-horarios-prof" onchange="handleFilterHorariosProf(this.value)" aria-label="Filtrar por médico profesional">
                        <option value="all" ${filterProf === "all" ? "selected" : ""}>Todos los profesionales</option>
                        ${profOptionsHtml}
                    </select>

                    <!-- Filtro por Día de la Semana -->
                    <select class="admin-select" id="filter-horarios-dia" onchange="handleFilterHorariosDia(this.value)" aria-label="Filtrar por día de la semana">
                        <option value="all" ${filterDia === "all" ? "selected" : ""}>Todos los días</option>
                        <option value="Lunes" ${filterDia === "Lunes" ? "selected" : ""}>Lunes</option>
                        <option value="Martes" ${filterDia === "Martes" ? "selected" : ""}>Martes</option>
                        <option value="Miércoles" ${filterDia === "Miércoles" ? "selected" : ""}>Miércoles</option>
                        <option value="Jueves" ${filterDia === "Jueves" ? "selected" : ""}>Jueves</option>
                        <option value="Viernes" ${filterDia === "Viernes" ? "selected" : ""}>Viernes</option>
                        <option value="Sábado" ${filterDia === "Sábado" ? "selected" : ""}>Sábado</option>
                        <option value="Domingo" ${filterDia === "Domingo" ? "selected" : ""}>Domingo</option>
                    </select>
                </div>
            </div>

            <div class="admin-card">
                ${
                  horarios.length > 0
                    ? `
                <div class="admin-table-container">
                    <table class="admin-table admin-table-horarios">
                        <thead>
                            <tr>
                                <th class="col-horario-dia">Día de la semana</th>
                                <th class="col-horario-profesional">Profesional</th>
                                <th class="col-horario-apertura">Apertura</th>
                                <th class="col-horario-cierre">Cierre</th>
                                <th class="col-horario-estado">Estado</th>
                                <th class="col-horario-acciones">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="horarios-table-body">
                            ${
                              filteredHorarios.length > 0
                                ? filteredHorarios
                                    .map((h) => renderHorarioRowHtml(h))
                                    .join("")
                                : `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--color-muted)">No se encontraron horarios que coincidan con los filtros.</td></tr>`
                            }
                        </tbody>
                    </table>
                </div>`
                    : renderEmptyState(
                        "Sin horarios registrados",
                        "No hay turnos ni horarios configurados en el sistema.",
                      )
                }
            </div>
        `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar los horarios de atención desde la base de datos.",
    );
  }
}

function renderUsuarioRowHtml(u) {
  const usrId = u.id_usuario || u.id;
  const nombreCompleto =
    `${u.nombre || ""} ${u.apellido || ""}`.trim() || "Usuario";
  const rol = u.rol || "Cliente";
  const rolBg =
    rol === "Administrador"
      ? "var(--brand-purple-light)"
      : rol === "Veterinario"
        ? "var(--brand-blue-light)"
        : "var(--brand-teal-light)";

  const estadoUsuario = String(u.estado || (u.activo ? "activo" : "inactivo"))
    .toLowerCase()
    .trim();
  let badgeClass = "activo";
  let estadoTexto = "Activo";

  if (estadoUsuario === "bloqueado") {
    badgeClass = "cancelada";
    estadoTexto = "Bloqueado";
  } else if (estadoUsuario === "inactivo") {
    badgeClass = "inactivo";
    estadoTexto = "Inactivo";
  } else {
    badgeClass = "activo";
    estadoTexto = "Activo";
  }

  const isActivo = estadoUsuario === "activo";

  return `
    <tr>
        <td>
            <strong>${escapeHtml(nombreCompleto)}</strong>
            <div style="font-size:11px;color:var(--admin-text-muted)">ID: #${escapeHtml(usrId)}</div>
        </td>
        <td>${escapeHtml(u.email || u.correo || "--")}</td>
        <td>
            <span class="badge-status" style="background:${rolBg};color:var(--brand-navy)">
                ${escapeHtml(rol)}
            </span>
        </td>
        <td>${escapeHtml(u.telefono || "--")}</td>
        <td class="center-col status-cell"><span class="badge-status ${badgeClass}">● ${escapeHtml(estadoTexto)}</span></td>
        <td>${escapeHtml(u.fecha_registro || "--")}</td>
        <td>
            <div class="cell-actions">
                <button class="admin-btn-icon" title="Editar usuario" onclick="openEditUserModal('${escapeHtml(usrId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button class="admin-btn-icon" title="${isActivo ? "Desactivar usuario" : "Activar usuario"}" onclick="toggleUserStatus('${escapeHtml(usrId)}', this)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

function normalizarTextoBusquedaUsuario(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function usuarioCoincideConBusqueda(u, rawQuery) {
  if (!rawQuery) return true;
  const q = normalizarTextoBusquedaUsuario(rawQuery);
  if (!q) return true;

  // 1. Nombre y apellido: coincidencia con el inicio de cada palabra o nombre completo
  const nombre = normalizarTextoBusquedaUsuario(u.nombre || "");
  const apellido = normalizarTextoBusquedaUsuario(u.apellido || "");
  const nombreCompleto = `${nombre} ${apellido}`.trim();

  if (nombreCompleto.startsWith(q)) return true;

  const palabras = nombreCompleto.split(/\s+/).filter(Boolean);
  if (palabras.some((palabra) => palabra.startsWith(q))) return true;

  // 2. Correo electrónico: inicio del correo o nombre de usuario previo a '@'
  const email = String(u.email || u.correo || "").trim();
  if (email) {
    const normEmail = normalizarTextoBusquedaUsuario(email);
    if (normEmail.startsWith(q)) return true;

    const atIndex = normEmail.indexOf("@");
    const localPart = atIndex !== -1 ? normEmail.slice(0, atIndex) : normEmail;
    if (localPart.startsWith(q)) return true;

    const subpartesEmail = localPart.split(/[._-]/).filter(Boolean);
    if (subpartesEmail.some((p) => p.startsWith(q))) return true;
  }

  // 3. Rol asignado: coincidencia con el inicio del rol o palabras del rol
  const rol = normalizarTextoBusquedaUsuario(u.rol || "");
  if (rol) {
    if (rol.startsWith(q)) return true;
    const palabrasRol = rol.split(/\s+/).filter(Boolean);
    if (palabrasRol.some((p) => p.startsWith(q))) return true;
  }

  return false;
}

function renderUsuariosRowsOnly() {
  const tbody = document.getElementById("usuarios-table-body");
  if (!tbody) return;

  const query = (AdminUI.searchQuery || "").trim();
  const usuarios = AdminUI.activeData.usuarios || [];
  const filtered = usuarios.filter((u) => usuarioCoincideConBusqueda(u, query));

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron usuarios que coincidan con "${escapeHtml(AdminUI.searchQuery)}".</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((u) => renderUsuarioRowHtml(u)).join("");
}

/* ── 9.8 Cargar Usuarios (tabla: usuarios) ── */
async function cargarUsuarios() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando usuarios del sistema desde el servidor...",
  );

  try {
    const rawUsuarios = await ApiService.getUsers();
    const usuarios = ensureArray(rawUsuarios);
    AdminUI.activeData.usuarios = usuarios;

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "利用者",
              kicker: "管理 ／ PET LAND",
              title: "Usuarios del sistema",
              subtitle:
                "Control de cuentas de acceso, roles asignados y credenciales de seguridad",
              artType: "usuarios",
              actionsHtml: `
                <button class="admin-btn admin-btn-primary" onclick="openNewUserModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    + Nuevo usuario
                </button>
              `,
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group">
                    <div class="admin-search-input">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-usuarios" placeholder="Buscar por usuario, email o rol..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'usuarios')">
                    </div>
                </div>
            </div>

            <div class="admin-card">
                <div class="admin-table-container">
                    <table class="admin-table admin-table-usuarios">
                        <thead>
                            <tr>
                                <th class="col-usuario-nombre">Nombre completo</th>
                                <th class="col-usuario-email">Correo electronico</th>
                                <th class="col-usuario-rol">Rol asignado</th>
                                <th class="col-usuario-telefono">Telefono</th>
                                <th class="center-col status-col col-usuario-estado">Estado</th>
                                <th class="col-usuario-fecha">Fecha Registro</th>
                                <th class="col-usuario-acciones">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="usuarios-table-body">
                            <!-- Filas renderizadas por renderUsuariosRowsOnly() -->
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    renderUsuariosRowsOnly();
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar los usuarios desde el servidor.",
    );
  }
}

function renderOpinionRowHtml(op) {
  const idOp = op.id_opinion || op.id;
  const estado = op.estado || "Pendiente";
  const estrellas =
    "★".repeat(Number(op.calificacion) || 5) +
    "☆".repeat(5 - Math.min(5, Math.max(1, Number(op.calificacion) || 5)));
  const estadoBadgeClass =
    estado === "Aprobada"
      ? "confirmada"
      : estado === "Pendiente"
        ? "pendiente"
        : "cancelada";

  return `
    <tr>
        <td><strong>#${escapeHtml(idOp)}</strong></td>
        <td><strong>${escapeHtml(op.nombre_cliente || "Cliente")}</strong></td>
        <td style="color:#d97706;font-size:14px">${estrellas} (${escapeHtml(op.calificacion)}/5)</td>
        <td style="max-width:280px;white-space:normal">${escapeHtml(op.comentario)}</td>
        <td><span class="badge-status ${estadoBadgeClass}">${escapeHtml(estado)}</span></td>
        <td>${escapeHtml(op.fecha_registro || "--")}</td>
        <td>
            <div class="cell-actions">
                ${
                  estado === "Pendiente"
                    ? `
                    <button class="admin-btn admin-btn-outline admin-btn-sm" style="color:#059669;border-color:#059669" onclick="moderarOpinion('${escapeHtml(idOp)}', 'Aprobada')">
                        Aprobar
                    </button>
                    <button class="admin-btn admin-btn-ghost admin-btn-sm" style="color:#dc2626" onclick="moderarOpinion('${escapeHtml(idOp)}', 'Rechazada')">
                        Rechazar
                    </button>
                `
                    : estado === "Aprobada"
                      ? `
                    <button class="admin-btn admin-btn-ghost admin-btn-sm" style="color:#dc2626" onclick="moderarOpinion('${escapeHtml(idOp)}', 'Rechazada')">
                        Ocultar / Rechazar
                    </button>
                `
                      : `
                    <button class="admin-btn admin-btn-outline admin-btn-sm" style="color:#059669;border-color:#059669" onclick="moderarOpinion('${escapeHtml(idOp)}', 'Aprobada')">
                        Aprobar
                    </button>
                `
                }
            </div>
        </td>
    </tr>
    `;
}

function renderOpinionesRowsOnly() {
  const tbody = document.getElementById("opiniones-table-body");
  if (!tbody) return;

  const query = (AdminUI.searchQuery || "").toLowerCase().trim();
  const opiniones = AdminUI.activeData.opiniones || [];
  const filtered = opiniones.filter((op) => {
    if (!query) return true;
    const cli = String(op.nombre_cliente || "").toLowerCase();
    const com = String(op.comentario || "").toLowerCase();
    const est = String(op.estado || "").toLowerCase();
    return cli.includes(query) || com.includes(query) || est.includes(query);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--admin-text-muted)">No se encontraron opiniones que coincidan con "${escapeHtml(AdminUI.searchQuery)}".</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((op) => renderOpinionRowHtml(op)).join("");
}

/* ── 9.9 Modulos Complementarios de pet_land (Opiniones, Reportes, Configuracion) ── */
async function cargarOpiniones() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState("Cargando opiniones de clientes...");

  try {
    const rawOpiniones = await ApiService.getOpinions();
    const opiniones = ensureArray(rawOpiniones);
    AdminUI.activeData.opiniones = opiniones;

    const searchQuery = (AdminUI.searchQuery || "").toLowerCase().trim();
    const filteredOpiniones = opiniones.filter((op) => {
      if (!searchQuery) return true;
      const cli = String(op.nombre_cliente || "").toLowerCase();
      const com = String(op.comentario || "").toLowerCase();
      const est = String(op.estado || "").toLowerCase();
      return (
        cli.includes(searchQuery) ||
        com.includes(searchQuery) ||
        est.includes(searchQuery)
      );
    });

    container.innerHTML = `
            ${renderAdminEditorialHeader({
              hanko: "評価",
              kicker: "管理 ／ PET LAND",
              title: "Opiniones y testimonios",
              subtitle:
                "Calificaciones de atención veterinaria, moderación y testimonios de tutores",
              artType: "opiniones",
            })}

            <div class="admin-toolbar">
                <div class="admin-filter-group">
                    <div class="admin-search-input">
                        <span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
                        <input type="text" id="input-search-opiniones" placeholder="Buscar por cliente, comentario o estado..." value="${escapeHtml(AdminUI.searchQuery || "")}" oninput="handleTableSearch(this.value, 'opiniones')">
                    </div>
                </div>
            </div>

            <div class="admin-card">
                ${
                  filteredOpiniones.length > 0
                    ? `
                <div class="admin-table-container">
                    <table class="admin-table admin-table-opiniones">
                        <thead>
                            <tr>
                                <th class="col-opinion-numero">#</th>
                                <th class="col-opinion-cliente">Cliente</th>
                                <th class="col-opinion-calificacion">Calificacion</th>
                                <th class="col-opinion-comentario">Comentario</th>
                                <th class="col-opinion-estado">Estado</th>
                                <th class="col-opinion-fecha">Fecha</th>
                                <th class="col-opinion-acciones" style="text-align:right">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="opiniones-table-body">
                            ${filteredOpiniones.map((op) => renderOpinionRowHtml(op)).join("")}
                        </tbody>
                    </table>
                </div>`
                    : renderEmptyState(
                        "Sin opiniones registradas",
                        "Aun no hay testimonios en la base de datos.",
                      )
                }
            </div>
        `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar las opiniones desde el servidor.",
    );
  }
}

async function moderarOpinion(id_opinion, nuevoEstado) {
  try {
    await ApiService.updateOpinion(id_opinion, { estado: nuevoEstado });
    showToast(
      `Opinion #${id_opinion} marcada como "${nuevoEstado}"`,
      "success",
    );
    await cargarOpiniones();
  } catch (err) {
    showToast("No fue posible moderar la opinion en el servidor.", "error");
  }
}

/* ── 9.8.1 Módulo Solicitudes de Reposición (tabla: solicitudes_reposicion) ── */
function getEstadoSolicitudBadge(estado) {
  const est = String(estado || "Pendiente").trim();
  const estLower = est.toLowerCase();
  if (estLower === "pendiente") {
    return '<span class="badge-status pendiente">Pendiente</span>';
  } else if (estLower === "aprobada") {
    return '<span class="badge-status confirmada">Aprobada</span>';
  } else if (estLower === "recibida") {
    return '<span class="badge-status activo">Recibida</span>';
  } else if (estLower === "rechazada") {
    return '<span class="badge-status cancelada">Rechazada</span>';
  }
  return `<span class="badge-status pendiente">${escapeHtml(est)}</span>`;
}

function getPrioridadSolicitudBadge(prioridad) {
  const prio = String(prioridad || "Alta").trim();
  const prioLower = prio.toLowerCase();
  if (prioLower === "urgente") {
    return '<span class="badge-status cancelada" style="font-weight:700;">Urgente</span>';
  } else if (prioLower === "alta") {
    return '<span class="badge-status pendiente" style="font-weight:700;">Alta</span>';
  } else if (prioLower === "normal") {
    return '<span class="badge-status confirmada" style="font-weight:600;">Normal</span>';
  }
  return `<span class="badge-status pendiente">${escapeHtml(prio)}</span>`;
}

function renderSolicitudRowHtml(s) {
  const idSol = s.id_solicitud || s.id;
  const folioPadded = String(idSol).padStart(4, "0");
  const sku = s.sku || "--";
  const nombreProducto = s.nombre_producto || "Producto sin nombre";
  const solicitante = s.nombre_solicitante || "Personal de recepción";
  const cantidad = Number(s.cantidad_solicitada || 0);
  const unidad = s.unidad_medida || "unid.";
  const prioridadBadge = getPrioridadSolicitudBadge(s.prioridad);
  const estadoBadge = getEstadoSolicitudBadge(s.estado);
  const fecha = formatFechaVisual(s.fecha_solicitud || s.fecha);

  return `
    <tr class="solicitud-row" data-id="${escapeHtml(String(idSol))}">
      <td class="col-sol-folio">
        <span class="folio-badge">#${escapeHtml(folioPadded)}</span>
      </td>
      <td class="col-sol-producto">
        <div class="sol-product-info">
          <strong class="sol-product-name">${escapeHtml(nombreProducto)}</strong>
          <span class="sol-product-sku">SKU: ${escapeHtml(sku)}</span>
        </div>
      </td>
      <td class="col-sol-solicitante">
        <div class="sol-user-info">
          <strong class="sol-user-name">${escapeHtml(solicitante)}</strong>
          ${s.email_solicitante ? `<span class="sol-user-email">${escapeHtml(s.email_solicitante)}</span>` : ""}
        </div>
      </td>
      <td class="col-sol-cantidad">
        <div class="sol-qty-cell">
          <strong class="sol-qty-num">${cantidad}</strong>
          <span class="sol-qty-unit">${escapeHtml(unidad)}</span>
        </div>
      </td>
      <td class="col-sol-prioridad center-col">${prioridadBadge}</td>
      <td class="col-sol-estado center-col">${estadoBadge}</td>
      <td class="col-sol-fecha">${escapeHtml(fecha)}</td>
      <td class="col-sol-acciones">
        <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="openSolicitudDetailsModal(${idSol})" title="Ver detalle completo de solicitud">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          Ver detalle
        </button>
      </td>
    </tr>
  `;
}

function normalizarTextoBusquedaSolicitud(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function solicitudCoincideConBusqueda(s, rawQuery) {
  if (!rawQuery) return true;
  const q = normalizarTextoBusquedaSolicitud(rawQuery);
  if (!q) return true;

  // 1. Coincidencia con Folio (ej: "7", "#7", "0007", "#0007")
  const rawId = String(s.id_solicitud || s.id || "").trim();
  if (rawId) {
    const folioPadded = rawId.padStart(4, "0");
    const folioConHash = `#${folioPadded}`;
    const folioIdHash = `#${rawId}`;

    if (
      q === rawId ||
      q === folioPadded ||
      q === folioConHash ||
      q === folioIdHash
    ) {
      return true;
    }

    // Coincidencia con número sin ceros a la izquierda (ej: "#07", "007")
    const cleanQ = q.replace(/^#+/, "").trim();
    if (/^\d+$/.test(cleanQ)) {
      const numSinCeros = cleanQ.replace(/^0+/, "") || "0";
      if (numSinCeros === rawId) {
        return true;
      }
    }
  }

  // 2. Coincidencia con SKU, Nombre de Producto y Nombre del Solicitante (insensible a tildes/mayúsculas)
  const sku = normalizarTextoBusquedaSolicitud(s.sku || "");
  if (sku && sku.includes(q)) return true;

  const nombre = normalizarTextoBusquedaSolicitud(
    s.nombre_producto || s.producto || s.nombre || "",
  );
  if (nombre && nombre.includes(q)) return true;

  const solicitante = normalizarTextoBusquedaSolicitud(
    s.nombre_solicitante || s.solicitante || "",
  );
  if (solicitante && solicitante.includes(q)) return true;

  return false;
}

function filtrarSolicitudesLocal(solicitudes) {
  const searchQuery = (AdminUI.searchQuery || "").trim();
  const filterEstado = (AdminUI.filters.solicitudesEstado || "all")
    .toLowerCase()
    .trim();
  const filterPrioridad = (AdminUI.filters.solicitudesPrioridad || "all")
    .toLowerCase()
    .trim();

  return solicitudes.filter((s) => {
    // 1. Filtro Estado
    if (filterEstado !== "all") {
      const est = String(s.estado || "")
        .toLowerCase()
        .trim();
      if (est !== filterEstado) return false;
    }

    // 2. Filtro Prioridad
    if (filterPrioridad !== "all") {
      const prio = String(s.prioridad || "")
        .toLowerCase()
        .trim();
      if (prio !== filterPrioridad) return false;
    }

    // 3. Búsqueda por Folio, SKU, producto o solicitante
    if (searchQuery) {
      if (!solicitudCoincideConBusqueda(s, searchQuery)) {
        return false;
      }
    }

    return true;
  });
}

function renderSolicitudesRowsOnly() {
  const tbody = document.getElementById("solicitudes-table-body");
  const tableContainer = document.getElementById("solicitudes-table-container");
  const emptyContainer = document.getElementById("solicitudes-empty-container");
  const allSolicitudes = AdminUI.activeData.solicitudes || [];
  const filtered = filtrarSolicitudesLocal(allSolicitudes);

  if (tbody) {
    tbody.innerHTML = filtered.map((s) => renderSolicitudRowHtml(s)).join("");
  }

  if (tableContainer && emptyContainer) {
    if (filtered.length > 0) {
      tableContainer.style.display = "block";
      emptyContainer.style.display = "none";
    } else {
      tableContainer.style.display = "none";
      emptyContainer.style.display = "flex";

      if (allSolicitudes.length === 0) {
        emptyContainer.innerHTML = renderEmptyState(
          "No hay solicitudes de reposición registradas",
          "Cuando recepción genere solicitudes de abastecimiento aparecerán detalladas en este módulo.",
        );
      } else {
        emptyContainer.innerHTML = renderEmptyState(
          "No se encontraron solicitudes que coincidan con los filtros seleccionados",
          'Intenta modificar los términos de búsqueda o restablecer los filtros con el botón "Limpiar filtros".',
        );
      }
    }
  }
}

async function cargarSolicitudesReposicion() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando solicitudes de reposición desde MySQL...",
  );

  try {
    const rawRes = await ApiService.getReplenishmentRequests();
    const solicitudes = ensureArray(
      rawRes.data?.solicitudes || rawRes.solicitudes || rawRes.data || rawRes,
    );
    AdminUI.activeData.solicitudes = solicitudes;

    const filteredSolicitudes = filtrarSolicitudesLocal(solicitudes);

    const filterEstado = AdminUI.filters.solicitudesEstado || "all";
    const filterPrioridad = AdminUI.filters.solicitudesPrioridad || "all";

    const totalSol = solicitudes.length;
    const solPendientes = solicitudes.filter(
      (s) => String(s.estado || "").toLowerCase() === "pendiente",
    ).length;
    const solAprobadas = solicitudes.filter(
      (s) => String(s.estado || "").toLowerCase() === "aprobada",
    ).length;
    const solRecibidas = solicitudes.filter(
      (s) => String(s.estado || "").toLowerCase() === "recibida",
    ).length;
    const solRechazadas = solicitudes.filter(
      (s) => String(s.estado || "").toLowerCase() === "rechazada",
    ).length;

    AdminUI.solicitudesPendientesCount = solPendientes;
    const sideBadge = document.getElementById("sidebar-solicitudes-badge");
    if (sideBadge) {
      sideBadge.textContent = solPendientes;
      sideBadge.style.display = solPendientes > 0 ? "inline-flex" : "none";
    }

    container.innerHTML = `
      ${renderAdminEditorialHeader({
        hanko: "補給",
        kicker: "INVENTARIO Y REPOSICIÓN ／ PET LAND",
        title: "Solicitudes de Reposición de Inventario",
        subtitle:
          "Gestión, trazabilidad y resolución de órdenes de abastecimiento y reposición clínica veterinaria.",
        artType: "solicitudes",
        actionsHtml: `
          <button type="button" class="admin-btn admin-btn-primary" onclick="openNewProductModal()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            <span>+ Nuevo Producto</span>
          </button>
        `,
      })}

      ${renderInventarioSubtabsHtml("solicitudes")}

      <!-- 1. Grid de 4 KPIs de Solicitudes -->
      <div class="admin-kpis-grid">
        <div class="admin-kpi-card navy">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Total Solicitudes</span>
            <div class="admin-kpi-icon navy">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="2"/><path d="M9 14l2 2 4-4"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value">${totalSol}</div>
          <div class="admin-kpi-trend neutral">Registradas en sistema</div>
        </div>

        <div class="admin-kpi-card ${solPendientes > 0 ? "vermilion" : "gold"}">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Pendientes de Revisión</span>
            <div class="admin-kpi-icon ${solPendientes > 0 ? "vermilion" : "gold"}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value">${solPendientes}</div>
          <div class="admin-kpi-trend ${solPendientes > 0 ? "attention" : "positive"}">${solPendientes > 0 ? "Requieren aprobación" : "Al día"}</div>
        </div>

        <div class="admin-kpi-card gold">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Aprobadas en Espera</span>
            <div class="admin-kpi-icon gold">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value">${solAprobadas}</div>
          <div class="admin-kpi-trend positive">Esperando recepción física</div>
        </div>

        <div class="admin-kpi-card ${solRecibidas > 0 ? "koke" : "navy"}">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Recibidas en Bodega</span>
            <div class="admin-kpi-icon ${solRecibidas > 0 ? "koke" : "navy"}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value">${solRecibidas}</div>
          <div class="admin-kpi-trend positive">Ingresadas con lote</div>
        </div>
      </div>

      <!-- Toolbar con Buscador y Filtros combinables -->
      <div class="admin-toolbar">
        <div class="admin-filter-group" style="flex-wrap: wrap; gap: 12px;">
          <div class="admin-search-input" style="min-width: 280px;">
            <span class="icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
            </span>
            <input
              type="text"
              id="input-search-solicitudes"
              placeholder="Buscar por SKU, producto o solicitante..."
              value="${escapeHtml(AdminUI.searchQuery || "")}"
              oninput="handleTableSearch(this.value, 'solicitudes')"
            />
          </div>

          <select
            class="admin-select"
            id="select-filter-solicitudes-estado"
            onchange="handleFilterChange('solicitudesEstado', this.value, 'solicitudes')"
            style="min-width: 170px;"
          >
            <option value="all" ${filterEstado === "all" ? "selected" : ""}>Todos los estados</option>
            <option value="Pendiente" ${filterEstado === "Pendiente" ? "selected" : ""}>Pendientes</option>
            <option value="Aprobada" ${filterEstado === "Aprobada" ? "selected" : ""}>Aprobadas</option>
            <option value="Recibida" ${filterEstado === "Recibida" ? "selected" : ""}>Recibidas</option>
            <option value="Rechazada" ${filterEstado === "Rechazada" ? "selected" : ""}>Rechazadas</option>
          </select>

          <select
            class="admin-select"
            id="select-filter-solicitudes-prioridad"
            onchange="handleFilterChange('solicitudesPrioridad', this.value, 'solicitudes')"
            style="min-width: 170px;"
          >
            <option value="all" ${filterPrioridad === "all" ? "selected" : ""}>Todas las prioridades</option>
            <option value="Urgente" ${filterPrioridad === "Urgente" ? "selected" : ""}>Urgente</option>
            <option value="Alta" ${filterPrioridad === "Alta" ? "selected" : ""}>Alta</option>
            <option value="Normal" ${filterPrioridad === "Normal" ? "selected" : ""}>Normal</option>
          </select>

          <button
            type="button"
            class="admin-btn admin-btn-ghost admin-btn-sm"
            onclick="limpiarFiltrosSolicitudes()"
            title="Restablecer filtros"
          >
            Limpiar filtros
          </button>
        </div>
      </div>

      <!-- Tarjeta Principal con Tabla de Solicitudes -->
      <div class="admin-card">
        <div id="solicitudes-table-container" class="admin-table-container" style="display: ${filteredSolicitudes.length > 0 ? "block" : "none"};">
          <table class="admin-table admin-table-solicitudes">
            <thead>
              <tr>
                <th class="col-sol-folio">Folio</th>
                <th class="col-sol-producto">Producto y SKU</th>
                <th class="col-sol-solicitante">Solicitante</th>
                <th class="col-sol-cantidad">Cantidad</th>
                <th class="col-sol-prioridad center-col">Prioridad</th>
                <th class="col-sol-estado center-col">Estado</th>
                <th class="col-sol-fecha">Fecha</th>
                <th class="col-sol-acciones text-right">Acciones</th>
              </tr>
            </thead>
            <tbody id="solicitudes-table-body">
              ${filteredSolicitudes.map((s) => renderSolicitudRowHtml(s)).join("")}
            </tbody>
          </table>
        </div>

        <div id="solicitudes-empty-container" style="display: ${filteredSolicitudes.length === 0 ? "flex" : "none"};">
          ${
            solicitudes.length === 0
              ? renderEmptyState(
                  "No hay solicitudes de reposición registradas",
                  "Cuando recepción genere solicitudes de abastecimiento aparecerán detalladas en este módulo.",
                )
              : renderEmptyState(
                  "No se encontraron solicitudes que coincidan con los filtros seleccionados",
                  'Intenta modificar los términos de búsqueda o restablecer los filtros con el botón "Limpiar filtros".',
                )
          }
        </div>
      </div>
    `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar las solicitudes de reposición desde el servidor.",
    );
  }
}

function limpiarFiltrosSolicitudes() {
  AdminUI.searchQuery = "";
  AdminUI.filters.solicitudesEstado = "all";
  AdminUI.filters.solicitudesPrioridad = "all";

  const inputSearch = document.getElementById("input-search-solicitudes");
  const selEstado = document.getElementById("select-filter-solicitudes-estado");
  const selPrioridad = document.getElementById(
    "select-filter-solicitudes-prioridad",
  );

  if (inputSearch) inputSearch.value = "";
  if (selEstado) selEstado.value = "all";
  if (selPrioridad) selPrioridad.value = "all";

  renderSolicitudesRowsOnly();
}

function openSolicitudDetailsModal(idSolicitud) {
  const allSolicitudes = AdminUI.activeData.solicitudes || [];
  const s = allSolicitudes.find(
    (item) => String(item.id_solicitud || item.id) === String(idSolicitud),
  );

  if (!s) {
    showToast(
      "No se encontró el detalle de la solicitud seleccionada.",
      "error",
    );
    return;
  }

  const idSol = s.id_solicitud || s.id;
  const folioPadded = String(idSol).padStart(4, "0");
  const prioridadBadge = getPrioridadSolicitudBadge(s.prioridad);
  const estadoBadge = getEstadoSolicitudBadge(s.estado);
  const fechaSol = formatFechaHora(s.fecha_solicitud || s.fecha);
  const fechaRes = s.fecha_resolucion
    ? formatFechaHora(s.fecha_resolucion)
    : "Pendiente de resolución";
  const resolutor =
    s.nombre_resolucion || "Pendiente de revisión administrativa";

  const kickerEl = document.querySelector(
    "#admin-modal-box .admin-modal-kicker",
  );
  if (kickerEl)
    kickerEl.textContent = "GESTIÓN DE COMPRAS Y FARMACIA ／ PET LAND";

  const bodyHtml = `
    <div class="admin-details-grid">
      <div class="admin-detail-item">
        <span class="admin-detail-label">N° de Solicitud (Folio)</span>
        <span class="admin-detail-value" style="font-family: var(--font-mono, monospace); font-size: 1.1rem; font-weight: 700; color: var(--color-sumi);">
          #${escapeHtml(folioPadded)}
        </span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Estado de la Solicitud</span>
        <span class="admin-detail-value">${estadoBadge}</span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Producto / Fármaco</span>
        <span class="admin-detail-value" style="font-weight: 700; color: var(--color-sumi);">
          ${escapeHtml(s.nombre_producto || "Producto")}
        </span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Código / SKU</span>
        <span class="admin-detail-value" style="font-family: var(--font-mono, monospace); font-weight: 600;">
          ${escapeHtml(s.sku || "--")}
        </span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Cantidad Solicitada</span>
        <span class="admin-detail-value" style="font-weight: 700; font-size: 1.05rem; color: var(--color-sumi);">
          ${Number(s.cantidad_solicitada || 0)} ${escapeHtml(s.unidad_medida || "unidades")}
        </span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Prioridad de Reposición</span>
        <span class="admin-detail-value">${prioridadBadge}</span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Usuario Solicitante</span>
        <span class="admin-detail-value">
          <strong>${escapeHtml(s.nombre_solicitante || "Personal de recepción")}</strong>
          ${s.email_solicitante ? `<div style="font-size: 0.8rem; color: var(--color-muted);">${escapeHtml(s.email_solicitante)}</div>` : ""}
        </span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Fecha de Solicitud</span>
        <span class="admin-detail-value" style="color: var(--color-sumi);">
          ${escapeHtml(fechaSol)}
        </span>
      </div>

      <div class="admin-detail-item" style="grid-column: span 2;">
        <span class="admin-detail-label">Observaciones / Justificación de Compra</span>
        <div class="sol-obs-box">
          ${escapeHtml(s.observaciones || "Sin observaciones adicionales registradas.")}
        </div>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Resolución por Administración</span>
        <span class="admin-detail-value" style="color: var(--color-muted);">
          ${escapeHtml(resolutor)}
        </span>
      </div>

      <div class="admin-detail-item">
        <span class="admin-detail-label">Fecha de Resolución</span>
        <span class="admin-detail-value" style="color: var(--color-muted);">
          ${escapeHtml(fechaRes)}
        </span>
      </div>
    </div>
  `;

  const esPendiente =
    String(s.estado || "")
      .trim()
      .toLowerCase() === "pendiente";

  let footerHtml = "";
  if (esPendiente) {
    footerHtml = `
      <div style="display: flex; justify-content: space-between; align-items: center; width: 100%; gap: 12px; flex-wrap: wrap;">
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">
          Cerrar
        </button>
        <div style="display: flex; gap: 8px;">
          <button type="button" class="admin-btn" style="background: transparent; color: var(--color-vermilion); border: 1px solid var(--color-vermilion);" onclick="abrirConfirmacionRechazarSolicitud(${idSol})">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            Rechazar solicitud
          </button>
          <button type="button" class="admin-btn admin-btn-primary" onclick="abrirConfirmacionAprobarSolicitud(${idSol})">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><polyline points="20 6 9 17 4 12"/></svg>
            Aprobar solicitud
          </button>
        </div>
      </div>
    `;
  } else {
    footerHtml = `
      <div style="display: flex; justify-content: flex-end; width: 100%;">
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">
          Cerrar
        </button>
      </div>
    `;
  }

  openModal(
    `Detalle de Solicitud #${folioPadded}`,
    bodyHtml,
    footerHtml,
    false,
  );
  const modalBox = document.getElementById("admin-modal-box");
  if (modalBox) modalBox.classList.add("admin-modal-solicitud-detail");
}

function abrirConfirmacionAprobarSolicitud(idSolicitud) {
  const allSolicitudes = AdminUI.activeData.solicitudes || [];
  const s = allSolicitudes.find(
    (item) => String(item.id_solicitud || item.id) === String(idSolicitud),
  );

  if (!s) {
    showToast("No se encontró la información de la solicitud.", "error");
    return;
  }

  const idSol = s.id_solicitud || s.id;
  const folioPadded = String(idSol).padStart(4, "0");
  const cantidad = Number(s.cantidad_solicitada || 0);
  const unidad = s.unidad_medida || "unidades";
  const nombreProducto = s.nombre_producto || "Producto";

  const kickerEl = document.querySelector(
    "#admin-modal-box .admin-modal-kicker",
  );
  if (kickerEl) kickerEl.textContent = "APROBACIÓN DE REPOSICIÓN ／ PET LAND";

  const bodyHtml = `
    <div style="padding: 10px 0; text-align: center;">
      <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(101, 116, 90, 0.12); border: 1.5px solid rgba(101, 116, 90, 0.3); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px;">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-koke, #65745a)" stroke-width="2" width="24" height="24"><polyline points="20 6 9 17 4 12"/></svg>
      </div>
      <p style="font-size: 1.05rem; font-weight: 700; color: var(--color-sumi); margin-bottom: 6px;">
        ¿Confirmar aprobación?
      </p>
      <p style="font-size: 0.88rem; color: var(--color-muted); line-height: 1.5;">
        Se aprobará la solicitud <strong>#${escapeHtml(folioPadded)}</strong> de <strong>${cantidad} ${escapeHtml(unidad)}</strong> de <strong>${escapeHtml(nombreProducto)}</strong>.
      </p>
    </div>
  `;

  const footerHtml = `
    <div style="display: flex; justify-content: center; align-items: center; gap: 10px; width: 100%; flex-wrap: wrap;">
      <button type="button" class="admin-btn admin-btn-outline" onclick="openSolicitudDetailsModal(${idSol})">
        Cancelar
      </button>
      <button type="button" id="btn-confirm-aprobar-solicitud" class="admin-btn admin-btn-primary" onclick="ejecutarResolucionSolicitud(${idSol}, 'aprobar')">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><polyline points="20 6 9 17 4 12"/></svg>
        Confirmar aprobación
      </button>
    </div>
  `;

  openModal("Confirmar Aprobación", bodyHtml, footerHtml, false);
}

function abrirConfirmacionRechazarSolicitud(idSolicitud) {
  const allSolicitudes = AdminUI.activeData.solicitudes || [];
  const s = allSolicitudes.find(
    (item) => String(item.id_solicitud || item.id) === String(idSolicitud),
  );

  if (!s) {
    showToast("No se encontró la información de la solicitud.", "error");
    return;
  }

  const idSol = s.id_solicitud || s.id;

  const kickerEl = document.querySelector(
    "#admin-modal-box .admin-modal-kicker",
  );
  if (kickerEl) kickerEl.textContent = "RECHAZO DE REPOSICIÓN ／ PET LAND";

  const bodyHtml = `
    <div style="padding: 10px 0; text-align: center;">
      <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(198, 60, 50, 0.1); border: 1.5px solid rgba(198, 60, 50, 0.3); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px;">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-vermilion, #c63c32)" stroke-width="2" width="24" height="24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
      </div>
      <p style="font-size: 1.05rem; font-weight: 700; color: var(--color-sumi); margin-bottom: 6px;">
        ¿Confirmar rechazo?
      </p>
      <p style="font-size: 0.88rem; color: var(--color-muted); line-height: 1.5;">
        Esta solicitud pasará a estado <strong>Rechazada</strong>.
      </p>
    </div>
  `;

  const footerHtml = `
    <div style="display: flex; justify-content: center; align-items: center; gap: 10px; width: 100%; flex-wrap: wrap;">
      <button type="button" class="admin-btn admin-btn-outline" onclick="openSolicitudDetailsModal(${idSol})">
        Cancelar
      </button>
      <button type="button" id="btn-confirm-rechazar-solicitud" class="admin-btn" style="background: var(--color-vermilion, #c63c32); color: #ffffff;" onclick="ejecutarResolucionSolicitud(${idSol}, 'rechazar')">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
        Confirmar rechazo
      </button>
    </div>
  `;

  openModal("Confirmar Rechazo", bodyHtml, footerHtml, false);
}

let isResolvingSolicitud = false;

async function ejecutarResolucionSolicitud(idSolicitud, accion) {
  if (isResolvingSolicitud) return;
  isResolvingSolicitud = true;

  const btnConfirmAprobar = document.getElementById(
    "btn-confirm-aprobar-solicitud",
  );
  const btnConfirmRechazar = document.getElementById(
    "btn-confirm-rechazar-solicitud",
  );
  const activeBtn = btnConfirmAprobar || btnConfirmRechazar;

  const originalContent = activeBtn ? activeBtn.innerHTML : "";
  if (activeBtn) {
    activeBtn.disabled = true;
    activeBtn.innerHTML = `
      <span class="admin-spinner" style="width: 14px; height: 14px; margin-right: 6px; border-width: 2px; display: inline-block;"></span>
      Procesando...
    `;
  }

  try {
    const res = await ApiService.resolveReplenishmentRequest(
      idSolicitud,
      accion,
    );
    const mensajeExito =
      accion === "aprobar"
        ? "Solicitud aprobada correctamente."
        : "Solicitud rechazada correctamente.";

    showToast(mensajeExito, "success");

    // Recargar datos actualizados desde el backend
    const rawRes = await ApiService.getReplenishmentRequests();
    const solicitudes = ensureArray(
      rawRes.data?.solicitudes || rawRes.solicitudes || rawRes.data || rawRes,
    );
    AdminUI.activeData.solicitudes = solicitudes;

    // Actualizar contadores y badges
    const solPendientes = solicitudes.filter(
      (s) => String(s.estado || "").toLowerCase() === "pendiente",
    ).length;
    AdminUI.solicitudesPendientesCount = solPendientes;
    const sideBadge = document.getElementById("sidebar-solicitudes-badge");
    if (sideBadge) {
      sideBadge.textContent = solPendientes;
      sideBadge.style.display = solPendientes > 0 ? "inline-flex" : "none";
    }
    const subtabBadge = document.querySelector(".admin-subtab-badge");
    if (subtabBadge) {
      if (solPendientes > 0) {
        subtabBadge.textContent = solPendientes;
        subtabBadge.style.display = "inline-flex";
      } else {
        subtabBadge.style.display = "none";
      }
    }

    // Actualizar tabla en segundo plano
    renderSolicitudesRowsOnly();

    // Actualizar modal de detalle con el nuevo estado resuelto
    openSolicitudDetailsModal(idSolicitud);
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "Ocurrió un error al procesar la resolución de la solicitud.";
    showToast(errorMsg, "error");
    if (activeBtn) {
      activeBtn.disabled = false;
      activeBtn.innerHTML = originalContent;
    }
  } finally {
    isResolvingSolicitud = false;
  }
}


/* ── 9.8.2 Módulo Maestro de Inventario y Catálogo de Productos (tabla: productos) ── */
function renderInventarioSubtabsHtml(activeSubtab = "productos") {
  const pendingCount = AdminUI.solicitudesPendientesCount || 0;
  const badgeHtml =
    pendingCount > 0
      ? `<span class="admin-subtab-badge" title="${pendingCount} solicitudes pendientes de revisión">${pendingCount}</span>`
      : "";

  return `
    <nav class="admin-subtabs-nav" role="tablist" aria-label="Navegación de Inventario y Reposición">
      <button
        type="button"
        class="admin-subtab-btn ${activeSubtab === "productos" ? "active" : ""}"
        role="tab"
        aria-selected="${activeSubtab === "productos" ? "true" : "false"}"
        onclick="switchInventarioSubtab('productos')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/>
        </svg>
        <span>Catálogo de Productos e Insumos</span>
      </button>

      <button
        type="button"
        class="admin-subtab-btn ${activeSubtab === "solicitudes" ? "active" : ""}"
        role="tab"
        aria-selected="${activeSubtab === "solicitudes" ? "true" : "false"}"
        onclick="switchInventarioSubtab('solicitudes')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
          <rect x="9" y="3" width="6" height="4" rx="2"/>
          <path d="M9 14l2 2 4-4"/>
        </svg>
        <span>Solicitudes de Reposición de Inventario</span>
        ${badgeHtml}
      </button>
    </nav>
  `;
}

function switchInventarioSubtab(subtab, filterEstado = null) {
  AdminUI.subtabInventario = subtab;
  AdminUI.searchQuery = "";
  if (subtab === "solicitudes" && filterEstado) {
    AdminUI.filters.solicitudesEstado = filterEstado;
  }
  cargarModuloInventario(subtab);
}

async function cargarModuloInventario(forcedSubtab = null) {
  const subtab = forcedSubtab || AdminUI.subtabInventario || "productos";
  AdminUI.subtabInventario = subtab;

  if (subtab === "solicitudes") {
    updateBreadcrumb("Inventario", "SOLICITUDES DE REPOSICIÓN DE INVENTARIO");
    return cargarSolicitudesReposicion();
  }
  updateBreadcrumb("Inventario", "CATÁLOGO DE PRODUCTOS E INSUMOS");
  return cargarCatalogoProductos();
}

function filtrarProductosLocal(productos) {
  const query = (AdminUI.searchQuery || "").toLowerCase().trim();
  const filterCat = AdminUI.filters.productosCategoria || "all";
  const filterEstado = AdminUI.filters.productosEstado || "all";

  return productos.filter((p) => {
    // 1. Filtro por categoría
    if (filterCat !== "all" && p.categoria !== filterCat) {
      return false;
    }
    // 2. Filtro por estado
    if (filterEstado !== "all") {
      const pEstado = String(p.estado || "activo").toLowerCase().trim();
      if (pEstado !== filterEstado) {
        return false;
      }
    }
    // 3. Búsqueda por SKU, nombre y descripción
    if (query) {
      const sku = String(p.sku || "").toLowerCase();
      const nom = String(p.nombre || "").toLowerCase();
      const desc = String(p.descripcion || "").toLowerCase();
      if (!sku.includes(query) && !nom.includes(query) && !desc.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

function renderProductoRowHtml(p) {
  const idProd = p.id_producto || p.id;
  const sku = p.sku || "--";
  const nombre = p.nombre || "Sin nombre";
  const desc = p.descripcion || "--";
  const cat = p.categoria || "Insumos";
  const unidad = p.unidad_medida || "Unidad";
  const precioVenta = formatPrecioCLP(p.precio_venta || 0);
  const precioCosto = formatPrecioCLP(p.precio_costo || 0);
  const stockActual = Number(p.stock_actual || 0);
  const stockMin = Number(p.stock_minimo || 5);
  const isActivo = String(p.estado || "activo").toLowerCase() === "activo";

  let stockBadgeClass = "activo";
  // La unidad ya tiene columna propia: el badge muestra solo cantidad y nivel.
  let stockLabel = `${stockActual} disp.`;
  if (stockActual <= 0) {
    stockBadgeClass = "cancelada";
    stockLabel = "Agotado";
  } else if (stockActual <= stockMin) {
    stockBadgeClass = "pendiente";
    stockLabel = `Bajo · ${stockActual}`;
  }

  return `
    <tr>
      <td class="col-prod-sku">
        <span class="sku-badge">${escapeHtml(sku)}</span>
      </td>
      <td class="col-prod-nombre">
        <div class="prod-info-cell">
          <strong class="prod-info-name">${escapeHtml(nombre)}</strong>
          ${desc && desc !== "--" ? `<span class="prod-info-desc" title="${escapeHtml(desc)}">${escapeHtml(desc)}</span>` : ""}
        </div>
      </td>
      <td class="col-prod-categoria">
        <span class="cat-tag">${escapeHtml(cat)}</span>
      </td>
      <td class="col-prod-unidad">
        <span style="color:var(--color-muted); font-size:0.84rem;">${escapeHtml(unidad)}</span>
      </td>
      <td class="col-prod-precio">
        <div class="prod-price-cell">
          <strong class="prod-price-sale">${precioVenta}</strong>
          <span class="prod-price-cost">Costo: ${precioCosto}</span>
        </div>
      </td>
      <td class="col-prod-stock">
        <div class="prod-stock-cell">
          <span class="badge-status ${stockBadgeClass}">${stockLabel}</span>
          <span class="prod-stock-min">Mínimo: ${stockMin}</span>
        </div>
      </td>
      <td class="col-prod-estado center-col">
        <span class="badge-status ${isActivo ? "activo" : "inactivo"}">
          ● ${isActivo ? "Activo" : "Inactivo"}
        </span>
      </td>
      <td class="col-prod-acciones">
        <div class="cell-actions">
          <button class="admin-btn-icon" title="Editar producto" aria-label="Editar producto" onclick="openEditProductModal('${escapeHtml(idProd)}')">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="admin-btn-icon ${isActivo ? "danger" : "success"}" title="${isActivo ? "Desactivar producto" : "Activar producto"}" aria-label="${isActivo ? "Desactivar producto" : "Activar producto"}" onclick="confirmToggleProductStatus('${escapeHtml(idProd)}', '${escapeHtml(nombre)}', '${isActivo ? "activo" : "inactivo"}')">
            ${
              isActivo
                ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
                : `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`
            }
          </button>
        </div>
      </td>
    </tr>
  `;
}

function renderProductosRowsOnly() {
  const tbody = document.getElementById("productos-table-body");
  const tableContainer = document.getElementById("productos-table-container");
  const emptyContainer = document.getElementById("productos-empty-container");
  const allProductos = AdminUI.activeData.productos || [];
  const filtered = filtrarProductosLocal(allProductos);

  if (tbody) {
    tbody.innerHTML = filtered.map((p) => renderProductoRowHtml(p)).join("");
  }

  if (tableContainer && emptyContainer) {
    if (filtered.length > 0) {
      tableContainer.style.display = "block";
      emptyContainer.style.display = "none";
    } else {
      tableContainer.style.display = "none";
      emptyContainer.style.display = "flex";

      if (allProductos.length === 0) {
        emptyContainer.innerHTML = renderEmptyState(
          "No hay productos registrados en el catálogo",
          'Haz clic en el botón "Nuevo Producto" para agregar el primer fármaco o insumo médico.',
        );
      } else {
        emptyContainer.innerHTML = renderEmptyState(
          "No se encontraron productos coincidentes",
          'Intenta modificar el término de búsqueda o restablece los filtros con "Limpiar filtros".',
        );
      }
    }
  }
}

async function cargarCatalogoProductos() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Cargando catálogo de productos e inventario...",
  );

  try {
    const res = await ApiService.getProducts();
    const productos = ensureArray(res.productos || (res.data ? res.data.productos : res));
    const kpis = (res.data && res.data.kpis) ? res.data.kpis : (res.kpis || {});

    AdminUI.activeData.productos = productos;
    AdminUI.activeData.productosKpis = kpis;

    const filteredProductos = filtrarProductosLocal(productos);
    const filterCat = AdminUI.filters.productosCategoria || "all";
    const filterEstado = AdminUI.filters.productosEstado || "all";

    const totalProd = kpis.total_productos ?? productos.length;
    const stockNormal = kpis.stock_normal ?? productos.filter((p) => Number(p.stock_actual) > Number(p.stock_minimo)).length;
    const stockBajo = kpis.stock_bajo ?? productos.filter((p) => Number(p.stock_actual) > 0 && Number(p.stock_actual) <= Number(p.stock_minimo)).length;
    const stockAgotado = kpis.stock_agotado ?? productos.filter((p) => Number(p.stock_actual) <= 0).length;
    const solPendientes = kpis.solicitudes_pendientes ?? 0;

    AdminUI.solicitudesPendientesCount = solPendientes;
    const sideBadge = document.getElementById("sidebar-solicitudes-badge");
    if (sideBadge) {
      sideBadge.textContent = solPendientes;
      sideBadge.style.display = solPendientes > 0 ? "inline-flex" : "none";
    }

    container.innerHTML = `
      ${renderAdminEditorialHeader({
        hanko: "商品",
        kicker: "INVENTARIO Y FARMACIA ／ PET LAND",
        title: "Catálogo de Productos e Insumos",
        subtitle:
          "Control maestro de fármacos, vacunas, insumos médicos y existencias de la clínica veterinaria.",
        artType: "solicitudes",
        actionsHtml: `
          <button type="button" class="admin-btn admin-btn-primary" onclick="openNewProductModal()" id="btn-nuevo-producto">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            <span>+ Nuevo Producto</span>
          </button>
        `,
      })}

      ${renderInventarioSubtabsHtml("productos")}

      <!-- 1. Grid de 4 KPIs de Inventario -->
      <div class="admin-kpis-grid">
        <!-- KPI 1: Total Catálogo -->
        <div class="admin-kpi-card navy">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Total Catálogo</span>
            <div class="admin-kpi-icon navy">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value" id="kpi-inv-total">${totalProd}</div>
          <div class="admin-kpi-trend neutral">Ítems registrados en sistema</div>
        </div>

        <!-- KPI 2: Productos en Stock -->
        <div class="admin-kpi-card tea">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Productos en Stock</span>
            <div class="admin-kpi-icon tea">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value" id="kpi-inv-stock">${stockNormal}</div>
          <div class="admin-kpi-trend positive">Existencias sobre el mínimo</div>
        </div>

        <!-- KPI 3: Stock Bajo -->
        <div class="admin-kpi-card gold">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Stock Bajo</span>
            <div class="admin-kpi-icon gold">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value" id="kpi-inv-bajo">${stockBajo}</div>
          <div class="admin-kpi-trend attention">Insumos bajo el nivel mínimo</div>
        </div>

        <!-- KPI 4: Agotados -->
        <div class="admin-kpi-card vermilion">
          <div class="admin-kpi-top">
            <span class="admin-kpi-title">Agotados</span>
            <div class="admin-kpi-icon vermilion">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            </div>
          </div>
          <div class="admin-kpi-value" id="kpi-inv-agotado">${stockAgotado}</div>
          <div class="admin-kpi-trend danger">Sin stock para reposición</div>
        </div>
      </div>

      <!-- 2. Toolbar de Filtros y Búsqueda -->
      <div class="admin-toolbar">
        <div class="admin-filter-group" style="flex-wrap: wrap; gap: 12px;">
          <div class="admin-search-input" style="min-width: 280px;">
            <span class="icon">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
            </span>
            <input
              type="text"
              id="input-search-productos"
              placeholder="Buscar por SKU, nombre o descripción..."
              value="${escapeHtml(AdminUI.searchQuery || "")}"
              oninput="handleTableSearch(this.value, 'productos')"
              autocomplete="off"
              spellcheck="false"
            />
          </div>

          <select
            class="admin-select"
            id="select-filter-productos-categoria"
            onchange="handleFilterChange('productosCategoria', this.value, 'productos')"
            style="min-width: 170px;"
            aria-label="Filtrar por categoría"
          >
            <option value="all" ${filterCat === "all" ? "selected" : ""}>Todas las categorías</option>
            <option value="Vacunas" ${filterCat === "Vacunas" ? "selected" : ""}>Vacunas</option>
            <option value="Antiparasitarios" ${filterCat === "Antiparasitarios" ? "selected" : ""}>Antiparasitarios</option>
            <option value="Farmacos" ${filterCat === "Farmacos" ? "selected" : ""}>Fármacos</option>
            <option value="Insumos" ${filterCat === "Insumos" ? "selected" : ""}>Insumos</option>
            <option value="Alimentos" ${filterCat === "Alimentos" ? "selected" : ""}>Alimentos</option>
            <option value="Otros" ${filterCat === "Otros" ? "selected" : ""}>Otros</option>
          </select>

          <select
            class="admin-select"
            id="select-filter-productos-estado"
            onchange="handleFilterChange('productosEstado', this.value, 'productos')"
            style="min-width: 150px;"
            aria-label="Filtrar por estado"
          >
            <option value="all" ${filterEstado === "all" ? "selected" : ""}>Todos los estados</option>
            <option value="activo" ${filterEstado === "activo" ? "selected" : ""}>Activos</option>
            <option value="inactivo" ${filterEstado === "inactivo" ? "selected" : ""}>Inactivos</option>
          </select>

          <button
            type="button"
            class="admin-btn admin-btn-ghost admin-btn-sm"
            id="btn-limpiar-filtros-productos"
            onclick="limpiarFiltrosProductos()"
            title="Restablecer filtros"
          >
            Limpiar filtros
          </button>
        </div>
      </div>

      <!-- 3. Tarjeta Principal con Tabla de Productos -->
      <div class="admin-card">
        <div id="productos-table-container" class="admin-table-container" style="display: ${filteredProductos.length > 0 ? "block" : "none"};">
          <table class="admin-table admin-table-productos">
            <thead>
              <tr>
                <th class="col-prod-sku">SKU</th>
                <th class="col-prod-nombre">Producto / Detalle</th>
                <th class="col-prod-categoria">Categoría</th>
                <th class="col-prod-unidad">Unidad</th>
                <th class="col-prod-precio">Venta / Costo</th>
                <th class="col-prod-stock">Stock</th>
                <th class="col-prod-estado center-col">Estado</th>
                <th class="col-prod-acciones" style="text-align: right;">Acciones</th>
              </tr>
            </thead>
            <tbody id="productos-table-body">
              ${filteredProductos.map((p) => renderProductoRowHtml(p)).join("")}
            </tbody>
          </table>
        </div>

        <div id="productos-empty-container" style="display: ${filteredProductos.length === 0 ? "flex" : "none"};">
          ${
            productos.length === 0
              ? renderEmptyState(
                  "No hay productos registrados en el catálogo",
                  'Haz clic en el botón "Nuevo Producto" para agregar el primer fármaco o insumo médico.',
                )
              : renderEmptyState(
                  "No se encontraron productos coincidentes",
                  'Intenta modificar el término de búsqueda o restablece los filtros con "Limpiar filtros".',
                )
          }
        </div>
      </div>
    `;
  } catch (err) {
    console.error("Error al cargar catálogo de productos:", err);
    container.innerHTML = renderErrorState(
      "No fue posible cargar el catálogo de productos desde el servidor.",
    );
  }
}

function limpiarFiltrosProductos() {
  AdminUI.searchQuery = "";
  AdminUI.filters.productosCategoria = "all";
  AdminUI.filters.productosEstado = "all";

  const inputSearch = document.getElementById("input-search-productos");
  const selCat = document.getElementById("select-filter-productos-categoria");
  const selEstado = document.getElementById("select-filter-productos-estado");

  if (inputSearch) inputSearch.value = "";
  if (selCat) selCat.value = "all";
  if (selEstado) selEstado.value = "all";

  renderProductosRowsOnly();
}

// ── Modal de Detalle de Lote en Administración ────────────────────────────
async function openModalVerLoteAdmin(idProducto) {
  const loadingHtml = `
    <div style="text-align:center;padding:40px 16px;">
      <div style="display:inline-flex;align-items:center;gap:10px;color:var(--color-muted,#8c827a);font-size:0.95rem;font-weight:500;">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
        <span>Consultando lotes farmacéuticos en MySQL...</span>
      </div>
    </div>
  `;
  const footerLoading = `
    <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
  `;

  const kickerEl = document.querySelector("#admin-modal-box .admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "TRAZABILIDAD Y FARMACIA ／ PET LAND";

  openModal("Detalle del Lote Farmacéutico", loadingHtml, footerLoading, false);

  try {
    const res = await fetch(
      `backend/recepcion/inventario.php?accion=lotes&id_producto=${encodeURIComponent(idProducto)}`,
      { credentials: "same-origin" }
    );
    const json = await res.json();

    if (!json.success || !json.data || !json.data.producto) {
      const bodyNotFound = `
        <div style="text-align:center;padding:32px 16px;">
          <div style="width:48px;height:48px;margin:0 auto 16px;background:var(--color-washi-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--color-muted,#8c827a);">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <h4 style="margin:0 0 6px 0;font-family:var(--font-serif);font-size:1.1rem;color:var(--color-sumi,#2b2623)">Producto no encontrado</h4>
          <p style="margin:0;font-size:0.85rem;color:var(--color-muted,#8c827a)">${escapeHtml(json.message || "No se encontró información de lotes para el producto.")}</p>
        </div>
      `;
      openModal("Detalle del Lote Farmacéutico", bodyNotFound, footerLoading, false);
      return;
    }

    const prod = json.data.producto;
    const lotes = Array.isArray(json.data.lotes) ? json.data.lotes : [];
    const stockActual = Number(prod.stock_actual || 0);
    const stockMin = Number(prod.stock_minimo || 0);
    const unidad = prod.unidad_medida || "unid.";

    let badgeStock = '<span class="badge-status activo">Stock Normal</span>';
    if (stockActual <= 0) {
      badgeStock = '<span class="badge-status cancelada">Agotado</span>';
    } else if (stockActual <= stockMin) {
      badgeStock = '<span class="badge-status pendiente">Stock Bajo</span>';
    }

    let lotesHtml = "";
    if (lotes.length === 0) {
      lotesHtml = `
        <div style="text-align:center;padding:28px 16px;background:var(--color-washi-light,#fbf9f4);border:1px dashed var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);margin-top:8px;">
          <div style="width:38px;height:38px;margin:0 auto 10px;border-radius:50%;background:var(--color-washi,#f3eee4);display:flex;align-items:center;justify-content:center;color:var(--color-muted,#8c827a);">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <h4 style="margin:0 0 4px 0;font-family:var(--font-serif);font-size:1.05rem;color:var(--color-sumi,#2b2623)">Sin lotes registrados</h4>
          <p style="margin:0;font-size:0.85rem;color:var(--color-muted,#8c827a)">Este producto aún no cuenta con ingresos de mercadería o lotes registrados en bodega.</p>
        </div>
      `;
    } else {
      const now = new Date();
      lotesHtml = lotes.map((lote, idx) => {
        const esAgotado = Number(lote.cantidad_disponible || 0) <= 0;
        let esVencido = false;
        let vencePronto = false;
        if (lote.fecha_vencimiento) {
          const fVenc = new Date(lote.fecha_vencimiento);
          const diffDays = Math.ceil((fVenc - now) / (1000 * 60 * 60 * 24));
          if (diffDays <= 0) esVencido = true;
          else if (diffDays <= 30) vencePronto = true;
        }

        let alertaSanitaria = "";
        if (esVencido) {
          alertaSanitaria = `<div style="padding:6px 10px;background:rgba(198,60,50,0.12);border-left:3px solid var(--color-vermilion,#c63c32);color:var(--color-vermilion,#c63c32);font-size:0.78rem;font-weight:700;border-radius:3px;margin-top:6px;">⚠️ ALERTA SANITARIA: LOTE VENCIDO — NO DISPENSAR</div>`;
        } else if (vencePronto) {
          alertaSanitaria = `<div style="padding:6px 10px;background:rgba(178,138,74,0.12);border-left:3px solid var(--color-gold,#b28a4a);color:var(--color-gold-deep,#967339);font-size:0.78rem;font-weight:700;border-radius:3px;margin-top:6px;">⚠️ PRÓXIMO A VENCER — PRIORIZAR SALIDA (FIFO)</div>`;
        }

        return `
          <div style="display:flex;flex-direction:column;gap:10px;background:var(--color-washi-light,#fbf9f4);border:1px solid var(--color-suna-light,#e8e0d4);border-radius:var(--radius-sm,6px);padding:14px;">
            <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--color-suna-light,#e8e0d4);padding-bottom:6px;">
              <span style="font-size:0.78rem;font-weight:700;color:var(--color-muted,#8c827a);text-transform:uppercase;letter-spacing:0.5px;">Lote #${idx + 1}</span>
              <span class="badge-status ${esAgotado ? "cancelada" : (esVencido ? "cancelada" : "activo")}" style="font-size:0.75rem;">
                ${esAgotado ? "Agotado" : (esVencido ? "Vencido" : "Disponible")}
              </span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;font-size:0.85rem;">
              <div>
                <span style="display:block;font-size:0.72rem;color:var(--color-muted,#8c827a);font-weight:600;text-transform:uppercase;">N° de Lote</span>
                <span style="font-family:var(--font-mono,monospace);font-weight:700;color:var(--color-vermilion,#c63c32);">${escapeHtml(lote.numero_lote || "--")}</span>
              </div>
              <div>
                <span style="display:block;font-size:0.72rem;color:var(--color-muted,#8c827a);font-weight:600;text-transform:uppercase;">Proveedor</span>
                <span style="font-weight:600;color:var(--color-sumi,#2b2623);">${escapeHtml(lote.proveedor || "No asignado")}</span>
              </div>
              <div>
                <span style="display:block;font-size:0.72rem;color:var(--color-muted,#8c827a);font-weight:600;text-transform:uppercase;">Cant. Ingresada</span>
                <span style="color:var(--color-sumi,#2b2623);">${Number(lote.cantidad_ingresada || 0)} ${escapeHtml(unidad)}</span>
              </div>
              <div>
                <span style="display:block;font-size:0.72rem;color:var(--color-muted,#8c827a);font-weight:600;text-transform:uppercase;">Cant. Disponible</span>
                <span style="font-weight:700;color:${esAgotado ? "var(--color-vermilion,#c63c32)" : "var(--color-sumi,#2b2623)"};">${Number(lote.cantidad_disponible || 0)} ${escapeHtml(unidad)}</span>
              </div>
              <div>
                <span style="display:block;font-size:0.72rem;color:var(--color-muted,#8c827a);font-weight:600;text-transform:uppercase;">Fecha Ingreso</span>
                <span style="color:var(--color-sumi,#2b2623);">${lote.fecha_ingreso ? formatFechaVisual(lote.fecha_ingreso) : "--"}</span>
              </div>
              <div>
                <span style="display:block;font-size:0.72rem;color:var(--color-muted,#8c827a);font-weight:600;text-transform:uppercase;">Fecha Vencimiento</span>
                <span style="font-weight:700;color:${esVencido ? "var(--color-vermilion,#c63c32)" : (vencePronto ? "var(--color-gold-deep,#967339)" : "var(--color-sumi,#2b2623)")};">${lote.fecha_vencimiento ? formatFechaVisual(lote.fecha_vencimiento) : "--"}</span>
              </div>
            </div>
            ${alertaSanitaria}
            ${lote.observaciones ? `
              <div style="font-size:0.80rem;color:var(--color-sumi,#2b2623);background:#fff;padding:8px 10px;border-radius:4px;border:1px solid var(--color-suna-light,#e8e0d4);line-height:1.45;margin-top:2px;">
                <strong style="color:var(--color-muted,#8c827a);display:block;font-size:0.72rem;text-transform:uppercase;margin-bottom:2px;">Observaciones y Conservación:</strong>
                ${escapeHtml(lote.observaciones)}
              </div>
            ` : ""}
          </div>
        `;
      }).join("");
    }

    const bodyHtml = `
      <div style="display:flex;flex-direction:column;gap:16px;">
        <div style="background:var(--color-washi-light,#fbf9f4);border-left:4px solid var(--color-vermilion,#c63c32);padding:14px;border-radius:var(--radius-xs,4px);">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
            <span style="font-family:var(--font-mono,monospace);font-size:0.78rem;font-weight:700;padding:2px 8px;background:var(--color-sumi,#2b2623);color:#fff;border-radius:4px;">${escapeHtml(prod.sku || "--")}</span>
            <span style="font-size:0.80rem;color:var(--color-muted,#8c827a);font-weight:600;">${escapeHtml(prod.categoria || "Farmacia")}</span>
            ${badgeStock}
          </div>
          <h4 style="margin:4px 0 2px 0;font-family:var(--font-serif);font-size:1.2rem;color:var(--color-sumi,#2b2623);line-height:1.3;">${escapeHtml(prod.nombre || "Producto")}</h4>
          <span style="font-size:0.85rem;color:var(--color-muted,#8c827a);">
            Stock físico actual: <strong style="color:var(--color-sumi,#2b2623);">${stockActual} ${escapeHtml(unidad)}</strong> · Stock mínimo de seguridad: <strong style="color:var(--color-sumi,#2b2623);">${stockMin} ${escapeHtml(unidad)}</strong>
          </span>
        </div>

        <div style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <h5 style="margin:0;font-family:var(--font-serif);font-size:1rem;color:var(--color-sumi,#2b2623);">
              ${lotes.length > 0 ? `Lotes registrados en bodega (${lotes.length})` : "Lotes Farmacéuticos"}
            </h5>
          </div>
          ${lotesHtml}
        </div>
      </div>
    `;

    const footerHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;width:100%;flex-wrap:wrap;gap:8px;">
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
        <button type="button" class="admin-btn admin-btn-primary" onclick="closeModal();switchInventarioSubtab('solicitudes');">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:4px;"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
          Ver solicitudes de reposición
        </button>
      </div>
    `;

    openModal("Detalle del Lote Farmacéutico", bodyHtml, footerHtml, false);
  } catch (err) {
    console.error("Error al consultar lotes en administración:", err);
    openModal("Error", '<p style="color:var(--color-vermilion);">No fue posible consultar la información de lotes en el servidor.</p>', footerLoading, false);
  }
}

// ── Modales de Producto: Creación, Edición y Toggle de Estado ──────────────
function openNewProductModal() {
  const kickerEl = document.querySelector("#admin-modal-box .admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "CATÁLOGO Y FARMACIA ／ PET LAND";

  const bodyHtml = `
    <form id="form-new-product" class="admin-product-form" onsubmit="handleSaveNewProduct(event)">
      <!-- Fila 1: SKU (1/3) y Nombre (2/3) -->
      <div class="admin-form-row admin-form-row-sku-name">
        <div class="admin-form-group">
          <label for="new-prod-sku">Código SKU (*)</label>
          <input
            type="text"
            id="new-prod-sku"
            class="admin-form-control input-sku"
            required
            placeholder="Ej: VAC-CAN-01"
            style="font-family: monospace; font-weight: 700; text-transform: uppercase;"
            onblur="this.value = this.value.toUpperCase().trim();"
          />
        </div>
        <div class="admin-form-group">
          <label for="new-prod-nombre">Nombre del Producto (*)</label>
          <input
            type="text"
            id="new-prod-nombre"
            class="admin-form-control"
            required
            placeholder="Ej: Vacuna Séxtuple Canina Nobivac"
          />
        </div>
      </div>

      <!-- Fila 2: Categoría (1/2) y Unidad de Medida (1/2) -->
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="new-prod-categoria">Categoría (*)</label>
          <select id="new-prod-categoria" class="admin-form-control" required>
            <option value="Vacunas">Vacunas</option>
            <option value="Antiparasitarios">Antiparasitarios</option>
            <option value="Farmacos">Fármacos</option>
            <option value="Insumos" selected>Insumos</option>
            <option value="Alimentos">Alimentos</option>
            <option value="Otros">Otros</option>
          </select>
        </div>
        <div class="admin-form-group">
          <label for="new-prod-unidad">Unidad de Medida (*)</label>
          <input
            type="text"
            id="new-prod-unidad"
            class="admin-form-control"
            required
            value="Unidad"
            placeholder="Ej: Dosis, Frasco, Comprimido, Unidad"
          />
        </div>
      </div>

      <!-- Fila 3: Precio Costo (1/2) y Precio Venta (1/2) -->
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="new-prod-costo">Precio Costo ($ CLP)</label>
          <input
            type="number"
            id="new-prod-costo"
            class="admin-form-control"
            min="0"
            step="100"
            value="0"
            placeholder="0"
          />
        </div>
        <div class="admin-form-group">
          <label for="new-prod-venta">Precio Venta ($ CLP)</label>
          <input
            type="number"
            id="new-prod-venta"
            class="admin-form-control"
            min="0"
            step="100"
            value="0"
            placeholder="0"
          />
        </div>
      </div>

      <!-- Fila 4: Stock Inicial (1/2) y Stock Mínimo (1/2) -->
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="new-prod-stock-actual">Stock Inicial</label>
          <input
            type="number"
            id="new-prod-stock-actual"
            class="admin-form-control"
            min="0"
            step="1"
            value="0"
            placeholder="0"
          />
          <span class="admin-form-hint">
            Unidades físicas registradas al alta del producto.
          </span>
        </div>
        <div class="admin-form-group">
          <label for="new-prod-stock-minimo">Stock Mínimo de Alerta (*)</label>
          <input
            type="number"
            id="new-prod-stock-minimo"
            class="admin-form-control"
            min="0"
            step="1"
            required
            value="5"
            placeholder="5"
          />
          <span class="admin-form-hint">
            Umbral de advertencia para compras y reposición.
          </span>
        </div>
      </div>

      <!-- Fila 5: Descripción / Indicaciones (Ancho completo) -->
      <div class="admin-form-group">
        <label for="new-prod-desc">Descripción / Indicaciones</label>
        <textarea
          id="new-prod-desc"
          class="admin-form-control"
          rows="3"
          placeholder="Presentación, principios activos, posología o especificaciones clínicas..."
        ></textarea>
      </div>

      <!-- Fila 6: Estado Inicial (Ancho completo) -->
      <div class="admin-form-group">
        <label for="new-prod-estado">Estado Inicial (*)</label>
        <select id="new-prod-estado" class="admin-form-control">
          <option value="activo" selected>Activo — Disponible para recepción y uso clínico</option>
          <option value="inactivo">Inactivo — Oculto temporalmente del inventario operativo</option>
        </select>
      </div>
    </form>
  `;

  const footerHtml = `
    <div style="display: flex; justify-content: flex-end; align-items: center; gap: 12px; width: 100%;">
      <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">
        Cancelar
      </button>
      <button type="submit" form="form-new-product" class="admin-btn admin-btn-primary" style="background: var(--color-vermilion, #c63c32); border-color: var(--color-vermilion, #c63c32); color: #ffffff;">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
        Guardar Producto
      </button>
    </div>
  `;

  openModal("Registrar Nuevo Producto", bodyHtml, footerHtml);
  const modalBox = document.getElementById("admin-modal-box");
  if (modalBox) modalBox.classList.add("admin-modal-product-form");
}

async function handleSaveNewProduct(e) {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]') || document.querySelector('button[form="form-new-product"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = "Registrando...";
  }

  const payload = {
    sku: document.getElementById("new-prod-sku").value.trim().toUpperCase(),
    nombre: document.getElementById("new-prod-nombre").value.trim(),
    categoria: document.getElementById("new-prod-categoria").value,
    unidad_medida: document.getElementById("new-prod-unidad").value.trim() || "Unidad",
    precio_costo: parseFloat(document.getElementById("new-prod-costo").value) || 0,
    precio_venta: parseFloat(document.getElementById("new-prod-venta").value) || 0,
    stock_actual: parseInt(document.getElementById("new-prod-stock-actual").value, 10) || 0,
    stock_minimo: parseInt(document.getElementById("new-prod-stock-minimo").value, 10) || 5,
    descripcion: document.getElementById("new-prod-desc").value.trim(),
    estado: document.getElementById("new-prod-estado").value,
  };

  try {
    const res = await ApiService.createProduct(payload);
    closeModal();
    showToast(res.message || "Producto registrado exitosamente.", "success");
    await cargarCatalogoProductos();
  } catch (err) {
    showToast(err.message || "No fue posible registrar el producto.", "error");
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerText = "Registrar Producto";
    }
  }
}

function openEditProductModal(idProducto) {
  const allProductos = AdminUI.activeData.productos || [];
  const p = allProductos.find((item) => String(item.id_producto || item.id) === String(idProducto));
  if (!p) {
    showToast("No se encontraron los datos del producto seleccionado.", "error");
    return;
  }

  const prodId = p.id_producto || p.id;
  const isActivo = String(p.estado || "activo").toLowerCase() === "activo";

  const kickerEl = document.querySelector("#admin-modal-box .admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "CATÁLOGO Y FARMACIA ／ PET LAND";

  const bodyHtml = `
    <form id="form-edit-product" class="admin-product-form" onsubmit="handleSaveEditProduct(event, '${escapeHtml(prodId)}')">
      <!-- Fila 1: SKU (1/3) y Nombre (2/3) -->
      <div class="admin-form-row admin-form-row-sku-name">
        <div class="admin-form-group">
          <label for="edit-prod-sku">Código SKU (*)</label>
          <input
            type="text"
            id="edit-prod-sku"
            class="admin-form-control input-sku"
            required
            value="${escapeHtml(p.sku || "")}"
            style="font-family: monospace; font-weight: 700; text-transform: uppercase;"
            onblur="this.value = this.value.toUpperCase().trim();"
          />
        </div>
        <div class="admin-form-group">
          <label for="edit-prod-nombre">Nombre del Producto (*)</label>
          <input
            type="text"
            id="edit-prod-nombre"
            class="admin-form-control"
            required
            value="${escapeHtml(p.nombre || "")}"
          />
        </div>
      </div>

      <!-- Fila 2: Categoría (1/2) y Unidad de Medida (1/2) -->
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="edit-prod-categoria">Categoría (*)</label>
          <select id="edit-prod-categoria" class="admin-form-control" required>
            <option value="Vacunas" ${p.categoria === "Vacunas" ? "selected" : ""}>Vacunas</option>
            <option value="Antiparasitarios" ${p.categoria === "Antiparasitarios" ? "selected" : ""}>Antiparasitarios</option>
            <option value="Farmacos" ${p.categoria === "Farmacos" ? "selected" : ""}>Fármacos</option>
            <option value="Insumos" ${p.categoria === "Insumos" ? "selected" : ""}>Insumos</option>
            <option value="Alimentos" ${p.categoria === "Alimentos" ? "selected" : ""}>Alimentos</option>
            <option value="Otros" ${p.categoria === "Otros" ? "selected" : ""}>Otros</option>
          </select>
        </div>
        <div class="admin-form-group">
          <label for="edit-prod-unidad">Unidad de Medida (*)</label>
          <input
            type="text"
            id="edit-prod-unidad"
            class="admin-form-control"
            required
            value="${escapeHtml(p.unidad_medida || "Unidad")}"
          />
        </div>
      </div>

      <!-- Fila 3: Precio Costo (1/2) y Precio Venta (1/2) -->
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="edit-prod-costo">Precio Costo ($ CLP)</label>
          <input
            type="number"
            id="edit-prod-costo"
            class="admin-form-control"
            min="0"
            step="100"
            value="${Number(p.precio_costo || 0)}"
          />
        </div>
        <div class="admin-form-group">
          <label for="edit-prod-venta">Precio Venta ($ CLP)</label>
          <input
            type="number"
            id="edit-prod-venta"
            class="admin-form-control"
            min="0"
            step="100"
            value="${Number(p.precio_venta || 0)}"
          />
        </div>
      </div>

      <!-- Fila 4: Stock Actual Registrado (1/2, bloqueado) y Stock Mínimo (1/2) -->
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label>
            <span>Stock Actual Registrado</span>
            <span class="badge-lock" title="Campo bloqueado">
              <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align: -1px;"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              Bloqueado
            </span>
          </label>
          <input
            type="text"
            class="admin-form-control"
            disabled
            readonly
            value="${Number(p.stock_actual || 0)} ${escapeHtml(p.unidad_medida || "Unidad")}"
            style="background: #f4efe6; color: var(--color-muted, #736b63); font-weight: 600; cursor: not-allowed;"
          />
          <span class="admin-form-hint">
            El stock físico se actualiza mediante recepción de lotes.
          </span>
        </div>
        <div class="admin-form-group">
          <label for="edit-prod-stock-minimo">Stock Mínimo de Alerta (*)</label>
          <input
            type="number"
            id="edit-prod-stock-minimo"
            class="admin-form-control"
            min="0"
            step="1"
            required
            value="${Number(p.stock_minimo || 5)}"
          />
          <span class="admin-form-hint">
            Umbral de advertencia para compras y reposición.
          </span>
        </div>
      </div>

      <!-- Fila 5: Descripción / Indicaciones (Ancho completo) -->
      <div class="admin-form-group">
        <label for="edit-prod-desc">Descripción / Indicaciones</label>
        <textarea
          id="edit-prod-desc"
          class="admin-form-control"
          rows="3"
        >${escapeHtml(p.descripcion || "")}</textarea>
      </div>

      <!-- Fila 6: Estado del Producto (Ancho completo) -->
      <div class="admin-form-group">
        <label for="edit-prod-estado">Estado del Producto (*)</label>
        <select id="edit-prod-estado" class="admin-form-control">
          <option value="activo" ${isActivo ? "selected" : ""}>Activo — Disponible para recepción y uso clínico</option>
          <option value="inactivo" ${!isActivo ? "selected" : ""}>Inactivo — Oculto temporalmente del inventario operativo</option>
        </select>
      </div>
    </form>
  `;

  const footerHtml = `
    <div style="display: flex; justify-content: flex-end; align-items: center; gap: 12px; width: 100%;">
      <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">
        Cancelar
      </button>
      <button type="submit" form="form-edit-product" class="admin-btn admin-btn-primary" style="background: var(--color-vermilion, #c63c32); border-color: var(--color-vermilion, #c63c32); color: #ffffff;">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
        Guardar Cambios
      </button>
    </div>
  `;

  openModal(`Editar Producto: ${escapeHtml(p.nombre)}`, bodyHtml, footerHtml);
  const modalBox = document.getElementById("admin-modal-box");
  if (modalBox) modalBox.classList.add("admin-modal-product-form");
}

async function handleSaveEditProduct(e, idProducto) {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]') || document.querySelector('button[form="form-edit-product"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = "Guardando...";
  }

  const payload = {
    sku: document.getElementById("edit-prod-sku").value.trim().toUpperCase(),
    nombre: document.getElementById("edit-prod-nombre").value.trim(),
    categoria: document.getElementById("edit-prod-categoria").value,
    unidad_medida: document.getElementById("edit-prod-unidad").value.trim() || "Unidad",
    precio_costo: parseFloat(document.getElementById("edit-prod-costo").value) || 0,
    precio_venta: parseFloat(document.getElementById("edit-prod-venta").value) || 0,
    stock_minimo: parseInt(document.getElementById("edit-prod-stock-minimo").value, 10) || 5,
    descripcion: document.getElementById("edit-prod-desc").value.trim(),
    estado: document.getElementById("edit-prod-estado").value,
  };

  try {
    const res = await ApiService.updateProduct(idProducto, payload);
    closeModal();
    showToast(res.message || "Producto actualizado exitosamente.", "success");
    await cargarCatalogoProductos();
  } catch (err) {
    showToast(err.message || "No fue posible actualizar el producto.", "error");
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerText = "Guardar Cambios";
    }
  }
}

function confirmToggleProductStatus(idProducto, nombre, estadoActual) {
  const allProds = AdminUI.activeData.productos || [];
  const prod = allProds.find(
    (x) => String(x.id_producto || x.id) === String(idProducto),
  );

  const isActivo = String(estadoActual).toLowerCase() === "activo";
  const accionTexto = isActivo ? "desactivar" : "activar";
  const tituloModal = isActivo ? "Desactivar Producto" : "Activar Producto";
  const botonClase = isActivo ? "admin-btn-danger" : "admin-btn-primary";
  const botonTexto = isActivo ? "Sí, desactivar" : "Sí, activar";

  const kickerEl = document.querySelector("#admin-modal-box .admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "ESTADO DEL PRODUCTO ／ PET LAND";

  const sku = prod?.sku || "--";
  const cat = prod?.categoria || "Insumos";
  const stock = prod
    ? `${Number(prod.stock_actual || 0)} ${prod.unidad_medida || "unid."}`
    : "--";
  const fCreacion = prod?.fecha_creacion
    ? formatFechaHora(prod.fecha_creacion)
    : "Registro inicial";
  const fUpdate = prod?.fecha_actualizacion
    ? formatFechaHora(prod.fecha_actualizacion)
    : "--";

  const bodyHtml = `
    <div style="display:flex; flex-direction:column; gap:14px; padding:6px 0;">
      <!-- Tarjeta Resumen del Producto -->
      <div style="background:var(--color-washi-light,#fbf9f4); border:1px solid var(--color-suna,#e5e0d8); border-left:4px solid ${isActivo ? "var(--color-koke,#65745a)" : "var(--color-vermilion,#c63c32)"}; border-radius:var(--radius-xs,4px); padding:12px 14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; flex-wrap:wrap; gap:6px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-family:var(--font-mono,monospace); font-size:0.78rem; font-weight:700; padding:2px 8px; background:var(--color-sumi,#2b2623); color:#fff; border-radius:4px;">${escapeHtml(sku)}</span>
            <span style="font-size:0.80rem; color:var(--color-muted,#8c827a); font-weight:600;">${escapeHtml(cat)}</span>
          </div>
          <span class="badge-status ${isActivo ? "activo" : "inactivo"}">
            ● ${isActivo ? "Activo en Catálogo" : "Inactivo"}
          </span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:8px; font-size:0.80rem; margin-top:8px; border-top:1px solid var(--color-suna-light,#e8e0d4); padding-top:8px;">
          <div>
            <span style="color:var(--color-muted,#8c827a); display:block; font-size:0.72rem; text-transform:uppercase;">Stock en sistema</span>
            <strong style="color:var(--color-sumi,#2b2623);">${escapeHtml(stock)}</strong>
          </div>
          <div>
            <span style="color:var(--color-muted,#8c827a); display:block; font-size:0.72rem; text-transform:uppercase;">Fecha de alta</span>
            <span style="color:var(--color-sumi,#2b2623);">${escapeHtml(fCreacion)}</span>
          </div>
          <div>
            <span style="color:var(--color-muted,#8c827a); display:block; font-size:0.72rem; text-transform:uppercase;">Última modificación</span>
            <span style="color:var(--color-sumi,#2b2623);">${escapeHtml(fUpdate)}</span>
          </div>
        </div>
      </div>

      <!-- Pregunta de confirmación de cambio de estado -->
      <div>
        <p style="font-size:0.95rem; color:var(--color-sumi,#2b2623); margin-bottom:8px;">
          ¿Deseas <strong>${accionTexto}</strong> el producto <strong>${escapeHtml(nombre)}</strong>?
        </p>
        <p style="font-size:0.84rem; color:var(--color-muted,#8c827a); margin:0; line-height:1.45;">
          ${
            isActivo
              ? "Al desactivarlo, el producto pasará a estado inactivo y quedará oculto del inventario operativo de recepción. No se podrán generar nuevas solicitudes de reposición."
              : "Al activarlo, el producto volverá a estar disponible inmediatamente en el inventario general y en el panel de recepción."
          }
        </p>
        <div style="margin-top:10px; padding:8px 12px; background:var(--color-washi,#f9f8f6); border-radius:var(--radius-xs,4px); border:1px dashed var(--color-suna,#e5e0d8); font-size:0.78rem; color:var(--color-muted,#8c827a);">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle; margin-right:4px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          <strong>Control de borrado lógico:</strong> Esta acción no elimina físicamente el registro de la base de datos ni altera el historial de lotes o solicitudes asociadas.
        </div>
      </div>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
    <button type="button" class="admin-btn ${botonClase}" id="btn-confirm-toggle-prod">
      ${botonTexto}
    </button>
  `;

  openModal(tituloModal, bodyHtml, footerHtml);

  document.getElementById("btn-confirm-toggle-prod").addEventListener("click", async function () {
    this.disabled = true;
    this.innerText = "Procesando...";
    try {
      const res = await ApiService.toggleProductStatus(idProducto);
      closeModal();
      showToast(res.message || "Estado del producto modificado.", "success");
      await cargarCatalogoProductos();
    } catch (err) {
      showToast(err.message || "No fue posible cambiar el estado del producto.", "error");
      this.disabled = false;
      this.innerText = botonTexto;
    }
  });
}

/* ── 9.9.1 Módulo Mensajes de Contacto (tabla: mensajes_contacto) ── */
function getEstadoMensajeBadge(estado) {
  const est = String(estado || "pendiente")
    .trim()
    .toLowerCase();
  if (est === "pendiente") {
    return '<span class="badge-status pendiente">Pendiente</span>';
  } else if (est === "leido" || est === "leído") {
    return '<span class="badge-status confirmada">Leído</span>';
  } else if (est === "respondido") {
    return '<span class="badge-status completada">Respondido</span>';
  } else if (est === "archivado") {
    return '<span class="badge-status cancelada">Archivado</span>';
  }
  return `<span class="badge-status pendiente">${escapeHtml(estado || "Pendiente")}</span>`;
}

function renderMensajeRowHtml(m) {
  const id = m.id_mensaje || m.id;
  const nombre = m.nombre || "Sin nombre";
  const email = m.email || "--";
  const asunto = m.asunto || "Sin asunto";
  const fecha = formatFechaHora(m.fecha_envio || m.fecha);
  const badgeHtml = getEstadoMensajeBadge(m.estado);

  return `
    <tr>
      <td><strong>#${escapeHtml(id)}</strong></td>
      <td><strong>${escapeHtml(nombre)}</strong></td>
      <td>
        <a href="mailto:${escapeHtml(email)}" class="admin-table-link" title="Enviar correo a ${escapeHtml(email)}">
          ${escapeHtml(email)}
        </a>
      </td>
      <td style="max-width:240px;white-space:normal">
        <span title="${escapeHtml(asunto)}">${escapeHtml(asunto)}</span>
      </td>
      <td>${escapeHtml(fecha)}</td>
      <td class="center-col status-col">${badgeHtml}</td>
      <td style="text-align:right">
        <div class="cell-actions" style="justify-content:flex-end">
          <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="openViewMessageModal('${escapeHtml(id)}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            Ver mensaje
          </button>
        </div>
      </td>
    </tr>
  `;
}

function normalizarTextoBusquedaMensaje(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function mensajeCoincideConBusqueda(m, rawQuery) {
  const qRaw = String(rawQuery || "").trim();
  if (!qRaw) return true;

  // 1. Detección de búsqueda por ID (#15 o 15)
  if (/^#?\d+$/.test(qRaw)) {
    const idBuscado = qRaw.replace(/^#/, "").trim();
    const idMensaje = String(m.id_mensaje || m.id || "").trim();
    const idBuscadoNum = parseInt(idBuscado, 10);
    const idMensajeNum = parseInt(idMensaje, 10);

    // Coincidencia exacta de ID (numérica o por cadena).
    // Para consultas numéricas no se busca en texto libre para evitar falsos positivos
    // con teléfonos, horas, precios o fechas dentro del mensaje.
    return (
      idMensaje === idBuscado ||
      (!isNaN(idBuscadoNum) &&
        !isNaN(idMensajeNum) &&
        idMensajeNum === idBuscadoNum)
    );
  }

  // 2. Búsqueda textual normalizada (remitente, correo, asunto, contenido)
  const qNorm = normalizarTextoBusquedaMensaje(qRaw);
  if (!qNorm) return true;

  const nom = normalizarTextoBusquedaMensaje(m.nombre);
  const mail = normalizarTextoBusquedaMensaje(m.email);
  const asu = normalizarTextoBusquedaMensaje(m.asunto);
  const msg = normalizarTextoBusquedaMensaje(m.mensaje);

  return (
    nom.includes(qNorm) ||
    mail.includes(qNorm) ||
    asu.includes(qNorm) ||
    msg.includes(qNorm)
  );
}

function filtrarMensajesLocal(mensajes, query, filtroEstado) {
  const list = ensureArray(mensajes);
  const estadoFiltro = String(filtroEstado || "all")
    .toLowerCase()
    .trim();

  return list.filter((m) => {
    // 1. Filtro por estado
    if (estadoFiltro && estadoFiltro !== "all" && estadoFiltro !== "todos") {
      const estadoMsg = String(m.estado || "pendiente")
        .toLowerCase()
        .trim();
      if (
        estadoFiltro === "leido" &&
        estadoMsg !== "leido" &&
        estadoMsg !== "leído"
      ) {
        return false;
      } else if (estadoFiltro !== "leido" && estadoMsg !== estadoFiltro) {
        return false;
      }
    }

    // 2. Búsqueda por ID o texto normalizado
    return mensajeCoincideConBusqueda(m, query);
  });
}

function limpiarFiltrosMensajes() {
  AdminUI.searchQuery = "";
  AdminUI.filters.estado_mensaje = "all";

  const inputSearch = document.getElementById("input-search-mensajes");
  const selEstado = document.getElementById("filter-estado-mensajes");

  if (inputSearch) inputSearch.value = "";
  if (selEstado) selEstado.value = "all";

  renderMensajesRowsOnly();
}

function renderMensajesRowsOnly() {
  const tbody = document.getElementById("mensajes-table-body");
  if (!tbody) return;

  const query = AdminUI.searchQuery || "";
  const filtroEstado = AdminUI.filters.estado_mensaje || "all";
  const mensajes = AdminUI.activeData.mensajes || [];

  const filtered = filtrarMensajesLocal(mensajes, query, filtroEstado);

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--admin-text-muted)">No se encontraron mensajes de contacto que coincidan con los filtros aplicados.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((m) => renderMensajeRowHtml(m)).join("");
}

async function cambiarEstadoMensaje(id_mensaje, nuevoEstado) {
  try {
    await ApiService.updateMessageStatus(id_mensaje, nuevoEstado);

    // Actualizar en memoria local
    if (
      AdminUI.activeData.mensajes &&
      Array.isArray(AdminUI.activeData.mensajes)
    ) {
      const idx = AdminUI.activeData.mensajes.findIndex(
        (item) => String(item.id_mensaje || item.id) === String(id_mensaje),
      );
      if (idx !== -1) {
        AdminUI.activeData.mensajes[idx].estado = nuevoEstado;
      }
    }

    if (AdminUI.notifications && Array.isArray(AdminUI.notifications)) {
      const notifItem = AdminUI.notifications.find(
        (n) => String(n.id_mensaje || n.id) === String(id_mensaje),
      );
      if (notifItem) {
        notifItem.estado = nuevoEstado;
      }
    }

    if (nuevoEstado !== "pendiente") {
      AdminUI.notifsReadSet.add(`msg_${id_mensaje}`);
      saveAdminReadNotifsSet(AdminUI.notifsReadSet);
    }

    const labels = {
      leido: "Leído",
      respondido: "Respondido",
      archivado: "Archivado",
      pendiente: "Pendiente",
    };
    const labelStr = labels[nuevoEstado] || nuevoEstado;

    showToast(`Mensaje #${id_mensaje} marcado como "${labelStr}"`, "success");

    // Actualizar contadores y notificaciones
    actualizarBadgeMensajesPendientes(AdminUI.activeData.mensajes);
    updateNotificationBadge();
    renderTopbarNotifications(AdminUI.notifications);

    // Si se archiva, cerrar modal; si no, refrescar modal con nuevo estado
    if (nuevoEstado === "archivado") {
      closeModal();
    } else {
      openViewMessageModal(id_mensaje);
    }

    // Refrescar filas de la tabla si existe en DOM
    if (document.getElementById("mensajes-table-body")) {
      renderMensajesRowsOnly();
    }
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible actualizar el estado del mensaje.";
    showToast(errorMsg, "error");
  }
}

async function cargarMensajes() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  container.innerHTML = renderLoadingState(
    "Consultando mensajes de contacto recibidos...",
  );

  try {
    const rawMensajes = await ApiService.getMessages();
    const mensajes = ensureArray(rawMensajes);
    AdminUI.activeData.mensajes = mensajes;

    actualizarBadgeMensajesPendientes(mensajes);

    const searchQuery = AdminUI.searchQuery || "";
    const filtroEstado = String(AdminUI.filters.estado_mensaje || "all")
      .toLowerCase()
      .trim();

    const filteredMensajes = filtrarMensajesLocal(
      mensajes,
      searchQuery,
      filtroEstado,
    );

    container.innerHTML = `
      ${renderAdminEditorialHeader({
        hanko: "便り",
        kicker: "BUZÓN ／ PET LAND",
        title: "Mensajes de contacto",
        subtitle:
          "Bandeja de consultas, dudas y mensajes recibidos desde el formulario web público",
        artType: "mensajes",
        actionsHtml: `
          <button type="button" class="admin-btn admin-btn-outline" onclick="cargarMensajes()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            Actualizar
          </button>
        `,
      })}

      <div class="admin-toolbar admin-toolbar-mensajes">
        <div class="admin-filter-group admin-filter-group-mensajes">
          <div class="admin-search-input admin-search-input-mensajes">
            <span class="icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="11" cy="11" r="8"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
            </span>
            <input 
              type="text" 
              id="input-search-mensajes" 
              class="admin-input-mensajes"
              placeholder="Buscar por ID, remitente, correo o asunto..." 
              value="${escapeHtml(AdminUI.searchQuery || "")}" 
              oninput="handleTableSearch(this.value, 'mensajes')"
              autocomplete="off"
            />
          </div>

          <div class="admin-filter-select-wrapper admin-select-wrapper-mensajes">
            <span class="icon-filter-prefix" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
              </svg>
            </span>
            <select 
              id="filter-estado-mensajes" 
              class="admin-select admin-select-mensajes"
              onchange="handleFilterChange('estado_mensaje', this.value, 'mensajes')"
              aria-label="Filtrar por estado"
            >
              <option value="all" ${filtroEstado === "all" || !filtroEstado ? "selected" : ""}>Todos los estados</option>
              <option value="pendiente" ${filtroEstado === "pendiente" ? "selected" : ""}>Pendientes</option>
              <option value="leido" ${filtroEstado === "leido" ? "selected" : ""}>Leídos</option>
              <option value="respondido" ${filtroEstado === "respondido" ? "selected" : ""}>Respondidos</option>
              <option value="archivado" ${filtroEstado === "archivado" ? "selected" : ""}>Archivados</option>
            </select>
          </div>

          <button
            type="button"
            id="btn-limpiar-filtros-mensajes"
            class="admin-btn admin-btn-reset-mensajes"
            onclick="limpiarFiltrosMensajes()"
            title="Restablecer filtros"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
            <span>Limpiar filtros</span>
          </button>
        </div>
      </div>

      <div class="admin-card">
        ${
          mensajes.length > 0
            ? `
          <div class="admin-table-container">
            <table class="admin-table admin-table-mensajes">
              <thead>
                <tr>
                  <th class="col-mensaje-id">ID</th>
                  <th class="col-mensaje-remitente">Remitente</th>
                  <th class="col-mensaje-correo">Correo</th>
                  <th class="col-mensaje-asunto">Asunto</th>
                  <th class="col-mensaje-fecha">Fecha</th>
                  <th class="center-col status-col col-mensaje-estado">Estado</th>
                  <th class="col-mensaje-acciones" style="text-align:right">Acciones</th>
                </tr>
              </thead>
              <tbody id="mensajes-table-body">
                ${
                  filteredMensajes.length > 0
                    ? filteredMensajes
                        .map((m) => renderMensajeRowHtml(m))
                        .join("")
                    : `<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--admin-text-muted)">No se encontraron mensajes que coincidan con la búsqueda o filtro aplicado.</td></tr>`
                }
              </tbody>
            </table>
          </div>`
            : renderEmptyState(
                "Sin mensajes de contacto",
                "Aún no se han recibido consultas desde el formulario público de contacto.",
              )
        }
      </div>
    `;
  } catch (err) {
    container.innerHTML = renderErrorState(
      "No fue posible cargar los mensajes de contacto desde el servidor.",
    );
  }
}

async function openViewMessageModal(id) {
  let m = (AdminUI.activeData.mensajes || []).find(
    (item) => String(item.id_mensaje || item.id) === String(id),
  );

  if (!m) {
    try {
      m = await ApiService.getMessageById(id);
    } catch (e) {
      console.warn("No se pudo obtener el mensaje por ID directo:", e);
    }
  }

  if (!m) {
    showToast("No se encontró el mensaje solicitado.", "error");
    return;
  }

  const msgId = m.id_mensaje || m.id;
  const estadoOriginal = String(m.estado || "pendiente")
    .trim()
    .toLowerCase();

  // Si el mensaje está en estado pendiente, actualizar automáticamente a leído en MySQL (RF / Corrección mínima)
  if (estadoOriginal === "pendiente" || !estadoOriginal) {
    try {
      await ApiService.updateMessageStatus(msgId, "leido");
      m.estado = "leido";

      // Sincronizar en memoria activa
      if (
        AdminUI.activeData.mensajes &&
        Array.isArray(AdminUI.activeData.mensajes)
      ) {
        const found = AdminUI.activeData.mensajes.find(
          (item) => String(item.id_mensaje || item.id) === String(msgId),
        );
        if (found) {
          found.estado = "leido";
        }
      }

      // Sincronizar en notificaciones
      if (AdminUI.notifications && Array.isArray(AdminUI.notifications)) {
        const notifItem = AdminUI.notifications.find(
          (n) => String(n.id_mensaje || n.id) === String(msgId),
        );
        if (notifItem) {
          notifItem.estado = "leido";
        }
      }

      // Actualizar registro de leídos y badges
      AdminUI.notifsReadSet.add(`msg_${msgId}`);
      saveAdminReadNotifsSet(AdminUI.notifsReadSet);
      actualizarBadgeMensajesPendientes(AdminUI.activeData.mensajes);
      updateNotificationBadge();
      renderTopbarNotifications(AdminUI.notifications);

      // Refrescar tabla si está abierta en el módulo
      if (document.getElementById("mensajes-table-body")) {
        renderMensajesRowsOnly();
      }
    } catch (err) {
      console.warn(
        "Aviso: No fue posible sincronizar el estado leído en el servidor:",
        err,
      );
      showToast(
        "No se pudo sincronizar el estado leído en el servidor.",
        "warning",
      );
    }
  }

  const nombre = m.nombre || "Sin nombre";
  const email = m.email || "--";
  const asunto = m.asunto || "Sin asunto";
  const fecha = formatFechaHora(m.fecha_envio || m.fecha);
  const badgeHtml = getEstadoMensajeBadge(m.estado);
  const ipOrigen = m.ip_origen ? escapeHtml(m.ip_origen) : null;
  const mensajeTexto = m.mensaje || "Sin contenido de mensaje.";
  const estadoNorm = String(m.estado || "pendiente")
    .trim()
    .toLowerCase();

  const bodyHtml = `
    <div class="admin-details-grid" style="margin-bottom:16px">
      <div class="admin-detail-item">
        <span class="admin-detail-label">Folio</span>
        <span class="admin-detail-value"><strong>#${escapeHtml(msgId)}</strong></span>
      </div>
      <div class="admin-detail-item">
        <span class="admin-detail-label">Estado actual</span>
        <span class="admin-detail-value">${badgeHtml}</span>
      </div>
      <div class="admin-detail-item">
        <span class="admin-detail-label">Remitente</span>
        <span class="admin-detail-value"><strong>${escapeHtml(nombre)}</strong></span>
      </div>
      <div class="admin-detail-item">
        <span class="admin-detail-label">Correo electrónico</span>
        <span class="admin-detail-value">
          <a href="mailto:${escapeHtml(email)}" class="admin-table-link" title="Contactar vía email">
            ${escapeHtml(email)}
          </a>
        </span>
      </div>
      <div class="admin-detail-item" style="grid-column:span 2">
        <span class="admin-detail-label">Asunto</span>
        <span class="admin-detail-value" style="font-weight:600;color:var(--color-sumi)">${escapeHtml(asunto)}</span>
      </div>
      <div class="admin-detail-item">
        <span class="admin-detail-label">Fecha y hora de recepción</span>
        <span class="admin-detail-value">${escapeHtml(fecha)}</span>
      </div>
      ${
        ipOrigen
          ? `
        <div class="admin-detail-item">
          <span class="admin-detail-label">IP de origen</span>
          <span class="admin-detail-value" style="font-family:monospace;font-size:0.85rem">${ipOrigen}</span>
        </div>
      `
          : ""
      }
    </div>

    <div class="admin-form-group full-width" style="margin-top:12px">
      <label style="font-size:0.8rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--color-muted);margin-bottom:6px;display:block">
        Contenido del Mensaje
      </label>
      <div style="background:var(--color-washi-light);border:1px solid var(--color-suna);border-radius:var(--radius-sm);padding:14px 16px;font-size:0.92rem;line-height:1.6;color:var(--color-sumi);white-space:pre-wrap;max-height:240px;overflow-y:auto;font-family:var(--font-sans)">${escapeHtml(mensajeTexto)}</div>
    </div>
  `;

  // Construcción dinámica de acciones según el estado
  const actionButtons = [];

  if (estadoNorm === "pendiente") {
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-outline admin-btn-sm" style="color:var(--color-koke);border-color:var(--color-koke)" onclick="cambiarEstadoMensaje('${escapeHtml(msgId)}', 'leido')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
        Marcar como leído
      </button>`,
    );
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" onclick="openReplyMessageModal('${escapeHtml(msgId)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
        Responder por correo
      </button>`,
    );
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-outline admin-btn-sm" style="color:var(--color-ai);border-color:var(--color-ai)" onclick="confirmarRespuestaEnviada('${escapeHtml(msgId)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
        Ya respondí desde Gmail
      </button>`,
    );
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" style="color:var(--color-vermilion)" onclick="cambiarEstadoMensaje('${escapeHtml(msgId)}', 'archivado')">
        Archivar
      </button>`,
    );
  } else if (estadoNorm === "leido" || estadoNorm === "le\u00eddo") {
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-outline admin-btn-sm" style="color:var(--color-ai);border-color:var(--color-ai)" onclick="confirmarRespuestaEnviada('${escapeHtml(msgId)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
        Marcar como respondido
      </button>`,
    );
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" onclick="openReplyMessageModal('${escapeHtml(msgId)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
        Responder por correo
      </button>`,
    );
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" style="color:var(--color-vermilion)" onclick="cambiarEstadoMensaje('${escapeHtml(msgId)}', 'archivado')">
        Archivar
      </button>`,
    );
  } else if (estadoNorm === "respondido") {
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" onclick="openReplyMessageModal('${escapeHtml(msgId)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
        Responder por correo
      </button>`,
    );
    actionButtons.push(
      `<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" style="color:var(--color-vermilion)" onclick="cambiarEstadoMensaje('${escapeHtml(msgId)}', 'archivado')">
        Archivar
      </button>`,
    );
  }

  const footerHtml = `
    <div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:12px;flex-wrap:wrap">
      <div>
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        ${actionButtons.join("\n        ")}
      </div>
    </div>
  `;

  openModal(`Mensaje #${msgId} — ${nombre}`, bodyHtml, footerHtml);
}

async function openReplyMessageModal(id) {
  let m = (AdminUI.activeData.mensajes || []).find(
    (item) => String(item.id_mensaje || item.id) === String(id),
  );

  if (!m) {
    try {
      m = await ApiService.getMessageById(id);
    } catch (e) {
      console.warn("No se pudo obtener el mensaje por ID directo:", e);
    }
  }

  if (!m) {
    showToast("No se encontró el mensaje seleccionado.", "error");
    return;
  }

  const msgId = m.id_mensaje || m.id;
  const nombre = m.nombre || "Estimado(a) Cliente";
  const email = m.email || "";
  const asuntoOrig = m.asunto || "Consulta de atención";
  const asuntoResp = asuntoOrig.toLowerCase().startsWith("re:")
    ? asuntoOrig
    : `Re: ${asuntoOrig}`;

  const estadoActual = String(m.estado || "pendiente")
    .trim()
    .toLowerCase();

  const bodyHtml = `
    <form id="form-reply-msg" data-nombre="${escapeHtml(nombre)}" data-msgid="${escapeHtml(msgId)}" data-estado="${escapeHtml(estadoActual)}" onsubmit="event.preventDefault(); executeOpenGmailReply('${escapeHtml(msgId)}');">
      <div class="admin-form-group">
        <label for="reply-msg-destinatario">Destinatario (Email)</label>
        <input
          type="email"
          id="reply-msg-destinatario"
          class="admin-form-control"
          value="${escapeHtml(email)}"
          readonly
          style="background:var(--color-washi-light);cursor:not-allowed;font-weight:600"
        />
      </div>

      <div class="admin-form-group">
        <label for="reply-msg-asunto">Asunto</label>
        <input
          type="text"
          id="reply-msg-asunto"
          class="admin-form-control"
          value="${escapeHtml(asuntoResp)}"
          required
        />
      </div>

      <div class="admin-form-group">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <label for="reply-msg-cuerpo" style="margin-bottom:0">Cuerpo del Mensaje</label>
          <button
            type="button"
            class="admin-btn admin-btn-ghost admin-btn-sm"
            style="font-size:0.78rem;padding:3px 10px"
            onclick="insertarPlantillaPetLand('${escapeHtml(nombre)}')"
            title="Cargar respuesta sugerida como punto de partida"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12" style="vertical-align:middle;margin-right:4px"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            Insertar respuesta sugerida
          </button>
        </div>
        <textarea
          id="reply-msg-cuerpo"
          class="admin-form-control"
          rows="10"
          style="min-height:180px;line-height:1.5;font-family:var(--font-sans);font-size:0.88rem"
          placeholder="Escribe aquí la respuesta para el cliente..."
        ></textarea>
      </div>
    </form>
  `;

  // Mostrar "Marcar como respondido" solo si el estado NO es ya respondido ni archivado
  const puedeMarcarRespondido =
    estadoActual !== "respondido" && estadoActual !== "archivado";

  const footerHtml = `
    <div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:12px;flex-wrap:wrap">
      <button type="button" class="admin-btn admin-btn-outline" onclick="openViewMessageModal('${escapeHtml(msgId)}')">
        Volver al detalle
      </button>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" onclick="copiarRespuestaMensaje()" title="Copiar destinatario, asunto y cuerpo al portapapeles">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          Copiar respuesta
        </button>
        <button type="button" class="admin-btn admin-btn-primary" onclick="executeOpenGmailReply('${escapeHtml(msgId)}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          Abrir Gmail para responder
        </button>
        ${
          puedeMarcarRespondido
            ? `
        <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" style="color:var(--color-ai);border-color:var(--color-ai)" onclick="confirmarRespuestaEnviada('${escapeHtml(msgId)}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
          Marcar como respondido
        </button>`
            : ""
        }
      </div>
    </div>
  `;

  openModal(`Responder a ${nombre} — Mensaje #${msgId}`, bodyHtml, footerHtml);
}

function executeOpenMailtoReply(id_mensaje) {
  // Alias de compatibilidad — delegar a la función Gmail
  executeOpenGmailReply(id_mensaje);
}

function executeOpenGmailReply(id_mensaje) {
  const destInput = document.getElementById("reply-msg-destinatario");
  const asuntoInput = document.getElementById("reply-msg-asunto");
  const cuerpoInput = document.getElementById("reply-msg-cuerpo");

  const email = (destInput ? destInput.value : "").trim();
  const asunto = (asuntoInput ? asuntoInput.value : "").trim();
  const cuerpo = (cuerpoInput ? cuerpoInput.value : "").trim();

  if (!email) {
    showToast(
      "El mensaje no tiene un correo electrónico de destino válido.",
      "error",
    );
    return;
  }

  if (!cuerpo) {
    showToast("Escribe una respuesta antes de abrir Gmail.", "warning");
    if (cuerpoInput) cuerpoInput.focus();
    return;
  }

  // Construir URL de composición de Gmail Web — sin API, sin OAuth, sin SMTP
  const gmailUrl =
    "https://mail.google.com/mail/?view=cm&fs=1" +
    "&to=" +
    encodeURIComponent(email) +
    "&su=" +
    encodeURIComponent(asunto) +
    "&body=" +
    encodeURIComponent(cuerpo);

  // Abrir en nueva pestaña — evita el diálogo "Elegir una aplicación" de Windows
  window.open(gmailUrl, "_blank", "noopener");

  showToast("Abriendo Gmail en una nueva pestaña...", "info");
}

function copiarRespuestaMensaje() {
  const destInput = document.getElementById("reply-msg-destinatario");
  const asuntoInput = document.getElementById("reply-msg-asunto");
  const cuerpoInput = document.getElementById("reply-msg-cuerpo");

  const email = (destInput ? destInput.value : "").trim();
  const asunto = (asuntoInput ? asuntoInput.value : "").trim();
  const cuerpo = (cuerpoInput ? cuerpoInput.value : "").trim();

  const textoCopiar = `Para: ${email}\nAsunto: ${asunto}\n\n${cuerpo}`;

  if (!navigator.clipboard) {
    showToast("Tu navegador no soporta la copia al portapapeles.", "warning");
    return;
  }

  navigator.clipboard
    .writeText(textoCopiar)
    .then(() => showToast("Respuesta copiada al portapapeles.", "success"))
    .catch(() => showToast("No se pudo copiar al portapapeles.", "error"));
}

function insertarPlantillaPetLand(nombre) {
  const cuerpoInput = document.getElementById("reply-msg-cuerpo");
  if (!cuerpoInput) return;

  const nombreStr = nombre || "Estimado(a) Cliente";
  const plantilla = `Hola ${nombreStr}:

Gracias por comunicarte con Pet Land.

Hemos recibido tu consulta y revisaremos la información solicitada para entregarte una respuesta a la brevedad.

Saludos cordiales,

Equipo Pet Land
Clínica Veterinaria Pet Land
Av. Concha y Toro 2450, Puente Alto
Teléfono: +56 2 2890 4500`;

  cuerpoInput.value = plantilla;
  cuerpoInput.focus();
  showToast("Plantilla insertada. Puedes editarla antes de enviar.", "info");
}

/**
 * Muestra un diálogo de confirmación antes de marcar el mensaje como RESPONDIDO.
 * El admin debe confirmar que ya envió el correo manualmente desde Gmail.
 * Solo entonces se ejecuta el PATCH al backend.
 */
function confirmarRespuestaEnviada(id_mensaje) {
  // Construir el contenido del diálogo de confirmación inline
  const confirmBody = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:14px;padding:8px 16px 4px;text-align:center">

      <!-- Ícono centrado en píldora de fondo suave -->
      <div style="
        width:56px;height:56px;border-radius:50%;
        background:color-mix(in srgb,var(--color-ai) 12%,transparent);
        border:1.5px solid color-mix(in srgb,var(--color-ai) 30%,transparent);
        display:flex;align-items:center;justify-content:center;flex-shrink:0
      ">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-ai)" stroke-width="2" width="26" height="26">
          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
          <polyline points="22,6 12,13 2,6"/>
        </svg>
      </div>

      <!-- Texto agrupado -->
      <div style="display:flex;flex-direction:column;gap:6px;max-width:340px">
        <p style="margin:0;font-size:0.94rem;font-weight:700;color:var(--color-sumi);line-height:1.4">
          ¿Confirmas que ya enviaste la respuesta a este contacto desde Gmail?
        </p>
        <p style="margin:0;font-size:0.81rem;color:var(--admin-text-muted);line-height:1.55">
          Esta acción marcará el mensaje como <strong style="color:var(--color-ai)">Respondido</strong> en Pet Land.
          El registro se conservará y podrá consultarse en cualquier momento.
        </p>
      </div>

    </div>
  `;

  const confirmFooter = `
    <div style="display:flex;justify-content:center;align-items:center;gap:10px;width:100%;flex-wrap:wrap">
      <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="closeModal()">
        Cancelar
      </button>
      <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" onclick="closeModal(); cambiarEstadoMensaje('${escapeHtml(String(id_mensaje))}', 'respondido')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>
        Confirmar respuesta enviada
      </button>
    </div>
  `;

  openModal("Confirmar respuesta enviada", confirmBody, confirmFooter);
}

/* ── 9.10 Módulo de Reportes y Estadísticas (RF-11) ── */
async function cargarReportes(customFilters = null) {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  if (customFilters !== null && typeof customFilters === "object") {
    AdminUI.reportFilters = { ...AdminUI.reportFilters, ...customFilters };
  }

  container.innerHTML = renderLoadingState(
    "Consultando estadísticas e indicadores en tiempo real...",
  );

  try {
    const queryParams = {};
    if (AdminUI.reportFilters.fecha_desde) {
      queryParams.fecha_desde = AdminUI.reportFilters.fecha_desde;
    }
    if (AdminUI.reportFilters.fecha_hasta) {
      queryParams.fecha_hasta = AdminUI.reportFilters.fecha_hasta;
    }

    const resp = await ApiService.getReports(queryParams);
    const data = resp && typeof resp === "object" ? resp.data || resp : {};

    AdminUI.activeData.reportes = data;

    const resumen = data.resumen_general ||
      data.resumen ||
      data.kpis || {
        total_citas: 0,
        citas_pendientes: 0,
        citas_confirmadas: 0,
        citas_en_atencion: 0,
        citas_completadas: 0,
        citas_canceladas: 0,
        citas_reprogramadas: 0,
        total_clientes: 0,
        total_mascotas: 0,
        total_ingresos: 0,
      };

    const asistencia = data.asistencia_cancelaciones ||
      data.asistencia || {
        citas_completadas: resumen.citas_completadas || 0,
        citas_canceladas: resumen.citas_canceladas || 0,
        porcentaje_asistencia: 0,
        porcentaje_cancelacion: 0,
        porcentaje_pendientes: 0,
        porcentaje_confirmadas: 0,
      };

    const servicios = ensureArray(
      data.servicios_mas_solicitados || data.servicios || data.top_servicios,
    );
    const profesionales = ensureArray(
      data.actividad_profesionales || data.profesionales,
    );
    const filtrosActivos = data.filtros || {};

    const fechaDesdeVal = AdminUI.reportFilters.fecha_desde || "";
    const fechaHastaVal = AdminUI.reportFilters.fecha_hasta || "";
    const hasFilter = Boolean(fechaDesdeVal || fechaHastaVal);

    // Texto descriptivo del período
    let labelPeriodo = "Histórico completo registrado en el sistema";
    if (fechaDesdeVal && fechaHastaVal) {
      labelPeriodo = `Período: ${formatFechaVisual(fechaDesdeVal)} al ${formatFechaVisual(fechaHastaVal)}`;
    } else if (fechaDesdeVal) {
      labelPeriodo = `A partir de: ${formatFechaVisual(fechaDesdeVal)}`;
    } else if (fechaHastaVal) {
      labelPeriodo = `Hasta: ${formatFechaVisual(fechaHastaVal)}`;
    }

    container.innerHTML = `
      <!-- ── ENCABEZADO INSTITUCIONAL EXCLUSIVO PARA PDF / IMPRESIÓN (RF-11) ── -->
      <div class="admin-report-print-header cp-header" aria-hidden="true">
        <div class="cp-brand">
          <div class="cp-seal">
            <img src="assets/images/logo/logo-petland-seal.png" alt="Pet Land Sello Oficial" />
          </div>
          <div class="cp-brand-text">
            <h1 class="cp-clinic-name">PET <span>LAND</span></h1>
            <span class="cp-clinic-sub">CLÍNICA VETERINARIA &amp; HOSPITAL</span>
            <span class="cp-clinic-meta">Atención Integral · Providencia, Santiago · Tel: +56 9 8765 4321 · www.petland.cl</span>
          </div>
        </div>
        <div class="cp-folio-box">
          <span class="cp-doc-kicker">REPORTES Y ESTADÍSTICAS</span>
          <span class="cp-folio-num" style="font-size: 0.95rem;">Reporte N°: RF-11</span>
          <span class="cp-emit-date" id="admin-report-emit-date">Emisión: ${new Date().toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" })} ${new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      </div>
      <div class="admin-report-print-divider cp-divider" aria-hidden="true"></div>

      ${renderAdminEditorialHeader({
        hanko: "統計",
        kicker: "ESTADÍSTICAS ／ REPORTE OFICIAL RF-11",
        title: "Reportes y estadísticas",
        subtitle:
          "Monitoreo consolidado de citas, asistencias, servicios y equipo profesional",
        artType: "reportes",
        actionsHtml: `
          <button type="button" class="admin-btn admin-btn-outline" onclick="exportarReportesRf11Csv()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Exportar Reporte (CSV)
          </button>
          <button type="button" class="admin-btn admin-btn-outline" onclick="imprimirReportesRf11()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              Imprimir Reporte
          </button>
          <button type="button" class="admin-btn admin-btn-primary" onclick="cargarReportes()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
              Actualizar
          </button>
        `,
      })}

      <!-- ── BARRA DE FILTROS POR FECHA (RF-11 REQUERIMIENTO 5) ── -->
      <div class="admin-card admin-filter-card admin-report-filter-card">
        <form id="form-filtros-reportes" class="admin-report-filter-form" onsubmit="event.preventDefault(); aplicarFiltrosReportes();">
          <div class="admin-report-filter-controls">
            <div class="admin-report-date-group">
              <label for="filtro-fecha-desde" class="admin-report-date-label">
                Fecha Desde
              </label>
              <input 
                type="text" 
                id="filtro-fecha-desde" 
                name="fecha_desde" 
                value="${escapeHtml(fechaDesdeVal)}"
                placeholder="AAAA-MM-DD"
                class="admin-form-input petland-date-input admin-report-date-input" 
              />
            </div>

            <div class="admin-report-date-group">
              <label for="filtro-fecha-hasta" class="admin-report-date-label">
                Fecha Hasta
              </label>
              <input 
                type="text" 
                id="filtro-fecha-hasta" 
                name="fecha_hasta" 
                value="${escapeHtml(fechaHastaVal)}"
                placeholder="AAAA-MM-DD"
                class="admin-form-input petland-date-input admin-report-date-input" 
              />
            </div>

            <div class="admin-report-filter-actions">
              <button type="submit" class="admin-btn admin-btn-primary">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                Aplicar Filtros
              </button>
              ${
                hasFilter
                  ? `
                <button type="button" class="admin-btn admin-btn-outline" onclick="limpiarFiltrosReportes()" title="Limpiar rango de fechas">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  Limpiar Filtros
                </button>
              `
                  : ""
              }
            </div>
          </div>

          <div class="admin-report-period-badge">
            <span class="admin-report-period-dot" style="background: ${hasFilter ? "var(--color-vermilion)" : "var(--color-koke)"};"></span>
            <strong>${escapeHtml(labelPeriodo)}</strong>
          </div>
        </form>
      </div>

      <!-- ── 1. RESUMEN GENERAL (8 TARJETAS KPI RF-11) ── -->
      <div style="margin-bottom: 24px;">
        <div style="margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between;">
          <h3 style="font-family: var(--font-serif); font-size: 1.18rem; color: var(--color-sumi); margin: 0; display: flex; align-items: center; gap: 8px;">
            <span>1. Resumen General</span>
          </h3>
          <span style="font-size: 0.78rem; color: var(--color-muted); font-weight: 600;">Métricas clave de atención y registro</span>
        </div>

        <div class="admin-kpi-grid" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
          <!-- 1. Total de Citas -->
          <div class="admin-kpi-card teal">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">TOTAL DE CITAS</span>
              <span class="admin-kpi-icon teal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>
            </div>
            <div class="admin-kpi-value">${resumen.total_citas}</div>
            <div class="admin-kpi-trend">En el período consultado</div>
          </div>

          <!-- 2. Citas Pendientes -->
          <div class="admin-kpi-card gold">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">CITAS PENDIENTES</span>
              <span class="admin-kpi-icon gold"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span>
            </div>
            <div class="admin-kpi-value" style="color: #b28a4a;">${resumen.citas_pendientes}</div>
            <div class="admin-kpi-trend">Por confirmar / agendadas</div>
          </div>

          <!-- 3. Citas Confirmadas -->
          <div class="admin-kpi-card blue">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">CITAS CONFIRMADAS</span>
              <span class="admin-kpi-icon blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></span>
            </div>
            <div class="admin-kpi-value" style="color: var(--color-ai);">${resumen.citas_confirmadas}</div>
            <div class="admin-kpi-trend">Validadas en agenda</div>
          </div>

          <!-- 4. Citas en Atención -->
          <div class="admin-kpi-card purple">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">EN ATENCIÓN</span>
              <span class="admin-kpi-icon purple"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></span>
            </div>
            <div class="admin-kpi-value" style="color: #7c4dff;">${resumen.citas_en_atencion}</div>
            <div class="admin-kpi-trend">En box médico / pabellón</div>
          </div>

          <!-- 5. Citas Completadas -->
          <div class="admin-kpi-card koke">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">COMPLETADAS</span>
              <span class="admin-kpi-icon teal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg></span>
            </div>
            <div class="admin-kpi-value" style="color: var(--color-koke);">${resumen.citas_completadas}</div>
            <div class="admin-kpi-trend">Atenciones finalizadas</div>
          </div>

          <!-- 6. Citas Canceladas -->
          <div class="admin-kpi-card vermilion" style="--kpi-border: var(--color-vermilion);">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">CANCELADAS</span>
              <span class="admin-kpi-icon" style="color: var(--color-vermilion); background: var(--color-vermilion-soft);"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg></span>
            </div>
            <div class="admin-kpi-value" style="color: var(--color-vermilion);">${resumen.citas_canceladas}</div>
            <div class="admin-kpi-trend">Anuladas / desestimadas</div>
          </div>

          <!-- 7. Total de Clientes -->
          <div class="admin-kpi-card navy">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">TOTAL CLIENTES</span>
              <span class="admin-kpi-icon navy"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
            </div>
            <div class="admin-kpi-value">${resumen.total_clientes}</div>
            <div class="admin-kpi-trend">Tutores en base de datos</div>
          </div>

          <!-- 8. Total de Mascotas -->
          <div class="admin-kpi-card green">
            <div class="admin-kpi-header">
              <span class="admin-kpi-title">TOTAL MASCOTAS</span>
              <span class="admin-kpi-icon green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 5.172C10 3.782 8.423 2.679 6.5 3c-2.823.47-4.113 6.006-4 7 .08.703 1.725 1.722 3.656 1 1.261-.472 1.96-1.45 2.344-2.5"/><path d="M14.267 5.172c0-1.39 1.577-2.493 3.5-2.172 2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.656 1-1.261-.472-1.855-1.45-2.239-2.5"/><path d="M4.42 11.247A13.152 13.152 0 0 0 4 14.556C4 18.728 7.582 21 12 21s8-2.272 8-6.444c0-1.061-.162-2.2-.493-3.309m-9.243-6.082A8.801 8.801 0 0 1 12 5c.78 0 1.5.108 2.161.306"/></svg></span>
            </div>
            <div class="admin-kpi-value">${resumen.total_mascotas}</div>
            <div class="admin-kpi-trend">Pacientes activos registrados</div>
          </div>
        </div>
      </div>

      <!-- ── 2. ASISTENCIA Y CANCELACIONES (RF-11 REQUERIMIENTO 2) ── -->
      <div style="margin-bottom: 24px;">
        <div style="margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between;">
          <h3 style="font-family: var(--font-serif); font-size: 1.18rem; color: var(--color-sumi); margin: 0;">
            2. Asistencia y Cancelaciones
          </h3>
          <span style="font-size: 0.78rem; color: var(--color-muted); font-weight: 600;">Efectividad operativa y tasa de deserción</span>
        </div>

        <div class="admin-grid-2col" style="gap: 16px;">
          <!-- Tarjeta de Asistencia -->
          <div class="admin-card" style="background: var(--color-shiro); border: 1px solid var(--color-suna); border-radius: 12px; padding: 22px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
              <div>
                <span style="font-size: 0.76rem; font-weight: 800; color: var(--color-koke); text-transform: uppercase; letter-spacing: 0.06em;">Cumplimiento Clínico</span>
                <h4 style="font-family: var(--font-serif); font-size: 1.25rem; color: var(--color-sumi); margin: 2px 0 0;">Porcentaje de Asistencia</h4>
              </div>
              <span style="font-family: var(--font-serif); font-size: 2rem; font-weight: 700; color: var(--color-koke);">
                ${asistencia.porcentaje_asistencia}%
              </span>
            </div>

            <div style="margin-bottom: 8px; font-size: 0.88rem; font-weight: 600; color: var(--color-koke);">
              ${asistencia.citas_completadas} de ${resumen.total_citas} citas completadas
            </div>

            <div style="height: 10px; background: var(--color-suna-light); border-radius: 5px; overflow: hidden; margin-bottom: 14px;">
              <div style="height: 100%; width: ${Math.min(100, Math.max(0, asistencia.porcentaje_asistencia))}%; background: var(--color-koke); border-radius: 5px; transition: width 0.5s ease;"></div>
            </div>

            <div style="display: flex; justify-content: space-between; font-size: 0.85rem; color: var(--color-sumi); border-top: 1px dashed var(--color-suna-light); padding-top: 12px;">
              <span>Total Citas Completadas:</span>
              <strong style="color: var(--color-koke); font-size: 0.95rem;">${asistencia.citas_completadas} citas</strong>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--color-muted); margin-top: 6px;">
              <span>Ingresos estimados por atenciones completadas:</span>
              <strong style="color: var(--color-sumi); font-size: 0.9rem;">$${Number(resumen.total_ingresos_estimados || resumen.total_ingresos || 0).toLocaleString("es-CL")}</strong>
            </div>
          </div>

          <!-- Tarjeta de Cancelación -->
          <div class="admin-card" style="background: var(--color-shiro); border: 1px solid var(--color-suna); border-radius: 12px; padding: 22px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
              <div>
                <span style="font-size: 0.76rem; font-weight: 800; color: var(--color-vermilion); text-transform: uppercase; letter-spacing: 0.06em;">Deserción / No Asistencia</span>
                <h4 style="font-family: var(--font-serif); font-size: 1.25rem; color: var(--color-sumi); margin: 2px 0 0;">Porcentaje de Cancelación</h4>
              </div>
              <span style="font-family: var(--font-serif); font-size: 2rem; font-weight: 700; color: var(--color-vermilion);">
                ${asistencia.porcentaje_cancelacion}%
              </span>
            </div>

            <div style="margin-bottom: 8px; font-size: 0.88rem; font-weight: 600; color: var(--color-vermilion);">
              ${asistencia.citas_canceladas} de ${resumen.total_citas} citas canceladas
            </div>

            <div style="height: 10px; background: var(--color-suna-light); border-radius: 5px; overflow: hidden; margin-bottom: 14px;">
              <div style="height: 100%; width: ${Math.min(100, Math.max(0, asistencia.porcentaje_cancelacion))}%; background: var(--color-vermilion); border-radius: 5px; transition: width 0.5s ease;"></div>
            </div>

            <div style="display: flex; justify-content: space-between; font-size: 0.85rem; color: var(--color-sumi); border-top: 1px dashed var(--color-suna-light); padding-top: 12px;">
              <span>Total Citas Canceladas:</span>
              <strong style="color: var(--color-vermilion); font-size: 0.95rem;">${asistencia.citas_canceladas} citas</strong>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--color-muted); margin-top: 6px;">
              <span>Citas pendientes / por regularizar:</span>
              <strong style="color: var(--color-gold); font-size: 0.9rem;">${resumen.citas_pendientes} citas (${asistencia.porcentaje_pendientes}%)</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- ── 3. SERVICIOS MÁS SOLICITADOS (RF-11 REQUERIMIENTO 3) ── -->
      <div class="admin-card admin-report-card-services" style="margin-bottom: 24px; background: var(--color-shiro); border: 1px solid var(--color-suna); border-radius: 12px; overflow: hidden; padding: 0;">
        <div class="admin-card-header" style="padding: 18px 20px; border-bottom: 1px solid var(--color-suna-light); display: flex; justify-content: space-between; align-items: center;">
          <div>
            <h3 style="font-family: var(--font-serif); font-size: 1.18rem; color: var(--color-sumi); margin: 0;">
              3. Servicios Más Solicitados
            </h3>
            <p style="font-size: 0.78rem; color: var(--color-muted); margin: 2px 0 0;">Ranking de prestaciones ordenadas descendentemente por cantidad de citas agendadas</p>
          </div>
          <span class="badge-status activo" style="font-size: 0.75rem;">Orden Descendente</span>
        </div>

        <div class="admin-table-container" style="margin: 0; border: none; border-radius: 0; overflow-x: auto;">
          <table class="admin-table admin-report-table-services">
            <thead>
              <tr style="background: #FAF7F0;">
                <th style="width: 50px; text-align: center;">#</th>
                <th style="text-align: left; min-width: 180px;">Nombre del Servicio</th>
                <th style="text-align: right; min-width: 110px;">Precio Unitario</th>
                <th style="text-align: center; min-width: 100px;">Cantidad Citas</th>
                <th style="text-align: center; min-width: 100px;">Completadas</th>
                <th style="text-align: right; min-width: 130px;">Ingresos Estimados</th>
                <th style="min-width: 140px;">Demanda (% del Total)</th>
              </tr>
            </thead>
            <tbody>
              ${
                servicios.length === 0
                  ? `
                <tr>
                  <td colspan="7" style="text-align: center; padding: 36px 20px; color: var(--color-muted);">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" style="color: var(--color-suna-dark);"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                      <strong style="font-size: 0.95rem; color: var(--color-sumi);">No existen servicios registrados para este período</strong>
                      <span style="font-size: 0.82rem;">Intente seleccionando otro rango de fechas o limpie los filtros.</span>
                    </div>
                  </td>
                </tr>
              `
                  : servicios
                      .map((srv, idx) => {
                        const isTop1 = idx === 0 && srv.cantidad_citas > 0;
                        return `
                  <tr style="height: 52px; ${isTop1 ? "background: rgba(178, 138, 74, 0.04);" : ""}">
                    <td style="text-align: center;">
                      <span style="display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 50%; font-size: 0.8rem; font-weight: 800; background: ${idx === 0 ? "var(--color-gold)" : idx === 1 ? "#A0A0A0" : idx === 2 ? "#CD7F32" : "var(--color-washi-dark)"}; color: ${idx < 3 ? "#FFFFFF" : "var(--color-sumi)"};">
                        ${idx + 1}
                      </span>
                    </td>
                    <td style="text-align: left;">
                      <strong style="font-size: 0.88rem; color: var(--color-sumi);">${escapeHtml(srv.nombre_servicio)}</strong>
                      ${isTop1 ? '<span style="margin-left: 6px; font-size: 0.7rem; font-weight: 700; color: var(--color-gold); background: var(--color-gold-soft); padding: 2px 6px; border-radius: 4px;">★ MÁS POPULAR</span>' : ""}
                    </td>
                    <td style="text-align: right; font-weight: 600; color: var(--color-sumi); font-size: 0.88rem;">$${Number(srv.precio || 0).toLocaleString("es-CL")}</td>
                    <td style="text-align: center;">
                      <strong style="font-size: 1rem; color: var(--color-sumi);">${srv.cantidad_citas}</strong>
                    </td>
                    <td style="text-align: center;">
                      <span style="color: var(--color-koke); font-weight: 700; font-size: 0.95rem;">${srv.citas_completadas}</span>
                    </td>
                    <td style="text-align: right; font-weight: 700; color: var(--color-sumi); font-size: 0.88rem;">
                      $${Number(srv.ingresos_generados || 0).toLocaleString("es-CL")}
                    </td>
                    <td style="min-width: 140px;">
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="flex: 1; height: 6px; background: var(--color-suna-light); border-radius: 3px; overflow: hidden;">
                          <div style="height: 100%; width: ${Math.min(100, srv.porcentaje_del_total)}%; background: ${idx === 0 ? "var(--color-gold)" : "var(--color-ai)"}; border-radius: 3px;"></div>
                        </div>
                        <span style="font-size: 0.76rem; font-weight: 700; color: var(--color-muted); min-width: 38px;">${srv.porcentaje_del_total}%</span>
                      </div>
                    </td>
                  </tr>
                `;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- ── 4. ACTIVIDAD DE PROFESIONALES (RF-11 REQUERIMIENTO 4) ── -->
      <div class="admin-card admin-report-card-profesionales" style="margin-bottom: 24px; background: var(--color-shiro); border: 1px solid var(--color-suna); border-radius: 12px; overflow: hidden; padding: 0;">
        <div class="admin-card-header" style="padding: 18px 20px; border-bottom: 1px solid var(--color-suna-light); display: flex; justify-content: space-between; align-items: center;">
          <div>
            <h3 style="font-family: var(--font-serif); font-size: 1.18rem; color: var(--color-sumi); margin: 0;">
              4. Actividad de Profesionales
            </h3>
            <p style="font-size: 0.78rem; color: var(--color-muted); margin: 2px 0 0;">Carga médica, citas asignadas, atenciones completadas y cancelaciones por especialista</p>
          </div>
          <span style="font-size: 0.8rem; color: var(--color-muted); font-weight: 600;">${profesionales.length} médicos en equipo</span>
        </div>

        <div class="admin-table-container" style="margin: 0; border: none; border-radius: 0; overflow-x: auto;">
          <table class="admin-table admin-report-table-profesionales">
            <thead>
              <tr style="background: #FAF7F0;">
                <th style="text-align: left; min-width: 200px;">Nombre del Profesional</th>
                <th style="text-align: left; min-width: 140px;">Especialidad</th>
                <th style="text-align: center; min-width: 110px;">Colegiatura</th>
                <th style="text-align: center; min-width: 90px;">Total Citas</th>
                <th style="text-align: center; min-width: 90px;">Completadas</th>
                <th style="text-align: center; min-width: 90px;">Canceladas</th>
                <th style="min-width: 130px;">Tasa Cumplimiento</th>
                <th style="text-align: center; min-width: 90px;">Estado</th>
              </tr>
            </thead>
            <tbody>
              ${
                profesionales.length === 0
                  ? `
                <tr>
                  <td colspan="8" style="text-align: center; padding: 36px 20px; color: var(--color-muted);">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" style="color: var(--color-suna-dark);"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                      <strong style="font-size: 0.95rem; color: var(--color-sumi);">No hay registros de profesionales para este período</strong>
                      <span style="font-size: 0.82rem;">Intente seleccionando otro rango de fechas o limpie los filtros.</span>
                    </div>
                  </td>
                </tr>
              `
                  : profesionales
                      .map((p) => {
                        const isActivo =
                          String(p.estado || "").toLowerCase() === "activo";
                        return `
                  <tr style="height: 54px;">
                    <td style="text-align: left;">
                      <div style="display: flex; align-items: center; gap: 10px;">
                        <div class="prof-avatar" style="width: 32px; height: 32px; border-radius: 50%; background: var(--color-koke-light); color: var(--color-koke); display: flex; align-items: center; justify-content: center; font-size: 0.78rem; font-weight: 800; border: 1px solid rgba(101,116,90,0.2);">
                          ${escapeHtml(
                            (p.nombre_profesional || "Dr")
                              .split(" ")
                              .map((n) => n[0])
                              .join("")
                              .slice(0, 2)
                              .toUpperCase(),
                          )}
                        </div>
                        <div>
                          <strong style="font-size: 0.88rem; color: var(--color-sumi);">${escapeHtml(p.nombre_profesional)}</strong>
                          ${p.email ? `<div class="prof-email" style="font-size: 0.74rem; color: var(--color-muted);">${escapeHtml(p.email)}</div>` : ""}
                        </div>
                      </div>
                    </td>
                    <td style="text-align: left; font-size: 0.85rem; color: var(--color-sumi);">${escapeHtml(p.especialidad || "Medicina General")}</td>
                    <td style="text-align: center;">
                      <code style="background: var(--color-washi); padding: 2px 6px; border-radius: 4px; border: 1px solid var(--color-suna); font-size: 0.78rem;">
                        ${escapeHtml(p.nro_colegiatura || "--")}
                      </code>
                    </td>
                    <td style="text-align: center;">
                      <strong style="font-size: 1rem; color: var(--color-sumi);">${p.total_citas}</strong>
                    </td>
                    <td style="text-align: center;">
                      <span style="color: var(--color-koke); font-weight: 700; font-size: 0.95rem;">${p.citas_completadas}</span>
                    </td>
                    <td style="text-align: center;">
                      <span style="color: var(--color-vermilion); font-weight: 700; font-size: 0.95rem;">${p.citas_canceladas}</span>
                    </td>
                    <td style="min-width: 130px;">
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="flex: 1; height: 6px; background: var(--color-suna-light); border-radius: 3px; overflow: hidden;">
                          <div style="height: 100%; width: ${Math.min(100, p.tasa_cumplimiento)}%; background: ${p.tasa_cumplimiento >= 70 ? "var(--color-koke)" : p.tasa_cumplimiento >= 40 ? "var(--color-gold)" : "var(--color-vermilion)"}; border-radius: 3px;"></div>
                        </div>
                        <span style="font-size: 0.76rem; font-weight: 700; color: var(--color-muted); min-width: 38px;">${p.tasa_cumplimiento}%</span>
                      </div>
                    </td>
                    <td style="text-align: center;">
                      <span class="badge-status ${isActivo ? "activo" : "inactivo"}">
                        ● ${isActivo ? "Activo" : "Inactivo"}
                      </span>
                    </td>
                  </tr>
                `;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- ── PIE DE PÁGINA INSTITUCIONAL PARA IMPRESIÓN ── -->
      <div class="admin-report-print-footer" aria-hidden="true">
        <div class="admin-report-footer-left">
          <strong>Pet Land Clínica Veterinaria</strong>
          <span>Reporte administrativo RF-11</span>
        </div>
        <div class="admin-report-footer-right">
          <span>Página 2 de 2</span>
        </div>
      </div>
    `;

    if (typeof initPetLandDatePicker === "function") {
      initPetLandDatePicker("filtro-fecha-desde");
      initPetLandDatePicker("filtro-fecha-hasta");
    }
  } catch (err) {
    console.error("Error al cargar reportes:", err);
    container.innerHTML = renderErrorState(
      "No fue posible cargar las estadísticas y reportes administrativos desde la base de datos.",
      "cargarReportes()",
    );
  }
}

function aplicarFiltrosReportes() {
  const fDesde = document.getElementById("filtro-fecha-desde");
  const fHasta = document.getElementById("filtro-fecha-hasta");

  const desdeVal = fDesde ? fDesde.value.trim() : "";
  const hastaVal = fHasta ? fHasta.value.trim() : "";

  if (desdeVal && hastaVal && desdeVal > hastaVal) {
    showToast(
      "La fecha de inicio no puede ser posterior a la fecha de término.",
      "error",
    );
    return;
  }

  AdminUI.reportFilters = {
    fecha_desde: desdeVal,
    fecha_hasta: hastaVal,
  };

  showToast("Aplicando filtros de fecha...", "info");
  cargarReportes();
}

function limpiarFiltrosReportes() {
  const fDesde = document.getElementById("filtro-fecha-desde");
  const fHasta = document.getElementById("filtro-fecha-hasta");
  if (fDesde) fDesde.value = "";
  if (fHasta) fHasta.value = "";

  AdminUI.reportFilters = {
    fecha_desde: "",
    fecha_hasta: "",
  };
  showToast("Filtros limpiados. Cargando histórico completo...", "info");
  cargarReportes();
}

function imprimirReportesRf11() {
  const emitDateElem = document.getElementById("admin-report-emit-date");
  if (emitDateElem) {
    const ahora = new Date();
    const dateStr = ahora.toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const timeStr = ahora.toLocaleTimeString("es-CL", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    emitDateElem.textContent = `Emisión: ${dateStr} ${timeStr}`;
  }
  window.print();
}

function exportarReportesRf11Csv() {
  const reportData = AdminUI.activeData.reportes;
  if (!reportData) {
    showToast("No hay datos de reporte disponibles para exportar.", "error");
    return;
  }

  const resumen =
    reportData.resumen_general || reportData.resumen || reportData.kpis || {};
  const asistencia =
    reportData.asistencia_cancelaciones || reportData.asistencia || {};
  const servicios = ensureArray(
    reportData.servicios_mas_solicitados ||
      reportData.servicios ||
      reportData.top_servicios,
  );
  const profesionales = ensureArray(
    reportData.actividad_profesionales || reportData.profesionales,
  );
  const filtros = reportData.filtros || {};

  const periodoStr = filtros.filtrado_activo
    ? `Período: ${filtros.fecha_desde || "Inicio"} a ${filtros.fecha_hasta || "Actualidad"}`
    : "Histórico Completo";

  const csvRows = [
    ["PET LAND — REPORTE DE GESTIÓN ADMINISTRATIVA Y ESTADÍSTICAS (RF-11)"],
    ["Fecha de Emisión", new Date().toLocaleString("es-CL")],
    ["Rango Consultado", periodoStr],
    [],
    ["1. RESUMEN GENERAL"],
    ["Indicador", "Cantidad"],
    ["Total de Citas", resumen.total_citas || 0],
    ["Citas Pendientes", resumen.citas_pendientes || 0],
    ["Citas Confirmadas", resumen.citas_confirmadas || 0],
    ["Citas En Atención", resumen.citas_en_atencion || 0],
    ["Citas Completadas", resumen.citas_completadas || 0],
    ["Citas Canceladas", resumen.citas_canceladas || 0],
    ["Total Clientes Registrados", resumen.total_clientes || 0],
    ["Total Mascotas Activas", resumen.total_mascotas || 0],
    [
      "Ingresos Estimados por Servicios Completados",
      resumen.total_ingresos_estimados || resumen.total_ingresos || 0,
    ],
    [],
    ["2. ASISTENCIA Y CANCELACIONES"],
    ["Métrica", "Valor"],
    ["Citas Completadas", asistencia.citas_completadas || 0],
    ["Citas Canceladas", asistencia.citas_canceladas || 0],
    [
      "Porcentaje de Asistencia (%)",
      `${asistencia.porcentaje_asistencia || 0}%`,
    ],
    [
      "Porcentaje de Cancelación (%)",
      `${asistencia.porcentaje_cancelacion || 0}%`,
    ],
    [],
    ["3. SERVICIOS MÁS SOLICITADOS (ORDEN DESCENDENTE)"],
    [
      "Ranking",
      "Servicio",
      "Precio Unitario",
      "Cantidad de Citas",
      "Citas Completadas",
      "Ingresos Estimados",
      "% del Total",
    ],
    ...servicios.map((s, idx) => [
      idx + 1,
      `"${(s.nombre_servicio || "").replace(/"/g, '""')}"`,
      s.precio || 0,
      s.cantidad_citas || 0,
      s.citas_completadas || 0,
      s.ingresos_generados || 0,
      `${s.porcentaje_del_total || 0}%`,
    ]),
    [],
    ["4. ACTIVIDAD DE PROFESIONALES"],
    [
      "Profesional",
      "Especialidad",
      "Colegiatura",
      "Total Citas",
      "Completadas",
      "Canceladas",
      "Tasa Cumplimiento (%)",
      "Estado",
    ],
    ...profesionales.map((p) => [
      `"${(p.nombre_profesional || "").replace(/"/g, '""')}"`,
      `"${(p.especialidad || "").replace(/"/g, '""')}"`,
      p.nro_colegiatura || "",
      p.total_citas || 0,
      p.citas_completadas || 0,
      p.citas_canceladas || 0,
      `${p.tasa_cumplimiento || 0}%`,
      p.estado || "activo",
    ]),
  ];

  const csvContent = "\uFEFF" + csvRows.map((e) => e.join(";")).join("\r\n"); // UTF-8 BOM y delimitador ';' para compatibilidad con Excel en español
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  const fechaIso = new Date().toISOString().slice(0, 10);
  link.setAttribute("download", `reporte_petland_${fechaIso}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast("Reporte RF-11 exportado con éxito", "success");
}

function exportExecutiveReportCsv() {
  exportarReportesRf11Csv();
}

/* ── 9.11 Modulo de Configuracion del Sistema ── */

/**
 * Validadores auxiliares de configuración de clínica (reutilizables y comprobables)
 */
function validarNombreClinica(nombreRaw) {
  return typeof nombreRaw === "string" && nombreRaw.trim().length > 0;
}

function validarTelefonoClinica(phoneRaw) {
  if (!phoneRaw || typeof phoneRaw !== "string") return false;
  const clean = phoneRaw.replace(/[\s\-\(\)\.]/g, "");
  // Formato chileno (+569..., 9..., +562..., 2...) o estándar internacional con código de país
  return /^(\+?56)?[2-9]\d{8}$/.test(clean) || /^\+\d{8,15}$/.test(clean);
}

function validarEmailClinica(emailRaw) {
  if (!emailRaw || typeof emailRaw !== "string") return false;
  const clean = emailRaw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

function validarDireccionClinica(dirRaw) {
  return typeof dirRaw === "string" && dirRaw.trim().length > 0;
}

function validarDuracionClinica(duracionRaw) {
  if (duracionRaw === null || duracionRaw === undefined) return false;
  const val = String(duracionRaw).trim();
  if (!/^\d+$/.test(val)) return false;
  const num = parseInt(val, 10);
  return num >= 15 && num <= 120;
}

function validarCancelacionHorasClinica(cancelRaw) {
  if (cancelRaw === null || cancelRaw === undefined) return false;
  const val = String(cancelRaw).trim();
  if (!/^\d+$/.test(val)) return false;
  const num = parseInt(val, 10);
  return num >= 1 && num <= 72;
}

function cargarConfiguracion() {
  const container = document.getElementById("admin-main-content");
  if (!container) return;

  let configSaved = {};
  try {
    configSaved = JSON.parse(
      localStorage.getItem("petland_clinic_config") || "{}",
    );
  } catch (e) {
    configSaved = {};
  }

  const clinicNombre = configSaved.nombre || "Clínica Veterinaria Pet Land";
  const clinicRut = configSaved.rut || "76.890.123-6";
  const clinicDir =
    configSaved.direccion || "Av. Concha y Toro 2450, Puente Alto, Santiago, Chile";
  const clinicTel = configSaved.telefono || "+56 9 8765 4321";
  const clinicEmail = configSaved.email || "contacto@petland.cl";
  const duracionDefault = configSaved.duracion || "30";
  const cancelMinHoras = configSaved.cancel_horas || "24";

  container.innerHTML = `
        ${renderAdminEditorialHeader({
          hanko: "設定",
          kicker: "管理 ／ PET LAND",
          title: "Configuración del sistema",
          subtitle:
            "Parámetros institucionales, políticas de atención clínica y opciones del panel",
          artType: "configuracion",
          actionsHtml: `
            <button type="button" class="admin-btn admin-btn-outline" onclick="exportSystemBackupJson()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Respaldo de Datos (JSON)
            </button>
            <button type="button" class="admin-btn admin-btn-primary" id="btn-guardar-configuracion" onclick="handleSaveClinicSettings(event)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                Guardar configuración
            </button>
          `,
        })}

        <form id="form-clinic-settings" onsubmit="event.preventDefault(); handleSaveClinicSettings(event);" novalidate>
            <div class="admin-grid-2col">
                <!-- Informacion Institucional -->
                <div class="admin-card">
                    <div class="admin-card-header">
                        <h3>Identidad de la Clinica</h3>
                    </div>
                    <div class="admin-form-group">
                        <label for="cfg-nombre">Nombre de la Institución <span style="color:var(--brand-red, #c63c32)">*</span></label>
                        <input type="text" id="cfg-nombre" class="admin-form-control" value="${escapeHtml(clinicNombre)}" required oninput="this.setCustomValidity('');">
                    </div>
                    <div class="admin-form-row">
                        <div class="admin-form-group">
                            <label for="cfg-rut">RUT Clínica <span style="color:var(--brand-red, #c63c32)">*</span></label>
                            <input type="text" id="cfg-rut" class="admin-form-control" value="${escapeHtml(clinicRut)}" placeholder="76.890.123-6" required oninput="this.setCustomValidity('');" onblur="handleClinicRutBlur(this);">
                        </div>
                        <div class="admin-form-group">
                            <label for="cfg-tel">Teléfono Principal / Urgencias <span style="color:var(--brand-red, #c63c32)">*</span></label>
                            <input type="tel" id="cfg-tel" class="admin-form-control" value="${escapeHtml(clinicTel)}" placeholder="+56 9 8765 4321" required oninput="this.setCustomValidity('');">
                        </div>
                    </div>
                    <div class="admin-form-group">
                        <label for="cfg-email">Email de Notificaciones <span style="color:var(--brand-red, #c63c32)">*</span></label>
                        <input type="email" id="cfg-email" class="admin-form-control" value="${escapeHtml(clinicEmail)}" placeholder="contacto@petland.cl" required oninput="this.setCustomValidity('');">
                    </div>
                    <div class="admin-form-group">
                        <label for="cfg-dir">Dirección Casa Matriz <span style="color:var(--brand-red, #c63c32)">*</span></label>
                        <input type="text" id="cfg-dir" class="admin-form-control" value="${escapeHtml(clinicDir)}" required oninput="this.setCustomValidity('');">
                    </div>
                </div>

                <!-- Politicas y Reglas Operativas -->
                <div class="admin-card">
                    <div class="admin-card-header">
                        <h3>Politicas de Agendamiento</h3>
                    </div>
                    <div>
                        <div class="admin-form-row">
                            <div class="admin-form-group">
                                <label for="cfg-duracion">Duración de Consulta Estándar (min) <span style="color:var(--brand-red, #c63c32)">*</span></label>
                                <input type="number" id="cfg-duracion" class="admin-form-control" value="${escapeHtml(duracionDefault)}" min="15" max="120" required oninput="this.setCustomValidity('');">
                            </div>
                            <div class="admin-form-group">
                                <label for="cfg-cancel">Anticipación mínima para cancelar (hrs) <span style="color:var(--brand-red, #c63c32)">*</span></label>
                                <input type="number" id="cfg-cancel" class="admin-form-control" value="${escapeHtml(cancelMinHoras)}" min="1" max="72" required oninput="this.setCustomValidity('');">
                            </div>
                        </div>

                        <div style="margin-top:20px;padding:16px;background:var(--admin-bg-hover);border-radius:10px;border:1px solid var(--admin-border)">
                            <h4 style="margin:0 0 8px;font-size:14px;color:var(--brand-navy)">Estado del Sistema y Servidor</h4>
                            <div style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--admin-text-muted)">
                                <div>● Base de Datos: <strong>MySQL (pet_land)</strong> — Conectada</div>
                                <div>● Versión del Panel: <strong>Pet Land Admin Pro v2.4</strong></div>
                                <div>● Zona Horaria: <strong>America/Santiago (UTC-4)</strong></div>
                                <div>● Estado del Servidor: <strong style="color:#059669">Operativo 100%</strong></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </form>
    `;

  // Recuperar configuración autoritativa desde MySQL / Backend
  fetch("backend/admin/configuracion.php", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((resp) => {
      if (resp && resp.success && resp.data) {
        const d = resp.data;
        const elNom = document.getElementById("cfg-nombre");
        const elRut = document.getElementById("cfg-rut");
        const elTel = document.getElementById("cfg-tel");
        const elEmail = document.getElementById("cfg-email");
        const elDir = document.getElementById("cfg-dir");
        const elDur = document.getElementById("cfg-duracion");
        const elCan = document.getElementById("cfg-cancel");
        if (elNom && d.nombre) elNom.value = d.nombre;
        if (elRut && d.rut) elRut.value = d.rut;
        if (elTel && d.telefono) elTel.value = d.telefono;
        if (elEmail && d.email) elEmail.value = d.email;
        if (elDir && d.direccion) elDir.value = d.direccion;
        if (elDur && d.duracion) elDur.value = d.duracion;
        if (elCan && d.cancel_horas) elCan.value = d.cancel_horas;
        try {
          localStorage.setItem("petland_clinic_config", JSON.stringify(d));
        } catch (e) {}
      }
    })
    .catch(() => {});
}

function handleClinicRutBlur(inputEl) {
  if (!inputEl) return;
  const raw = inputEl.value.trim();
  if (raw.length >= 2) {
    if (validarRutChilenoFront(raw)) {
      inputEl.value = formatearRutChilenoFront(raw);
      inputEl.setCustomValidity("");
    }
  }
}

let isSavingClinicSettings = false;

async function handleSaveClinicSettings(event) {
  if (event) {
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (typeof event.stopPropagation === "function") event.stopPropagation();
  }

  // Prevenir ejecuciones dobles consecutivas
  if (isSavingClinicSettings) {
    return false;
  }

  const form = document.getElementById("form-clinic-settings");
  const nombreInput = document.getElementById("cfg-nombre");
  const rutInput = document.getElementById("cfg-rut");
  const telInput = document.getElementById("cfg-tel");
  const emailInput = document.getElementById("cfg-email");
  const dirInput = document.getElementById("cfg-dir");
  const duracionInput = document.getElementById("cfg-duracion");
  const cancelInput = document.getElementById("cfg-cancel");

  if (
    !form ||
    !nombreInput ||
    !rutInput ||
    !telInput ||
    !emailInput ||
    !dirInput ||
    !duracionInput ||
    !cancelInput
  ) {
    return false;
  }

  // 1. Limpiar mensajes de error previos
  [
    nombreInput,
    rutInput,
    telInput,
    emailInput,
    dirInput,
    duracionInput,
    cancelInput,
  ].forEach((inp) => {
    inp.setCustomValidity("");
  });

  const nombreVal = nombreInput.value.trim();
  const rutVal = rutInput.value.trim();
  const telVal = telInput.value.trim();
  const emailVal = emailInput.value.trim();
  const dirVal = dirInput.value.trim();
  const duracionVal = duracionInput.value.trim();
  const cancelVal = cancelInput.value.trim();

  // 2. Comprobar reglas de validación en orden de formulario
  let primerInputInvalido = null;

  // Nombre: Obligatorio y no compuesto únicamente de espacios
  if (!validarNombreClinica(nombreVal)) {
    nombreInput.setCustomValidity(
      "El nombre de la institución es obligatorio y no puede contener únicamente espacios.",
    );
    if (!primerInputInvalido) primerInputInvalido = nombreInput;
  }

  // RUT: Obligatorio y formato canónico / dígito verificador chileno
  if (!rutVal) {
    rutInput.setCustomValidity("El RUT de la clínica es obligatorio.");
    if (!primerInputInvalido) primerInputInvalido = rutInput;
  } else if (!validarRutChilenoFront(rutVal)) {
    rutInput.setCustomValidity(
      "El RUT ingresado no es válido. Debe tener formato y dígito verificador chileno válido (ej: 76.890.123-K).",
    );
    if (!primerInputInvalido) primerInputInvalido = rutInput;
  }

  // Teléfono: Formato válido para Chile o internacional con prefijo
  if (!telVal) {
    telInput.setCustomValidity("El teléfono de la clínica es obligatorio.");
    if (!primerInputInvalido) primerInputInvalido = telInput;
  } else if (!validarTelefonoClinica(telVal)) {
    telInput.setCustomValidity(
      "Ingresa un número telefónico válido (ej: +56 9 8765 4321 o 987654321).",
    );
    if (!primerInputInvalido) primerInputInvalido = telInput;
  }

  // Email: Obligatorio y formato de correo electrónico válido
  if (!emailVal) {
    emailInput.setCustomValidity(
      "El correo electrónico de notificaciones es obligatorio.",
    );
    if (!primerInputInvalido) primerInputInvalido = emailInput;
  } else if (!validarEmailClinica(emailVal)) {
    emailInput.setCustomValidity(
      "Ingresa un correo electrónico válido (ej: contacto@petland.cl).",
    );
    if (!primerInputInvalido) primerInputInvalido = emailInput;
  }

  // Dirección: Obligatoria y no vacía
  if (!validarDireccionClinica(dirVal)) {
    dirInput.setCustomValidity(
      "La dirección de la casa matriz es obligatoria y no puede contener únicamente espacios.",
    );
    if (!primerInputInvalido) primerInputInvalido = dirInput;
  }

  // Duración: Entero entre 15 y 120 minutos
  if (!validarDuracionClinica(duracionVal)) {
    duracionInput.setCustomValidity(
      "La duración estándar debe ser un número entero entre 15 y 120 minutos.",
    );
    if (!primerInputInvalido) primerInputInvalido = duracionInput;
  }

  // Anticipación cancelación: Entero entre 1 y 72 horas
  if (!validarCancelacionHorasClinica(cancelVal)) {
    cancelInput.setCustomValidity(
      "La anticipación mínima para cancelar debe ser un número entero entre 1 y 72 horas.",
    );
    if (!primerInputInvalido) primerInputInvalido = cancelInput;
  }

  // 3. Ejecutar reportValidity() nativo del formulario HTML5
  const esValido = form.reportValidity();
  if (!esValido) {
    if (
      primerInputInvalido &&
      typeof primerInputInvalido.focus === "function"
    ) {
      primerInputInvalido.focus();
    }
    showToast(
      "Por favor corrige los campos marcados antes de guardar la configuración.",
      "warning",
    );
    return false;
  }

  // 4. Si el RUT es válido, formatear en el input
  const rutFormateado = formatearRutChilenoFront(rutVal);
  if (rutFormateado) {
    rutInput.value = rutFormateado;
  }

  // 5. Proceder a guardar de manera autoritativa en Backend MySQL
  isSavingClinicSettings = true;
  try {
    const config = {
      nombre: nombreVal,
      rut: rutFormateado || rutVal,
      telefono: telVal,
      email: emailVal,
      direccion: dirVal,
      duracion: parseInt(duracionVal, 10),
      cancel_horas: parseInt(cancelVal, 10),
    };

    const res = await fetch("backend/admin/configuracion.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(config),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      try {
        localStorage.setItem("petland_clinic_config", JSON.stringify(data.data || config));
      } catch (e) {}
      showToast(data.message || "Configuración institucional guardada correctamente", "success");
      return true;
    } else {
      showToast(data.message || "No fue posible guardar la configuración.", "error");
      return false;
    }
  } catch (e) {
    showToast("Error de conexión al guardar la configuración.", "error");
    return false;
  } finally {
    setTimeout(() => {
      isSavingClinicSettings = false;
    }, 250);
  }
}

/**
 * Evalúa y extrae una colección de datos de un módulo de forma estricta.
 * Distingue con certeza entre:
 * - Respuesta exitosa con registros (estado: "ok")
 * - Respuesta exitosa con tabla vacía (estado: "vacio", datos: [])
 * - Fallo de red / HTTP / error lógico / estructura inesperada (estado: "error", ok: false)
 */
function evaluarYExtraerColeccion(settledResult, moduloClave) {
  // 1. Promesa rechazada (error de red, HTTP 4xx/5xx en ApiService.request)
  if (!settledResult || settledResult.status === "rejected") {
    const errorMsg =
      settledResult && settledResult.reason && settledResult.reason.message
        ? settledResult.reason.message
        : "Error de conexión o fallo de respuesta del servidor";
    return {
      ok: false,
      datos: null,
      total: 0,
      estado: "error",
      error: errorMsg,
    };
  }

  const val = settledResult.value;

  // 2. Respuesta nula o indefinida
  if (val === null || val === undefined) {
    return {
      ok: false,
      datos: null,
      total: 0,
      estado: "error",
      error: "Respuesta nula o vacía del servidor",
    };
  }

  // 3. Respuesta con indicador explícito de fallo lógico del backend (success: false)
  if (typeof val === "object" && val.success === false) {
    return {
      ok: false,
      datos: null,
      total: 0,
      estado: "error",
      error: val.message || "El servidor reportó un error en la consulta",
    };
  }

  // 4. Extracción según el formato conocido de cada endpoint
  let lista = null;
  if (Array.isArray(val)) {
    lista = val;
  } else if (typeof val === "object") {
    // Caso especial solicitudes de reposición: { total: N, solicitudes: [...] }
    if (moduloClave === "solicitudes" && Array.isArray(val.solicitudes)) {
      lista = val.solicitudes;
    } else if (Array.isArray(val.data)) {
      lista = val.data;
    } else if (Array.isArray(val.items)) {
      lista = val.items;
    } else if (Array.isArray(val.rows)) {
      lista = val.rows;
    }
  }

  // 5. Si no se obtuvo un arreglo válido, es una estructura inesperada
  if (!Array.isArray(lista)) {
    return {
      ok: false,
      datos: null,
      total: 0,
      estado: "error",
      error: "Estructura de respuesta inesperada (no es un arreglo de datos)",
    };
  }

  // 6. Colección válida verificada (puede tener 0 o más registros)
  return {
    ok: true,
    datos: lista,
    total: lista.length,
    estado: lista.length > 0 ? "ok" : "vacio",
    error: null,
  };
}

async function exportSystemBackupJson() {
  const exportBtn = document.querySelector(
    'button[onclick="exportSystemBackupJson()"]',
  );
  const originalBtnHtml = exportBtn ? exportBtn.innerHTML : "";

  try {
    if (exportBtn) {
      exportBtn.disabled = true;
      exportBtn.style.opacity = "0.7";
      exportBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="admin-spin" style="animation: spin 1s linear infinite;">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
          <path d="M12 2a10 10 0 0 1 10 10"/>
        </svg>
        Recopilando datos frescos...
      `;
    }

    showToast("Consultando datos actualizados del sistema...", "info");

    // Configuración estricta de las 10 secciones consultadas directamente a la API (sin usar caché)
    const modulosConfig = [
      {
        clave: "citas",
        nombre: "Citas",
        fetcher: () => ApiService.getAppointments(),
      },
      {
        clave: "clientes",
        nombre: "Clientes",
        fetcher: () => ApiService.getClients(),
      },
      {
        clave: "mascotas",
        nombre: "Mascotas",
        fetcher: () => ApiService.getPets(),
      },
      {
        clave: "profesionales",
        nombre: "Profesionales",
        fetcher: () => ApiService.getProfessionals(),
      },
      {
        clave: "servicios",
        nombre: "Servicios",
        fetcher: () => ApiService.getServices(),
      },
      {
        clave: "horarios",
        nombre: "Horarios",
        fetcher: () => ApiService.getSchedules(),
      },
      {
        clave: "usuarios",
        nombre: "Usuarios",
        fetcher: () => ApiService.getUsers(),
      },
      {
        clave: "opiniones",
        nombre: "Opiniones",
        fetcher: () => ApiService.getOpinions(),
      },
      {
        clave: "solicitudes",
        nombre: "Solicitudes",
        fetcher: () => ApiService.getReplenishmentRequests(),
      },
      {
        clave: "mensajes",
        nombre: "Mensajes",
        fetcher: () => ApiService.getMessages(),
      },
    ];

    // Consultar concurrentemente las 10 secciones sin política fail-fast (Promise.allSettled)
    const resultados = await Promise.allSettled(
      modulosConfig.map((m) => m.fetcher()),
    );

    // Evaluar y verificar individualmente cada una de las 10 respuestas
    const fallidas = [];
    const datosValidados = {};
    const detalleResumen = {};
    let totalRegistros = 0;

    modulosConfig.forEach((mod, idx) => {
      const evaluacion = evaluarYExtraerColeccion(resultados[idx], mod.clave);
      if (!evaluacion.ok) {
        fallidas.push({
          clave: mod.clave,
          nombre: mod.nombre,
          error: evaluacion.error,
        });
      } else {
        datosValidados[mod.clave] = evaluacion.datos;
        detalleResumen[mod.clave] = {
          estado: evaluacion.estado,
          registros: evaluacion.total,
        };
        totalRegistros += evaluacion.total;
      }
    });

    // Política de descarga segura: Si falla una o más secciones, NO generar archivo parcial
    if (fallidas.length > 0) {
      const nombresFallidas = fallidas.map((f) => f.nombre).join(", ");
      console.warn(
        `[PetLand Respaldo] No se pudo generar el respaldo. Secciones fallidas (${fallidas.length}/10):`,
        fallidas,
      );
      showToast(
        `No fue posible generar el respaldo: fallaron ${fallidas.length} de 10 secciones (${nombresFallidas}). Por favor reintenta.`,
        "error",
      );
      return false;
    }

    // Todas las 10 secciones fueron validadas correctamente
    const backupData = {
      fecha_exportacion: new Date().toISOString(),
      version: "Pet Land Admin Pro v2.4",
      _resumen_respaldo: {
        total_secciones: 10,
        secciones_exitosas: 10,
        secciones_fallidas: 0,
        total_registros: totalRegistros,
        detalle: detalleResumen,
      },
      citas: datosValidados.citas,
      clientes: datosValidados.clientes,
      mascotas: datosValidados.mascotas,
      profesionales: datosValidados.profesionales,
      servicios: datosValidados.servicios,
      horarios: datosValidados.horarios,
      usuarios: datosValidados.usuarios,
      opiniones: datosValidados.opiniones,
      solicitudes: datosValidados.solicitudes,
      mensajes: datosValidados.mensajes,
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `respaldo_petland_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(
      `Respaldo de datos descargado exitosamente (${totalRegistros} registros en 10 secciones)`,
      "success",
    );
    return true;
  } catch (err) {
    console.error("Error inesperado al exportar respaldo del sistema:", err);
    showToast(
      "Ocurrió un error inesperado al procesar el respaldo del sistema.",
      "error",
    );
    return false;
  } finally {
    if (exportBtn) {
      exportBtn.disabled = false;
      exportBtn.style.opacity = "1";
      exportBtn.innerHTML = originalBtnHtml;
    }
  }
}
window.exportSystemBackupJson = exportSystemBackupJson;
window.evaluarYExtraerColeccion = evaluarYExtraerColeccion;

// ==========================================================================
// 10. Sistema de Modales Accesibles y Formularios CRUD
// ==========================================================================
function initModalSystem() {
  const backdrop = document.getElementById("admin-modal-backdrop");
  if (!backdrop) return;

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) {
      closeModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && backdrop.classList.contains("open")) {
      closeModal();
    }
  });
}

function openModal(title, bodyHtml, footerHtml = "", isLarge = false) {
  const backdrop = document.getElementById("admin-modal-backdrop");
  const modalBox = document.getElementById("admin-modal-box");
  const titleEl = document.getElementById("admin-modal-title");
  const bodyEl = document.getElementById("admin-modal-body");
  const footerEl = document.getElementById("admin-modal-footer");

  if (!backdrop || !modalBox || !bodyEl) return;

  if (titleEl) titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;

  if (footerEl) {
    footerEl.innerHTML = footerHtml;
    footerEl.style.display = footerHtml ? "flex" : "none";
  }

  if (isLarge) {
    modalBox.classList.add("admin-modal-lg");
  } else {
    modalBox.classList.remove("admin-modal-lg");
  }
  modalBox.classList.remove("admin-modal-clinical");

  backdrop.classList.add("open");
  modalBox.classList.add("open");
  document.body.style.overflow = "hidden";
}

function closeModal() {
  if (window.PetLandDatePicker && typeof window.PetLandDatePicker.closeAll === "function") {
    window.PetLandDatePicker.closeAll();
  }
  const backdrop = document.getElementById("admin-modal-backdrop");
  const modalBox = document.getElementById("admin-modal-box");
  if (backdrop) {
    backdrop.classList.remove("open");
  }
  if (modalBox) {
    modalBox.classList.remove("open");
    modalBox.classList.remove("admin-modal-clinical");
    modalBox.classList.remove("admin-modal-product-form");
    modalBox.classList.remove("admin-modal-solicitud-detail");
  }
  document.body.style.overflow = "";
}

// ── Modales de Citas (tabla: citas) ─────────────────────────────────────────
function openTodayAgendaModal() {
  let citasHoy =
    AdminUI.activeData.citasHoyList || AdminUI.activeData.citas_hoy_lista || [];
  if (citasHoy.length === 0 && Array.isArray(AdminUI.activeData.citas)) {
    const hoyStr = new Date().toISOString().split("T")[0];
    citasHoy = AdminUI.activeData.citas.filter(
      (c) => (c.fecha_cita || c.fecha) === hoyStr,
    );
  }

  const kickerEl = document.querySelector(".admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "RESUMEN DIARIO ／ PET LAND";

  const ahora = new Date();
  const diasSemana = [
    "Domingo",
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
  ];
  const meses = [
    "Enero",
    "Febrero",
    "Marzo",
    "Abril",
    "Mayo",
    "Junio",
    "Julio",
    "Agosto",
    "Septiembre",
    "Octubre",
    "Noviembre",
    "Diciembre",
  ];
  const fechaLarga = `${diasSemana[ahora.getDay()]}, ${ahora.getDate()} de ${meses[ahora.getMonth()]} de ${ahora.getFullYear()}`;

  const bodyHtml = `
    <div class="admin-today-agenda-modal-wrap">
      <div class="admin-today-agenda-modal-head">
        <p class="admin-today-agenda-date">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" style="vertical-align:text-bottom;margin-right:6px"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <strong>${escapeHtml(fechaLarga)}</strong> · Total: ${citasHoy.length} cita${citasHoy.length === 1 ? "" : "s"}
        </p>
        <p class="admin-today-agenda-sub">Resumen de todas las atenciones médicas programadas para la jornada de hoy en Pet Land.</p>
      </div>

      <div class="admin-table-container admin-today-agenda-table-wrap">
        ${
          citasHoy.length > 0
            ? `
            <table class="admin-table admin-today-agenda-table">
              <thead>
                <tr>
                  <th style="width: 75px">Folio</th>
                  <th style="width: 90px">Hora</th>
                  <th style="width: 210px">Paciente / Tutor</th>
                  <th style="width: 180px">Servicio</th>
                  <th style="width: 170px">Profesional</th>
                  <th style="width: 120px">Estado</th>
                  <th style="width: 110px; text-align: right">Acción</th>
                </tr>
              </thead>
              <tbody>
                ${citasHoy
                  .map((c) => {
                    const citaId = c.id_cita || c.id;
                    const hora = String(c.hora || c.hora_cita || "--:--").slice(
                      0,
                      5,
                    );
                    const mascotaNombre =
                      c.nombre_mascota || c.mascota || "Mascota";
                    const clienteNombre =
                      c.nombre_cliente || c.cliente || "Tutor";
                    const servicioNombre =
                      c.nombre_servicio || c.servicio || "Consulta";
                    const profesionalNombre =
                      c.nombre_profesional || c.profesional || "Por asignar";
                    const estadoStr = formatEstadoCita(c.estado);
                    const estadoClass = getEstadoClass(c.estado);

                    return `
                      <tr>
                        <td><strong>#${escapeHtml(citaId)}</strong></td>
                        <td><strong>${escapeHtml(hora)} hrs</strong></td>
                        <td>
                          <div class="cell-patient">
                            <div class="patient-avatar-mini">${getPetIcon(c.especie)}</div>
                            <div class="patient-info-text">
                              <strong>${escapeHtml(mascotaNombre)}</strong>
                              <span>${escapeHtml(clienteNombre)}</span>
                            </div>
                          </div>
                        </td>
                        <td>${escapeHtml(servicioNombre)}</td>
                        <td>${escapeHtml(profesionalNombre)}</td>
                        <td><span class="badge-status ${estadoClass}">${escapeHtml(estadoStr)}</span></td>
                        <td style="text-align: right">
                          <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="openAppointmentDetails('${escapeHtml(citaId)}')">
                            Ver detalle
                          </button>
                        </td>
                      </tr>
                    `;
                  })
                  .join("")}
              </tbody>
            </table>
          `
            : `
            <div class="admin-state-container empty" style="padding: 32px 16px; text-align: center;">
              <p style="color: var(--color-muted); font-size: 0.9rem;">No hay citas programadas para la jornada de hoy.</p>
            </div>
          `
        }
      </div>
    </div>
  `;

  const footerHtml = `
    <div style="display: flex; justify-content: space-between; align-items: center; width: 100%; gap: 12px; flex-wrap: wrap;">
      <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
      <button type="button" class="admin-btn admin-btn-primary" onclick="closeModal(); loadModule('citas')">
        Ir a Gestión de Citas →
      </button>
    </div>
  `;

  openModal("Agenda de hoy", bodyHtml, footerHtml, true);
}

async function openAppointmentDetails(id) {
  let c = null;
  try {
    const detailData = await ApiService.getAppointmentById(id);
    if (detailData && (detailData.id_cita || detailData.id)) {
      c = detailData;
    }
  } catch (e) {
    console.warn(
      "No se pudo obtener detalle directo de la cita, usando datos en caché:",
      e,
    );
  }

  if (!c) {
    const allCitas = [
      ...(AdminUI.activeData.citas || []),
      ...(AdminUI.activeData.proximas_citas || []),
      ...(AdminUI.activeData.citasHoyList || []),
      ...(AdminUI.activeData.citas_hoy || []),
    ];
    c = allCitas.find((item) => String(item.id_cita || item.id) === String(id));
  }

  if (!c && AdminUI.activeData.citas) {
    c = AdminUI.activeData.citas.find(
      (item) => String(item.id_cita || item.id) === String(id),
    );
  }

  if (!c) {
    showToast("No se encontró el detalle de la cita solicitada.", "error");
    return;
  }

  const citaId = c.id_cita || c.id;
  const estadoStr = formatEstadoCita(c.estado);
  const estadoClass = getEstadoClass(c.estado);

  const mascotaNom = c.nombre_mascota || c.mascota || "Mascota";
  const espStr = c.especie || "Mascota";
  const razaStr = c.raza || "";
  const linea1 = razaStr ? `${espStr} · ${razaStr}` : espStr;

  const sexoStr = c.sexo || "";
  const pesoVal = c.peso_kg || c.peso;
  const pesoStr = pesoVal ? `${pesoVal} kg` : "";
  const linea2 = [sexoStr, pesoStr].filter(Boolean).join(" · ");

  const clienteNom = c.nombre_cliente || c.cliente || "Tutor no registrado";
  const telefonoCliente = c.telefono_cliente || c.telefono || "No registrado";
  const emailCliente =
    c.email_cliente || c.email || c.correo || "No registrado";

  const fechaVisual = formatFechaVisual(c.fecha_cita || c.fecha) || "--";
  const horaStr = String(c.hora || c.hora_cita || "").slice(0, 5) || "--:--";
  const servicioNom = c.nombre_servicio || c.servicio || "Consulta General";
  const profesionalNom = c.nombre_profesional || c.profesional || "Por asignar";
  const motivoNom = c.motivo || "Consulta general";

  const obsInfo = formatObservacionesCita(c.observaciones);
  const obsTextoDisplay = obsInfo.principal || "Sin observaciones registradas.";

  const kickerEl =
    document.querySelector("#admin-modal-box .admin-modal-kicker") ||
    document.querySelector(".admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "NUEVA RESERVA ／ PET LAND";

  const bodyHtml = `
    <div class="admin-cita-medical-card">
      <!-- Ficha Encabezado Resumen (Cita # ID & Estado Badge) -->
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--color-suna-light, #e8dfd3);">
        <div>
          <span style="font-family: var(--font-serif, 'DM Serif Display', Georgia, serif); font-size: 1.2rem; font-weight: 700; color: var(--color-sumi, #1d1d1b);">
            Cita #${escapeHtml(citaId)}
          </span>
        </div>
        <div>
          <span class="badge-status ${estadoClass}" style="font-size: 0.78rem; padding: 3px 10px; border-radius: 12px;">
            ${escapeHtml(estadoStr)}
          </span>
        </div>
      </div>

      <!-- Bloque Principal del Paciente (Foto Real 72px Circular Avatar) -->
      <div style="background: var(--color-washi, #faf7f0); border: 1px solid var(--color-suna-light, #e8dfd3); border-radius: 10px; padding: 12px 16px; display: flex; align-items: center; gap: 14px; margin-bottom: 12px;">
        ${getPetAvatarHtml(
          {
            id_mascota: c.id_mascota,
            nombre: mascotaNom,
            especie: c.especie,
            raza: c.raza,
            foto_url: c.foto_url,
          },
          72,
        )}
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <h3 style="margin: 0; font-family: var(--font-serif, 'DM Serif Display', Georgia, serif); font-size: 1.3rem; font-weight: 700; color: var(--color-sumi, #1d1d1b); line-height: 1.15;">
            ${escapeHtml(mascotaNom)}
          </h3>
          <div style="font-size: 0.85rem; font-weight: 600; color: var(--color-sumi, #1d1d1b);">
            ${escapeHtml(linea1)}
          </div>
          ${linea2 ? `<div style="font-size: 0.8rem; color: var(--color-muted, #666666);">${escapeHtml(linea2)}</div>` : ""}
        </div>
      </div>

      <!-- Grid de 2 Columnas: Datos del Tutor & Datos de la Cita -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 12px;">
        <!-- Bloque Tutor Responsable -->
        <div style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd3); border-radius: 10px; padding: 12px 14px;">
          <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-vermilion, #c63c32); margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            TUTOR RESPONSABLE
          </div>
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Nombre completo</span>
              <strong style="font-size: 0.88rem; color: var(--color-sumi, #1d1d1b);">${escapeHtml(clienteNom)}</strong>
            </div>
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Teléfono</span>
              <span style="font-size: 0.84rem; color: var(--color-sumi, #1d1d1b);">${escapeHtml(telefonoCliente)}</span>
            </div>
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Correo electrónico</span>
              <span style="font-size: 0.84rem; color: var(--color-sumi, #1d1d1b); word-break: break-all;">${escapeHtml(emailCliente)}</span>
            </div>
          </div>
        </div>

        <!-- Bloque Datos de la Cita -->
        <div style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd3); border-radius: 10px; padding: 12px 14px;">
          <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-vermilion, #c63c32); margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            DATOS DE LA CITA
          </div>
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Fecha y hora</span>
              <strong style="font-size: 0.88rem; color: var(--color-sumi, #1d1d1b);">${escapeHtml(fechaVisual)} · ${escapeHtml(horaStr)} hrs</strong>
            </div>
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Servicio</span>
              <span style="font-size: 0.84rem; color: var(--color-sumi, #1d1d1b); font-weight: 600;">${escapeHtml(servicioNom)}</span>
            </div>
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Profesional asignado</span>
              <span style="font-size: 0.84rem; color: var(--color-sumi, #1d1d1b);">${escapeHtml(profesionalNom)}</span>
            </div>
            <div>
              <span style="display: block; font-size: 0.7rem; color: var(--color-muted, #666666); text-transform: uppercase; font-weight: 700; line-height: 1.1;">Motivo</span>
              <span style="font-size: 0.84rem; color: var(--color-sumi, #1d1d1b);">${escapeHtml(motivoNom)}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Bloque Observaciones -->
      <div style="background: #ffffff; border: 1px solid var(--color-suna-light, #e8dfd3); border-radius: 10px; padding: 12px 14px;">
        <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-vermilion, #c63c32); margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          OBSERVACIONES
        </div>
        <div style="font-size: 0.84rem; color: var(--color-sumi, #1d1d1b); line-height: 1.4;">
          ${escapeHtml(obsTextoDisplay)}
        </div>
        ${
          obsInfo.tieneTecnico
            ? `
          <details style="margin-top:6px;font-size:0.75rem;color:var(--color-muted);cursor:pointer">
            <summary style="outline:none;font-weight:600">Ver registro de trazabilidad interna</summary>
            <ul style="margin:4px 0 0 16px;padding:0;font-family:monospace;font-size:0.72rem;line-height:1.4">
              ${obsInfo.historial.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
            </ul>
          </details>
        `
            : ""
        }
      </div>
    </div>
  `;

  let rightButtons = [];

  if (estadoStr !== "Cancelada" && estadoStr !== "Completada") {
    rightButtons.push(
      `<button type="button" class="admin-cita-detail-btn admin-cita-detail-btn-cancel" onclick="closeModal(); cancelAppointmentPrompt('${escapeHtml(citaId)}')">Cancelar cita</button>`,
    );
  }

  if (estadoStr === "Pendiente") {
    rightButtons.push(
      `<button type="button" class="admin-cita-detail-btn admin-cita-detail-btn-confirm" onclick="closeModal(); confirmAppointmentDirect('${escapeHtml(citaId)}')">Confirmar cita</button>`,
    );
  }

  if (
    estadoStr === "Confirmada" ||
    estadoStr === "Reprogramada" ||
    estadoStr === "En atención" ||
    estadoStr === "En atencion"
  ) {
    rightButtons.push(
      `<button type="button" class="admin-cita-detail-btn admin-cita-detail-btn-complete" onclick="closeModal(); completeAppointmentDirect('${escapeHtml(citaId)}')">Marcar completada</button>`,
    );
  }

  rightButtons.push(
    `<button type="button" class="admin-cita-detail-btn admin-cita-detail-btn-edit" onclick="closeModal(); openEditAppointmentModal('${escapeHtml(citaId)}')">Editar cita</button>`,
  );

  const footerHtml = `
    <div class="admin-cita-detail-footer">
      <div class="admin-cita-detail-footer-left">
        <button type="button" class="admin-cita-detail-btn admin-cita-detail-btn-close" onclick="closeModal()">Cerrar</button>
      </div>
      <div class="admin-cita-detail-footer-right">
        ${rightButtons.join("\n        ")}
      </div>
    </div>
  `;

  openModal("Detalle de Cita Médica", bodyHtml, footerHtml);
}

async function openEditAppointmentModal(id) {
  let c = (AdminUI.activeData.citas || []).find(
    (item) => String(item.id_cita || item.id) === String(id),
  );
  if (!c && AdminUI.activeData.proximas_citas) {
    c = AdminUI.activeData.proximas_citas.find(
      (item) => String(item.id_cita || item.id) === String(id),
    );
  }
  if (!c && AdminUI.activeData.citasHoyList) {
    c = AdminUI.activeData.citasHoyList.find(
      (item) => String(item.id_cita || item.id) === String(id),
    );
  }
  if (!c) {
    try {
      c = await ApiService.getAppointmentById(id);
    } catch (e) {
      console.warn("No se pudo obtener cita por ID directo:", e);
    }
  }
  if (!c) {
    showToast(
      "No fue posible cargar los datos de la cita seleccionada.",
      "error",
    );
    return;
  }

  let servicios = AdminUI.activeData.servicios || [];
  let profesionales = AdminUI.activeData.profesionales || [];

  if (servicios.length === 0 || profesionales.length === 0) {
    try {
      const [rawServ, rawProfs] = await Promise.all([
        servicios.length === 0
          ? ApiService.getServices()
          : Promise.resolve(servicios),
        profesionales.length === 0
          ? ApiService.getProfessionals()
          : Promise.resolve(profesionales),
      ]);
      servicios = ensureArray(rawServ);
      profesionales = ensureArray(rawProfs);
      AdminUI.activeData.servicios = servicios;
      AdminUI.activeData.profesionales = profesionales;
    } catch (err) {
      console.error(
        "Error al precargar servicios o profesionales para el modal:",
        err,
      );
    }
  }

  const citaId = c.id_cita || c.id;
  const fechaVal = c.fecha_cita || c.fecha || "";
  const horaVal = c.hora || String(c.hora_cita || "").slice(0, 5) || "";

  const bodyHtml = `
        <form id="form-edit-appt" onsubmit="handleSaveEditAppointment(event, '${escapeHtml(citaId)}')">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-appt-fecha">Fecha</label>
                    <input type="date" id="edit-appt-fecha" class="admin-form-control" value="${escapeHtml(fechaVal)}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-appt-hora">Hora</label>
                    <input type="time" id="edit-appt-hora" class="admin-form-control" value="${escapeHtml(horaVal)}" required>
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-appt-servicio">Servicio</label>
                    <select id="edit-appt-servicio" class="admin-form-control" required>
                        ${servicios
                          .map((s) => {
                            const sId = s.id_servicio || s.id;
                            const sNombre =
                              s.nombre_servicio ||
                              s.nombre ||
                              `Servicio #${sId}`;
                            const isSelected =
                              String(sId) === String(c.id_servicio) ||
                              (c.nombre_servicio &&
                                sNombre.toLowerCase() ===
                                  c.nombre_servicio.toLowerCase());
                            return `<option value="${escapeHtml(sId)}" ${isSelected ? "selected" : ""}>${escapeHtml(sNombre)}</option>`;
                          })
                          .join("")}
                    </select>
                </div>
                <div class="admin-form-group">
                    <label for="edit-appt-prof">Profesional</label>
                    <select id="edit-appt-prof" class="admin-form-control" required>
                        ${profesionales
                          .map((p) => {
                            const pId = p.id_profesional || p.id;
                            const pNom =
                              `${p.nombre || ""} ${p.apellido || ""}`.trim() ||
                              p.nombre_completo ||
                              p.email ||
                              `Prof #${pId}`;
                            const isSelected =
                              String(pId) === String(c.id_profesional) ||
                              (c.nombre_profesional &&
                                pNom.toLowerCase() ===
                                  c.nombre_profesional.toLowerCase());
                            return `<option value="${escapeHtml(pId)}" ${isSelected ? "selected" : ""}>${escapeHtml(pNom)}</option>`;
                          })
                          .join("")}
                    </select>
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-appt-motivo">Motivo <span style="color:var(--brand-red)">*</span></label>
                    <textarea id="edit-appt-motivo" class="admin-form-control" required placeholder="Ej: Control de vacunas...">${escapeHtml(c.motivo || "")}</textarea>
                </div>
                <div class="admin-form-group">
                    <label for="edit-appt-estado">Estado</label>
                    <select id="edit-appt-estado" class="admin-form-control" required>
                        <option value="Pendiente" ${c.estado === "Pendiente" ? "selected" : ""}>Pendiente</option>
                        <option value="Confirmada" ${c.estado === "Confirmada" ? "selected" : ""}>Confirmada</option>
                        <option value="En atención" ${c.estado === "En atención" || c.estado === "En atencion" || !c.estado || c.estado === "" ? "selected" : ""}>En atención</option>
                        <option value="Reprogramada" ${c.estado === "Reprogramada" ? "selected" : ""}>Reprogramada</option>
                        <option value="Completada" ${c.estado === "Completada" ? "selected" : ""}>Completada</option>
                        <option value="Cancelada" ${c.estado === "Cancelada" ? "selected" : ""}>Cancelada</option>
                    </select>
                </div>
            </div>

            <div class="admin-form-group">
                <label for="edit-appt-obs">Observaciones</label>
                <textarea id="edit-appt-obs" class="admin-form-control" rows="3">${escapeHtml(c.observaciones || "")}</textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-edit-appt" class="admin-btn admin-btn-primary">Guardar cambios</button>
    `;

  openModal(`Editar Cita #${citaId}`, bodyHtml, footerHtml);
  if (typeof initPetLandDatePicker === "function") {
    setTimeout(() => initPetLandDatePicker("edit-appt-fecha"), 50);
  }
}

async function handleSaveEditAppointment(e, id_cita) {
  e.preventDefault();
  const motivoInput = document.getElementById("edit-appt-motivo");
  const motivo = (motivoInput ? motivoInput.value : "").trim();

  if (!motivo) {
    showToast("Debes ingresar el motivo de la consulta.", "error");
    if (motivoInput) motivoInput.focus();
    return;
  }

  const payload = {
    fecha_cita: document.getElementById("edit-appt-fecha").value,
    hora_cita: document.getElementById("edit-appt-hora").value,
    id_servicio: parseInt(
      document.getElementById("edit-appt-servicio").value,
      10,
    ),
    id_profesional: parseInt(
      document.getElementById("edit-appt-prof").value,
      10,
    ),
    motivo: motivo,
    estado: document.getElementById("edit-appt-estado").value,
    observaciones: document.getElementById("edit-appt-obs").value.trim(),
  };

  try {
    await ApiService.updateAppointment(id_cita, payload);
    closeModal();
    showToast(`Cita #${id_cita} actualizada con exito`, "success");
    await updateSidebarCitasCount();
    await cargarCitas();
    if (AdminUI.currentModule === "dashboard") await cargarDashboard();
  } catch (err) {
    showToast("No fue posible actualizar la cita en el servidor.", "error");
  }
}

async function confirmAppointmentDirect(id_cita) {
  try {
    await ApiService.updateAppointment(id_cita, { estado: "Confirmada" });
    showToast(`Cita #${id_cita} confirmada exitosamente`, "success");
    await updateSidebarCitasCount();
    if (AdminUI.currentModule === "dashboard") cargarDashboard();
    else cargarCitas();
  } catch (err) {
    showToast("No fue posible confirmar la cita en el servidor.", "error");
  }
}

function cancelAppointmentPrompt(id_cita) {
  const bodyHtml = `
        <p>¿Está seguro de que desea cancelar la cita <strong>#${escapeHtml(id_cita)}</strong>?</p>
        <div class="admin-form-group" style="margin-top:12px">
            <label for="cancel-appt-motivo" style="font-size:12px;font-weight:600;color:var(--color-sumi)">Motivo de cancelación (opcional)</label>
            <textarea id="cancel-appt-motivo" class="admin-form-control" rows="2" placeholder="Ej: Cliente solicitó cancelar la hora..."></textarea>
        </div>
        <p style="font-size:12px;color:var(--admin-text-muted);margin-top:6px">Esta acción actualizará el estado de la cita en pet_land a Cancelada.</p>
    `;
  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Volver</button>
        <button type="button" class="admin-btn admin-btn-danger" onclick="confirmCancelAppointment('${escapeHtml(id_cita)}')">Sí, cancelar cita</button>
    `;
  openModal("Cancelar Cita", bodyHtml, footerHtml);
}

async function confirmCancelAppointment(id_cita) {
  const motivoEl = document.getElementById("cancel-appt-motivo");
  const motivoCancelacion = motivoEl ? motivoEl.value.trim() : "";
  try {
    await ApiService.cancelAppointment(id_cita, motivoCancelacion);
    closeModal();
    showToast(`Cita #${id_cita} cancelada exitosamente`, "info");
    await updateSidebarCitasCount();
    if (AdminUI.currentModule === "dashboard") cargarDashboard();
    else cargarCitas();
  } catch (err) {
    showToast("No fue posible cancelar la cita en el servidor.", "error");
  }
}

function handleNewApptClientChange(clientId) {
  const petSelect = document.getElementById("new-appt-mascota");
  if (!petSelect) return;
  const mascotas = AdminUI.activeData.mascotas || [];
  const filteredPets = clientId
    ? mascotas.filter((m) => String(m.id_cliente) === String(clientId))
    : mascotas;

  petSelect.innerHTML = `
        <option value="">Seleccione una mascota...</option>
        ${filteredPets
          .map((m) => {
            const petId = m.id_mascota || m.id;
            return `<option value="${escapeHtml(petId)}">${escapeHtml(m.nombre)} (${escapeHtml(m.especie || "Canino")})</option>`;
          })
          .join("")}
    `;
}

async function openNewAppointmentModal() {
  let profesionales = AdminUI.activeData.profesionales || [];
  let servicios = AdminUI.activeData.servicios || [];
  let clientes = AdminUI.activeData.clientes || [];
  let mascotas = AdminUI.activeData.mascotas || [];

  if (
    servicios.length === 0 ||
    profesionales.length === 0 ||
    clientes.length === 0 ||
    mascotas.length === 0
  ) {
    try {
      const [rawServ, rawProfs, rawClientes, rawMascotas] = await Promise.all([
        servicios.length === 0
          ? ApiService.getServices()
          : Promise.resolve(servicios),
        profesionales.length === 0
          ? ApiService.getProfessionals()
          : Promise.resolve(profesionales),
        clientes.length === 0
          ? ApiService.getClients()
          : Promise.resolve(clientes),
        mascotas.length === 0
          ? ApiService.getPets()
          : Promise.resolve(mascotas),
      ]);
      servicios = ensureArray(rawServ);
      profesionales = ensureArray(rawProfs);
      clientes = ensureArray(rawClientes);
      mascotas = ensureArray(rawMascotas);

      AdminUI.activeData.servicios = servicios;
      AdminUI.activeData.profesionales = profesionales;
      AdminUI.activeData.clientes = clientes;
      AdminUI.activeData.mascotas = mascotas;
    } catch (err) {
      console.error("Error precargando catalogos para Agendar Cita:", err);
    }
  }

  const kickerEl = document.querySelector(".admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "NUEVA RESERVA ／ PET LAND";

  const bodyHtml = `
        <form id="form-new-appt" class="admin-appointment-form-grid" onsubmit="handleSaveNewAppointment(event)">
            <!-- FILA 1: CLIENTE | MASCOTA -->
            <div class="admin-form-group">
                <label for="new-appt-cliente">Cliente / Tutor <span style="color:var(--color-vermilion)">*</span></label>
                <select id="new-appt-cliente" class="admin-form-control" onchange="handleNewApptClientChange(this.value)" required>
                    <option value="">Seleccione un cliente...</option>
                    ${clientes
                      .map((cl) => {
                        const clId = cl.id_cliente || cl.id;
                        const clNom =
                          `${cl.nombre || ""} ${cl.apellido || ""}`.trim() ||
                          cl.email ||
                          `Cliente #${clId}`;
                        return `<option value="${escapeHtml(clId)}">${escapeHtml(clNom)} (RUT: ${escapeHtml(cl.rut || "--")})</option>`;
                      })
                      .join("")}
                </select>
            </div>
            <div class="admin-form-group">
                <label for="new-appt-mascota">Mascota / Paciente <span style="color:var(--color-vermilion)">*</span></label>
                <select id="new-appt-mascota" class="admin-form-control" required>
                    <option value="">Seleccione una mascota...</option>
                    ${mascotas
                      .map((m) => {
                        const mId = m.id_mascota || m.id;
                        return `<option value="${escapeHtml(mId)}">${escapeHtml(m.nombre)} (${escapeHtml(m.especie || "Canino")})</option>`;
                      })
                      .join("")}
                </select>
            </div>

            <!-- FILA 2: FECHA | HORA -->
            <div class="admin-form-group">
                <label for="new-appt-fecha">Fecha de Atención <span style="color:var(--color-vermilion)">*</span></label>
                <input type="date" id="new-appt-fecha" class="admin-form-control" required>
            </div>
            <div class="admin-form-group">
                <label for="new-appt-hora">Hora de Atención <span style="color:var(--color-vermilion)">*</span></label>
                <input type="time" id="new-appt-hora" class="admin-form-control" required>
            </div>

            <!-- FILA 3: SERVICIO | PROFESIONAL -->
            <div class="admin-form-group">
                <label for="new-appt-servicio">Servicio Veterinario <span style="color:var(--color-vermilion)">*</span></label>
                <select id="new-appt-servicio" class="admin-form-control" required>
                    <option value="">Seleccione servicio...</option>
                    ${servicios
                      .filter((s) => {
                        const est = String(s.estado || "").toLowerCase();
                        return est !== "inactivo";
                      })
                      .map((s) => {
                        const sId = s.id_servicio || s.id;
                        const sNombre =
                          s.nombre_servicio || s.nombre || `Servicio #${sId}`;
                        return `<option value="${escapeHtml(sId)}">${escapeHtml(sNombre)}</option>`;
                      })
                      .join("")}
                </select>
            </div>
            <div class="admin-form-group">
                <label for="new-appt-prof">Médico Veterinario <span style="color:var(--color-vermilion)">*</span></label>
                <select id="new-appt-prof" class="admin-form-control" required>
                    <option value="">Seleccione profesional...</option>
                    ${profesionales
                      .filter((p) => {
                        const est = String(p.estado || "").toLowerCase();
                        return est !== "inactivo" && est !== "bloqueado";
                      })
                      .map((p) => {
                        const pId = p.id_profesional || p.id;
                        const pNom =
                          `${p.nombre || ""} ${p.apellido || ""}`.trim() ||
                          p.nombre_completo ||
                          p.email ||
                          `Prof #${pId}`;
                        const esp = p.especialidad
                          ? ` (${p.especialidad})`
                          : "";
                        return `<option value="${escapeHtml(pId)}">${escapeHtml(pNom)}${escapeHtml(esp)}</option>`;
                      })
                      .join("")}
                </select>
            </div>

            <!-- FILA 4: MOTIVO DE LA ATENCIÓN * -->
            <div class="admin-form-group full-width">
                <label for="new-appt-motivo">Motivo de la Atención <span style="color:var(--color-vermilion)">*</span></label>
                <input type="text" id="new-appt-motivo" class="admin-form-control" placeholder="Ej: Control de vacunas, chequeo preventivo o evaluación médica" required>
            </div>

            <!-- FILA 5: OBSERVACIONES PRELIMINARES -->
            <div class="admin-form-group full-width">
                <label for="new-appt-obs">Observaciones Preliminares (Opcional)</label>
                <textarea id="new-appt-obs" class="admin-form-control" rows="3" placeholder="Indicaciones para recepción o equipo veterinario..."></textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <div class="admin-modal-footer-actions">
            <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
            <button type="submit" form="form-new-appt" class="admin-btn admin-btn-primary">Agendar Cita</button>
        </div>
    `;

  openModal("Agendar Nueva Cita Médica", bodyHtml, footerHtml, true);
  if (typeof initPetLandDatePicker === "function") {
    setTimeout(() => initPetLandDatePicker("new-appt-fecha"), 50);
  }
}

async function handleSaveNewAppointment(e) {
  e.preventDefault();
  const id_cliente = parseInt(
    document.getElementById("new-appt-cliente").value,
    10,
  );
  const id_mascota = parseInt(
    document.getElementById("new-appt-mascota").value,
    10,
  );
  const id_servicio = parseInt(
    document.getElementById("new-appt-servicio").value,
    10,
  );
  const id_profesional = parseInt(
    document.getElementById("new-appt-prof").value,
    10,
  );
  const fecha = document.getElementById("new-appt-fecha").value;
  const hora = document.getElementById("new-appt-hora").value;
  const motivoInput = document.getElementById("new-appt-motivo");
  const motivo = (motivoInput ? motivoInput.value : "").trim();
  const observaciones = document.getElementById("new-appt-obs").value.trim();

  if (!motivo) {
    showToast("Debes ingresar el motivo de la consulta.", "error");
    if (motivoInput) motivoInput.focus();
    return;
  }

  if (
    !id_cliente ||
    !id_mascota ||
    !id_servicio ||
    !id_profesional ||
    !fecha ||
    !hora
  ) {
    showToast(
      "Por favor completa todos los campos requeridos para la cita.",
      "error",
    );
    return;
  }

  const payload = {
    id_cliente: id_cliente,
    id_mascota: id_mascota,
    id_servicio: id_servicio,
    id_profesional: id_profesional,
    fecha_cita: fecha,
    fecha: fecha,
    hora_cita: hora,
    hora: hora,
    motivo: motivo,
    estado: "Pendiente",
    observaciones: observaciones,
  };

  try {
    await ApiService.createAppointment(payload);
    closeModal();
    showToast("Cita medica programada exitosamente", "success");
    await updateSidebarCitasCount();
    if (AdminUI.currentModule === "dashboard") {
      await cargarDashboard();
    } else if (AdminUI.currentModule === "citas") {
      await cargarCitas();
    }
  } catch (err) {
    showToast("No fue posible crear la cita en el servidor.", "error");
  }
}

function exportAppointmentsCsv() {
  const citas = AdminUI.activeData.citas || [];
  if (citas.length === 0) {
    showToast("No hay citas para exportar.", "info");
    return;
  }

  const headers = [
    "id_cita",
    "fecha",
    "hora",
    "id_cliente",
    "id_mascota",
    "id_servicio",
    "id_profesional",
    "motivo",
    "estado",
  ];
  const rows = citas.map((c) => [
    c.id_cita || c.id || "",
    c.fecha_cita || c.fecha || "",
    c.hora || String(c.hora_cita || "").slice(0, 5) || "",
    c.id_cliente || "",
    c.id_mascota || "",
    c.id_servicio || "",
    c.id_profesional || "",
    `"${escapeHtml(c.motivo || "")}"`,
    c.estado || "",
  ]);

  const csvContent =
    "data:text/csv;charset=utf-8," +
    [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute(
    "download",
    `citas_petland_${new Date().toISOString().slice(0, 10)}.csv`,
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast("Archivo CSV generado y descargado", "success");
}

// ── Modales de Clientes (tabla: clientes) ───────────────────────────────────
function openClientProfileModal(id) {
  const c = AdminUI.activeData.clientes.find(
    (item) => String(item.id_cliente || item.id) === String(id),
  );
  if (!c) return;

  const nombreCompleto =
    `${c.nombre || ""} ${c.apellido || ""}`.trim() || "Cliente";

  // Formatear dirección estructurada o histórica
  let dirLinea1 = "";
  if (c.calle || c.numero) {
    dirLinea1 = `${c.calle || ""} ${c.numero || ""}`.trim();
    if (c.depto_block) {
      dirLinea1 += (dirLinea1 ? ", " : "") + c.depto_block;
    }
  } else {
    dirLinea1 = c.direccion || "Sin dirección registrada";
  }

  let dirLinea2 = "";
  if (c.comuna) {
    dirLinea2 = c.comuna + (c.region ? ` · ${c.region}` : "");
  } else if (c.region) {
    dirLinea2 = c.region;
  }

  const fechaRegCompleta = formatFechaHora(
    c.fecha_registro || c.fecha_creacion || c.fechaRegistro || c.created_at,
  );

  const bodyHtml = `
        <div class="client-profile-container">
            <!-- SECCIÓN 1: DATOS DEL TUTOR -->
            <div class="client-profile-card">
                <div class="client-profile-section-label">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                    Datos del Tutor
                </div>
                <div class="client-profile-grid">
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Nombre del Tutor</span>
                        <span class="admin-detail-value"><strong>${escapeHtml(nombreCompleto)}</strong></span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">RUT</span>
                        <span class="admin-detail-value"><span style="white-space:nowrap">${escapeHtml(c.rut || "--")}</span></span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Teléfono</span>
                        <span class="admin-detail-value"><span style="white-space:nowrap">${escapeHtml(c.telefono || "--")}</span></span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Correo Electrónico</span>
                        <span class="admin-detail-value" title="${escapeHtml(c.email || c.correo || "")}">${escapeHtml(c.email || c.correo || "--")}</span>
                    </div>
                </div>
            </div>

            <!-- SECCIÓN 2: DIRECCIÓN PARTICULAR -->
            <div class="client-profile-card">
                <div class="client-profile-section-label">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                    Dirección Particular
                </div>
                <div class="client-profile-address-box">
                    <div class="client-profile-address-main">${escapeHtml(dirLinea1)}</div>
                    ${
                      dirLinea2
                        ? `<div class="client-profile-address-sub">${escapeHtml(dirLinea2)}</div>`
                        : ""
                    }
                </div>
            </div>

            <!-- SECCIÓN 3: INFORMACIÓN DE REGISTRO Y CUENTA -->
            <div class="client-profile-card" style="margin-bottom:0">
                <div class="client-profile-section-label">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                    Registro y Cuenta
                </div>
                <div class="client-profile-grid">
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Fecha de Registro</span>
                        <span class="admin-detail-value">${escapeHtml(fechaRegCompleta || "--")}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Estado de Cuenta</span>
                        <span class="admin-detail-value">
                            ${(() => {
                              const est = String(c.estado || "activo")
                                .toLowerCase()
                                .trim();
                              if (est === "inactivo")
                                return '<span class="badge-status cancelada">Inactivo</span>';
                              if (est === "bloqueado")
                                return '<span class="badge-status pendiente">Bloqueado</span>';
                              return '<span class="badge-status confirmada">Activo</span>';
                            })()}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
        <button type="button" class="admin-btn admin-btn-primary" onclick="closeModal(); openEditClientModal('${escapeHtml(c.id_cliente || c.id)}')">Editar cliente</button>
    `;

  openModal(`Perfil de Cliente — ${nombreCompleto}`, bodyHtml, footerHtml);
}

async function openClientPetsModal(id) {
  let c = (AdminUI.activeData.clientes || []).find(
    (item) => String(item.id_cliente || item.id) === String(id),
  );
  const clientId = c ? c.id_cliente || c.id : id;
  const nombreCompleto = c
    ? `${c.nombre || ""} ${c.apellido || ""}`.trim() || "Cliente"
    : `Cliente #${clientId}`;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
        <button type="button" class="admin-btn admin-btn-primary" onclick="closeModal(); openNewPetModal('${escapeHtml(clientId)}')">+ Registrar mascota</button>
    `;

  const initialBodyHtml = `
        <div id="client-pets-modal-container" style="display:flex;flex-direction:column;gap:12px;min-height:140px">
            <p style="margin-bottom:0">Mascotas asociadas a <strong>${escapeHtml(nombreCompleto)}</strong>:</p>
            <div class="admin-state-container loading" style="padding:28px 16px;text-align:center">
                <div class="admin-notif-spinner" style="width:28px;height:28px;border-width:3px;margin:0 auto 10px"></div>
                <p style="color:var(--admin-text-muted);font-size:13px;margin:0">Cargando mascotas...</p>
            </div>
        </div>
    `;

  openModal(`Mascotas de ${nombreCompleto}`, initialBodyHtml, footerHtml);

  try {
    const rawMascotas = await ApiService.getPets({ id_cliente: clientId });
    const mascotas = ensureArray(rawMascotas);

    // Sincronizar en caché local para que "Ver Ficha" funcione de inmediato
    if (!AdminUI.activeData.mascotas) {
      AdminUI.activeData.mascotas = [];
    }
    mascotas.forEach((pet) => {
      const pId = pet.id_mascota || pet.id;
      const exists = AdminUI.activeData.mascotas.some(
        (item) => String(item.id_mascota || item.id) === String(pId),
      );
      if (!exists) {
        AdminUI.activeData.mascotas.push(pet);
      }
    });

    const containerEl = document.getElementById("client-pets-modal-container");
    if (!containerEl) return;

    if (mascotas.length === 0) {
      containerEl.innerHTML = `
            <p style="margin-bottom:0">Mascotas asociadas a <strong>${escapeHtml(nombreCompleto)}</strong>:</p>
            <div class="admin-state-container empty" style="padding:24px 16px;text-align:center">
                <p style="margin:0;color:var(--admin-text-muted)">No se encontraron mascotas registradas para este cliente.</p>
            </div>
        `;
    } else {
      containerEl.innerHTML = `
            <p style="margin-bottom:0;color:var(--color-muted);font-size:0.9rem">Mascotas asociadas a <strong>${escapeHtml(nombreCompleto)}</strong>:</p>
            <div class="client-pets-list">
                ${mascotas
                  .map((m) => {
                    const mId = m.id_mascota || m.id;
                    const esp = m.especie || "Canino";
                    const icon = getPetIcon(esp);
                    const avatarHtml = getPetAvatarHtml(m, 64);
                    const nacStr = m.fecha_nacimiento
                      ? `Nac: ${formatFechaVisual(m.fecha_nacimiento)}`
                      : "";
                    const pesoStr = m.peso_kg
                      ? `${Number(m.peso_kg).toFixed(1)} kg`
                      : "";
                    const sexoStr = m.sexo ? `${escapeHtml(m.sexo)}` : "";

                    const estadoRaw = String(
                      m.estado || "activo",
                    ).toLowerCase();
                    const isActivo = estadoRaw === "activo";
                    const estadoLabel = isActivo
                      ? "Activo"
                      : m.estado || "Activo";
                    const estadoHtml = `
                      <span class="client-pet-status ${isActivo ? "activo" : "inactivo"}">
                          <span class="client-pet-status-dot"></span>
                          ${escapeHtml(estadoLabel)}
                      </span>
                    `;

                    return `
                    <div class="client-pet-card">
                        <div class="client-pet-card-main">
                            <div class="client-pet-avatar">
                                ${avatarHtml}
                            </div>
                            <div class="client-pet-info">
                                <div class="client-pet-name-row">
                                    <strong class="client-pet-name">${escapeHtml(m.nombre)}</strong>
                                    ${estadoHtml}
                                </div>
                                <div class="client-pet-meta">
                                    <span class="client-pet-meta-item">${icon} ${escapeHtml(esp)}</span>
                                    <span class="client-pet-meta-sep">·</span>
                                    <span class="client-pet-meta-item">${escapeHtml(m.raza || "Mestizo")}</span>
                                    ${sexoStr ? `<span class="client-pet-meta-sep">·</span><span class="client-pet-meta-item">${sexoStr}</span>` : ""}
                                    ${nacStr ? `<span class="client-pet-meta-sep">·</span><span class="client-pet-meta-item">${nacStr}</span>` : ""}
                                    ${pesoStr ? `<span class="client-pet-meta-sep">·</span><span class="client-pet-meta-item">${pesoStr}</span>` : ""}
                                </div>
                            </div>
                        </div>
                        <div class="client-pet-action">
                            <button class="client-pet-btn-ficha" onclick="closeModal(); openPetClinicalRecord('${escapeHtml(mId)}')">
                                Ver Ficha
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
                            </button>
                        </div>
                    </div>
                `;
                  })
                  .join("")}
            </div>
        `;
    }
  } catch (err) {
    console.error("Error al cargar mascotas del cliente:", err);
    const containerEl = document.getElementById("client-pets-modal-container");
    if (containerEl) {
      containerEl.innerHTML = `
            <p style="margin-bottom:0">Mascotas asociadas a <strong>${escapeHtml(nombreCompleto)}</strong>:</p>
            <div class="admin-state-container error" style="padding:24px 16px;text-align:center">
                <p style="color:var(--color-vermilion);font-weight:600;margin:0 0 10px">No fue posible cargar las mascotas. Intenta nuevamente.</p>
                <button class="admin-btn admin-btn-outline admin-btn-sm" onclick="openClientPetsModal('${escapeHtml(clientId)}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                    Reintentar
                </button>
            </div>
        `;
    }
  }
}

function openEditClientModal(id) {
  const c = AdminUI.activeData.clientes.find(
    (item) => String(item.id_cliente || item.id) === String(id),
  );
  if (!c) return;

  const clientId = c.id_cliente || c.id;

  // Determinar región y comuna inicial de forma inteligente
  const initialRegion =
    c.region ||
    (window.ChileGeo ? ChileGeo.findRegionByComuna(c.comuna) : null) ||
    "Región Metropolitana de Santiago";
  const initialComuna = c.comuna || "Puente Alto";

  const hasLegacyDirOnly =
    (!c.calle || c.calle === "") &&
    (!c.numero || c.numero === "") &&
    Boolean(c.direccion && c.direccion.trim() !== "");

  const bodyHtml = `
        <form id="form-edit-cl" onsubmit="handleSaveEditClient(event, '${escapeHtml(clientId)}')">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-cl-nombre">Nombre <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="edit-cl-nombre" class="admin-form-control" value="${escapeHtml(c.nombre || "")}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-cl-apellido">Apellido <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="edit-cl-apellido" class="admin-form-control" value="${escapeHtml(c.apellido || "")}" required>
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-cl-rut">RUT <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="edit-cl-rut" class="admin-form-control" value="${escapeHtml(c.rut || "")}" placeholder="12.345.678-9" onblur="handleRutInputBlur(this)" oninput="this.style.borderColor=''" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-cl-tel">Teléfono</label>
                    <input type="tel" id="edit-cl-tel" class="admin-form-control" value="${escapeHtml(c.telefono || "")}">
                </div>
            </div>

            <div class="admin-form-group">
                <label for="edit-cl-email">Correo Electrónico <span style="color:var(--brand-red)">*</span></label>
                <input type="email" id="edit-cl-email" class="admin-form-control" value="${escapeHtml(c.email || c.correo || "")}" required>
            </div>

            <div style="margin-top:16px;margin-bottom:12px;padding-top:12px;border-top:1px solid var(--admin-border-subtle)">
                <div style="font-size:0.8rem;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:var(--brand-navy);margin-bottom:12px;display:flex;align-items:center;gap:6px">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                    Dirección Particular
                </div>

                ${
                  hasLegacyDirOnly
                    ? `
                <div style="margin-bottom:12px;padding:8px 12px;background:rgba(217,119,6,0.08);border:1px solid rgba(217,119,6,0.25);border-radius:6px;font-size:12px;color:var(--brand-amber,#b45309)">
                    <strong>Dirección histórica registrada:</strong> ${escapeHtml(c.direccion)}
                </div>
                `
                    : ""
                }

                <div class="admin-form-row">
                    <div class="admin-form-group">
                        <label for="edit-cl-region">Región <span style="color:var(--brand-red)">*</span></label>
                        <select id="edit-cl-region" class="admin-form-control" required>
                            <option value="">Cargando regiones...</option>
                        </select>
                    </div>
                    <div class="admin-form-group">
                        <label for="edit-cl-comuna">Comuna <span style="color:var(--brand-red)">*</span></label>
                        <select id="edit-cl-comuna" class="admin-form-control" required>
                            <option value="">Seleccione región primero...</option>
                        </select>
                    </div>
                </div>

                <div class="admin-form-row-street">
                    <div class="admin-form-group">
                        <label for="edit-cl-calle">Calle <span style="color:var(--brand-red)">*</span></label>
                        <input type="text" id="edit-cl-calle" class="admin-form-control" placeholder="Ej. Av. Concha y Toro" value="${escapeHtml(c.calle || "")}" required>
                    </div>
                    <div class="admin-form-group">
                        <label for="edit-cl-numero">Número <span style="color:var(--brand-red)">*</span></label>
                        <input type="text" id="edit-cl-numero" class="admin-form-control" placeholder="Ej. 1450" value="${escapeHtml(c.numero || "")}" required>
                    </div>
                </div>

                <div class="admin-form-group" style="margin-bottom:0">
                    <label for="edit-cl-depto">Departamento / Casa / Block <span style="font-weight:400;color:var(--admin-text-muted)">(Opcional)</span></label>
                    <input type="text" id="edit-cl-depto" class="admin-form-control" placeholder="Ej. Dpto 302, Block B, Casa 4" value="${escapeHtml(c.depto_block || "")}">
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-edit-cl" class="admin-btn admin-btn-primary">Guardar cambios</button>
    `;

  openModal(
    `Editar Cliente #${clientId} — ${escapeHtml(c.nombre || "")} ${escapeHtml(c.apellido || "")}`.trim(),
    bodyHtml,
    footerHtml,
  );

  setTimeout(() => {
    const regionEl = document.getElementById("edit-cl-region");
    const comunaEl = document.getElementById("edit-cl-comuna");
    if (window.ChileGeo && regionEl && comunaEl) {
      ChileGeo.setupCascadingSelects(
        regionEl,
        comunaEl,
        initialRegion,
        initialComuna,
      );
    }
  }, 10);
}

async function handleSaveEditClient(e, id_cliente) {
  e.preventDefault();
  const rutInput = document.getElementById("edit-cl-rut");
  const rutVal = rutInput ? rutInput.value.trim() : "";

  if (!rutVal || !validarRutChilenoFront(rutVal)) {
    if (rutInput) {
      rutInput.style.borderColor = "var(--color-vermilion, #c63c32)";
      rutInput.focus();
    }
    showToast(
      "El RUT ingresado no es válido. Debe tener un formato correcto (ej: 12.345.678-9).",
      "error",
    );
    return;
  }

  const formattedRut = formatearRutChilenoFront(rutVal);
  if (rutInput) {
    rutInput.value = formattedRut;
    rutInput.style.borderColor = "";
  }

  const regionEl = document.getElementById("edit-cl-region");
  const comunaEl = document.getElementById("edit-cl-comuna");
  const calleEl = document.getElementById("edit-cl-calle");
  const numeroEl = document.getElementById("edit-cl-numero");
  const deptoEl = document.getElementById("edit-cl-depto");

  const payload = {
    nombre: document.getElementById("edit-cl-nombre").value.trim(),
    apellido: document.getElementById("edit-cl-apellido").value.trim(),
    rut: formattedRut,
    telefono: document.getElementById("edit-cl-tel").value.trim(),
    email: document.getElementById("edit-cl-email").value.trim(),
    region: regionEl ? regionEl.value.trim() : "",
    comuna: comunaEl ? comunaEl.value.trim() : "",
    calle: calleEl ? calleEl.value.trim() : "",
    numero: numeroEl ? numeroEl.value.trim() : "",
    depto_block: deptoEl ? deptoEl.value.trim() : "",
  };

  try {
    await ApiService.updateClient(id_cliente, payload);
    closeModal();
    showToast("Cliente actualizado con éxito", "success");
    await cargarClientes();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible actualizar el cliente en el servidor.";
    showToast(errorMsg, "error");
  }
}

async function openNewClientModal() {
  let usuarios = AdminUI.activeData.usuarios;
  if (!usuarios || usuarios.length === 0) {
    try {
      const rawU = await ApiService.getUsers();
      usuarios = ensureArray(rawU);
      AdminUI.activeData.usuarios = usuarios;
    } catch (e) {
      usuarios = [];
    }
  }

  let clientes = AdminUI.activeData.clientes;
  if (!clientes || clientes.length === 0) {
    try {
      const rawC = await ApiService.getClients();
      clientes = ensureArray(rawC);
      AdminUI.activeData.clientes = clientes;
    } catch (e) {
      clientes = [];
    }
  }

  const assignedUserIds = new Set(
    (clientes || []).map((c) => Number(c.id_usuario)),
  );
  const availableClientUsers = (usuarios || []).filter((u) => {
    const isClientRole =
      Number(u.id_rol) === 4 ||
      String(u.rol || u.nombre_rol || "")
        .toLowerCase()
        .trim() === "cliente";
    const notAssigned = !assignedUserIds.has(Number(u.id_usuario || u.id));
    return isClientRole && notAssigned;
  });

  let userOptionsHtml = "";
  if (availableClientUsers.length > 0) {
    userOptionsHtml = availableClientUsers
      .map((u) => {
        const uId = u.id_usuario || u.id;
        const nombreCompleto =
          `${u.nombre || ""} ${u.apellido || ""}`.trim() || `Usuario #${uId}`;
        const rutStr = u.rut ? ` — RUT: ${escapeHtml(u.rut)}` : "";
        return `<option value="${escapeHtml(uId)}">${escapeHtml(nombreCompleto)} (${escapeHtml(u.email || u.correo || "")})${rutStr}</option>`;
      })
      .join("");
  }

  const bodyHtml = `
        <form id="form-new-cl" onsubmit="handleSaveNewClient(event)">
            <div class="admin-form-group">
                <label for="new-cl-usuario">Usuario con rol Cliente <span style="color:var(--brand-red)">*</span></label>
                ${
                  availableClientUsers.length > 0
                    ? `
                <select id="new-cl-usuario" class="admin-form-control" required>
                    <option value="">Seleccione usuario cliente...</option>
                    ${userOptionsHtml}
                </select>
                `
                    : `
                <div style="padding:12px;background:var(--brand-amber-light,#fef3c7);color:var(--brand-amber,#d97706);border-radius:8px;font-size:13px;border:1px solid rgba(217,119,6,0.2)">
                    No hay usuarios con rol Cliente disponibles para asignar.
                </div>
                `
                }
            </div>

            <div class="admin-form-group">
                <label for="new-cl-rut">RUT (opcional / actualizar)</label>
                <input type="text" id="new-cl-rut" class="admin-form-control" placeholder="18.992.331-4" onblur="handleRutInputBlur(this)" oninput="this.style.borderColor=''" ${availableClientUsers.length === 0 ? "disabled" : ""}>
            </div>

            <div style="margin-top:16px;margin-bottom:12px;padding-top:12px;border-top:1px solid var(--admin-border-subtle)">
                <div style="font-size:0.8rem;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:var(--brand-navy);margin-bottom:12px;display:flex;align-items:center;gap:6px">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                    Dirección Particular
                </div>

                <div class="admin-form-row">
                    <div class="admin-form-group">
                        <label for="new-cl-region">Región <span style="color:var(--brand-red)">*</span></label>
                        <select id="new-cl-region" class="admin-form-control" ${availableClientUsers.length === 0 ? "disabled" : ""} required>
                            <option value="">Cargando regiones...</option>
                        </select>
                    </div>
                    <div class="admin-form-group">
                        <label for="new-cl-comuna">Comuna <span style="color:var(--brand-red)">*</span></label>
                        <select id="new-cl-comuna" class="admin-form-control" ${availableClientUsers.length === 0 ? "disabled" : ""} required>
                            <option value="">Seleccione región primero...</option>
                        </select>
                    </div>
                </div>

                <div class="admin-form-row-street">
                    <div class="admin-form-group">
                        <label for="new-cl-calle">Calle <span style="color:var(--brand-red)">*</span></label>
                        <input type="text" id="new-cl-calle" class="admin-form-control" placeholder="Ej. Av. Concha y Toro" ${availableClientUsers.length === 0 ? "disabled" : ""} required>
                    </div>
                    <div class="admin-form-group">
                        <label for="new-cl-numero">Número <span style="color:var(--brand-red)">*</span></label>
                        <input type="text" id="new-cl-numero" class="admin-form-control" placeholder="Ej. 2450" ${availableClientUsers.length === 0 ? "disabled" : ""} required>
                    </div>
                </div>

                <div class="admin-form-group" style="margin-bottom:0">
                    <label for="new-cl-depto">Departamento / Casa / Block <span style="font-weight:400;color:var(--admin-text-muted)">(Opcional)</span></label>
                    <input type="text" id="new-cl-depto" class="admin-form-control" placeholder="Ej. Dpto 302, Block B, Casa 4" ${availableClientUsers.length === 0 ? "disabled" : ""}>
                </div>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        ${
          availableClientUsers.length > 0
            ? `
        <button type="submit" form="form-new-cl" class="admin-btn admin-btn-primary">Registrar cliente</button>
        `
            : `
        <button type="button" class="admin-btn admin-btn-primary" onclick="closeModal(); loadModule('usuarios')">Ir a Usuarios</button>
        `
        }
    `;

  openModal("Registrar Nuevo Cliente", bodyHtml, footerHtml);

  if (availableClientUsers.length > 0) {
    setTimeout(() => {
      const regionEl = document.getElementById("new-cl-region");
      const comunaEl = document.getElementById("new-cl-comuna");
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
}

async function handleSaveNewClient(e) {
  e.preventDefault();
  const userSelect = document.getElementById("new-cl-usuario");
  if (!userSelect || !userSelect.value) {
    showToast("Debe seleccionar un usuario con rol Cliente.", "error");
    return;
  }

  const rutInput = document.getElementById("new-cl-rut");
  let rutVal = rutInput ? rutInput.value.trim() : "";
  let formattedRut = "";

  if (rutVal) {
    if (!validarRutChilenoFront(rutVal)) {
      if (rutInput) {
        rutInput.style.borderColor = "var(--color-vermilion, #c63c32)";
        rutInput.focus();
      }
      showToast(
        "El RUT ingresado no es válido. Debe tener un formato correcto (ej: 12.345.678-9).",
        "error",
      );
      return;
    }
    formattedRut = formatearRutChilenoFront(rutVal);
    if (rutInput) {
      rutInput.value = formattedRut;
      rutInput.style.borderColor = "";
    }
  }

  const regionEl = document.getElementById("new-cl-region");
  const comunaEl = document.getElementById("new-cl-comuna");
  const calleEl = document.getElementById("new-cl-calle");
  const numeroEl = document.getElementById("new-cl-numero");
  const deptoEl = document.getElementById("new-cl-depto");

  const payload = {
    id_usuario: parseInt(userSelect.value, 10),
    rut: formattedRut,
    region: regionEl ? regionEl.value.trim() : "",
    comuna: comunaEl ? comunaEl.value.trim() : "",
    calle: calleEl ? calleEl.value.trim() : "",
    numero: numeroEl ? numeroEl.value.trim() : "",
    depto_block: deptoEl ? deptoEl.value.trim() : "",
  };

  try {
    await ApiService.createClient(payload);
    closeModal();
    showToast("Cliente registrado con éxito", "success");
    await cargarClientes();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible registrar el cliente en el servidor.";
    showToast(errorMsg, "error");
  }
}

function openPetClinicalRecord(id) {
  const m = AdminUI.activeData.mascotas.find(
    (item) => String(item.id_mascota || item.id) === String(id),
  );
  if (!m) return;

  const petId = m.id_mascota || m.id;
  const tutorNom =
    m.nombre_tutor || m.tutor || `Cliente #${m.id_cliente || ""}`;
  const edadCalculada = calcularEdad(m.fecha_nacimiento);
  const pesoVal =
    m.peso_kg !== undefined && m.peso_kg !== null && m.peso_kg !== ""
      ? m.peso_kg
      : m.peso || "";
  const pesoStr = pesoVal ? `${Number(pesoVal).toFixed(2)} kg` : "-- kg";
  const petIcon = getPetIcon(m.especie);
  const speciesLabel = m.especie || "Canino";

  const demoPhotoUrl = getPetAvatarUrl(m);

  const bodyHtml = `
        <div class="pet-clinical-card">
            <div class="pet-clinical-hero">
                <div class="pet-clinical-photo">
                    <img src="${demoPhotoUrl}" alt="Foto de ${escapeHtml(m.nombre)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">
                    <div class="pet-photo-placeholder" style="display:none">${petIcon}</div>
                </div>
                <div class="pet-clinical-identity">
                    <h3>${escapeHtml(m.nombre)}</h3>
                    <span class="pet-breed">${escapeHtml(m.raza || "Raza no registrada")}</span>
                    <div class="pet-clinical-tags">
                        <span class="pet-clinical-tag species">${petIcon} ${escapeHtml(speciesLabel)}</span>
                        <span class="pet-clinical-tag sex">${escapeHtml(m.sexo || "--")}</span>
                        <span class="pet-clinical-tag">${escapeHtml(edadCalculada)}</span>
                        <span class="pet-clinical-tag">${escapeHtml(pesoStr)}</span>
                    </div>
                    <div class="pet-clinical-tutor">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                        Tutor: <strong>${escapeHtml(tutorNom)}</strong>
                    </div>
                </div>
            </div>

            <div class="pet-clinical-details">
                <h4>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                    Información clínica
                </h4>
                <div class="admin-details-grid">
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Fecha de Nacimiento</span>
                        <span class="admin-detail-value">${escapeHtml(formatFechaVisual(m.fecha_nacimiento) || "--")}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Especie</span>
                        <span class="admin-detail-value">${escapeHtml(speciesLabel)}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Raza</span>
                        <span class="admin-detail-value">${escapeHtml(m.raza || "--")}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Sexo</span>
                        <span class="admin-detail-value">${escapeHtml(m.sexo || "--")}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Edad Calculada</span>
                        <span class="admin-detail-value" style="color:var(--brand-teal);font-weight:700">${escapeHtml(edadCalculada)}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Peso Actual</span>
                        <span class="admin-detail-value">${escapeHtml(pesoStr)}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Color</span>
                        <span class="admin-detail-value">${escapeHtml(m.color || "No registrado")}</span>
                    </div>
                    <div class="admin-detail-item">
                        <span class="admin-detail-label">Microchip</span>
                        <span class="admin-detail-value"><code>${escapeHtml(m.microchip || "No registrado")}</code></span>
                    </div>
                    <div class="admin-detail-item" style="grid-column: span 2">
                        <span class="admin-detail-label">Alergias / Notas Clínicas</span>
                        <span class="admin-detail-value" style="font-style:italic;font-weight:400;color:var(--admin-text-muted)">${escapeHtml(m.alergias_notas || m.observaciones || "Sin observaciones registradas.")}</span>
                    </div>
                </div>
            </div>
        </div>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cerrar</button>
        <button type="button" class="admin-btn admin-btn-primary" onclick="closeModal(); openEditPetModal('${escapeHtml(petId)}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            Editar paciente
        </button>
    `;

  openModal(`Ficha Clínica — ${m.nombre}`, bodyHtml, footerHtml, false);

  const kickerEl = document.querySelector(".admin-modal-kicker");
  if (kickerEl) kickerEl.textContent = "FICHA CLÍNICA ／ PET LAND";

  const modalBoxEl = document.getElementById("admin-modal-box");
  if (modalBoxEl) modalBoxEl.classList.add("admin-modal-clinical");
}

function openEditPetModal(id) {
  const m = AdminUI.activeData.mascotas.find(
    (item) => String(item.id_mascota || item.id) === String(id),
  );
  if (!m) return;

  const petId = m.id_mascota || m.id;
  const espNormal = String(m.especie || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  const isCanino = espNormal.includes("canin") || espNormal.includes("perro");
  const isFelino = espNormal.includes("felin") || espNormal.includes("gato");
  const isOtro = !isCanino && !isFelino && m.especie;

  let optionsHtml = "";
  if (isOtro) {
    optionsHtml += `<option value="${escapeHtml(m.especie)}" selected disabled>Especie actual: ${escapeHtml(m.especie)}</option>`;
  }
  optionsHtml += `
        <option value="Canino" ${isCanino ? "selected" : ""}>Canino</option>
        <option value="Felino" ${isFelino ? "selected" : ""}>Felino</option>
    `;

  const bodyHtml = `
        <form id="form-edit-pet" onsubmit="handleSaveEditPet(event, '${escapeHtml(petId)}')">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-pet-nombre">Nombre</label>
                    <input type="text" id="edit-pet-nombre" class="admin-form-control" value="${escapeHtml(m.nombre)}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-pet-especie">Especie</label>
                    <select id="edit-pet-especie" class="admin-form-control" required>
                        ${optionsHtml}
                    </select>
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-pet-raza">Raza</label>
                    <input type="text" id="edit-pet-raza" class="admin-form-control" value="${escapeHtml(m.raza || "")}">
                </div>
                <div class="admin-form-group">
                    <label for="edit-pet-fecha-nac">Fecha de Nacimiento</label>
                    <input type="date" id="edit-pet-fecha-nac" class="admin-form-control" value="${escapeHtml(m.fecha_nacimiento || "")}">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-pet-sexo">Sexo</label>
                    <select id="edit-pet-sexo" class="admin-form-control">
                        <option value="Macho" ${m.sexo === "Macho" ? "selected" : ""}>Macho</option>
                        <option value="Hembra" ${m.sexo === "Hembra" ? "selected" : ""}>Hembra</option>
                    </select>
                </div>
                <div class="admin-form-group">
                    <label for="edit-pet-peso">Peso (kg)</label>
                    <input type="number" step="any" id="edit-pet-peso" class="admin-form-control" value="${escapeHtml(m.peso_kg !== undefined && m.peso_kg !== null ? m.peso_kg : m.peso || "")}" placeholder="Ej: 12.50">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-pet-color">Color</label>
                    <input type="text" id="edit-pet-color" class="admin-form-control" value="${escapeHtml(m.color || "")}" placeholder="Ej: Dorado, Negro, Atigrado...">
                </div>
                <div class="admin-form-group">
                    <label for="edit-pet-microchip">Microchip</label>
                    <input type="text" id="edit-pet-microchip" class="admin-form-control" value="${escapeHtml(m.microchip || "")}" placeholder="N° de microchip...">
                </div>
            </div>

            <div class="admin-form-group">
                <label>Fotografía actual</label>
                <div style="display:flex; align-items:center; gap:12px; padding:8px 12px; background:#f8fafc; border-radius:8px; border:1px solid #e2e8f0; margin-bottom:10px;">
                    <img src="${escapeHtml(getPetAvatarUrl(m))}" alt="${escapeHtml(m.nombre)}" style="width:52px; height:52px; border-radius:50%; object-fit:cover; object-position:center; border:1px solid #cbd5e1;">
                    <div>
                        <strong style="font-size:0.9rem; color:#1e293b;">${escapeHtml(m.nombre)}</strong>
                        <div style="font-size:0.8rem; color:#64748b;">${escapeHtml(getPetAvatarUrl(m))}</div>
                    </div>
                </div>
            </div>

            <div class="admin-form-group">
                <label for="edit-pet-foto-tipo">Cambiar Fotografía</label>
                <select id="edit-pet-foto-tipo" class="admin-form-control" onchange="handlePetFotoTipoChange('edit')">
                    <option value="keep">Mantener fotografía actual</option>
                    <option value="upload">Subir fotografía real de la mascota</option>
                    <option value="auto">Volver a fotografía automática según especie/raza</option>
                    <option value="generic-dog">Fotografía genérica canina</option>
                    <option value="generic-cat">Fotografía genérica felina</option>
                </select>
            </div>

            <div id="edit-pet-upload-container" class="admin-form-group" style="display:none;">
                <input type="file" id="edit-pet-foto-file" style="display:none;" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onchange="handlePetPhotoFileSelect(this, 'edit')">
                <div class="pet-photo-upload-card">
                    <div id="edit-pet-file-selector-btn-wrap" class="pet-photo-input-zone">
                        <label>Seleccionar nueva fotografía (JPG, JPEG, PNG, WEBP - Máx 5 MB)</label>
                        <button type="button" class="admin-btn admin-btn-outline" style="width:fit-content; gap:6px;" onclick="document.getElementById('edit-pet-foto-file').click()">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                            Seleccionar fotografía...
                        </button>
                    </div>
                    <div id="edit-pet-preview-wrap" class="pet-photo-selected-layout" style="display:none;">
                        <div class="pet-photo-preview-box">
                            <img id="edit-pet-preview-img" src="" alt="Nueva fotografía seleccionada">
                        </div>
                        <div class="pet-photo-info-col">
                            <span class="pet-photo-kicker-label">Fotografía seleccionada</span>
                            <strong id="edit-pet-filename" class="pet-photo-filename-text">archivo.jpg</strong>
                            <div class="pet-photo-status-badge">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="13" height="13"><polyline points="20 6 9 17 4 12"/></svg>
                                Fotografía seleccionada correctamente
                            </div>
                            <div class="pet-photo-actions-row">
                                <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="document.getElementById('edit-pet-foto-file').click()" style="padding:4px 10px; font-size:0.8rem; gap:4px;">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                    Cambiar foto
                                </button>
                                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" style="color:var(--color-vermilion); padding:4px 10px; font-size:0.8rem; gap:4px;" onclick="handleRemoveSelectedPetPhoto('edit')">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                                    Quitar foto
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div id="edit-pet-auto-info" style="font-size:0.85rem; margin-top:-8px; margin-bottom:12px; display:none;"></div>

            <div class="admin-form-group">
                <label for="edit-pet-obs">Alergias / Notas Clínicas</label>
                <textarea id="edit-pet-obs" class="admin-form-control" rows="3">${escapeHtml(m.alergias_notas || m.observaciones || "")}</textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-edit-pet" class="admin-btn admin-btn-primary">Guardar cambios</button>
    `;

  openModal(`Editar Mascota — ${m.nombre || "Paciente"}`, bodyHtml, footerHtml);
  if (typeof initPetLandDatePicker === "function") {
    const today = new Date().toISOString().split("T")[0];
    setTimeout(() => initPetLandDatePicker("edit-pet-fecha-nac", { maxDate: today }), 50);
  }
}

async function handleSaveEditPet(e, id_mascota) {
  e.preventDefault();
  const pesoRaw = document.getElementById("edit-pet-peso")
    ? document.getElementById("edit-pet-peso").value.replace(",", ".").trim()
    : "";
  const pesoInput = parseFloat(pesoRaw);

  const fotoTipo = document.getElementById("edit-pet-foto-tipo")
    ? document.getElementById("edit-pet-foto-tipo").value
    : "keep";
  const fileInput = document.getElementById("edit-pet-foto-file");
  const hasFile = fileInput && fileInput.files && fileInput.files.length > 0;

  if (fotoTipo === "upload" && hasFile) {
    const formData = new FormData();
    formData.append("_method", "PUT");
    formData.append("id_mascota", id_mascota);
    formData.append(
      "nombre",
      document.getElementById("edit-pet-nombre").value.trim(),
    );
    formData.append(
      "especie",
      document.getElementById("edit-pet-especie").value,
    );
    formData.append(
      "raza",
      document.getElementById("edit-pet-raza").value.trim(),
    );
    formData.append(
      "fecha_nacimiento",
      document.getElementById("edit-pet-fecha-nac").value || "",
    );
    formData.append("sexo", document.getElementById("edit-pet-sexo").value);
    if (!isNaN(pesoInput)) formData.append("peso_kg", pesoInput);
    formData.append(
      "color",
      document.getElementById("edit-pet-color")
        ? document.getElementById("edit-pet-color").value.trim()
        : "",
    );
    formData.append(
      "microchip",
      document.getElementById("edit-pet-microchip")
        ? document.getElementById("edit-pet-microchip").value.trim()
        : "",
    );
    formData.append(
      "alergias_notas",
      document.getElementById("edit-pet-obs").value.trim(),
    );
    formData.append("foto_archivo", fileInput.files[0]);

    try {
      await ApiService.updatePet(id_mascota, formData);
      closeModal();
      showToast("Mascota actualizada con éxito", "success");
      if (AdminUI.currentModule === "mascotas") {
        await cargarMascotas();
      } else {
        try {
          const rawMascotas = await ApiService.getPets();
          AdminUI.activeData.mascotas = ensureArray(rawMascotas);
        } catch (_) {}
      }
    } catch (err) {
      const errorMsg =
        err && err.message
          ? err.message
          : "No fue posible actualizar los datos de la mascota en el servidor.";
      showToast(errorMsg, "error");
    }
    return;
  }

  const payload = {
    id_mascota: parseInt(id_mascota, 10),
    nombre: document.getElementById("edit-pet-nombre").value.trim(),
    especie: document.getElementById("edit-pet-especie").value,
    raza: document.getElementById("edit-pet-raza").value.trim(),
    fecha_nacimiento:
      document.getElementById("edit-pet-fecha-nac").value || null,
    sexo: document.getElementById("edit-pet-sexo").value,
    peso_kg: !isNaN(pesoInput) ? pesoInput : null,
    peso: !isNaN(pesoInput) ? pesoInput : null,
    color: document.getElementById("edit-pet-color")
      ? document.getElementById("edit-pet-color").value.trim()
      : null,
    microchip: document.getElementById("edit-pet-microchip")
      ? document.getElementById("edit-pet-microchip").value.trim()
      : null,
    alergias_notas: document.getElementById("edit-pet-obs").value.trim(),
    observaciones: document.getElementById("edit-pet-obs").value.trim(),
  };

  if (fotoTipo === "auto") {
    payload.foto_tipo = "auto";
  } else if (fotoTipo === "generic-dog") {
    payload.foto_url = "assets/images/mascotas/generic-dog.jpg";
  } else if (fotoTipo === "generic-cat") {
    payload.foto_url = "assets/images/mascotas/generic-cat.jpg";
  }

  try {
    await ApiService.updatePet(id_mascota, payload);
    closeModal();
    showToast("Mascota actualizada con éxito", "success");
    if (AdminUI.currentModule === "mascotas") {
      await cargarMascotas();
    } else {
      try {
        const rawMascotas = await ApiService.getPets();
        AdminUI.activeData.mascotas = ensureArray(rawMascotas);
      } catch (_) {}
    }
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible actualizar los datos de la mascota en el servidor.";
    showToast(errorMsg, "error");
  }
}

function handlePetFotoTipoChange(prefix) {
  const tipoEl = document.getElementById(`${prefix}-pet-foto-tipo`);
  const uploadContainer = document.getElementById(
    `${prefix}-pet-upload-container`,
  );
  const autoInfo = document.getElementById(`${prefix}-pet-auto-info`);
  if (!tipoEl) return;

  const val = tipoEl.value;
  if (uploadContainer) {
    uploadContainer.style.display = val === "upload" ? "block" : "none";
  }
  if (autoInfo) {
    autoInfo.style.display = val === "auto" ? "block" : "none";
    if (val === "auto") {
      updatePetAutoPhotoPreview(prefix);
    }
  }
}
window.handlePetFotoTipoChange = handlePetFotoTipoChange;

function updatePetAutoPhotoPreview(prefix) {
  const tipoEl = document.getElementById(`${prefix}-pet-foto-tipo`);
  if (!tipoEl || tipoEl.value !== "auto") return;

  const espEl = document.getElementById(`${prefix}-pet-especie`);
  const razaEl = document.getElementById(`${prefix}-pet-raza`);
  const infoEl = document.getElementById(`${prefix}-pet-auto-info`);
  if (!infoEl) return;

  const esp = espEl ? espEl.value : "";
  const raza = razaEl ? razaEl.value : "";
  const res = resolveBreedPhotoClient(esp, raza);

  if (res.isSpecific) {
    infoEl.innerHTML = `<span style="color:var(--brand-primary, #2A9D8F); font-weight:600;">✓ Fotografía de raza disponible: ${escapeHtml(res.breedName)}</span>`;
  } else {
    infoEl.innerHTML = `<span style="color:var(--brand-amber, #E76F51); font-weight:500;">ℹ Fotografía de raza no disponible. Se utilizará una imagen genérica.</span>`;
  }
}
window.updatePetAutoPhotoPreview = updatePetAutoPhotoPreview;

function handlePetPhotoFileSelect(input, prefix) {
  const previewWrap = document.getElementById(`${prefix}-pet-preview-wrap`);
  const previewImg = document.getElementById(`${prefix}-pet-preview-img`);
  const filenameEl = document.getElementById(`${prefix}-pet-filename`);
  const selectorBtnWrap = document.getElementById(
    `${prefix}-pet-file-selector-btn-wrap`,
  );

  if (!input || !input.files || input.files.length === 0) {
    if (previewWrap) previewWrap.style.display = "none";
    if (selectorBtnWrap) selectorBtnWrap.style.display = "flex";
    return;
  }

  const file = input.files[0];
  const maxBytes = 5 * 1024 * 1024; // 5MB
  if (file.size > maxBytes) {
    showToast(
      "El archivo seleccionado excede el tamaño máximo permitido (5 MB).",
      "error",
    );
    input.value = "";
    if (previewWrap) previewWrap.style.display = "none";
    if (selectorBtnWrap) selectorBtnWrap.style.display = "flex";
    return;
  }

  const validTypes = ["image/jpeg", "image/png", "image/webp", "image/jpg"];
  if (
    !validTypes.includes(file.type.toLowerCase()) &&
    !file.name.match(/\.(jpg|jpeg|png|webp)$/i)
  ) {
    showToast(
      "Formato no permitido. Por favor seleccione un archivo JPG, PNG o WEBP.",
      "error",
    );
    input.value = "";
    if (previewWrap) previewWrap.style.display = "none";
    if (selectorBtnWrap) selectorBtnWrap.style.display = "flex";
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    if (previewImg) previewImg.src = e.target.result;
    if (filenameEl) filenameEl.textContent = file.name;
    if (previewWrap) previewWrap.style.display = "flex";
    if (selectorBtnWrap) selectorBtnWrap.style.display = "none";

    // Cambiar automáticamente el selector de tipo de foto a "upload"
    const tipoEl = document.getElementById(`${prefix}-pet-foto-tipo`);
    if (tipoEl) {
      tipoEl.value = "upload";
      if (typeof handlePetFotoTipoChange === "function") {
        handlePetFotoTipoChange(prefix);
      }
    }
  };
  reader.readAsDataURL(file);
}
window.handlePetPhotoFileSelect = handlePetPhotoFileSelect;

function handleRemoveSelectedPetPhoto(prefix) {
  const input = document.getElementById(`${prefix}-pet-foto-file`);
  const previewWrap = document.getElementById(`${prefix}-pet-preview-wrap`);
  const previewImg = document.getElementById(`${prefix}-pet-preview-img`);
  const filenameEl = document.getElementById(`${prefix}-pet-filename`);
  const selectorBtnWrap = document.getElementById(
    `${prefix}-pet-file-selector-btn-wrap`,
  );

  if (input) input.value = "";
  if (previewImg) previewImg.src = "";
  if (filenameEl) filenameEl.textContent = "";
  if (previewWrap) previewWrap.style.display = "none";
  if (selectorBtnWrap) selectorBtnWrap.style.display = "flex";
}
window.handleRemoveSelectedPetPhoto = handleRemoveSelectedPetPhoto;

async function openNewPetModal(preselectedClientId = null) {
  let clientes = AdminUI.activeData.clientes;
  if (!clientes || clientes.length === 0) {
    try {
      const rawC = await ApiService.getClients();
      clientes = ensureArray(rawC);
      AdminUI.activeData.clientes = clientes;
    } catch (e) {
      console.warn("Error cargando clientes para modal de mascota:", e);
      clientes = [];
    }
  }

  const bodyHtml = `
        <form id="form-new-pet" onsubmit="handleSaveNewPet(event)">
            <div class="admin-form-group">
                <label for="new-pet-cliente">Tutor / Cliente <span style="color:var(--brand-red)">*</span></label>
                <select id="new-pet-cliente" class="admin-form-control" required>
                    <option value="">Seleccione tutor...</option>
                    ${clientes
                      .map((cl) => {
                        const id = cl.id_cliente || cl.id;
                        const nombre =
                          `${cl.nombre || ""} ${cl.apellido || ""}`.trim() ||
                          cl.email ||
                          `Cliente #${id}`;
                        const rutStr = cl.rut
                          ? ` (RUT: ${escapeHtml(cl.rut)})`
                          : "";
                        const isSelected =
                          preselectedClientId &&
                          String(id) === String(preselectedClientId)
                            ? "selected"
                            : "";
                        return `<option value="${escapeHtml(id)}" ${isSelected}>${escapeHtml(nombre)}${rutStr}</option>`;
                      })
                      .join("")}
                </select>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-pet-nombre">Nombre <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="new-pet-nombre" class="admin-form-control" required placeholder="Ej: Rocky">
                </div>
                <div class="admin-form-group">
                    <label for="new-pet-especie">Especie <span style="color:var(--brand-red)">*</span></label>
                    <select id="new-pet-especie" class="admin-form-control" required onchange="updatePetAutoPhotoPreview('new')">
                        <option value="Canino">Canino</option>
                        <option value="Felino">Felino</option>
                    </select>
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-pet-raza">Raza</label>
                    <input type="text" id="new-pet-raza" class="admin-form-control" placeholder="Ej: Rottweiler" oninput="updatePetAutoPhotoPreview('new')">
                </div>
                <div class="admin-form-group">
                    <label for="new-pet-fecha-nac">Fecha de Nacimiento</label>
                    <input type="date" id="new-pet-fecha-nac" class="admin-form-control">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-pet-sexo">Sexo</label>
                    <select id="new-pet-sexo" class="admin-form-control">
                        <option value="Macho">Macho</option>
                        <option value="Hembra">Hembra</option>
                    </select>
                </div>
                <div class="admin-form-group">
                    <label for="new-pet-peso">Peso (kg)</label>
                    <input type="number" step="0.1" id="new-pet-peso" class="admin-form-control" placeholder="Ej: 12.5">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-pet-color">Color</label>
                    <input type="text" id="new-pet-color" class="admin-form-control" placeholder="Ej: Dorado, Negro, Atigrado...">
                </div>
                <div class="admin-form-group">
                    <label for="new-pet-microchip">Microchip</label>
                    <input type="text" id="new-pet-microchip" class="admin-form-control" placeholder="N° de microchip...">
                </div>
            </div>

            <div class="admin-form-group">
                <label for="new-pet-foto-tipo">Fotografía</label>
                <select id="new-pet-foto-tipo" class="admin-form-control" onchange="handlePetFotoTipoChange('new')">
                    <option value="auto">Por defecto (según especie/raza)</option>
                    <option value="upload">Subir fotografía real de la mascota</option>
                    <option value="generic-dog">Fotografía genérica canina</option>
                    <option value="generic-cat">Fotografía genérica felina</option>
                </select>
            </div>

            <div id="new-pet-upload-container" class="admin-form-group" style="display:none;">
                <input type="file" id="new-pet-foto-file" style="display:none;" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onchange="handlePetPhotoFileSelect(this, 'new')">
                <div class="pet-photo-upload-card">
                    <div id="new-pet-file-selector-btn-wrap" class="pet-photo-input-zone">
                        <label>Seleccionar archivo de imagen (JPG, JPEG, PNG, WEBP - Máx 5 MB)</label>
                        <button type="button" class="admin-btn admin-btn-outline" style="width:fit-content; gap:6px;" onclick="document.getElementById('new-pet-foto-file').click()">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                            Seleccionar fotografía...
                        </button>
                    </div>
                    <div id="new-pet-preview-wrap" class="pet-photo-selected-layout" style="display:none;">
                        <div class="pet-photo-preview-box">
                            <img id="new-pet-preview-img" src="" alt="Fotografía seleccionada">
                        </div>
                        <div class="pet-photo-info-col">
                            <span class="pet-photo-kicker-label">Fotografía seleccionada</span>
                            <strong id="new-pet-filename" class="pet-photo-filename-text">archivo.jpg</strong>
                            <div class="pet-photo-status-badge">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="13" height="13"><polyline points="20 6 9 17 4 12"/></svg>
                                Fotografía seleccionada correctamente
                            </div>
                            <div class="pet-photo-actions-row">
                                <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" onclick="document.getElementById('new-pet-foto-file').click()" style="padding:4px 10px; font-size:0.8rem; gap:4px;">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                    Cambiar foto
                                </button>
                                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" style="color:var(--color-vermilion); padding:4px 10px; font-size:0.8rem; gap:4px;" onclick="handleRemoveSelectedPetPhoto('new')">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                                    Quitar foto
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div id="new-pet-auto-info" style="font-size:0.85rem; margin-top:-8px; margin-bottom:12px;"></div>

            <div class="admin-form-group">
                <label for="new-pet-obs">Observaciones iniciales</label>
                <textarea id="new-pet-obs" class="admin-form-control" rows="2" placeholder="Observaciones iniciales o alergias..."></textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-new-pet" class="admin-btn admin-btn-primary">Registrar mascota</button>
    `;

  openModal("Registrar Nueva Mascota", bodyHtml, footerHtml);
  setTimeout(() => updatePetAutoPhotoPreview("new"), 50);
  if (typeof initPetLandDatePicker === "function") {
    const today = new Date().toISOString().split("T")[0];
    setTimeout(() => initPetLandDatePicker("new-pet-fecha-nac", { maxDate: today }), 50);
  }
}

async function handleSaveNewPet(e) {
  e.preventDefault();
  const idClienteVal = parseInt(
    document.getElementById("new-pet-cliente").value,
    10,
  );
  if (!idClienteVal || isNaN(idClienteVal)) {
    showToast("Por favor seleccione un tutor/cliente.", "error");
    return;
  }

  const nombreVal = document.getElementById("new-pet-nombre").value.trim();
  const especieVal = document.getElementById("new-pet-especie").value;
  const razaVal =
    document.getElementById("new-pet-raza").value.trim() || "Mestizo";
  const fechaNacVal =
    document.getElementById("new-pet-fecha-nac").value || null;
  const sexoVal = document.getElementById("new-pet-sexo").value;
  const pesoKgVal =
    parseFloat(document.getElementById("new-pet-peso").value) || null;
  const colorVal = document.getElementById("new-pet-color")
    ? document.getElementById("new-pet-color").value.trim()
    : "";
  const microchipVal = document.getElementById("new-pet-microchip")
    ? document.getElementById("new-pet-microchip").value.trim()
    : "";
  const obsVal = document.getElementById("new-pet-obs").value.trim();

  const fotoTipo = document.getElementById("new-pet-foto-tipo")
    ? document.getElementById("new-pet-foto-tipo").value
    : "auto";
  const fileInput = document.getElementById("new-pet-foto-file");
  const hasFile = fileInput && fileInput.files && fileInput.files.length > 0;

  if (fotoTipo === "upload" && hasFile) {
    const formData = new FormData();
    formData.append("id_cliente", idClienteVal);
    formData.append("nombre", nombreVal);
    formData.append("especie", especieVal);
    formData.append("raza", razaVal);
    if (fechaNacVal) formData.append("fecha_nacimiento", fechaNacVal);
    formData.append("sexo", sexoVal);
    if (pesoKgVal !== null) formData.append("peso_kg", pesoKgVal);
    if (colorVal) formData.append("color", colorVal);
    if (microchipVal) formData.append("microchip", microchipVal);
    formData.append("alergias_notas", obsVal);
    formData.append("estado", "activo");
    formData.append("foto_archivo", fileInput.files[0]);

    try {
      await ApiService.createPet(formData);
      closeModal();
      showToast("Mascota registrada exitosamente", "success");
      if (AdminUI.currentModule === "mascotas") {
        await cargarMascotas();
      } else {
        try {
          const rawMascotas = await ApiService.getPets();
          AdminUI.activeData.mascotas = ensureArray(rawMascotas);
        } catch (_) {}
      }
    } catch (err) {
      const errorMsg =
        err && err.message
          ? err.message
          : "No fue posible registrar la mascota en el servidor.";
      showToast(errorMsg, "error");
    }
    return;
  }

  let finalFotoUrl = null;
  if (fotoTipo === "generic-dog") {
    finalFotoUrl = "assets/images/mascotas/generic-dog.jpg";
  } else if (fotoTipo === "generic-cat") {
    finalFotoUrl = "assets/images/mascotas/generic-cat.jpg";
  } else {
    // auto
    finalFotoUrl = resolveBreedPhotoClient(especieVal, razaVal).url;
  }

  const payload = {
    id_cliente: idClienteVal,
    nombre: nombreVal,
    especie: especieVal,
    raza: razaVal,
    fecha_nacimiento: fechaNacVal,
    sexo: sexoVal,
    peso_kg: pesoKgVal,
    peso: pesoKgVal,
    color: colorVal || null,
    microchip: microchipVal || null,
    alergias_notas: obsVal,
    observaciones: obsVal,
    foto_url: finalFotoUrl,
    estado: "activo",
  };

  try {
    await ApiService.createPet(payload);
    closeModal();
    showToast("Mascota registrada exitosamente", "success");
    if (AdminUI.currentModule === "mascotas") {
      await cargarMascotas();
    } else {
      try {
        const rawMascotas = await ApiService.getPets();
        AdminUI.activeData.mascotas = ensureArray(rawMascotas);
      } catch (_) {}
    }
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible registrar la mascota en el servidor.";
    showToast(errorMsg, "error");
  }
}

// ── Modales de Profesionales (tabla: profesionales) ─────────────────────────
function openNewProfessionalModal() {
  const bodyHtml = `
        <form id="form-new-prof" onsubmit="handleSaveNewProfessional(event)">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-prof-nombre">Nombre <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="new-prof-nombre" class="admin-form-control" required placeholder="Ej: Valentina">
                </div>
                <div class="admin-form-group">
                    <label for="new-prof-apellido">Apellido <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="new-prof-apellido" class="admin-form-control" required placeholder="Ej: Morales">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-prof-esp">Especialidad <span style="color:var(--brand-red)">*</span></label>
                    <input type="text" id="new-prof-esp" class="admin-form-control" required placeholder="Ej: Medicina Felina & Preventiva">
                </div>
                <div class="admin-form-group">
                    <label for="new-prof-exp">Años de experiencia</label>
                    <input type="number" id="new-prof-exp" class="admin-form-control" min="0" max="60" placeholder="Ej: 8">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-prof-uni">Universidad</label>
                    <input type="text" id="new-prof-uni" class="admin-form-control" placeholder="Ej: Universidad de Chile">
                </div>
                <div class="admin-form-group">
                    <label for="new-prof-mat">Matrícula / Colegio (opcional)</label>
                    <input type="text" id="new-prof-mat" class="admin-form-control" placeholder="Ej: COLVET-7821">
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-prof-foto-file">Fotografía del profesional</label>
                    <div class="prof-photo-upload-container">
                        <input type="file" id="new-prof-foto-file" accept="image/jpeg,image/png,image/webp" style="display: none;" onchange="handleProfessionalPhotoSelect(event)">
                        <button type="button" class="admin-btn admin-btn-outline prof-photo-trigger-btn" onclick="document.getElementById('new-prof-foto-file').click()">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; vertical-align: middle;">
                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                                <circle cx="12" cy="13" r="4"></circle>
                            </svg>
                            Seleccionar fotografía
                        </button>
                        <div class="prof-photo-hint">Formatos permitidos: JPG, PNG o WEBP · Máximo 5 MB</div>
                        
                        <div id="new-prof-foto-preview-card" class="prof-photo-preview-card" style="display: none;">
                            <div class="prof-photo-preview-avatar">
                                <img id="new-prof-foto-preview-img" src="" alt="Vista previa del profesional">
                            </div>
                            <div class="prof-photo-preview-info">
                                <span class="prof-photo-preview-kicker">Fotografía seleccionada</span>
                                <span id="new-prof-foto-filename" class="prof-photo-preview-filename"></span>
                                <span class="prof-photo-preview-sub">Vista previa del profesional</span>
                            </div>
                            <button type="button" class="prof-photo-remove-btn" onclick="handleRemoveProfessionalPhoto()" title="Quitar fotografía">&times;</button>
                        </div>
                        <div id="new-prof-foto-error" class="prof-photo-error-text" style="display: none;"></div>
                    </div>
                </div>
                <div class="admin-form-group">
                    <label for="new-prof-estado">Estado</label>
                    <select id="new-prof-estado" class="admin-form-control" required>
                        <option value="activo" selected>Activo</option>
                        <option value="inactivo">Inactivo</option>
                    </select>
                </div>
            </div>

            <div class="admin-form-group">
                <label for="new-prof-bio">Descripción profesional</label>
                <textarea id="new-prof-bio" class="admin-form-control" rows="3" placeholder="Especialista en medicina interna y bienestar felino con más de 8 años de trayectoria..."></textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-new-prof" class="admin-btn admin-btn-primary">Registrar profesional</button>
    `;

  openModal("Registrar nuevo profesional", bodyHtml, footerHtml);
}

window.handleProfessionalPhotoSelect = function (event) {
  const input = event.target;
  const previewCard = document.getElementById("new-prof-foto-preview-card");
  const previewImg = document.getElementById("new-prof-foto-preview-img");
  const filenameEl = document.getElementById("new-prof-foto-filename");
  const errorEl = document.getElementById("new-prof-foto-error");

  if (!input || !input.files || input.files.length === 0) {
    if (previewCard) previewCard.style.display = "none";
    if (errorEl) {
      errorEl.style.display = "none";
      errorEl.textContent = "";
    }
    return;
  }

  const file = input.files[0];
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  const maxSizeBytes = 5 * 1024 * 1024; // 5 MB

  const isExtensionValid = /\.(jpg|jpeg|png|webp)$/i.test(file.name || "");
  if (!allowedTypes.includes(file.type) || !isExtensionValid) {
    input.value = "";
    if (previewCard) previewCard.style.display = "none";
    if (errorEl) {
      errorEl.textContent =
        "Formato de archivo no permitido. Solo se aceptan imágenes JPG, PNG o WEBP.";
      errorEl.style.display = "block";
    }
    showToast(
      "Formato no permitido. Solo se aceptan imágenes JPG, PNG o WEBP.",
      "error",
    );
    return;
  }

  if (file.size > maxSizeBytes) {
    input.value = "";
    if (previewCard) previewCard.style.display = "none";
    if (errorEl) {
      errorEl.textContent =
        "La imagen supera el tamaño máximo permitido (5 MB).";
      errorEl.style.display = "block";
    }
    showToast("El archivo supera el tamaño máximo permitido de 5 MB.", "error");
    return;
  }

  if (errorEl) {
    errorEl.style.display = "none";
    errorEl.textContent = "";
  }

  const reader = new FileReader();
  reader.onload = function (e) {
    if (previewImg) previewImg.src = e.target.result;
    if (filenameEl) filenameEl.textContent = file.name;
    if (previewCard) previewCard.style.display = "flex";
  };
  reader.readAsDataURL(file);
};

window.handleRemoveProfessionalPhoto = function () {
  const input = document.getElementById("new-prof-foto-file");
  const previewCard = document.getElementById("new-prof-foto-preview-card");
  const previewImg = document.getElementById("new-prof-foto-preview-img");
  const filenameEl = document.getElementById("new-prof-foto-filename");
  const errorEl = document.getElementById("new-prof-foto-error");

  if (input) input.value = "";
  if (previewImg) previewImg.src = "";
  if (filenameEl) filenameEl.textContent = "";
  if (previewCard) previewCard.style.display = "none";
  if (errorEl) {
    errorEl.style.display = "none";
    errorEl.textContent = "";
  }
};

async function handleSaveNewProfessional(e) {
  e.preventDefault();
  const nombre = document.getElementById("new-prof-nombre").value.trim();
  const apellido = document.getElementById("new-prof-apellido").value.trim();
  const especialidad = document.getElementById("new-prof-esp").value.trim();

  if (!nombre || !apellido || !especialidad) {
    showToast(
      "Nombre, apellido y especialidad son campos obligatorios.",
      "error",
    );
    return;
  }

  const errorEl = document.getElementById("new-prof-foto-error");
  if (errorEl && errorEl.style.display !== "none" && errorEl.textContent) {
    showToast("Por favor corrija la fotografía antes de registrar.", "error");
    return;
  }

  const expVal = document.getElementById("new-prof-exp")
    ? document.getElementById("new-prof-exp").value.trim()
    : "";
  const uniVal = document.getElementById("new-prof-uni")
    ? document.getElementById("new-prof-uni").value.trim()
    : "";
  const matVal = document.getElementById("new-prof-mat")
    ? document.getElementById("new-prof-mat").value.trim()
    : "";
  const bioVal = document.getElementById("new-prof-bio")
    ? document.getElementById("new-prof-bio").value.trim()
    : "";
  const estadoVal = document.getElementById("new-prof-estado")
    ? document.getElementById("new-prof-estado").value
    : "activo";

  const photoInput = document.getElementById("new-prof-foto-file");
  let payloadData;

  if (photoInput && photoInput.files && photoInput.files.length > 0) {
    const formData = new FormData();
    formData.append("nombre", nombre);
    formData.append("apellido", apellido);
    formData.append("especialidad", especialidad);
    if (expVal !== "") formData.append("experiencia_anos", expVal);
    if (uniVal) formData.append("universidad", uniVal);
    if (matVal) {
      formData.append("nro_colegiatura", matVal);
      formData.append("matricula_profesional", matVal);
    }
    if (bioVal) formData.append("biografia", bioVal);
    formData.append("estado", estadoVal);
    formData.append("foto", photoInput.files[0]);

    payloadData = formData;
  } else {
    payloadData = {
      nombre: nombre,
      apellido: apellido,
      especialidad: especialidad,
      experiencia_anos: expVal !== "" ? parseInt(expVal, 10) : null,
      universidad: uniVal,
      nro_colegiatura: matVal,
      matricula_profesional: matVal,
      foto_url: "",
      biografia: bioVal,
      estado: estadoVal,
    };
  }

  try {
    await ApiService.createProfessional(payloadData);
    closeModal();
    showToast("Profesional médico registrado con éxito", "success");
    await cargarProfesionales();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible registrar el profesional en el servidor.";
    showToast(errorMsg, "error");
  }
}

function openEditProfessionalModal(id) {
  const p = AdminUI.activeData.profesionales.find(
    (item) => String(item.id_profesional || item.id) === String(id),
  );
  if (!p) return;

  const profId = p.id_profesional || p.id;
  const estadoProf = String(p.estado || "")
    .toLowerCase()
    .trim();
  const isActivo =
    estadoProf === "activo" ||
    p.activo === 1 ||
    p.activo === true ||
    p.activo === "1";

  const fotoActual = getProfessionalPhotoUrl(p);

  const bodyHtml = `
        <form id="form-edit-prof" onsubmit="handleSaveEditProfessional(event, '${escapeHtml(profId)}')">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-prof-nombre">Nombre</label>
                    <input type="text" id="edit-prof-nombre" class="admin-form-control" value="${escapeHtml(p.nombre || "")}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-prof-apellido">Apellido</label>
                    <input type="text" id="edit-prof-apellido" class="admin-form-control" value="${escapeHtml(p.apellido || "")}" required>
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-prof-esp">Especialidad</label>
                    <input type="text" id="edit-prof-esp" class="admin-form-control" value="${escapeHtml(p.especialidad || "")}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-prof-exp">Años de experiencia</label>
                    <input type="number" id="edit-prof-exp" class="admin-form-control" min="0" max="60" value="${escapeHtml(p.experiencia_anos || "")}">
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-prof-uni">Universidad</label>
                    <input type="text" id="edit-prof-uni" class="admin-form-control" value="${escapeHtml(p.universidad || "")}">
                </div>
                <div class="admin-form-group">
                    <label for="edit-prof-mat">Matrícula profesional</label>
                    <input type="text" id="edit-prof-mat" class="admin-form-control" value="${escapeHtml(p.matricula_profesional || p.nro_colegiatura || "")}">
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-prof-foto">Fotografía</label>
                    <select id="edit-prof-foto" class="admin-form-control">
                        <option value="assets/images/profesionales/valentina-morales.jpg" ${fotoActual.includes("valentina") ? "selected" : ""}>Foto Dra. Valentina Morales</option>
                        <option value="assets/images/profesionales/matias-silva.jpg" ${fotoActual.includes("matias") ? "selected" : ""}>Foto Dr. Matías Silva</option>
                        <option value="assets/images/profesionales/camila-fuentes.jpg" ${fotoActual.includes("camila-fuentes") || fotoActual.includes("fuentes") ? "selected" : ""}>Foto Dra. Camila Fuentes</option>
                        <option value="assets/images/profesionales/vet-1.jpg" ${fotoActual.includes("vet-1") || fotoActual.includes("andres") || fotoActual.includes("muñoz") ? "selected" : ""}>Foto Dr. Andrés Muñoz</option>
                        <option value="assets/images/profesionales/vet-2.jpg" ${fotoActual.includes("vet-2") || fotoActual.includes("herrera") ? "selected" : ""}>Foto Dra. Camila Herrera</option>
                        <option value="img/demo/vet-female.jpg" ${fotoActual.includes("female") ? "selected" : ""}>Foto Femenina Genérica</option>
                        <option value="img/demo/vet-male.jpg" ${fotoActual.includes("male") ? "selected" : ""}>Foto Masculina Genérica</option>
                    </select>
                </div>
                <div class="admin-form-group">
                    <label for="edit-prof-estado">Estado</label>
                    <select id="edit-prof-estado" class="admin-form-control" required>
                        <option value="activo" ${isActivo ? "selected" : ""}>Activo</option>
                        <option value="inactivo" ${!isActivo ? "selected" : ""}>Inactivo</option>
                    </select>
                </div>
            </div>
            <div class="admin-form-group">
                <label for="edit-prof-bio">Descripción profesional / Biografía</label>
                <textarea id="edit-prof-bio" class="admin-form-control" rows="3">${escapeHtml(p.biografia || "")}</textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-edit-prof" class="admin-btn admin-btn-primary">Guardar cambios</button>
    `;

  const nombreProf =
    `${p.nombre || ""} ${p.apellido || ""}`.trim() ||
    p.nombre_completo ||
    p.especialidad ||
    "Médico Veterinario";
  openModal(`Editar Profesional — ${nombreProf}`, bodyHtml, footerHtml);
}

async function handleSaveEditProfessional(e, id_profesional) {
  e.preventDefault();
  const expVal = document.getElementById("edit-prof-exp")
    ? document.getElementById("edit-prof-exp").value.trim()
    : "";
  const payload = {
    nombre: document.getElementById("edit-prof-nombre")
      ? document.getElementById("edit-prof-nombre").value.trim()
      : undefined,
    apellido: document.getElementById("edit-prof-apellido")
      ? document.getElementById("edit-prof-apellido").value.trim()
      : undefined,
    especialidad: document.getElementById("edit-prof-esp").value.trim(),
    experiencia_anos: expVal !== "" ? parseInt(expVal, 10) : null,
    universidad: document.getElementById("edit-prof-uni")
      ? document.getElementById("edit-prof-uni").value.trim()
      : "",
    foto_url: document.getElementById("edit-prof-foto")
      ? document.getElementById("edit-prof-foto").value.trim()
      : "",
    nro_colegiatura: document.getElementById("edit-prof-mat").value.trim(),
    matricula_profesional: document
      .getElementById("edit-prof-mat")
      .value.trim(),
    biografia: document.getElementById("edit-prof-bio")
      ? document.getElementById("edit-prof-bio").value.trim()
      : "",
    estado: document.getElementById("edit-prof-estado").value,
  };

  try {
    await ApiService.updateProfessional(id_profesional, payload);
    closeModal();
    showToast("Profesional actualizado con éxito", "success");
    await cargarProfesionales();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible actualizar los datos del profesional.";
    showToast(errorMsg, "error");
  }
}

async function toggleProfessionalStatus(id_profesional) {
  const p = AdminUI.activeData.profesionales.find(
    (item) => String(item.id_profesional || item.id) === String(id_profesional),
  );
  const currentEstado = p
    ? String(p.estado || (p.activo ? "activo" : "inactivo"))
        .toLowerCase()
        .trim()
    : "inactivo";
  const newEstado = currentEstado === "activo" ? "inactivo" : "activo";

  if (newEstado === "inactivo") {
    let totalCitas = 0;
    try {
      const checkRes = await ApiService.getProfessionals({
        id: id_profesional,
        check_citas: 1,
      });
      totalCitas =
        checkRes && typeof checkRes.total_citas !== "undefined"
          ? Number(checkRes.total_citas)
          : 0;
    } catch (err) {
      showToast(
        "No fue posible verificar las citas futuras. El estado no fue modificado.",
        "error",
      );
      return;
    }

    if (totalCitas > 0) {
      const nombreProf = p
        ? `${p.nombre || ""} ${p.apellido || ""}`.trim() ||
          `Profesional #${id_profesional}`
        : `Profesional #${id_profesional}`;
      const bodyHtml = `
        <div style="padding: 10px 0;">
          <p style="font-size: 1rem; color: var(--color-sumi); margin-bottom: 8px; font-weight: 600;">
            ¿Deseas desactivar este profesional?
          </p>
          <p style="font-size: 0.9rem; color: var(--color-muted); line-height: 1.5;">
            Este profesional tiene <strong>${totalCitas} ${totalCitas === 1 ? "cita futura pendiente" : "citas futuras pendientes"}</strong>. Si lo desactivas, dejará de estar disponible para nuevas reservas, pero las citas existentes se conservarán intactas en el sistema.
          </p>
        </div>
      `;
      const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="button" class="admin-btn admin-btn-primary" style="background:var(--color-vermilion);border-color:var(--color-vermilion);color:#fff" onclick="executeToggleProfessionalStatus('${escapeHtml(id_profesional)}', 'inactivo')">Sí, desactivar</button>
      `;
      openModal(
        `Desactivar Profesional: ${escapeHtml(nombreProf)}`,
        bodyHtml,
        footerHtml,
      );
      return;
    }
  }

  await executeToggleProfessionalStatus(id_profesional, newEstado);
}

async function executeToggleProfessionalStatus(id_profesional, newEstado) {
  closeModal();
  try {
    await ApiService.updateProfessional(id_profesional, { estado: newEstado });
    showToast(
      `Profesional ${newEstado === "activo" ? "activado" : "desactivado"} con éxito`,
      "info",
    );
    await cargarProfesionales();
  } catch (err) {
    showToast(
      "No fue posible cambiar el estado del profesional en el servidor.",
      "error",
    );
  }
}

// ── Modales de Servicios (tabla: servicios) ─────────────────────────────────
function openNewServiceModal() {
  const bodyHtml = `
        <form id="form-new-serv" onsubmit="handleSaveNewService(event)">
            <div class="admin-form-group">
                <label for="new-serv-nombre">Nombre del Servicio</label>
                <input type="text" id="new-serv-nombre" class="admin-form-control" required placeholder="Ej: Ecografia Abdominal">
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-serv-precio">Precio ($)</label>
                    <input type="number" id="new-serv-precio" class="admin-form-control" required placeholder="45000">
                </div>
                <div class="admin-form-group">
                    <label for="new-serv-duracion">Duracion (minutos)</label>
                    <input type="number" id="new-serv-duracion" class="admin-form-control" required placeholder="30">
                </div>
            </div>

            <div class="admin-form-group">
                <label for="new-serv-desc">Descripcion</label>
                <textarea id="new-serv-desc" class="admin-form-control" rows="3" placeholder="Detalles del servicio veterinario..."></textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-new-serv" class="admin-btn admin-btn-primary">Guardar servicio</button>
    `;

  openModal("Nuevo Servicio Veterinario", bodyHtml, footerHtml);
}

async function handleSaveNewService(e) {
  e.preventDefault();
  const payload = {
    nombre: document.getElementById("new-serv-nombre").value.trim(),
    precio: parseFloat(document.getElementById("new-serv-precio").value) || 0,
    duracion_minutos:
      parseInt(document.getElementById("new-serv-duracion").value, 10) || 30,
    descripcion: document.getElementById("new-serv-desc").value.trim(),
    estado: "activo",
  };

  try {
    await ApiService.createService(payload);
    closeModal();
    showToast("Servicio agregado al catalogo", "success");
    await cargarServicios();
  } catch (err) {
    showToast("No fue posible registrar el servicio en el servidor.", "error");
  }
}

function openEditServiceModal(id) {
  const s = AdminUI.activeData.servicios.find(
    (item) => String(item.id_servicio || item.id) === String(id),
  );
  if (!s) return;

  const servId = s.id_servicio || s.id;
  const estadoServ = String(s.estado || "")
    .toLowerCase()
    .trim();
  const isActivo =
    estadoServ === "activo" ||
    s.activo === 1 ||
    s.activo === true ||
    s.activo === "1";

  const bodyHtml = `
        <form id="form-edit-serv" onsubmit="handleSaveEditService(event, '${escapeHtml(servId)}')">
            <div class="admin-form-group">
                <label for="edit-serv-nombre">Nombre del Servicio</label>
                <input type="text" id="edit-serv-nombre" class="admin-form-control" value="${escapeHtml(s.nombre_servicio || s.nombre || "")}" required>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-serv-precio">Precio ($)</label>
                    <input type="number" id="edit-serv-precio" class="admin-form-control" value="${escapeHtml(Math.round(Number(s.precio || 0)))}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-serv-duracion">Duracion (minutos)</label>
                    <input type="number" id="edit-serv-duracion" class="admin-form-control" value="${escapeHtml(s.duracion_minutos || s.duracion || "30")}" required>
                </div>
            </div>

            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-serv-estado">Estado del Servicio</label>
                    <select id="edit-serv-estado" class="admin-form-control" required>
                        <option value="activo" ${isActivo ? "selected" : ""}>Activo</option>
                        <option value="inactivo" ${!isActivo ? "selected" : ""}>Inactivo</option>
                    </select>
                </div>
            </div>

            <div class="admin-form-group">
                <label for="edit-serv-desc">Descripcion</label>
                <textarea id="edit-serv-desc" class="admin-form-control" rows="3">${escapeHtml(s.descripcion || "")}</textarea>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-edit-serv" class="admin-btn admin-btn-primary">Guardar cambios</button>
    `;

  openModal(
    `Editar Servicio — ${s.nombre_servicio || s.nombre || "Servicio"}`,
    bodyHtml,
    footerHtml,
  );
}

async function handleSaveEditService(e, id_servicio) {
  e.preventDefault();
  const payload = {
    nombre_servicio: document.getElementById("edit-serv-nombre").value.trim(),
    nombre: document.getElementById("edit-serv-nombre").value.trim(),
    precio: parseFloat(document.getElementById("edit-serv-precio").value) || 0,
    duracion_minutos:
      parseInt(document.getElementById("edit-serv-duracion").value, 10) || 30,
    duracion:
      parseInt(document.getElementById("edit-serv-duracion").value, 10) || 30,
    descripcion: document.getElementById("edit-serv-desc").value.trim(),
    estado: document.getElementById("edit-serv-estado").value,
  };

  try {
    await ApiService.updateService(id_servicio, payload);
    closeModal();
    showToast("Servicio actualizado con exito", "success");
    await cargarServicios();
  } catch (err) {
    showToast("No fue posible actualizar el servicio en el servidor.", "error");
  }
}

async function toggleServiceStatus(id_servicio) {
  const s = AdminUI.activeData.servicios.find(
    (item) => String(item.id_servicio || item.id) === String(id_servicio),
  );
  const currentEstado = s
    ? String(s.estado || (s.activo ? "activo" : "inactivo"))
        .toLowerCase()
        .trim()
    : "inactivo";
  const newEstado = currentEstado === "activo" ? "inactivo" : "activo";

  if (newEstado === "inactivo") {
    let totalCitas = 0;
    try {
      const checkRes = await ApiService.getServices({
        id: id_servicio,
        check_citas: 1,
      });
      totalCitas =
        checkRes && typeof checkRes.total_citas !== "undefined"
          ? Number(checkRes.total_citas)
          : 0;
    } catch (err) {
      showToast(
        "No fue posible verificar las citas futuras. El estado no fue modificado.",
        "error",
      );
      return;
    }

    if (totalCitas > 0) {
      const nombreServicio = s
        ? s.nombre_servicio || s.nombre || `Servicio #${id_servicio}`
        : `Servicio #${id_servicio}`;
      const bodyHtml = `
        <div style="padding: 10px 0;">
          <p style="font-size: 1rem; color: var(--color-sumi); margin-bottom: 8px; font-weight: 600;">
            ¿Deseas desactivar este servicio?
          </p>
          <p style="font-size: 0.9rem; color: var(--color-muted); line-height: 1.5;">
            Este servicio tiene <strong>${totalCitas} ${totalCitas === 1 ? "cita futura pendiente" : "citas futuras pendientes"}</strong>. Si lo desactivas, dejará de estar disponible para nuevas reservas, pero las citas existentes se conservarán intactas en el sistema.
          </p>
        </div>
      `;
      const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="button" class="admin-btn admin-btn-primary" style="background:var(--color-vermilion);border-color:var(--color-vermilion);color:#fff" onclick="executeToggleServiceStatus('${escapeHtml(id_servicio)}', 'inactivo')">Sí, desactivar</button>
      `;
      openModal(
        `Desactivar Servicio: ${escapeHtml(nombreServicio)}`,
        bodyHtml,
        footerHtml,
      );
      return;
    }
  }

  await executeToggleServiceStatus(id_servicio, newEstado);
}

async function executeToggleServiceStatus(id_servicio, newEstado) {
  closeModal();
  try {
    await ApiService.updateService(id_servicio, { estado: newEstado });
    showToast(
      `Servicio ${newEstado === "activo" ? "activado" : "desactivado"} con éxito`,
      "info",
    );
    await cargarServicios();
  } catch (err) {
    showToast(
      "No fue posible cambiar el estado del servicio en el servidor.",
      "error",
    );
  }
}

// ── Modales de Horarios (tabla: horarios) (RF-10) ──────────────────────────
async function openNewScheduleModal() {
  if (
    !AdminUI.activeData.profesionales ||
    AdminUI.activeData.profesionales.length === 0
  ) {
    try {
      const rawProfs = await ApiService.getProfessionals();
      AdminUI.activeData.profesionales = ensureArray(rawProfs);
    } catch (e) {
      AdminUI.activeData.profesionales = [];
    }
  }

  const activeProfs = (AdminUI.activeData.profesionales || []).filter(
    (p) => String(p.estado || "").toLowerCase() === "activo" || p.activo == 1,
  );

  const diasSemana = [
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
    "Domingo",
  ];

  let profOptionsHtml = "";
  if (activeProfs.length > 0) {
    profOptionsHtml = activeProfs
      .map((p) => {
        const pId = p.id_profesional || p.id;
        const pNom =
          `${p.nombre || ""} ${p.apellido || ""}`.trim() || `Dr. #${pId}`;
        return `<option value="${escapeHtml(pId)}">${escapeHtml(pNom)} (${escapeHtml(p.especialidad || "Veterinario")})</option>`;
      })
      .join("");
  }

  const bodyHtml = `
    <form id="form-new-sched" onsubmit="handleSaveNewSchedule(event)">
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="new-sched-prof">Profesional médico <span style="color:var(--color-vermilion)">*</span></label>
          ${
            activeProfs.length > 0
              ? `
              <select id="new-sched-prof" class="admin-form-control" required>
                <option value="">Seleccione profesional...</option>
                ${profOptionsHtml}
              </select>
              `
              : `
              <div style="padding:10px;background:var(--color-gold-soft);color:var(--color-gold-dark);border-radius:var(--radius-sm);font-size:0.82rem;">
                No hay profesionales activos disponibles para asignar horarios.
              </div>
              `
          }
        </div>
        <div class="admin-form-group">
          <label for="new-sched-dia">Día de la semana <span style="color:var(--color-vermilion)">*</span></label>
          <select id="new-sched-dia" class="admin-form-control" required ${activeProfs.length === 0 ? "disabled" : ""}>
            ${diasSemana.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="new-sched-inicio">Hora de apertura <span style="color:var(--color-vermilion)">*</span></label>
          <input type="time" id="new-sched-inicio" class="admin-form-control" value="09:00" required ${activeProfs.length === 0 ? "disabled" : ""}>
        </div>
        <div class="admin-form-group">
          <label for="new-sched-fin">Hora de cierre <span style="color:var(--color-vermilion)">*</span></label>
          <input type="time" id="new-sched-fin" class="admin-form-control" value="13:00" required ${activeProfs.length === 0 ? "disabled" : ""}>
        </div>
      </div>

      <div class="admin-form-group">
        <label for="new-sched-activo">Estado inicial</label>
        <select id="new-sched-activo" class="admin-form-control" ${activeProfs.length === 0 ? "disabled" : ""}>
          <option value="1" selected>Abierto (Activo)</option>
          <option value="0">Cerrado (Inactivo)</option>
        </select>
      </div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
    ${
      activeProfs.length > 0
        ? `<button type="submit" form="form-new-sched" class="admin-btn admin-btn-primary">Crear horario</button>`
        : `<button type="button" class="admin-btn admin-btn-primary" onclick="closeModal(); loadModule('profesionales')">Ir a Profesionales</button>`
    }
  `;

  openModal("Nuevo Horario de Atención", bodyHtml, footerHtml);
}

async function handleSaveNewSchedule(e) {
  e.preventDefault();
  const profSelect = document.getElementById("new-sched-prof");
  if (!profSelect || !profSelect.value) {
    showToast("Debe seleccionar un profesional médico activo.", "warning");
    return;
  }

  const horaInicio = document.getElementById("new-sched-inicio").value;
  const horaFin = document.getElementById("new-sched-fin").value;

  if (horaInicio >= horaFin) {
    showToast(
      "La hora de apertura debe ser estrictamente anterior a la hora de cierre.",
      "warning",
    );
    return;
  }

  const payload = {
    id_profesional: parseInt(profSelect.value, 10),
    dia_semana: document.getElementById("new-sched-dia").value,
    hora_inicio: horaInicio,
    hora_fin: horaFin,
    activo: parseInt(document.getElementById("new-sched-activo").value, 10),
  };

  try {
    await ApiService.createSchedule(payload);
    closeModal();
    showToast("Horario registrado exitosamente", "success");
    await cargarHorarios();
  } catch (err) {
    const msg =
      err && err.message ? err.message : "No fue posible registrar el horario.";
    showToast(msg, "error");
  }
}

async function openEditScheduleModal(id) {
  const h = AdminUI.activeData.horarios.find(
    (item) => String(item.id_horario || item.id) === String(id),
  );
  if (!h) return;

  if (
    !AdminUI.activeData.profesionales ||
    AdminUI.activeData.profesionales.length === 0
  ) {
    try {
      const rawProfs = await ApiService.getProfessionals();
      AdminUI.activeData.profesionales = ensureArray(rawProfs);
    } catch (e) {
      AdminUI.activeData.profesionales = [];
    }
  }
  const profesionales = AdminUI.activeData.profesionales || [];

  const idHorario = h.id_horario || h.id;
  const diaActual = h.dia_semana || "Lunes";
  const isActivo =
    Number(h.activo) === 1 || h.activo === true || h.activo === "1";
  const horaInicioVal = String(
    h.hora_inicio || h.hora_apertura || "09:00",
  ).slice(0, 5);
  const horaFinVal = String(h.hora_fin || h.hora_cierre || "13:00").slice(0, 5);

  const diasSemana = [
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
    "Domingo",
  ];

  const bodyHtml = `
    <form id="form-edit-sched" onsubmit="handleSaveEditSchedule(event, '${escapeHtml(idHorario)}')">
      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="edit-sched-prof">Profesional asignado <span style="color:var(--color-vermilion)">*</span></label>
          <select id="edit-sched-prof" class="admin-form-control" required>
            ${profesionales
              .map((p) => {
                const pId = p.id_profesional || p.id;
                const isSelected = Number(pId) === Number(h.id_profesional);
                const pNom =
                  `${p.nombre || ""} ${p.apellido || ""}`.trim() ||
                  p.email ||
                  `Prof #${pId}`;
                return `<option value="${escapeHtml(pId)}" ${isSelected ? "selected" : ""}>${escapeHtml(pNom)} (${escapeHtml(p.especialidad || "Veterinario")})</option>`;
              })
              .join("")}
          </select>
        </div>
        <div class="admin-form-group">
          <label for="edit-sched-dia">Día de la semana <span style="color:var(--color-vermilion)">*</span></label>
          <select id="edit-sched-dia" class="admin-form-control" required>
            ${diasSemana.map((d) => `<option value="${escapeHtml(d)}" ${d.toLowerCase() === diaActual.toLowerCase() ? "selected" : ""}>${escapeHtml(d)}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="admin-form-row">
        <div class="admin-form-group">
          <label for="edit-sched-inicio">Hora de apertura <span style="color:var(--color-vermilion)">*</span></label>
          <input type="time" id="edit-sched-inicio" class="admin-form-control" value="${escapeHtml(horaInicioVal)}" required>
        </div>
        <div class="admin-form-group">
          <label for="edit-sched-fin">Hora de cierre <span style="color:var(--color-vermilion)">*</span></label>
          <input type="time" id="edit-sched-fin" class="admin-form-control" value="${escapeHtml(horaFinVal)}" required>
        </div>
      </div>

      <div class="admin-form-group">
        <label for="edit-sched-activo">Estado de atención</label>
        <select id="edit-sched-activo" class="admin-form-control">
          <option value="1" ${isActivo ? "selected" : ""}>Abierto (Activo)</option>
          <option value="0" ${!isActivo ? "selected" : ""}>Cerrado (Inactivo)</option>
        </select>
      </div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
    <button type="submit" form="form-edit-sched" class="admin-btn admin-btn-primary">Guardar cambios</button>
  `;

  openModal(`Editar Horario — ${diaActual}`, bodyHtml, footerHtml);
}

async function handleSaveEditSchedule(e, id_horario) {
  e.preventDefault();
  const horaInicio = document.getElementById("edit-sched-inicio").value;
  const horaFin = document.getElementById("edit-sched-fin").value;

  if (horaInicio >= horaFin) {
    showToast(
      "La hora de apertura debe ser estrictamente anterior a la hora de cierre.",
      "warning",
    );
    return;
  }

  const payload = {
    dia_semana: document.getElementById("edit-sched-dia").value,
    id_profesional: parseInt(
      document.getElementById("edit-sched-prof").value,
      10,
    ),
    hora_inicio: horaInicio,
    hora_fin: horaFin,
    activo: parseInt(document.getElementById("edit-sched-activo").value, 10),
  };

  try {
    await ApiService.updateSchedule(id_horario, payload);
    closeModal();
    showToast("Horario actualizado correctamente", "success");
    await cargarHorarios();
  } catch (err) {
    const msg =
      err && err.message
        ? err.message
        : "No fue posible actualizar el horario.";
    showToast(msg, "error");
  }
}

async function toggleDayStatus(id_horario) {
  const h = AdminUI.activeData.horarios.find(
    (item) => String(item.id_horario || item.id) === String(id_horario),
  );
  const currentActivo = h ? Number(h.activo) === 1 || h.activo === true : true;
  const newActivo = currentActivo ? 0 : 1;

  try {
    await ApiService.toggleScheduleStatus(id_horario, newActivo);
    showToast(
      `Horario cambiado a ${newActivo ? '"Abierto"' : '"Cerrado"'}`,
      "info",
    );
    await cargarHorarios();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible cambiar el estado del horario en el servidor.";
    showToast(errorMsg, "error");
  }
}

function confirmDeleteSchedule(id_horario) {
  const h = AdminUI.activeData.horarios.find(
    (item) => String(item.id_horario || item.id) === String(id_horario),
  );
  const dia = h ? h.dia_semana : "este día";
  const prof = h ? h.nombre_profesional : "el profesional";

  const bodyHtml = `
    <div style="padding: 10px 0;">
      <p style="font-size: 1rem; color: var(--color-sumi); margin-bottom: 8px;">
        ¿Deseas eliminar este horario de atención?
      </p>
      <p style="font-size: 0.88rem; color: var(--color-muted);">
        Turno de <strong>${escapeHtml(prof)}</strong> para el día <strong>${escapeHtml(dia)}</strong>. Esta acción eliminará el registro permanentemente de la base de datos.
      </p>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
    <button type="button" class="admin-btn" style="background:var(--color-vermilion);color:#fff" onclick="executeDeleteSchedule('${escapeHtml(id_horario)}')">
      Eliminar horario
    </button>
  `;

  openModal("Confirmar Eliminación", bodyHtml, footerHtml);
}

async function executeDeleteSchedule(id_horario) {
  try {
    await ApiService.deleteSchedule(id_horario);
    closeModal();
    showToast("Horario eliminado correctamente", "info");
    await cargarHorarios();
  } catch (err) {
    const msg =
      err && err.message ? err.message : "No fue posible eliminar el horario.";
    showToast(msg, "error");
  }
}

function saveSchedulesChanges() {
  showToast("Sincronizando horarios...", "info");
  cargarHorarios();
}

// ── Modales de Usuarios (tabla: usuarios) ──────────────────────────────────
function openNewUserModal() {
  const bodyHtml = `
        <form id="form-new-usr" onsubmit="handleSaveNewUser(event)">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-usr-nombre">Nombre</label>
                    <input type="text" id="new-usr-nombre" class="admin-form-control" required placeholder="Ej: Patricia">
                </div>
                <div class="admin-form-group">
                    <label for="new-usr-apellido">Apellido</label>
                    <input type="text" id="new-usr-apellido" class="admin-form-control" required placeholder="Ej: Morales">
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-usr-correo">Correo electronico</label>
                    <input type="email" id="new-usr-correo" class="admin-form-control" required placeholder="usuario@petland.cl">
                </div>
                <div class="admin-form-group">
                    <label for="new-usr-pass">Contraseña inicial</label>
                    <input type="password" id="new-usr-pass" class="admin-form-control" required minlength="8" maxlength="128" placeholder="Mín. 8 caracteres (mayús, minús, núm, símb)">
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="new-usr-rut">RUT</label>
                    <input type="text" id="new-usr-rut" class="admin-form-control" required placeholder="Ej: 12.345.678-9">
                </div>
                <div class="admin-form-group">
                    <label for="new-usr-rol">Rol asignado</label>
                    <select id="new-usr-rol" class="admin-form-control" required>
                        <option value="Recepcionista" selected>Recepcionista</option>
                        <option value="Veterinario">Veterinario</option>
                    </select>
                </div>
            </div>
            <div class="admin-form-group">
                <label for="new-usr-tel">Telefono</label>
                <input type="tel" id="new-usr-tel" class="admin-form-control" placeholder="+56 9 1234 5678">
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-new-usr" class="admin-btn admin-btn-primary">Crear usuario</button>
    `;

  openModal("Crear Usuario del Sistema", bodyHtml, footerHtml);
}

async function handleSaveNewUser(e) {
  e.preventDefault();
  const rutVal = document.getElementById("new-usr-rut")
    ? document.getElementById("new-usr-rut").value.trim()
    : "";

  if (!rutVal) {
    showToast("El RUT es obligatorio.", "error");
    return;
  }

  const passVal = document.getElementById("new-usr-pass")
    ? document.getElementById("new-usr-pass").value
    : "";

  if (!passVal || passVal.trim() === "") {
    showToast("La contraseña es obligatoria y no puede estar vacía ni compuesta solo por espacios.", "error");
    return;
  }

  if (passVal.length < 8 || passVal.length > 128) {
    showToast("La contraseña debe tener entre 8 y 128 caracteres.", "error");
    return;
  }

  if (!/[A-Z]/.test(passVal) || !/[a-z]/.test(passVal) || !/[0-9]/.test(passVal) || !/[^A-Za-z0-9]/.test(passVal)) {
    showToast("La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un carácter especial.", "error");
    return;
  }

  const payload = {
    nombre: document.getElementById("new-usr-nombre").value.trim(),
    apellido: document.getElementById("new-usr-apellido").value.trim(),
    rut: rutVal,
    email: document.getElementById("new-usr-correo").value.trim(),
    password: passVal,
    rol: document.getElementById("new-usr-rol").value,
    telefono:
      document.getElementById("new-usr-tel").value.trim() || "+56 9 0000 0000",
    activo: 1,
  };

  try {
    await ApiService.createUser(payload);
    closeModal();
    showToast("Usuario creado exitosamente", "success");
    await cargarUsuarios();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible crear el usuario en el servidor.";
    showToast(errorMsg, "error");
  }
}

function openEditUserModal(id) {
  const u = AdminUI.activeData.usuarios.find(
    (user) => String(user.id_usuario || user.id) === String(id),
  );
  if (!u) return;

  const isTargetAdmin = u.rol === "Administrador" || Number(u.id_rol) === 1;
  const roleSelectHtml = isTargetAdmin
    ? `<select id="edit-usr-rol" class="admin-form-control" disabled title="El rol de Administrador no puede ser modificado por seguridad">
         <option value="Administrador" selected>Administrador</option>
       </select>`
    : `<select id="edit-usr-rol" class="admin-form-control" required>
         <option value="Recepcionista" ${u.rol === "Recepcionista" || Number(u.id_rol) === 2 ? "selected" : ""}>Recepcionista</option>
         <option value="Veterinario" ${u.rol === "Veterinario" || Number(u.id_rol) === 3 ? "selected" : ""}>Veterinario</option>
         <option value="Cliente" ${u.rol === "Cliente" || Number(u.id_rol) === 4 ? "selected" : ""}>Cliente</option>
       </select>`;

  const usrId = u.id_usuario || u.id;
  const bodyHtml = `
        <form id="form-edit-usr" onsubmit="handleSaveEditUser(event, '${escapeHtml(usrId)}')">
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-usr-nombre">Nombre</label>
                    <input type="text" id="edit-usr-nombre" class="admin-form-control" value="${escapeHtml(u.nombre || "")}" required>
                </div>
                <div class="admin-form-group">
                    <label for="edit-usr-apellido">Apellido</label>
                    <input type="text" id="edit-usr-apellido" class="admin-form-control" value="${escapeHtml(u.apellido || "")}" required>
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-usr-rut">RUT</label>
                    <input type="text" id="edit-usr-rut" class="admin-form-control" value="${escapeHtml(u.rut || "")}" required placeholder="12.345.678-9">
                </div>
                <div class="admin-form-group">
                    <label for="edit-usr-correo">Correo electronico</label>
                    <input type="email" id="edit-usr-correo" class="admin-form-control" value="${escapeHtml(u.email || u.correo || "")}" required>
                </div>
            </div>
            <div class="admin-form-row">
                <div class="admin-form-group">
                    <label for="edit-usr-rol">Rol asignado</label>
                    ${roleSelectHtml}
                </div>
                <div class="admin-form-group">
                    <label for="edit-usr-tel">Telefono</label>
                    <input type="tel" id="edit-usr-tel" class="admin-form-control" value="${escapeHtml(u.telefono || "")}">
                </div>
            </div>
            <div class="admin-form-group">
                <label for="edit-usr-estado">Estado de cuenta</label>
                <select id="edit-usr-estado" class="admin-form-control" required>
                    <option value="activo" ${u.estado === "activo" ? "selected" : ""}>Activo</option>
                    <option value="inactivo" ${u.estado === "inactivo" ? "selected" : ""}>Inactivo</option>
                    <option value="bloqueado" ${u.estado === "bloqueado" ? "selected" : ""}>Bloqueado</option>
                </select>
            </div>
        </form>
    `;

  const footerHtml = `
        <button type="button" class="admin-btn admin-btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" form="form-edit-usr" class="admin-btn admin-btn-primary">Guardar cambios</button>
    `;

  const nombreUsr =
    `${u.nombre || ""} ${u.apellido || ""}`.trim() || u.email || "Usuario";
  openModal(`Editar Usuario — ${nombreUsr}`, bodyHtml, footerHtml);
}

async function handleSaveEditUser(e, id_usuario) {
  e.preventDefault();
  const rolSelectElem = document.getElementById("edit-usr-rol");
  const payload = {
    nombre: document.getElementById("edit-usr-nombre").value.trim(),
    apellido: document.getElementById("edit-usr-apellido").value.trim(),
    rut: document.getElementById("edit-usr-rut")
      ? document.getElementById("edit-usr-rut").value.trim()
      : "",
    email: document.getElementById("edit-usr-correo").value.trim(),
    telefono: document.getElementById("edit-usr-tel").value.trim(),
    estado: document.getElementById("edit-usr-estado").value,
  };

  if (rolSelectElem && !rolSelectElem.disabled) {
    payload.rol = rolSelectElem.value;
  }

  try {
    await ApiService.updateUser(id_usuario, payload);
    closeModal();
    showToast("Usuario actualizado con exito", "success");
    await cargarUsuarios();
  } catch (err) {
    const errorMsg =
      err && err.message
        ? err.message
        : "No fue posible actualizar el usuario en el servidor.";
    showToast(errorMsg, "error");
  }
}

async function toggleUserStatus(id_usuario, button = null) {
  let u = (AdminUI.activeData.usuarios || []).find(
    (user) => String(user.id_usuario || user.id) === String(id_usuario),
  );
  if (!u && AdminUI.activeData.clientes) {
    const cl = AdminUI.activeData.clientes.find(
      (c) =>
        String(c.id_usuario) === String(id_usuario) ||
        String(c.id_cliente || c.id) === String(id_usuario),
    );
    if (cl) u = cl;
  }

  const currentEstado = u
    ? String(u.estado || "")
        .toLowerCase()
        .trim()
    : "inactivo";
  const isActivo = currentEstado === "activo";
  const newActivo = isActivo ? 0 : 1;

  if (button) button.disabled = true;
  try {
    await ApiService.toggleUserStatus(id_usuario, newActivo);
    showToast(
      `Usuario ${newActivo ? "activado" : "desactivado"} con éxito`,
      "success",
    );
    await cargarUsuarios();
    if (
      typeof cargarClientes === "function" &&
      AdminUI.currentModule === "clientes"
    ) {
      await cargarClientes();
    }
  } catch (err) {
    console.error("Error al cambiar el estado del usuario:", err);
    showToast(
      err && err.message
        ? err.message
        : "No fue posible cambiar el estado del usuario en el servidor.",
      "error",
    );
  } finally {
    if (button) button.disabled = false;
  }
}

// ==========================================================================
// 11. Busqueda y Filtros en Tiempo Real
// ==========================================================================

function handleGlobalSearchKeydown(e, inputElement) {
  if (e.key === "Enter") {
    e.preventDefault();
    const input =
      inputElement || document.getElementById("admin-global-search-input");
    const rawVal = (input ? input.value : "").trim();
    if (!rawVal) return;

    const val = rawVal
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    let targetModule = null;

    if (
      val === "cita" ||
      val === "citas" ||
      val === "agend" ||
      val === "agenda" ||
      val === "turno" ||
      val === "turnos"
    ) {
      targetModule = "citas";
    } else if (
      val === "cliente" ||
      val === "clientes" ||
      val === "tutor" ||
      val === "tutores" ||
      val === "directorio"
    ) {
      targetModule = "clientes";
    } else if (
      val === "mascota" ||
      val === "mascotas" ||
      val === "paciente" ||
      val === "pacientes" ||
      val === "perro" ||
      val === "gato" ||
      val === "animal"
    ) {
      targetModule = "mascotas";
    } else if (
      val === "profesional" ||
      val === "profesionales" ||
      val === "veterinario" ||
      val === "veterinarios" ||
      val === "medico" ||
      val === "medicos" ||
      val === "doctor" ||
      val === "equipo"
    ) {
      targetModule = "profesionales";
    } else if (
      val === "servicio" ||
      val === "servicios" ||
      val === "catalogo" ||
      val === "precio" ||
      val === "precios" ||
      val === "tarifa" ||
      val === "tarifas" ||
      val === "prestacion"
    ) {
      targetModule = "servicios";
    } else if (
      val === "horario" ||
      val === "horarios" ||
      val === "disponibilidad" ||
      val === "atencion"
    ) {
      targetModule = "horarios";
    } else if (
      val === "usuario" ||
      val === "usuarios" ||
      val === "seguridad" ||
      val === "rol" ||
      val === "roles" ||
      val === "cuenta" ||
      val === "cuentas" ||
      val === "acceso"
    ) {
      targetModule = "usuarios";
    } else if (
      val === "opinion" ||
      val === "opiniones" ||
      val === "testimonio" ||
      val === "testimonios" ||
      val === "resena" ||
      val === "resenas" ||
      val === "calidad"
    ) {
      targetModule = "opiniones";
    } else if (
      val === "mensaje" ||
      val === "mensajes" ||
      val === "contacto" ||
      val === "buzon" ||
      val === "inbox" ||
      val === "correo" ||
      val === "correos"
    ) {
      targetModule = "mensajes";
    } else if (
      val === "dash" ||
      val === "dashboard" ||
      val === "inicio" ||
      val === "panel" ||
      val === "resumen" ||
      val === "home"
    ) {
      targetModule = "dashboard";
    } else if (
      val === "reporte" ||
      val === "reportes" ||
      val === "metricas" ||
      val === "estadistica" ||
      val === "estadisticas"
    ) {
      targetModule = "reportes";
    } else if (
      val === "config" ||
      val === "configuracion" ||
      val === "sistema" ||
      val === "ajustes"
    ) {
      targetModule = "configuracion";
    }

    if (targetModule) {
      AdminUI.searchQuery = "";
      if (input) {
        input.value = "";
        input.blur();
      }
      loadModule(targetModule);
      const labelCapitalized =
        targetModule.charAt(0).toUpperCase() + targetModule.slice(1);
      showToast(`Navegando al modulo ${labelCapitalized}...`, "info");
    } else {
      // Busqueda en tiempo real dentro del modulo activo
      const currentMod = AdminUI.currentModule || "dashboard";
      const searchableModules = [
        "citas",
        "clientes",
        "mascotas",
        "profesionales",
        "servicios",
        "horarios",
        "usuarios",
        "opiniones",
        "mensajes",
      ];

      if (searchableModules.includes(currentMod)) {
        AdminUI.searchQuery = rawVal;
        const internalInput = document.getElementById(
          `input-search-${currentMod}`,
        );
        if (internalInput) {
          internalInput.value = rawVal;
        }
        handleTableSearch(rawVal, currentMod);
        showToast(`Filtrando "${rawVal}" en ${currentMod}...`, "info");
      } else {
        showToast(
          `No se encontro un modulo o filtro para "${rawVal}".`,
          "info",
        );
      }
    }
  }
}

function initGlobalSearch() {
  const input = document.getElementById("admin-global-search-input");
  if (!input) return;

  input.addEventListener("keydown", (e) => handleGlobalSearchKeydown(e, input));
}

let globalTableSearchFrameId = null;

function handleTableSearch(val, moduleName) {
  AdminUI.searchQuery = val;
  if (globalTableSearchFrameId) {
    cancelAnimationFrame(globalTableSearchFrameId);
  }
  globalTableSearchFrameId = requestAnimationFrame(() => {
    if (moduleName === "citas") {
      renderCitasRowsOnly();
    } else if (moduleName === "clientes") {
      renderClientesRowsOnly();
    } else if (moduleName === "mascotas") {
      renderMascotasRowsOnly();
    } else if (moduleName === "profesionales") {
      renderProfesionalesRowsOnly();
    } else if (moduleName === "usuarios") {
      renderUsuariosRowsOnly();
    } else if (moduleName === "servicios") {
      renderServiciosRowsOnly();
    } else if (moduleName === "horarios") {
      renderHorariosRowsOnly();
    } else if (moduleName === "opiniones") {
      renderOpinionesRowsOnly();
    } else if (moduleName === "solicitudes") {
      renderSolicitudesRowsOnly();
    } else if (moduleName === "productos") {
      renderProductosRowsOnly();
    } else if (moduleName === "mensajes") {
      renderMensajesRowsOnly();
    } else {
      loadModule(moduleName);
    }
  });
}

function handleFilterChange(filterKey, val, moduleName) {
  AdminUI.filters[filterKey] = val;
  if (moduleName === "citas") {
    renderCitasRowsOnly();
  } else if (moduleName === "solicitudes") {
    renderSolicitudesRowsOnly();
  } else if (moduleName === "productos") {
    renderProductosRowsOnly();
  } else if (moduleName === "mensajes") {
    renderMensajesRowsOnly();
  } else if (moduleName === "profesionales") {
    renderProfesionalesRowsOnly();
  } else {
    loadModule(moduleName);
  }
}

// ==========================================================================
// 12. Notificaciones y Toasts
// ==========================================================================
let adminContactPollingTimer = null;
let adminKnownMessageIds = new Set();
let adminKnownCitaIds = new Set();
let adminContactPollingInitialized = false;
let adminCitaPollingInitialized = false;

async function checkNewContactMessagesAdmin() {
  try {
    const [rawRes, dashData] = await Promise.all([
      ApiService.getMessages().catch(() => []),
      ApiService.getDashboard("hoy").catch(() => null),
    ]);
    const mensajes = ensureArray(rawRes);
    AdminUI.activeData.mensajes = mensajes;

    actualizarBadgeMensajesPendientes(mensajes);

    if (!adminContactPollingInitialized) {
      mensajes.forEach((m) => {
        const id = String(m.id_mensaje || m.id);
        if (id) adminKnownMessageIds.add(id);
      });
      adminContactPollingInitialized = true;
    } else {
      let newMessagesFound = [];
      mensajes.forEach((m) => {
        const id = String(m.id_mensaje || m.id);
        if (id && !adminKnownMessageIds.has(id)) {
          adminKnownMessageIds.add(id);
          newMessagesFound.push(m);
        }
      });

      if (newMessagesFound.length > 0) {
        newMessagesFound.forEach((newMsg) => {
          const asunto = newMsg.asunto
            ? escapeHtml(newMsg.asunto)
            : "Sin asunto";
          const remitente = newMsg.nombre
            ? escapeHtml(newMsg.nombre)
            : "Remitente";
          showToast(
            `🔔 Nuevo mensaje de contacto de ${remitente}: "${asunto}"`,
            "info",
          );
        });

        if (typeof fetchNotifications === "function") {
          fetchNotifications(true);
        }

        if (
          AdminUI.currentModule === "mensajes" &&
          document.getElementById("mensajes-table-body")
        ) {
          renderMensajesRowsOnly();
        }
      }
    }

    // Detección de Nuevas Citas para Admin (independientemente de id_usuario del profesional)
    if (dashData && dashData.data) {
      const actividad = ensureArray(
        dashData.data.actividad ||
          dashData.data.actividadReciente ||
          dashData.data.actividad_reciente,
      );
      if (!adminCitaPollingInitialized) {
        actividad.forEach((c) => {
          const cId = String(c.id_cita || c.id || "");
          if (cId) adminKnownCitaIds.add(cId);
        });
        adminCitaPollingInitialized = true;
      } else {
        let newCitasFound = [];
        actividad.forEach((c) => {
          const cId = String(c.id_cita || c.id || "");
          if (cId && !adminKnownCitaIds.has(cId)) {
            adminKnownCitaIds.add(cId);
            newCitasFound.push(c);
          }
        });

        if (newCitasFound.length > 0) {
          newCitasFound.forEach((nc) => {
            const vet = nc.profesional
              ? escapeHtml(nc.profesional)
              : "Médico Veterinario";
            const masc = nc.mascota ? escapeHtml(nc.mascota) : "Mascota";
            const srv = nc.servicio
              ? escapeHtml(nc.servicio)
              : "Consulta Médica";
            const fec = nc.fecha ? escapeHtml(nc.fecha) : "";
            showToast(
              `📅 Nueva cita agendada:\n${vet}\n${masc} · ${srv}${fec ? "\n" + fec : ""}`,
              "info",
            );
          });

          if (typeof fetchNotifications === "function") {
            fetchNotifications(true);
          }
        }
      }
    }
  } catch (e) {
    // Silencioso ante errores de red
  }
}

function startAdminContactMessagesPolling() {
  if (adminContactPollingTimer) return;
  checkNewContactMessagesAdmin();
  adminContactPollingTimer = setInterval(checkNewContactMessagesAdmin, 12000);
}
function initNotificationCenter() {
  const btn = document.getElementById("admin-btn-notifs");
  const popover = document.getElementById("admin-notif-popover");
  const btnReadAll = document.getElementById("admin-notif-btn-read-all");
  const btnAll = document.getElementById("admin-notif-btn-all");

  if (btn && popover) {
    btn.onclick = (e) => {
      e.stopPropagation();
      toggleNotifications();
    };

    if (btnReadAll) {
      btnReadAll.onclick = (e) => {
        e.stopPropagation();
        markAllNotificationsAsRead();
      };
    }

    const btnClearRead = document.getElementById("admin-notif-btn-clear-read");
    if (btnClearRead) {
      btnClearRead.onclick = (e) => {
        e.stopPropagation();
        confirmarLimpiarLeidas();
      };
    }

    if (btnAll) {
      btnAll.onclick = (e) => {
        e.stopPropagation();
        closeNotifications();
        if (typeof loadModule === "function") {
          loadModule("citas");
        } else {
          window.location.hash = "#citas";
        }
      };
    }

    document.addEventListener("click", (e) => {
      if (!popover.contains(e.target) && !btn.contains(e.target)) {
        closeNotifications();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && popover.classList.contains("open")) {
        closeNotifications();
      }
    });
  }
}

function showToast(message, type = "info") {
  const container = document.getElementById("admin-toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `admin-toast ${type}`;

  let iconSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
  if (type === "success") {
    iconSvg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg>';
  } else if (type === "error") {
    iconSvg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
  }

  toast.innerHTML = `
        <div class="admin-toast-icon">${iconSvg}</div>
        <span class="admin-toast-message">${escapeHtml(message)}</span>
    `;

  container.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateX(20px)";
    toast.style.transition = "all 0.25s ease";
    window.setTimeout(() => toast.remove(), 250);
  }, 3500);
}

// ── Exportación Global para Handlers Inline y Compatibilidad Universal ─────
window.handleAdminLogout = handleAdminLogout;
window.verificarSesionAdmin = verificarSesionAdmin;
window.navegarASeccion = navegarASeccion;
window.cargarSeccion = navegarASeccion;
window.mostrarSeccion = navegarASeccion;
window.renderizarSeccion = navegarASeccion;
window.cambiarSeccionAdmin = navegarASeccion;
window.loadModule = loadModule;
window.closeModal = closeModal;
window.executeToggleServiceStatus = executeToggleServiceStatus;
window.executeToggleProfessionalStatus = executeToggleProfessionalStatus;
window.cargarDashboard = cargarDashboard;
window.cargarCitas = cargarCitas;
window.limpiarFiltrosCitasAdmin = limpiarFiltrosCitasAdmin;
window.cargarClientes = cargarClientes;
window.cargarMascotas = cargarMascotas;
window.cargarProfesionales = cargarProfesionales;
window.cargarServicios = cargarServicios;
window.cargarHorarios = cargarHorarios;
window.cargarUsuarios = cargarUsuarios;
window.cargarSolicitudesReposicion = cargarSolicitudesReposicion;
window.cargarModuloInventario = cargarModuloInventario;
window.cargarCatalogoProductos = cargarCatalogoProductos;
window.switchInventarioSubtab = switchInventarioSubtab;
window.renderInventarioSubtabsHtml = renderInventarioSubtabsHtml;
window.renderProductosRowsOnly = renderProductosRowsOnly;
window.filtrarProductosLocal = filtrarProductosLocal;
window.renderProductoRowHtml = renderProductoRowHtml;
window.limpiarFiltrosProductos = limpiarFiltrosProductos;
window.openModalVerLoteAdmin = openModalVerLoteAdmin;
window.openNewProductModal = openNewProductModal;
window.handleSaveNewProduct = handleSaveNewProduct;
window.openEditProductModal = openEditProductModal;
window.handleSaveEditProduct = handleSaveEditProduct;
window.confirmToggleProductStatus = confirmToggleProductStatus;
window.openHistorialProductoAdmin = confirmToggleProductStatus;
window.renderSolicitudesRowsOnly = renderSolicitudesRowsOnly;
window.openSolicitudDetailsModal = openSolicitudDetailsModal;
window.abrirConfirmacionAprobarSolicitud = abrirConfirmacionAprobarSolicitud;
window.abrirConfirmacionRechazarSolicitud = abrirConfirmacionRechazarSolicitud;
window.ejecutarResolucionSolicitud = ejecutarResolucionSolicitud;
window.limpiarFiltrosSolicitudes = limpiarFiltrosSolicitudes;
window.solicitudCoincideConBusqueda = solicitudCoincideConBusqueda;
window.filtrarSolicitudesLocal = filtrarSolicitudesLocal;
window.cargarOpiniones = cargarOpiniones;
window.cargarMensajes = cargarMensajes;
window.renderMensajesRowsOnly = renderMensajesRowsOnly;
window.openViewMessageModal = openViewMessageModal;
window.cambiarEstadoMensaje = cambiarEstadoMensaje;
window.openReplyMessageModal = openReplyMessageModal;
window.executeOpenMailtoReply = executeOpenMailtoReply;
window.executeOpenGmailReply = executeOpenGmailReply;
window.copiarRespuestaMensaje = copiarRespuestaMensaje;
window.insertarPlantillaPetLand = insertarPlantillaPetLand;
window.confirmarRespuestaEnviada = confirmarRespuestaEnviada;
window.cargarReportes = cargarReportes;
window.cargarConfiguracion = cargarConfiguracion;
window.aplicarFiltrosReportes = aplicarFiltrosReportes;
window.limpiarFiltrosReportes = limpiarFiltrosReportes;
window.exportarReportesRf11Csv = exportarReportesRf11Csv;
window.imprimirReportesRf11 = imprimirReportesRf11;
window.exportExecutiveReportCsv = exportExecutiveReportCsv;
window.onNotificationClick = onNotificationClick;
window.fetchNotifications = fetchNotifications;
window.markAllNotificationsAsRead = markAllNotificationsAsRead;
window.markSingleNotificationRead = markSingleNotificationRead;
window.confirmarLimpiarLeidas = confirmarLimpiarLeidas;
window.ejecutarLimpiarLeidas = ejecutarLimpiarLeidas;
window.resetAdminNotificationsStorage = resetAdminNotificationsStorage;
window.limpiarHistorialNotificacionesOcultasAdmin =
  resetAdminNotificationsStorage;
window.closeNotifications = closeNotifications;
window.openNotifications = openNotifications;
window.toggleNotifications = toggleNotifications;
window.validarRutChilenoFront = validarRutChilenoFront;
window.formatearRutChilenoFront = formatearRutChilenoFront;
window.handleRutInputBlur = handleRutInputBlur;
window.mascotaCoincideConNombre = mascotaCoincideConNombre;
window.renderMascotasRowsOnly = renderMascotasRowsOnly;
window.servicioCoincideConNombre = servicioCoincideConNombre;
window.renderServiciosRowsOnly = renderServiciosRowsOnly;
window.usuarioCoincideConBusqueda = usuarioCoincideConBusqueda;
window.renderUsuariosRowsOnly = renderUsuariosRowsOnly;
window.handleSaveClinicSettings = handleSaveClinicSettings;
window.handleClinicRutBlur = handleClinicRutBlur;
window.validarNombreClinica = validarNombreClinica;
window.validarTelefonoClinica = validarTelefonoClinica;
window.validarEmailClinica = validarEmailClinica;
window.validarDireccionClinica = validarDireccionClinica;
window.validarDuracionClinica = validarDuracionClinica;
window.validarCancelacionHorasClinica = validarCancelacionHorasClinica;
window.normalizarTextoCita = normalizarTextoCita;
window.citaCoincideConFiltrosYBusqueda = citaCoincideConFiltrosYBusqueda;
window.cargarCitas = cargarCitas;
window.renderCitasRowsOnly = renderCitasRowsOnly;
window.openAppointmentDetails = openAppointmentDetails;
window.openNewAppointmentModal = openNewAppointmentModal;
window.openEditAppointmentModal = openEditAppointmentModal;
window.completeAppointmentDirect = completeAppointmentDirect;
window.confirmAppointmentDirect = confirmAppointmentDirect;
window.cancelAppointmentPrompt = cancelAppointmentPrompt;
window.confirmCancelAppointment = confirmCancelAppointment;
window.exportAppointmentsCsv = exportAppointmentsCsv;
