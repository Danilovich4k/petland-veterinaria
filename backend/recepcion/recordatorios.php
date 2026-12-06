<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Motor Dinámico de Recordatorios y Notificaciones
 * 
 * Agrega, consolida y clasifica recordatorios clínicos en tiempo real a partir
 * de las tablas operativas del sistema (citas, vacunas, tratamientos, mascotas, clientes).
 * 
 * Base de Datos: pet_land (o pet_land_qa en pruebas aisladas)
 * Métodos soportados: GET (consulta y filtrado de recordatorios)
 * Seguridad: Restringido estrictamente a personal de Recepción (id_rol = 2) y Administración (id_rol = 1).
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();
require_once __DIR__ . '/../config/database.php';

// 1. Validar autenticación
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Validar rol Recepcionista (id_rol = 2) o Administrador (id_rol = 1)
$idRol = obtenerIdRol();
if ($idRol !== 2 && $idRol !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido al personal de recepción y administración.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// Solo método GET permitido (módulo de solo lectura y cálculo al vuelo)
if ($method !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    echo json_encode([
        'success' => false,
        'message' => "Método {$method} no permitido. Este endpoint es exclusivamente de consulta (GET)."
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$db = getDB();

// ── Helpers Auxiliares ──────────────────────────────────────────────────────

/**
 * Sanitiza y formatea un número telefónico chileno a estándar internacional E.164
 */
function sanitizarTelefonoChileno(?string $rawTel): array {
    if (empty($rawTel)) {
        return ['valido' => false, 'numero' => '', 'formateado' => 'Sin teléfono'];
    }
    // Remover espacios, guiones, paréntesis y símbolos
    $limpio = preg_replace('/[^0-9]/', '', $rawTel);
    if (empty($limpio)) {
        return ['valido' => false, 'numero' => '', 'formateado' => 'Sin teléfono'];
    }

    // Si tiene 9 dígitos y empieza con 9 (ej. 978741545)
    if (strlen($limpio) === 9 && $limpio[0] === '9') {
        $e164 = '56' . $limpio;
        return [
            'valido'     => true,
            'numero'     => $e164,
            'formateado' => '+56 9 ' . substr($limpio, 1, 4) . ' ' . substr($limpio, 5, 4)
        ];
    }
    // Si tiene 11 dígitos y empieza con 569
    if (strlen($limpio) === 11 && substr($limpio, 0, 3) === '569') {
        $telLocal = substr($limpio, 2);
        return [
            'valido'     => true,
            'numero'     => $limpio,
            'formateado' => '+56 9 ' . substr($telLocal, 1, 4) . ' ' . substr($telLocal, 5, 4)
        ];
    }
    // Si tiene 8 dígitos (ej. 78741545)
    if (strlen($limpio) === 8) {
        $e164 = '569' . $limpio;
        return [
            'valido'     => true,
            'numero'     => $e164,
            'formateado' => '+56 9 ' . substr($limpio, 0, 4) . ' ' . substr($limpio, 4, 4)
        ];
    }

    // Teléfono de longitud no estándar pero numérico
    return [
        'valido'     => strlen($limpio) >= 8,
        'numero'     => $limpio,
        'formateado' => $rawTel
    ];
}

/**
 * Genera un enlace oficial de WhatsApp seguro sin disparar envíos automáticos
 */
function generarEnlaceWhatsApp(string $telefonoE164, string $mensaje): string {
    if (empty($telefonoE164)) {
        return '';
    }
    return 'https://wa.me/' . urlencode($telefonoE164) . '?text=' . rawurlencode($mensaje);
}

/**
 * Normaliza cadenas para comparaciones defensivas sin acentos
 */
function normalizarTextoLocal(?string $str): string {
    $str = mb_strtolower(trim((string)$str), 'UTF-8');
    $map = [
        'á'=>'a', 'é'=>'e', 'í'=>'i', 'ó'=>'o', 'ú'=>'u', 'ü'=>'u', 'ñ'=>'n',
        'Á'=>'a', 'É'=>'e', 'Í'=>'i', 'Ó'=>'o', 'Ú'=>'u', 'Ü'=>'u', 'Ñ'=>'n'
    ];
    return strtr($str, $map);
}

try {
    // 3. Parámetros de filtrado
    $tipoParam     = isset($_GET['tipo']) ? strtolower(trim((string)$_GET['tipo'])) : 'all';
    $urgenciaParam = isset($_GET['urgencia']) ? strtolower(trim((string)$_GET['urgencia'])) : 'all';
    $diasParam     = isset($_GET['dias']) ? (int)$_GET['dias'] : 15;
    $searchParam   = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

    // Validar ventana de días (1 a 60 días)
    if ($diasParam < 1) {
        $diasParam = 1;
    } elseif ($diasParam > 60) {
        $diasParam = 60;
    }

    // Validar tipo
    $tiposPermitidos = ['all', 'cita', 'citas', 'vacuna', 'vacunas', 'tratamiento', 'tratamientos'];
    if (!in_array($tipoParam, $tiposPermitidos, true)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => "Tipo de recordatorio inválido. Valores permitidos: 'all', 'citas', 'vacunas', 'tratamientos'."
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Validar urgencia
    $urgenciasPermitidas = ['all', 'vencido', 'hoy', 'manana', '24h', 'proximo'];
    if (!in_array($urgenciaParam, $urgenciasPermitidas, true)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => "Filtro de urgencia inválido. Valores permitidos: 'all', 'vencido', 'hoy', 'manana', 'proximo'."
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Definición de fechas relativas (zona horaria oficial America/Santiago)
    $dtHoy    = new DateTime('today');
    $dtManana = (clone $dtHoy)->modify('+1 day');
    $dtHasta  = (clone $dtHoy)->modify("+{$diasParam} days");
    $dtDesdePasado = (clone $dtHoy)->modify("-{$diasParam} days");

    $hoyStr    = $dtHoy->format('Y-m-d');
    $mananaStr = $dtManana->format('Y-m-d');
    $hastaStr  = $dtHasta->format('Y-m-d');
    $desdeStr  = $dtDesdePasado->format('Y-m-d');

    $recordatorios = [];

    // ── 4.1 Citas Próximas y Pendientes ─────────────────────────────────────
    if ($tipoParam === 'all' || in_array($tipoParam, ['cita', 'citas'], true)) {
        $sqlCitas = "
            SELECT 
                c.id_cita,
                c.fecha_cita,
                c.hora_cita,
                c.estado AS estado_cita,
                c.motivo,
                s.id_servicio,
                s.nombre_servicio,
                m.id_mascota,
                m.nombre AS nombre_mascota,
                m.especie AS especie_mascota,
                cl.id_cliente,
                uCli.nombre AS nombre_cliente,
                uCli.apellido AS apellido_cliente,
                uCli.telefono AS telefono_cliente,
                uCli.email AS email_cliente,
                p.id_profesional,
                CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS nombre_veterinario
            FROM citas c
            INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
            INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
            INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
            INNER JOIN servicios s ON c.id_servicio = s.id_servicio
            LEFT JOIN profesionales p ON c.id_profesional = p.id_profesional
            LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
            WHERE c.estado IN ('Pendiente', 'Confirmada', 'Reprogramada')
              AND c.fecha_cita BETWEEN :fecha_desde AND :fecha_hasta
            ORDER BY c.fecha_cita ASC, c.hora_cita ASC
        ";

        $stmtCitas = $db->prepare($sqlCitas);
        $stmtCitas->execute([
            ':fecha_desde' => $desdeStr,
            ':fecha_hasta' => $hastaStr
        ]);
        $citasRaw = $stmtCitas->fetchAll();

        foreach ($citasRaw as $c) {
            $fCita = $c['fecha_cita'];
            $diffDias = (int)$dtHoy->diff(new DateTime($fCita))->format('%r%a');

            // Determinar nivel de urgencia
            if ($fCita < $hoyStr) {
                $urgencia = 'vencido';
                $urgenciaLabel = 'Cita pasada pendiente';
                $urgenciaBadge = 'badge-cancelled';
            } elseif ($fCita === $hoyStr) {
                $urgencia = 'hoy';
                $urgenciaLabel = 'Hoy ' . substr((string)$c['hora_cita'], 0, 5);
                $urgenciaBadge = 'badge-pending';
            } elseif ($fCita === $mananaStr) {
                $urgencia = 'manana';
                $urgenciaLabel = 'Mañana ' . substr((string)$c['hora_cita'], 0, 5);
                $urgenciaBadge = 'badge-active';
            } else {
                $urgencia = 'proximo';
                $urgenciaLabel = 'En ' . $diffDias . ' días';
                $urgenciaBadge = 'badge-neutral';
            }

            // Subtipo
            $nomServ = $c['nombre_servicio'] ?? '';
            $esControl = (stripos($nomServ, 'control') !== false || stripos($nomServ, 'preventivo') !== false);
            $tipoKey = 'cita';
            $tipoLabel = $esControl ? 'Control preventivo' : 'Cita médica';
            $icono = $esControl ? '🩺' : '📅';

            $tutorNomCompleto = trim(($c['nombre_cliente'] ?? '') . ' ' . ($c['apellido_cliente'] ?? ''));
            $telInfo = sanitizarTelefonoChileno($c['telefono_cliente'] ?? null);

            $horaFmt = substr((string)$c['hora_cita'], 0, 5);
            $fechaFmt = date('d/m/Y', strtotime($fCita));

            // Mensaje sugerido de recordatorio para el tutor
            $msgWhatsApp = "Hola {$tutorNomCompleto}, te saludamos de Clínica Veterinaria Pet Land. Te recordamos tu cita para {$c['nombre_mascota']} ({$nomServ}) programada para el {$fechaFmt} a las {$horaFmt} hrs con {$c['nombre_veterinario']}. ¿Nos confirmas tu asistencia? ¡Muchas gracias!";
            $waUrl = $telInfo['valido'] ? generarEnlaceWhatsApp($telInfo['numero'], $msgWhatsApp) : '';

            $recordatorios[] = [
                'id'               => 'cita_' . $c['id_cita'],
                'id_referencia'    => (int)$c['id_cita'],
                'tipo'             => $tipoKey,
                'tipo_label'       => $tipoLabel,
                'icono'            => $icono,
                'titulo'           => $nomServ,
                'detalle'          => 'Horario: ' . $horaFmt . ' hrs · ' . (!empty($c['motivo']) ? $c['motivo'] : 'Atención agendada'),
                'estado_origen'    => $c['estado_cita'],
                'urgencia'         => $urgencia,
                'urgencia_label'   => $urgenciaLabel,
                'urgencia_badge'   => $urgenciaBadge,
                'fecha_evento'     => $fCita,
                'hora_evento'      => $horaFmt,
                'fecha_formateada' => $fechaFmt . ' ' . $horaFmt . ' hrs',
                'dias_diferencia'  => $diffDias,
                'mascota'          => [
                    'id_mascota' => (int)$c['id_mascota'],
                    'nombre'     => $c['nombre_mascota'],
                    'especie'    => $c['especie_mascota'] ?? 'Mascota'
                ],
                'tutor'            => [
                    'id_cliente'      => (int)$c['id_cliente'],
                    'nombre_completo' => $tutorNomCompleto ?: 'Tutor Pet Land',
                    'telefono'        => $telInfo['formateado'],
                    'email'           => $c['email_cliente'] ?? ''
                ],
                'profesional'      => [
                    'id_profesional' => (int)($c['id_profesional'] ?? 0),
                    'nombre'         => $c['nombre_veterinario'] ?? 'Profesional Veterinario'
                ],
                'contacto'         => [
                    'telefono_valido'     => $telInfo['valido'],
                    'telefono_e164'       => $telInfo['numero'],
                    'whatsapp_url'        => $waUrl,
                    'email_disponible'    => !empty($c['email_cliente'])
                ]
            ];
        }
    }

    // ── 4.2 Refuerzos de Vacunas y Desparasitaciones ─────────────────────────
    if ($tipoParam === 'all' || in_array($tipoParam, ['vacuna', 'vacunas'], true)) {
        $sqlVacunas = "
            SELECT 
                v.id_vacuna,
                v.nombre_vacuna,
                v.tipo AS tipo_vacuna,
                v.lote,
                v.fecha_aplicacion,
                v.fecha_proxima_dosis,
                v.observaciones,
                m.id_mascota,
                m.nombre AS nombre_mascota,
                m.especie AS especie_mascota,
                cl.id_cliente,
                uCli.nombre AS nombre_cliente,
                uCli.apellido AS apellido_cliente,
                uCli.telefono AS telefono_cliente,
                uCli.email AS email_cliente
            FROM vacunas v
            INNER JOIN mascotas m ON v.id_mascota = m.id_mascota
            INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
            INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
            WHERE v.fecha_proxima_dosis IS NOT NULL
              AND v.fecha_proxima_dosis BETWEEN :fecha_desde AND :fecha_hasta
              AND m.estado = 'activo'
            ORDER BY v.fecha_proxima_dosis ASC
        ";

        $stmtVac = $db->prepare($sqlVacunas);
        $stmtVac->execute([
            ':fecha_desde' => $desdeStr,
            ':fecha_hasta' => $hastaStr
        ]);
        $vacunasRaw = $stmtVac->fetchAll();

        foreach ($vacunasRaw as $v) {
            $fDosis = $v['fecha_proxima_dosis'];
            $diffDias = (int)$dtHoy->diff(new DateTime($fDosis))->format('%r%a');

            if ($fDosis < $hoyStr) {
                $urgencia = 'vencido';
                $urgenciaLabel = 'Refuerzo vencido (' . abs($diffDias) . 'd)';
                $urgenciaBadge = 'badge-cancelled';
            } elseif ($fDosis === $hoyStr) {
                $urgencia = 'hoy';
                $urgenciaLabel = 'Refuerzo para hoy';
                $urgenciaBadge = 'badge-pending';
            } elseif ($fDosis === $mananaStr) {
                $urgencia = 'manana';
                $urgenciaLabel = 'Refuerzo mañana';
                $urgenciaBadge = 'badge-active';
            } else {
                $urgencia = 'proximo';
                $urgenciaLabel = 'En ' . $diffDias . ' días';
                $urgenciaBadge = 'badge-neutral';
            }

            $esDesp = ($v['tipo_vacuna'] === 'Desparasitación');
            $tipoKey = 'vacuna';
            $tipoLabel = $esDesp ? 'Desparasitación' : 'Vacunación';
            $icono = $esDesp ? '🛡️' : '💉';

            $tutorNomCompleto = trim(($v['nombre_cliente'] ?? '') . ' ' . ($v['apellido_cliente'] ?? ''));
            $telInfo = sanitizarTelefonoChileno($v['telefono_cliente'] ?? null);
            $fechaFmt = date('d/m/Y', strtotime($fDosis));

            $msgWhatsApp = "Hola {$tutorNomCompleto}, desde Clínica Veterinaria Pet Land te recordamos que a {$v['nombre_mascota']} le corresponde su refuerzo de {$v['nombre_vacuna']} el día {$fechaFmt}. ¿Deseas agendar su hora de atención?";
            $waUrl = $telInfo['valido'] ? generarEnlaceWhatsApp($telInfo['numero'], $msgWhatsApp) : '';

            $recordatorios[] = [
                'id'               => 'vac_' . $v['id_vacuna'],
                'id_referencia'    => (int)$v['id_vacuna'],
                'tipo'             => $tipoKey,
                'tipo_label'       => $tipoLabel,
                'icono'            => $icono,
                'titulo'           => $v['nombre_vacuna'],
                'detalle'          => 'Refuerzo programado · Aplicada: ' . date('d/m/Y', strtotime((string)$v['fecha_aplicacion'])),
                'estado_origen'    => $v['tipo_vacuna'],
                'urgencia'         => $urgencia,
                'urgencia_label'   => $urgenciaLabel,
                'urgencia_badge'   => $urgenciaBadge,
                'fecha_evento'     => $fDosis,
                'hora_evento'      => 'Todo el día',
                'fecha_formateada' => $fechaFmt,
                'dias_diferencia'  => $diffDias,
                'mascota'          => [
                    'id_mascota' => (int)$v['id_mascota'],
                    'nombre'     => $v['nombre_mascota'],
                    'especie'    => $v['especie_mascota'] ?? 'Mascota'
                ],
                'tutor'            => [
                    'id_cliente'      => (int)$v['id_cliente'],
                    'nombre_completo' => $tutorNomCompleto ?: 'Tutor Pet Land',
                    'telefono'        => $telInfo['formateado'],
                    'email'           => $v['email_cliente'] ?? ''
                ],
                'profesional'      => null,
                'contacto'         => [
                    'telefono_valido'     => $telInfo['valido'],
                    'telefono_e164'       => $telInfo['numero'],
                    'whatsapp_url'        => $waUrl,
                    'email_disponible'    => !empty($v['email_cliente'])
                ]
            ];
        }
    }

    // ── 4.3 Tratamientos Médicos en Curso ───────────────────────────────────
    if ($tipoParam === 'all' || in_array($tipoParam, ['tratamiento', 'tratamientos'], true)) {
        $sqlTrat = "
            SELECT 
                t.id_tratamiento,
                t.titulo,
                t.descripcion,
                t.fecha_inicio,
                t.fecha_termino,
                t.estado AS estado_tratamiento,
                t.progreso_porcentaje,
                m.id_mascota,
                m.nombre AS nombre_mascota,
                m.especie AS especie_mascota,
                cl.id_cliente,
                uCli.nombre AS nombre_cliente,
                uCli.apellido AS apellido_cliente,
                uCli.telefono AS telefono_cliente,
                uCli.email AS email_cliente,
                p.id_profesional,
                CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), p.especialidad)) AS nombre_veterinario
            FROM tratamientos t
            INNER JOIN mascotas m ON t.id_mascota = m.id_mascota
            INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
            INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
            LEFT JOIN profesionales p ON t.id_profesional = p.id_profesional
            LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
            WHERE t.estado = 'En curso'
              AND (t.fecha_termino IS NULL OR t.fecha_termino BETWEEN :fecha_desde AND :fecha_hasta)
              AND m.estado = 'activo'
            ORDER BY COALESCE(t.fecha_termino, t.fecha_inicio) ASC
        ";

        $stmtTrat = $db->prepare($sqlTrat);
        $stmtTrat->execute([
            ':fecha_desde' => $desdeStr,
            ':fecha_hasta' => $hastaStr
        ]);
        $tratRaw = $stmtTrat->fetchAll();

        foreach ($tratRaw as $t) {
            $fTerm = $t['fecha_termino'] ?: $t['fecha_inicio'];
            $diffDias = (int)$dtHoy->diff(new DateTime($fTerm))->format('%r%a');

            if ($fTerm < $hoyStr) {
                $urgencia = 'vencido';
                $urgenciaLabel = 'Control pendiente (' . abs($diffDias) . 'd)';
                $urgenciaBadge = 'badge-cancelled';
            } elseif ($fTerm === $hoyStr) {
                $urgencia = 'hoy';
                $urgenciaLabel = 'Término / Control hoy';
                $urgenciaBadge = 'badge-pending';
            } elseif ($fTerm === $mananaStr) {
                $urgencia = 'manana';
                $urgenciaLabel = 'Término mañana';
                $urgenciaBadge = 'badge-active';
            } else {
                $urgencia = 'proximo';
                $urgenciaLabel = 'En ' . $diffDias . ' días';
                $urgenciaBadge = 'badge-neutral';
            }

            $tutorNomCompleto = trim(($t['nombre_cliente'] ?? '') . ' ' . ($t['apellido_cliente'] ?? ''));
            $telInfo = sanitizarTelefonoChileno($t['telefono_cliente'] ?? null);
            $fechaFmt = date('d/m/Y', strtotime($fTerm));

            $msgWhatsApp = "Hola {$tutorNomCompleto}, te saludamos de Pet Land para realizar seguimiento al tratamiento de {$t['nombre_mascota']} ({$t['titulo']}). ¿Cómo ha evolucionado? Quedamos a tu disposición.";
            $waUrl = $telInfo['valido'] ? generarEnlaceWhatsApp($telInfo['numero'], $msgWhatsApp) : '';

            $recordatorios[] = [
                'id'               => 'trat_' . $t['id_tratamiento'],
                'id_referencia'    => (int)$t['id_tratamiento'],
                'tipo'             => 'tratamiento',
                'tipo_label'       => 'Tratamiento / Seguimiento',
                'icono'            => '💊',
                'titulo'           => $t['titulo'],
                'detalle'          => 'Progreso: ' . ($t['progreso_porcentaje'] ?? 0) . '% · ' . (!empty($t['descripcion']) ? $t['descripcion'] : 'Seguimiento médico en curso'),
                'estado_origen'    => $t['estado_tratamiento'],
                'urgencia'         => $urgencia,
                'urgencia_label'   => $urgenciaLabel,
                'urgencia_badge'   => $urgenciaBadge,
                'fecha_evento'     => $fTerm,
                'hora_evento'      => 'Seguimiento',
                'fecha_formateada' => $fechaFmt,
                'dias_diferencia'  => $diffDias,
                'mascota'          => [
                    'id_mascota' => (int)$t['id_mascota'],
                    'nombre'     => $t['nombre_mascota'],
                    'especie'    => $t['especie_mascota'] ?? 'Mascota'
                ],
                'tutor'            => [
                    'id_cliente'      => (int)$t['id_cliente'],
                    'nombre_completo' => $tutorNomCompleto ?: 'Tutor Pet Land',
                    'telefono'        => $telInfo['formateado'],
                    'email'           => $t['email_cliente'] ?? ''
                ],
                'profesional'      => [
                    'id_profesional' => (int)($t['id_profesional'] ?? 0),
                    'nombre'         => $t['nombre_veterinario'] ?? 'Profesional Veterinario'
                ],
                'contacto'         => [
                    'telefono_valido'     => $telInfo['valido'],
                    'telefono_e164'       => $telInfo['numero'],
                    'whatsapp_url'        => $waUrl,
                    'email_disponible'    => !empty($t['email_cliente'])
                ]
            ];
        }
    }

    // ── 5. Ordenamiento Cronológico Canónico ─────────────────────────────────
    // Los más urgentes / vencidos / hoy van primero
    usort($recordatorios, function(array $a, array $b): int {
        $ordenUrgencia = ['vencido' => 1, 'hoy' => 2, 'manana' => 3, 'proximo' => 4];
        $uA = $ordenUrgencia[$a['urgencia']] ?? 99;
        $uB = $ordenUrgencia[$b['urgencia']] ?? 99;
        if ($uA !== $uB) {
            return $uA <=> $uB;
        }
        $fA = $a['fecha_evento'] . ' ' . ($a['hora_evento'] !== 'Todo el día' && $a['hora_evento'] !== 'Seguimiento' ? $a['hora_evento'] : '23:59');
        $fB = $b['fecha_evento'] . ' ' . ($b['hora_evento'] !== 'Todo el día' && $b['hora_evento'] !== 'Seguimiento' ? $b['hora_evento'] : '23:59');
        return strcmp($fA, $fB);
    });

    // ── 6. Filtrado Adicional de Urgencia y Búsqueda por Texto ────────────────
    if ($urgenciaParam !== 'all') {
        $urgFiltro = ($urgenciaParam === '24h') ? 'manana' : $urgenciaParam;
        $recordatorios = array_values(array_filter($recordatorios, function(array $r) use ($urgFiltro): bool {
            return $r['urgencia'] === $urgFiltro;
        }));
    }

    if ($searchParam !== '') {
        $q = normalizarTextoLocal($searchParam);
        $recordatorios = array_values(array_filter($recordatorios, function(array $r) use ($q): bool {
            $nomMasc  = normalizarTextoLocal($r['mascota']['nombre'] ?? '');
            $nomTutor = normalizarTextoLocal($r['tutor']['nombre_completo'] ?? '');
            $tel      = normalizarTextoLocal($r['tutor']['telefono'] ?? '');
            $tit      = normalizarTextoLocal($r['titulo'] ?? '');
            $det      = normalizarTextoLocal($r['detalle'] ?? '');
            return strpos($nomMasc, $q) !== false
                || strpos($nomTutor, $q) !== false
                || strpos($tel, $q) !== false
                || strpos($tit, $q) !== false
                || strpos($det, $q) !== false;
        }));
    }

    // ── 7. Resumen Estadístico de Recordatorios ──────────────────────────────
    $resumen = [
        'total'    => count($recordatorios),
        'hoy'      => 0,
        'manana'   => 0,
        'proximos' => 0,
        'vencidos' => 0,
        'por_tipo' => [
            'citas'        => 0,
            'vacunas'      => 0,
            'tratamientos' => 0
        ]
    ];

    foreach ($recordatorios as $r) {
        if ($r['urgencia'] === 'hoy') $resumen['hoy']++;
        elseif ($r['urgencia'] === 'manana') $resumen['manana']++;
        elseif ($r['urgencia'] === 'vencido') $resumen['vencidos']++;
        elseif ($r['urgencia'] === 'proximo') $resumen['proximos']++;

        $t = $r['tipo'];
        if ($t === 'cita') $resumen['por_tipo']['citas']++;
        elseif ($t === 'vacuna') $resumen['por_tipo']['vacunas']++;
        elseif ($t === 'tratamiento') $resumen['por_tipo']['tratamientos']++;
    }

    echo json_encode([
        'success'           => true,
        'total'             => count($recordatorios),
        'resumen'           => $resumen,
        'filtros_aplicados' => [
            'tipo'     => $tipoParam,
            'urgencia' => $urgenciaParam,
            'dias'     => $diasParam,
            'search'   => $searchParam
        ],
        'data'              => $recordatorios
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Error - Recordatorios Recepción] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error al procesar el catálogo de recordatorios.'
    ], JSON_UNESCAPED_UNICODE);
}

