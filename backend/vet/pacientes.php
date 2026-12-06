<?php
declare(strict_types=1);

/**
 * Pet Land — API Médica: Directorio de Pacientes del Veterinario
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
        SELECT id_profesional, especialidad, nro_colegiatura, estado 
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

    if ($method !== 'GET') {
        http_response_code(405);
        echo json_encode([
            'success' => false,
            'message' => 'Método no permitido. Solo se admite GET.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    /**
     * Helper para calcular edad humana/médica a partir de fecha_nacimiento
     */
    $calcularEdad = function (?string $fechaNac): string {
        if (!$fechaNac) return 'No registrada';
        try {
            $nac = new DateTime($fechaNac);
            $hoy = new DateTime('today');
            $diff = $nac->diff($hoy);
            if ($diff->y > 0) {
                if ($diff->y === 1) {
                    return $diff->m > 0 ? "1 año {$diff->m} m." : "1 año";
                }
                return $diff->m > 0 ? "{$diff->y} años {$diff->m} m." : "{$diff->y} años";
            }
            if ($diff->m > 0) {
                return $diff->m === 1 ? "1 mes" : "{$diff->m} meses";
            }
            return $diff->d === 1 ? "1 día" : "{$diff->d} días";
        } catch (Throwable $e) {
            return '—';
        }
    };

    $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : null);

    // ── Caso A: Consulta individual de Paciente ─────────────────────────────
    if ($idMascota !== null && $idMascota > 0) {
        $sqlIndividual = "
            SELECT 
                m.id_mascota,
                m.id_cliente,
                m.nombre,
                m.especie,
                m.raza,
                m.sexo,
                m.fecha_nacimiento,
                m.peso_kg,
                m.color,
                m.microchip,
                m.alergias_notas,
                m.alergias_notas AS observaciones,
                m.foto_url,
                m.estado AS estado_mascota,
                m.fecha_creacion AS fecha_registro_mascota,
                cl.id_usuario AS tutor_id_usuario,
                cl.direccion AS direccion_tutor,
                cl.comuna AS comuna_tutor,
                cl.notas AS notas_cliente,
                u.nombre AS nombre_tutor,
                u.apellido AS apellido_tutor,
                CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                u.telefono AS telefono_tutor,
                u.email AS email_tutor,
                u.rut AS rut_tutor,
                (
                    SELECT COUNT(*) 
                    FROM citas c2 
                    WHERE c2.id_mascota = m.id_mascota 
                      AND c2.id_profesional = :id_prof_citas
                ) AS total_citas_medico,
                (
                    SELECT COUNT(*) 
                    FROM fichas_clinicas fc2 
                    WHERE fc2.id_mascota = m.id_mascota 
                      AND fc2.id_profesional = :id_prof_fichas
                ) AS total_fichas_medico,
                (
                    SELECT MAX(fc3.fecha_atencion) 
                    FROM fichas_clinicas fc3 
                    WHERE fc3.id_mascota = m.id_mascota
                ) AS ultima_atencion
            FROM mascotas m
            INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
            INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
            WHERE m.id_mascota = :id_mascota
              AND (
                  EXISTS (
                      SELECT 1 FROM citas c 
                      WHERE c.id_mascota = m.id_mascota AND c.id_profesional = :id_prof1
                        AND c.estado IN ('Pendiente', 'Confirmada', 'En atención', 'Completada')
                  )
                  OR EXISTS (
                      SELECT 1 FROM vacunas v 
                      WHERE v.id_mascota = m.id_mascota AND v.id_profesional = :id_prof_vac
                  )
                  OR EXISTS (
                      SELECT 1 FROM fichas_clinicas fc 
                      WHERE fc.id_mascota = m.id_mascota AND fc.id_profesional = :id_prof2
                  )
                  OR EXISTS (
                      SELECT 1 FROM tratamientos t 
                      WHERE t.id_mascota = m.id_mascota AND t.id_profesional = :id_prof3
                  )
                  OR EXISTS (
                      SELECT 1 FROM recetas r 
                      WHERE r.id_mascota = m.id_mascota AND r.id_profesional = :id_prof4
                  )
              )
            LIMIT 1
        ";

        $stmt = $db->prepare($sqlIndividual);
        $stmt->execute([
            ':id_mascota'      => $idMascota,
            ':id_prof_citas'   => $idProfesional,
            ':id_prof_fichas'  => $idProfesional,
            ':id_prof1'        => $idProfesional,
            ':id_prof_vac'     => $idProfesional,
            ':id_prof2'        => $idProfesional,
            ':id_prof3'        => $idProfesional,
            ':id_prof4'        => $idProfesional
        ]);
        $paciente = $stmt->fetch();

        if (!$paciente) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'message' => 'Paciente no encontrado o no está asignado a tu perfil médico.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $paciente['edad_calculada'] = $calcularEdad($paciente['fecha_nacimiento']);
        $paciente['observaciones']  = $paciente['alergias_notas'] ?? null;

        echo json_encode([
            'success' => true,
            'message' => 'Detalle del paciente obtenido correctamente.',
            'data'    => $paciente
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // ── Caso B: Directorio de Pacientes Asignados ───────────────────────────
    $search  = isset($_GET['search']) ? trim((string)$_GET['search']) : (isset($_GET['q']) ? trim((string)$_GET['q']) : '');
    $especie = isset($_GET['especie']) ? trim((string)$_GET['especie']) : '';
    $raza    = isset($_GET['raza']) ? trim((string)$_GET['raza']) : '';
    $tutor   = isset($_GET['tutor']) ? trim((string)$_GET['tutor']) : '';

    $sqlLista = "
        SELECT 
            m.id_mascota,
            m.id_cliente,
            m.nombre,
            m.especie,
            m.raza,
            m.sexo,
            m.fecha_nacimiento,
            m.peso_kg,
            m.color,
            m.microchip,
            m.alergias_notas,
            m.alergias_notas AS observaciones,
            m.foto_url,
            m.estado AS estado_mascota,
            m.fecha_creacion AS fecha_registro_mascota,
            cl.direccion AS direccion_tutor,
            cl.comuna AS comuna_tutor,
            u.nombre AS nombre_tutor,
            u.apellido AS apellido_tutor,
            CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
            u.telefono AS telefono_tutor,
            u.email AS email_tutor,
            u.rut AS rut_tutor,
            (
                SELECT COUNT(*) 
                FROM citas c2 
                WHERE c2.id_mascota = m.id_mascota 
                  AND c2.id_profesional = :id_prof_citas
            ) AS total_citas_medico,
            (
                SELECT COUNT(*) 
                FROM fichas_clinicas fc2 
                WHERE fc2.id_mascota = m.id_mascota 
                  AND fc2.id_profesional = :id_prof_fichas
            ) AS total_fichas_medico,
            (
                SELECT MAX(fc3.fecha_atencion) 
                FROM fichas_clinicas fc3 
                WHERE fc3.id_mascota = m.id_mascota
            ) AS ultima_atencion
        FROM mascotas m
        INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        WHERE (
            EXISTS (
                SELECT 1 FROM citas c 
                WHERE c.id_mascota = m.id_mascota AND c.id_profesional = :id_prof1
                  AND c.estado IN ('Pendiente', 'Confirmada', 'En atención', 'Completada')
            )
            OR EXISTS (
                SELECT 1 FROM vacunas v 
                WHERE v.id_mascota = m.id_mascota AND v.id_profesional = :id_prof_vac
            )
            OR EXISTS (
                SELECT 1 FROM fichas_clinicas fc 
                WHERE fc.id_mascota = m.id_mascota AND fc.id_profesional = :id_prof2
            )
            OR EXISTS (
                SELECT 1 FROM tratamientos t 
                WHERE t.id_mascota = m.id_mascota AND t.id_profesional = :id_prof3
            )
            OR EXISTS (
                SELECT 1 FROM recetas r 
                WHERE r.id_mascota = m.id_mascota AND r.id_profesional = :id_prof4
            )
        )
    ";

    $params = [
        ':id_prof_citas'  => $idProfesional,
        ':id_prof_fichas' => $idProfesional,
        ':id_prof1'       => $idProfesional,
        ':id_prof_vac'    => $idProfesional,
        ':id_prof2'       => $idProfesional,
        ':id_prof3'       => $idProfesional,
        ':id_prof4'       => $idProfesional
    ];

    if (!empty($especie) && $especie !== 'all') {
        $sqlLista .= " AND m.especie = :especie";
        $params[':especie'] = $especie;
    }

    if (!empty($raza)) {
        $sqlLista .= " AND m.raza LIKE :raza";
        $params[':raza'] = "%{$raza}%";
    }

    if (!empty($tutor)) {
        $sqlLista .= " AND (u.nombre LIKE :tutor1 OR u.apellido LIKE :tutor2 OR CONCAT(u.nombre, ' ', u.apellido) LIKE :tutor3)";
        $params[':tutor1'] = "%{$tutor}%";
        $params[':tutor2'] = "%{$tutor}%";
        $params[':tutor3'] = "%{$tutor}%";
    }

    if (!empty($search)) {
        $sqlLista .= " AND (
            m.nombre LIKE :s1 
            OR m.especie LIKE :s2 
            OR m.raza LIKE :s3 
            OR u.nombre LIKE :s4 
            OR u.apellido LIKE :s5 
            OR CONCAT(u.nombre, ' ', u.apellido) LIKE :s6
            OR m.microchip LIKE :s7
        )";
        $params[':s1'] = "%{$search}%";
        $params[':s2'] = "%{$search}%";
        $params[':s3'] = "%{$search}%";
        $params[':s4'] = "%{$search}%";
        $params[':s5'] = "%{$search}%";
        $params[':s6'] = "%{$search}%";
        $params[':s7'] = "%{$search}%";
    }

    $sqlLista .= " ORDER BY m.nombre ASC";

    $stmt = $db->prepare($sqlLista);
    $stmt->execute($params);
    $pacientes = $stmt->fetchAll();

    foreach ($pacientes as &$p) {
        $p['edad_calculada'] = $calcularEdad($p['fecha_nacimiento']);
        $p['observaciones']  = $p['alergias_notas'] ?? null;
    }
    unset($p);

    echo json_encode([
        'success' => true,
        'message' => 'Pacientes asignados obtenidos correctamente.',
        'total'   => count($pacientes),
        'data'    => $pacientes
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Vet Error - Pacientes] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error al procesar la consulta de pacientes.',
        'error'   => 'Error interno del servidor'
    ], JSON_UNESCAPED_UNICODE);
}
