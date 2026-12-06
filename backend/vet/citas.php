<?php
declare(strict_types=1);

/**
 * Pet Land — API Médica: Gestión de Citas del Veterinario
 * Base de Datos Oficial: pet_land
 * Alcance estricto: id_profesional resuelto desde la sesión PHP activa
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

// 1. Validar autenticación
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Validar rol Veterinario (id_rol = 3)
if (obtenerIdRol() !== 3) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido a profesionales médicos veterinarios.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$db = getDB();

try {
    // 3. Resolver id_profesional del veterinario autenticado
    $stmtProf = $db->prepare("
        SELECT id_profesional, estado 
        FROM profesionales 
        WHERE id_usuario = :id_usuario 
        LIMIT 1
    ");
    $stmtProf->execute([':id_usuario' => $idUsuario]);
    $prof = $stmtProf->fetch();

    if (!$prof || $prof['estado'] !== 'activo') {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Tu perfil profesional no se encuentra activo o no está registrado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $idProfesional = (int)$prof['id_profesional'];
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    switch ($method) {
        // ── 1. GET: Consultar Citas Asignadas u Opciones de Formulario ───────
        case 'GET':
            $action = $_GET['action'] ?? '';
            if ($action === 'options') {
                $stmtMascotas = $db->query("
                    SELECT 
                        m.id_mascota,
                        m.nombre AS nombre_mascota,
                        m.especie,
                        m.raza,
                        m.id_cliente,
                        CONCAT(IFNULL(u.nombre, ''), ' ', IFNULL(u.apellido, '')) AS nombre_tutor
                    FROM mascotas m
                    LEFT JOIN clientes cli ON m.id_cliente = cli.id_cliente
                    LEFT JOIN usuarios u ON cli.id_usuario = u.id_usuario
                    WHERE (m.estado = 'activo' OR m.estado IS NULL OR m.estado = '')
                    ORDER BY m.nombre ASC
                ");
                $mascotas = $stmtMascotas->fetchAll(PDO::FETCH_ASSOC);

                $stmtServicios = $db->query("
                    SELECT id_servicio, nombre_servicio, precio, duracion_minutos 
                    FROM servicios 
                    WHERE (estado = 'activo' OR estado IS NULL OR estado = '') 
                    ORDER BY nombre_servicio ASC
                ");
                $servicios = $stmtServicios->fetchAll(PDO::FETCH_ASSOC);

                echo json_encode([
                    'success' => true,
                    'data' => [
                        'mascotas' => $mascotas,
                        'servicios' => $servicios
                    ]
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $idCita = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_cita']) ? (int)$_GET['id_cita'] : null);
            $estado = isset($_GET['estado']) ? trim((string)$_GET['estado']) : '';
            $fecha  = isset($_GET['fecha']) ? trim((string)$_GET['fecha']) : '';
            $search = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            $sql = "
                SELECT 
                    c.id_cita,
                    c.id_cliente,
                    c.id_mascota,
                    c.id_profesional,
                    c.id_servicio,
                    c.fecha_cita,
                    c.hora_cita,
                    c.motivo,
                    c.observaciones,
                    c.estado,
                    IFNULL(m.nombre, 'Paciente') AS nombre_mascota,
                    m.especie,
                    m.raza,
                    m.sexo,
                    m.fecha_nacimiento,
                    m.peso_kg,
                    m.color,
                    m.microchip,
                    m.alergias_notas,
                    m.foto_url,
                    IFNULL(s.nombre_servicio, 'Consulta Médica') AS nombre_servicio,
                    IFNULL(s.precio, 0) AS precio,
                    IFNULL(s.duracion_minutos, 30) AS duracion_minutos,
                    s.descripcion AS descripcion_servicio,
                    cl.direccion AS direccion_tutor,
                    cl.comuna AS comuna_tutor,
                    u.nombre AS nombre_tutor,
                    u.apellido AS apellido_tutor,
                    CONCAT(IFNULL(u.nombre,''), ' ', IFNULL(u.apellido,'')) AS tutor_completo,
                    u.telefono AS telefono_tutor,
                    u.email AS email_tutor,
                    u.rut AS rut_tutor,
                    TRIM(CONCAT('Dr(a). ', COALESCE(
                        NULLIF(TRIM(CONCAT(IFNULL(uProf.nombre, ''), ' ', IFNULL(uProf.apellido, ''))), ''),
                        NULLIF(TRIM(CONCAT(IFNULL(p.nombre, ''), ' ', IFNULL(p.apellido, ''))), ''),
                        'Veterinario'
                    ))) AS nombre_veterinario,
                    IFNULL(p.especialidad, 'Medicina Veterinaria') AS especialidad_veterinario
                FROM citas c
                LEFT JOIN mascotas m ON c.id_mascota = m.id_mascota
                LEFT JOIN servicios s ON c.id_servicio = s.id_servicio
                LEFT JOIN clientes cl ON (c.id_cliente = cl.id_cliente OR m.id_cliente = cl.id_cliente)
                LEFT JOIN usuarios u ON cl.id_usuario = u.id_usuario
                INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
                LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
                WHERE c.id_profesional = :id_prof
            ";

            $params = [':id_prof' => $idProfesional];

            // Consulta individual de detalle
            if ($idCita) {
                $sql .= " AND c.id_cita = :id_cita LIMIT 1";
                $params[':id_cita'] = $idCita;

                $stmt = $db->prepare($sql);
                $stmt->execute($params);
                $cita = $stmt->fetch();

                if ($cita) {
                    if (empty($cita['estado']) || $cita['estado'] === 'En atencion' || $cita['estado'] === 'En atención') {
                        $cita['estado'] = 'En atención';
                    }
                } else {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Cita no encontrada o no está asignada a tu perfil médico.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                echo json_encode([
                    'success' => true,
                    'data'    => $cita
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Filtros de listado
            if (!empty($estado) && $estado !== 'all') {
                if (mb_strtolower($estado, 'UTF-8') === 'en atencion' || mb_strtolower($estado, 'UTF-8') === 'en atención') {
                    $sql .= " AND (c.estado = 'En atención' OR c.estado = 'En atencion' OR c.estado = '' OR c.estado IS NULL)";
                } else {
                    $sql .= " AND c.estado = :estado";
                    $params[':estado'] = $estado;
                }
            }

            if (!empty($fecha)) {
                $sql .= " AND c.fecha_cita = :fecha";
                $params[':fecha'] = $fecha;
            }

            if (!empty($search)) {
                $sql .= " AND (m.nombre LIKE :s1 OR u.nombre LIKE :s2 OR u.apellido LIKE :s3 OR s.nombre_servicio LIKE :s4 OR c.motivo LIKE :s5)";
                $params[':s1'] = "%{$search}%";
                $params[':s2'] = "%{$search}%";
                $params[':s3'] = "%{$search}%";
                $params[':s4'] = "%{$search}%";
                $params[':s5'] = "%{$search}%";
            }

            $sql .= " ORDER BY c.fecha_cita DESC, c.hora_cita DESC";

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
                'total'   => count($citas),
                'data'    => $citas
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PUT / PATCH: Modificar Estado o Reprogramar Cita ──────────────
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

            // 1. Validar propiedad estricta de la cita contra el id_profesional de la sesión
            $stmtCheck = $db->prepare("
                SELECT id_cita, id_profesional, id_servicio, estado, fecha_cita, hora_cita 
                FROM citas 
                WHERE id_cita = :id_cita AND id_profesional = :id_prof
            ");
            $stmtCheck->execute([
                ':id_cita' => $idCita,
                ':id_prof' => $idProfesional
            ]);
            $currentCita = $stmtCheck->fetch();

            if (!$currentCita) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para modificar esta cita o no pertenece a tu agenda médica.'
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            $reprogramando = (
                (isset($data['fecha_cita']) && $data['fecha_cita'] !== $currentCita['fecha_cita'])
                || (isset($data['fecha']) && $data['fecha'] !== $currentCita['fecha_cita'])
                || (isset($data['hora_cita']) && $data['hora_cita'] !== $currentCita['hora_cita'])
                || (isset($data['hora']) && $data['hora'] !== $currentCita['hora_cita'])
            );

            $fields = [];
            $params = [
                ':id_cita' => $idCita,
                ':id_prof' => $idProfesional
            ];
            $lockAdquirido = false;
            $targetFecha = '';

            try {
                if ($reprogramando) {
                    $targetFecha = isset($data['fecha_cita']) ? trim((string)$data['fecha_cita']) : (isset($data['fecha']) ? trim((string)$data['fecha']) : (string)$currentCita['fecha_cita']);
                    $targetHora  = isset($data['hora_cita']) ? trim((string)$data['hora_cita']) : (isset($data['hora']) ? trim((string)$data['hora']) : (string)$currentCita['hora_cita']);

                    $lockAdquirido = adquirirLockCita($db, $idProfesional, $targetFecha, 10);
                    if (!$lockAdquirido) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'El horario para este profesional se encuentra en proceso de modificación por otra solicitud. Por favor intente nuevamente en unos instantes.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $db->beginTransaction();

                    $valRes = validarDisponibilidadCita($db, $idProfesional, (int)$currentCita['id_servicio'], $targetFecha, $targetHora, $idCita, true);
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
                } else {
                    $db->beginTransaction();
                }

                // Cambio de estado
                if (isset($data['estado'])) {
                    $nuevoEstado = trim((string)$data['estado']);
                    if (mb_strtolower($nuevoEstado, 'UTF-8') === 'en atencion' || mb_strtolower($nuevoEstado, 'UTF-8') === 'en atención') {
                        $nuevoEstado = 'En atención';
                    }
                    $estadosValidos = ['Pendiente', 'Confirmada', 'En atención', 'Completada', 'Cancelada', 'Reprogramada'];
                    
                    if (!in_array($nuevoEstado, $estadosValidos, true)) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode([
                            'success' => false,
                            'message' => 'Estado de cita inválido: ' . $nuevoEstado
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $fields[] = "estado = :estado";
                    $params[':estado'] = $nuevoEstado;
                }

                // Observaciones clínicas o motivo de anulación/reprogramación
                if (isset($data['observaciones'])) {
                    $obs = trim((string)$data['observaciones']);
                    $fields[] = "observaciones = :observaciones";
                    $params[':observaciones'] = $obs;
                }

                if (isset($data['motivo_cancelacion'])) {
                    $motivoCanc = trim((string)$data['motivo_cancelacion']);
                    if (!empty($motivoCanc)) {
                        $fields[] = "observaciones = CONCAT(IFNULL(observaciones,''), ' [Cancelación médica: ', :motivo_canc, ']')";
                        $params[':motivo_canc'] = $motivoCanc;
                    }
                }

                if (empty($fields)) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'No se enviaron datos para actualizar.'
                    ], JSON_UNESCAPED_UNICODE);
                    break;
                }

                $sqlUpdate = "UPDATE citas SET " . implode(', ', $fields) . " WHERE id_cita = :id_cita AND id_profesional = :id_prof";
                $stmtUpdate = $db->prepare($sqlUpdate);
                $stmtUpdate->execute($params);

                // AUD-15: Sincronización automática de cobros con citas (Veterinario)
                $pagoSinc = null;
                if (isset($nuevoEstado)) {
                    if ($nuevoEstado === 'Completada') {
                        $resPago = generarPagoPendienteParaCita($db, $idCita, (int)($_SESSION['usuario_id'] ?? 0));
                        if ($resPago['success']) {
                            $pagoSinc = [
                                'id_pago'        => $resPago['id_pago'] ?? null,
                                'estado'         => $resPago['estado'] ?? 'Pendiente',
                                'already_exists' => $resPago['already_exists'] ?? false,
                                'monto'          => $resPago['monto'] ?? null
                            ];
                        }
                    } elseif ($nuevoEstado === 'Cancelada') {
                        $motivoCancTexto = $motivoCanc ?? ($data['motivo_cancelacion'] ?? ($data['observaciones'] ?? null));
                        $resCanc = sincronizarCancelacionCita($db, $idCita, is_string($motivoCancTexto) ? $motivoCancTexto : null, (int)($_SESSION['usuario_id'] ?? 0));
                        $pagoSinc = $resCanc;
                    }
                }

                if ($db->inTransaction()) {
                    $db->commit();
                }

                echo json_encode([
                    'success' => true,
                    'message' => 'Cita médica actualizada correctamente.',
                    'data' => [
                        'id_cita'        => $idCita,
                        'id_profesional' => $idProfesional,
                        'estado'         => $nuevoEstado ?? $citaExist['estado'],
                        'pago'           => $pagoSinc
                    ]
                ], JSON_UNESCAPED_UNICODE);
                break;

            } catch (Throwable $eVetPut) {
                if (isset($db) && $db->inTransaction()) {
                    $db->rollBack();
                }
                throw $eVetPut;
            } finally {
                if ($lockAdquirido && !empty($targetFecha)) {
                    liberarLockCita($db, $idProfesional, $targetFecha);
                }
            }

        // ── 3. POST: Crear Nueva Cita Médica ────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idMascota  = (int)($data['id_mascota'] ?? 0);
            $idServicio = (int)($data['id_servicio'] ?? 0);
            $fechaCita  = trim((string)($data['fecha_cita'] ?? $data['fecha'] ?? ''));
            $horaCita   = trim((string)($data['hora_cita'] ?? $data['hora'] ?? ''));
            $motivo     = trim((string)($data['motivo'] ?? ''));
            $observaciones = trim((string)($data['observaciones'] ?? ''));

            // Validaciones de campos obligatorios
            if (!$idMascota) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Debe seleccionar un paciente / mascota.'], JSON_UNESCAPED_UNICODE);
                break;
            }
            if (!$idServicio) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Debe seleccionar un servicio veterinario.'], JSON_UNESCAPED_UNICODE);
                break;
            }
            if (empty($fechaCita)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La fecha de la cita es obligatoria.'], JSON_UNESCAPED_UNICODE);
                break;
            }
            if (empty($horaCita)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La hora de la cita es obligatoria.'], JSON_UNESCAPED_UNICODE);
                break;
            }
            if (empty($motivo)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El motivo de la atención es obligatorio.'], JSON_UNESCAPED_UNICODE);
                break;
            }

            // Normalizar hora HH:MM:SS
            if (strlen($horaCita) === 5) {
                $horaCita .= ':00';
            }

            // Validar existencia de la mascota y obtener su id_cliente
            $stmtMasc = $db->prepare("SELECT id_mascota, id_cliente FROM mascotas WHERE id_mascota = :id_mascota AND (estado = 'activo' OR estado IS NULL OR estado = '') LIMIT 1");
            $stmtMasc->execute([':id_mascota' => $idMascota]);
            $mascotaRow = $stmtMasc->fetch(PDO::FETCH_ASSOC);

            if (!$mascotaRow) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La mascota seleccionada no existe o no está activa.'], JSON_UNESCAPED_UNICODE);
                break;
            }
            $idCliente = (int)$mascotaRow['id_cliente'];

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

                $horaCitaNormalizada = $valRes['hora_normalizada'] ?? $horaCita;

                // Insertar cita con id_profesional del veterinario autenticado, estado 'Pendiente'
                $stmtInsert = $db->prepare("
                    INSERT INTO citas (
                        id_cliente,
                        id_mascota,
                        id_profesional,
                        id_servicio,
                        fecha_cita,
                        hora_cita,
                        motivo,
                        observaciones,
                        estado,
                        fecha_creacion
                    ) VALUES (
                        :id_cliente,
                        :id_mascota,
                        :id_profesional,
                        :id_servicio,
                        :fecha_cita,
                        :hora_cita,
                        :motivo,
                        :observaciones,
                        'Pendiente',
                        NOW()
                    )
                ");

                $stmtInsert->execute([
                    ':id_cliente'     => $idCliente,
                    ':id_mascota'     => $idMascota,
                    ':id_profesional' => $idProfesional,
                    ':id_servicio'    => $idServicio,
                    ':fecha_cita'     => $fechaCita,
                    ':hora_cita'      => $horaCitaNormalizada,
                    ':motivo'         => $motivo,
                    ':observaciones'  => $observaciones ?: null
                ]);

                $newCitaId = (int)$db->lastInsertId();
                $db->commit();

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => 'Cita médica registrada con éxito.',
                    'data'    => [
                        'id_cita'        => $newCitaId,
                        'id_cliente'     => $idCliente,
                        'id_mascota'     => $idMascota,
                        'id_profesional' => $idProfesional,
                        'fecha_cita'     => $fechaCita,
                        'hora_cita'      => $horaCitaNormalizada,
                        'estado'         => 'Pendiente'
                    ]
                ], JSON_UNESCAPED_UNICODE);
                break;

            } catch (Throwable $eVetPost) {
                if (isset($db) && $db->inTransaction()) {
                    $db->rollBack();
                }
                throw $eVetPost;
            } finally {
                if ($lockAdquirido) {
                    liberarLockCita($db, $idProfesional, $fechaCita);
                }
            }

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log('[PetLand Vet Error - Citas] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error al procesar las citas del veterinario.',
        'error'   => 'Error interno del servidor'
    ], JSON_UNESCAPED_UNICODE);
}
