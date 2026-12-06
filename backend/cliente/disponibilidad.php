<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Consulta de Disponibilidad Real de Horarios
 * Retorna los bloques de horario en los que al menos un profesional compatible
 * se encuentra activo, trabajando en su jornada y libre de colisiones.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../utils/citas_helper.php';

try {
    $db = getDB();

    $idServicio    = isset($_GET['id_servicio']) ? (int)$_GET['id_servicio'] : 0;
    $fechaInput    = trim((string)($_GET['fecha'] ?? ''));
    $idProfesional = isset($_GET['id_profesional']) && is_numeric($_GET['id_profesional']) ? (int)$_GET['id_profesional'] : 0;

    if ($idServicio <= 0 || empty($fechaInput)) {
        echo json_encode([
            'success'              => true,
            'fecha'                => $fechaInput,
            'id_servicio'          => $idServicio,
            'id_profesional'       => $idProfesional,
            'horarios_disponibles' => []
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 1. Normalizar fecha (formato YYYY-MM-DD)
    $fechaNormalizada = $fechaInput;
    if (preg_match('/^\d{2}-\d{2}-\d{4}$/', $fechaInput)) {
        $p = explode('-', $fechaInput);
        $fechaNormalizada = "{$p[2]}-{$p[1]}-{$p[0]}";
    }

    $timestampCita = strtotime($fechaNormalizada);
    if ($timestampCita === false) {
        echo json_encode([
            'success'              => false,
            'message'              => 'La fecha ingresada es inválida.',
            'horarios_disponibles' => []
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $diasMapa = [
        'Monday'    => 'Lunes',
        'Tuesday'   => 'Martes',
        'Wednesday' => 'Miércoles',
        'Thursday'  => 'Jueves',
        'Friday'    => 'Viernes',
        'Saturday'  => 'Sábado',
        'Sunday'    => 'Domingo'
    ];
    $diaSemanaEsp = $diasMapa[date('l', $timestampCita)] ?? '';

    // Helpers seguros de string (soporte con o sin módulo mbstring)
    $fnStrLower = function(string $s): string {
        return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
    };

    $fnStrPos = function(string $haystack, string $needle): bool {
        if (function_exists('mb_strpos')) {
            return mb_strpos($haystack, $needle) !== false;
        }
        return strpos($haystack, $needle) !== false;
    };

    // 2. Obtener información del servicio (duración y nombre)
    $stmtSrv = $db->prepare("SELECT id_servicio, nombre_servicio, duracion_minutos, estado FROM servicios WHERE id_servicio = :id LIMIT 1");
    $stmtSrv->execute([':id' => $idServicio]);
    $srvData = $stmtSrv->fetch(PDO::FETCH_ASSOC);

    // Urgencias Veterinarias (ID 6) se atiende directamente y no mediante agendamiento electivo
    if (!$srvData || $srvData['estado'] !== 'activo' || (int)$idServicio === 6) {
        echo json_encode([
            'success'              => true,
            'fecha'                => $fechaNormalizada,
            'id_servicio'          => $idServicio,
            'id_profesional'       => $idProfesional,
            'horarios_disponibles' => [],
            'mensaje'              => ((int)$idServicio === 6)
                ? 'La atención de urgencias se coordina de inmediato por vía telefónica o presencial.'
                : 'Servicio no disponible.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $nombreServicio = (string)$srvData['nombre_servicio'];
    $duracionMin    = max(10, (int)$srvData['duracion_minutos']);

    // 3. Profesionales elegibles centralizados (idéntico a backend/cliente/citas.php)
    $profsElegibles = obtenerProfesionalesElegiblesParaServicio($db, $idServicio, $idProfesional);

    if (empty($profsElegibles)) {
        echo json_encode([
            'success'              => true,
            'fecha'                => $fechaNormalizada,
            'id_servicio'          => $idServicio,
            'id_profesional'       => $idProfesional,
            'horarios_disponibles' => []
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 5. Cargar turnos y citas existentes de los profesionales elegibles
    $inPlaceholders = implode(',', array_fill(0, count($profsElegibles), '?'));

    // Turnos para el día de la semana (consultas preparadas con placeholders posicionales)
    $sqlTurnos = "SELECT id_profesional, hora_inicio, hora_fin FROM horarios WHERE id_profesional IN ($inPlaceholders) AND dia_semana = ? AND activo = 1";
    $stmtH = $db->prepare($sqlTurnos);
    $paramsTurnos = array_merge($profsElegibles, [$diaSemanaEsp]);
    $stmtH->execute($paramsTurnos);
    $turnosRaw = $stmtH->fetchAll(PDO::FETCH_ASSOC);

    $turnosPorProf = [];
    foreach ($turnosRaw as $t) {
        $pId = (int)$t['id_profesional'];
        $shIniP = explode(':', (string)$t['hora_inicio']);
        $shFinP = explode(':', (string)$t['hora_fin']);
        $shIniSec = ((int)($shIniP[0] ?? 0)) * 3600 + ((int)($shIniP[1] ?? 0)) * 60 + ((int)($shIniP[2] ?? 0));
        $shFinSec = ((int)($shFinP[0] ?? 0)) * 3600 + ((int)($shFinP[1] ?? 0)) * 60 + ((int)($shFinP[2] ?? 0));

        $turnosPorProf[$pId][] = [
            'ini' => $shIniSec,
            'fin' => $shFinSec
        ];
    }

    // Citas existentes en la fecha (consultas preparadas con placeholders posicionales)
    $sqlCitas = "SELECT c.id_profesional, c.hora_cita, COALESCE(s.duracion_minutos, 30) AS duracion_minutos FROM citas c LEFT JOIN servicios s ON c.id_servicio = s.id_servicio WHERE c.id_profesional IN ($inPlaceholders) AND c.fecha_cita = ? AND c.estado NOT IN ('Cancelada')";
    $stmtC = $db->prepare($sqlCitas);
    $paramsCitas = array_merge($profsElegibles, [$fechaNormalizada]);
    $stmtC->execute($paramsCitas);
    $citasRaw = $stmtC->fetchAll(PDO::FETCH_ASSOC);

    $citasPorProf = [];
    foreach ($citasRaw as $c) {
        $pId = (int)$c['id_profesional'];
        $exIniP = explode(':', (string)$c['hora_cita']);
        $exIniSec = ((int)($exIniP[0] ?? 0)) * 3600 + ((int)($exIniP[1] ?? 0)) * 60 + ((int)($exIniP[2] ?? 0));
        $exDurMin = max(10, (int)$c['duracion_minutos']);
        $exFinSec = $exIniSec + ($exDurMin * 60);

        $citasPorProf[$pId][] = [
            'ini' => $exIniSec,
            'fin' => $exFinSec
        ];
    }

    // 6. Evaluar bloques de horario candidatos (08:00 a 20:00 en intervalos de 30 min)
    $bloquesCandidatos = [
        '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30',
        '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
        '18:00', '18:30', '19:00', '19:30'
    ];

    $horariosDisponibles = [];

    foreach ($bloquesCandidatos as $horaStr) {
        $p = explode(':', $horaStr);
        $reqIniSec = ((int)$p[0]) * 3600 + ((int)$p[1]) * 60;
        $reqFinSec = $reqIniSec + ($duracionMin * 60);

        $disponible = false;

        foreach ($profsElegibles as $profId) {
            // A. Verificar si trabaja en este rango
            $turnosProf = $turnosPorProf[$profId] ?? [];
            $enJornada = false;
            foreach ($turnosProf as $t) {
                if ($t['ini'] <= $reqIniSec && $reqFinSec <= $t['fin']) {
                    $enJornada = true;
                    break;
                }
            }
            if (!$enJornada) {
                continue;
            }

            // B. Verificar solapamiento de citas
            $citasProf = $citasPorProf[$profId] ?? [];
            $hayColision = false;
            foreach ($citasProf as $ex) {
                if (max($reqIniSec, $ex['ini']) < min($reqFinSec, $ex['fin'])) {
                    $hayColision = true;
                    break;
                }
            }
            if ($hayColision) {
                continue;
            }

            // Si llegamos aquí, este profesional puede atender la cita en este horario
            $disponible = true;
            break;
        }

        if ($disponible) {
            $horariosDisponibles[] = $horaStr;
        }
    }

    echo json_encode([
        'success'              => true,
        'fecha'                => $fechaNormalizada,
        'id_servicio'          => $idServicio,
        'id_profesional'       => $idProfesional,
        'horarios_disponibles' => $horariosDisponibles
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Cliente Error - Disponibilidad] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno al calcular la disponibilidad.'
    ], JSON_UNESCAPED_UNICODE);
}
