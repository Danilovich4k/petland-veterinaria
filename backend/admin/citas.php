<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Citas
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
require_once __DIR__ . '/../utils/citas_helper.php';
require_once __DIR__ . '/../utils/pagos_helper.php';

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

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── 1. GET: Listar o Consultar Citas ────────────────────────────────
        case 'GET':
            $idCita = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_cita']) ? (int)$_GET['id_cita'] : null);
            $estado = isset($_GET['estado']) && $_GET['estado'] !== 'all' ? trim((string)$_GET['estado']) : null;
            $idProfesional = isset($_GET['profesional_id']) && $_GET['profesional_id'] !== 'all' ? (int)$_GET['profesional_id'] : (isset($_GET['id_profesional']) && $_GET['id_profesional'] !== 'all' ? (int)$_GET['id_profesional'] : null);
            $idCliente = isset($_GET['cliente_id']) ? (int)$_GET['cliente_id'] : (isset($_GET['id_cliente']) ? (int)$_GET['id_cliente'] : null);
            $fechaCita = isset($_GET['fecha']) ? trim((string)$_GET['fecha']) : (isset($_GET['fecha_cita']) ? trim((string)$_GET['fecha_cita']) : null);

            if ($idCita) {
                $stmt = $db->prepare("
                    SELECT
                        c.id_cita,
                        c.id_cliente,
                        c.id_mascota,
                        c.id_profesional,
                        c.id_servicio,
                        c.fecha_cita,
                        DATE_FORMAT(c.hora_cita, '%H:%i') AS hora,
                        c.hora_cita,
                        c.motivo,
                        c.estado,
                        c.observaciones,
                        c.fecha_creacion,
                        c.fecha_actualizacion,
                        m.nombre AS nombre_mascota,
                        m.especie,
                        m.raza,
                        m.sexo,
                        m.peso_kg,
                        m.foto_url,
                        CONCAT(u.nombre, ' ', u.apellido) AS nombre_cliente,
                        u.telefono AS telefono_cliente,
                        u.email AS email_cliente,
                        u.rut,
                        COALESCE(
                            CONCAT(v.nombre, ' ', v.apellido),
                            CONCAT(p.nombre, ' ', p.apellido),
                            'Dr. Veterinario'
                        ) AS nombre_profesional,
                        p.especialidad,
                        s.nombre_servicio,
                        s.precio,
                        s.duracion_minutos
                    FROM citas c
                    INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
                    INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
                    INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                    INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
                    LEFT JOIN usuarios v ON p.id_usuario = v.id_usuario
                    INNER JOIN servicios s ON c.id_servicio = s.id_servicio
                    WHERE c.id_cita = :id_cita
                    LIMIT 1
                ");
                $stmt->execute([':id_cita' => $idCita]);
                $cita = $stmt->fetch();

                if (!$cita) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Cita no encontrada.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (empty($cita['estado']) || $cita['estado'] === 'En atencion' || $cita['estado'] === 'En atención') {
                    $cita['estado'] = 'En atención';
                }

                echo json_encode([
                    'success' => true,
                    'data' => $cita
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Listado general con filtros
            $sql = "
                SELECT
                    c.id_cita,
                    c.id_cliente,
                    c.id_mascota,
                    c.id_profesional,
                    c.id_servicio,
                    c.fecha_cita,
                    DATE_FORMAT(c.hora_cita, '%H:%i') AS hora,
                    c.hora_cita,
                    c.motivo,
                    c.estado,
                    c.observaciones,
                    c.fecha_creacion,
                    c.fecha_actualizacion,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    m.foto_url,
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_cliente,
                    u.telefono AS telefono_cliente,
                    u.rut,
                    COALESCE(
                        CONCAT(v.nombre, ' ', v.apellido),
                        CONCAT(p.nombre, ' ', p.apellido),
                        'Dr. Veterinario'
                    ) AS nombre_profesional,
                    s.nombre_servicio,
                    s.precio
                FROM citas c
                INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
                INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
                LEFT JOIN usuarios v ON p.id_usuario = v.id_usuario
                INNER JOIN servicios s ON c.id_servicio = s.id_servicio
                WHERE 1=1
            ";

            $params = [];

            if ($estado) {
                if (mb_strtolower($estado, 'UTF-8') === 'en atencion' || mb_strtolower($estado, 'UTF-8') === 'en atención') {
                    $sql .= " AND (c.estado = 'En atención' OR c.estado = 'En atencion' OR c.estado = '' OR c.estado IS NULL)";
                } else {
                    $sql .= " AND c.estado = :estado";
                    $params[':estado'] = $estado;
                }
            }

            if ($idProfesional) {
                $sql .= " AND c.id_profesional = :id_profesional";
                $params[':id_profesional'] = $idProfesional;
            }

            if ($idCliente) {
                $sql .= " AND c.id_cliente = :id_cliente";
                $params[':id_cliente'] = $idCliente;
            }

            if ($fechaCita) {
                $sql .= " AND c.fecha_cita = :fecha_cita";
                $params[':fecha_cita'] = $fechaCita;
            }

            $sql .= " ORDER BY c.fecha_cita DESC, c.hora_cita ASC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $citas = $stmt->fetchAll();

            foreach ($citas as &$c) {
                if (empty($c['estado']) || $c['estado'] === 'En atencion' || $c['estado'] === 'En atención') {
                    $c['estado'] = 'En atención';
                }
            }
            unset($c);

            echo json_encode([
                'success' => true,
                'message' => 'Citas obtenidas correctamente.',
                'data' => $citas
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. POST: Crear Cita ─────────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idCliente     = isset($data['id_cliente']) ? (int)$data['id_cliente'] : (isset($data['cliente_id']) ? (int)$data['cliente_id'] : 0);
            $idMascota     = isset($data['id_mascota']) ? (int)$data['id_mascota'] : (isset($data['mascota_id']) ? (int)$data['mascota_id'] : 0);
            $idProfesional = isset($data['id_profesional']) ? (int)$data['id_profesional'] : (isset($data['profesional_id']) ? (int)$data['profesional_id'] : 0);
            $idServicio    = isset($data['id_servicio']) ? (int)$data['id_servicio'] : (isset($data['servicio_id']) ? (int)$data['servicio_id'] : 0);
            $fechaCita     = isset($data['fecha_cita']) ? trim((string)$data['fecha_cita']) : (isset($data['fecha']) ? trim((string)$data['fecha']) : '');
            $horaCita      = isset($data['hora_cita']) ? trim((string)$data['hora_cita']) : (isset($data['hora']) ? trim((string)$data['hora']) : '');
            $motivo        = isset($data['motivo']) ? trim((string)$data['motivo']) : '';
            $estado        = isset($data['estado']) ? trim((string)$data['estado']) : 'Pendiente';
            $observaciones = isset($data['observaciones']) ? trim((string)$data['observaciones']) : null;

            if (empty($motivo)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El motivo de la cita es obligatorio.'
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            if (!$idCliente || !$idMascota || !$idProfesional || !$idServicio || empty($fechaCita) || empty($horaCita)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Faltan campos obligatorios para registrar la cita.'
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            $lockAdquirido = false;

            try {
                $lockAdquirido = adquirirLockCita($db, $idProfesional, $fechaCita, 10);
                if (!$lockAdquirido) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El horario para este profesional se encuentra en proceso de reserva por otra solicitud. Por favor intente nuevamente en unos instantes.'
                    ], JSON_UNESCAPED_UNICODE);
                    break;
                }

                $db->beginTransaction();

                $valRes = validarDisponibilidadCita($db, $idProfesional, $idServicio, $fechaCita, $horaCita, null, true);
                if (!$valRes['success']) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code($valRes['code'] ?? 400);
                    echo json_encode([
                        'success' => false,
                        'message' => $valRes['message']
                    ], JSON_UNESCAPED_UNICODE);
                    break;
                }

                $horaCitaNormalizada = $valRes['hora_normalizada'] ?? (strlen($horaCita) === 5 ? $horaCita . ':00' : $horaCita);

                $stmtInsert = $db->prepare("
                    INSERT INTO citas (id_cliente, id_mascota, id_profesional, id_servicio, fecha_cita, hora_cita, motivo, estado, observaciones)
                    VALUES (:id_cliente, :id_mascota, :id_profesional, :id_servicio, :fecha_cita, :hora_cita, :motivo, :estado, :observaciones)
                ");

                $stmtInsert->execute([
                    ':id_cliente'     => $idCliente,
                    ':id_mascota'     => $idMascota,
                    ':id_profesional' => $idProfesional,
                    ':id_servicio'    => $idServicio,
                    ':fecha_cita'     => $fechaCita,
                    ':hora_cita'      => $horaCitaNormalizada,
                    ':motivo'         => $motivo,
                    ':estado'         => $estado,
                    ':observaciones'  => $observaciones
                ]);

                $newId = (int) $db->lastInsertId();
                $db->commit();

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => 'Cita registrada exitosamente.',
                    'data' => [
                        'id_cita' => $newId
                    ]
                ], JSON_UNESCAPED_UNICODE);
                break;

            } catch (Throwable $ePost) {
                if (isset($db) && $db->inTransaction()) {
                    $db->rollBack();
                }
                throw $ePost;
            } finally {
                if ($lockAdquirido) {
                    liberarLockCita($db, $idProfesional, $fechaCita);
                }
            }

        // ── 3. PUT / PATCH: Actualizar Cita ─────────────────────────────────
        case 'PUT':
        case 'PATCH':
            $idCita = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_cita']) ? (int)$_GET['id_cita'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];

            if (!$idCita && isset($data['id_cita'])) {
                $idCita = (int)$data['id_cita'];
            } elseif (!$idCita && isset($data['id'])) {
                $idCita = (int)$data['id'];
            }

            if (!$idCita) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de cita no especificado.'
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            // Consultar datos actuales de la cita
            $stmtCitaExist = $db->prepare("SELECT id_cita, id_profesional, id_servicio, fecha_cita, hora_cita, estado, observaciones FROM citas WHERE id_cita = :id LIMIT 1");
            $stmtCitaExist->execute([':id' => $idCita]);
            $citaExist = $stmtCitaExist->fetch(PDO::FETCH_ASSOC);

            if (!$citaExist) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'La cita especificada no existe.'], JSON_UNESCAPED_UNICODE);
                break;
            }

            // Extracción consistente de parámetros con soporte de alias
            $nuevoProf    = isset($data['id_profesional']) ? (int)$data['id_profesional'] : (isset($data['profesional_id']) ? (int)$data['profesional_id'] : null);
            $nuevoServ    = isset($data['id_servicio']) ? (int)$data['id_servicio'] : (isset($data['servicio_id']) ? (int)$data['servicio_id'] : null);
            $nuevaFecha   = isset($data['fecha_cita']) ? trim((string)$data['fecha_cita']) : (isset($data['fecha']) ? trim((string)$data['fecha']) : null);
            $nuevaHora    = isset($data['hora_cita']) ? trim((string)$data['hora_cita']) : (isset($data['hora']) ? trim((string)$data['hora']) : null);
            $nuevoCliente = isset($data['id_cliente']) ? (int)$data['id_cliente'] : (isset($data['cliente_id']) ? (int)$data['cliente_id'] : null);
            $nuevaMascota = isset($data['id_mascota']) ? (int)$data['id_mascota'] : (isset($data['mascota_id']) ? (int)$data['mascota_id'] : null);
            $nuevoEstado  = isset($data['estado']) ? trim((string)$data['estado']) : null;

            // Detección de cancelación
            $isActionCancel = (isset($_GET['action']) && $_GET['action'] === 'cancel')
                || (isset($data['action']) && $data['action'] === 'cancel')
                || ($nuevoEstado === 'Cancelada');

            // Normalización de horas para evitar falsos positivos de reprogramación (e.g. "10:00" vs "10:00:00")
            $horaExistenteNorm = substr((string)$citaExist['hora_cita'], 0, 5);
            $horaNuevaNorm     = ($nuevaHora !== null && $nuevaHora !== '') ? substr($nuevaHora, 0, 5) : null;

            $cambioAgenda = (
                ($nuevaFecha !== null && $nuevaFecha !== '' && $nuevaFecha !== $citaExist['fecha_cita'])
                || ($horaNuevaNorm !== null && $horaNuevaNorm !== $horaExistenteNorm)
                || ($nuevoProf !== null && $nuevoProf > 0 && $nuevoProf !== (int)$citaExist['id_profesional'])
                || ($nuevoServ !== null && $nuevoServ > 0 && $nuevoServ !== (int)$citaExist['id_servicio'])
            );

            // Detección de reactivación de cita cancelada hacia un estado activo
            $estadosActivos = ['Pendiente', 'Confirmada', 'En atención', 'En atencion'];
            $esReactivacion = ($citaExist['estado'] === 'Cancelada' && $nuevoEstado !== null && in_array($nuevoEstado, $estadosActivos, true));

            $fields = [];
            $params = [':id_cita' => $idCita];
            $lockAdquirido = false;
            $lockProf = 0;
            $lockFecha = '';

            try {
                if ($isActionCancel) {
                    $db->beginTransaction();
                    $fields[] = "estado = :estado";
                    $params[':estado'] = 'Cancelada';

                    $motivoCancel = trim((string)($data['motivo_cancelacion'] ?? (isset($data['observaciones']) && $data['observaciones'] !== ($data['motivo'] ?? '') ? $data['observaciones'] : '')));
                    if (!empty($motivoCancel)) {
                        $obsActual = (string)($citaExist['observaciones'] ?? '');
                        $notaCancel = "[Cancelada " . date('d/m/Y H:i') . "]: " . $motivoCancel;
                        $nuevaObs = !empty($obsActual) ? $obsActual . "\n" . $notaCancel : $notaCancel;
                        $fields[] = "observaciones = :observaciones";
                        $params[':observaciones'] = $nuevaObs;
                    }
                } elseif ($cambioAgenda || $esReactivacion) {
                    $targetProf   = ($nuevoProf !== null && $nuevoProf > 0) ? $nuevoProf : (int)$citaExist['id_profesional'];
                    $targetServ   = ($nuevoServ !== null && $nuevoServ > 0) ? $nuevoServ : (int)$citaExist['id_servicio'];
                    $targetFecha  = ($nuevaFecha !== null && $nuevaFecha !== '') ? $nuevaFecha : (string)$citaExist['fecha_cita'];
                    $targetHora   = ($nuevaHora !== null && $nuevaHora !== '') ? $nuevaHora : (string)$citaExist['hora_cita'];

                    $lockProf = $targetProf;
                    $lockFecha = $targetFecha;
                    $lockAdquirido = adquirirLockCita($db, $lockProf, $lockFecha, 10);

                    if (!$lockAdquirido) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'El horario para este profesional se encuentra en proceso de modificación por otra solicitud. Por favor intente nuevamente en unos instantes.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $db->beginTransaction();

                    $valRes = validarDisponibilidadCita($db, $targetProf, $targetServ, $targetFecha, $targetHora, $idCita, true);
                    if (!$valRes['success']) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code($valRes['code'] ?? 400);
                        echo json_encode([
                            'success' => false,
                            'message' => $valRes['message']
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $horaReprogramada = $valRes['hora_normalizada'] ?? (strlen($targetHora) === 5 ? $targetHora . ':00' : $targetHora);

                    $fields[] = "fecha_cita = :fecha_cita";
                    $params[':fecha_cita'] = $targetFecha;

                    $fields[] = "hora_cita = :hora_cita";
                    $params[':hora_cita'] = $horaReprogramada;

                    $fields[] = "id_profesional = :id_profesional";
                    $params[':id_profesional'] = $targetProf;

                    $fields[] = "id_servicio = :id_servicio";
                    $params[':id_servicio'] = $targetServ;

                    if ($nuevoCliente !== null && $nuevoCliente > 0) {
                        $fields[] = "id_cliente = :id_cliente";
                        $params[':id_cliente'] = $nuevoCliente;
                    }
                    if ($nuevaMascota !== null && $nuevaMascota > 0) {
                        $fields[] = "id_mascota = :id_mascota";
                        $params[':id_mascota'] = $nuevaMascota;
                    }

                    if ($nuevoEstado !== null) {
                        $fields[] = "estado = :estado";
                        $params[':estado'] = $nuevoEstado;
                    }
                    if (array_key_exists('motivo', $data)) {
                        $motivo = trim((string)$data['motivo']);
                        if ($motivo !== '') {
                            $fields[] = "motivo = :motivo";
                            $params[':motivo'] = $motivo;
                        }
                    }
                    if (isset($data['observaciones'])) {
                        $fields[] = "observaciones = :observaciones";
                        $params[':observaciones'] = trim((string)$data['observaciones']);
                    }
                } else {
                    $db->beginTransaction();

                    if ($nuevoCliente !== null && $nuevoCliente > 0) {
                        $fields[] = "id_cliente = :id_cliente";
                        $params[':id_cliente'] = $nuevoCliente;
                    }
                    if ($nuevaMascota !== null && $nuevaMascota > 0) {
                        $fields[] = "id_mascota = :id_mascota";
                        $params[':id_mascota'] = $nuevaMascota;
                    }
                    if ($nuevoEstado !== null) {
                        $fields[] = "estado = :estado";
                        $params[':estado'] = $nuevoEstado;
                    }
                    if (array_key_exists('motivo', $data)) {
                        $motivo = trim((string)$data['motivo']);
                        if ($motivo === '') {
                            if ($db->inTransaction()) {
                                $db->rollBack();
                            }
                            http_response_code(400);
                            echo json_encode([
                                'success' => false,
                                'message' => 'El motivo de la cita es obligatorio.'
                            ], JSON_UNESCAPED_UNICODE);
                            break;
                        }
                        $fields[] = "motivo = :motivo";
                        $params[':motivo'] = $motivo;
                    }
                    if (isset($data['observaciones'])) {
                        $fields[] = "observaciones = :observaciones";
                        $params[':observaciones'] = trim((string)$data['observaciones']);
                    }
                }

                if (empty($fields)) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'No se enviaron campos para actualizar.'
                    ], JSON_UNESCAPED_UNICODE);
                    break;
                }

                $sql = "UPDATE citas SET " . implode(', ', $fields) . " WHERE id_cita = :id_cita";
                $stmt = $db->prepare($sql);
                $stmt->execute($params);

                // AUD-15: Sincronización automática de cobros con citas (Administración)
                $estadoFinalCita = $isActionCancel ? 'Cancelada' : ($nuevoEstado ?? $citaExist['estado']);
                $pagoSinc = null;

                if ($estadoFinalCita === 'Completada') {
                    $resPago = generarPagoPendienteParaCita($db, $idCita, (int)($_SESSION['usuario_id'] ?? 0));
                    if ($resPago['success']) {
                        $pagoSinc = [
                            'id_pago'        => $resPago['id_pago'] ?? null,
                            'estado'         => $resPago['estado'] ?? 'Pendiente',
                            'already_exists' => $resPago['already_exists'] ?? false,
                            'monto'          => $resPago['monto'] ?? null
                        ];
                    }
                } elseif ($estadoFinalCita === 'Cancelada') {
                    $motivoCancelTexto = $motivoCancel ?? ($data['motivo_cancelacion'] ?? ($data['observaciones'] ?? null));
                    $resCanc = sincronizarCancelacionCita($db, $idCita, is_string($motivoCancelTexto) ? $motivoCancelTexto : null, (int)($_SESSION['usuario_id'] ?? 0));
                    $pagoSinc = $resCanc;
                }

                if ($db->inTransaction()) {
                    $db->commit();
                }

                echo json_encode([
                    'success' => true,
                    'message' => $isActionCancel ? 'Cita cancelada correctamente.' : 'Cita actualizada correctamente.',
                    'data' => [
                        'id_cita' => $idCita,
                        'estado'  => $estadoFinalCita,
                        'pago'    => $pagoSinc
                    ]
                ], JSON_UNESCAPED_UNICODE);
                break;

            } catch (Throwable $ePut) {
                if (isset($db) && $db->inTransaction()) {
                    $db->rollBack();
                }
                throw $ePut;
            } finally {
                if ($lockAdquirido && $lockProf > 0 && !empty($lockFecha)) {
                    liberarLockCita($db, $lockProf, $lockFecha);
                }
            }

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método HTTP no permitido.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Citas] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
