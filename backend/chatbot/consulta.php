<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Backend de Consulta para Chatbot Local
 *
 * Procesa consultas del asistente virtual de forma 100% determinística y local.
 * NO utiliza ni conecta con APIs externas de inteligencia artificial.
 *
 * Flujo:
 * 1. Validación de método HTTP (Solo POST).
 * 2. Recepción y validación de payload JSON (mensaje + contexto temporal opcional).
 * 3. Clasificación de intención mediante motor_reglas.php con scoring ponderado.
 * 4. Consulta a Base de Datos MySQL (PDO) o Base de Conocimiento local según intención.
 * 5. Respuesta JSON estructurada con datos, acciones contextuales y sugerencias precisas.
 */

// Encabezados de respuesta JSON y seguridad
header('Content-Type: application/json; charset=utf-8');
if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

// 1. Validar Método HTTP (Solo POST permitido)
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. Solo se acepta POST.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Leer y decodificar cuerpo de la petición (JSON)
$rawInput = file_get_contents('php://input');
$inputData = json_decode($rawInput, true);

// Manejo fallback si se envía como form-data convencional
if (!is_array($inputData)) {
    $inputData = $_POST;
}

$mensajeRaw = isset($inputData['mensaje']) ? trim((string)$inputData['mensaje']) : '';
$contextoRaw = isset($inputData['contexto']) ? trim((string)$inputData['contexto']) : '';

