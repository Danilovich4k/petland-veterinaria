<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Disponibilidad Médica en Tiempo Real
 * Endpoints: GET (Consulta de horarios, veterinarios y bloques disponibles/reservados/bloqueados)
 * 
 * Corrección Fase 9.1:
 * - Algoritmo de intersección de intervalos semiabiertos: max(ini1, ini2) < min(fin1, fin2).
 * - Soporte de granularidad de 30 minutos y duraciones reales por servicio.
 * - Coherencia matemática estricta con validarHorarioYColisiones() de backend/recepcion/citas.php.
 * - Inclusión de datos enriquecidos de citas ocupadas para el panel de recepción.
 */

if (!headers_sent()) {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

// Configuración de zona horaria oficial del proyecto
date_default_timezone_set('America/Santiago');

require_once __DIR__ . '/../auth/session.php';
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
        'message' => 'Acceso restringido al personal de recepción.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$db = getDB();

try {
    $idProfesional = isset($_GET['id_profesional']) && is_numeric($_GET['id_profesional'])
        ? (int)$_GET['id_profesional']
        : 0;

    $idServicio = isset($_GET['id_servicio']) && is_numeric($_GET['id_servicio'])
        ? (int)$_GET['id_servicio']
        : 0;

    $fechaRaw = isset($_GET['fecha']) && !empty($_GET['fecha'])
        ? trim((string)$_GET['fecha'])
        : date('Y-m-d');

    $dtObj = DateTime::createFromFormat('Y-m-d', $fechaRaw);
    if (!$dtObj || $dtObj->format('Y-m-d') !== $fechaRaw) {
        $dtObj = DateTime::createFromFormat('d-m-Y', $fechaRaw);
        if (!$dtObj || $dtObj->format('d-m-Y') !== $fechaRaw) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Formato de fecha inválido. Debe ser YYYY-MM-DD o DD-MM-YYYY.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }
    $fecha = $dtObj->format('Y-m-d');

    // 3. Duración del slot candidato (por defecto 30 min o según servicio solicitado)
    $slotDurMin = 30;
    if ($idServicio > 0) {
        $stmtSrv = $db->prepare("
            SELECT id_servicio, duracion_minutos, estado 
            FROM servicios 
            WHERE id_servicio = :id 
            LIMIT 1
        ");
        $stmtSrv->execute([':id' => $idServicio]);
        $srvRow = $stmtSrv->fetch(PDO::FETCH_ASSOC);
        if ($srvRow && ($srvRow['estado'] ?? '') === 'activo') {
            $slotDurMin = max(1, (int)$srvRow['duracion_minutos']);
        }
    }

    // 4. Obtener lista de profesionales veterinarios activos
    $stmtProfs = $db->query("
        SELECT 
            p.id_profesional,
            COALESCE(
                NULLIF(TRIM(CONCAT(u.nombre, ' ', u.apellido)), ''),
                NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''),
                p.especialidad
            ) AS nombre_completo,
            CONCAT(
                'Dr(a). ', 
                COALESCE(
                    NULLIF(TRIM(CONCAT(u.nombre, ' ', u.apellido)), ''),
                    NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''),
                    p.especialidad
                )
            ) AS nombre_veterinario,
            p.especialidad,
            p.nro_colegiatura
        FROM profesionales p
        LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
        WHERE p.estado = 'activo' AND (u.estado = 'activo' OR p.id_usuario IS NULL)
        ORDER BY p.id_profesional ASC
    ");
    $profesionales = $stmtProfs->fetchAll(PDO::FETCH_ASSOC);

    // 5. Determinar día de la semana en español para la fecha consultada
    $diasMap = [
        1 => 'Lunes',
        2 => 'Martes',
        3 => 'Miércoles',
        4 => 'Jueves',
        5 => 'Viernes',
        6 => 'Sábado',
        7 => 'Domingo'
    ];
    $numDia = (int)$dtObj->format('N');
    $nombreDia = $diasMap[$numDia] ?? 'Lunes';

    // 6. Obtener horarios de trabajo configurados para el día
    $stmtHorarios = $db->prepare("
        SELECT id_profesional, hora_inicio, hora_fin, activo
        FROM horarios
        WHERE dia_semana = :dia AND activo = 1
        ORDER BY hora_inicio ASC
    ");
    $stmtHorarios->execute([':dia' => $nombreDia]);
    $horariosDiaRaw = $stmtHorarios->fetchAll(PDO::FETCH_ASSOC);

    // Pre-procesar turnos por profesional en segundos
    $turnosPorProf = [];
    foreach ($horariosDiaRaw as $h) {
        $pId = (int)$h['id_profesional'];
        $shIniParts = explode(':', (string)$h['hora_inicio']);
        $shFinParts = explode(':', (string)$h['hora_fin']);
        $shIniSec = ((int)($shIniParts[0] ?? 0)) * 3600 + ((int)($shIniParts[1] ?? 0)) * 60 + ((int)($shIniParts[2] ?? 0));
        $shFinSec = ((int)($shFinParts[0] ?? 0)) * 3600 + ((int)($shFinParts[1] ?? 0)) * 60 + ((int)($shFinParts[2] ?? 0));

        $turnosPorProf[$pId][] = [
            'ini' => $shIniSec,
            'fin' => $shFinSec
        ];
    }

    // 7. Obtener citas agendadas activas en la fecha solicitada con duración real del servicio
    $stmtCitas = $db->prepare("
        SELECT 
            c.id_cita,
            c.id_profesional,
            c.hora_cita,
            c.estado,
            c.motivo,
            COALESCE(s.duracion_minutos, 30) AS duracion_minutos,
            COALESCE(m.nombre, 'Mascota') AS nombre_mascota,
            COALESCE(s.nombre_servicio, 'Atención Médica') AS nombre_servicio,
            COALESCE(NULLIF(TRIM(CONCAT(u.nombre, ' ', u.apellido)), ''), 'Cliente') AS nombre_cliente
        FROM citas c
        LEFT JOIN mascotas m ON c.id_mascota = m.id_mascota
        LEFT JOIN clientes cl ON c.id_cliente = cl.id_cliente
        LEFT JOIN usuarios u ON cl.id_usuario = u.id_usuario
        LEFT JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.fecha_cita = :fecha 
          AND c.estado NOT IN ('Cancelada')
        ORDER BY c.hora_cita ASC
    ");
    $stmtCitas->execute([':fecha' => $fecha]);
    $citasDiaRaw = $stmtCitas->fetchAll(PDO::FETCH_ASSOC);

    // Pre-procesar intervalos ocupados por profesional en segundos
    $citasPorProf = [];
    foreach ($citasDiaRaw as $c) {
        $pId = (int)$c['id_profesional'];
        $cParts = explode(':', (string)$c['hora_cita']);
        $cIniH = (int)($cParts[0] ?? 0);
        $cIniM = (int)($cParts[1] ?? 0);
        $cIniSec = $cIniH * 3600 + $cIniM * 60 + (int)($cParts[2] ?? 0);
        $cDurMin = max(1, (int)$c['duracion_minutos']);
        $cFinSec = $cIniSec + ($cDurMin * 60);

        $cFinH = (int)floor($cFinSec / 3600);
        $cFinM = (int)floor(($cFinSec % 3600) / 60);

        $citasPorProf[$pId][] = [
            'id_cita'          => (int)$c['id_cita'],
            'id_profesional'   => $pId,
            'ini_sec'          => $cIniSec,
            'fin_sec'          => $cFinSec,
            'hora_inicio'      => sprintf('%02d:%02d', $cIniH, $cIniM),
            'hora_fin'         => sprintf('%02d:%02d', $cFinH, $cFinM),
            'duracion_minutos' => $cDurMin,
            'estado'           => (string)$c['estado'],
            'motivo'           => (string)($c['motivo'] ?? ''),
            'nombre_mascota'   => (string)$c['nombre_mascota'],
            'nombre_cliente'   => (string)$c['nombre_cliente'],
            'nombre_servicio'  => (string)$c['nombre_servicio']
        ];
    }

    // 8. Referencia temporal actual para verificar horarios transcurridos
    $ahora = new DateTime();
    $hoyStr = $ahora->format('Y-m-d');
    $horaActualSec = ((int)$ahora->format('H')) * 3600 + ((int)$ahora->format('i')) * 60 + ((int)$ahora->format('s'));

    // 9. Bloques candidatos en granularidad estándar de 30 minutos (08:00 a 19:30)
    $bloquesCandidatos = [
        '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
        '11:00', '11:30', '12:00', '12:30', '13:00', '13:30',
        '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
        '17:00', '17:30', '18:00', '18:30', '19:00', '19:30'
    ];

    $disponibilidad = [];

    $profsFiltrar = ($idProfesional > 0)
        ? array_filter($profesionales, fn($p) => (int)$p['id_profesional'] === $idProfesional)
        : $profesionales;

    foreach ($profsFiltrar as $prof) {
        $pId = (int)$prof['id_profesional'];
        $pNom = $prof['nombre_veterinario'];
        $turnosProf = $turnosPorProf[$pId] ?? [];
        $citasProf = $citasPorProf[$pId] ?? [];

        foreach ($bloquesCandidatos as $horaStr) {
            $hParts = explode(':', $horaStr);
            $bH = (int)$hParts[0];
            $bM = (int)$hParts[1];
            $candIniSec = $bH * 3600 + $bM * 60;
            $candFinSec = $candIniSec + ($slotDurMin * 60);

            $candFinH = (int)floor($candFinSec / 3600);
            $candFinM = (int)floor(($candFinSec % 3600) / 60);
            $candFinFmt = sprintf('%02d:%02d', $candFinH, $candFinM);

            // A. Detección de colisión por intervalos semiabiertos: max(ini1, ini2) < min(fin1, fin2)
            $citaMatch = null;
            foreach ($citasProf as $cp) {
                if (max($candIniSec, $cp['ini_sec']) < min($candFinSec, $cp['fin_sec'])) {
                    $citaMatch = $cp;
                    break;
                }
            }

            if ($citaMatch !== null) {
                $estadoBloque = 'Reservado';
                $badgeClass = 'badge-reserved';
                $detalle = "{$citaMatch['nombre_mascota']} ({$citaMatch['nombre_cliente']}) · {$citaMatch['nombre_servicio']} ({$citaMatch['hora_inicio']} a {$citaMatch['hora_fin']})";
                $idCita = $citaMatch['id_cita'];
                $citaInfo = [
                    'id_cita'          => $citaMatch['id_cita'],
                    'hora_inicio'      => $citaMatch['hora_inicio'],
                    'hora_fin'         => $citaMatch['hora_fin'],
                    'duracion_minutos' => $citaMatch['duracion_minutos'],
                    'nombre_mascota'   => $citaMatch['nombre_mascota'],
                    'nombre_cliente'   => $citaMatch['nombre_cliente'],
                    'nombre_servicio'  => $citaMatch['nombre_servicio'],
                    'estado'           => $citaMatch['estado']
                ];
            } else {
                $idCita = null;
                $citaInfo = null;

                // B. Verificar si cabe en la jornada laboral activa
                $enTurno = false;
                foreach ($turnosProf as $t) {
                    if ($t['ini'] <= $candIniSec && $candFinSec <= $t['fin']) {
                        $enTurno = true;
                        break;
                    }
                }

                if (!$enTurno) {
                    $estadoBloque = 'Bloqueado';
                    $badgeClass = 'badge-blocked';
                    $detalle = 'Fuera del horario de atención del profesional';
                } else {
                    // C. Verificar si la fecha u horario ya transcurrió hoy
                    if ($fecha < $hoyStr) {
                        $estadoBloque = 'Bloqueado';
                        $badgeClass = 'badge-blocked';
                        $detalle = 'Fecha ya transcurrida';
                    } elseif ($fecha === $hoyStr && $candIniSec <= $horaActualSec) {
                        $estadoBloque = 'Bloqueado';
                        $badgeClass = 'badge-blocked';
                        $detalle = 'Horario ya transcurrido';
                    } else {
                        $estadoBloque = 'Disponible';
                        $badgeClass = 'badge-available';
                        $detalle = 'Horario libre para agendamiento';
                    }
                }
            }

            $disponibilidad[] = [
                'id_profesional'     => $pId,
                'nombre_veterinario' => $pNom,
                'especialidad'       => $prof['especialidad'],
                'fecha'              => $fecha,
                'dia_semana'         => $nombreDia,
                'hora'               => $horaStr,
                'hora_label'         => $horaStr . ' hrs',
                'hora_inicio'        => $horaStr,
                'hora_fin'           => $candFinFmt,
                'duracion_minutos'   => $slotDurMin,
                'estado'             => $estadoBloque,
                'badge_class'        => $badgeClass,
                'detalle'            => $detalle,
                'id_cita'            => $idCita,
                'cita'               => $citaInfo
            ];
        }
    }

    echo json_encode([
        'success'           => true,
        'fecha'             => $fecha,
        'dia'               => $nombreDia,
        'id_servicio'       => $idServicio > 0 ? $idServicio : null,
        'duracion_slot_min' => $slotDurMin,
        'profesionales'     => $profesionales,
        'total_bloques'     => count($disponibilidad),
        'data'              => $disponibilidad
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Recepción Error - Disponibilidad] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
