/**
 * Pet Land — Asistente Virtual (Chatbot Local) JavaScript Handler
 * 
 * Gestiona la interfaz del widget de chat, eventos de envío/respuesta,
 * interacción con modal de reinicio y comunicación AJAX/fetch con el
 * endpoint backend determinístico: backend/chatbot/consulta.php
 */

document.addEventListener("DOMContentLoaded", () => {
  const toggleBtn = document.getElementById("ai-chat-toggle");
  const widget = document.getElementById("ai-chat-widget");
  const closeBtn = document.getElementById("ai-chat-close");
  const resetBtn = document.getElementById("ai-chat-reset");
  const form = document.getElementById("ai-chat-form");
  const input = document.getElementById("ai-chat-input");
  const sendBtn = document.getElementById("ai-chat-send");
  const messagesContainer = document.getElementById("ai-chat-messages");

  // Modal de reinicio
  const resetModal = document.getElementById("ai-chat-reset-modal");
  const modalCancelBtn = document.getElementById("ai-chat-modal-cancel");
  const modalConfirmBtn = document.getElementById("ai-chat-modal-confirm");

  if (!toggleBtn || !widget || !form || !input || !messagesContainer) {
    return;
  }

  // Estado del contexto conversacional
  let contextoActual = "";

  /**
   * Escapa HTML para prevenir vulnerabilidades XSS
   */
  function escapeHTML(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  /**
   * Desplaza el contenedor de mensajes hacia el final
   */
  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  /**
   * Abre o cierra la ventana del widget
   */
  function toggleWidget(forceState) {
    const shouldOpen = typeof forceState === "boolean" ? forceState : !widget.classList.contains("is-open");
    if (shouldOpen) {
      widget.classList.add("is-open");
      toggleBtn.setAttribute("aria-expanded", "true");
      setTimeout(() => {
        input.focus();
        scrollToBottom();
      }, 100);
    } else {
      widget.classList.remove("is-open");
      toggleBtn.setAttribute("aria-expanded", "false");
    }
  }

  // Event Listeners de control UI
  toggleBtn.addEventListener("click", () => toggleWidget());
  if (closeBtn) {
    closeBtn.addEventListener("click", () => toggleWidget(false));
  }

  // Control del modal de reinicio de conversación
  if (resetBtn && resetModal) {
    resetBtn.addEventListener("click", () => {
      resetModal.removeAttribute("hidden");
    });
  }

  if (modalCancelBtn && resetModal) {
    modalCancelBtn.addEventListener("click", () => {
      resetModal.setAttribute("hidden", "true");
    });
  }

  if (modalConfirmBtn && resetModal) {
    modalConfirmBtn.addEventListener("click", () => {
      resetConversation();
      resetModal.setAttribute("hidden", "true");
    });
  }

  /**
   * Reinicia la conversación al estado inicial
   */
  function resetConversation() {
    contextoActual = "";
    messagesContainer.innerHTML = `
      <div class="ai-msg ai-msg-assistant">
        <div class="ai-msg-bubble">
          ¡Hola! 🐾 Bienvenido a Pet Land. ¿En qué podemos orientarte hoy sobre nuestras atenciones y agendamiento?
        </div>
      </div>
      <div class="ai-suggestions" id="ai-suggestions">
        <button
          type="button"
          class="ai-suggestion-chip"
          data-question="¿Cómo puedo agendar una hora de atención?"
        >
          ¿Cómo agendar una hora?
        </button>
        <button
          type="button"
          class="ai-suggestion-chip"
          data-question="¿Cuál es el horario de atención de la clínica?"
        >
          ¿Cuál es el horario de atención?
        </button>
        <button
          type="button"
          class="ai-suggestion-chip"
          data-question="¿Dónde están ubicados en Puente Alto?"
        >
          ¿Dónde están ubicados?
        </button>
      </div>
    `;
    scrollToBottom();
  }

  /**
   * Renderiza los botones de acción (ej. enlaces a agendar, mapas, teléfono)
   */
  function renderAcciones(acciones) {
    if (!Array.isArray(acciones) || acciones.length === 0) return "";
    const htmlLinks = acciones.map((act) => {
      const isExternal = act.url && act.url.startsWith("http");
      const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${escapeHTML(act.url)}" class="ai-action-btn"${targetAttr}>${escapeHTML(act.label)}</a>`;
    }).join("");
    return `<div class="ai-msg-actions">${htmlLinks}</div>`;
  }

  /**
   * Renderiza las fichas de sugerencia para continuar la interacción
   */
  function renderSugerencias(sugerencias) {
    if (!Array.isArray(sugerencias) || sugerencias.length === 0) return "";
    const htmlChips = sugerencias.map((sug) => {
      return `<button type="button" class="ai-suggestion-chip" data-question="${escapeHTML(sug)}">${escapeHTML(sug)}</button>`;
    }).join("");
    return `<div class="ai-suggestions">${htmlChips}</div>`;
  }

  /**
   * Procesa y envía una consulta al backend PHP via fetch POST
   */
  async function enviarConsulta(textoMensaje) {
    const query = textoMensaje.trim();
    if (!query) return;

    // 1. Agregar mensaje del usuario a la interfaz
    const userMsgElem = document.createElement("div");
    userMsgElem.className = "ai-msg ai-msg-user";
    userMsgElem.innerHTML = `<div class="ai-msg-bubble">${escapeHTML(query)}</div>`;
    messagesContainer.appendChild(userMsgElem);

    // Limpiar input y scroll
    input.value = "";
    scrollToBottom();

    // Deshabilitar controles temporalmente
    input.disabled = true;
    if (sendBtn) sendBtn.disabled = true;

    // 2. Mostrar indicador de escritura (evitando duplicados)
    const existingIndicator = document.getElementById("ai-typing-indicator");
    if (existingIndicator) {
      existingIndicator.remove();
    }

    const typingElem = document.createElement("div");
    typingElem.className = "ai-msg ai-msg-assistant";
    typingElem.id = "ai-typing-indicator";

    const indicatorBubble = document.createElement("div");
    indicatorBubble.className = "ai-typing-indicator";
    indicatorBubble.setAttribute("aria-label", "El asistente está escribiendo...");

    for (let i = 0; i < 3; i++) {
      const dot = document.createElement("span");
      dot.className = "ai-typing-dot";
      indicatorBubble.appendChild(dot);
    }

    typingElem.appendChild(indicatorBubble);
    messagesContainer.appendChild(typingElem);
    scrollToBottom();

    const startTime = Date.now();
    const minNaturalDelayMs = 850;

    let response = null;
    let data = null;
    let fetchError = null;

    try {
      // 3. Petición HTTP POST al backend PHP determinístico
      response = await fetch("backend/chatbot/consulta.php", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8"
        },
        body: JSON.stringify({
          mensaje: query,
          contexto: contextoActual
        })
      });

      data = await response.json();
    } catch (err) {
      fetchError = err;
      console.error("Error en comunicación con chatbot:", err);
    } finally {
      // 4. Calcular tiempo transcurrido y esperar únicamente el tiempo restante hasta 850 ms
      const elapsed = Date.now() - startTime;
      if (elapsed < minNaturalDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, minNaturalDelayMs - elapsed));
      }

      // 5. Eliminar correctamente el indicador
      const currentIndicator = document.getElementById("ai-typing-indicator");
      if (currentIndicator) {
        currentIndicator.remove();
      }
    }

    // 6. Renderizar respuesta o error tras el retardo natural
    if (fetchError) {
      const networkErrorElem = document.createElement("div");
      networkErrorElem.className = "ai-msg ai-msg-assistant";
      networkErrorElem.innerHTML = `<div class="ai-msg-bubble">No fue posible conectar con el servidor. Por favor reintenta más tarde.</div>`;
      messagesContainer.appendChild(networkErrorElem);
    } else if (response && response.ok && data && data.success) {
      // Actualizar contexto conversacional si el backend retornó uno
      if (data.contexto || data.intencion) {
        contextoActual = data.contexto || data.intencion;
      }

      const botMsgElem = document.createElement("div");
      botMsgElem.className = "ai-msg ai-msg-assistant";
      
      const accionesHtml = renderAcciones(data.acciones);
      const sugerenciasHtml = renderSugerencias(data.sugerencias);

      botMsgElem.innerHTML = `
        <div class="ai-msg-bubble">${escapeHTML(data.mensaje)}</div>
        ${accionesHtml}
        ${sugerenciasHtml}
      `;

      messagesContainer.appendChild(botMsgElem);
    } else {
      // Error de validación o servidor
      const errorMsgElem = document.createElement("div");
      errorMsgElem.className = "ai-msg ai-msg-assistant";
      const msgText = (data && data.message) ? data.message : "No pudimos procesar tu consulta en este momento.";
      errorMsgElem.innerHTML = `<div class="ai-msg-bubble">${escapeHTML(msgText)}</div>`;
      messagesContainer.appendChild(errorMsgElem);
    }

    input.disabled = false;
    if (sendBtn) sendBtn.disabled = false;
    input.focus();
    scrollToBottom();
  }

  // Event listener para el formulario
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    enviarConsulta(input.value);
  });

  // Delegación de eventos para sugerencias (.ai-suggestion-chip)
  messagesContainer.addEventListener("click", (e) => {
    const chip = e.target.closest(".ai-suggestion-chip");
    if (chip) {
      const question = chip.getAttribute("data-question") || chip.innerText.trim();
      if (question) {
        enviarConsulta(question);
      }
    }
  });
});
