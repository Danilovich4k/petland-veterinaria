<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Gestión de Inventario, Lotes, Proveedores y Recepciones
 * Módulo: Recepción / Farmacia e Insumos
 * 
 * Endpoints disponibles:
 * 
 * GET:
 * 1. GET /backend/recepcion/inventario.php
 *    -> Retorna KPIs de inventario y listado de productos activos con su estado calculado.
 * 
 * 2. GET /backend/recepcion/inventario.php?accion=proveedores
 *    -> Retorna el listado de proveedores activos.
 * 
 * 3. GET /backend/recepcion/inventario.php?accion=lotes&id_producto=ID
 *    -> Retorna los lotes asociados al producto indicado con datos de trazabilidad y proveedor.
 * 
 * 4. GET /backend/recepcion/inventario.php?accion=solicitudes_aprobadas
 *    -> Retorna el listado de solicitudes con estado 'Aprobada' pendientes de ingreso físico.
 * 
 * POST:
 * 1. POST accion=crear_solicitud
 *    -> Crea una nueva solicitud de reposición en estado 'Pendiente'.
 * 
 * 2. POST accion=registrar_recepcion
 *    -> Registra la entrada física de mercadería de una solicitud 'Aprobada', creando el lote,
 *       aumentando el stock del producto y marcando la solicitud como 'Recibida'.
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

