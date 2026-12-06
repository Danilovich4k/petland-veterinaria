/**
 * PET LAND — COMPONENTE OFICIAL DATEPICKER (FASE 12.7)
 * Selector de fecha unificado con estética editorial japonesa Wabi-Sabi.
 *
 * Mejoras Fase 12.7:
 * - Posicionamiento flotante (fixed) exacto respecto al campo de entrada.
 * - Anti-recorte de contenedores con overflow: hidden / auto / modales / tablas.
 * - Wrapper adaptable (no fuerza 100% en barras de filtros ni tablas).
 * - Navegación directa por Mes y Año interactiva y accesible.
 * - Mantenimiento de fechas estrictamente locales en formato YYYY-MM-DD.
 */

(function (window, document) {
  "use strict";

  const NOMBRES_MESES = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];

  const MESES_CORTOS = [
    "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"
  ];

  /**
   * Obtiene la fecha de hoy en formato local YYYY-MM-DD de forma segura
   */
  function obtenerHoyLocalStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  /**
   * Parsea un string YYYY-MM-DD a objeto con year, monthIndex, day
   */
  function parsearFechaStr(str) {
    if (!str || typeof str !== "string") return null;
    const match = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const year = parseInt(match[1], 10);
    const monthIndex = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return { year, monthIndex, day };
  }

  /**
   * Formatea year, monthIndex (0-11), day a YYYY-MM-DD
   */
  function formatearFechaIso(year, monthIndex, day) {
    const m = String(monthIndex + 1).padStart(2, "0");
    const d = String(day).padStart(2, "0");
    return `${year}-${m}-${d}`;
  }

  /**
   * Cierra todos los calendarios abiertos en la página
   */
  function cerrarTodosLosCalendarios(excepto = null) {
    document.querySelectorAll(".petland-calendar-dropdown.open").forEach((drop) => {
      if (drop !== excepto) {
        if (typeof drop._petlandCerrar === "function") {
          drop._petlandCerrar();
        } else {
          drop.classList.remove("open");
          drop.classList.remove("drop-up");
          drop.classList.remove("mode-monthyear");
          const wrap = drop.closest(".petland-datepicker-wrap");
          if (wrap) wrap.classList.remove("open");
        }
      }
    });
  }

  /**
   * Inicializa el selector de fecha para un input específico.
   * @param {string|HTMLInputElement} target ID del input, selector o elemento DOM
   * @param {Object|string|null} options Opciones de configuración o string minDate
   */
  function initPetLandDatePicker(target, options = {}) {
    let inputEl = null;
    if (typeof target === "string") {
      inputEl = document.getElementById(target) || document.querySelector(target);
    } else if (target instanceof HTMLInputElement) {
      inputEl = target;
    }

    if (!inputEl) return null;

    // Normalizar opciones
    let config = {
      minDate: null,
      maxDate: null,
      onSelect: null,
      showTodayButton: true,
      showCloseButton: true,
      autoClose: true
    };

    if (typeof options === "string") {
      config.minDate = options;
    } else if (options && typeof options === "object") {
      config = Object.assign(config, options);
    }

    // Heredar min y max del HTML nativo si no se pasaron en options
    if (!config.minDate && inputEl.getAttribute("min")) {
      config.minDate = inputEl.getAttribute("min");
    }
    if (!config.maxDate && inputEl.getAttribute("max")) {
      config.maxDate = inputEl.getAttribute("max");
    }

    // Si ya existe una instancia activa sobre este input, actualizar su configuración sin recrear el DOM
    if (inputEl._petlandDatepicker && typeof inputEl._petlandDatepicker.updateConfig === "function") {
      inputEl._petlandDatepicker.updateConfig(config);
      return inputEl._petlandDatepicker;
    }

    // Convertir inputs type="date" a type="text" para neutralizar por completo
    // los resaltados azules nativos, flechas de giro (spin buttons) y popups nativos de Chromium
    if (inputEl.type === "date") {
      inputEl.setAttribute("data-petland-native-type", "date");
      inputEl.type = "text";
      if (!inputEl.placeholder) {
        inputEl.placeholder = "AAAA-MM-DD";
      }
      inputEl.setAttribute("inputmode", "none");
    }

    // Asegurar wrapper sin romper el layout del contenedor padre
    let wrapEl = inputEl.closest(".petland-datepicker-wrap");
    if (!wrapEl) {
      wrapEl = document.createElement("div");
      wrapEl.className = "petland-datepicker-wrap";

      // Detectar si el input está en una barra de filtros o tabla
      const enFiltros = inputEl.closest(".toolbar-filters, .toolbar, .rep-custom-dates, .rep-filter-group, .table-wrap, td, th, .admin-filter-card");
      const esSelectFilter = inputEl.classList.contains("select-filter") || inputEl.classList.contains("disp-date-input");

      if (enFiltros || esSelectFilter) {
        wrapEl.classList.add("inline-wrap");
      } else {
        const enFormGroup = inputEl.closest(".form-group, .admin-form-group, .vet-form-group");
        if (enFormGroup && !enFormGroup.classList.contains("inline")) {
          wrapEl.classList.add("full-width");
        }
      }

      inputEl.parentNode.insertBefore(wrapEl, inputEl);
      wrapEl.appendChild(inputEl);
    }

    inputEl.classList.add("petland-date-input");
    inputEl.setAttribute("autocomplete", "off");

    // Agregar icono toggle si no existe
    let iconBtn = wrapEl.querySelector(".petland-cal-toggle-icon, .petland-control-icon");
    if (!iconBtn) {
      iconBtn = document.createElement("button");
      iconBtn.type = "button";
      iconBtn.className = "petland-cal-toggle-icon";
      iconBtn.setAttribute("aria-label", "Abrir calendario de fecha");
      iconBtn.setAttribute("tabindex", "-1");
      iconBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
      `;
      wrapEl.appendChild(iconBtn);
    }

    // Limpiar dropdown previo si ya existía para evitar duplicados
    const prevDropdown = wrapEl.querySelector(".petland-calendar-dropdown") || document.getElementById(`petland-drop-${inputEl.id}`);
    if (prevDropdown) prevDropdown.remove();

    const hoyStr = obtenerHoyLocalStr();
    let parsedInitial = parsearFechaStr(inputEl.value);

    let viewYear = parsedInitial ? parsedInitial.year : new Date().getFullYear();
    let viewMonth = parsedInitial ? parsedInitial.monthIndex : new Date().getMonth();
    let currentMode = "days"; // 'days' | 'monthyear'

    // Crear Dropdown
    const dropdown = document.createElement("div");
    dropdown.className = "petland-calendar-dropdown";
    dropdown.setAttribute("role", "dialog");
    dropdown.setAttribute("aria-label", "Calendario de selección de fecha Pet Land");
    if (inputEl.id) {
      dropdown.id = `petland-drop-${inputEl.id}`;
    }

    dropdown.innerHTML = `
      <div class="petland-cal-header">
        <button type="button" class="petland-cal-nav-btn petland-cal-prev" aria-label="Mes anterior" title="Mes anterior">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <div class="petland-cal-title-wrap">
          <button type="button" class="petland-cal-title-btn" aria-label="Cambiar mes y año" title="Haga clic para saltar directamente a otro mes o año">
            <span class="petland-cal-title-txt"></span>
            <svg class="petland-cal-title-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
        </div>
        <button type="button" class="petland-cal-nav-btn petland-cal-next" aria-label="Mes siguiente" title="Mes siguiente">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>

      <!-- VISTA 1: Cuadrícula de días -->
      <div class="petland-cal-days-view">
        <div class="petland-cal-weekdays">
          <span>Lu</span><span>Ma</span><span>Mi</span><span>Ju</span><span>Vi</span><span>Sá</span><span>Do</span>
        </div>
        <div class="petland-cal-days" role="grid"></div>
      </div>

      <!-- VISTA 2: Navegación directa por Mes y Año -->
      <div class="petland-cal-monthyear-view">
        <div class="petland-cal-year-selector">
          <button type="button" class="petland-cal-year-btn petland-cal-year-prev" aria-label="Año anterior" title="Año anterior">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <select class="petland-cal-year-select" aria-label="Seleccionar año"></select>
          <button type="button" class="petland-cal-year-btn petland-cal-year-next" aria-label="Año siguiente" title="Año siguiente">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>
        <div class="petland-cal-months-grid" role="group" aria-label="Meses del año"></div>
      </div>

      <!-- Pie del Calendario -->
      <div class="petland-cal-footer">
        <button type="button" class="petland-cal-btn-text petland-cal-today-btn">Ir a Hoy</button>
        <button type="button" class="petland-cal-btn-close">Cerrar</button>
      </div>
    `;

    // Insertar en document.body o en wrapEl.
    // Insertarlo en document.body con position: fixed desvincula por completo el dropdown de cualquier overflow: hidden padre
    document.body.appendChild(dropdown);

    const titleBtn = dropdown.querySelector(".petland-cal-title-btn");
    const titleTxt = dropdown.querySelector(".petland-cal-title-txt");
    const daysContainer = dropdown.querySelector(".petland-cal-days");
    const prevBtn = dropdown.querySelector(".petland-cal-prev");
    const nextBtn = dropdown.querySelector(".petland-cal-next");
    const todayBtn = dropdown.querySelector(".petland-cal-today-btn");
    const closeBtn = dropdown.querySelector(".petland-cal-btn-close");

    const yearSelect = dropdown.querySelector(".petland-cal-year-select");
    const yearPrevBtn = dropdown.querySelector(".petland-cal-year-prev");
    const yearNextBtn = dropdown.querySelector(".petland-cal-year-next");
    const monthsGrid = dropdown.querySelector(".petland-cal-months-grid");

    // Poblado del selector de años
    function poblarSelectorAnios() {
      const anioActual = new Date().getFullYear();
      let minYear = 1950;
      let maxYear = anioActual + 15;

      if (config.minDate) {
        const pMin = parsearFechaStr(config.minDate);
        if (pMin) minYear = Math.min(minYear, pMin.year);
      }
      if (config.maxDate) {
        const pMax = parsearFechaStr(config.maxDate);
        if (pMax) maxYear = Math.max(maxYear, pMax.year);
      }

      yearSelect.innerHTML = "";
      for (let y = maxYear; y >= minYear; y--) {
        const opt = document.createElement("option");
        opt.value = y;
        opt.textContent = y;
        if (y === viewYear) opt.selected = true;
        yearSelect.appendChild(opt);
      }
    }

    // Renderizado de la vista de Meses y Años
    function renderizarVistaMesAnio() {
      titleTxt.textContent = `${NOMBRES_MESES[viewMonth]} ${viewYear}`;
      yearSelect.value = viewYear;

      monthsGrid.innerHTML = "";
      for (let m = 0; m < 12; m++) {
        const btnM = document.createElement("button");
        btnM.type = "button";
        btnM.className = "petland-cal-month-btn";
        btnM.textContent = MESES_CORTOS[m];
        btnM.setAttribute("data-month", m);

        if (m === viewMonth) {
          btnM.classList.add("active");
          btnM.setAttribute("aria-current", "date");
        }

        // Restricción por min/max en el mes completo
        let deshabilitado = false;
        const primerDiaMes = formatearFechaIso(viewYear, m, 1);
        const ultimoDiaMes = formatearFechaIso(viewYear, m, new Date(viewYear, m + 1, 0).getDate());

        if (config.minDate && ultimoDiaMes < config.minDate) {
          deshabilitado = true;
        }
        if (config.maxDate && primerDiaMes > config.maxDate) {
          deshabilitado = true;
        }

        if (deshabilitado) {
          btnM.classList.add("disabled");
          btnM.setAttribute("disabled", "true");
        } else {
          btnM.addEventListener("click", (e) => {
            e.stopPropagation();
            viewMonth = m;
            cambiarModoVista("days");
          });
        }

        monthsGrid.appendChild(btnM);
      }
    }

    // Renderizado de días del mes
    function renderizarDias() {
      titleTxt.textContent = `${NOMBRES_MESES[viewMonth]} ${viewYear}`;
      daysContainer.innerHTML = "";

      const primerDia = new Date(viewYear, viewMonth, 1);
      let diaSemanaInicio = primerDia.getDay();
      diaSemanaInicio = diaSemanaInicio === 0 ? 7 : diaSemanaInicio;

      const diasEnMesActual = new Date(viewYear, viewMonth + 1, 0).getDate();
      const diasEnMesAnterior = new Date(viewYear, viewMonth, 0).getDate();

      const mesAntIndex = viewMonth === 0 ? 11 : viewMonth - 1;
      const anioAnt = viewMonth === 0 ? viewYear - 1 : viewYear;

      // Días del mes anterior
      for (let i = diaSemanaInicio - 1; i > 0; i--) {
        const d = diasEnMesAnterior - i + 1;
        const fechaIsoAnt = formatearFechaIso(anioAnt, mesAntIndex, d);
        const span = document.createElement("button");
        span.type = "button";
        span.className = "petland-cal-day other-month";
        span.textContent = d;
        span.setAttribute("data-date", fechaIsoAnt);
        span.setAttribute("tabindex", "-1");

        span.addEventListener("click", (ev) => {
          ev.stopPropagation();
          viewMonth = mesAntIndex;
          viewYear = anioAnt;
          seleccionarFecha(fechaIsoAnt);
        });

        daysContainer.appendChild(span);
      }

      // Días del mes actual
      for (let d = 1; d <= diasEnMesActual; d++) {
        const fechaIso = formatearFechaIso(viewYear, viewMonth, d);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "petland-cal-day";
        btn.textContent = d;
        btn.setAttribute("data-date", fechaIso);

        if (fechaIso === hoyStr) {
          btn.classList.add("today");
          btn.setAttribute("title", "Hoy");
        }
        if (fechaIso === inputEl.value) {
          btn.classList.add("selected");
          btn.setAttribute("aria-selected", "true");
        }

        let estaDeshabilitado = false;
        if (config.minDate && fechaIso < config.minDate) {
          estaDeshabilitado = true;
        }
        if (config.maxDate && fechaIso > config.maxDate) {
          estaDeshabilitado = true;
        }

        if (estaDeshabilitado) {
          btn.classList.add("disabled");
          btn.setAttribute("disabled", "true");
          btn.setAttribute("aria-disabled", "true");
        } else {
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            seleccionarFecha(fechaIso);
          });
        }

        daysContainer.appendChild(btn);
      }

      // Días del mes siguiente
      const totalCeldas = (diaSemanaInicio - 1) + diasEnMesActual;
      const celdasRestantes = (7 - (totalCeldas % 7)) % 7;
      const mesSigIndex = viewMonth === 11 ? 0 : viewMonth + 1;
      const anioSig = viewMonth === 11 ? viewYear + 1 : viewYear;

      for (let i = 1; i <= celdasRestantes; i++) {
        const fechaIsoSig = formatearFechaIso(anioSig, mesSigIndex, i);
        const span = document.createElement("button");
        span.type = "button";
        span.className = "petland-cal-day other-month";
        span.textContent = i;
        span.setAttribute("data-date", fechaIsoSig);
        span.setAttribute("tabindex", "-1");

        span.addEventListener("click", (ev) => {
          ev.stopPropagation();
          viewMonth = mesSigIndex;
          viewYear = anioSig;
          seleccionarFecha(fechaIsoSig);
        });

        daysContainer.appendChild(span);
      }
    }

    // Alternar entre modo 'days' y 'monthyear'
    function cambiarModoVista(nuevoModo) {
      currentMode = nuevoModo;
      if (currentMode === "monthyear") {
        dropdown.classList.add("mode-monthyear");
        poblarSelectorAnios();
        renderizarVistaMesAnio();
      } else {
        dropdown.classList.remove("mode-monthyear");
        renderizarDias();
      }
      actualizarPosicionFlotante();
    }

    // Selección de fecha y disparo de eventos
    function seleccionarFecha(fechaIso) {
      if (config.minDate && fechaIso < config.minDate) return;
      if (config.maxDate && fechaIso > config.maxDate) return;

      inputEl.value = fechaIso;
      const parsed = parsearFechaStr(fechaIso);
      if (parsed) {
        viewYear = parsed.year;
        viewMonth = parsed.monthIndex;
      }

      inputEl.dispatchEvent(new Event("input", { bubbles: true }));
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));

      if (typeof config.onSelect === "function") {
        config.onSelect(fechaIso);
      }

      if (config.autoClose) {
        cerrar();
      } else {
        renderizarDias();
      }
      inputEl.focus();
    }

    // Posicionamiento inteligente flotante anclado (Fixed Coordinates)
    function actualizarPosicionFlotante() {
      if (!dropdown.classList.contains("open")) return;

      const rect = inputEl.getBoundingClientRect();

      // Si el input está oculto o fuera de pantalla, cerrar
      if (rect.width === 0 && rect.height === 0) {
        cerrar();
        return;
      }

      const dropW = dropdown.offsetWidth || 292;
      const dropH = dropdown.offsetHeight || 320;
      const viewportW = window.innerWidth || document.documentElement.clientWidth;
      const viewportH = window.innerHeight || document.documentElement.clientHeight;

      const spaceBelow = viewportH - rect.bottom;
      const spaceAbove = rect.top;

      let top = rect.bottom + 6;
      let isDropUp = false;

      // Decisión Vertical:
      // Si no cabe abajo pero sí cabe arriba, abrir arriba
      if (spaceBelow < dropH + 8 && spaceAbove >= dropH + 8) {
        top = rect.top - dropH - 6;
        isDropUp = true;
      } else if (spaceBelow < dropH + 8) {
        // Si no cabe completo en ninguno de los dos, ubicar en el lado con más espacio
        if (spaceAbove > spaceBelow) {
          top = Math.max(8, rect.top - dropH - 6);
          isDropUp = true;
        } else {
          top = Math.min(viewportH - dropH - 8, rect.bottom + 6);
        }
      }

      // Decisión Horizontal:
      // Si el input está hacia la mitad derecha de la ventana o en filtros de rango (ej. 'hasta'),
      // o si alineado a la izquierda se sale del viewport, alinear por la derecha del input
      let left = rect.left;
      const esFiltroHasta = inputEl.id && inputEl.id.toLowerCase().includes("hasta");
      const alinearDerecha = esFiltroHasta || (rect.left + dropW > viewportW - 12);

      if (alinearDerecha && rect.right - dropW >= 12) {
        left = rect.right - dropW;
      } else if (left + dropW > viewportW - 12) {
        left = Math.max(12, viewportW - dropW - 12);
      }
      if (left < 12) {
        left = 12;
      }

      dropdown.style.top = `${Math.round(top)}px`;
      dropdown.style.left = `${Math.round(left)}px`;
      dropdown.classList.toggle("drop-up", isDropUp);
    }

    function onScrollOrResize() {
      if (dropdown.classList.contains("open")) {
        actualizarPosicionFlotante();
      }
    }

    function abrir() {
      cerrarTodosLosCalendarios(dropdown);
      currentMode = "days";
      dropdown.classList.remove("mode-monthyear");

      const cur = parsearFechaStr(inputEl.value);
      if (cur) {
        viewYear = cur.year;
        viewMonth = cur.monthIndex;
      }

      wrapEl.classList.add("open");
      dropdown.classList.add("open");

      renderizarDias();

      // Calcular posición flotante exacta
      actualizarPosicionFlotante();

      // Escuchar scroll y resize para mantener anclaje perfecto
      window.addEventListener("scroll", onScrollOrResize, { passive: true, capture: true });
      window.addEventListener("resize", onScrollOrResize, { passive: true });
    }

    function cerrar() {
      dropdown.classList.remove("open");
      dropdown.classList.remove("drop-up");
      dropdown.classList.remove("mode-monthyear");
      wrapEl.classList.remove("open");
      currentMode = "days";

      window.removeEventListener("scroll", onScrollOrResize, { capture: true });
      window.removeEventListener("resize", onScrollOrResize);
    }

    dropdown._petlandCerrar = cerrar;

    function toggle() {
      if (dropdown.classList.contains("open")) {
        cerrar();
      } else {
        abrir();
      }
    }

    // Alternar selector de Mes/Año al pulsar el título
    titleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cambiarModoVista(currentMode === "days" ? "monthyear" : "days");
    });

    // Botones de navegación prev/next en header
    prevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (currentMode === "monthyear") {
        viewYear--;
        renderizarVistaMesAnio();
      } else {
        viewMonth--;
        if (viewMonth < 0) {
          viewMonth = 11;
          viewYear--;
        }
        renderizarDias();
      }
      actualizarPosicionFlotante();
    });

    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (currentMode === "monthyear") {
        viewYear++;
        renderizarVistaMesAnio();
      } else {
        viewMonth++;
        if (viewMonth > 11) {
          viewMonth = 0;
          viewYear++;
        }
        renderizarDias();
      }
      actualizarPosicionFlotante();
    });

    // Control de Año en la vista mes/año
    yearSelect.addEventListener("change", (e) => {
      viewYear = parseInt(e.target.value, 10);
      renderizarVistaMesAnio();
      actualizarPosicionFlotante();
    });

    yearPrevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      viewYear--;
      renderizarVistaMesAnio();
      actualizarPosicionFlotante();
    });

    yearNextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      viewYear++;
      renderizarVistaMesAnio();
      actualizarPosicionFlotante();
    });

    // Botón Ir a Hoy
    todayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      seleccionarFecha(hoyStr);
    });

    // Botón Cerrar (sin alterar valor)
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cerrar();
      inputEl.focus();
    });

    // Abrir al hacer clic en el input o en el icono
    if (!inputEl._petlandCalBound) {
      inputEl._petlandCalBound = true;

      inputEl.addEventListener("click", (e) => {
        e.stopPropagation();
        toggle();
      });

      inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
          e.preventDefault();
          abrir();
        } else if (e.key === "Escape") {
          cerrar();
        }
      });

      iconBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggle();
      });

      // Clic fuera del wrap y del dropdown cierra el calendario
      document.addEventListener("click", (e) => {
        if (!wrapEl.contains(e.target) && !dropdown.contains(e.target)) {
          cerrar();
        }
      });

      // Tecla Escape global cuando el dropdown está abierto
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && dropdown.classList.contains("open")) {
          cerrar();
          inputEl.focus();
        }
      });
    }

    const instance = {
      open: abrir,
      close: cerrar,
      toggle: toggle,
      setDate: (iso) => seleccionarFecha(iso),
      setMinDate: (min) => {
        config.minDate = min;
        renderizarDias();
      },
      setMaxDate: (max) => {
        config.maxDate = max;
        renderizarDias();
      },
      updateConfig: (newConf) => {
        config = Object.assign(config, newConf);
        renderizarDias();
      },
      destroy: () => {
        cerrar();
        dropdown.remove();
        delete inputEl._petlandDatepicker;
        delete inputEl._petlandCalBound;
      }
    };

    inputEl._petlandDatepicker = instance;
    return instance;
  }

  /**
   * Adjunta el selector oficial a todos los inputs con selector dado o clase .petland-date-input
   */
  function attachAll(selector = ".petland-date-input, input[type='date'].rep-filter-control, input[type='date'].select-filter") {
    const list = document.querySelectorAll(selector);
    list.forEach((el) => {
      initPetLandDatePicker(el);
    });
  }

  // Exportar globalmente
  window.PetLandDatePicker = {
    init: initPetLandDatePicker,
    attachAll: attachAll,
    closeAll: cerrarTodosLosCalendarios
  };

  window.initPetLandDatePicker = initPetLandDatePicker;

})(window, document);
