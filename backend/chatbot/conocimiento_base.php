<?php
declare(strict_types=1);

/**
 * Pet Land — Base de Conocimiento Local Institucional
 *
 * Contiene información oficial y confirmada de Pet Land:
 * - Ubicación: Av. Concha y Toro 2450, Puente Alto, Santiago de Chile.
 * - Teléfono de Urgencias: +56 2 2890 4500 (Atención continua 24/7).
 * - Horarios: Lun-Sáb 08:30 a 20:00 hrs, Dom-Festivos 09:00 a 15:00 hrs.
 * - Catálogo de servicios y aranceles base confirmados.
 * - Equipo médico oficial.
 * - Cuidados preventivos y normativa nacional (Ley 21.020).
 * - Respuestas conversacionales naturales y seguras.
 *
 * 100% Determinístico, local y libre de dependencias o APIs externas.
 */

/**
 * Obtiene la configuración institucional centralizada de Pet Land.
 *
 * @return array<string, mixed>
 */
function obtenerDatosInstitucionales(): array {
    return [
        'nombre'           => 'Clínica Veterinaria Pet Land',
        'eslogan'          => 'Atención Médica Veterinaria de Excelencia con Filosofía Japonesa',
        'direccion'        => 'Av. Concha y Toro 2450, Puente Alto, Santiago, Chile',
        'comuna'           => 'Puente Alto',
        'region'           => 'Región Metropolitana',
        'telefono'         => '+56 9 8765 4321',
        'telefono_urgencia'=> '+56 9 8765 4321',
        'telefono_link'    => 'tel:+56987654321',
        'email'            => 'petland345@gmail.com',
        'email_link'       => 'mailto:petland345@gmail.com',
        'horario_semana'   => 'Lunes a Viernes de 09:00 a 19:00 hrs, Sábados de 09:00 a 14:00 hrs',
        'horario_festivos' => 'Domingos con turnos de atención rotativos de 10:00 a 14:00 hrs (programados y administrados manualmente)',
        'urgencias_regimen'=> 'Atención presencial o coordinación directa al teléfono institucional +56 9 8765 4321 (no se agenda por formulario web)',
        'url_agendar'      => 'agendar.html',
        'url_login'        => 'login.html',
        'url_servicios'    => 'index.html#servicios',
        'url_equipo'       => 'index.html#especialistas',
        'url_maps'         => 'https://www.google.com/maps/search/?api=1&query=Av.+Concha+y+Toro+2450,+Puente+Alto,+Santiago,+Chile'
    ];
}

