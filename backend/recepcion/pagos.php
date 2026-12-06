<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Gestión Integral de Pagos y Caja
 * Persistencia Oficial: MySQL (Tabla: pagos)
 * Endpoints: GET (Listado, KPIs, Detalle), POST (Registrar pago)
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
        'message' => 'Acceso restringido al personal de recepción y administración.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$db = getDB();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$idUsuarioSesion = (int)($_SESSION['usuario_id'] ?? 0);

if ($idUsuarioSesion <= 0) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'Sesión no válida o identificador de usuario ausente.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    switch ($method) {
        // ── GET: Consultar Pagos, KPIs y Detalle ──────────────────────────────
        case 'GET':
            $idPago = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $estado = isset($_GET['estado']) ? trim((string)$_GET['estado']) : '';
            $metodo = isset($_GET['metodo']) ? trim((string)$_GET['metodo']) : '';
            $fecha  = isset($_GET['fecha']) ? trim((string)$_GET['fecha']) : '';
            $search = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            // 1. Detalle individual de comprobante de pago
            if ($idPago > 0) {
                $stmtDetalle = $db->prepare("
                    SELECT 
                        p.id_pago,
                        p.id_cita,
                        p.id_cliente,
                        p.id_mascota,
                        p.id_servicio,
                        p.id_usuario_registro,
                        p.monto,
                        p.metodo_pago,
                        p.estado,
                        p.fecha_pago,
                        p.observaciones,
                        p.fecha_registro,
                        CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
                        uCli.telefono AS telefono_cliente,
                        uCli.email AS email_cliente,
                        m.nombre AS nombre_mascota,
                        m.especie,
                        m.raza,
                        s.nombre_servicio,
                        s.precio AS precio_catalogo,
                        CONCAT(uReg.nombre, ' ', uReg.apellido) AS registrado_por
                    FROM pagos p
                    INNER JOIN clientes cl ON p.id_cliente = cl.id_cliente
                    INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
                    INNER JOIN mascotas m ON p.id_mascota = m.id_mascota
                    INNER JOIN servicios s ON p.id_servicio = s.id_servicio
                    LEFT JOIN usuarios uReg ON p.id_usuario_registro = uReg.id_usuario
                    WHERE p.id_pago = :id
                    LIMIT 1
                ");
                $stmtDetalle->execute([':id' => $idPago]);
                $pago = $stmtDetalle->fetch();

                if (!$pago) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Comprobante de pago no encontrado.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $rawObs = (string)($pago['observaciones'] ?? '');
                $nroComp = '';
                $obsLimpias = $rawObs;
                if (preg_match('/^\[(?:Comprobante|Boleta|N° Comprobante):\s*([^\]]+)\]\s*(.*)$/iu', $rawObs, $matches)) {
                    $nroComp = trim($matches[1]);
                    $obsLimpias = trim($matches[2]);
                }
                $anioPago = !empty($pago['fecha_pago']) ? substr($pago['fecha_pago'], 0, 4) : (!empty($pago['fecha_registro']) ? substr($pago['fecha_registro'], 0, 4) : date('Y'));
                $pago['nro_comprobante'] = $nroComp;
                $pago['comprobante_interno'] = sprintf('PL-%s-%04d', $anioPago, (int)$pago['id_pago']);
                $pago['observaciones_limpias'] = $obsLimpias;

                echo json_encode([
                    'success' => true,
                    'data'    => $pago
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Calcular KPIs de Caja en tiempo real desde MySQL
            $stmtKpiDia = $db->query("
                SELECT COALESCE(SUM(monto), 0) 
                FROM pagos 
                WHERE fecha_pago = CURDATE() AND estado = 'Pagado'
            ");
            $pagosDia = (float)$stmtKpiDia->fetchColumn();

            $stmtKpiPend = $db->query("
                SELECT COUNT(*) 
                FROM pagos 
                WHERE estado = 'Pendiente'
            ");
            $pagosPendientesCount = (int)$stmtKpiPend->fetchColumn();

            $stmtKpiTotal = $db->query("
                SELECT COALESCE(SUM(monto), 0) 
                FROM pagos 
                WHERE estado = 'Pagado'
            ");
            $totalRecaudado = (float)$stmtKpiTotal->fetchColumn();

            // 3. Consulta de listado con filtros dinámicos preparados
            $sql = "
                SELECT 
                    p.id_pago,
                    p.id_cita,
                    p.id_cliente,
                    p.id_mascota,
                    p.id_servicio,
                    p.id_usuario_registro,
                    p.monto,
                    p.metodo_pago,
                    p.estado,
                    p.fecha_pago,
                    p.observaciones,
                    p.fecha_registro,
                    CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
                    m.nombre AS nombre_mascota,
                    s.nombre_servicio
                FROM pagos p
                INNER JOIN clientes cl ON p.id_cliente = cl.id_cliente
                INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
                INNER JOIN mascotas m ON p.id_mascota = m.id_mascota
                INNER JOIN servicios s ON p.id_servicio = s.id_servicio
                WHERE 1=1
            ";
            $params = [];

            if (!empty($estado) && $estado !== 'all') {
                $sql .= " AND p.estado = :estado";
                $params[':estado'] = $estado;
            }

            if (!empty($metodo) && $metodo !== 'all') {
                $sql .= " AND p.metodo_pago = :metodo";
                $params[':metodo'] = $metodo;
            }

            if (!empty($fecha)) {
                $sql .= " AND p.fecha_pago = :fecha";
                $params[':fecha'] = $fecha;
            }

            if (!empty($search)) {
                $searchTrim = trim($search);
                $sql .= " AND (
                    CONCAT(uCli.nombre, ' ', uCli.apellido) LIKE :search 
                    OR m.nombre LIKE :search 
                    OR s.nombre_servicio LIKE :search 
                    OR p.observaciones LIKE :search
                    OR CONCAT('PL-', COALESCE(YEAR(p.fecha_pago), YEAR(p.fecha_registro)), '-', LPAD(p.id_pago, 4, '0')) LIKE :search
                    OR CONCAT('#', LPAD(p.id_pago, 4, '0')) LIKE :search
                    OR LPAD(p.id_pago, 4, '0') LIKE :search
                    OR p.id_pago = :searchExactId
                    OR (p.id_cita IS NOT NULL AND (p.id_cita = :searchExactCita OR CONCAT('Cita #', p.id_cita) LIKE :search))
                )";
                $params[':search'] = '%' . $searchTrim . '%';

                $cleanNum = -1;
                if (preg_match('/^(?:PL-)?(?:[0-9]{4}-)?0*([1-9][0-9]*)$/i', $searchTrim, $mNum)) {
                    $cleanNum = (int)$mNum[1];
                } elseif (preg_match('/^#0*([1-9][0-9]*)$/', $searchTrim, $mNum)) {
                    $cleanNum = (int)$mNum[1];
                } elseif (is_numeric($searchTrim)) {
                    $cleanNum = (int)$searchTrim;
                }
                $params[':searchExactId'] = $cleanNum;
                $params[':searchExactCita'] = $cleanNum;
            }

            $sql .= " ORDER BY p.id_pago DESC";

            $stmtList = $db->prepare($sql);
            $stmtList->execute($params);
            $listaPagos = $stmtList->fetchAll();

            foreach ($listaPagos as &$row) {
                $rawObs = (string)($row['observaciones'] ?? '');
                $nroComp = '';
                $obsLimpias = $rawObs;
                if (preg_match('/^\[(?:Comprobante|Boleta|N° Comprobante):\s*([^\]]+)\]\s*(.*)$/iu', $rawObs, $matches)) {
                    $nroComp = trim($matches[1]);
                    $obsLimpias = trim($matches[2]);
                }
                $anioRow = !empty($row['fecha_pago']) ? substr($row['fecha_pago'], 0, 4) : (!empty($row['fecha_registro']) ? substr($row['fecha_registro'], 0, 4) : date('Y'));
                $row['nro_comprobante'] = $nroComp;
                $row['comprobante_interno'] = sprintf('PL-%s-%04d', $anioRow, (int)$row['id_pago']);
                $row['observaciones_limpias'] = $obsLimpias;
            }
            unset($row);

            echo json_encode([
                'success' => true,
                'kpis' => [
                    'pagos_dia'        => $pagosDia,
                    'pagos_pendientes' => $pagosPendientesCount,
                    'total_recaudado'  => $totalRecaudado
                ],
                'total' => count($listaPagos),
                'data'  => $listaPagos
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST: Registrar Nuevo Pago o Procesar Pago Pendiente en MySQL ──────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            // Si la acción solicitada es procesar un cobro pendiente existente
            if (isset($data['accion']) && $data['accion'] === 'procesar') {
                $idPago = (int)($data['id_pago'] ?? ($data['id'] ?? 0));
                $metodo = trim((string)($data['metodo_pago'] ?? ''));
                $montoRecibido = isset($data['monto_recibido']) && $data['monto_recibido'] !== '' ? (float)$data['monto_recibido'] : null;
                $nroComp = isset($data['nro_comprobante']) ? trim((string)$data['nro_comprobante']) : null;
                $obs = isset($data['observaciones']) ? trim((string)$data['observaciones']) : null;

                $db->beginTransaction();
                $res = procesarPagoPendiente($db, $idPago, $metodo, $montoRecibido, $nroComp, $obs, $idUsuarioSesion);
                if (!$res['success']) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code($res['code'] ?? 400);
                    echo json_encode($res, JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $db->commit();
                http_response_code($res['code'] ?? 200);
                echo json_encode($res, JSON_UNESCAPED_UNICODE);
                break;
            }

            $idCliente       = (int)($data['id_cliente'] ?? 0);
            $idMascota       = (int)($data['id_mascota'] ?? 0);
            $idServicio      = (int)($data['id_servicio'] ?? 0);
            $idCitaRaw       = (int)($data['id_cita'] ?? 0);
            $metodo          = trim((string)($data['metodo_pago'] ?? 'Tarjeta'));
            $nroComprobante  = trim((string)($data['nro_comprobante'] ?? ''));
            $obsRaw          = trim((string)($data['observaciones'] ?? ''));
            $estado          = trim((string)($data['estado'] ?? 'Pagado'));
            $fechaPago       = !empty($data['fecha_pago']) ? trim((string)$data['fecha_pago']) : date('Y-m-d');

            // 1. Validaciones básicas de integridad
            if ($idCliente <= 0 || $idMascota <= 0 || $idServicio <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Cliente, mascota y servicio válidos son requeridos.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar método y estado contra listas blancas de ENUM
            $metodosPermitidos = ['Tarjeta', 'Efectivo', 'Transferencia'];
            $estadosPermitidos = ['Pagado', 'Pendiente', 'Anulado'];

            if (!in_array($metodo, $metodosPermitidos, true)) {
                $metodo = 'Tarjeta';
            }
            if (!in_array($estado, $estadosPermitidos, true)) {
                $estado = 'Pagado';
            }

            // 2. Validar existencia del cliente en MySQL
            $stmtCli = $db->prepare("
                SELECT CONCAT(u.nombre, ' ', u.apellido) AS nombre_cliente 
                FROM clientes cl 
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario 
                WHERE cl.id_cliente = :id LIMIT 1
            ");
            $stmtCli->execute([':id' => $idCliente]);
            $nombreCliente = $stmtCli->fetchColumn();

            if (!$nombreCliente) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Cliente no encontrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar existencia de mascota y pertenencia al cliente
            $stmtMasc = $db->prepare("SELECT nombre, id_cliente FROM mascotas WHERE id_mascota = :id LIMIT 1");
            $stmtMasc->execute([':id' => $idMascota]);
            $mascRow = $stmtMasc->fetch();

            if (!$mascRow || (int)$mascRow['id_cliente'] !== $idCliente) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La mascota seleccionada no pertenece al cliente indicado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            $nombreMascota = $mascRow['nombre'];

            // 4. Validar existencia del servicio y OBTENER PRECIO OFICIAL desde catálogo (AUD-15)
            $stmtServ = $db->prepare("SELECT nombre_servicio, precio FROM servicios WHERE id_servicio = :id LIMIT 1");
            $stmtServ->execute([':id' => $idServicio]);
            $servRow = $stmtServ->fetch();

            if (!$servRow) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Servicio no encontrado en el catálogo.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            $nombreServicio = $servRow['nombre_servicio'];
            $montoOficial = (float)$servRow['precio'];
            $monto = $montoOficial;

            // Validar efectivo recibido cuando el método es Efectivo y se especifica monto_recibido
            $montoRecibidoFinal = null;
            $vueltoFinal = 0.0;
            if ($metodo === 'Efectivo' && isset($data['monto_recibido']) && $data['monto_recibido'] !== '') {
                $montoRecibido = (float)$data['monto_recibido'];
                if ($montoRecibido < $monto) {
                    $falta = $monto - $montoRecibido;
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => "El efectivo recibido ($" . number_format($montoRecibido, 0, ',', '.') . ") es inferior al importe a cobrar ($" . number_format($monto, 0, ',', '.') . "). Falta por cubrir: $" . number_format($falta, 0, ',', '.') . "."
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $montoRecibidoFinal = $montoRecibido;
                $vueltoFinal = max(0.0, $montoRecibido - $monto);
            }

            // 5. Validar cita si se proporcionó una cita específica (AUD-15)
            $idCitaFinal = null;
            if ($idCitaRaw > 0) {
                $stmtCita = $db->prepare("
                    SELECT id_cita, id_cliente, id_mascota, id_servicio, estado 
                    FROM citas 
                    WHERE id_cita = :id LIMIT 1
                ");
                $stmtCita->execute([':id' => $idCitaRaw]);
                $citaRow = $stmtCita->fetch();

                if (!$citaRow) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La cita referenciada no existe en el sistema.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Impedir cobros sobre citas canceladas
                if ($citaRow['estado'] === 'Cancelada') {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'No es posible registrar cobros para una cita que se encuentra cancelada.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if ((int)$citaRow['id_cliente'] !== $idCliente || (int)$citaRow['id_mascota'] !== $idMascota) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La cita no coincide con el cliente o la mascota especificada.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Verificar si ya existe un cobro activo para esta cita y servicio
                $stmtCheckActivo = $db->prepare("
                    SELECT id_pago, estado, monto 
                    FROM pagos 
                    WHERE id_cita = :id_cita AND id_servicio = :id_servicio AND estado != 'Anulado' 
                    LIMIT 1
                ");
                $stmtCheckActivo->execute([
                    ':id_cita'     => $idCitaRaw,
                    ':id_servicio' => $idServicio
                ]);
                $pagoActivo = $stmtCheckActivo->fetch();

                if ($pagoActivo) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'La cita ya cuenta con un cobro registrado (Comprobante #' . $pagoActivo['id_pago'] . ' - Estado: ' . $pagoActivo['estado'] . ').'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $idCitaFinal = $idCitaRaw;
            }

            // Formatear observaciones compuestas con comprobante/boleta
            $obsFinal = '';
            if ($nroComprobante !== '') {
                $obsFinal = '[Comprobante: ' . $nroComprobante . ']';
            }
            if ($obsRaw !== '') {
                $obsFinal = ($obsFinal !== '') ? ($obsFinal . ' ' . $obsRaw) : $obsRaw;
            }

            // 6. Inserción atómica en MySQL
            $db->beginTransaction();
            try {
                $stmtInsert = $db->prepare("
                    INSERT INTO pagos (
                        id_cita,
                        id_cliente,
                        id_mascota,
                        id_servicio,
                        id_usuario_registro,
                        monto,
                        metodo_pago,
                        estado,
                        fecha_pago,
                        observaciones,
                        fecha_registro
                    ) VALUES (
                        :id_cita,
                        :id_cliente,
                        :id_mascota,
                        :id_servicio,
                        :id_usuario_registro,
                        :monto,
                        :metodo_pago,
                        :estado,
                        :fecha_pago,
                        :observaciones,
                        NOW()
                    )
                ");

                $stmtInsert->execute([
                    ':id_cita'             => $idCitaFinal,
                    ':id_cliente'          => $idCliente,
                    ':id_mascota'          => $idMascota,
                    ':id_servicio'         => $idServicio,
                    ':id_usuario_registro' => $idUsuarioSesion,
                    ':monto'               => $monto,
                    ':metodo_pago'         => $metodo,
                    ':estado'              => $estado,
                    ':fecha_pago'          => ($estado === 'Pagado') ? $fechaPago : null,
                    ':observaciones'       => $obsFinal !== '' ? $obsFinal : null
                ]);

                $nuevoId = (int)$db->lastInsertId();
                $db->commit();

                $nuevoPago = [
                    'id_pago'               => $nuevoId,
                    'id_cita'               => $idCitaFinal,
                    'id_cliente'            => $idCliente,
                    'id_mascota'            => $idMascota,
                    'id_servicio'           => $idServicio,
                    'nombre_cliente'        => (string)$nombreCliente,
                    'nombre_mascota'        => (string)$nombreMascota,
                    'nombre_servicio'       => (string)$nombreServicio,
                    'monto'                 => $monto,
                    'monto_recibido'        => $montoRecibidoFinal,
                    'vuelto'                => $vueltoFinal,
                    'metodo_pago'           => $metodo,
                    'estado'                => $estado,
                    'fecha_pago'            => $fechaPago,
                    'nro_comprobante'       => $nroComprobante,
                    'comprobante_interno'   => sprintf('PL-%s-%04d', substr($fechaPago, 0, 4), $nuevoId),
                    'observaciones'         => $obsFinal,
                    'observaciones_limpias' => $obsRaw,
                    'fecha_registro'        => date('Y-m-d H:i:s')
                ];

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => 'Pago registrado correctamente en el sistema de caja.',
                    'data'    => $nuevoPago
                ], JSON_UNESCAPED_UNICODE);
                break;

            } catch (PDOException $eInsert) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                if ($eInsert->getCode() === '23000' || (isset($eInsert->errorInfo[1]) && $eInsert->errorInfo[1] === 1062)) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Conflicto: ya existe un cobro activo registrado para esta cita y servicio.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                throw $eInsert;
            }

        // ── PUT: Procesar Pago Pendiente en Caja (Transición a 'Pagado') ─────────
        case 'PUT':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idPago = (int)($data['id_pago'] ?? ($data['id'] ?? 0));
            $metodo = trim((string)($data['metodo_pago'] ?? ''));
            $montoRecibido = isset($data['monto_recibido']) && $data['monto_recibido'] !== '' ? (float)$data['monto_recibido'] : null;
            $nroComp = isset($data['nro_comprobante']) ? trim((string)$data['nro_comprobante']) : null;
            $obs = isset($data['observaciones']) ? trim((string)$data['observaciones']) : null;

            $db->beginTransaction();
            $res = procesarPagoPendiente($db, $idPago, $metodo, $montoRecibido, $nroComp, $obs, $idUsuarioSesion);
            if (!$res['success']) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                http_response_code($res['code'] ?? 400);
                echo json_encode($res, JSON_UNESCAPED_UNICODE);
                exit;
            }
            $db->commit();
            http_response_code($res['code'] ?? 200);
            echo json_encode($res, JSON_UNESCAPED_UNICODE);
            break;

        // ── PATCH: Anulación Segura de Pago o Procesamiento Alternativo ──────────
        case 'PATCH':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            // Si se solicita procesar pago vía PATCH
            if (isset($data['accion']) && $data['accion'] === 'procesar') {
                $idPago = (int)($data['id_pago'] ?? ($data['id'] ?? 0));
                $metodo = trim((string)($data['metodo_pago'] ?? ''));
                $montoRecibido = isset($data['monto_recibido']) && $data['monto_recibido'] !== '' ? (float)$data['monto_recibido'] : null;
                $nroComp = isset($data['nro_comprobante']) ? trim((string)$data['nro_comprobante']) : null;
                $obs = isset($data['observaciones']) ? trim((string)$data['observaciones']) : null;

                $db->beginTransaction();
                $res = procesarPagoPendiente($db, $idPago, $metodo, $montoRecibido, $nroComp, $obs, $idUsuarioSesion);
                if (!$res['success']) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code($res['code'] ?? 400);
                    echo json_encode($res, JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $db->commit();
                http_response_code($res['code'] ?? 200);
                echo json_encode($res, JSON_UNESCAPED_UNICODE);
                break;
            }

            $idPago = isset($data['id_pago']) 
                ? (int)$data['id_pago'] 
                : (isset($data['id']) ? (int)$data['id'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0));

            if ($idPago <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de pago no especificado o inválido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Consultar existencia y estado actual del pago
            $stmtCheck = $db->prepare("
                SELECT id_pago, monto, estado, id_cita, observaciones 
                FROM pagos 
                WHERE id_pago = :id 
                LIMIT 1
            ");
            $stmtCheck->execute([':id' => $idPago]);
            $pagoExistente = $stmtCheck->fetch();

            if (!$pagoExistente) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Comprobante de pago no encontrado en el sistema.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // No permitir anular dos veces el mismo pago
            if ($pagoExistente['estado'] === 'Anulado') {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El pago ya se encuentra anulado en el sistema.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $motivoAnul = trim((string)($data['motivo'] ?? ($data['motivo_anulacion'] ?? '')));
            $notaAnul = ' [Anulado ' . date('d/m/Y H:i') . ' por usuario #' . $idUsuarioSesion . ($motivoAnul !== '' ? ': ' . $motivoAnul : '') . ']';

            // Actualización atómica con control de concurrencia y registro de motivo
            $db->beginTransaction();

            $stmtUpdate = $db->prepare("
                UPDATE pagos 
                SET estado = 'Anulado',
                    observaciones = CONCAT(IFNULL(observaciones, ''), :nota)
                WHERE id_pago = :id AND estado != 'Anulado'
            ");
            $stmtUpdate->execute([':id' => $idPago, ':nota' => $notaAnul]);

            if ($stmtUpdate->rowCount() === 0) {
                $db->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'Conflicto de concurrencia: el pago fue modificado o anulado simultáneamente por otra operación.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $db->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Pago anulado correctamente en el sistema de caja.',
                'data'    => [
                    'id_pago' => $idPago,
                    'estado'  => 'Anulado',
                    'monto'   => (float)$pagoExistente['monto'],
                    'id_cita' => $pagoExistente['id_cita'] ? (int)$pagoExistente['id_cita'] : null
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método HTTP no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Recepción Error - Pagos MySQL] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar los pagos.'
    ], JSON_UNESCAPED_UNICODE);
}
