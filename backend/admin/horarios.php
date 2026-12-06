<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Horarios (RF-10)
 * Base de Datos Oficial: pet_land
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

if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (obtenerIdRol() !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Se requiere rol de Administrador.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Normaliza y valida el día de la semana
 */
function normalizarDiaSemana(string $dia): ?string {
    $map = [
        'lunes'     => 'Lunes',
        'martes'    => 'Martes',
        'miercoles' => 'Miércoles',
        'miércoles' => 'Miércoles',
        'jueves'    => 'Jueves',
        'viernes'   => 'Viernes',
        'sabado'    => 'Sábado',
        'sábado'    => 'Sábado',
        'domingo'   => 'Domingo'
    ];
    $clean = mb_strtolower(trim($dia), 'UTF-8');
    return $map[$clean] ?? null;
}

/**
 * Formatea una hora en formato HH:MM:SS válido
 */
function normalizarHora(string $hora): ?string {
    $horaTrim = trim($hora);
    if (empty($horaTrim)) return null;
    $parts = explode(':', $horaTrim);
    if (count($parts) < 2) return null;
    $h = (int)$parts[0];
    $m = (int)$parts[1];
    $s = isset($parts[2]) ? (int)$parts[2] : 0;
    if ($h < 0 || $h > 23 || $m < 0 || $m > 59 || $s < 0 || $s > 59) {
        return null;
    }
    return sprintf('%02d:%02d:%02d', $h, $m, $s);
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── 1. GET: Consultar Horarios ──────────────────────────────────────
        case 'GET':
            $idProf = isset($_GET['profesional_id']) ? (int)$_GET['profesional_id'] : (isset($_GET['id_profesional']) ? (int)$_GET['id_profesional'] : null);
            $idHorario = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_horario']) ? (int)$_GET['id_horario'] : null);

            $sql = "
                SELECT
                    h.id_horario,
                    h.id_profesional,
                    h.dia_semana,
                    h.hora_inicio,
                    h.hora_fin,
                    h.activo,
                    p.especialidad,
                    CONCAT(COALESCE(p.nombre, u.nombre, ''), ' ', COALESCE(p.apellido, u.apellido, '')) AS nombre_profesional
                FROM horarios h
                INNER JOIN profesionales p ON h.id_profesional = p.id_profesional
                LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
                WHERE 1=1
            ";

            if ($idHorario) {
                $sql .= " AND h.id_horario = :id_horario";
                $stmt = $db->prepare($sql);
                $stmt->execute([':id_horario' => $idHorario]);
                $horario = $stmt->fetch();

                if (!$horario) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Horario no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                echo json_encode(['success' => true, 'data' => $horario], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($idProf) {
                $sql .= " AND h.id_profesional = :id_profesional";
                $sql .= " ORDER BY FIELD(h.dia_semana, 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'), h.hora_inicio ASC";
                $stmt = $db->prepare($sql);
                $stmt->execute([':id_profesional' => $idProf]);
            } else {
                $sql .= " ORDER BY h.id_profesional ASC, FIELD(h.dia_semana, 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'), h.hora_inicio ASC";
                $stmt = $db->query($sql);
            }

            $horarios = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'message' => 'Horarios obtenidos correctamente.',
                'data'    => $horarios
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. POST: Crear Nuevo Horario (RF-10) ─────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idProf   = isset($data['id_profesional']) ? (int)$data['id_profesional'] : 0;
            $rawDia   = (string)($data['dia_semana'] ?? '');
            $rawInicio= (string)($data['hora_inicio'] ?? $data['hora_apertura'] ?? '');
            $rawFin   = (string)($data['hora_fin'] ?? $data['hora_cierre'] ?? '');
            $activo   = isset($data['activo']) ? ((int)$data['activo'] === 1 ? 1 : 0) : 1;

            if ($idProf <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Debe seleccionar un profesional válido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 1. Validar que el profesional exista y esté activo
            $stmtProf = $db->prepare("SELECT id_profesional, estado FROM profesionales WHERE id_profesional = :id_profesional");
            $stmtProf->execute([':id_profesional' => $idProf]);
            $prof = $stmtProf->fetch(PDO::FETCH_ASSOC);

            if (!$prof) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El profesional seleccionado no existe en el sistema.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (strtolower((string)$prof['estado']) !== 'activo') {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'No es posible asignar horarios a un profesional inactivo.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Validar día de la semana
            $diaNormalizado = normalizarDiaSemana($rawDia);
            if (!$diaNormalizado) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Día de la semana inválido. Debe ser de Lunes a Domingo.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar horas
            $horaInicio = normalizarHora($rawInicio);
            $horaFin    = normalizarHora($rawFin);

            if (!$horaInicio || !$horaFin) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Las horas de inicio y término deben tener un formato de hora válido (HH:MM).'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 4. Validar hora_inicio < hora_fin
            if ($horaInicio >= $horaFin) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La hora de inicio debe ser estrictamente menor que la hora de término.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 5. Validar anti-solapamiento con otros turnos activos del mismo profesional en el mismo día
            if ($activo === 1) {
                $stmtConflict = $db->prepare("
                    SELECT id_horario, hora_inicio, hora_fin
                    FROM horarios
                    WHERE id_profesional = :id_profesional
                      AND dia_semana = :dia_semana
                      AND activo = 1
                      AND (:hora_inicio < hora_fin AND :hora_fin > hora_inicio)
                    LIMIT 1
                ");
                $stmtConflict->execute([
                    ':id_profesional' => $idProf,
                    ':dia_semana'     => $diaNormalizado,
                    ':hora_inicio'    => $horaInicio,
                    ':hora_fin'       => $horaFin
                ]);
                $conflicto = $stmtConflict->fetch(PDO::FETCH_ASSOC);

                if ($conflicto) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => "Existe un conflicto de horario: el profesional ya cuenta con un turno activo el día {$diaNormalizado} (" . substr($conflicto['hora_inicio'], 0, 5) . " - " . substr($conflicto['hora_fin'], 0, 5) . ") que se solapa con el rango solicitado."
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // 6. Insertar en tabla horarios
            $stmtInsert = $db->prepare("
                INSERT INTO horarios (id_profesional, dia_semana, hora_inicio, hora_fin, activo)
                VALUES (:id_profesional, :dia_semana, :hora_inicio, :hora_fin, :activo)
            ");
            $stmtInsert->execute([
                ':id_profesional' => $idProf,
                ':dia_semana'     => $diaNormalizado,
                ':hora_inicio'    => $horaInicio,
                ':hora_fin'       => $horaFin,
                ':activo'         => $activo
            ]);

            $newId = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Horario creado exitosamente.',
                'data'    => [
                    'id_horario'       => $newId,
                    'id_profesional'   => $idProf,
                    'dia_semana'       => $diaNormalizado,
                    'hora_inicio'      => substr($horaInicio, 0, 5),
                    'hora_fin'         => substr($horaFin, 0, 5),
                    'activo'           => $activo
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. PUT / PATCH: Actualizar Horario (RF-10) ───────────────────────
        case 'PUT':
        case 'PATCH':
            $idHorario = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_horario']) ? (int)$_GET['id_horario'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];

            if (!$idHorario && isset($data['id_horario'])) {
                $idHorario = (int)$data['id_horario'];
            } elseif (!$idHorario && isset($data['id'])) {
                $idHorario = (int)$data['id'];
            }

            if (!$idHorario) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de horario no especificado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 1. Obtener horario actual existente
            $stmtCurrent = $db->prepare("SELECT * FROM horarios WHERE id_horario = :id_horario");
            $stmtCurrent->execute([':id_horario' => $idHorario]);
            $current = $stmtCurrent->fetch(PDO::FETCH_ASSOC);

            if (!$current) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'El horario solicitado no existe.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $finalIdProf   = (int)$current['id_profesional'];
            $finalDia      = (string)$current['dia_semana'];
            $finalInicio   = (string)$current['hora_inicio'];
            $finalFin      = (string)$current['hora_fin'];
            $finalActivo   = (int)$current['activo'];

            $fields = [];
            $params = [':id_horario' => $idHorario];

            if (isset($data['id_profesional'])) {
                $pId = (int)$data['id_profesional'];
                if ($pId <= 0) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'ID de profesional inválido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $stmtPCheck = $db->prepare("SELECT id_profesional, estado FROM profesionales WHERE id_profesional = :id");
                $stmtPCheck->execute([':id' => $pId]);
                $pCheck = $stmtPCheck->fetch(PDO::FETCH_ASSOC);
                if (!$pCheck) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El profesional especificado no existe.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $finalIdProf = $pId;
                $fields[] = "id_profesional = :id_profesional";
                $params[':id_profesional'] = $pId;
            }

            if (isset($data['dia_semana'])) {
                $dNorm = normalizarDiaSemana((string)$data['dia_semana']);
                if (!$dNorm) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Día de la semana inválido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $finalDia = $dNorm;
                $fields[] = "dia_semana = :dia_semana";
                $params[':dia_semana'] = $dNorm;
            }

            if (isset($data['hora_inicio']) || isset($data['hora_apertura'])) {
                $hIni = normalizarHora((string)($data['hora_inicio'] ?? $data['hora_apertura']));
                if (!$hIni) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Hora de inicio inválida.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $finalInicio = $hIni;
                $fields[] = "hora_inicio = :hora_inicio";
                $params[':hora_inicio'] = $hIni;
            }

            if (isset($data['hora_fin']) || isset($data['hora_cierre'])) {
                $hFin = normalizarHora((string)($data['hora_fin'] ?? $data['hora_cierre']));
                if (!$hFin) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Hora de término inválida.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $finalFin = $hFin;
                $fields[] = "hora_fin = :hora_fin";
                $params[':hora_fin'] = $hFin;
            }

            if (isset($data['activo'])) {
                $actVal = ((int)$data['activo'] === 1 || $data['activo'] === true || $data['activo'] === '1') ? 1 : 0;
                $finalActivo = $actVal;
                $fields[] = "activo = :activo";
                $params[':activo'] = $actVal;
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'No se enviaron campos para actualizar.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Validar que hora_inicio < hora_fin
            if ($finalInicio >= $finalFin) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La hora de inicio debe ser estrictamente menor que la hora de término.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar anti-solapamiento (excluyendo el propio registro)
            if ($finalActivo === 1) {
                $stmtConflict = $db->prepare("
                    SELECT id_horario, hora_inicio, hora_fin
                    FROM horarios
                    WHERE id_profesional = :id_profesional
                      AND dia_semana = :dia_semana
                      AND activo = 1
                      AND id_horario != :id_horario
                      AND (:hora_inicio < hora_fin AND :hora_fin > hora_inicio)
                    LIMIT 1
                ");
                $stmtConflict->execute([
                    ':id_profesional' => $finalIdProf,
                    ':dia_semana'     => $finalDia,
                    ':id_horario'     => $idHorario,
                    ':hora_inicio'    => $finalInicio,
                    ':hora_fin'       => $finalFin
                ]);
                $conflicto = $stmtConflict->fetch(PDO::FETCH_ASSOC);

                if ($conflicto) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => "Existe un conflicto de horario: el profesional ya cuenta con otro turno activo el día {$finalDia} (" . substr($conflicto['hora_inicio'], 0, 5) . " - " . substr($conflicto['hora_fin'], 0, 5) . ") que se solapa con el rango solicitado."
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // 4. Ejecutar actualización
            $sql = "UPDATE horarios SET " . implode(', ', $fields) . " WHERE id_horario = :id_horario";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Horario actualizado correctamente.',
                'data'    => [
                    'id_horario'     => $idHorario,
                    'id_profesional' => $finalIdProf,
                    'dia_semana'     => $finalDia,
                    'hora_inicio'    => substr($finalInicio, 0, 5),
                    'hora_fin'       => substr($finalFin, 0, 5),
                    'activo'         => $finalActivo
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 4. DELETE: Eliminar Horario (RF-10) ──────────────────────────────
        case 'DELETE':
            $idHorario = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_horario']) ? (int)$_GET['id_horario'] : 0);
            if (!$idHorario) {
                $rawInput = file_get_contents('php://input');
                $data = json_decode($rawInput, true) ?? [];
                $idHorario = (int)($data['id_horario'] ?? $data['id'] ?? 0);
            }

            if (!$idHorario) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de horario no especificado para eliminar.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar que el horario exista
            $stmtCheck = $db->prepare("SELECT id_horario FROM horarios WHERE id_horario = :id_horario");
            $stmtCheck->execute([':id_horario' => $idHorario]);
            if (!$stmtCheck->fetch()) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'El horario que intentas eliminar no existe.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Eliminar registro
            $stmtDelete = $db->prepare("DELETE FROM horarios WHERE id_horario = :id_horario");
            $stmtDelete->execute([':id_horario' => $idHorario]);

            echo json_encode([
                'success' => true,
                'message' => 'Horario eliminado correctamente.'
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Horarios] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Ocurrió un error interno del servidor al procesar el horario.'], JSON_UNESCAPED_UNICODE);
}