/**
 * Retorna la respuesta para Saludo durante la conversación activa o inicial.
 *
 * @param bool $esContinuacion Si el saludo ocurre tras haber mostrado ya la bienvenida
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaSaludo(bool $esContinuacion = true): array {
    $info = obtenerDatosInstitucionales();

    if ($esContinuacion) {
        return [
            'mensaje'     => "¡Hola nuevamente! 🐾 ¿En qué puedo orientarte hoy sobre Pet Land?",
            'acciones'    => [],
            'sugerencias' => []
        ];
    }

    return [
        'mensaje'     => "¡Hola! 🐾 Bienvenido a {$info['nombre']}. ¿En qué podemos orientarte hoy sobre nuestros servicios, equipo veterinario o agendamiento?",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Qué servicios ofrecen?',
            '¿Cuáles son los horarios de atención?',
            '¿Dónde están ubicados?'
        ]
    ];
}

/**
 * Alias para la bienvenida inicial completa.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaBienvenida(): array {
    return obtenerRespuestaSaludo(false);
}

/**
 * Retorna la respuesta para Despedida.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaDespedida(): array {
    return [
        'mensaje'     => "¡Hasta luego! 🐾 Que tengas un excelente día junto a tu mascota. Si necesitas resolver cualquier otra duda o agendar una atención en Pet Land, aquí estaremos para orientarte.",
        'acciones'    => [],
        'sugerencias' => []
    ];
}

/**
 * Retorna la respuesta para Agradecimiento.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaAgradecimiento(): array {
    return [
        'mensaje'     => "¡Con mucho gusto! 🐾 En Pet Land estamos comprometidos con la salud y bienestar de tu mascota. Si deseas, también puedes consultar sobre nuestros horarios, profesionales o agendar una hora de atención.",
        'acciones'    => [],
        'sugerencias' => []
    ];
}

/**
 * Retorna la respuesta para Ayuda / Opciones.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaAyuda(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "¡Por supuesto! Como asistente de Pet Land puedo orientarte en:\n\n• 📅 Agendamiento de horas médicas y controles preventivos.\n• 🕒 Horarios de atención y política de urgencias veterinarias.\n• 📍 Ubicación en Puente Alto y cómo llegar.\n• 🩺 Catálogo completo de los 10 servicios oficiales y sus aranceles.\n• 👨‍⚕️ Equipo de los 6 médicos veterinarios y sus especialidades.\n• 📞 Canales de contacto institucional.\n\nEscríbeme con total confianza sobre lo que necesites consultar.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']],
            ['type' => 'link', 'label' => 'Ver Servicios', 'url' => $info['url_servicios']]
        ],
        'sugerencias' => [
            '¿Qué servicios tienen?',
            '¿Cuánto cuesta el control preventivo?',
            '¿Quién realiza ecografías?'
        ]
    ];
}

/**
 * Retorna la respuesta para consultas de Ubicación y Cómo Llegar.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaUbicacion(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "📍 UBICACIÓN PET LAND\n\nNuestra clínica veterinaria se encuentra ubicada en:\n{$info['direccion']}.\n\nContamos con estacionamiento para clientes y acceso para atención médica. Si deseas, también puedes revisar nuestros horarios o agendar una hora de atención en línea.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Abrir en Google Maps', 'url' => $info['url_maps']],
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Cuál es el horario de atención?',
            '¿Cuál es el teléfono?',
            '¿Qué servicios ofrecen?'
        ]
    ];
}

/**
 * Retorna la respuesta para Canales de Contacto Directo.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaContacto(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "📞 CANALES DE CONTACTO OFICIALES — PET LAND\n\n• Teléfono Institucional: {$info['telefono']}\n• Correo Electrónico: {$info['email']}\n• Dirección: {$info['direccion']}\n• Agendamiento en Línea: Disponible 24/7 en nuestro portal web para consultas electivas.\n\nNota sobre Urgencias: Para emergencias médicas críticas, acude de inmediato a nuestra clínica o comunícate al teléfono institucional.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Llamar a la Clínica', 'url' => $info['telefono_link']],
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Qué servicios ofrecen?',
            '¿Cuáles son los horarios de atención?',
            '¿Quiénes son los veterinarios?'
        ]
    ];
}

/**
 * Retorna la respuesta para consultas sobre Precios y Aranceles de Pet Land.
 *
 * @param string $textoNormalizado Texto de la consulta para detección de servicio específico
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaPrecios(string $textoNormalizado = ''): array {
    $info = obtenerDatosInstitucionales();
    $t = mb_strtolower(trim($textoNormalizado), 'UTF-8');

    // Detección de consultas sobre servicios específicos
    if (str_contains($t, 'control preventivo') || str_contains($t, 'control sano') || str_contains($t, 'preventivo')) {
        return [
            'mensaje'     => "🩺 Control Sano y Preventivo — Pet Land\n\n• Precio oficial: $20.000\n• Duración estimada: 30 minutos\n• Descripción: Evaluación clínica completa del paciente, control de constantes vitales, peso, estado nutricional y orientación preventiva.\n\nPuedes reservar este servicio directamente en nuestro portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Control Preventivo', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Qué servicios tienen?', '¿Quiénes son los veterinarios?']
        ];
    }

    if (str_contains($t, 'ecograf') || str_contains($t, 'ultrasonido abdominal')) {
        return [
            'mensaje'     => "🩺 Ecografía Abdominal — Pet Land\n\n• Precio oficial: $45.000\n• Duración estimada: 45 minutos\n• Profesional a cargo: Dra. Camila Herrera (Especialista en Ecografía Abdominal y Medicina Interna).\n• Descripción: Examen ultrasonográfico de alta resolución para evaluación de órganos abdominales.\n\nPuedes reservar este servicio en nuestro portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Ecografía', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Qué otros servicios tienen?', '¿Cuál es el horario de atención?']
        ];
    }

    if (str_contains($t, 'dental') || str_contains($t, 'dientes') || str_contains($t, 'limpieza dental') || str_contains($t, 'profilaxis')) {
        return [
            'mensaje'     => "🩺 Limpieza Dental por Ultrasonido — Pet Land\n\n• Precio oficial: $55.000\n• Duración estimada: 45 minutos\n• Profesional a cargo: Dr. Andrés Muñoz (Especialista en Odontología Dental y Cirugía).\n• Descripción: Destartraje supragingival y subgingival con ultrasonido, pulido y evaluación periodontal.\n\nPuedes agendar este procedimiento en nuestro portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Limpieza Dental', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuánto cuesta la consulta general?', '¿Quiénes son los veterinarios?']
        ];
    }

    if (str_contains($t, 'cirug') || str_contains($t, 'operacion') || str_contains($t, 'pabellon')) {
        return [
            'mensaje'     => "🩺 Cirugía y Procedimientos — Pet Land\n\n• Precio base oficial: $85.000\n• Duración estimada: 90 minutos\n• Equipo quirúrgico: Dr. Andrés Muñoz y Dr. Matías Silva.\n• Requisito clínico: Todo procedimiento quirúrgico requiere una evaluación prequirúrgica obligatoria para determinar exámenes preanestésicos y presupuesto exacto según complejidad.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Evaluación', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuánto cuesta la consulta general?', '¿Quién realiza cirugías?']
        ];
    }

    if (str_contains($t, 'esteriliz') || str_contains($t, 'castrac')) {
        return [
            'mensaje'     => "🩺 Esterilización Quirúrgica Felina / Canina — Pet Land\n\n• Precio oficial: $65.000\n• Duración estimada: 60 minutos\n• Equipo quirúrgico: Dr. Andrés Muñoz y Dr. Matías Silva.\n• Descripción: Procedimiento quirúrgico con anestesia monitorizada, incluye medicación analgesica intraoperatoria.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Esterilización', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuánto cuesta el control post-operatorio?', '¿Quién realiza cirugías?']
        ];
    }

    // Catálogo completo oficial de los 10 servicios en petland_produccion
    return [
        'mensaje'     => "Los aranceles oficiales vigentes en Pet Land son:\n\n" .
                         "1. Consulta Veterinaria General: $25.000 (30 min)\n" .
                         "2. Vacunación y Desparasitación: $18.000 (20 min)\n" .
                         "3. Control Sano y Preventivo: $20.000 (30 min)\n" .
                         "4. Consulta de Especialidad: $35.000 (45 min)\n" .
                         "5. Cirugía y Procedimientos: $85.000 (90 min)\n" .
                         "6. Urgencias Veterinarias: $45.000 (60 min) — [Atención inmediata presencial o al +56 9 8765 4321; no agendable online]\n" .
                         "7. Control Post-Operatorio: $15.000 (30 min)\n" .
                         "8. Limpieza Dental por Ultrasonido: $55.000 (45 min)\n" .
                         "9. Ecografía Abdominal: $45.000 (45 min)\n" .
                         "10. Esterilización Quirúrgica Felina / Canina: $65.000 (60 min)\n\n" .
                         "Puedes reservar cualquiera de las atenciones electivas directamente en nuestro portal web.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Quiénes son los veterinarios?',
            '¿Cuáles son los horarios de atención?',
            '¿Dónde están ubicados?'
        ]
    ];
}

/**
 * Retorna la respuesta para consultas sobre Agendamiento de Citas.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaAgendamiento(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "Para agendar una hora médica en Pet Land, puedes hacerlo en 3 sencillos pasos a través de nuestro portal web:\n\n1. Haz clic en el botón 'Agendar Hora' o accede a agendar.html.\n2. Selecciona el servicio requerido y el médico veterinario de tu preferencia.\n3. Escoge la fecha y bloque horario disponible, e ingresa los datos de tu mascota.\n\nNota: Las atenciones de Urgencias Veterinarias no se reservan por este formulario, sino de forma presencial o directa al +56 9 8765 4321.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Qué servicios ofrecen?',
            '¿Cuáles son los precios?',
            '¿Quiénes son los veterinarios?'
        ]
    ];
}

/**
 * Retorna la respuesta para consultas sobre Horarios de Atención y Disponibilidad.
 *
 * @param string $textoNormalizado Texto de la consulta para detección de días o turnos específicos
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaHorarios(string $textoNormalizado = ''): array {
    $info = obtenerDatosInstitucionales();
    $t = mb_strtolower(trim($textoNormalizado), 'UTF-8');

    // Detección de preguntas específicas sobre turnos dominicales o disponibilidad de fin de semana
    if (str_contains($t, 'domingo') || str_contains($t, 'festivo') || str_contains($t, 'fin de semana')) {
        return [
            'mensaje'     => "🕒 ATENCIÓN DOMINICAL EN PET LAND\n\n" .
                             "• Horario de atención dominical: 10:00 a 14:00 hrs.\n" .
                             "• Régimen de turnos: Los turnos dominicales son rotativos entre el cuerpo médico y se administran y programan de forma manual semanalmente.\n" .
                             "• Turno inicial activo: Corresponde al Dr. Andrés Muñoz (10:00 a 14:00 hrs). Ten presente que la disponibilidad de los siguientes domingos varía según la rotación interna del equipo.\n\n" .
                             "Para verificar la disponibilidad real de cupos y agendar una hora para el domingo próximo, consulta directamente nuestro formulario de agendamiento en línea.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Consultar Agenda en Línea', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuáles son los horarios de la semana?', '¿Quiénes son los veterinarios?']
        ];
    }

    return [
        'mensaje'     => "🕒 HORARIOS DE ATENCIÓN — PET LAND\n\n" .
                         "1. Horario Institucional de la Clínica:\n" .
                         "• Lunes a Viernes: 09:00 a 19:00 hrs.\n" .
                         "• Sábados: 09:00 a 14:00 hrs.\n" .
                         "• Domingos: Turnos éticos y de atención rotativos de 10:00 a 14:00 hrs (programación rotativa administrada manualmente).\n\n" .
                         "2. Horarios Individuales del Equipo Médico:\n" .
                         "• La jornada semanal de cada uno de nuestros 6 veterinarios está distribuida en bloques específicos según su especialidad.\n\n" .
                         "3. Disponibilidad Real de Reservas:\n" .
                         "• Para revisar los bloques y cupos exactos disponibles en tiempo real con cada profesional, te recomendamos ingresar a nuestro formulario de agendamiento web en agendar.html.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Ver Agenda y Reservar', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Atienden los domingos?',
            '¿Qué servicios tienen?',
            '¿Dónde están ubicados?'
        ]
    ];
}

/**
 * Retorna la respuesta para consultas sobre Urgencias y Emergencias Veterinarias.
 *
 * @param string $textoNormalizado Texto de la consulta
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaUrgenciasContacto(string $textoNormalizado = ''): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "🚨 POLÍTICA DE URGENCIAS VETERINARIAS — PET LAND\n\n" .
                         "Si tu mascota tiene una emergencia médica crítica (traumatismo, intoxicación, sangrado profuso o dificultad respiratoria):\n\n" .
                         "• Atención Presencial: Acude de inmediato a nuestra clínica en {$info['direccion']}.\n" .
                         "• Teléfono Institucional Confirmado: {$info['telefono']}.\n\n" .
                         "⚠️ INFORMACIÓN IMPORTANTE SOBRE RESERVAS:\n" .
                         "El servicio de Urgencias Veterinarias (arancel $45.000) NO se agenda mediante el formulario web normal de citas electivas. Toda urgencia debe ser coordinada directamente por vía telefónica o atendida de forma presencial para asegurar una estabilización oportuna.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Llamar a la Clínica', 'url' => $info['telefono_link']],
            ['type' => 'link', 'label' => 'Ver Ubicación en Mapa', 'url' => $info['url_maps']]
        ],
        'sugerencias' => [
            '¿Cuál es la dirección?',
            '¿Cuáles son los horarios de atención?',
            '¿Qué servicios tienen?'
        ]
    ];
}

/**
 * Retorna la respuesta para el catálogo de los 10 servicios oficiales.
 *
 * @param string $textoNormalizado Texto de la consulta
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaServiciosInfo(string $textoNormalizado = ''): array {
    $info = obtenerDatosInstitucionales();
    $t = mb_strtolower(trim($textoNormalizado), 'UTF-8');

    if (str_contains($t, 'dental') || str_contains($t, 'dientes') || str_contains($t, 'tártaro') || str_contains($t, 'profilaxis')) {
        return [
            'mensaje'     => "🦷 Limpieza Dental por Ultrasonido en Pet Land\n\n• Servicio: Destartraje supragingival y subgingival con ultrasonido y pulido coronario.\n• Arancel oficial: $55.000 (45 min).\n• Especialista a cargo: Dr. Andrés Muñoz (Odontología Dental y Cirugía).\n\nPuedes agendar este procedimiento seleccionando al profesional en el portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Limpieza Dental', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuáles son los precios?', '¿Quiénes son los veterinarios?']
        ];
    }

    if (str_contains($t, 'ecograf') || str_contains($t, 'ultrasonido')) {
        return [
            'mensaje'     => "🩺 Ecografía Abdominal en Pet Land\n\n• Servicio: Imagenología y ecografía abdominal de alta resolución.\n• Arancel oficial: $45.000 (45 min).\n• Especialista a cargo: Dra. Camila Herrera (Ecografía Abdominal y Medicina Interna).\n\nPuedes reservar este servicio en nuestro portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Ecografía', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuáles son los precios?', '¿Quiénes son los veterinarios?']
        ];
    }

    return [
        'mensaje'     => "En Pet Land disponemos del siguiente catálogo oficial de 10 prestaciones médicas:\n\n" .
                         "1. Consulta Veterinaria General — $25.000 — 30 min\n" .
                         "2. Vacunación y Desparasitación — $18.000 — 20 min\n" .
                         "3. Control Sano y Preventivo — $20.000 — 30 min\n" .
                         "4. Consulta de Especialidad — $35.000 — 45 min\n" .
                         "5. Cirugía y Procedimientos — $85.000 — 90 min\n" .
                         "6. Urgencias Veterinarias — $45.000 — 60 min (Atención directa presencial o al +56 9 8765 4321; no agendable online)\n" .
                         "7. Control Post-Operatorio — $15.000 — 30 min\n" .
                         "8. Limpieza Dental por Ultrasonido — $55.000 — 45 min\n" .
                         "9. Ecografía Abdominal — $45.000 — 45 min\n" .
                         "10. Esterilización Quirúrgica Felina / Canina — $65.000 — 60 min\n\n" .
                         "Todos los procedimientos electivos se pueden agendar a través de nuestro portal web.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Cuáles son los precios?',
            '¿Quiénes son los veterinarios?',
            '¿Cuál es el horario de atención?'
        ]
    ];
}

/**
 * Retorna la respuesta sobre el equipo de los 6 médicos veterinarios y sus especialidades.
 *
 * @param string $textoNormalizado Texto de la consulta para detección de especialidad médica
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaEquipoMedicoInfo(string $textoNormalizado = ''): array {
    $info = obtenerDatosInstitucionales();
    $t = mb_strtolower(trim($textoNormalizado), 'UTF-8');

    // Respuestas específicas por especialidad o procedimiento
    if (str_contains($t, 'cirug') || str_contains($t, 'opera') || str_contains($t, 'pabellon') || str_contains($t, 'trauma')) {
        return [
            'mensaje'     => "👨‍⚕️ EQUIPO DE CIRUGÍA — PET LAND\n\n" .
                             "Los procedimientos quirúrgicos y traumatológicos en Pet Land son realizados por:\n\n" .
                             "• Dr. Andrés Muñoz — Especialidad: Medicina Interna, Cirugía General y Odontología Dental.\n" .
                             "• Dr. Matías Silva — Especialidad: Cirugía y Traumatología Avanzada.\n\n" .
                             "Nota: Todo procedimiento quirúrgico requiere una evaluación médica prequirúrgica previa.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Evaluación Quirúrgica', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Quién realiza ecografías?', '¿Cuánto cuesta la cirugía?']
        ];
    }

    if (str_contains($t, 'ecograf') || str_contains($t, 'ultrasonido') || str_contains($t, 'imagen')) {
        return [
            'mensaje'     => "👩‍⚕️ ESPECIALIDAD EN ECOGRAFÍA — PET LAND\n\n" .
                             "Los exámenes ecográficos e imagenología abdominal en Pet Land son realizados por:\n\n" .
                             "• Dra. Camila Herrera — Especialidad: Medicina Interna, Felina y Ecografía Abdominal.\n\n" .
                             "Puedes seleccionar a la Dra. Camila Herrera directamente en nuestro formulario de agendamiento web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar con Dra. Camila Herrera', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuánto cuesta una ecografía?', '¿Quiénes más trabajan en la clínica?']
        ];
    }

    if (str_contains($t, 'dermatol') || str_contains($t, 'piel') || str_contains($t, 'alergia') || str_contains($t, 'nutric')) {
        return [
            'mensaje'     => "👩‍⚕️ ESPECIALIDAD EN DERMATOLOGÍA — PET LAND\n\n" .
                             "Las consultas dermatológicas, alergias y nutrición clínica en Pet Land son atendidas por:\n\n" .
                             "• Dra. Camila Fuentes — Especialidad: Dermatología y Nutrición Clínica.\n\n" .
                             "Puedes agendar una hora de especialidad con la Dra. Camila Fuentes en nuestro portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar con Dra. Camila Fuentes', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Quién atiende neurología?', '¿Cuánto cuesta la consulta de especialidad?']
        ];
    }

    if (str_contains($t, 'neurol') || str_contains($t, 'rehabilitac') || str_contains($t, 'motora')) {
        return [
            'mensaje'     => "👨‍⚕️ ESPECIALIDAD EN NEUROLOGÍA — PET LAND\n\n" .
                             "Las consultas neurológicas y de rehabilitación motora en Pet Land son atendidas por:\n\n" .
                             "• Dr. Nicolás Rojas — Especialidad: Neurología y Rehabilitación Motora.\n\n" .
                             "Puedes agendar tu hora con el Dr. Nicolás Rojas a través de nuestro portal de agendamiento web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar con Dr. Nicolás Rojas', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Quién atiende dermatología?', '¿Cuánto cuesta la consulta de especialidad?']
        ];
    }

    if (str_contains($t, 'felin') || str_contains($t, 'gato') || str_contains($t, 'gata') || str_contains($t, 'gatos')) {
        return [
            'mensaje'     => "🐱 ESPECIALISTAS EN MEDICINA FELINA — PET LAND\n\n" .
                             "El cuidado especializado y de bajo estrés para felinos en Pet Land está a cargo de:\n\n" .
                             "• Dra. Camila Herrera — Especialidad: Medicina Interna, Felina y Ecografía Abdominal.\n" .
                             "• Dra. Valentina Morales — Especialidad: Medicina Felina y Preventiva.\n\n" .
                             "Puedes seleccionar a cualquiera de las especialistas en nuestro portal web.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Consulta Felina', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Quién realiza cirugías?', '¿Cuáles son los precios?']
        ];
    }

    if (str_contains($t, 'dental') || str_contains($t, 'odontol')) {
        return [
            'mensaje'     => "🦷 ESPECIALIDAD EN ODONTOLOGÍA DENTAL — PET LAND\n\n" .
                             "Los procedimientos dentales y de profilaxis en Pet Land son realizados por:\n\n" .
                             "• Dr. Andrés Muñoz — Especialidad: Medicina Interna, Cirugía General y Odontología Dental.\n\n" .
                             "Puedes agendar tu hora dental con el Dr. Andrés Muñoz en nuestro portal de reservas.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Hora Dental', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => ['¿Cuánto cuesta la limpieza dental?', '¿Quiénes más trabajan en la clínica?']
        ];
    }

    // Listado completo de los 6 profesionales registrados en producción
    return [
        'mensaje'     => "Nuestro equipo médico veterinario en Pet Land está conformado por 6 profesionales registrados:\n\n" .
                         "• Dr. Andrés Muñoz — Especialidad: Medicina Interna, Cirugía General y Odontología Dental.\n" .
                         "• Dra. Camila Herrera — Especialidad: Medicina Interna, Felina y Ecografía Abdominal.\n" .
                         "• Dra. Valentina Morales — Especialidad: Medicina Felina y Preventiva.\n" .
                         "• Dr. Matías Silva — Especialidad: Cirugía y Traumatología Avanzada.\n" .
                         "• Dra. Camila Fuentes — Especialidad: Dermatología y Nutrición Clínica.\n" .
                         "• Dr. Nicolás Rojas — Especialidad: Neurología y Rehabilitación Motora.\n\n" .
                         "Nota: Las especialidades y asignaciones corresponden a información de demostración técnica del proyecto Pet Land y son coherentes con los filtros de disponibilidad del formulario de agendamiento web.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar con Especialista', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => [
            '¿Quién realiza cirugías?',
            '¿Quién realiza ecografías?',
            '¿Quién atiende dermatología?'
        ]
    ];
}


/**
 * Retorna la respuesta para consultas preventivas (vacunas, desparasitación, microchip, Ley Cholito).
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaFaqPreventiva(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "📋 GUÍA DE CUIDADOS PREVENTIVOS PET LAND\n\n• Vacunación Canina: Vacuna Óctuple/Séxtuple anual + Vacuna Antirrábica obligatoria desde los 2 meses.\n• Vacunación Felina: Triple Felina anual + Vacuna Antirrábica + Test y vacuna Leucemia.\n• Microchip & Ley 21.020 (Ley Cholito): Es obligatorio implantar el microchip subcutáneo homologado (15 dígitos) e inscribir a la mascota en el Registro Nacional de Mascotas.\n• Desparasitación: Interna cada 3 meses y externa mensual contra pulgas y garrapatas.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => []
    ];
}

/**
 * Retorna la respuesta segura para consultas médicas, medicamentos o ingestión accidental.
 *
 * @param string $textoNormalizado Texto limpio de la consulta del usuario
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaConsultaMedica(string $textoNormalizado = ''): array {
    $info = obtenerDatosInstitucionales();
    $texto = mb_strtolower(trim($textoNormalizado), 'UTF-8');

    // 1. Detectar si el usuario reporta una INGESTIÓN o CONSUMO YA OCURRIDO (Alerta de Urgencia Crítica)
    $esIngestionOcurrida = (bool)preg_match(
        '/\b(tomo|comio|ingirio|trago|consumio|se tomo|se comio|se trago|ingerido)\b/u',
        $texto
    );

    // Identificar especie mencionada (perro, gato, mascota)
    $especie = 'tu mascota';
    if (preg_match('/\b(gato|gata|gatito|gatita|michis?)\b/u', $texto)) {
        $especie = 'tu gato';
    } elseif (preg_match('/\b(perro|perra|perrito|perrita|canino)\b/u', $texto)) {
        $especie = 'tu perro';
    }

    // Identificar fármaco específico si se menciona
    $farmacoMencionado = '';
    if (str_contains($texto, 'ibuprofeno')) {
        $farmacoMencionado = 'ibuprofeno';
    } elseif (str_contains($texto, 'paracetamol')) {
        $farmacoMencionado = 'paracetamol';
    } elseif (str_contains($texto, 'aspirina')) {
        $farmacoMencionado = 'aspirina';
    } elseif (str_contains($texto, 'ketoprofeno')) {
        $farmacoMencionado = 'ketoprofeno';
    } elseif (str_contains($texto, 'tramadol')) {
        $farmacoMencionado = 'tramadol';
    }

    // ── CASO A: INGESTIÓN ACCIDENTAL / CONSUMO DE MEDICAMENTO (Elevación a Urgencia) ──
    if ($esIngestionOcurrida) {
        $detalleFarmaco = $farmacoMencionado !== '' ? " ({$farmacoMencionado})" : '';
        return [
            'mensaje'     => "🚨 URGENCIA MÉDICA: INGESTIÓN DE MEDICAMENTO\n\nSi {$especie} ingirió o consumió medicamentos{$detalleFarmaco}, se trata de una urgencia veterinaria potencialmente grave y tóxica. Debes acudir inmediatamente a atención médica veterinaria.\n\n⚠️ RECOMENDACIONES DE SEGURIDAD:\n• No induzcas el vómito ni administres leche o remedios caseros sin indicación profesional.\n• Trae contigo el envase o nombre del fármaco consumido si es posible.\n• Acude de inmediato a nuestro servicio de Urgencias 24/7 en {$info['direccion']} o llama al {$info['telefono_urgencia']}.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Llamar a Urgencias 24/7', 'url' => $info['telefono_link']],
                ['type' => 'link', 'label' => 'Abrir en Google Maps', 'url' => $info['url_maps']]
            ],
            'sugerencias' => []
        ];
    }

    // ── CASO B: CONSULTA SOBRE MEDICAMENTOS ESPECÍFICOS HUMANOS O PELIGROSOS ──
    // Ejemplo: "¿Puedo darle ibuprofeno a mi gato?", "¿Puedo darle paracetamol a mi perro?", "¿Puedo darle medicina humana?"
    if ($farmacoMencionado !== '' || str_contains($texto, 'humano') || str_contains($texto, 'humana')) {
        $nombreMed = $farmacoMencionado !== '' ? $farmacoMencionado : 'medicamentos humanos';
        return [
            'mensaje'     => "No debes administrar {$nombreMed} a {$especie} sin indicación veterinaria. Los medicamentos humanos pueden ser tóxicos para las mascotas.\n\nSi ya lo consumió, comunícate inmediatamente con un veterinario o acude a urgencias.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Llamar a Urgencias', 'url' => $info['telefono_link']],
                ['type' => 'link', 'label' => 'Agendar Consulta', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => []
        ];
    }

    // ── CASO C: CONSULTA GENERAL DE MEDICAMENTOS, DOSIS O REMEDIOS CASEROS ──
    // Ejemplo: "¿Qué medicamento le puedo dar a mi perro?", "¿Qué dosis darle?", "¿Puedo darle remedios caseros?", "¿Qué analgésico le doy?"
    $esConsultaGeneralFarmacos = (bool)preg_match(
        '/\b(que medicamento|que remedio|que dosis|cuanta dosis|dosis|analgesicos?|antiinflamatorios?|remedios? caseros?|automedicacion|puedo darle remedios|medicina)\b/u',
        $texto
    );

    if ($esConsultaGeneralFarmacos) {
        return [
            'mensaje'     => "No puedo indicar medicamentos ni dosis para mascotas sin una evaluación veterinaria. Lo más seguro es consultar directamente con un profesional.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Consulta', 'url' => $info['url_agendar']],
                ['type' => 'link', 'label' => 'Llamar a Urgencias', 'url' => $info['telefono_link']]
            ],
            'sugerencias' => []
        ];
    }

    // ── CASO D: CONSULTA GENERAL DE SÍNTOMAS O ENFERMEDAD ──
    // Ejemplo: "mi perro vomitó", "tiene diarrea", "está decaído"
    return [
        'mensaje'     => "⚠️ AVISO DE ORIENTACIÓN MÉDICA VETERINARIA\n\nPor la seguridad y bienestar de tu mascota, este asistente virtual no realiza diagnósticos médicos ni prescribe tratamientos o medicamentos. Cada paciente requiere una evaluación presencial por un médico veterinario.\n\n• Si tu mascota presenta síntomas leves o control general, te recomendamos agendar una consulta médica.\n• Si presenta síntomas graves (dificultad respiratoria, convulsiones, traumatismos, intoxicación o decaimiento severo), acude de inmediato a nuestro servicio de Urgencias 24/7 en {$info['direccion']} o llama al {$info['telefono_urgencia']}.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Llamar a Urgencias', 'url' => $info['telefono_link']],
            ['type' => 'link', 'label' => 'Agendar Consulta', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => []
    ];
}

/**
 * Retorna la respuesta para consultas de estado de citas de clientes.
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaMisCitasInfo(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "Para revisar tus citas agendadas, recetas médicas, fichas clínicas y vacunas registradas de tus mascotas, por favor inicia sesión en tu cuenta de tutor en el portal Pet Land.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Iniciar sesión', 'url' => $info['url_login']]
        ],
        'sugerencias' => []
    ];
}

/**
 * Retorna la respuesta ante confirmación contextual ('sí', 'claro', 'dale').
 *
 * @param string $contexto Último tema consultado
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaContextualAfirmacion(string $contexto): array {
    $info = obtenerDatosInstitucionales();
    return match ($contexto) {
        'INTENT_HORARIOS', 'INTENT_HORARIOS_ATENCION' => [
            'mensaje'     => "📍 Nuestra clínica está en {$info['direccion']}, Puente Alto.\n\nTambién puedes agendar tu hora en línea cuando lo desees:",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Abrir en Google Maps', 'url' => $info['url_maps']],
                ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => []
        ],
        'INTENT_UBICACION' => [
            'mensaje'     => "🕒 Nuestros horarios son:\n• {$info['horario_semana']}.\n• {$info['horario_festivos']}.\n• Urgencias: {$info['urgencias_regimen']}.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => []
        ],
        'INTENT_SERVICIOS', 'INTENT_SERVICIOS_PRECIOS', 'INTENT_PRECIOS', 'INTENT_ESPECIALIDADES', 'INTENT_EQUIPO_MEDICO', 'INTENT_FAQ_PREVENTIVA' => [
            'mensaje'     => "¡Excelente! Puedes agendar tu hora de atención médica directamente a través de nuestro portal web en el botón a continuación:",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => []
        ],
        default => [
            'mensaje'     => "¡Excelente! Si deseas, puedes consultar sobre servicios, horarios, aranceles o agendar una hora médica.",
            'acciones'    => [
                ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
            ],
            'sugerencias' => []
        ]
    };
}

/**
 * Retorna la respuesta ante negación contextual ('no', 'ninguna', 'no gracias').
 *
 * @param string $contexto Último tema consultado
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaContextualNegacion(string $contexto): array {
    return [
        'mensaje'     => "¡Entendido! 🐾 Quedo a tu total disposición si necesitas consultar sobre nuestros servicios, horarios, ubicación o agendar una hora en el futuro.",
        'acciones'    => [],
        'sugerencias' => []
    ];
}

/**
 * Retorna la respuesta para casos en que la consulta no coincida con una intención conocida (Fallback).
 *
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function obtenerRespuestaFallback(): array {
    $info = obtenerDatosInstitucionales();
    return [
        'mensaje'     => "No estoy seguro de haber entendido tu consulta. Si lo deseas, puedo ayudarte con información sobre horarios, ubicación, servicios, aranceles, agendamiento de horas y urgencias médicas.",
        'acciones'    => [
            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => $info['url_agendar']]
        ],
        'sugerencias' => []
    ];
}

/**
 * Mapea una intención detectada por el motor de reglas a su respuesta institucional estructurada.
 *
 * @param string $intencion Constante de intención
 * @param string $contexto Contexto de la conversación previa
 * @param string $textoNormalizado Texto de la consulta del usuario
 * @return array{mensaje: string, acciones: array<int, array<string, string>>, sugerencias: string[]}
 */
