<?php
declare(strict_types=1);

/**
 * Pet Land — API de Recetas y Prescripciones Médicas (FASE 4)
 * Emisión, historial, impresión y consulta de recetas veterinarias con persistencia en MySQL y aislamiento por sesión.
 */

require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/helpers.php';

header('Content-Type: application/json; charset=utf-8');

// ── 1. Verificación de Autenticación y Rol Veterinario ────────────────────
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (obtenerIdRol() !== 3) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido a profesionales médicos veterinarios.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuarioSesion = (int)$_SESSION['usuario_id'];
$db = getDB();

// ── 2. Resolución Segura del id_profesional desde BD ──────────────────────
try {
    $stmtProf = $db->prepare("
        SELECT id_profesional, estado 
        FROM profesionales 
        WHERE id_usuario = :id_usuario 
        LIMIT 1
    ");
    $stmtProf->execute([':id_usuario' => $idUsuarioSesion]);
    $profesional = $stmtProf->fetch();

    if (!$profesional || $profesional['estado'] !== 'activo') {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Tu perfil profesional no se encuentra activo o no está registrado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $idProfesionalSesion = (int)$profesional['id_profesional'];
} catch (PDOException $e) {
    error_log("[PetLand Recetas Error - Profesional]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error interno al verificar credenciales profesionales.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// verificarMascotaAutorizada() se encuentra en helpers.php (incluido al inicio)

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// ── GET: Consultar recetas (Listado global, por mascota o individual para imprimir) ─
if ($method === 'GET') {
    try {
        // Consulta individual por ID de receta
        if (isset($_GET['id']) && is_numeric($_GET['id'])) {
            $idReceta = (int)$_GET['id'];

            $stmt = $db->prepare("
                SELECT 
                    r.id_receta,
                    r.id_ficha,
                    r.id_mascota,
                    r.id_profesional,
                    r.codigo_receta,
                    r.fecha_emision,
                    r.medicamentos,
                    r.indicaciones,
                    r.vigencia_dias,
                    r.estado,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    m.sexo,
                    m.peso_kg,
                    m.microchip,
                    CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                    u.telefono AS telefono_tutor,
                    u.email AS email_tutor,
                    c.direccion AS direccion_tutor,
                    c.comuna AS comuna_tutor,
                    CONCAT(COALESCE(NULLIF(TRIM(p.nombre), ''), up.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), up.apellido)) AS veterinario_nombre,
                    p.especialidad AS veterinario_especialidad,
                    p.nro_colegiatura AS veterinario_matricula,
                    fc.diagnostico AS diagnostico_ficha
                FROM recetas r
                INNER JOIN mascotas m ON r.id_mascota = m.id_mascota
                INNER JOIN clientes c ON m.id_cliente = c.id_cliente
                INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
                INNER JOIN profesionales p ON r.id_profesional = p.id_profesional
                LEFT JOIN usuarios up ON p.id_usuario = up.id_usuario
                LEFT JOIN fichas_clinicas fc ON r.id_ficha = fc.id_ficha
                WHERE r.id_receta = :id_receta
                  AND r.id_profesional = :id_prof
                LIMIT 1
            ");
            $stmt->execute([
                ':id_receta' => $idReceta,
                ':id_prof'   => $idProfesionalSesion
            ]);
            $receta = $stmt->fetch();

            if (!$receta) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para consultar esta receta médica o no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'data'    => $receta
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // Listado filtrado por mascota o listado general del profesional
        $idMascotaFiltro = isset($_GET['id_mascota']) && is_numeric($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : null;

        $sql = "
            SELECT 
                r.id_receta,
                r.id_ficha,
                r.id_mascota,
                r.id_profesional,
                r.codigo_receta,
                r.fecha_emision,
                r.medicamentos,
                r.indicaciones,
                r.vigencia_dias,
                r.estado,
                m.nombre AS nombre_mascota,
                m.especie,
                m.raza,
                CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                u.telefono AS telefono_tutor,
                CONCAT(COALESCE(NULLIF(TRIM(p.nombre), ''), up.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), up.apellido)) AS veterinario_nombre,
                p.nro_colegiatura AS veterinario_matricula
            FROM recetas r
            INNER JOIN mascotas m ON r.id_mascota = m.id_mascota
            INNER JOIN clientes c ON m.id_cliente = c.id_cliente
            INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
            INNER JOIN profesionales p ON r.id_profesional = p.id_profesional
            LEFT JOIN usuarios up ON p.id_usuario = up.id_usuario
            WHERE r.id_profesional = :id_prof
        ";

        $params = [':id_prof' => $idProfesionalSesion];

        if ($idMascotaFiltro !== null) {
            $sql .= " AND r.id_mascota = :id_mascota";
            $params[':id_mascota'] = $idMascotaFiltro;
        }

        $sql .= " ORDER BY r.fecha_emision DESC, r.id_receta DESC";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $recetas = $stmt->fetchAll(PDO::FETCH_ASSOC);

        echo json_encode([
            'success' => true,
            'data'    => $recetas,
            'total'   => count($recetas)
        ], JSON_UNESCAPED_UNICODE);
        exit;

    } catch (PDOException $e) {
        error_log("[PetLand Recetas Error - GET]: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Error al consultar recetas médicas.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ── POST: Emitir nueva receta médica ──────────────────────────────────────
if ($method === 'POST') {
    $rawInput = file_get_contents('php://input');
    $inputData = json_decode($rawInput, true);

    if (!is_array($inputData)) {
        $inputData = $_POST;
    }

    $idMascota = isset($inputData['id_mascota']) ? (int)$inputData['id_mascota'] : 0;
    $medicamentos = trim((string)($inputData['medicamentos'] ?? ''));
    $indicaciones = trim((string)($inputData['indicaciones'] ?? ''));
    $dosis = trim((string)($inputData['dosis'] ?? ''));
    $frecuencia = trim((string)($inputData['frecuencia'] ?? ''));
    $duracion = trim((string)($inputData['duracion'] ?? ''));
    $vigenciaDias = isset($inputData['vigencia_dias']) && (int)$inputData['vigencia_dias'] > 0 ? (int)$inputData['vigencia_dias'] : 30;
    $idFicha = !empty($inputData['id_ficha']) ? (int)$inputData['id_ficha'] : null;
    $estado = trim((string)($inputData['estado'] ?? 'Emitida'));

    // Si viene estructurado desde formulario (dosis, frecuencia, duracion), concatenar a medicamentos / indicaciones limpiamente
    if (empty($medicamentos) && !empty($inputData['medicamento'])) {
        $medName = trim((string)$inputData['medicamento']);
        $detallesMed = [];
        if (!empty($dosis)) $detallesMed[] = "Dosis: $dosis";
        if (!empty($frecuencia)) $detallesMed[] = "Frecuencia: $frecuencia";
        if (!empty($duracion)) $detallesMed[] = "Duración: $duracion";
        
        $medicamentos = $medName . (!empty($detallesMed) ? ' (' . implode(', ', $detallesMed) . ')' : '');
    }

    if (empty($indicaciones) && !empty($inputData['observaciones'])) {
        $indicaciones = trim((string)$inputData['observaciones']);
    }

    // Validaciones obligatorias (no permitir cadenas vacías ni con solo espacios)
    if ($idMascota <= 0) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Debe seleccionar un paciente válido.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (empty($medicamentos)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El medicamento o fármaco prescrito es obligatorio.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (empty($indicaciones)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Las indicaciones de administración son obligatorias.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $estadosValidos = ['Emitida', 'Dispensada', 'Vencida'];
    if (!in_array($estado, $estadosValidos, true)) {
        $estado = 'Emitida';
    }

    // Validar autorización médica de la mascota
    if (!verificarMascotaAutorizada($db, $idMascota, $idProfesionalSesion)) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'No tienes autorización para prescribir recetas a este paciente.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Validar id_ficha si se proveyó (debe pertenecer a la mascota Y al profesional autenticado)
    if ($idFicha !== null) {
        $stmtFicha = $db->prepare("
            SELECT id_ficha FROM fichas_clinicas 
            WHERE id_ficha = :id_ficha 
              AND id_mascota = :id_mascota 
              AND id_profesional = :id_prof
            LIMIT 1
        ");
        $stmtFicha->execute([
            ':id_ficha'   => $idFicha,
            ':id_mascota' => $idMascota,
            ':id_prof'    => $idProfesionalSesion
        ]);
        if (!$stmtFicha->fetchColumn()) {
            $idFicha = null;
        }
    }

    try {
        $db->beginTransaction();

        // Generar correlativo oficial para codigo_receta (REC-YYYY-XXXX)
        $yearActual = (int)date('Y');
        $stmtCount = $db->prepare("
            SELECT COUNT(*) FROM recetas 
            WHERE codigo_receta LIKE :pat
        ");
        $stmtCount->execute([':pat' => "REC-{$yearActual}-%"]);
        $correlativo = (int)$stmtCount->fetchColumn() + 1;
        $codigoReceta = sprintf('REC-%d-%04d', $yearActual, $correlativo);

        // Verificar colisión única de código y garantizar unicidad estricta
        $stmtCol = $db->prepare("SELECT 1 FROM recetas WHERE codigo_receta = :cod");
        $stmtCol->execute([':cod' => $codigoReceta]);
        while ($stmtCol->fetchColumn()) {
            $correlativo++;
            $codigoReceta = sprintf('REC-%d-%04d', $yearActual, $correlativo);
            $stmtCol->execute([':cod' => $codigoReceta]);
        }

        $stmtInsert = $db->prepare("
            INSERT INTO recetas (
                id_ficha,
                id_mascota,
                id_profesional,
                codigo_receta,
                fecha_emision,
                medicamentos,
                indicaciones,
                vigencia_dias,
                estado
            ) VALUES (
                :id_ficha,
                :id_mascota,
                :id_profesional,
                :codigo_receta,
                NOW(),
                :medicamentos,
                :indicaciones,
                :vigencia_dias,
                :estado
            )
        ");

        $stmtInsert->execute([
            ':id_ficha'        => $idFicha,
            ':id_mascota'      => $idMascota,
            ':id_profesional'  => $idProfesionalSesion,
            ':codigo_receta'   => $codigoReceta,
            ':medicamentos'    => $medicamentos,
            ':indicaciones'    => $indicaciones,
            ':vigencia_dias'   => $vigenciaDias,
            ':estado'          => $estado
        ]);

        $nuevoIdReceta = (int)$db->lastInsertId();
        $db->commit();

        http_response_code(201);
        echo json_encode([
            'success' => true,
            'message' => 'Receta médica emitida exitosamente.',
            'data'    => [
                'id_receta'      => $nuevoIdReceta,
                'codigo_receta'  => $codigoReceta,
                'id_mascota'     => $idMascota,
                'id_profesional' => $idProfesionalSesion,
                'medicamentos'   => $medicamentos,
                'fecha_emision'  => date('Y-m-d H:i:s')
            ]
        ], JSON_UNESCAPED_UNICODE);
        exit;

    } catch (PDOException $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        error_log("[PetLand Recetas Error - Insert]: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Error al emitir la receta médica en la base de datos.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// Método no soportado
http_response_code(405);
echo json_encode([
    'success' => false,
    'message' => 'Método HTTP no permitido.'
], JSON_UNESCAPED_UNICODE);