// 1. Validar autenticación de sesión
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
        'message' => 'Acceso restringido al personal de recepción o administración.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method !== 'GET' && $method !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. Este endpoint admite solicitudes GET y POST.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $db = getDB();

    // ══════════════════════════════════════════════════════════════════════════
    // OPERACIONES POST
    // ══════════════════════════════════════════════════════════════════════════
    if ($method === 'POST') {
        $rawInput = file_get_contents('php://input');
        $data = json_decode($rawInput, true);
        if (!is_array($data)) {
            $data = $_POST;
        }

        $accion = trim((string)($data['accion'] ?? ($data['action'] ?? ($_GET['accion'] ?? 'crear_solicitud'))));

        // ── CASO A: REGISTRAR RECEPCIÓN DE MERCADERÍA (ETAPA 8) ───────────────
        if ($accion === 'registrar_recepcion' || $accion === 'recepcionar_mercaderia') {
            // 1. Validar id_solicitud
            $idSolicitud = isset($data['id_solicitud']) ? (int)$data['id_solicitud'] : 0;
            if ($idSolicitud <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de solicitud inválido. Debe ser un número entero positivo.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Iniciar transacción PDO para atomicidad absoluta
            $db->beginTransaction();

            // 3. Buscar y bloquear la solicitud con FOR UPDATE
            $stmtSol = $db->prepare("
                SELECT 
                    id_solicitud, 
                    id_producto, 
                    cantidad_solicitada, 
                    estado, 
                    id_usuario_resolucion, 
                    fecha_resolucion
                FROM solicitudes_reposicion 
                WHERE id_solicitud = :id_solicitud 
                FOR UPDATE
            ");
            $stmtSol->execute([':id_solicitud' => $idSolicitud]);
            $solicitud = $stmtSol->fetch();

            if (!$solicitud) {
                $db->rollBack();
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'La solicitud de reposición no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar que el estado sea estrictamente 'Aprobada'
            if ($solicitud['estado'] !== 'Aprobada') {
                $db->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'La solicitud no está disponible para recepción. Solo las solicitudes aprobadas pueden recibirse.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $idProducto = (int)$solicitud['id_producto'];

            // 4. Buscar y bloquear el producto asociado
            $stmtProd = $db->prepare("
                SELECT id_producto, nombre, sku, stock_actual, stock_minimo, estado 
                FROM productos 
                WHERE id_producto = :id_producto 
                FOR UPDATE
            ");
            $stmtProd->execute([':id_producto' => $idProducto]);
            $producto = $stmtProd->fetch();

            if (!$producto || $producto['estado'] !== 'activo') {
                $db->rollBack();
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'El producto asociado a la solicitud no existe o está inactivo.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 5. Validar proveedor
            $idProveedor = isset($data['id_proveedor']) ? (int)$data['id_proveedor'] : 0;
            if ($idProveedor <= 0) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El proveedor es obligatorio. Debe seleccionar un proveedor válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmtProv = $db->prepare("SELECT id_proveedor, razon_social, estado FROM proveedores WHERE id_proveedor = :id_proveedor");
            $stmtProv->execute([':id_proveedor' => $idProveedor]);
            $proveedor = $stmtProv->fetch();

            if (!$proveedor || $proveedor['estado'] !== 'activo') {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El proveedor seleccionado no existe o está inactivo.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 6. Validar número de lote
            $numeroLote = trim((string)($data['numero_lote'] ?? ''));
            if ($numeroLote === '' || mb_strlen($numeroLote) < 2 || mb_strlen($numeroLote) > 50) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El número de lote es obligatorio (entre 2 y 50 caracteres).'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Comprobar que no exista otro lote con el mismo id_producto + numero_lote
            $stmtCheckLote = $db->prepare("
                SELECT COUNT(*) AS total 
                FROM lotes_productos 
                WHERE id_producto = :id_producto AND numero_lote = :numero_lote
            ");
            $stmtCheckLote->execute([
                ':id_producto' => $idProducto,
                ':numero_lote' => $numeroLote
            ]);
            $loteDuplicado = (int)($stmtCheckLote->fetchColumn() ?? 0);

            if ($loteDuplicado > 0) {
                $db->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'El número de lote ya está registrado para este producto.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 7. Validar fechas de ingreso y vencimiento (Formato YYYY-MM-DD)
            $fechaIngresoRaw = trim((string)($data['fecha_ingreso'] ?? ''));
            $fechaVencimientoRaw = trim((string)($data['fecha_vencimiento'] ?? ''));

            if ($fechaIngresoRaw === '' || $fechaVencimientoRaw === '') {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Las fechas de ingreso y de vencimiento son obligatorias.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $dtIngreso = DateTimeImmutable::createFromFormat('Y-m-d', $fechaIngresoRaw);
            $dtVencimiento = DateTimeImmutable::createFromFormat('Y-m-d', $fechaVencimientoRaw);

            if (!$dtIngreso || $dtIngreso->format('Y-m-d') !== $fechaIngresoRaw ||
                !$dtVencimiento || $dtVencimiento->format('Y-m-d') !== $fechaVencimientoRaw) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Formato de fecha inválido. Debe utilizar el formato YYYY-MM-DD.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($dtVencimiento < $dtIngreso) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La fecha de vencimiento no puede ser anterior a la fecha de ingreso.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 8. Validar cantidad_recibida (entero positivo mayor a 0 y hasta 10.000)
            if (!isset($data['cantidad_recibida']) || !is_numeric($data['cantidad_recibida'])) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad recibida es obligatoria y debe ser un número entero.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $rawCantRecStr = (string)$data['cantidad_recibida'];
            if (strpos($rawCantRecStr, '.') !== false || strpos($rawCantRecStr, ',') !== false) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad recibida debe ser un número entero sin decimales.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $cantidadRecibida = (int)$data['cantidad_recibida'];
            if ($cantidadRecibida <= 0) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad recibida debe ser mayor que 0.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($cantidadRecibida > 10000) {
                $db->rollBack();
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad recibida no puede exceder las 10.000 unidades.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 9. Observaciones del lote
            $obsRecepcion = isset($data['observaciones']) ? trim((string)$data['observaciones']) : null;
            if ($obsRecepcion === '') {
                $obsRecepcion = null;
            }
            if ($obsRecepcion !== null && mb_strlen($obsRecepcion) > 1000) {
                $obsRecepcion = mb_substr($obsRecepcion, 0, 1000);
            }

            // 10. Insertar nuevo lote en lotes_productos
            $stmtInsertLote = $db->prepare("
                INSERT INTO lotes_productos (
                    id_producto,
                    id_proveedor,
                    numero_lote,
                    fecha_ingreso,
                    fecha_vencimiento,
                    cantidad_ingresada,
                    cantidad_disponible,
                    observaciones
                ) VALUES (
                    :id_producto,
                    :id_proveedor,
                    :numero_lote,
                    :fecha_ingreso,
                    :fecha_vencimiento,
                    :cantidad_ingresada,
                    :cantidad_disponible,
                    :observaciones
                )
            ");

            $stmtInsertLote->execute([
                ':id_producto'          => $idProducto,
                ':id_proveedor'         => $idProveedor,
                ':numero_lote'          => $numeroLote,
                ':fecha_ingreso'        => $dtIngreso->format('Y-m-d'),
                ':fecha_vencimiento'    => $dtVencimiento->format('Y-m-d'),
                ':cantidad_ingresada'   => $cantidadRecibida,
                ':cantidad_disponible'  => $cantidadRecibida,
                ':observaciones'        => $obsRecepcion
            ]);

            $idLoteNuevo = (int)$db->lastInsertId();

            // 11. Actualizar stock físico del producto (+ cantidad_recibida)
            $stmtUpdateStock = $db->prepare("
                UPDATE productos 
                SET stock_actual = stock_actual + :cantidad_recibida 
                WHERE id_producto = :id_producto AND estado = 'activo'
            ");
            $stmtUpdateStock->execute([
                ':cantidad_recibida' => $cantidadRecibida,
                ':id_producto'       => $idProducto
            ]);

            // 12. Actualizar estado de la solicitud a 'Recibida' (manteniendo id_usuario_resolucion intacto)
            $stmtUpdateSol = $db->prepare("
                UPDATE solicitudes_reposicion 
                SET 
                    estado = 'Recibida',
                    fecha_resolucion = COALESCE(fecha_resolucion, CURRENT_TIMESTAMP)
                WHERE id_solicitud = :id_solicitud AND estado = 'Aprobada'
            ");
            $stmtUpdateSol->execute([':id_solicitud' => $idSolicitud]);

            if ($stmtUpdateSol->rowCount() === 0) {
                $db->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'La solicitud ya fue procesada previamente.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 13. Confirmar la transacción atómica
            $db->commit();

            http_response_code(200);
            echo json_encode([
                'success' => true,
                'message' => 'Recepción registrada correctamente.',
                'data'    => [
                    'id_solicitud'      => $idSolicitud,
                    'id_producto'       => $idProducto,
                    'id_lote'           => $idLoteNuevo,
                    'numero_lote'       => $numeroLote,
                    'cantidad_recibida' => $cantidadRecibida,
                    'estado'            => 'Recibida'
                ]
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // ── CASO B: CREAR SOLICITUD DE REPOSICIÓN ─────────────────────────────
        if ($accion === 'crear_solicitud' || $accion === 'solicitar_reposicion') {
            // 1. Validar id_producto
            $idProducto = isset($data['id_producto']) ? (int)$data['id_producto'] : 0;
            if ($idProducto <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de producto inválido. Debe ser un número entero positivo.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar que el producto exista y esté activo
            $stmtProd = $db->prepare("SELECT id_producto, nombre, sku, stock_actual, stock_minimo, estado FROM productos WHERE id_producto = ?");
            $stmtProd->execute([$idProducto]);
            $producto = $stmtProd->fetch();

            if (!$producto || $producto['estado'] !== 'activo') {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'El producto seleccionado no existe o está inactivo.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Validar cantidad_solicitada (entero positivo entre 1 y 10000)
            if (!isset($data['cantidad_solicitada']) || !is_numeric($data['cantidad_solicitada'])) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad solicitada es obligatoria y debe ser un número entero.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $rawCantStr = (string)$data['cantidad_solicitada'];
            if (strpos($rawCantStr, '.') !== false || strpos($rawCantStr, ',') !== false) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad solicitada debe ser un número entero sin decimales.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $cantidadSolicitada = (int)$data['cantidad_solicitada'];
            if ($cantidadSolicitada <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad solicitada debe ser mayor a 0.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($cantidadSolicitada > 10000) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La cantidad solicitada no puede exceder las 10.000 unidades por solicitud.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar prioridad ('Normal', 'Alta', 'Urgente')
            $prioridad = trim((string)($data['prioridad'] ?? ''));
            $prioridadesPermitidas = ['Normal', 'Alta', 'Urgente'];
            if (!in_array($prioridad, $prioridadesPermitidas, true)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La prioridad no es válida. Debe ser Normal, Alta o Urgente.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 4. Validar observaciones (opcional, máximo 1000 caracteres)
            $observaciones = isset($data['observaciones']) ? trim((string)$data['observaciones']) : null;
            if ($observaciones === '') {
                $observaciones = null;
            }
            if ($observaciones !== null && mb_strlen($observaciones) > 1000) {
                $observaciones = mb_substr($observaciones, 0, 1000);
            }

            // 5. Obtener usuario autenticado desde la sesión (nunca desde el cliente)
            $idUsuarioSolicita = (int)($_SESSION['usuario_id'] ?? 0);
            if ($idUsuarioSolicita <= 0) {
                http_response_code(401);
                echo json_encode([
                    'success' => false,
                    'message' => 'No se pudo verificar la identidad del usuario en sesión.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 6. Ejecutar inserción en transacción PDO
            $db->beginTransaction();

            $stmtInsert = $db->prepare("
                INSERT INTO solicitudes_reposicion (
                    id_producto,
                    id_usuario_solicita,
                    cantidad_solicitada,
                    prioridad,
                    observaciones,
                    estado
                ) VALUES (
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    'Pendiente'
                )
            ");

            $stmtInsert->execute([
                $idProducto,
                $idUsuarioSolicita,
                $cantidadSolicitada,
                $prioridad,
                $observaciones
            ]);

            $idSolicitud = (int)$db->lastInsertId();
            $db->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Solicitud de reposición creada correctamente.',
                'data'    => [
                    'id_solicitud'        => $idSolicitud,
                    'id_producto'         => $idProducto,
                    'nombre_producto'     => $producto['nombre'],
                    'sku'                 => $producto['sku'],
                    'cantidad_solicitada' => $cantidadSolicitada,
                    'prioridad'           => $prioridad,
                    'estado'              => 'Pendiente'
                ]
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // Si la acción POST no corresponde a ninguna conocida
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Acción POST no reconocida.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // ══════════════════════════════════════════════════════════════════════════
    // OPERACIONES GET (Lectura de Catálogo, KPIs, Proveedores, Lotes y Solicitudes Aprobadas)
    // ══════════════════════════════════════════════════════════════════════════
    $accion = trim((string)($_GET['accion'] ?? ($_GET['action'] ?? '')));

    switch ($accion) {
        // ── 2. GET ?accion=proveedores ──────────────────────────────────────────
        case 'proveedores':
            $stmtProv = $db->query("
                SELECT
                    id_proveedor,
                    razon_social,
                    rut,
                    contacto_nombre,
                    email,
                    telefono,
                    direccion
                FROM proveedores
                WHERE estado = 'activo'
                ORDER BY razon_social ASC
            ");
            $proveedores = $stmtProv->fetchAll();

            echo json_encode([
                'success' => true,
                'message' => 'Proveedores obtenidos exitosamente.',
                'data'    => $proveedores ?: []
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. GET ?accion=lotes&id_producto=ID ─────────────────────────────────
        case 'lotes':
            $idProducto = isset($_GET['id_producto']) ? (int)$_GET['id_producto'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);

            if ($idProducto <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de producto inválido. Debe ser un número entero positivo.'
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            // Validar existencia del producto
            $stmtProd = $db->prepare("
                SELECT 
                    id_producto,
                    sku,
                    nombre,
                    categoria,
                    unidad_medida,
                    stock_actual,
                    stock_minimo,
                    CASE
                        WHEN stock_actual <= 0 THEN 'Agotado'
                        WHEN stock_actual <= stock_minimo THEN 'Bajo'
                        ELSE 'Normal'
                    END AS estado_stock
                FROM productos 
                WHERE id_producto = ? AND estado = 'activo'
            ");
            $stmtProd->execute([$idProducto]);
            $producto = $stmtProd->fetch();

            if (!$producto) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Producto no encontrado o inactivo.'
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            // Consultar los lotes del producto
            $stmtLotes = $db->prepare("
                SELECT
                    l.id_lote,
                    l.id_producto,
                    p.nombre AS nombre_producto,
                    l.numero_lote,
                    COALESCE(pr.razon_social, 'Proveedor no asignado') AS proveedor,
                    l.id_proveedor,
                    l.fecha_ingreso,
                    l.fecha_vencimiento,
                    l.cantidad_ingresada,
                    l.cantidad_disponible,
                    l.observaciones
                FROM lotes_productos l
                INNER JOIN productos p ON l.id_producto = p.id_producto
                LEFT JOIN proveedores pr ON l.id_proveedor = pr.id_proveedor
                WHERE l.id_producto = ?
                ORDER BY l.fecha_vencimiento ASC, l.fecha_ingreso DESC
            ");
            $stmtLotes->execute([$idProducto]);
            $lotes = $stmtLotes->fetchAll();

            echo json_encode([
                'success'  => true,
                'message'  => 'Lotes obtenidos exitosamente.',
                'data'     => [
                    'producto' => $producto,
                    'lotes'    => $lotes ?: []
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 4. GET ?accion=solicitudes_aprobadas (ETAPA 8) ───────────────────────
        case 'solicitudes_aprobadas':
            $stmtAprobadas = $db->query("
                SELECT
                    s.id_solicitud,
                    s.id_producto,
                    p.sku,
                    p.nombre AS nombre_producto,
                    p.categoria,
                    p.unidad_medida,
                    p.stock_actual,
                    p.stock_minimo,
                    s.cantidad_solicitada,
                    s.prioridad,
                    s.observaciones,
                    s.estado,
                    s.fecha_solicitud,
                    s.fecha_resolucion,
                    s.id_usuario_solicita,
                    CONCAT(uSol.nombre, ' ', uSol.apellido) AS nombre_solicitante,
                    uSol.email AS email_solicitante
                FROM solicitudes_reposicion s
                INNER JOIN productos p ON s.id_producto = p.id_producto
                INNER JOIN usuarios uSol ON s.id_usuario_solicita = uSol.id_usuario
                WHERE s.estado = 'Aprobada'
                ORDER BY s.fecha_solicitud ASC, s.id_solicitud ASC
            ");
            $solicitudesAprobadas = $stmtAprobadas->fetchAll();

            echo json_encode([
                'success' => true,
                'message' => 'Solicitudes aprobadas obtenidas exitosamente.',
                'data'    => $solicitudesAprobadas ?: []
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 1. GET SIN PARÁMETROS (Listado General y KPIs) ─────────────────────
        default:
            // 1.1 KPIs con cálculo dinámico de estado
            $stmtKpis = $db->query("
                SELECT
                    COUNT(*) AS total_productos,
                    COUNT(CASE WHEN stock_actual > stock_minimo THEN 1 END) AS stock_normal,
                    COUNT(CASE WHEN stock_actual > 0 AND stock_actual <= stock_minimo THEN 1 END) AS stock_bajo,
                    COUNT(CASE WHEN stock_actual <= 0 THEN 1 END) AS stock_agotado
                FROM productos
                WHERE estado = 'activo'
            ");
            $kpisRaw = $stmtKpis->fetch() ?: [];

            $kpis = [
                'total_productos' => (int)($kpisRaw['total_productos'] ?? 0),
                'stock_normal'    => (int)($kpisRaw['stock_normal'] ?? 0),
                'stock_bajo'      => (int)($kpisRaw['stock_bajo'] ?? 0),
                'stock_agotado'   => (int)($kpisRaw['stock_agotado'] ?? 0)
            ];

            // 1.2 Catálogo de productos activos
            $stmtProd = $db->query("
                SELECT
                    p.id_producto,
                    p.sku,
                    p.nombre,
                    p.descripcion,
                    p.categoria,
                    p.unidad_medida,
                    p.precio_venta,
                    p.precio_costo,
                    p.stock_actual,
                    p.stock_minimo,
                    CASE
                        WHEN p.stock_actual <= 0 THEN 'Agotado'
                        WHEN p.stock_actual <= p.stock_minimo THEN 'Bajo'
                        ELSE 'Normal'
                    END AS estado_stock
                FROM productos p
                WHERE p.estado = 'activo'
                ORDER BY p.nombre ASC
            ");
            $productos = $stmtProd->fetchAll();

            echo json_encode([
                'success' => true,
                'message' => 'Inventario consultado exitosamente.',
                'data'    => [
                    'kpis'      => $kpis,
                    'productos' => $productos ?: []
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Recepción Error - Inventario] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar la solicitud de inventario.'
    ], JSON_UNESCAPED_UNICODE);
}