// 3. Validar presencia obligatoria del mensaje
if ($mensajeRaw === '') {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El mensaje es obligatorio.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 4. Cargar módulos de lógica local
require_once __DIR__ . '/motor_reglas.php';
require_once __DIR__ . '/conocimiento_base.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../utils/rate_limit_helper.php';

// 4.5. Rate Limiting Estricto para Chatbot Local (Fail-Closed, HTTP 429 con Retry-After)
// Política: Máximo 25 consultas por IP en una ventana de 5 minutos (300 segundos)
$windowSecondsChat = 300;
$maxChatbotIp      = 25;

$rawIp = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
$ipAddress = filter_var($rawIp, FILTER_VALIDATE_IP) ? $rawIp : '127.0.0.1';
if ($ipAddress === '::1') {
    $ipAddress = '127.0.0.1';
}

$chatKey = 'chatbot_ip_' . $ipAddress;
$currentChatCount = 0;

$chatAllowed = verificarEIncrementarRateLimitAtomico($chatKey, $maxChatbotIp, $windowSecondsChat, $currentChatCount);

if (!$chatAllowed) {
    header('Retry-After: ' . $windowSecondsChat);
    http_response_code(429);
    echo json_encode([
        'success'     => false,
        'message'     => 'Demasiadas consultas enviadas al asistente virtual. Por favor espera unos minutos.',
        'retry_after' => $windowSecondsChat
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 5. Limitar longitud máxima de entrada para prevenir abusos
$maxLongitud = 500;
$longitudMensaje = function_exists('mb_strlen') ? mb_strlen($mensajeRaw, 'UTF-8') : strlen($mensajeRaw);
if ($longitudMensaje > $maxLongitud) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => "El mensaje supera el límite permitido de {$maxLongitud} caracteres."
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    // 6. Clasificar intención y confianza en motor de reglas local considerando contexto
    $resultadoClasificacion = clasificarIntencion($mensajeRaw, $contextoRaw);
    $intencion = $resultadoClasificacion['intencion'];
    $confianza = $resultadoClasificacion['confianza'];

    $db = getDB();

    $respuesta = [
        'success'     => true,
        'intencion'   => $intencion,
        'confianza'   => $confianza,
        'mensaje'     => '',
        'acciones'    => [],
        'sugerencias' => [],
        'contexto'    => $intencion
    ];

    switch ($intencion) {
        // ── 1. SALUDOS ───────────────────────────────────────────────────────
        case INTENT_SALUDO:
            $infoSaludo = obtenerRespuestaSaludo();
            $respuesta['mensaje']     = $infoSaludo['mensaje'];
            $respuesta['acciones']    = $infoSaludo['acciones'];
            $respuesta['sugerencias'] = $infoSaludo['sugerencias'];
            break;

        // ── 2. DESPEDIDAS ────────────────────────────────────────────────────
        case INTENT_DESPEDIDA:
            $infoDesp = obtenerRespuestaDespedida();
            $respuesta['mensaje']     = $infoDesp['mensaje'];
            $respuesta['acciones']    = $infoDesp['acciones'];
            $respuesta['sugerencias'] = $infoDesp['sugerencias'];
            break;

        // ── 3. AGRADECIMIENTOS ───────────────────────────────────────────────
        case INTENT_AGRADECIMIENTO:
            $infoAgr = obtenerRespuestaAgradecimiento();
            $respuesta['mensaje']     = $infoAgr['mensaje'];
            $respuesta['acciones']    = $infoAgr['acciones'];
            $respuesta['sugerencias'] = $infoAgr['sugerencias'];
            break;

        // ── 4. AYUDA Y MENÚ DE OPCIONES ──────────────────────────────────────
        case INTENT_AYUDA:
            $infoAyuda = obtenerRespuestaAyuda();
            $respuesta['mensaje']     = $infoAyuda['mensaje'];
            $respuesta['acciones']    = $infoAyuda['acciones'];
            $respuesta['sugerencias'] = $infoAyuda['sugerencias'];
            break;

        // ── 5. UBICACIÓN Y CÓMO LLEGAR ───────────────────────────────────────
        case INTENT_UBICACION:
            $infoUbic = obtenerRespuestaUbicacion();
            $respuesta['mensaje']     = $infoUbic['mensaje'];
            $respuesta['acciones']    = $infoUbic['acciones'];
            $respuesta['sugerencias'] = $infoUbic['sugerencias'];
            break;

        // ── 6. CONTACTO DIRECTO Y TELÉFONOS ──────────────────────────────────
        case INTENT_CONTACTO:
            $infoCont = obtenerRespuestaContacto();
            $respuesta['mensaje']     = $infoCont['mensaje'];
            $respuesta['acciones']    = $infoCont['acciones'];
            $respuesta['sugerencias'] = $infoCont['sugerencias'];
            break;

        // ── 7. PRECIOS Y ARANCELES ───────────────────────────────────────────
        case INTENT_PRECIOS:
            $textoNorm = $resultadoClasificacion['texto_normalizado'] ?? $mensajeRaw;
            $infoPrecios = obtenerRespuestaPrecios($textoNorm);
            $respuesta['mensaje']     = $infoPrecios['mensaje'];
            $respuesta['acciones']    = $infoPrecios['acciones'];
            $respuesta['sugerencias'] = $infoPrecios['sugerencias'];
            break;

        // ── 8. SERVICIOS Y PRESTACIONES MÉDICAS (Consulta Dinámica a MySQL Sanitizada) ──
        case INTENT_SERVICIOS:
        case INTENT_SERVICIOS_PRECIOS:
            $textoNorm = $resultadoClasificacion['texto_normalizado'] ?? $mensajeRaw;
            $servicios = [];
            if ($db instanceof PDO) {
                try {
                    $stmt = $db->prepare("
                        SELECT id_servicio, nombre_servicio, descripcion, precio, duracion_minutos
                        FROM servicios
                        WHERE estado = 'activo'
                        ORDER BY id_servicio ASC
                    ");
                    $stmt->execute();
                    $servicios = $stmt->fetchAll(PDO::FETCH_ASSOC);
                } catch (Throwable) {
                    $servicios = [];
                }
            }

            if (!empty($servicios)) {
                $lineasServicios = [];
                $datosServicios = [];

                foreach ($servicios as $s) {
                    $precioFormateado = '$' . number_format((float)$s['precio'], 0, ',', '.');
                    $sId = (int)$s['id_servicio'];
                    if ($sId === 6) {
                        $lineasServicios[] = "• {$s['nombre_servicio']}: {$precioFormateado} ({$s['duracion_minutos']} min) — [Atención directa presencial o al +56 9 8765 4321; no agendable online]";
                    } else {
                        $lineasServicios[] = "• {$s['nombre_servicio']}: {$precioFormateado} ({$s['duracion_minutos']} min)";
                    }
                    $datosServicios[] = [
                        'id_servicio'      => $sId,
                        'nombre_servicio'  => $s['nombre_servicio'],
                        'descripcion'      => $s['descripcion'],
                        'precio'           => (float)$s['precio'],
                        'precio_formato'   => $precioFormateado,
                        'duracion_minutos' => (int)$s['duracion_minutos']
                    ];
                }

                $textoServicios = implode("\n", $lineasServicios);
                $numServicios = count($lineasServicios);
                $encabezadoServicios = $numServicios > 0 
                    ? "En Pet Land disponemos del siguiente catálogo oficial de {$numServicios} servicios médicos:"
                    : "En Pet Land disponemos de los siguientes servicios médicos veterinarios:";
                $respuesta['mensaje'] = "{$encabezadoServicios}\n\n{$textoServicios}\n\nTodos los procedimientos electivos son realizados por nuestro equipo médico veterinario. Puedes agendar una hora de atención médica directamente en nuestro portal web (Urgencias se atiende presencialmente o coordinando al +56 9 8765 4321).";
                $respuesta['datos'] = $datosServicios;
            } else {
                $infoServ = obtenerRespuestaServiciosInfo($textoNorm);
                $respuesta['mensaje'] = $infoServ['mensaje'];
            }

            $respuesta['acciones'] = [
                ['type' => 'link', 'label' => 'Agendar Hora', 'url' => 'agendar.html']
            ];
            $respuesta['sugerencias'] = [];
            break;

        // ── 9. EQUIPO MÉDICO Y ESPECIALIDADES (Consulta a MySQL) ─────────────
        case INTENT_ESPECIALIDADES:
        case INTENT_EQUIPO_MEDICO:
            $textoNorm = $resultadoClasificacion['texto_normalizado'] ?? $mensajeRaw;
            $tLower = mb_strtolower(trim($textoNorm), 'UTF-8');
            $esConsultaEspecifica = str_contains($tLower, 'cirug') || str_contains($tLower, 'opera') || str_contains($tLower, 'pabellon') ||
                                    str_contains($tLower, 'ecograf') || str_contains($tLower, 'ultrasonido') ||
                                    str_contains($tLower, 'dermatol') || str_contains($tLower, 'piel') ||
                                    str_contains($tLower, 'neurol') || str_contains($tLower, 'motora') ||
                                    str_contains($tLower, 'felin') || str_contains($tLower, 'gato') ||
                                    str_contains($tLower, 'dental') || str_contains($tLower, 'odontol');

            if ($esConsultaEspecifica) {
                $infoMed = obtenerRespuestaEquipoMedicoInfo($textoNorm);
                $respuesta['mensaje']     = $infoMed['mensaje'];
                $respuesta['acciones']    = $infoMed['acciones'];
                $respuesta['sugerencias'] = $infoMed['sugerencias'];
            } else {
                $profesionales = [];
                if ($db instanceof PDO) {
                    try {
                        $stmt = $db->prepare("
                            SELECT 
                                p.id_profesional, 
                                COALESCE(NULLIF(TRIM(p.nombre), ''), u.nombre) AS nombre, 
                                COALESCE(NULLIF(TRIM(p.apellido), ''), u.apellido) AS apellido, 
                                p.especialidad
                            FROM profesionales p
                            LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
                            WHERE p.estado = 'activo'
                              AND LOWER(COALESCE(NULLIF(TRIM(p.nombre), ''), u.nombre, '')) NOT LIKE '%prueba%'
                              AND LOWER(COALESCE(NULLIF(TRIM(p.nombre), ''), u.nombre, '')) NOT LIKE '%test%'
                            ORDER BY p.id_profesional ASC
                        ");
                        $stmt->execute();
                        $profesionales = $stmt->fetchAll(PDO::FETCH_ASSOC);
                    } catch (Throwable) {
                        $profesionales = [];
                    }
                }

                if (!empty($profesionales)) {
                    $lineasMedicos = [];
                    $datosMedicos = [];

                    foreach ($profesionales as $p) {
                        $nombreCompleto = trim("{$p['nombre']} {$p['apellido']}");
                        $lineasMedicos[] = "• Dr(a). {$nombreCompleto} — Especialidad: {$p['especialidad']}";
                        $datosMedicos[] = [
                            'id_profesional' => (int)$p['id_profesional'],
                            'nombre_completo'=> $nombreCompleto,
                            'especialidad'   => $p['especialidad']
                        ];
                    }

                    $textoMedicos = implode("\n", $lineasMedicos);
                    $respuesta['mensaje'] = "Nuestro equipo médico veterinario activo en Pet Land está compuesto por:\n\n{$textoMedicos}\n\nNota: Puedes seleccionar tu profesional y especialidad de preferencia al agendar tu cita médica en línea a través de nuestro portal web.";
                    $respuesta['datos'] = $datosMedicos;
                } else {
                    $infoMed = obtenerRespuestaEquipoMedicoInfo($textoNorm);
                    $respuesta['mensaje'] = $infoMed['mensaje'];
                }

                $respuesta['acciones'] = [
                    ['type' => 'link', 'label' => 'Agendar Hora', 'url' => 'agendar.html']
                ];
                $respuesta['sugerencias'] = [];
            }
            break;

        // ── 10. HORARIOS DE ATENCIÓN (Institucional Oficial) ─────────────────
        case INTENT_HORARIOS:
        case INTENT_HORARIOS_ATENCION:
            $textoNorm = $resultadoClasificacion['texto_normalizado'] ?? $mensajeRaw;
            $infoHor = obtenerRespuestaHorarios($textoNorm);
            $respuesta['mensaje']     = $infoHor['mensaje'];
            $respuesta['acciones']    = $infoHor['acciones'];
            $respuesta['sugerencias'] = $infoHor['sugerencias'];
            break;

        // ── 11. AGENDAMIENTO DE CITAS ────────────────────────────────────────
        case INTENT_AGENDAMIENTO:
            $infoAgenda = obtenerRespuestaAgendamiento();
            $respuesta['mensaje']     = $infoAgenda['mensaje'];
            $respuesta['acciones']    = $infoAgenda['acciones'];
            $respuesta['sugerencias'] = [];
            break;

        // ── 12. URGENCIAS Y EMERGENCIAS 24/7 ─────────────────────────────────
        case INTENT_URGENCIAS:
        case INTENT_URGENCIAS_CONTACTO:
            $textoNorm = $resultadoClasificacion['texto_normalizado'] ?? $mensajeRaw;
            $infoUrg = obtenerRespuestaUrgenciasContacto($textoNorm);
            $respuesta['mensaje']     = $infoUrg['mensaje'];
            $respuesta['acciones']    = $infoUrg['acciones'];
            $respuesta['sugerencias'] = [];
            break;

        // ── 13. INFORMACIÓN GENERAL Y CUIDADOS PREVENTIVOS ───────────────────
        case INTENT_INFORMACION_GENERAL:
        case INTENT_FAQ_PREVENTIVA:
            $infoFaq = obtenerRespuestaFaqPreventiva();
            $respuesta['mensaje']     = $infoFaq['mensaje'];
            $respuesta['acciones']    = $infoFaq['acciones'];
            $respuesta['sugerencias'] = [];
            break;

        // ── 14. CONSULTAS MÉDICAS Y SÍNTOMAS (Aviso de Seguridad y Medicamentos) ───
        case INTENT_CONSULTA_MEDICA:
            $infoMed = obtenerRespuestaConsultaMedica($resultadoClasificacion['texto_normalizado'] ?? '');
            $respuesta['mensaje']     = $infoMed['mensaje'];
            $respuesta['acciones']    = $infoMed['acciones'];
            $respuesta['sugerencias'] = [];
            break;

        // ── 15. RESPUESTAS CONTEXTUALES: AFIRMACIÓN / NEGACIÓN ───────────────
        case INTENT_CONTEXTUAL_AFIRMACION:
            $infoAfirm = obtenerRespuestaContextualAfirmacion($contextoRaw);
            $respuesta['mensaje']     = $infoAfirm['mensaje'];
            $respuesta['acciones']    = $infoAfirm['acciones'];
            $respuesta['sugerencias'] = [];
            break;

        case INTENT_CONTEXTUAL_NEGACION:
            $infoNeg = obtenerRespuestaContextualNegacion($contextoRaw);
            $respuesta['mensaje']     = $infoNeg['mensaje'];
            $respuesta['acciones']    = $infoNeg['acciones'];
            $respuesta['sugerencias'] = [];
            break;

        // ── 16. MIS CITAS (Verificación Estricta de Sesión) ──────────────────
        case INTENT_CLIENTE_MIS_CITAS:
            if (!estaAutenticado()) {
                $respuesta['mensaje'] = "Para consultar tus citas agendadas, recetas médicas y el historial de tus mascotas, debes iniciar sesión con tu cuenta de tutor.";
                $respuesta['acciones'] = [
                    ['type' => 'link', 'label' => 'Iniciar sesión', 'url' => 'login.html']
                ];
                $respuesta['sugerencias'] = [];
            } else {
                $idUsuarioSesion = (int)$_SESSION['usuario_id'];

                $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
                $stmtCli->execute([':id_usuario' => $idUsuarioSesion]);
                $cliente = $stmtCli->fetch(PDO::FETCH_ASSOC);

                if (!$cliente) {
                    $respuesta['mensaje'] = "No se encontró un perfil de tutor asociado a tu cuenta de usuario. Si necesitas agendar una nueva hora, puedes hacerlo en nuestro portal.";
                    $respuesta['acciones'] = [
                        ['type' => 'link', 'label' => 'Agendar Hora', 'url' => 'agendar.html']
                    ];
                    $respuesta['sugerencias'] = [];
                } else {
                    $idCliente = (int)$cliente['id_cliente'];

                    $stmtCitas = $db->prepare("
                        SELECT
                            c.id_cita,
                            c.fecha_cita,
                            c.hora_cita,
                            c.estado,
                            m.nombre AS mascota,
                            s.nombre_servicio,
                            CONCAT(COALESCE(NULLIF(TRIM(p.nombre), ''), u.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), u.apellido)) AS profesional
                        FROM citas c
                        JOIN mascotas m ON c.id_mascota = m.id_mascota
                        JOIN servicios s ON c.id_servicio = s.id_servicio
                        JOIN profesionales p ON c.id_profesional = p.id_profesional
                        LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
                        WHERE c.id_cliente = :id_cliente
                          AND c.estado IN ('Pendiente', 'Confirmada')
                        ORDER BY c.fecha_cita ASC, c.hora_cita ASC
                        LIMIT 5
                    ");
                    $stmtCitas->execute([':id_cliente' => $idCliente]);
                    $citas = $stmtCitas->fetchAll(PDO::FETCH_ASSOC);

                    if (!empty($citas)) {
                        $lineasCitas = [];
                        $datosCitas = [];

                        foreach ($citas as $c) {
                            $horaCita = substr($c['hora_cita'], 0, 5);
                            $lineasCitas[] = "• {$c['fecha_cita']} a las {$horaCita} hrs: {$c['mascota']} ({$c['nombre_servicio']}) con Dr(a). {$c['profesional']} [Estado: {$c['estado']}]";
                            $datosCitas[] = [
                                'id_cita'         => (int)$c['id_cita'],
                                'fecha'           => $c['fecha_cita'],
                                'hora'            => $horaCita,
                                'mascota'         => $c['mascota'],
                                'servicio'        => $c['nombre_servicio'],
                                'profesional'     => $c['profesional'],
                                'estado'          => $c['estado']
                            ];
                        }

                        $textoCitas = implode("\n", $lineasCitas);
                        $respuesta['mensaje'] = "Estas son tus próximas citas agendadas en Pet Land:\n\n{$textoCitas}";
                        $respuesta['datos'] = $datosCitas;
                        $respuesta['acciones'] = [];
                        $respuesta['sugerencias'] = [];
                    } else {
                        $respuesta['mensaje'] = "Actualmente no tienes citas médicas pendientes o confirmadas registradas en el sistema. Si deseas, puedes agendar una nueva hora de atención.";
                        $respuesta['acciones'] = [
                            ['type' => 'link', 'label' => 'Agendar Hora', 'url' => 'agendar.html']
                        ];
                        $respuesta['sugerencias'] = [];
                    }
                }
            }
            break;

        // ── 17. FALLBACK / NO RECONOCIDO ─────────────────────────────────────
        case INTENT_FALLBACK:
        default:
            $infoFb = obtenerRespuestaFallback();
            $respuesta['mensaje']     = $infoFb['mensaje'];
            $respuesta['acciones']    = $infoFb['acciones'];
            $respuesta['sugerencias'] = [];
            break;
    }

    // 7. Entregar respuesta JSON estructurada
    echo json_encode($respuesta, JSON_UNESCAPED_UNICODE);
    exit;

} catch (Throwable $e) {
    // Registro interno seguro sin exponer trazas técnicas al cliente
    error_log("[PetLand Chatbot Error]: " . $e->getMessage());

    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'No fue posible procesar la consulta.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
