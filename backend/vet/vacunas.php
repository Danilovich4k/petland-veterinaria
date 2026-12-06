<?php
declare(strict_types=1);

/**
 * Pet Land — API Médica: Registro y Consulta de Vacunaciones y Desparasitaciones
 * Base de Datos Oficial: pet_land
 * Alcance estricto: id_profesional resuelto desde la sesión PHP activa (id_rol = 3)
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
require_once __DIR__ . '/helpers.php';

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
        SELECT id_profesional, especialidad, nro_colegiatura, estado 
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
    error_log("[PetLand Vacunas Error - Profesional]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error interno al verificar credenciales profesionales.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// ── GET: Consultar registros de vacunación / desparasitación ─────────────
if ($method === 'GET') {
    try {
        $idVacuna = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_vacuna']) ? (int)$_GET['id_vacuna'] : null);
        $idMascota = isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : null;

        // Caso A: Detalle individual de vacunación
        if ($idVacuna !== null && $idVacuna > 0) {
            $sql = "
                SELECT 
                    v.id_vacuna,
                    v.id_mascota,
                    v.id_profesional,
                    COALESCE(v.id_cita, NULL) AS id_cita,
                    COALESCE(v.tipo, 'Vacunación') AS tipo,
                    v.nombre_vacuna,
                    v.lote,
                    v.fecha_aplicacion,
                    DATE_FORMAT(v.fecha_aplicacion, '%d/%m/%Y') AS fecha_aplicacion_fmt,
                    v.fecha_proxima_dosis,
                    DATE_FORMAT(v.fecha_proxima_dosis, '%d/%m/%Y') AS fecha_proxima_dosis_fmt,
                    v.observaciones,
                    v.fecha_registro,
                    m.nombre AS nombre_mascota,
                    m.especie,
                    m.raza,
                    m.sexo,
                    m.peso_kg,
                    CONCAT(u_tut.nombre, ' ', u_tut.apellido) AS tutor_completo,
                    u_tut.email AS email_tutor,
                    u_tut.telefono AS telefono_tutor,
                    u_tut.rut AS rut_tutor,
                    COALESCE(CONCAT(u_vet.nombre, ' ', u_vet.apellido), 'Dr. Veterinario') AS profesional_nombre,
                    p.especialidad AS profesional_especialidad,
                    p.nro_colegiatura AS profesional_colegiatura
                FROM vacunas v
                INNER JOIN mascotas m ON v.id_mascota = m.id_mascota
                INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
                INNER JOIN usuarios u_tut ON cl.id_usuario = u_tut.id_usuario
                LEFT JOIN profesionales p ON v.id_profesional = p.id_profesional
                LEFT JOIN usuarios u_vet ON p.id_usuario = u_vet.id_usuario
                WHERE v.id_vacuna = :id_vacuna
                LIMIT 1
            ";
            $stmt = $db->prepare($sql);
            $stmt->execute([':id_vacuna' => $idVacuna]);
            $registro = $stmt->fetch();

            if (!$registro) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'El registro de vacunación solicitado no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // FASE 1: Validar autorización sobre el registro individual (Aislamiento profesional e IDOR)
            $esAutorizado = ((int)$registro['id_profesional'] === $idProfesionalSesion) 
                || verificarMascotaAutorizada($db, (int)$registro['id_mascota'], $idProfesionalSesion);

            if (!$esAutorizado) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización médica para consultar este registro de vacunación.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'data'    => $registro
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // Caso B: Listado de vacunas (Filtrado por mascota autorizada o listado exclusivo del profesional)
        $params = [];

        if (isset($_GET['id_mascota'])) {
            $idMascotaRaw = $_GET['id_mascota'];
            if (!is_numeric($idMascotaRaw) || (int)$idMascotaRaw <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El parámetro id_mascota debe ser un número entero positivo válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $idMascota = (int)$idMascotaRaw;

            // FASE 1: Validar autorización médica de la mascota para el profesional autenticado
            if (!verificarMascotaAutorizada($db, $idMascota, $idProfesionalSesion)) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para consultar las vacunas de este paciente o no está asignado a tu perfil médico.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $whereSql = "v.id_mascota = :id_mascota";
            $params[':id_mascota'] = $idMascota;
        } else {
            // FASE 1: Sin id_mascota, listar EXCLUSIVAMENTE las vacunas administradas por el profesional autenticado
            // Elimina por completo la exposición global de pacientes ajenos (WHERE 1=1)
            $whereSql = "v.id_profesional = :id_prof";
            $params[':id_prof'] = $idProfesionalSesion;
        }

        $sqlList = "
            SELECT 
                v.id_vacuna,
                v.id_mascota,
                v.id_profesional,
                COALESCE(v.id_cita, NULL) AS id_cita,
                COALESCE(v.tipo, 'Vacunación') AS tipo,
                v.nombre_vacuna,
                v.lote,
                v.fecha_aplicacion,
                DATE_FORMAT(v.fecha_aplicacion, '%d/%m/%Y') AS fecha_aplicacion_fmt,
                v.fecha_proxima_dosis,
                DATE_FORMAT(v.fecha_proxima_dosis, '%d/%m/%Y') AS fecha_proxima_dosis_fmt,
                v.observaciones,
                v.fecha_registro,
                m.nombre AS nombre_mascota,
                m.especie,
                m.raza,
                m.sexo,
                m.peso_kg,
                CONCAT(u_tut.nombre, ' ', u_tut.apellido) AS tutor_completo,
                u_tut.email AS email_tutor,
                u_tut.telefono AS telefono_tutor,
                COALESCE(CONCAT(u_vet.nombre, ' ', u_vet.apellido), 'Dr. Veterinario') AS profesional_nombre
            FROM vacunas v
            INNER JOIN mascotas m ON v.id_mascota = m.id_mascota
            INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
            INNER JOIN usuarios u_tut ON cl.id_usuario = u_tut.id_usuario
            LEFT JOIN profesionales p ON v.id_profesional = p.id_profesional
            LEFT JOIN usuarios u_vet ON p.id_usuario = u_vet.id_usuario
            WHERE {$whereSql}
            ORDER BY v.fecha_aplicacion DESC, v.id_vacuna DESC
        ";

        $stmtList = $db->prepare($sqlList);
        $stmtList->execute($params);
        $vacunas = $stmtList->fetchAll();

        echo json_encode([
            'success' => true,
            'total'   => count($vacunas),
            'data'    => $vacunas
        ], JSON_UNESCAPED_UNICODE);
        exit;
    } catch (PDOException $e) {
        error_log("[PetLand Vacunas Error - GET]: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Error interno al consultar el registro de vacunaciones.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ── POST: Crear nuevo registro de vacunación / desparasitación ───────────
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $body = json_decode($raw, true);

    if (!is_array($body) || empty($body)) {
        $body = $_POST;
    }

    // 1. Extraer y sanitizar campos
    $idMascota        = isset($body['id_mascota']) ? (int)$body['id_mascota'] : 0;
    $tipo             = isset($body['tipo']) ? trim((string)$body['tipo']) : 'Vacunación';
    $nombreVacuna     = isset($body['nombre_vacuna']) ? trim((string)$body['nombre_vacuna']) : '';
    $lote             = isset($body['lote']) && trim((string)$body['lote']) !== '' ? trim((string)$body['lote']) : null;
    $fechaAplicacion  = isset($body['fecha_aplicacion']) ? trim((string)$body['fecha_aplicacion']) : '';
    $fechaProxima     = isset($body['fecha_proxima_dosis']) && trim((string)$body['fecha_proxima_dosis']) !== '' ? trim((string)$body['fecha_proxima_dosis']) : null;
    $observaciones    = isset($body['observaciones']) && trim((string)$body['observaciones']) !== '' ? trim((string)$body['observaciones']) : null;
    $idCita           = isset($body['id_cita']) && (int)$body['id_cita'] > 0 ? (int)$body['id_cita'] : null;

    // 2. Validaciones obligatorias
    $errores = [];

    if ($idMascota <= 0) {
        $errores[] = 'Debe seleccionar una mascota / paciente válido.';
    }

    if (!in_array($tipo, ['Vacunación', 'Desparasitación'], true)) {
        $errores[] = 'El tipo de registro debe ser "Vacunación" o "Desparasitación".';
    }

    if ($nombreVacuna === '') {
        $errores[] = 'Debe indicar el nombre de la vacuna o producto aplicado.';
    } elseif (mb_strlen($nombreVacuna) > 120) {
        $errores[] = 'El nombre del producto no debe superar los 120 caracteres.';
    }

    if ($lote !== null && mb_strlen($lote) > 60) {
        $errores[] = 'El número de lote no debe superar los 60 caracteres.';
    }

    if ($observaciones !== null && mb_strlen($observaciones, 'UTF-8') > 255) {
        $errores[] = 'Las observaciones no deben superar los 255 caracteres.';
    }

    // Validar fecha de aplicación
    $d = null;
    if ($fechaAplicacion === '') {
        $errores[] = 'La fecha de aplicación es obligatoria.';
    } else {
        $d = DateTime::createFromFormat('Y-m-d', $fechaAplicacion);
        if (!$d || $d->format('Y-m-d') !== $fechaAplicacion) {
            $errores[] = 'La fecha de aplicación no tiene un formato válido (AAAA-MM-DD).';
            $d = null;
        } else {
            $year = (int)$d->format('Y');
            if ($year < 2000 || $year > 2050) {
                $errores[] = 'La fecha de aplicación está fuera del rango permitido.';
                $d = null;
            } else {
                // Validación contra fecha actual en zona horaria America/Santiago
                $tzSantiago = new DateTimeZone('America/Santiago');
                $hoySantiago = new DateTime('today', $tzSantiago);
                $fechaAppSantiago = DateTime::createFromFormat('Y-m-d', $fechaAplicacion, $tzSantiago);
                if ($fechaAppSantiago) {
                    $fechaAppSantiago->setTime(0, 0, 0);
                    if ($fechaAppSantiago > $hoySantiago) {
                        $errores[] = 'La fecha de aplicación no puede ser posterior a la fecha actual.';
                        $d = null;
                    }
                }
            }
        }
    }

    // Validar fecha de próximo refuerzo si fue provista
    $dp = null;
    if ($fechaProxima !== null) {
        $dp = DateTime::createFromFormat('Y-m-d', $fechaProxima);
        if (!$dp || $dp->format('Y-m-d') !== $fechaProxima) {
            $errores[] = 'La fecha de próximo refuerzo no tiene un formato válido (AAAA-MM-DD).';
            $dp = null;
        } else {
            $yearP = (int)$dp->format('Y');
            if ($yearP < 2000 || $yearP > 2050) {
                $errores[] = 'La fecha de próximo refuerzo está fuera del rango permitido.';
                $dp = null;
            }
        }
    }

    // Validar que la fecha de próximo refuerzo sea estrictamente posterior a la aplicación
    if ($d instanceof DateTime && $dp instanceof DateTime) {
        if ($dp <= $d) {
            $errores[] = 'La fecha de próximo refuerzo debe ser posterior a la fecha de aplicación.';
        }
    }

    if (!empty($errores)) {
        http_response_code(422);
        echo json_encode([
            'success' => false,
            'message' => implode(' ', $errores),
            'errors'  => $errores
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    try {
        // 3. Validar existencia de la mascota
        $stmtCheckPet = $db->prepare("SELECT id_mascota, nombre FROM mascotas WHERE id_mascota = :id_mascota LIMIT 1");
        $stmtCheckPet->execute([':id_mascota' => $idMascota]);
        $petExists = $stmtCheckPet->fetch();

        if (!$petExists) {
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'La mascota seleccionada no existe en el sistema.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // 3.1. Validar autorización médica de la mascota para el profesional en sesión
        if (!verificarMascotaAutorizada($db, $idMascota, $idProfesionalSesion)) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'message' => 'No tienes autorización para registrar inmunizaciones a este paciente.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // 3.2. Validar pertenencia de la cita si fue especificada
        if ($idCita !== null && $idCita > 0) {
            $stmtCita = $db->prepare("SELECT id_cita FROM citas WHERE id_cita = :id_cita AND id_profesional = :id_prof AND id_mascota = :id_mascota LIMIT 1");
            $stmtCita->execute([
                ':id_cita'    => $idCita,
                ':id_prof'    => $idProfesionalSesion,
                ':id_mascota' => $idMascota
            ]);
            if (!$stmtCita->fetchColumn()) {
                $idCita = null;
            }
        }

        // 4. Inserción con PDO Prepared Statement
        $sqlInsert = "
            INSERT INTO vacunas (
                id_mascota,
                id_profesional,
                id_cita,
                tipo,
                nombre_vacuna,
                lote,
                fecha_aplicacion,
                fecha_proxima_dosis,
                observaciones,
                fecha_registro
            ) VALUES (
                :id_mascota,
                :id_profesional,
                :id_cita,
                :tipo,
                :nombre_vacuna,
                :lote,
                :fecha_aplicacion,
                :fecha_proxima_dosis,
                :observaciones,
                NOW()
            )
        ";

        $stmtInsert = $db->prepare($sqlInsert);
        $stmtInsert->execute([
            ':id_mascota'             => $idMascota,
            ':id_profesional'         => $idProfesionalSesion,
            ':id_cita'                => $idCita,
            ':tipo'                   => $tipo,
            ':nombre_vacuna'          => $nombreVacuna,
            ':lote'                   => $lote,
            ':fecha_aplicacion'       => $fechaAplicacion,
            ':fecha_proxima_dosis'    => $fechaProxima,
            ':observaciones'          => $observaciones
        ]);

        $nuevoId = (int)$db->lastInsertId();

        http_response_code(201);
        echo json_encode([
            'success' => true,
            'message' => 'Registro de ' . strtolower($tipo) . ' guardado exitosamente.',
            'data'    => [
                'id_vacuna'           => $nuevoId,
                'id_mascota'          => $idMascota,
                'nombre_mascota'      => $petExists['nombre'],
                'tipo'                => $tipo,
                'nombre_vacuna'       => $nombreVacuna,
                'lote'                => $lote,
                'fecha_aplicacion'    => $fechaAplicacion,
                'fecha_proxima_dosis' => $fechaProxima
            ]
        ], JSON_UNESCAPED_UNICODE);
        exit;
    } catch (PDOException $e) {
        error_log("[PetLand Vacunas Error - INSERT]: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Error interno al persistir el registro de vacunación en la base de datos.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// Cualquier otro método HTTP
http_response_code(405);
echo json_encode([
    'success' => false,
    'message' => 'Método HTTP no permitido. Use GET o POST.'
], JSON_UNESCAPED_UNICODE);
