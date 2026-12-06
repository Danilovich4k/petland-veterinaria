<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Productos e Inventario
 * Base de Datos Oficial: pet_land (Tabla: productos)
 * 
 * Acceso exclusivo: Administrador (id_rol = 1)
 * Operaciones:
 * - GET: Listar productos con filtros, KPIs y consulta individual por ID
 * - POST: Registrar un nuevo producto con validación de SKU único
 * - PUT: Actualizar datos de un producto existente
 * - PATCH: Alternar estado activo / inactivo (borrado lógico)
 */

if (!headers_sent()) {
    header('Content-Type: application/json; charset=utf-8');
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

// 2. Validar rol Administrador (id_rol = 1)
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

// Categorías válidas del ENUM en BD
$CATEGORIAS_VALIDAS = ['Vacunas', 'Antiparasitarios', 'Farmacos', 'Insumos', 'Alimentos', 'Otros'];

try {
    switch ($method) {
        // ─────────────────────────────────────────────────────────────────────
        // 1. GET: Consultar productos / KPIs / detalle individual
        // ─────────────────────────────────────────────────────────────────────
        case 'GET':
            $idProducto = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_producto']) ? (int)$_GET['id_producto'] : 0);

            // Detalle individual
            if ($idProducto > 0) {
                $stmt = $db->prepare("
                    SELECT 
                        id_producto,
                        sku,
                        nombre,
                        descripcion,
                        categoria,
                        unidad_medida,
                        precio_venta,
                        precio_costo,
                        stock_actual,
                        stock_minimo,
                        estado,
                        fecha_creacion,
                        fecha_actualizacion,
                        CASE
                            WHEN stock_actual <= 0 THEN 'Agotado'
                            WHEN stock_actual <= stock_minimo THEN 'Bajo'
                            ELSE 'Normal'
                        END AS estado_stock
                    FROM productos
                    WHERE id_producto = :id
                    LIMIT 1
                ");
                $stmt->execute([':id' => $idProducto]);
                $producto = $stmt->fetch();

                if (!$producto) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Producto no encontrado.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                echo json_encode([
                    'success' => true,
                    'message' => 'Producto obtenido correctamente.',
                    'data'    => $producto
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Listado con filtros
            $categoria = isset($_GET['categoria']) ? trim((string)$_GET['categoria']) : '';
            $estado    = isset($_GET['estado']) ? trim((string)$_GET['estado']) : '';
            $buscar    = isset($_GET['buscar']) ? trim((string)$_GET['buscar']) : (isset($_GET['search']) ? trim((string)$_GET['search']) : '');

            $sql = "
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
                    p.estado,
                    p.fecha_creacion,
                    p.fecha_actualizacion,
                    CASE
                        WHEN p.stock_actual <= 0 THEN 'Agotado'
                        WHEN p.stock_actual <= p.stock_minimo THEN 'Bajo'
                        ELSE 'Normal'
                    END AS estado_stock
                FROM productos p
                WHERE 1=1
            ";

            $params = [];

            if (!empty($categoria) && $categoria !== 'all' && in_array($categoria, $CATEGORIAS_VALIDAS, true)) {
                $sql .= " AND p.categoria = :categoria";
                $params[':categoria'] = $categoria;
            }

            if (!empty($estado) && $estado !== 'all' && in_array($estado, ['activo', 'inactivo'], true)) {
                $sql .= " AND p.estado = :estado";
                $params[':estado'] = $estado;
            }

            if (!empty($buscar)) {
                $buscarClean = mb_substr($buscar, 0, 100);
                $sql .= " AND (p.sku LIKE :buscar OR p.nombre LIKE :buscar OR p.descripcion LIKE :buscar)";
                $params[':buscar'] = '%' . $buscarClean . '%';
            }

            $sql .= " ORDER BY p.nombre ASC, p.id_producto DESC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $productos = $stmt->fetchAll();

            // KPIs globales calculados para inventario
            $stmtKpi = $db->query("
                SELECT
                    COUNT(*) AS total_productos,
                    COUNT(CASE WHEN estado = 'activo' THEN 1 END) AS total_activos,
                    COUNT(CASE WHEN estado = 'inactivo' THEN 1 END) AS total_inactivos,
                    COUNT(CASE WHEN estado = 'activo' AND stock_actual > stock_minimo THEN 1 END) AS stock_normal,
                    COUNT(CASE WHEN estado = 'activo' AND stock_actual > 0 AND stock_actual <= stock_minimo THEN 1 END) AS stock_bajo,
                    COUNT(CASE WHEN estado = 'activo' AND stock_actual <= 0 THEN 1 END) AS stock_agotado
                FROM productos
            ");
            $kpiRaw = $stmtKpi->fetch() ?: [];

            $stmtSol = $db->query("SELECT COUNT(*) AS total FROM solicitudes_reposicion WHERE estado = 'Pendiente'");
            $solRow = $stmtSol ? $stmtSol->fetch() : null;
            $solicitudesPendientes = (int)($solRow['total'] ?? 0);

            $kpis = [
                'total_productos'        => (int)($kpiRaw['total_productos'] ?? 0),
                'total_activos'          => (int)($kpiRaw['total_activos'] ?? 0),
                'total_inactivos'        => (int)($kpiRaw['total_inactivos'] ?? 0),
                'stock_normal'           => (int)($kpiRaw['stock_normal'] ?? 0),
                'stock_bajo'             => (int)($kpiRaw['stock_bajo'] ?? 0),
                'stock_agotado'          => (int)($kpiRaw['stock_agotado'] ?? 0),
                'solicitudes_pendientes' => $solicitudesPendientes
            ];

            echo json_encode([
                'success' => true,
                'message' => 'Catálogo de productos obtenido exitosamente.',
                'data'    => [
                    'kpis'      => $kpis,
                    'productos' => $productos ?: []
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ─────────────────────────────────────────────────────────────────────
        // 2. POST: Registrar nuevo producto
        // ─────────────────────────────────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            // Manejo de acción PATCH enviada por POST (fallback para clientes sin PATCH nativo)
            $accionPost = trim((string)($data['accion'] ?? $data['action'] ?? ''));
            if ($accionPost === 'toggle_estado' || $accionPost === 'cambiar_estado') {
                goto handle_toggle;
            }

            // 1. Validación de SKU
            $sku = strtoupper(trim((string)($data['sku'] ?? '')));
            if ($sku === '' || mb_strlen($sku) < 2 || mb_strlen($sku) > 50) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El código SKU es obligatorio y debe tener entre 2 y 50 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (!preg_match('/^[A-Z0-9_\-\.]+$/i', $sku)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El SKU solo puede contener letras, números, guiones y puntos.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Verificar si el SKU ya existe
            $stmtSku = $db->prepare("SELECT id_producto FROM productos WHERE UPPER(sku) = UPPER(:sku) LIMIT 1");
            $stmtSku->execute([':sku' => $sku]);
            if ($stmtSku->fetch()) {
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => "El código SKU '{$sku}' ya se encuentra registrado en el sistema."
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Validación de Nombre
            $nombre = trim((string)($data['nombre'] ?? ''));
            if ($nombre === '' || mb_strlen($nombre) < 2 || mb_strlen($nombre) > 150) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El nombre del producto es obligatorio y debe tener entre 2 y 150 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Descripción opcional
            $descripcion = isset($data['descripcion']) ? trim((string)$data['descripcion']) : null;
            if ($descripcion !== null && $descripcion !== '') {
                if (mb_strlen($descripcion) > 255) {
                    $descripcion = mb_substr($descripcion, 0, 255);
                }
            } else {
                $descripcion = null;
            }

            // 4. Categoría
            $categoria = trim((string)($data['categoria'] ?? 'Insumos'));
            if (!in_array($categoria, $CATEGORIAS_VALIDAS, true)) {
                $categoria = 'Insumos';
            }

            // 5. Unidad de medida
            $unidadMedida = trim((string)($data['unidad_medida'] ?? 'Unidad'));
            if ($unidadMedida === '' || mb_strlen($unidadMedida) > 50) {
                $unidadMedida = 'Unidad';
            }

            // 6. Precios
            $precioVenta = isset($data['precio_venta']) && is_numeric($data['precio_venta']) ? (float)$data['precio_venta'] : 0.00;
            if ($precioVenta < 0) $precioVenta = 0.00;

            $precioCosto = isset($data['precio_costo']) && is_numeric($data['precio_costo']) ? (float)$data['precio_costo'] : 0.00;
            if ($precioCosto < 0) $precioCosto = 0.00;

            // 7. Stocks
            $stockActual = isset($data['stock_actual']) && is_numeric($data['stock_actual']) ? (int)$data['stock_actual'] : 0;
            if ($stockActual < 0) $stockActual = 0;

            $stockMinimo = isset($data['stock_minimo']) && is_numeric($data['stock_minimo']) ? (int)$data['stock_minimo'] : 5;
            if ($stockMinimo < 0) $stockMinimo = 5;

            // 8. Estado
            $estado = trim((string)($data['estado'] ?? 'activo'));
            if ($estado !== 'activo' && $estado !== 'inactivo') {
                $estado = 'activo';
            }

            // Insertar producto
            $stmtInsert = $db->prepare("
                INSERT INTO productos (
                    sku,
                    nombre,
                    descripcion,
                    categoria,
                    unidad_medida,
                    precio_venta,
                    precio_costo,
                    stock_actual,
                    stock_minimo,
                    estado,
                    fecha_creacion,
                    fecha_actualizacion
                ) VALUES (
                    :sku,
                    :nombre,
                    :descripcion,
                    :categoria,
                    :unidad_medida,
                    :precio_venta,
                    :precio_costo,
                    :stock_actual,
                    :stock_minimo,
                    :estado,
                    CURRENT_TIMESTAMP,
                    CURRENT_TIMESTAMP
                )
            ");

            $stmtInsert->execute([
                ':sku'           => $sku,
                ':nombre'        => $nombre,
                ':descripcion'   => $descripcion,
                ':categoria'     => $categoria,
                ':unidad_medida' => $unidadMedida,
                ':precio_venta'  => $precioVenta,
                ':precio_costo'  => $precioCosto,
                ':stock_actual'  => $stockActual,
                ':stock_minimo'  => $stockMinimo,
                ':estado'        => $estado
            ]);

            $idGenerado = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Producto registrado exitosamente en el catálogo.',
                'data'    => [
                    'id_producto' => $idGenerado,
                    'sku'         => $sku,
                    'nombre'      => $nombre
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ─────────────────────────────────────────────────────────────────────
        // 3. PUT: Actualizar producto existente
        // ─────────────────────────────────────────────────────────────────────
        case 'PUT':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                parse_str($rawInput, $data);
            }

            $idProducto = isset($data['id_producto']) ? (int)$data['id_producto'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);
            if ($idProducto <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Identificador de producto inválido para actualización.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Verificar existencia
            $stmtProdExist = $db->prepare("SELECT id_producto, sku FROM productos WHERE id_producto = :id LIMIT 1");
            $stmtProdExist->execute([':id' => $idProducto]);
            $prodExist = $stmtProdExist->fetch();

            if (!$prodExist) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'El producto a actualizar no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar SKU
            $sku = strtoupper(trim((string)($data['sku'] ?? $prodExist['sku'])));
            if ($sku === '' || mb_strlen($sku) < 2 || mb_strlen($sku) > 50) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El código SKU no puede estar vacío (entre 2 y 50 caracteres).'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Comprobar colisión de SKU con otro producto
            $stmtSkuCheck = $db->prepare("SELECT id_producto FROM productos WHERE UPPER(sku) = UPPER(:sku) AND id_producto != :id LIMIT 1");
            $stmtSkuCheck->execute([':sku' => $sku, ':id' => $idProducto]);
            if ($stmtSkuCheck->fetch()) {
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => "El código SKU '{$sku}' ya pertenece a otro producto registrado."
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar Nombre
            $nombre = trim((string)($data['nombre'] ?? ''));
            if ($nombre === '' || mb_strlen($nombre) < 2 || mb_strlen($nombre) > 150) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El nombre del producto es obligatorio y debe tener entre 2 y 150 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Descripción
            $descripcion = isset($data['descripcion']) ? trim((string)$data['descripcion']) : null;
            if ($descripcion !== null && $descripcion !== '') {
                if (mb_strlen($descripcion) > 255) {
                    $descripcion = mb_substr($descripcion, 0, 255);
                }
            } else {
                $descripcion = null;
            }

            // Categoría
            $categoria = trim((string)($data['categoria'] ?? 'Insumos'));
            if (!in_array($categoria, $CATEGORIAS_VALIDAS, true)) {
                $categoria = 'Insumos';
            }

            // Unidad de medida
            $unidadMedida = trim((string)($data['unidad_medida'] ?? 'Unidad'));
            if ($unidadMedida === '' || mb_strlen($unidadMedida) > 50) {
                $unidadMedida = 'Unidad';
            }

            // Precios
            $precioVenta = isset($data['precio_venta']) && is_numeric($data['precio_venta']) ? (float)$data['precio_venta'] : 0.00;
            if ($precioVenta < 0) $precioVenta = 0.00;

            $precioCosto = isset($data['precio_costo']) && is_numeric($data['precio_costo']) ? (float)$data['precio_costo'] : 0.00;
            if ($precioCosto < 0) $precioCosto = 0.00;

            // Stock mínimo
            $stockMinimo = isset($data['stock_minimo']) && is_numeric($data['stock_minimo']) ? (int)$data['stock_minimo'] : 5;
            if ($stockMinimo < 0) $stockMinimo = 5;

            // Estado
            $estado = trim((string)($data['estado'] ?? 'activo'));
            if ($estado !== 'activo' && $estado !== 'inactivo') {
                $estado = 'activo';
            }

            // Actualizar registro
            $stmtUpdate = $db->prepare("
                UPDATE productos
                SET
                    sku = :sku,
                    nombre = :nombre,
                    descripcion = :descripcion,
                    categoria = :categoria,
                    unidad_medida = :unidad_medida,
                    precio_venta = :precio_venta,
                    precio_costo = :precio_costo,
                    stock_minimo = :stock_minimo,
                    estado = :estado,
                    fecha_actualizacion = CURRENT_TIMESTAMP
                WHERE id_producto = :id
            ");

            $stmtUpdate->execute([
                ':sku'           => $sku,
                ':nombre'        => $nombre,
                ':descripcion'   => $descripcion,
                ':categoria'     => $categoria,
                ':unidad_medida' => $unidadMedida,
                ':precio_venta'  => $precioVenta,
                ':precio_costo'  => $precioCosto,
                ':stock_minimo'  => $stockMinimo,
                ':estado'        => $estado,
                ':id'            => $idProducto
            ]);

            echo json_encode([
                'success' => true,
                'message' => 'Producto actualizado correctamente.',
                'data'    => [
                    'id_producto' => $idProducto,
                    'sku'         => $sku,
                    'nombre'      => $nombre
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ─────────────────────────────────────────────────────────────────────
        // 4. PATCH: Alternar estado activo / inactivo
        // ─────────────────────────────────────────────────────────────────────
        case 'PATCH':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                parse_str($rawInput, $data);
            }

            handle_toggle:
            $idProducto = isset($data['id_producto']) ? (int)$data['id_producto'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);
            if ($idProducto <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Identificador de producto inválido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Consultar estado actual
            $stmtCurrent = $db->prepare("SELECT id_producto, nombre, estado FROM productos WHERE id_producto = :id LIMIT 1");
            $stmtCurrent->execute([':id' => $idProducto]);
            $current = $stmtCurrent->fetch();

            if (!$current) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Producto no encontrado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $nuevoEstado = null;
            if (isset($data['estado']) && in_array($data['estado'], ['activo', 'inactivo'], true)) {
                $nuevoEstado = $data['estado'];
            } else {
                // Alternar automáticamente
                $nuevoEstado = ($current['estado'] === 'activo') ? 'inactivo' : 'activo';
            }

            $stmtToggle = $db->prepare("
                UPDATE productos 
                SET estado = :nuevo_estado, fecha_actualizacion = CURRENT_TIMESTAMP 
                WHERE id_producto = :id
            ");
            $stmtToggle->execute([
                ':nuevo_estado' => $nuevoEstado,
                ':id'           => $idProducto
            ]);

            $estadoLabel = ($nuevoEstado === 'activo') ? 'activado' : 'desactivado';
            echo json_encode([
                'success' => true,
                'message' => "El producto '{$current['nombre']}' fue {$estadoLabel} correctamente.",
                'data'    => [
                    'id_producto'  => $idProducto,
                    'nuevo_estado' => $nuevoEstado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método HTTP no permitido. Solo se admite GET, POST, PUT o PATCH.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Admin Error - Productos] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar el producto.'
    ], JSON_UNESCAPED_UNICODE);
}
