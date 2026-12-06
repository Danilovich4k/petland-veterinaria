<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Sesión e Identidad del Tutor
 * Obtiene la identidad completa del cliente autenticado desde la sesión PHP y MySQL.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';

// 1. Validar que exista una sesión activa
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success'     => false,
        'autenticado' => false,
        'message'     => 'No hay una sesión activa. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$db = getDB();

try {
    // 2. Consulta preparada uniendo usuarios con clientes mediante la relación real (id_usuario)
    $stmt = $db->prepare("
        SELECT 
            u.id_usuario,
            u.id_rol,
            u.nombre,
            u.apellido,
            CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
            u.rut,
            u.email,
            u.telefono,
            u.estado,
            cl.id_cliente,
            cl.direccion,
            cl.comuna,
            cl.notas,
            cl.fecha_creacion AS fecha_registro_cliente
        FROM usuarios u
        INNER JOIN clientes cl ON u.id_usuario = cl.id_usuario
        WHERE u.id_usuario = :id_usuario
        LIMIT 1
    ");
    $stmt->execute([':id_usuario' => $idUsuario]);
    $cliente = $stmt->fetch();

    // 3. Manejo controlado si el usuario autenticado no posee registro en clientes o no posee rol Cliente (id_rol = 4)
    $idRolSesion = isset($_SESSION['id_rol']) ? (int)$_SESSION['id_rol'] : (int)($cliente['id_rol'] ?? 0);
    if (!$cliente || $idRolSesion !== 4) {
        http_response_code(403);
        echo json_encode([
            'success'     => false,
            'autenticado' => true,
            'id_rol'      => $idRolSesion,
            'message'     => 'Acceso denegado: El Portal de Tutores es exclusivo para tutores de mascotas.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 4. Sincronizar id_cliente verificado en la sesión para optimizar otros endpoints
    $_SESSION['cliente_id'] = (int)$cliente['id_cliente'];

    // 5. Retornar datos normalizados del cliente
    http_response_code(200);
    echo json_encode([
        'success'     => true,
        'autenticado' => true,
        'data'        => [
            'id_usuario'      => (int)$cliente['id_usuario'],
            'id_cliente'      => (int)$cliente['id_cliente'],
            'id_rol'          => (int)$cliente['id_rol'],
            'nombre'          => (string)$cliente['nombre'],
            'apellido'        => (string)$cliente['apellido'],
            'nombre_completo' => (string)$cliente['nombre_completo'],
            'rut'             => (string)($cliente['rut'] ?? ''),
            'email'           => (string)$cliente['email'],
            'telefono'        => (string)($cliente['telefono'] ?? ''),
            'direccion'       => (string)($cliente['direccion'] ?? ''),
            'comuna'          => (string)($cliente['comuna'] ?? ''),
            'estado'          => (string)$cliente['estado']
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log("[PetLand Cliente Session Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error en el servidor al consultar la sesión del cliente.'
    ], JSON_UNESCAPED_UNICODE);
}
