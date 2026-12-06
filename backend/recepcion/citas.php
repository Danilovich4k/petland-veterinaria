<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Gestión Integral de Citas Médicas
 * Endpoints: GET (Listado/Detalle), POST (Agendamiento), PUT (Reprogramación, Cancelación, Estado)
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

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

// Motor canónico de validación de disponibilidad y colisiones
require_once __DIR__ . '/../utils/citas_helper.php';

try {
    switch ($method) {
        // ── GET: Consultar Citas ──────────────────────────────────────────────
        case 'GET':
            $idCita        = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $estado        = isset($_GET['estado']) ? trim((string)$_GET['estado']) : '';
            $idProfesional = isset($_GET['id_profesional']) ? (int)$_GET['id_profesional'] : 0;
            $fecha         = isset($_GET['fecha']) ? trim((string)$_GET['fecha']) : '';
            $search        = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            // Detalle de cita individual
            if ($idCita > 0) {
                $stmt = $db->prepare("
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
                        c.fecha_creacion,
                        m.nombre AS nombre_mascota,
                        m.especie,
                        m.raza,
                        m.sexo,
                        m.peso_kg,
                        m.microchip,
                        m.foto_url,
                        s.nombre_servicio,
                        s.precio,
                        s.duracion_minutos,
                        cl.direccion,
                        cl.comuna,
                        uCli.nombre AS cliente_nombre,
                        uCli.apellido AS cliente_apellido,
                        CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
                        uCli.rut AS rut_cliente,
                        uCli.telefono AS telefono_cliente,
                        uCli.email AS email_cliente,
                        uProf.nombre AS vet_nombre,
                        uProf.apellido AS vet_apellido,
                        CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS nombre_veterinario,
                        p.especialidad,
                        p.nro_colegiatura
                    FROM citas c
                    INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
                    INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
                    INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
                    INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
                    LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
                    INNER JOIN servicios s ON c.id_servicio = s.id_servicio
                    WHERE c.id_cita = :id
                    LIMIT 1
                ");
                $stmt->execute([':id' => $idCita]);
                $cita = $stmt->fetch();

                if (!$cita) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Cita médica no encontrada.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (empty($cita['estado']) || $cita['estado'] === 'En atencion' || $cita['estado'] === 'En atención') {
                    $cita['estado'] = 'En atención';
                }

                echo json_encode([
                    'success' => true,
                    'data'    => $cita
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Listado de citas con filtros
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
                    c.fecha_creacion,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    m.foto_url,
                    s.nombre_servicio,
                    s.precio,
                    CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
                    uCli.telefono AS telefono_cliente,
                    uCli.email AS email_cliente,
                    CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS nombre_veterinario,
                    p.especialidad
                FROM citas c
                INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
                INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
                INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
                INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
                LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
                INNER JOIN servicios s ON c.id_servicio = s.id_servicio
                WHERE 1=1
            ";
            $params = [];

            if (!empty($estado) && $estado !== 'all') {
                if (mb_strtolower($estado, 'UTF-8') === 'en atencion' || mb_strtolower($estado, 'UTF-8') === 'en atención') {
                    $sql .= " AND (c.estado = 'En atención' OR c.estado = 'En atencion' OR c.estado = '' OR c.estado IS NULL)";
                } else {
                    $sql .= " AND c.estado = :estado";
                    $params[':estado'] = $estado;
                }
            }

            if ($idProfesional > 0) {
                $sql .= " AND c.id_profesional = :id_prof";
                $params[':id_prof'] = $idProfesional;
            }

            if (!empty($fecha)) {
                $sql .= " AND c.fecha_cita = :fecha";
                $params[':fecha'] = $fecha;
            }

            if (!empty($search)) {
                $sql .= " AND (
                    m.nombre LIKE :s1 
                    OR uCli.nombre LIKE :s2 
                    OR uCli.apellido LIKE :s3 
                    OR s.nombre_servicio LIKE :s4 
                    OR c.motivo LIKE :s5
                    OR uProf.nombre LIKE :s6
                    OR uProf.apellido LIKE :s7
                )";
                $params[':s1'] = "%{$search}%";
                $params[':s2'] = "%{$search}%";
                $params[':s3'] = "%{$search}%";
                $params[':s4'] = "%{$search}%";
                $params[':s5'] = "%{$search}%";
                $params[':s6'] = "%{$search}%";
                $params[':s7'] = "%{$search}%";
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
                'total'   => count($citas),
                'data'    => $citas
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST: Agendar Nueva Cita ──────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idCliente     = (int)($data['id_cliente'] ?? 0);
            $idMascota     = (int)($data['id_mascota'] ?? 0);
            $idProfesional = (int)($data['id_profesional'] ?? $data['id_vet'] ?? 0);
            $idServicio    = (int)($data['id_servicio'] ?? 0);
            $fechaCita     = trim((string)($data['fecha_cita'] ?? $data['fecha'] ?? ''));
            $horaCita      = trim((string)($data['hora_cita'] ?? $data['hora'] ?? ''));
            $motivo        = trim((string)($data['motivo'] ?? ''));
            $obs           = trim((string)($data['observaciones'] ?? ''));
            $estadoInicial = trim((string)($data['estado'] ?? 'Pendiente'));

            // Validaciones
            if ($idCliente <= 0 || $idMascota <= 0 || $idProfesional <= 0 || $idServicio <= 0 || empty($fechaCita) || empty($horaCita) || empty($motivo)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Todos los campos marcados como requeridos son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (mb_strlen($motivo, 'UTF-8') > 255) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El motivo de la consulta no puede exceder los 255 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (strlen($horaCita) === 5) {
                $horaCita .= ':00';
            }

            // 1. Validar que la mascota pertenezca al cliente
            $stmtVM = $db->prepare("SELECT id_cliente FROM mascotas WHERE id_mascota = :id_mascota LIMIT 1");
            $stmtVM->execute([':id_mascota' => $idMascota]);
            $ownerId = (int)$stmtVM->fetchColumn();

            if ($ownerId !== $idCliente) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La mascota seleccionada no pertenece al cliente indicado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Control de concurrencia y validación integral de jornada/solapamiento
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

                // 3. Insertar la nueva cita
                $stmtIns = $db->prepare("
                    INSERT INTO citas (
                        id_cliente, id_mascota, id_profesional, id_servicio, fecha_cita, hora_cita, motivo, observaciones, estado
                    ) VALUES (
                        :id_cliente, :id_mascota, :id_prof, :id_servicio, :fecha, :hora, :motivo, :obs, :estado
                    )
                ");
                $stmtIns->execute([
                    ':id_cliente'  => $idCliente,
                    ':id_mascota'  => $idMascota,
                    ':id_prof'     => $idProfesional,
                    ':id_servicio' => $idServicio,
                    ':fecha'       => $fechaCita,
                    ':hora'        => $horaCitaNormalizada,
                    ':motivo'      => $motivo,
                    ':obs'         => $obs,
                    ':estado'      => $estadoInicial
                ]);
                $nuevaCitaId = (int)$db->lastInsertId();

                $db->commit();

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => 'Cita médica agendada exitosamente.',
                    'data' => [
                        'id_cita'        => $nuevaCitaId,
                        'id_cliente'     => $idCliente,
                        'id_mascota'     => $idMascota,
                        'id_profesional' => $idProfesional,
                        'fecha_cita'     => $fechaCita,
                        'hora_cita'      => $horaCitaNormalizada,
                        'estado'         => $estadoInicial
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

        // ── PUT: Reprogramar, Cancelar o Modificar Cita ────────────────────────
        case 'PUT':
            $idCita = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            if ($idCita <= 0 && isset($data['id_cita'])) {
                $idCita = (int)$data['id_cita'];
            }

            if ($idCita <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de cita no especificado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Verificar existencia de la cita con datos completos
            $stmtC = $db->prepare("
                SELECT id_cita, id_cliente, id_mascota, id_profesional, id_servicio, fecha_cita, hora_cita, estado 
                FROM citas 
                WHERE id_cita = :id 
                LIMIT 1
            ");
            $stmtC->execute([':id' => $idCita]);
            $citaExist = $stmtC->fetch(PDO::FETCH_ASSOC);

            if (!$citaExist) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Cita médica no encontrada.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $fields = [];
            $params = [':id_cita' => $idCita];

            // 1. Cambio de estado y validación de transiciones de negocio
            if (isset($data['estado'])) {
                $nuevoEstado = trim((string)$data['estado']);
                $estLower = function_exists('mb_strtolower') ? mb_strtolower($nuevoEstado, 'UTF-8') : strtolower($nuevoEstado);
                if ($estLower === 'en atencion' || $estLower === 'en atención') {
                    $nuevoEstado = 'En atención';
                }
                $estadosValidos = ['Pendiente', 'Confirmada', 'En atención', 'Completada', 'Cancelada', 'Reprogramada'];
                if (!in_array($nuevoEstado, $estadosValidos, true)) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Estado de cita inválido: ' . $nuevoEstado
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Regla 1: No duplicar operaciones si la cita ya tiene el estado solicitado y no se reprograma
                $tieneReprogramacionDatos = (!empty($data['fecha_cita']) || !empty($data['fecha']) || !empty($data['hora_cita']) || !empty($data['hora']));
                if (!$tieneReprogramacionDatos && $nuevoEstado === $citaExist['estado']) {
                    echo json_encode([
                        'success' => true,
                        'message' => "La cita ya se encuentra en estado '{$nuevoEstado}'. No se requieren cambios adicionales.",
                        'data' => [
                            'id_cita' => $idCita,
                            'estado'  => $nuevoEstado
                        ]
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Regla 2: Citas canceladas no pueden confirmarse ni recibirse directamente ('En atención')
                if ($citaExist['estado'] === 'Cancelada' && in_array($nuevoEstado, ['Confirmada', 'En atención'], true)) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'No es posible confirmar ni recibir una cita que se encuentra cancelada. Si requiere atender al paciente, debe agendar o reprogramar una nueva cita.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Regla 3: Citas completadas no pueden revertirse
                if ($citaExist['estado'] === 'Completada' && in_array($nuevoEstado, ['Pendiente', 'Confirmada', 'En atención', 'Cancelada'], true)) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'No es posible modificar el estado de una atención clínica que ya fue completada.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $fields[] = "estado = :estado";
                $params[':estado'] = $nuevoEstado;
            }

            // 2. Reprogramación de Fecha, Hora, Profesional o Servicio
            $nuevaFecha = isset($data['fecha_cita']) || isset($data['fecha']) ? trim((string)($data['fecha_cita'] ?? $data['fecha'])) : '';
            $nuevaHora  = isset($data['hora_cita']) || isset($data['hora']) ? trim((string)($data['hora_cita'] ?? $data['hora'])) : '';

            $profReprogramar = (isset($data['id_profesional']) && (int)$data['id_profesional'] > 0)
                ? (int)$data['id_profesional']
                : (isset($data['profesional_id']) && (int)$data['profesional_id'] > 0
                    ? (int)$data['profesional_id']
                    : (isset($data['id_vet']) && (int)$data['id_vet'] > 0 ? (int)$data['id_vet'] : (int)$citaExist['id_profesional']));

            $srvReprogramar = (isset($data['id_servicio']) && (int)$data['id_servicio'] > 0)
                ? (int)$data['id_servicio']
                : (isset($data['servicio_id']) && (int)$data['servicio_id'] > 0
                    ? (int)$data['servicio_id']
                    : (int)$citaExist['id_servicio']);

            $horaExistenteNorm = substr((string)$citaExist['hora_cita'], 0, 5);
            $horaNuevaNorm     = !empty($nuevaHora) ? substr($nuevaHora, 0, 5) : '';

            $estadosActivos = ['Pendiente', 'Confirmada', 'En atención', 'En atencion'];
            $esReactivacion = ($citaExist['estado'] === 'Cancelada' && isset($nuevoEstado) && in_array($nuevoEstado, $estadosActivos, true));

            $reprogramando = (
                (!empty($nuevaFecha) && $nuevaFecha !== $citaExist['fecha_cita']) ||
                (!empty($horaNuevaNorm) && $horaNuevaNorm !== $horaExistenteNorm) ||
                ($profReprogramar !== (int)$citaExist['id_profesional']) ||
                ($srvReprogramar !== (int)$citaExist['id_servicio']) ||
                $esReactivacion
            );

            $lockAdquirido = false;
            $lockKeyProf = 0;
            $lockKeyFecha = '';

            try {
                if ($reprogramando) {
                    $checkFec = !empty($nuevaFecha) ? $nuevaFecha : (string)$citaExist['fecha_cita'];
                    $checkHor = !empty($nuevaHora)  ? $nuevaHora  : (string)$citaExist['hora_cita'];

                    $lockKeyProf = $profReprogramar;
                    $lockKeyFecha = $checkFec;

                    $lockAdquirido = adquirirLockCita($db, $lockKeyProf, $lockKeyFecha, 10);

                    if (!$lockAdquirido) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'El horario para este profesional se encuentra en proceso de modificación por otra solicitud. Por favor intente nuevamente en unos instantes.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $db->beginTransaction();

                    $valRes = validarDisponibilidadCita($db, $profReprogramar, $srvReprogramar, $checkFec, $checkHor, $idCita, true);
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

                    $horaReprogramada = $valRes['hora_normalizada'] ?? (strlen($checkHor) === 5 ? $checkHor . ':00' : $checkHor);

                    $fields[] = "fecha_cita = :fecha_cita";
                    $params[':fecha_cita'] = $checkFec;

                    $fields[] = "hora_cita = :hora_cita";
                    $params[':hora_cita'] = $horaReprogramada;

                    if ($profReprogramar !== (int)$citaExist['id_profesional']) {
                        $fields[] = "id_profesional = :id_prof";
                        $params[':id_prof'] = $profReprogramar;
                    }

                    if ($srvReprogramar !== (int)$citaExist['id_servicio']) {
                        $fields[] = "id_servicio = :id_servicio";
                        $params[':id_servicio'] = $srvReprogramar;
                    }

                    if (!isset($data['estado'])) {
                        $fields[] = "estado = 'Reprogramada'";
                    }
                } else {
                    $db->beginTransaction();
                }

                // 3. Observaciones / Motivo de cambio
                if (isset($data['observaciones'])) {
                    $obs = trim((string)$data['observaciones']);
                    $fields[] = "observaciones = :observaciones";
                    $params[':observaciones'] = $obs;
                }

                if (isset($data['motivo_cancelacion'])) {
                    $motivoCanc = trim((string)$data['motivo_cancelacion']);
                    if (!empty($motivoCanc)) {
                        $fields[] = "observaciones = CONCAT(IFNULL(observaciones,''), ' [Cancelación recepción: ', :motivo_canc, ']')";
                        $params[':motivo_canc'] = $motivoCanc;
                    }
                    if (!isset($data['estado'])) {
                        $fields[] = "estado = 'Cancelada'";
                    }
                }

                if (isset($data['motivo_reprogramacion'])) {
                    $motivoRep = trim((string)$data['motivo_reprogramacion']);
                    if (!empty($motivoRep)) {
                        $fields[] = "observaciones = CONCAT(IFNULL(observaciones,''), ' [Reprogramación recepción: ', :motivo_rep, ']')";
                        $params[':motivo_rep'] = $motivoRep;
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

                $sqlUpdate = "UPDATE citas SET " . implode(', ', $fields) . " WHERE id_cita = :id_cita";
                $stmtUp = $db->prepare($sqlUpdate);
                $stmtUp->execute($params);

                // AUD-15: Sincronización automática de cobros con citas
                $estadoFinalCita = $nuevoEstado ?? (isset($data['motivo_cancelacion']) && !isset($data['estado']) ? 'Cancelada' : $citaExist['estado']);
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
                    $motivoCancTexto = $motivoCanc ?? ($data['motivo_cancelacion'] ?? ($data['observaciones'] ?? null));
                    $resCanc = sincronizarCancelacionCita($db, $idCita, is_string($motivoCancTexto) ? $motivoCancTexto : null, (int)($_SESSION['usuario_id'] ?? 0));
                    $pagoSinc = $resCanc;
                }

                if ($db->inTransaction()) {
                    $db->commit();
                }

                echo json_encode([
                    'success' => true,
                    'message' => 'Cita médica actualizada correctamente en MySQL.',
                    'data'    => [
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
                if ($lockAdquirido && $lockKeyProf > 0 && !empty($lockKeyFecha)) {
                    liberarLockCita($db, $lockKeyProf, $lockKeyFecha);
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
    error_log('[PetLand Recepción Error - Citas] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