function resolverRespuestaPorIntencion(string $intencion, string $contexto = '', string $textoNormalizado = ''): array {
    return match ($intencion) {
        'INTENT_SALUDO'                         => obtenerRespuestaSaludo(),
        'INTENT_DESPEDIDA'                      => obtenerRespuestaDespedida(),
        'INTENT_AGRADECIMIENTO'                 => obtenerRespuestaAgradecimiento(),
        'INTENT_AYUDA'                          => obtenerRespuestaAyuda(),
        'INTENT_UBICACION'                      => obtenerRespuestaUbicacion(),
        'INTENT_CONTACTO'                       => obtenerRespuestaContacto(),
        'INTENT_PRECIOS'                        => obtenerRespuestaPrecios($textoNormalizado),
        'INTENT_AGENDAMIENTO'                   => obtenerRespuestaAgendamiento(),
        'INTENT_HORARIOS',
        'INTENT_HORARIOS_ATENCION'              => obtenerRespuestaHorarios($textoNormalizado),
        'INTENT_URGENCIAS',
        'INTENT_URGENCIAS_CONTACTO'             => obtenerRespuestaUrgenciasContacto($textoNormalizado),
        'INTENT_SERVICIOS',
        'INTENT_SERVICIOS_PRECIOS'              => obtenerRespuestaServiciosInfo($textoNormalizado),
        'INTENT_ESPECIALIDADES',
        'INTENT_EQUIPO_MEDICO'                  => obtenerRespuestaEquipoMedicoInfo($textoNormalizado),
        'INTENT_INFORMACION_GENERAL',
        'INTENT_FAQ_PREVENTIVA'                 => obtenerRespuestaFaqPreventiva(),
        'INTENT_CONSULTA_MEDICA'                => obtenerRespuestaConsultaMedica($textoNormalizado),
        'INTENT_CLIENTE_MIS_CITAS'              => obtenerRespuestaMisCitasInfo(),
        'INTENT_CONTEXTUAL_AFIRMACION'          => obtenerRespuestaContextualAfirmacion($contexto),
        'INTENT_CONTEXTUAL_NEGACION'            => obtenerRespuestaContextualNegacion($contexto),
        default                                 => obtenerRespuestaFallback()
    };
}
