<?php
declare(strict_types=1);

/**
 * Pet Land — API de Tratamientos Médicos Veterinarios (FASE 4)
 * Gestión y consulta de planes terapéuticos con persistencia en MySQL y aislamiento por sesión.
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
    error_log("[PetLand Tratamientos Error - Profesional]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error interno al verificar credenciales profesionales.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

function normalizarFechaISO($fechaInput) {
    if (empty($fechaInput)) return null;
    $fechaStr = trim((string)$fechaInput);
    if ($fechaStr === '') return null;
    
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaStr)) {
        return $fechaStr;
    }
    
    if (preg_match('/^(\d{1,2})[-|\/](\d{1,2})[-|\/](\d{4})$/', $fechaStr, $m)) {
        $d = str_pad($m[1], 2, '0', STR_PAD_LEFT);
        $mth = str_pad($m[2], 2, '0', STR_PAD_LEFT);
        $y = $m[3];
        return "{$y}-{$mth}-{$d}";
    }

    if (preg_match('/^(\d{4})[\/](\d{1,2})[\/](\d{1,2})$/', $fechaStr, $m)) {
        $y = $m[1];
        $mth = str_pad($m[2], 2, '0', STR_PAD_LEFT);
        $d = str_pad($m[3], 2, '0', STR_PAD_LEFT);
        return "{$y}-{$mth}-{$d}";
    }

    return $fechaStr;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// ── GET: Consultar tratamientos (Listado global, por mascota o individual) ─
if ($method === 'GET') {
    try {
        // Consulta individual por ID de tratamiento
        if (isset($_GET['id']) && is_numeric($_GET['id'])) {
            $idTratamiento = (int)$_GET['id'];

            $stmt = $db->prepare("
                SELECT 
                    t.id_tratamiento,
                    t.id_ficha,
                    t.id_mascota,
                    t.id_profesional,
                    t.titulo,
                    t.descripcion,
                    t.fecha_inicio,
                    t.fecha_termino,
                    t.estado,
                    t.progreso_porcentaje,
                    t.fecha_registro,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    m.sexo,
                    m.peso_kg,
                    CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                    u.telefono AS telefono_tutor,
                    u.email AS email_tutor,
                    fc.motivo_consulta AS motivo_ficha,
                    fc.diagnostico AS diagnostico_ficha,
                    fc.fecha_atencion AS fecha_ficha,
                    CONCAT(COALESCE(NULLIF(TRIM(p.nombre), ''), up.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), up.apellido)) AS veterinario_nombre,
                    p.especialidad AS veterinario_especialidad
                FROM tratamientos t
                INNER JOIN mascotas m ON t.id_mascota = m.id_mascota
                INNER JOIN clientes c ON m.id_cliente = c.id_cliente
                INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
                INNER JOIN profesionales p ON t.id_profesional = p.id_profesional
                LEFT JOIN usuarios up ON p.id_usuario = up.id_usuario
                LEFT JOIN fichas_clinicas fc ON t.id_ficha = fc.id_ficha
                WHERE t.id_tratamiento = :id_tratamiento
                  AND t.id_profesional = :id_prof
                LIMIT 1
            ");
            $stmt->execute([
                ':id_tratamiento' => $idTratamiento,
                ':id_prof'        => $idProfesionalSesion
            ]);
            $tratamiento = $stmt->fetch();

            if (!$tratamiento) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para consultar este plan de tratamiento o no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'data'    => $tratamiento
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // Listado filtrado por mascota o listado general del veterinario
        $idMascotaFiltro = isset($_GET['id_mascota']) && is_numeric($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : null;

        if ($idMascotaFiltro !== null) {
            $sql = "
                SELECT 
                    t.id_tratamiento,
                    t.id_ficha,
                    t.id_mascota,
                    t.id_profesional,
                    t.titulo,
                    t.descripcion,
                    t.fecha_inicio,
                    t.fecha_termino,
                    t.estado,
                    t.progreso_porcentaje,
                    t.fecha_registro,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                    u.telefono AS telefono_tutor,
                    fc.diagnostico AS diagnostico_ficha,
                    CONCAT(COALESCE(NULLIF(TRIM(p.nombre), ''), up.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), up.apellido)) AS veterinario_nombre
                FROM tratamientos t
                INNER JOIN mascotas m ON t.id_mascota = m.id_mascota
                INNER JOIN clientes c ON m.id_cliente = c.id_cliente
                INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
                INNER JOIN profesionales p ON t.id_profesional = p.id_profesional
                LEFT JOIN usuarios up ON p.id_usuario = up.id_usuario
                LEFT JOIN fichas_clinicas fc ON t.id_ficha = fc.id_ficha
                WHERE t.id_mascota = :id_mascota
                  AND t.id_profesional = :id_prof
                ORDER BY t.fecha_inicio DESC, t.id_tratamiento DESC
            ";
            $stmt = $db->prepare($sql);
            $stmt->execute([
                ':id_mascota' => $idMascotaFiltro,
                ':id_prof'    => $idProfesionalSesion
            ]);
        } else {
            // Listar exclusivamente los tratamientos creados por el profesional autenticado
            $sql = "
                SELECT 
                    t.id_tratamiento,
                    t.id_ficha,
                    t.id_mascota,
                    t.id_profesional,
                    t.titulo,
                    t.descripcion,
                    t.fecha_inicio,
                    t.fecha_termino,
                    t.estado,
                    t.progreso_porcentaje,
                    t.fecha_registro,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                    u.telefono AS telefono_tutor,
                    fc.diagnostico AS diagnostico_ficha,
                    CONCAT(COALESCE(NULLIF(TRIM(p.nombre), ''), up.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), up.apellido)) AS veterinario_nombre
                FROM tratamientos t
                INNER JOIN mascotas m ON t.id_mascota = m.id_mascota
                INNER JOIN clientes c ON m.id_cliente = c.id_cliente
                INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
                INNER JOIN profesionales p ON t.id_profesional = p.id_profesional
                LEFT JOIN usuarios up ON p.id_usuario = up.id_usuario
                LEFT JOIN fichas_clinicas fc ON t.id_ficha = fc.id_ficha
                WHERE t.id_profesional = :id_prof
                ORDER BY t.fecha_inicio DESC, t.id_tratamiento DESC
            ";
            $stmt = $db->prepare($sql);
            $stmt->execute([':id_prof' => $idProfesionalSesion]);
        }

        $tratamientos = $stmt->fetchAll();

        echo json_encode([
            'success' => true,
            'data'    => $tratamientos,
            'total'   => count($tratamientos)
        ], JSON_UNESCAPED_UNICODE);
        exit;

    } catch (PDOException $e) {
        error_log("[PetLand Tratamientos Error - GET]: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Error al consultar planes de tratamiento.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ── POST / PUT: Registrar o actualizar plan de tratamiento ─────────────────
if ($method === 'POST' || $method === 'PUT') {
    $rawInput = file_get_contents('php://input');
    $inputData = json_decode($rawInput, true);

    if (!is_array($inputData)) {
        $inputData = $_POST;
    }

    $accion = trim((string)($inputData['accion'] ?? 'crear'));

    // ── ACCIÓN: ACTUALIZAR ESTADO / EDICIÓN ────────────────────────────────
    if ($accion === 'actualizar' || $method === 'PUT' || (isset($inputData['id_tratamiento']) && !empty($inputData['id_tratamiento']) && $accion !== 'crear')) {
        $idTratamiento = isset($inputData['id_tratamiento']) ? (int)$inputData['id_tratamiento'] : 0;

        if ($idTratamiento <= 0) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'ID de tratamiento no válido para actualización.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        try {
            // Verificar existencia y autorización
            $stmtCheck = $db->prepare("
                SELECT id_tratamiento, id_mascota, id_profesional, fecha_inicio, estado, progreso_porcentaje 
                FROM tratamientos 
                WHERE id_tratamiento = :id
            ");
            $stmtCheck->execute([':id' => $idTratamiento]);
            $tratExistente = $stmtCheck->fetch();

            if (!$tratExistente) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'El tratamiento a actualizar no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ((int)$tratExistente['id_profesional'] !== $idProfesionalSesion) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para modificar este tratamiento.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $estadosValidos = ['En curso', 'Finalizado', 'Suspendido'];
            $nuevoEstado = isset($inputData['estado']) && in_array($inputData['estado'], $estadosValidos, true)
                ? $inputData['estado']
                : null;

            $progreso = isset($inputData['progreso_porcentaje']) ? max(0, min(100, (int)$inputData['progreso_porcentaje'])) : null;
            $fechaTermino = !empty($inputData['fecha_termino']) ? normalizarFechaISO($inputData['fecha_termino']) : null;
            $descripcion = isset($inputData['descripcion']) ? trim((string)$inputData['descripcion']) : null;
            $titulo = isset($inputData['titulo']) ? trim((string)$inputData['titulo']) : null;

            // Validación de longitud del título en actualización
            if ($titulo !== null && $titulo !== '') {
                if (mb_strlen($titulo, 'UTF-8') > 150) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El título del tratamiento no puede exceder los 150 caracteres.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Validación de coherencia de fechas en actualización
            if ($fechaTermino !== null) {
                $dTermino = DateTime::createFromFormat('Y-m-d', $fechaTermino);
                if (!$dTermino || $dTermino->format('Y-m-d') !== $fechaTermino) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'La fecha de término no tiene un formato válido (YYYY-MM-DD).'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fechaInicioRef = $tratExistente['fecha_inicio'] ?? null;
                if ($fechaInicioRef) {
                    $dInicioRef = DateTime::createFromFormat('Y-m-d', $fechaInicioRef);
                    if ($dInicioRef && $dTermino < $dInicioRef) {
                        http_response_code(400);
                        echo json_encode([
                            'success' => false,
                            'message' => 'La fecha de término no puede ser anterior a la fecha de inicio.'
                        ], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                }
            }

            // Coherencia entre estado y progreso en actualización
            if ($nuevoEstado === 'Finalizado') {
                $progreso = 100;
            } elseif ($progreso === 100 && ($nuevoEstado === null || $nuevoEstado === 'En curso')) {
                $nuevoEstado = 'Finalizado';
            }

            $fields = [];
            $params = [
                ':id'           => $idTratamiento,
                ':id_prof_sess' => $idProfesionalSesion
            ];

            if ($nuevoEstado !== null) {
                $fields[] = "estado = :estado";
                $params[':estado'] = $nuevoEstado;
            }
            if ($progreso !== null) {
                $fields[] = "progreso_porcentaje = :progreso";
                $params[':progreso'] = $progreso;
            }
            if ($fechaTermino !== null) {
                $fields[] = "fecha_termino = :fecha_termino";
                $params[':fecha_termino'] = $fechaTermino;
            }
            if ($descripcion !== null && $descripcion !== '') {
                $fields[] = "descripcion = :descripcion";
                $params[':descripcion'] = $descripcion;
            }
            if ($titulo !== null && $titulo !== '') {
                $fields[] = "titulo = :titulo";
                $params[':titulo'] = $titulo;
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'No se enviaron campos válidos para actualizar.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sqlUp = "UPDATE tratamientos SET " . implode(', ', $fields) . " WHERE id_tratamiento = :id AND id_profesional = :id_prof_sess";
            $stmtUp = $db->prepare($sqlUp);
            $stmtUp->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Plan de tratamiento actualizado correctamente.'
            ], JSON_UNESCAPED_UNICODE);
            exit;

        } catch (PDOException $e) {
            error_log("[PetLand Tratamientos Error - Update]: " . $e->getMessage());
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'message' => 'Error al actualizar el tratamiento.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    // ── ACCIÓN: CREAR TRATAMIENTO ─────────────────────────────────────────
    $idMascota = isset($inputData['id_mascota']) ? (int)$inputData['id_mascota'] : 0;
    $titulo = trim((string)($inputData['titulo'] ?? ''));
    $descripcion = trim((string)($inputData['descripcion'] ?? ''));
    $fechaInicio = !empty($inputData['fecha_inicio']) ? normalizarFechaISO($inputData['fecha_inicio']) : '';
    $fechaTermino = !empty($inputData['fecha_termino']) ? normalizarFechaISO($inputData['fecha_termino']) : null;
    $idFicha = !empty($inputData['id_ficha']) ? (int)$inputData['id_ficha'] : null;
    $estado = trim((string)($inputData['estado'] ?? 'En curso'));
    $progreso = isset($inputData['progreso_porcentaje']) ? max(0, min(100, (int)$inputData['progreso_porcentaje'])) : 0;

    // Validaciones obligatorias
    if ($idMascota <= 0) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Debe seleccionar un paciente válido.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (empty($titulo)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El título o nombre del tratamiento es obligatorio.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (mb_strlen($titulo, 'UTF-8') > 150) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El título del tratamiento no puede exceder los 150 caracteres.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (empty($descripcion)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'Las indicaciones y descripción del tratamiento son obligatorias.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (empty($fechaInicio)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'La fecha de inicio del tratamiento es obligatoria.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Validar formato fecha_inicio
    $dInicio = DateTime::createFromFormat('Y-m-d', $fechaInicio);
    if (!$dInicio || $dInicio->format('Y-m-d') !== $fechaInicio) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'La fecha de inicio no tiene un formato válido (YYYY-MM-DD).'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Validar formato fecha_termino si existe
    if ($fechaTermino !== null) {
        $dTermino = DateTime::createFromFormat('Y-m-d', $fechaTermino);
        if (!$dTermino || $dTermino->format('Y-m-d') !== $fechaTermino) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'La fecha de término no tiene un formato válido (YYYY-MM-DD).'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
        if ($dTermino < $dInicio) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'La fecha de término no puede ser anterior a la fecha de inicio.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    $estadosValidos = ['En curso', 'Finalizado', 'Suspendido'];
    if (!in_array($estado, $estadosValidos, true)) {
        $estado = 'En curso';
    }

    // Coherencia obligatoria entre estado y progreso
    if ($estado === 'Finalizado') {
        $progreso = 100;
    } elseif ($progreso >= 100 && $estado === 'En curso') {
        $estado = 'Finalizado';
        $progreso = 100;
    } else {
        $progreso = max(0, min(100, $progreso));
    }

    // Validar que la mascota esté autorizada para este profesional
    if (!verificarMascotaAutorizada($db, $idMascota, $idProfesionalSesion)) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'No tienes autorización para prescribir tratamientos a este paciente.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Validar id_ficha si se proveyó
    if ($idFicha !== null) {
        $stmtFicha = $db->prepare("
            SELECT id_ficha FROM fichas_clinicas 
            WHERE id_ficha = :id_ficha AND id_mascota = :id_mascota
        ");
        $stmtFicha->execute([
            ':id_ficha'   => $idFicha,
            ':id_mascota' => $idMascota
        ]);
        if (!$stmtFicha->fetchColumn()) {
            $idFicha = null; // Desvincular si no coincide la ficha con la mascota
        }
    }

    try {
        $db->beginTransaction();

        $stmtInsert = $db->prepare("
            INSERT INTO tratamientos (
                id_ficha,
                id_mascota,
                id_profesional,
                titulo,
                descripcion,
                fecha_inicio,
                fecha_termino,
                estado,
                progreso_porcentaje,
                fecha_registro
            ) VALUES (
                :id_ficha,
                :id_mascota,
                :id_profesional,
                :titulo,
                :descripcion,
                :fecha_inicio,
                :fecha_termino,
                :estado,
                :progreso_porcentaje,
                NOW()
            )
        ");

        $stmtInsert->execute([
            ':id_ficha'            => $idFicha,
            ':id_mascota'          => $idMascota,
            ':id_profesional'      => $idProfesionalSesion,
            ':titulo'              => $titulo,
            ':descripcion'         => $descripcion,
            ':fecha_inicio'        => $fechaInicio,
            ':fecha_termino'       => $fechaTermino,
            ':estado'              => $estado,
            ':progreso_porcentaje' => $progreso
        ]);

        $nuevoIdTratamiento = (int)$db->lastInsertId();
        $db->commit();

        http_response_code(201);
        echo json_encode([
            'success' => true,
            'message' => 'Plan de tratamiento registrado exitosamente.',
            'data'    => [
                'id_tratamiento' => $nuevoIdTratamiento,
                'id_mascota'     => $idMascota,
                'id_profesional' => $idProfesionalSesion,
                'titulo'         => $titulo,
                'estado'         => $estado,
                'fecha_inicio'   => $fechaInicio
            ]
        ], JSON_UNESCAPED_UNICODE);
        exit;

    } catch (PDOException $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        error_log("[PetLand Tratamientos Error - Insert]: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Error al guardar el tratamiento en la base de datos.'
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
