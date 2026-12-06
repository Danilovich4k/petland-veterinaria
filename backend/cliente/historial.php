<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Historial Clínico de Atenciones
 * Lista el historial de atenciones de las mascotas del cliente en sesión.
 * Permite filtrar por una mascota específica validando estrictamente su propiedad.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';

if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Sesión no iniciada.'], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)($_SESSION['usuario_id'] ?? 0);
if ($idUsuario <= 0) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Identificador de sesión inválido.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Control de Acceso RBAC: Rol Cliente (id_rol = 4)
if (obtenerIdRol() !== 4) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Este recurso es exclusivo para clientes tutores.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$db = getDB();

try {
    $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
    $stmtCli->execute([':id_usuario' => $idUsuario]);
    $idCliente = $stmtCli->fetchColumn();

    if (!$idCliente) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Cliente no registrado.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $idCliente = (int)$idCliente;

    // 1. Recepción y validación estricta de id_mascota opcional
    $idMascotaParam = $_GET['id_mascota'] ?? $_GET['id'] ?? null;
    $idMascota = null;

    if ($idMascotaParam !== null && trim((string)$idMascotaParam) !== '') {
        $val = trim((string)$idMascotaParam);
        if (!ctype_digit($val) || (int)$val <= 0) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Identificador de mascota inválido. Debe ser un número entero positivo.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $idMascota = (int)$val;

        // Comprobar existencia y propiedad de la mascota
        $stmtPet = $db->prepare("SELECT id_mascota, id_cliente FROM mascotas WHERE id_mascota = :id_mascota LIMIT 1");
        $stmtPet->execute([':id_mascota' => $idMascota]);
        $petRow = $stmtPet->fetch();

        if (!$petRow) {
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'La mascota solicitada no existe.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        if ((int)$petRow['id_cliente'] !== $idCliente) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'message' => 'Acceso no autorizado: la mascota solicitada no pertenece a tu cuenta.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    // 2. Construcción de consulta SQL parametrizada
    $params = [':id_cliente' => $idCliente];
    $whereMascota = "";

    if ($idMascota !== null) {
        $whereMascota = " AND f.id_mascota = :id_mascota";
        $params[':id_mascota'] = $idMascota;
    }

    $sql = "
        SELECT 
            f.id_ficha,
            f.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota,
            f.fecha_atencion,
            DATE_FORMAT(f.fecha_atencion, '%d/%m/%Y %H:%i') AS fecha_formateada,
            f.motivo_consulta AS motivo,
            f.diagnostico,
            f.tratamiento AS indicaciones,
            f.observaciones,
            CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(p.nombre), ''), u_prof.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), u_prof.apellido)) AS profesional
        FROM fichas_clinicas f
        INNER JOIN mascotas m ON f.id_mascota = m.id_mascota
        INNER JOIN profesionales p ON f.id_profesional = p.id_profesional
        LEFT JOIN usuarios u_prof ON p.id_usuario = u_prof.id_usuario
        WHERE m.id_cliente = :id_cliente {$whereMascota}
        ORDER BY f.fecha_atencion DESC
    ";

    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    $historial = $stmt->fetchAll();

    http_response_code(200);
    echo json_encode([
        'success' => true,
        'data'    => $historial
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log("[PetLand Historial Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno al obtener el historial clínico. Por favor intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
}
