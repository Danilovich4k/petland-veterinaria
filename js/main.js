document.addEventListener("DOMContentLoaded", () => {
  // ═════════════════════════════════════════════════════════════════════
  // CACHE BUSTING DE NAVEGACIÓN
  // ═════════════════════════════════════════════════════════════════════
  window.addEventListener("pageshow", (event) => {
    if (
      event.persisted ||
      (performance.navigation && performance.navigation.type === 2)
    ) {
      window.location.reload();
    }
  });

  // ═════════════════════════════════════════════════════════════════════
  // MENÚ NAVEGACIÓN DESPLEGABLE Y SCROLL SUAVE
  // ═════════════════════════════════════════════════════════════════════
  const navToggle = document.querySelector(".nav-toggle");
  const navMenu = document.querySelector(".nav-menu");

  if (navToggle && navMenu) {
    const closeMobileMenu = () => {
      navToggle.setAttribute("aria-expanded", "false");
      navToggle.classList.remove("is-active", "is-open");
      navMenu.classList.remove("is-active", "is-open");
    };

    navToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const isExpanded = navToggle.getAttribute("aria-expanded") === "true";
      navToggle.setAttribute("aria-expanded", !isExpanded);
      navToggle.classList.toggle("is-active", !isExpanded);
      navToggle.classList.toggle("is-open", !isExpanded);
      navMenu.classList.toggle("is-active", !isExpanded);
      navMenu.classList.toggle("is-open", !isExpanded);
    });

    const allMenuLinks = navMenu.querySelectorAll("a");
    allMenuLinks.forEach((link) => {
      link.addEventListener("click", function (e) {
        const href = this.getAttribute("href");

        if (href && href.startsWith("#") && href !== "#") {
          const targetElem = document.querySelector(href);
          if (targetElem) {
            e.preventDefault();
            closeMobileMenu();

            const headerOffset = 84;
            const elementPosition = targetElem.getBoundingClientRect().top;
            const offsetPosition =
              elementPosition + window.pageYOffset - headerOffset;

            window.scrollTo({
              top: offsetPosition,
              behavior: "smooth",
            });
          }
        } else {
          closeMobileMenu();
        }
      });
    });

    document.addEventListener("click", (e) => {
      if (
        navMenu.classList.contains("is-open") ||
        navMenu.classList.contains("is-active")
      ) {
        if (!navMenu.contains(e.target) && !navToggle.contains(e.target)) {
          closeMobileMenu();
        }
      }
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // SECCIÓN DINÁMICA: NUESTRA COMUNIDAD VETERINARIA
  // ═════════════════════════════════════════════════════════════════════
  async function cargarProfesionalesPublicos() {
    const grid = document.querySelector(".vets-magazine-grid");
    if (!grid) return;

    try {
      const resp = await fetch("backend/public/profesionales.php");
      if (!resp.ok) {
        throw new Error(`HTTP error! status: ${resp.status}`);
      }
      const result = await resp.json();
      if (!result.success || !Array.isArray(result.data)) {
        throw new Error(result.message || "Respuesta inválida del servidor");
      }

      const profesionales = result.data;
      if (profesionales.length === 0) {
        grid.innerHTML =
          '<p class="vets-empty-msg" style="grid-column: 1/-1; text-align: center; color: var(--color-text-muted, #71717a); padding: 2rem;">No hay profesionales médicos disponibles por el momento.</p>';
        return;
      }

      const accentClasses = [
        "vet-accent-vermilion",
        "vet-accent-indigo",
        "vet-accent-gold",
        "vet-accent-indigo",
        "vet-accent-vermilion",
        "vet-accent-gold",
      ];
      const kanjiBadges = ["専門", "猫科", "予防", "手術", "健康", "神経"];

      const html = profesionales
        .map((prof, index) => {
          const numFormatted = String(index + 1).padStart(2, "0");
          const accent =
            accentClasses[index] || accentClasses[index % accentClasses.length];

          let spec = (prof.especialidad || "").trim();
          if (spec === "Cirugía Veterinaria")
            spec = "Medicina Interna & Cirugía General";
          if (spec === "Medicina de exóticos y animales menores")
            spec = "Medicina de Exóticos & Mascotas Menores";

          let kanji = kanjiBadges[index] || "専門";
          if (spec.toLowerCase().includes("neurolog")) {
            kanji = "神経";
          }

          let rawNombre = (prof.nombre || "").trim();
          let rawApellido = (prof.apellido || "").trim();

          let prefix = "Dr. ";
          if (rawNombre.startsWith("Dra.") || rawNombre.startsWith("Dr.")) {
            prefix = "";
          } else if (
            ["Camila", "Valentina", "Carolina", "María"].includes(rawNombre) ||
            rawNombre.endsWith("a")
          ) {
            prefix = "Dra. ";
          }

          const fullName = `${prefix}${rawNombre} ${rawApellido}`.trim();
          const firstName = rawNombre
            .replace(/^(Dr\.|Dra\.)\s*/, "")
            .split(" ")[0];
          const shortTitle = `${prefix.trim()} ${firstName}`.trim();

          let desc = (prof.biografia || "").trim();

          // Sincronización idéntica con la lógica de fotografías del panel de administración (getProfessionalPhotoUrl)
          let photo = "";
          const pId = Number(prof.id_profesional || prof.id || 0);
          const nomLower = `${rawNombre} ${rawApellido}`.toLowerCase();
          const rawFoto = (prof.foto_url || prof.foto || "").trim();

          if (
            pId === 1 ||
            nomLower.includes("andrés") ||
            nomLower.includes("andres") ||
            nomLower.includes("muñoz") ||
            nomLower.includes("munoz")
          ) {
            photo = "assets/images/profesionales/vet-1.jpg";
          } else if (
            pId === 2 ||
            (rawApellido && rawApellido.toLowerCase().includes("herrera")) ||
            (nomLower.includes("camila") && !nomLower.includes("fuentes"))
          ) {
            photo = "assets/images/profesionales/vet-2.jpg";
          } else if (
            rawFoto &&
            !rawFoto.includes("avatar-default") &&
            !rawFoto.includes("placeholder") &&
            !rawFoto.includes("default.svg")
          ) {
            if (
              rawFoto === "img/vet-1.jpg" ||
              rawFoto === "assets/images/profesionales/vet-1.jpg"
            ) {
              photo = "assets/images/profesionales/vet-1.jpg";
            } else if (
              rawFoto === "img/vet-2.jpg" ||
              rawFoto === "assets/images/profesionales/vet-2.jpg"
            ) {
              photo = "assets/images/profesionales/vet-2.jpg";
            } else {
              photo = rawFoto;
            }
          } else {
            // Respaldos canónicos idénticos al panel administrativo si foto_url no viene definida
            const fallbackMap = {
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
            if (fallbackMap[pId]) {
              photo = fallbackMap[pId];
            } else if (
              nomLower.includes("valentina") ||
              nomLower.includes("morales")
            ) {
              photo = "assets/images/profesionales/valentina-morales.jpg";
            } else if (
              nomLower.includes("matías") ||
              nomLower.includes("matias") ||
              nomLower.includes("silva")
            ) {
              photo = "assets/images/profesionales/matias-silva.jpg";
            } else if (nomLower.includes("fuentes")) {
              photo = "assets/images/profesionales/camila-fuentes.jpg";
            } else if (
              nomLower.includes("nicolás") ||
              nomLower.includes("nicolas") ||
              nomLower.includes("rojas")
            ) {
              photo = "assets/images/profesionales/dr-nicolas-rojas.jpg";
            } else {
              photo = "assets/images/profesionales/vet-1.jpg";
            }
          }

          const fallbackPhoto =
            photo || "assets/images/profesionales/vet-1.jpg";

          let vetImgClass = "";
          if (
            prof.id_profesional == 1 ||
            (rawNombre && rawNombre.includes("Andrés"))
          ) {
            vetImgClass = "vet-img-andres";
          } else if (
            prof.id_profesional == 2 ||
            (rawApellido && rawApellido.includes("Herrera"))
          ) {
            vetImgClass = "vet-img-camila-herrera";
          } else if (
            prof.id_profesional == 7 ||
            prof.id_profesional == 3 ||
            (rawNombre && rawNombre.includes("Valentina"))
          ) {
            vetImgClass = "vet-img-valentina";
          } else if (
            prof.id_profesional == 8 ||
            prof.id_profesional == 4 ||
            (rawNombre && rawNombre.includes("Matías"))
          ) {
            vetImgClass = "vet-img-matias";
          } else if (
            prof.id_profesional == 9 ||
            prof.id_profesional == 5 ||
            (rawApellido && rawApellido.includes("Fuentes"))
          ) {
            vetImgClass = "vet-img-camila-fuentes vet-img-camila";
          } else if (
            prof.id_profesional == 10 ||
            prof.id_profesional == 6 ||
            (rawNombre && rawNombre.includes("Nicolás"))
          ) {
            vetImgClass = "vet-img-nicolas";
          }

          return `
          <article class="vet-card ${accent}">
            <div class="vet-photo-shoji-wrap">
              <div class="vet-photo-wrap">
                <img
                  src="${photo}"
                  alt="${fullName} - ${spec}"
                  class="vet-img-custom ${vetImgClass}"
                  width="420"
                  height="315"
                  loading="lazy"
                  onerror="this.onerror=null; this.src='${fallbackPhoto}';"
                />
              </div>
              <span class="vet-specialty-badge">${spec}</span>
            </div>
            <div class="vet-info">
              <div class="vet-meta-header">
                <span class="vet-meta-dash"></span>
                <span class="vet-editorial-num">${numFormatted} ／ ${kanji}</span>
              </div>
              <h3 class="vet-name">${fullName}</h3>
              <p class="vet-desc">${desc}</p>
              <a
                href="agendar.html?profesional=${encodeURIComponent(prof.id_profesional)}"
                class="vet-action-link"
                title="Agendar hora con ${shortTitle}"
              >
                <span>Agendar con ${shortTitle}</span>
                <span class="link-arrow">→</span>
              </a>
            </div>
          </article>
                `;
        })
        .join("");

      grid.innerHTML = html;
    } catch (err) {
      console.error("Error al cargar profesionales dinámicos:", err);
      grid.innerHTML =
        '<p class="vets-error-msg" style="grid-column: 1/-1; text-align: center; color: var(--color-text-muted, #71717a); padding: 2rem;">No fue posible cargar el equipo médico en este momento. Por favor reintenta más tarde.</p>';
    }
  }

  // Función de sanitización anti-XSS para contenido dinámico
  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ═════════════════════════════════════════════════════════════════════
  // CATÁLOGO DINÁMICO DE SERVICIOS VETERINARIOS DESDE MARIADB (H-03)
  // ═════════════════════════════════════════════════════════════════════
  async function cargarServiciosPublicos() {
    const grid =
      document.getElementById("services-cards-grid") ||
      document.querySelector(".services-grid");
    if (!grid) return;

    try {
      const resp = await fetch("backend/public/servicios.php", {
        headers: { Accept: "application/json" },
      });
      if (!resp.ok) {
        throw new Error(`HTTP error! status: ${resp.status}`);
      }
      const result = await resp.json();
      if (!result.success || !Array.isArray(result.data)) {
        throw new Error(
          result.message || "Respuesta inválida del catálogo de servicios",
        );
      }

      const servicios = result.data;
      if (servicios.length === 0) {
        grid.innerHTML =
          '<p class="services-empty-msg" style="grid-column: 1/-1; text-align: center; color: var(--color-text-muted, #71717a); padding: 2.5rem;">No hay servicios médicos activos registrados en este momento.</p>';
        return;
      }

      // Priorizar en los primeros 6 lugares los 6 servicios canónicos del diseño original (PetLand_Oficial)
      const canonicalOrder = [1, 2, 3, 6, 5, 9, 4, 8, 10, 7];
      servicios.sort((a, b) => {
        const idxA = canonicalOrder.indexOf(Number(a.id_servicio));
        const idxB = canonicalOrder.indexOf(Number(b.id_servicio));
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return Number(a.id_servicio) - Number(b.id_servicio);
      });

      // Mapeo iconográfico, kanji, etiquetas y fotografías canónicas según servicio (fiel a PetLand_Oficial)
      const serviceMeta = {
        1: {
          slug: "consulta",
          title: "Consulta General",
          img: "assets/images/servicios/service-consulta.jpg",
          alt: "Consulta General Veterinaria en Pet Land",
          kanji: "診察",
          iconClass: "circle-vermilion",
          label: "DESDE",
          svg: '<path d="M4.5 3v5a5.5 5.5 0 0 0 11 0V3M4.5 3H3M6 3H4.5M15.5 3H14M17 3h-1.5"/><path d="M10 13.5v3.5a3.5 3.5 0 0 0 7 0v-1"/><circle cx="17" cy="14" r="2" fill="currentColor" fill-opacity="0.2"/>',
        },
        2: {
          slug: "vacunacion",
          title: "Vacunación & Microchip",
          img: "assets/images/servicios/service-vacunacion.jpg",
          alt: "Vacunación y Microchip en Pet Land",
          kanji: "予防",
          iconClass: "circle-indigo",
          label: "DESDE",
          svg: '<path d="M18 2l4 4-2 2-4-4 2-2zM15 5l-9 9v3h3l9-9-3-3zM5 18l-3 3M9 14l2 2"/><circle cx="10" cy="10" r="0.5" fill="currentColor"/>',
        },
        3: {
          slug: "preventivo",
          title: "Control Preventivo",
          img: "assets/images/servicios/service-preventivo.jpg",
          alt: "Control Preventivo en Pet Land",
          kanji: "健康",
          iconClass: "circle-indigo",
          label: "DESDE",
          svg: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/><path d="M12 9v4M10 11h4" stroke-width="1.5"/>',
        },
        6: {
          slug: "urgencias",
          title: "Urgencias 24/7",
          isUrgent: true,
          img: "assets/images/servicios/service-urgencias.jpg",
          alt: "Urgencias Veterinarias 24/7 en Pet Land",
          kanji: "救急 24H",
          iconClass: "circle-vermilion",
          label: "TURNO",
          priceText: "Guardia 24H",
          priceClass: "text-vermilion",
          svg: '<path d="M12 3v18M3 12h18" stroke-width="2.5"/><circle cx="12" cy="12" r="9.5" stroke-dasharray="1 3"/>',
        },
        5: {
          slug: "cirugia",
          title: "Cirugía General & Pabellón",
          img: "assets/images/servicios/service-cirugia.jpg",
          alt: "Cirugía General y Pabellón en Pet Land",
          kanji: "手術",
          iconClass: "circle-indigo",
          label: "EVALUACIÓN",
          priceText: "Previa requerida",
          priceClass: "text-muted",
          svg: '<path d="M3 21l8-8 3 3-8 8H3v-3z"/><path d="M14 10l5-5c1-1 2.5-1 3.5 0s1 2.5 0 3.5l-5 5-3.5-3.5z"/>',
        },
        9: {
          slug: "diagnostico",
          title: "Diagnóstico & Laboratorio",
          img: "assets/images/servicios/service-diagnostico.jpg",
          alt: "Diagnóstico y Laboratorio Clínico en Pet Land",
          kanji: "検査",
          iconClass: "circle-indigo",
          label: "DESDE",
          svg: '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><path d="M6 10h2l2-3 3 6 2-3h3M8 21h8M12 17v4"/>',
        },
        4: {
          slug: "especialidad",
          title: "Consulta de Especialidad",
          img: "assets/images/servicios/service-consulta.jpg",
          alt: "Consulta de Especialidad Veterinaria",
          kanji: "専門",
          iconClass: "circle-indigo",
          label: "DESDE",
          svg: '<path d="M12 2v20M2 12h20"/><circle cx="12" cy="12" r="3" fill="currentColor" fill-opacity="0.2"/>',
        },
        8: {
          slug: "dental",
          title: "Limpieza Dental Ultrasonido",
          img: "assets/images/servicios/service-diagnostico.jpg",
          alt: "Limpieza Dental por Ultrasonido",
          kanji: "歯科",
          iconClass: "circle-indigo",
          label: "DESDE",
          svg: '<path d="M12 2C8.5 2 6 4.5 6 7.5c0 2 .8 3.5 1.5 5.5.8 2 1.5 5 2.5 7h4c1-2 1.7-5 2.5-7 .7-2 1.5-3.5 1.5-5.5C18 4.5 15.5 2 12 2z"/>',
        },
        10: {
          slug: "esterilizacion",
          title: "Esterilización Quirúrgica",
          img: "assets/images/servicios/service-cirugia.jpg",
          alt: "Esterilización Quirúrgica Felina y Canina",
          kanji: "避妊",
          iconClass: "circle-vermilion",
          label: "PROGRAMADO",
          svg: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
        },
        7: {
          slug: "post-operatorio",
          title: "Control Post-Operatorio",
          img: "assets/images/servicios/service-preventivo.jpg",
          alt: "Control Post-Operatorio y Recuperación",
          kanji: "術後",
          iconClass: "circle-gold",
          label: "CONTROL",
          svg: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M9 14l2 2 4-4"/>',
        },
      };

      const defaultMeta = {
        slug: "servicio",
        title: "Servicio Médico",
        img: "assets/images/servicios/service-consulta.jpg",
        alt: "Servicio Médico en Pet Land",
        kanji: "医療",
        iconClass: "circle-indigo",
        label: "DESDE",
        svg: '<path d="M12 2v20M2 12h20"/>',
      };

      // Selección fija inmutable de los 6 servicios canónicos de la vitrina pública
      const showcaseIds = [1, 2, 3, 6, 5, 9];

      const serviciosPrincipales = showcaseIds
        .map((id) => servicios.find((s) => Number(s.id_servicio) === id))
        .filter(Boolean);

      const html = serviciosPrincipales
        .map((s, index) => {
          const numFormatted = String(index + 1).padStart(2, "0");
          const meta = serviceMeta[s.id_servicio] || defaultMeta;
          const nombreClean = escapeHtml(
            meta.title || s.nombre_servicio || "Servicio Médico",
          );
          const descClean = escapeHtml(s.descripcion || "");
          const precioFormatted = escapeHtml(
            s.precio_formateado ||
              `$${Number(s.precio).toLocaleString("es-CL")}`,
          );

          // Distinción visual para urgencias y marcos editoriales
          const isUrgent = !!meta.isUrgent;
          const cardUrgentClass = isUrgent ? "card-urgent-border" : "";
          const frameNumClass = isUrgent
            ? "frame-num frame-num-urgent"
            : "frame-num";
          const frameEmblemClass = isUrgent
            ? "frame-emblem frame-emblem-urgent"
            : "frame-emblem";
          const frameEmblemSymbol = isUrgent ? "◆" : "◇";
          const cardNumClass = isUrgent
            ? "card-number card-num-urgent"
            : "card-number";
          const kanjiBadgeClass = isUrgent
            ? "card-kanji-badge badge-urgent"
            : "card-kanji-badge";
          const priceAmountClass = meta.priceClass
            ? `card-price-amount ${meta.priceClass}`
            : "card-price-amount";
          const priceDisplay = meta.priceText
            ? meta.priceText
            : precioFormatted;

          // Determinación de acción interactiva
          let actionBtnHtml = "";
          if (isUrgent) {
            actionBtnHtml = `
            <a href="tel:+56228904500" class="card-action-btn btn-urgent" id="btn-urgencias-action" data-open-modal="modal-urgencias" title="Llamar a Urgencias 24/7">
              <span>LLAMAR AHORA</span>
              <span class="card-arrow" aria-hidden="true">&rarr;</span>
            </a>
          `;
          } else if (s.id_servicio === 5) {
            actionBtnHtml = `
            <button type="button" class="card-action-btn" id="btn-cirugia-action" data-open-modal="modal-cirugia" aria-haspopup="dialog" aria-expanded="false" title="Ver requisitos de evaluación quirúrgica">
              <span>SOLICITAR</span>
              <span class="card-arrow" aria-hidden="true">&rarr;</span>
            </button>
          `;
          } else if (s.id_servicio === 9) {
            actionBtnHtml = `
            <button type="button" class="card-action-btn" id="btn-diagnostico-action" data-open-modal="modal-diagnostico" aria-haspopup="dialog" aria-expanded="false" title="Consultar sobre diagnóstico y laboratorio">
              <span>CONSULTAR</span>
              <span class="card-arrow" aria-hidden="true">&rarr;</span>
            </button>
          `;
          } else {
            actionBtnHtml = `
            <a href="agendar.html?servicio=${s.id_servicio}" class="card-action-btn" title="Agendar ${nombreClean}">
              <span>AGENDAR</span>
              <span class="card-arrow" aria-hidden="true">&rarr;</span>
            </a>
          `;
          }

          const cardArticleId = meta.slug
            ? `servicio-${meta.slug}`
            : `servicio-${s.id_servicio}`;
          const rawImg = meta.img || "";
          const imgSrc = rawImg
            ? rawImg.includes("v=20261107")
              ? rawImg
              : `${rawImg}${rawImg.includes("?") ? "&" : "?"}v=20261107`
            : "";

          return `
          <article class="service-card ${cardUrgentClass}" id="${cardArticleId}">
            <div class="card-image">
              <img
                src="${imgSrc}"
                alt="${meta.alt || nombreClean + " en Pet Land"}"
                loading="lazy"
                width="600"
                height="338"
              />
              <div class="card-image-frame" aria-hidden="true">
                <span class="${frameNumClass}">${numFormatted}</span>
                <span class="${frameEmblemClass}">${frameEmblemSymbol}</span>
                <span class="frame-dash">─</span>
              </div>
            </div>
            <div class="card-content">
              <div class="card-meta-row">
                <span class="${cardNumClass}">${numFormatted}</span>
                <div class="card-icon ${meta.iconClass}">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="service-svg">
                    ${meta.svg}
                  </svg>
                </div>
                <span class="${kanjiBadgeClass}">${meta.kanji}</span>
              </div>
              <h3 class="card-title">${nombreClean}</h3>
              <p class="card-description">${descClean}</p>
              <div class="card-footer">
                <div class="card-price-wrap">
                  <span class="card-price-label">${meta.label}</span>
                  <span class="${priceAmountClass}">${priceDisplay}</span>
                </div>
                ${actionBtnHtml}
              </div>
            </div>
          </article>
        `;
        })
        .join("");

      grid.innerHTML = html;
    } catch (err) {
      console.error("Error al cargar servicios dinámicos:", err);
      grid.innerHTML =
        '<p class="services-error-msg" style="grid-column: 1/-1; text-align: center; color: var(--color-text-muted, #71717a); padding: 2.5rem;">No fue posible cargar el catálogo de servicios en este momento. Por favor comunícate a nuestra central al +56 9 8765 4321.</p>';
    }
  }

  cargarProfesionalesPublicos();
  cargarServiciosPublicos();

  // ═════════════════════════════════════════════════════════════════════
  // SECCIÓN DESTACADA / FILOSOFÍA: CARRUSEL FOTOGRÁFICO JAPONÉS EDITORIAL
  // ═════════════════════════════════════════════════════════════════════
  function initPhilosophyCarousel() {
    const carousel = document.getElementById("jp-philosophy-carousel");
    if (!carousel) return;

    const slides = carousel.querySelectorAll(".jp-philosophy-slide");
    const prevBtn = document.getElementById("jp-philosophy-prev");
    const nextBtn = document.getElementById("jp-philosophy-next");
    const dotsContainer = document.getElementById("jp-philosophy-dots");
    const dots = dotsContainer
      ? dotsContainer.querySelectorAll(".jp-philosophy-dot")
      : [];

    if (slides.length === 0) return;

    let currentIndex = 0;
    let autoplayTimer = null;

    // Determinar índice activo inicial si ya viene marcado en el HTML
    slides.forEach((slide, idx) => {
      if (slide.classList.contains("is-active")) {
        currentIndex = idx;
      }
    });

    function showSlide(index) {
      // Asegurar límites circulares
      if (index < 0) {
        currentIndex = slides.length - 1;
      } else if (index >= slides.length) {
        currentIndex = 0;
      } else {
        currentIndex = index;
      }

      // Actualizar clases activas en slides
      slides.forEach((slide, idx) => {
        if (idx === currentIndex) {
          slide.classList.add("is-active");
          slide.setAttribute("aria-hidden", "false");
        } else {
          slide.classList.remove("is-active");
          slide.setAttribute("aria-hidden", "true");
        }
      });

      // Actualizar clases activas en dots
      dots.forEach((dot, idx) => {
        if (idx === currentIndex) {
          dot.classList.add("is-active");
          dot.setAttribute("aria-selected", "true");
        } else {
          dot.classList.remove("is-active");
          dot.setAttribute("aria-selected", "false");
        }
      });
    }

    function nextSlide() {
      showSlide(currentIndex + 1);
    }

    function prevSlide() {
      showSlide(currentIndex - 1);
    }

    function startAutoplay() {
      stopAutoplay();
      autoplayTimer = setInterval(nextSlide, 5000);
    }

    function stopAutoplay() {
      if (autoplayTimer) {
        clearInterval(autoplayTimer);
        autoplayTimer = null;
      }
    }

    // Listeners de botones de navegación
    if (nextBtn) {
      nextBtn.addEventListener("click", (e) => {
        e.preventDefault();
        nextSlide();
        startAutoplay();
      });
    }

    if (prevBtn) {
      prevBtn.addEventListener("click", (e) => {
        e.preventDefault();
        prevSlide();
        startAutoplay();
      });
    }

    // Listeners de puntos / indicadores
    dots.forEach((dot) => {
      dot.addEventListener("click", (e) => {
        e.preventDefault();
        const slideIdx = parseInt(dot.getAttribute("data-slide"), 10);
        if (!isNaN(slideIdx)) {
          showSlide(slideIdx);
          startAutoplay();
        }
      });
    });

    // Pausar autoplay cuando el usuario pasa el cursor por el carrusel
    carousel.addEventListener("mouseenter", stopAutoplay);
    carousel.addEventListener("mouseleave", startAutoplay);

    // Inicializar vista y autoplay
    showSlide(currentIndex);
    startAutoplay();
  }

  initPhilosophyCarousel();

  // ═════════════════════════════════════════════════════════════════════
  // FORMULARIO DE CONTACTO (POST REAL -> backend/public/contacto.php) (AUD-26)
  // ═════════════════════════════════════════════════════════════════════
  function initContactForm() {
    const contactForm = document.getElementById("contact-form");
    if (!contactForm) return;

    const nombreInput = document.getElementById("c-nombre");
    const emailInput = document.getElementById("c-email");
    const asuntoInput = document.getElementById("c-asunto");
    const mensajeInput = document.getElementById("c-mensaje");
    const websiteInput = document.getElementById("c-website");
    const tokenInput = document.getElementById("c-token");
    const timeInput = document.getElementById("c-time");
    const submitBtn = document.getElementById("btn-contact-submit");
    const feedbackEl = document.getElementById("contact-feedback");

    let formLoadTimestamp = Date.now();

    // Precargar token criptográfico y timestamp desde el endpoint público
    async function obtenerTokenContacto() {
      try {
        const resp = await fetch("backend/public/contacto.php", {
          method: "GET",
          headers: { Accept: "application/json" },
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json && json.success && json.token) {
            if (tokenInput) tokenInput.value = json.token;
            if (timeInput) timeInput.value = json.timestamp;
            formLoadTimestamp = Date.now();
          }
        }
      } catch (e) {
        console.warn("No fue posible precargar token de contacto:", e);
      }
    }

    obtenerTokenContacto();

    contactForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      if (
        !feedbackEl ||
        !submitBtn ||
        !nombreInput ||
        !emailInput ||
        !asuntoInput ||
        !mensajeInput
      ) {
        return;
      }

      // Ocultar feedback previo
      feedbackEl.style.display = "none";
      feedbackEl.className = "contact-feedback-alert";
      feedbackEl.textContent = "";

      // 1. Detección de trampa Honeypot en frontend
      if (websiteInput && websiteInput.value.trim() !== "") {
        mostrarFeedback(
          "Solicitud rechazada por mecanismos de seguridad antibot.",
          "error",
        );
        return;
      }

      // 2. Control de tiempo de llenado humano (mínimo 3 segundos)
      const elapsedSeconds = (Date.now() - formLoadTimestamp) / 1000;
      if (elapsedSeconds < 3) {
        mostrarFeedback(
          "Por favor tómate un momento para revisar tu mensaje antes de enviarlo.",
          "error",
        );
        return;
      }

      const nombre = nombreInput.value.trim();
      const email = emailInput.value.trim();
      const asunto = asuntoInput.value.trim();
      const mensaje = mensajeInput.value.trim();

      // Validaciones básicas en Frontend
      if (!nombre || !email || !asunto || !mensaje) {
        mostrarFeedback(
          "Todos los campos marcados con (*) son obligatorios.",
          "error",
        );
        return;
      }

      if (nombre.length < 2 || nombre.length > 120) {
        mostrarFeedback(
          "El nombre debe tener entre 2 y 120 caracteres.",
          "error",
        );
        return;
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email) || email.length > 150) {
        mostrarFeedback(
          "Por favor ingresa un correo electrónico válido.",
          "error",
        );
        return;
      }

      if (asunto.length < 3 || asunto.length > 150) {
        mostrarFeedback(
          "El asunto debe tener entre 3 y 150 caracteres.",
          "error",
        );
        return;
      }

      if (mensaje.length < 5 || mensaje.length > 3000) {
        mostrarFeedback(
          "El mensaje debe tener entre 5 y 3000 caracteres.",
          "error",
        );
        return;
      }

      // 3. Filtro heurístico de enlaces en frontend
      const fullContent = `${nombre} ${asunto} ${mensaje}`;
      const linkMatches = fullContent.match(/(?:https?:\/\/|www\.)[^\s<]+/gi);
      if (linkMatches && linkMatches.length > 2) {
        mostrarFeedback(
          "El mensaje contiene demasiados enlaces (máximo 2 permitidos).",
          "error",
        );
        return;
      }

      // Estado del Botón: Enviando...
      const originalBtnHTML = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.innerHTML = `
        <span class="contact-map-btn-corners" aria-hidden="true"></span>
        <span class="btn-spinner" style="display:inline-block; width:14px; height:14px; border:2px solid currentColor; border-top-color:transparent; border-radius:50%; animation:spin 0.6s linear infinite; margin-right:8px; vertical-align:middle;"></span>
        <span>Enviando...</span>
      `;

      try {
        const response = await fetch("backend/public/contacto.php", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            nombre: nombre,
            email: email,
            asunto: asunto,
            mensaje: mensaje,
            website_url: websiteInput ? websiteInput.value : "",
            form_token: tokenInput ? tokenInput.value : "",
            form_time: timeInput ? timeInput.value : "",
          }),
        });

        const data = await response.json().catch(() => null);

        if (response.ok && data && data.success === true) {
          mostrarFeedback(
            data.message ||
              "Tu mensaje ha sido recibido exitosamente. Nos pondremos en contacto contigo a la brevedad.",
            "success",
          );
          contactForm.reset();
        } else {
          const msg =
            data && data.message
              ? data.message
              : response.status === 429
                ? "Has superado el límite de envíos permitido. Por favor espera unos minutos."
                : "No fue posible enviar tu mensaje. Inténtalo nuevamente.";
          mostrarFeedback(msg, "error");
        }
      } catch (err) {
        console.error("Error al enviar mensaje de contacto:", err);
        mostrarFeedback(
          "Ocurrió un error de conexión al enviar el mensaje. Por favor intenta más tarde.",
          "error",
        );
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalBtnHTML;
        // Renovar token de seguridad para el siguiente envío
        obtenerTokenContacto();
      }
    });

    function mostrarFeedback(mensaje, tipo) {
      if (!feedbackEl) return;
      feedbackEl.textContent = mensaje;
      feedbackEl.className = `contact-feedback-alert feedback-${tipo}`;
      feedbackEl.style.display = "block";

      if (tipo === "error") {
        feedbackEl.style.backgroundColor = "rgba(198, 60, 50, 0.12)";
        feedbackEl.style.color = "#c63c32";
        feedbackEl.style.border = "1px solid rgba(198, 60, 50, 0.3)";
        feedbackEl.style.padding = "12px 16px";
        feedbackEl.style.borderRadius = "8px";
        feedbackEl.style.marginBottom = "16px";
        feedbackEl.style.fontSize = "0.9rem";
      } else if (tipo === "success") {
        feedbackEl.style.backgroundColor = "rgba(40, 167, 69, 0.12)";
        feedbackEl.style.color = "#1e7e34";
        feedbackEl.style.border = "1px solid rgba(40, 167, 69, 0.3)";
        feedbackEl.style.padding = "12px 16px";
        feedbackEl.style.borderRadius = "8px";
        feedbackEl.style.marginBottom = "16px";
        feedbackEl.style.fontSize = "0.9rem";
      }
    }
  }

  initContactForm();

  // ═════════════════════════════════════════════════════════════════════
  // SCROLL SUAVE PARA ENLACES INTERNOS (FOOTER, SERVICIOS, SECCIONES)
  // ═════════════════════════════════════════════════════════════════════
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    if (navMenu && navMenu.contains(link)) return;

    link.addEventListener("click", function (e) {
      const href = this.getAttribute("href");
      if (href && href.length > 1 && href.startsWith("#")) {
        const target = document.querySelector(href);
        if (target) {
          e.preventDefault();
          const headerOffset = 84;
          const elementPosition = target.getBoundingClientRect().top;
          const offsetPosition =
            elementPosition + window.pageYOffset - headerOffset;

          window.scrollTo({
            top: offsetPosition,
            behavior: "smooth",
          });
        }
      }
    });
  });

  // ═════════════════════════════════════════════════════════════════════
  // ESTADO DE SESIÓN DINÁMICO EN NAVEGACIÓN Y FOOTER
  // ═════════════════════════════════════════════════════════════════════
  async function verificarSesionEnIndex() {
    try {
      const resp = await fetch("backend/auth/session.php", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (!resp.ok) return;

      const data = await resp.json();
      if (!data || !data.success || !data.autenticado) return;

      const idRol = Number(data.id_rol);
      const desktopLogin = document.getElementById("nav-login-btn");
      const mobileLogin = document.getElementById("nav-login-btn-mobile");
      const footerTutores = document.getElementById("footer-portal-tutores");
      const footerFuncionarios = document.getElementById(
        "footer-portal-funcionarios",
      );
      const ctaHistorial = document.getElementById("cta-historial-step");

      const staffMap = {
        1: "panel-admin.html",
        2: "panel-recepcionista.html",
        3: "panel-veterinario.html",
      };

      if (idRol === 4) {
        // Tutor / Cliente autenticado
        if (desktopLogin) {
          desktopLogin.href = "panel-cliente.html";
          desktopLogin.title = "Ir a mi Portal de Tutor";
          const span = desktopLogin.querySelector("span");
          if (span) span.textContent = "Mi Portal";
        }
        if (mobileLogin) {
          mobileLogin.href = "panel-cliente.html";
          const span = mobileLogin.querySelector("span");
          if (span) span.textContent = "Mi Portal";
        }
        if (footerTutores) {
          footerTutores.href = "panel-cliente.html";
        }
        if (ctaHistorial) {
          ctaHistorial.href = "panel-cliente.html";
        }
      } else if ([1, 2, 3].includes(idRol)) {
        // Funcionario (Admin, Recepción, Vet)
        const panelUrl = staffMap[idRol] || "panel-admin.html";
        if (desktopLogin) {
          desktopLogin.href = panelUrl;
          desktopLogin.title = "Ir a mi Panel de Funcionario";
          const span = desktopLogin.querySelector("span");
          if (span) span.textContent = "Mi Panel";
        }
        if (mobileLogin) {
          mobileLogin.href = panelUrl;
          const span = mobileLogin.querySelector("span");
          if (span) span.textContent = "Mi Panel";
        }
        if (footerFuncionarios) {
          footerFuncionarios.href = panelUrl;
        }
      }
    } catch (e) {
      // Manejo silencioso: continúa con enlaces públicos
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // MODALES ACCESIBLES DE SERVICIOS (CIRUGÍA, DIAGNÓSTICO, URGENCIAS)
  // Accesibilidad ACC-01: Focus Trap, tecla Escape, restauración de foco
  // ═════════════════════════════════════════════════════════════════════
  function initServiceModals() {
    let lastActiveTrigger = null;

    /**
     * Obtiene los elementos interactivos visibles y tabulables dentro del modal
     */
    function getModalFocusableElements(container) {
      if (!container) return [];
      const selector = [
        "a[href]",
        "button:not([disabled])",
        'input:not([disabled]):not([type="hidden"])',
        "select:not([disabled])",
        "textarea:not([disabled])",
        '[tabindex]:not([tabindex="-1"]):not([disabled])',
      ].join(", ");

      return Array.from(container.querySelectorAll(selector)).filter((el) => {
        return (
          Boolean(
            el.offsetWidth || el.offsetHeight || el.getClientRects().length,
          ) && window.getComputedStyle(el).visibility !== "hidden"
        );
      });
    }

    function openModal(modalId, triggerEl) {
      const modal = document.getElementById(modalId);
      if (!modal) return;
      lastActiveTrigger = triggerEl || document.activeElement;
      modal.removeAttribute("hidden");
      if (triggerEl) {
        triggerEl.setAttribute("aria-expanded", "true");
      }
      document.body.style.overflow = "hidden";

      // Enfocar primer elemento interactivo visible y válido
      const focusables = getModalFocusableElements(modal);
      if (focusables.length > 0) {
        focusables[0].focus();
      }
    }

    function closeModal(modalOrId) {
      const modal =
        typeof modalOrId === "string"
          ? document.getElementById(modalOrId)
          : modalOrId;
      if (!modal) return;
      modal.setAttribute("hidden", "");
      document.body.style.overflow = "";

      if (lastActiveTrigger) {
        lastActiveTrigger.setAttribute("aria-expanded", "false");
        try {
          lastActiveTrigger.focus();
        } catch (_) {}
        lastActiveTrigger = null;
      }
    }

    function closeAllServiceModals() {
      document
        .querySelectorAll(".service-modal-overlay:not([hidden])")
        .forEach((m) => closeModal(m));
    }

    // Botón Cirugía (Tarjeta 05)
    const btnCirugia = document.getElementById("btn-cirugia-action");
    if (btnCirugia) {
      btnCirugia.addEventListener("click", (e) => {
        e.preventDefault();
        openModal("modal-cirugia", btnCirugia);
      });
    }

    const btnCirugiaContacto = document.getElementById("btn-cirugia-contacto");
    if (btnCirugiaContacto) {
      btnCirugiaContacto.addEventListener("click", () => {
        closeModal("modal-cirugia");
        const contactoSec = document.getElementById("contacto");
        if (contactoSec) {
          contactoSec.scrollIntoView({ behavior: "smooth" });
          const nombreInput = document.getElementById("c-nombre");
          if (nombreInput) setTimeout(() => nombreInput.focus(), 600);
        }
      });
    }

    // Botón Diagnóstico (Tarjeta 06)
    const btnDiag = document.getElementById("btn-diagnostico-action");
    if (btnDiag) {
      btnDiag.addEventListener("click", (e) => {
        e.preventDefault();
        openModal("modal-diagnostico", btnDiag);
      });
    }

    const btnDiagContacto = document.getElementById("btn-diagnostico-contacto");
    if (btnDiagContacto) {
      btnDiagContacto.addEventListener("click", () => {
        closeModal("modal-diagnostico");
        const contactoSec = document.getElementById("contacto");
        if (contactoSec) {
          contactoSec.scrollIntoView({ behavior: "smooth" });
          const nombreInput = document.getElementById("c-nombre");
          if (nombreInput) setTimeout(() => nombreInput.focus(), 600);
        }
      });
    }

    // Botón Urgencias 24/7 (Tarjeta 04)
    const btnUrgencias = document.getElementById("btn-urgencias-action");
    if (btnUrgencias) {
      btnUrgencias.addEventListener("click", (e) => {
        // En dispositivos móviles compatibles, permitir llamada nativa tel:
        const isMobileDevice =
          /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
            navigator.userAgent,
          ) ||
          (window.matchMedia &&
            window.matchMedia("(pointer: coarse)").matches &&
            window.innerWidth <= 768);

        if (!isMobileDevice) {
          e.preventDefault();
          openModal("modal-urgencias", btnUrgencias);
        }
      });
    }

    // Copiar número en Urgencias
    const btnCopiarUrgencias = document.getElementById(
      "btn-copiar-telefono-urgencias",
    );
    const alertCopiar = document.getElementById("urgencias-copy-status");
    let copyResetTimer = null;

    if (btnCopiarUrgencias) {
      btnCopiarUrgencias.addEventListener("click", async () => {
        const phoneEl = document.querySelector(".phone-copy-number");
        const telefono = phoneEl
          ? phoneEl.textContent.trim()
          : "+56 2 2890 4500";
        let copiadoExitoso = false;

        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(telefono);
            copiadoExitoso = true;
          } catch (_) {
            copiadoExitoso = false;
          }
        }

        if (!copiadoExitoso) {
          // Fallback clásico con textarea
          try {
            const tempInput = document.createElement("textarea");
            tempInput.value = telefono;
            tempInput.style.position = "fixed";
            tempInput.style.opacity = "0";
            document.body.appendChild(tempInput);
            tempInput.focus();
            tempInput.select();
            copiadoExitoso = document.execCommand("copy");
            document.body.removeChild(tempInput);
          } catch (_) {
            copiadoExitoso = false;
          }
        }

        if (copiadoExitoso) {
          if (alertCopiar) {
            alertCopiar.classList.add("is-visible");
          }
          btnCopiarUrgencias.innerHTML = `
            <span aria-hidden="true">✓</span>
            <span>¡Copiado!</span>
          `;
          if (copyResetTimer) clearTimeout(copyResetTimer);
          copyResetTimer = setTimeout(() => {
            if (alertCopiar) alertCopiar.classList.remove("is-visible");
            btnCopiarUrgencias.innerHTML = `
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span>Copiar</span>
            `;
          }, 3500);
        }
      });
    }

    // Apertura delegada de modales (soporte para tarjetas renderizadas dinámicamente)
    document.addEventListener("click", (e) => {
      const openTrigger = e.target.closest("[data-open-modal]");
      if (!openTrigger) return;
      const targetModalId = openTrigger.getAttribute("data-open-modal");
      if (!targetModalId) return;

      if (targetModalId === "modal-urgencias") {
        const isMobileDevice =
          /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
            navigator.userAgent,
          ) ||
          (window.matchMedia &&
            window.matchMedia("(pointer: coarse)").matches &&
            window.innerWidth <= 768);
        if (!isMobileDevice) {
          e.preventDefault();
          openModal(targetModalId, openTrigger);
        }
      } else {
        e.preventDefault();
        openModal(targetModalId, openTrigger);
      }
    });

    // Cerrar modales mediante botones con data-close-modal
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetModalId = btn.getAttribute("data-close-modal");
        if (targetModalId) {
          closeModal(targetModalId);
        } else {
          closeAllServiceModals();
        }
      });
    });

    // Cerrar al hacer clic en el fondo overlay (fuera de la tarjeta)
    document.querySelectorAll(".service-modal-overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) {
          closeModal(overlay);
        }
      });
    });

    // Gestión accesible por teclado: Escape y Focus Trap (Tab / Shift + Tab)
    document.addEventListener("keydown", (e) => {
      // 1. Tecla Escape: cerrar modales abiertos
      if (e.key === "Escape" || e.key === "Esc") {
        closeAllServiceModals();
        return;
      }

      // 2. Tecla Tab: ciclo de foco confinado (Focus Trap)
      if (e.key === "Tab") {
        const activeModal = document.querySelector(
          ".service-modal-overlay:not([hidden])",
        );
        if (!activeModal) return;

        const focusables = getModalFocusableElements(activeModal);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const firstEl = focusables[0];
        const lastEl = focusables[focusables.length - 1];

        if (e.shiftKey) {
          // Shift + Tab: si el foco está en el primer elemento o fuera del modal, mover al último
          if (
            document.activeElement === firstEl ||
            !activeModal.contains(document.activeElement)
          ) {
            e.preventDefault();
            lastEl.focus();
          }
        } else {
          // Tab: si el foco está en el último elemento o fuera del modal, mover al primero
          if (
            document.activeElement === lastEl ||
            !activeModal.contains(document.activeElement)
          ) {
            e.preventDefault();
            firstEl.focus();
          }
        }
      }
    });
  }

  initServiceModals();
  verificarSesionEnIndex();
});
