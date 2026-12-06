<?php
declare(strict_types=1);

/**
 * Pet Land — API Médica: Fichas Clínicas e Historial Médico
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

    /**
     * Helper para verificar si un profesional tiene relación médica con una mascota
     */
    $validarRelacionMascota = function (PDO $db, int $idMascota, int $idProf): bool {
        $stmt = $db->prepare("
            SELECT 1 FROM mascotas m
            WHERE m.id_mascota = :id_mascota
              AND (
                  EXISTS (SELECT 1 FROM citas c WHERE c.id_mascota = m.id_mascota AND c.id_profesional = :id_prof1)
                  OR EXISTS (SELECT 1 FROM fichas_clinicas fc WHERE fc.id_mascota = m.id_mascota AND fc.id_profesional = :id_prof2)
              )
            LIMIT 1
        ");
        $stmt->execute([
            ':id_mascota' => $idMascota,
            ':id_prof1'   => $idProf,
            ':id_prof2'   => $idProf
        ]);
        return (bool)$stmt->fetchColumn();
    };

    /**
     * Helper para calcular edad médica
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

    switch ($method) {
        // ── 1. GET: Consultar Ficha e Historial Clínico de Mascota ──────────
        case 'GET':
            $idMascota = isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);
            $idFicha   = isset($_GET['id_ficha']) ? (int)$_GET['id_ficha'] : 0;

            // Si se solicita una ficha clínica específica por id_ficha
            if ($idFicha > 0 && $idMascota === 0) {
                $stmtFicha = $db->prepare("
                    SELECT fc.*, m.id_mascota
                    FROM fichas_clinicas fc
                    INNER JOIN mascotas m ON fc.id_mascota = m.id_mascota
                    WHERE fc.id_ficha = :id_ficha AND fc.id_profesional = :id_prof
                    LIMIT 1
                ");
                $stmtFicha->execute([
                    ':id_ficha' => $idFicha,
                    ':id_prof'  => $idProfesional
                ]);
                $fRow = $stmtFicha->fetch();
                if (!$fRow) {
                    http_response_code(403);
                    echo json_encode([
                        'success' => false,
                        'message' => 'No tienes autorización para consultar esta ficha clínica o pertenece a otro profesional médico.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $idMascota = (int)$fRow['id_mascota'];
            }

            if ($idMascota <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Parámetro id_mascota es obligatorio.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validación estricta de relación / aislamiento en backend
            if (!$validarRelacionMascota($db, $idMascota, $idProfesional)) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para consultar la ficha clínica de este paciente o no está asignado a tu perfil médico.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Obtener información del paciente y su tutor
            $stmtMascota = $db->prepare("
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
                    m.foto_url,
                    m.alergias_notas,
                    m.alergias_notas AS observaciones,
                    m.estado AS estado_mascota,
                    m.fecha_creacion AS fecha_registro_mascota,
                    cl.direccion AS direccion_tutor,
                    cl.comuna AS comuna_tutor,
                    u.nombre AS nombre_tutor,
                    u.apellido AS apellido_tutor,
                    CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
                    u.telefono AS telefono_tutor,
                    u.email AS email_tutor,
                    u.rut AS rut_tutor
                FROM mascotas m
                INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                WHERE m.id_mascota = :id_mascota
                LIMIT 1
            ");
            $stmtMascota->execute([':id_mascota' => $idMascota]);
            $paciente = $stmtMascota->fetch();

            if (!$paciente) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Paciente no encontrado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $paciente['edad_calculada'] = $calcularEdad($paciente['fecha_nacimiento']);
            $paciente['observaciones']  = $paciente['alergias_notas'] ?? null;

            // Obtener historial de fichas clínicas del profesional para esta mascota (orden descendente)
            $stmtHistorial = $db->prepare("
                SELECT 
                    fc.id_ficha,
                    fc.id_cita,
                    fc.id_mascota,
                    fc.id_profesional,
                    fc.fecha_atencion,
                    fc.motivo_consulta,
                    fc.temperatura,
                    fc.peso_actual,
                    fc.frecuencia_cardiaca,
                    fc.anamnesis,
                    fc.diagnostico,
                    fc.tratamiento,
                    fc.observaciones,
                    CONCAT(up.nombre, ' ', up.apellido) AS nombre_profesional,
                    p.especialidad AS especialidad_profesional,
                    c.fecha_cita,
                    c.hora_cita,
                    s.nombre_servicio
                FROM fichas_clinicas fc
                INNER JOIN profesionales p ON fc.id_profesional = p.id_profesional
                INNER JOIN usuarios up ON p.id_usuario = up.id_usuario
                LEFT JOIN citas c ON fc.id_cita = c.id_cita
                LEFT JOIN servicios s ON c.id_servicio = s.id_servicio
                WHERE fc.id_mascota = :id_mascota
                  AND fc.id_profesional = :id_prof
                ORDER BY fc.fecha_atencion DESC, fc.id_ficha DESC
            ");
            $stmtHistorial->execute([
                ':id_mascota' => $idMascota,
                ':id_prof'    => $idProfesional
            ]);
            $historial = $stmtHistorial->fetchAll();

            echo json_encode([
                'success' => true,
                'message' => 'Ficha e historial clínico obtenidos correctamente.',
                'data'    => [
                    'paciente'  => $paciente,
                    'total'     => count($historial),
                    'historial' => $historial
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. POST: Registrar Nueva Atención Clínica ────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);

            // Fallback a $_POST si no vino en JSON
            if (!$data && !empty($_POST)) {
                $data = $_POST;
            }
            $data = $data ?? [];

            $idMascota       = isset($data['id_mascota']) ? (int)$data['id_mascota'] : 0;
            $idCita          = !empty($data['id_cita']) ? (int)$data['id_cita'] : null;
            $motivoConsulta  = trim((string)($data['motivo_consulta'] ?? $data['motivo'] ?? ''));
            $diagnostico     = trim((string)($data['diagnostico'] ?? ''));
            $tratamiento     = trim((string)($data['tratamiento'] ?? $data['indicaciones'] ?? ''));
            $anamnesis       = isset($data['anamnesis']) && trim((string)$data['anamnesis']) !== '' ? trim((string)$data['anamnesis']) : null;
            $observaciones   = isset($data['observaciones']) && trim((string)$data['observaciones']) !== '' ? trim((string)$data['observaciones']) : null;
            
            // Signos vitales validados
            $temperatura = null;
            if (isset($data['temperatura']) && $data['temperatura'] !== '' && $data['temperatura'] !== null) {
                $tempVal = (float)$data['temperatura'];
                if ($tempVal <= 0 || $tempVal > 50) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Temperatura clínica inválida (debe estar en un rango válido).'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $temperatura = $tempVal;
            }

            $pesoActual = null;
            if (isset($data['peso_actual']) && $data['peso_actual'] !== '' && $data['peso_actual'] !== null) {
                $pesoVal = (float)$data['peso_actual'];
                if ($pesoVal < 0) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El peso del paciente no puede ser negativo.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $pesoActual = $pesoVal;
            } elseif (isset($data['peso_kg']) && $data['peso_kg'] !== '' && $data['peso_kg'] !== null) {
                $pesoVal = (float)$data['peso_kg'];
                if ($pesoVal >= 0) $pesoActual = $pesoVal;
            }

            $frecuenciaCardiaca = null;
            if (isset($data['frecuencia_cardiaca']) && $data['frecuencia_cardiaca'] !== '' && $data['frecuencia_cardiaca'] !== null) {
                $fcVal = (int)$data['frecuencia_cardiaca'];
                if ($fcVal < 0) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'La frecuencia cardíaca no puede ser negativa.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $frecuenciaCardiaca = $fcVal;
            }

            // Validaciones obligatorias de negocio clínico
            if ($idMascota <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Debe seleccionar un paciente válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($motivoConsulta)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El motivo de consulta es obligatorio.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($diagnostico)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El diagnóstico clínico es obligatorio.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Tratamiento en BD no es nulo, proveer string vacío o indicaciones por defecto
            if (empty($tratamiento)) {
                $tratamiento = 'Sin prescripción farmacológica adicional';
            }

            // Verificar si el profesional está autorizado para este paciente
            if (!$validarRelacionMascota($db, $idMascota, $idProfesional)) {
                // Verificar si existe la mascota
                $stmtCheckMascota = $db->prepare("SELECT id_mascota FROM mascotas WHERE id_mascota = :id_mascota LIMIT 1");
                $stmtCheckMascota->execute([':id_mascota' => $idMascota]);
                if (!$stmtCheckMascota->fetch()) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El paciente especificado no existe.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización médica sobre este paciente.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Si viene asociada a una cita, validar pertenencia y control anti-duplicidad
            if ($idCita !== null && $idCita > 0) {
                $stmtCita = $db->prepare("
                    SELECT id_cita, id_mascota, id_profesional, estado 
                    FROM citas 
                    WHERE id_cita = :id_cita AND id_profesional = :id_prof
                    LIMIT 1
                ");
                $stmtCita->execute([
                    ':id_cita' => $idCita,
                    ':id_prof' => $idProfesional
                ]);
                $citaRow = $stmtCita->fetch();

                if (!$citaRow) {
                    http_response_code(403);
                    echo json_encode([
                        'success' => false,
                        'message' => 'La cita especificada no existe o no está asignada a tu agenda médica.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Control estricto anti-duplicidad para la misma cita
                $stmtCheckFichaCita = $db->prepare("
                    SELECT id_ficha FROM fichas_clinicas WHERE id_cita = :id_cita LIMIT 1
                ");
                $stmtCheckFichaCita->execute([':id_cita' => $idCita]);
                $fichaExistente = $stmtCheckFichaCita->fetch();

                if ($fichaExistente) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Ya existe una ficha clínica registrada para esta cita médica (Ficha #' . $fichaExistente['id_ficha'] . '). No se permite duplicidad.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Iniciar transacción de base de datos
            $db->beginTransaction();

            try {
                // Inserción en fichas_clinicas utilizando id_profesional de la sesión activa
                $stmtInsert = $db->prepare("
                    INSERT INTO fichas_clinicas (
                        id_cita,
                        id_mascota,
                        id_profesional,
                        fecha_atencion,
                        motivo_consulta,
                        temperatura,
                        peso_actual,
                        frecuencia_cardiaca,
                        anamnesis,
                        diagnostico,
                        tratamiento,
                        observaciones
                    ) VALUES (
                        :id_cita,
                        :id_mascota,
                        :id_profesional,
                        NOW(),
                        :motivo_consulta,
                        :temperatura,
                        :peso_actual,
                        :frecuencia_cardiaca,
                        :anamnesis,
                        :diagnostico,
                        :tratamiento,
                        :observaciones
                    )
                ");

                $stmtInsert->execute([
                    ':id_cita'             => $idCita,
                    ':id_mascota'          => $idMascota,
                    ':id_profesional'      => $idProfesional,
                    ':motivo_consulta'     => $motivoConsulta,
                    ':temperatura'         => $temperatura,
                    ':peso_actual'         => $pesoActual,
                    ':frecuencia_cardiaca' => $frecuenciaCardiaca,
                    ':anamnesis'           => $anamnesis,
                    ':diagnostico'         => $diagnostico,
                    ':tratamiento'         => $tratamiento,
                    ':observaciones'       => $observaciones
                ]);

                $idNuevaFicha = (int)$db->lastInsertId();
                $pagoInfo = null;

                // Si proviene de una cita, actualizar su estado a 'Completada' y generar pago pendiente (AUD-15)
                if ($idCita !== null && $idCita > 0) {
                    $stmtUpdateCita = $db->prepare("
                        UPDATE citas 
                        SET estado = 'Completada'
                        WHERE id_cita = :id_cita AND id_profesional = :id_prof
                    ");
                    $stmtUpdateCita->execute([
                        ':id_cita' => $idCita,
                        ':id_prof' => $idProfesional
                    ]);

                    // AUD-15: Creación automática y atómica del cobro pendiente
                    $resPago = generarPagoPendienteParaCita($db, $idCita, (int)($_SESSION['usuario_id'] ?? 0));
                    if ($resPago['success']) {
                        $pagoInfo = [
                            'id_pago'        => $resPago['id_pago'] ?? null,
                            'estado'         => $resPago['estado'] ?? 'Pendiente',
                            'already_exists' => $resPago['already_exists'] ?? false,
                            'monto'          => $resPago['monto'] ?? null
                        ];
                    } else {
                        error_log('[PetLand AUD-15 Fichas] Cita ' . $idCita . ': ' . ($resPago['message'] ?? 'Cobro pendiente no generado'));
                    }
                }

                // Si se registró un peso actual, actualizar la ficha de la mascota
                if ($pesoActual !== null && $pesoActual > 0) {
                    $stmtUpdatePeso = $db->prepare("
                        UPDATE mascotas 
                        SET peso_kg = :peso_kg 
                        WHERE id_mascota = :id_mascota
                    ");
                    $stmtUpdatePeso->execute([
                        ':peso_kg'    => $pesoActual,
                        ':id_mascota' => $idMascota
                    ]);
                }

                $db->commit();

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => 'Atención clínica registrada exitosamente.',
                    'data'    => [
                        'id_ficha'       => $idNuevaFicha,
                        'id_cita'        => $idCita,
                        'id_mascota'     => $idMascota,
                        'id_profesional' => $idProfesional,
                        'fecha_atencion' => date('Y-m-d H:i:s'),
                        'pago'           => $pagoInfo
                    ]
                ], JSON_UNESCAPED_UNICODE);

            } catch (Throwable $ex) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                throw $ex;
            }
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log('[PetLand Vet Error - Fichas] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error al procesar las fichas clínicas.',
        'error'   => 'Error interno del servidor'
    ], JSON_UNESCAPED_UNICODE);
}
