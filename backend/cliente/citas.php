<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Citas Médicas y Agendamiento (Modo Mixto: Autenticado e Invitado)
 * Permite agendamiento seguro tanto para tutores autenticados como para pacientes nuevos/invitados.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();
require_once __DIR__ . '/../utils/citas_helper.php';
require_once __DIR__ . '/../utils/password_helper.php';

if (!function_exists('safe_mb_strtolower')) {
    function safe_mb_strtolower(?string $str): string {
        if ($str === null || $str === '') {
            return '';
        }
        return function_exists('mb_strtolower') ? mb_strtolower($str, 'UTF-8') : strtolower($str);
    }
}

if (!function_exists('safe_mb_strpos')) {
    function safe_mb_strpos(string $haystack, string $needle): bool {
        if (function_exists('mb_strpos')) {
            return mb_strpos($haystack, $needle) !== false;
        }
        return strpos($haystack, $needle) !== false;
    }
}

$db = getDB();
$rawMethod = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$actionParam = $_GET['action'] ?? '';
$methodOverride = $_POST['_method'] ?? ($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'] ?? '');
$method = !empty($methodOverride) ? strtoupper($methodOverride) : $rawMethod;

if ($method === 'POST') {
    if ($actionParam === 'cancel' || $actionParam === 'cancelar') {
        $method = 'DELETE';
    } else {
        $rawPeek = file_get_contents('php://input');
        if (!empty($rawPeek)) {
            $peekData = json_decode($rawPeek, true);
            if (is_array($peekData) && isset($peekData['action']) && in_array(strtolower(trim((string)$peekData['action'])), ['cancel', 'cancelar'], true)) {
                $method = 'DELETE';
            }
        }
    }
}

$autenticado = estaAutenticado();
$idUsuarioSesion = $autenticado ? (int)$_SESSION['usuario_id'] : null;

try {
    switch ($method) {
        case 'GET':
            $action = $_GET['action'] ?? '';

            // A. Retornar opciones para formulario de agendamiento (excluye únicamente Urgencias Veterinarias ID 6)
            if ($action === 'options') {
                // Servicios activos para agendamiento online (excluyendo Urgencias Veterinarias ID 6)
                $stmtS = $db->query("SELECT id_servicio, nombre_servicio, precio, duracion_minutos FROM servicios WHERE estado = 'activo' AND id_servicio != 6 ORDER BY id_servicio ASC");
                $servicios = $stmtS->fetchAll();

                // Profesionales activos (incluso si no tienen cuenta de usuario vinculada)
                $stmtP = $db->query("
                    SELECT 
                        p.id_profesional,
                        p.especialidad,
                        p.foto_url,
                        TRIM(CONCAT(
                            'Dr(a). ',
                            COALESCE(NULLIF(TRIM(p.nombre), ''), u.nombre, ''),
                            ' ',
                            COALESCE(NULLIF(TRIM(p.apellido), ''), u.apellido, '')
                        )) AS nombre_profesional
                    FROM profesionales p
                    LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
                    WHERE p.estado = 'activo' AND (u.estado IS NULL OR u.estado = 'activo')
                    ORDER BY p.id_profesional ASC
                ");
                $profesionales = $stmtP->fetchAll();

                $idCliente = null;
                $tutor = null;
                $mascotas = [];

                if ($autenticado && $idUsuarioSesion) {
                    $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
                    $stmtCli->execute([':id_usuario' => $idUsuarioSesion]);
                    $idCliFound = $stmtCli->fetchColumn();

                    if ($idCliFound) {
                        $idCliente = (int)$idCliFound;

                        // Mascotas registradas activas del cliente
                        $stmtM = $db->prepare("
                            SELECT id_mascota, nombre, especie, raza, sexo, peso_kg, foto_url 
                            FROM mascotas 
                            WHERE id_cliente = :id_cliente AND estado = 'activo' 
                            ORDER BY nombre ASC
                        ");
                        $stmtM->execute([':id_cliente' => $idCliente]);
                        $mascotas = $stmtM->fetchAll();

                        // Datos del usuario en sesión
                        $stmtU = $db->prepare("SELECT id_usuario, nombre, apellido, rut, email, telefono FROM usuarios WHERE id_usuario = :id LIMIT 1");
                        $stmtU->execute([':id' => $idUsuarioSesion]);
                        $tutor = $stmtU->fetch();
                    }
                }

                echo json_encode([
                    'success'     => true,
                    'autenticado' => ($autenticado && $idCliente !== null),
                    'data' => [
                        'tutor'         => $tutor,
                        'id_cliente'    => $idCliente,
                        'mascotas'      => $mascotas,
                        'servicios'     => $servicios,
                        'profesionales' => $profesionales
                    ]
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // B. Listado general de citas del cliente (Requiere autenticación)
            if (!$autenticado || !$idUsuarioSesion) {
                http_response_code(401);
                echo json_encode(['success' => false, 'message' => 'Sesión no iniciada.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
            $stmtCli->execute([':id_usuario' => $idUsuarioSesion]);
            $idCliente = $stmtCli->fetchColumn();

            if (!$idCliente) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Cliente no registrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "
                SELECT 
                    c.id_cita,
                    c.fecha_cita,
                    DATE_FORMAT(c.fecha_cita, '%d/%m/%Y') AS fecha_formateada,
                    DATE_FORMAT(c.hora_cita, '%H:%i') AS hora_formateada,
                    c.hora_cita,
                    c.motivo,
                    c.estado,
                    c.observaciones,
                    m.id_mascota,
                    m.nombre AS nombre_mascota,
                    m.especie AS especie_mascota,
                    m.foto_url AS foto_mascota,
                    s.id_servicio,
                    s.nombre_servicio,
                    s.precio AS precio_servicio,
                    CONCAT('Dr(a). ', u_prof.nombre, ' ', u_prof.apellido) AS profesional
                FROM citas c
                INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
                INNER JOIN servicios s ON c.id_servicio = s.id_servicio
                INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
                INNER JOIN usuarios u_prof ON p.id_usuario = u_prof.id_usuario
                WHERE c.id_cliente = :id_cliente
                ORDER BY c.fecha_cita DESC, c.hora_cita DESC
            ";

            $stmt = $db->prepare($sql);
            $stmt->execute([':id_cliente' => (int)$idCliente]);
            $citas = $stmt->fetchAll();

            // Obtener configuración dinámica de anticipación mínima de cancelación
            $minHorasCancelacion = 24;
            try {
                $stmtCfg = $db->query("SELECT cancel_horas FROM configuracion_clinica WHERE id = 1 LIMIT 1");
                $cfgVal = $stmtCfg ? $stmtCfg->fetchColumn() : null;
                if ($cfgVal !== false && $cfgVal !== null && (int)$cfgVal > 0) {
                    $minHorasCancelacion = (int)$cfgVal;
                }
            } catch (Throwable $eCfg) {
                $minHorasCancelacion = 24;
            }

            echo json_encode([
                'success'      => true,
                'cancel_horas' => $minHorasCancelacion,
                'data'         => $citas
            ], JSON_UNESCAPED_UNICODE);
            break;

        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idMascotaInput = isset($data['id_mascota']) ? (int)$data['id_mascota'] : (isset($data['mascota_registrada']) && is_numeric($data['mascota_registrada']) ? (int)$data['mascota_registrada'] : 0);
            $idServicio     = isset($data['id_servicio']) ? (int)$data['id_servicio'] : 0;
            $idProfesional  = isset($data['id_profesional']) && is_numeric($data['id_profesional']) ? (int)$data['id_profesional'] : (isset($data['profesional']) && is_numeric($data['profesional']) ? (int)$data['profesional'] : 0);
            $fechaCita      = trim((string)($data['fecha_cita'] ?? $data['fecha'] ?? ''));
            $horaCita       = trim((string)($data['hora_cita'] ?? $data['hora'] ?? ''));
            $motivo         = trim((string)($data['motivo'] ?? ''));
            $observaciones  = trim((string)($data['observaciones'] ?? ''));

            // Resolver servicio si vino como string o ID
            if (!$idServicio && !empty($data['servicio'])) {
                $srvInput = trim((string)$data['servicio']);
                if (is_numeric($srvInput)) {
                    $idServicio = (int)$srvInput;
                } else {
                    $stmtFindSrv = $db->prepare("SELECT id_servicio FROM servicios WHERE (nombre_servicio LIKE :s1 OR :s2 LIKE CONCAT('%', nombre_servicio, '%')) AND estado = 'activo' AND id_servicio != 6 LIMIT 1");
                    $stmtFindSrv->execute([':s1' => "%{$srvInput}%", ':s2' => $srvInput]);
                    $idServicio = (int)$stmtFindSrv->fetchColumn();
                }
            }

            if (!$idServicio) {
                $stmtDefSrv = $db->query("SELECT id_servicio FROM servicios WHERE estado = 'activo' AND id_servicio != 6 ORDER BY id_servicio ASC LIMIT 1");
                $idServicio = (int)$stmtDefSrv->fetchColumn();
            }

            // Excluir servicio ID 6 (Urgencias Veterinarias no utiliza cita programada online)
            if ($idServicio === 6) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La atención de urgencias se coordina de inmediato por vía telefónica (+56 2 2890 4500 o teléfono de urgencias) y no mediante cita programada online.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar campos mínimos de fecha, hora y motivo
            if (empty($fechaCita) || empty($horaCita) || empty($motivo)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Por favor completa la fecha, hora y motivo de consulta.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Normalizar hora (asegurar HH:MM:SS)
            if (strlen($horaCita) === 5) {
                $horaCita .= ':00';
            }

            // ── RESOLUCIÓN E INTEGRIDAD DE ASIGNACIÓN DE PROFESIONAL Y HORARIOS ──
            
            // 1. Obtener información del servicio (nombre y duración)
            $stmtSrvData = $db->prepare("SELECT nombre_servicio, duracion_minutos FROM servicios WHERE id_servicio = :id LIMIT 1");
            $stmtSrvData->execute([':id' => $idServicio]);
            $srvData = $stmtSrvData->fetch(PDO::FETCH_ASSOC);
            $nombreServicioActual = $srvData ? (string)$srvData['nombre_servicio'] : '';
            $duracionServicioMin  = $srvData ? max(10, (int)$srvData['duracion_minutos']) : 30;

            // 2. Validación de especialidad centralizada (backend/utils/citas_helper.php)

            // 3. Cálculo de día de la semana y rango horario en segundos
            $timestampCita = strtotime($fechaCita);
            if ($timestampCita === false) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La fecha de cita ingresada es inválida.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $diasMapa = [
                'Monday'    => 'Lunes',
                'Tuesday'   => 'Martes',
                'Wednesday' => 'Miércoles',
                'Thursday'  => 'Jueves',
                'Friday'    => 'Viernes',
                'Saturday'  => 'Sábado',
                'Sunday'    => 'Domingo'
            ];
            $diaSemanaEsp = $diasMapa[date('l', $timestampCita)] ?? '';

            $horaParts = explode(':', $horaCita);
            $horaInicioSec = ((int)($horaParts[0] ?? 0)) * 3600 + ((int)($horaParts[1] ?? 0)) * 60 + ((int)($horaParts[2] ?? 0));
            $horaFinSec    = $horaInicioSec + ($duracionServicioMin * 60);

            // Funciones auxiliares locales para validaciones
            $fnValidarJornada = function(PDO $dbInst, int $profId, string $diaEsp, int $iniSec, int $finSec): bool {
                $stmtH = $dbInst->prepare("
                    SELECT hora_inicio, hora_fin 
                    FROM horarios 
                    WHERE id_profesional = :id_prof 
                      AND dia_semana = :dia_semana 
                      AND activo = 1
                ");
                $stmtH->execute([':id_prof' => $profId, ':dia_semana' => $diaEsp]);
                $shifts = $stmtH->fetchAll(PDO::FETCH_ASSOC);

                foreach ($shifts as $sh) {
                    $shIniP = explode(':', (string)$sh['hora_inicio']);
                    $shFinP = explode(':', (string)$sh['hora_fin']);
                    $shIniSec = ((int)($shIniP[0] ?? 0)) * 3600 + ((int)($shIniP[1] ?? 0)) * 60 + ((int)($shIniP[2] ?? 0));
                    $shFinSec = ((int)($shFinP[0] ?? 0)) * 3600 + ((int)($shFinP[1] ?? 0)) * 60 + ((int)($shFinP[2] ?? 0));

                    if ($shIniSec <= $iniSec && $finSec <= $shFinSec) {
                        return true;
                    }
                }
                return false;
            };

            $fnValidarColision = function(PDO $dbInst, int $profId, string $fCita, int $iniSec, int $finSec): bool {
                $stmtC = $dbInst->prepare("
                    SELECT c.hora_cita, COALESCE(s.duracion_minutos, 30) AS duracion_minutos 
                    FROM citas c
                    LEFT JOIN servicios s ON c.id_servicio = s.id_servicio
                    WHERE c.id_profesional = :id_prof 
                      AND c.fecha_cita = :fecha_cita 
                      AND c.estado NOT IN ('Cancelada')
                ");
                $stmtC->execute([':id_prof' => $profId, ':fecha_cita' => $fCita]);
                $citas = $stmtC->fetchAll(PDO::FETCH_ASSOC);

                foreach ($citas as $ex) {
                    $exIniP = explode(':', (string)$ex['hora_cita']);
                    $exIniSec = ((int)($exIniP[0] ?? 0)) * 3600 + ((int)($exIniP[1] ?? 0)) * 60 + ((int)($exIniP[2] ?? 0));
                    $exDurMin = max(10, (int)$ex['duracion_minutos']);
                    $exFinSec = $exIniSec + ($exDurMin * 60);

                    if (max($iniSec, $exIniSec) < min($finSec, $exFinSec)) {
                        return true; // Hay solapamiento/colisión
                    }
                }
                return false;
            };


            $lockAdquirido = false;
            $idProfBloqueado = 0;

            try {
                if ($idProfesional > 0) {
                    // ── CASO A: SELECCIÓN MANUAL DE PROFESIONAL ──────────────────
                    $idProfBloqueado = $idProfesional;
                    $lockAdquirido = adquirirLockCita($db, $idProfBloqueado, $fechaCita, 10);
                    if (!$lockAdquirido) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'El horario para este profesional se encuentra en proceso de reserva por otra solicitud. Por favor intente nuevamente en unos instantes.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $db->beginTransaction();

                    $stmtProfVal = $db->prepare("
                        SELECT p.id_profesional, p.especialidad, p.estado
                        FROM profesionales p
                        WHERE p.id_profesional = :id LIMIT 1
                        FOR UPDATE
                    ");
                    $stmtProfVal->execute([':id' => $idProfesional]);
                    $profSel = $stmtProfVal->fetch(PDO::FETCH_ASSOC);

                    if (!$profSel || $profSel['estado'] !== 'activo') {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'El profesional seleccionado no está activo o no se encuentra disponible.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    if (!esProfesionalElegibleParaServicio($db, $idServicio, $idProfesional)) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(409);
                        echo json_encode(['success' => false, 'message' => 'El profesional seleccionado no atiende la especialidad requerida por este servicio.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    $valRes = validarDisponibilidadCita($db, $idProfesional, $idServicio, $fechaCita, $horaCita, null, true);
                    if (!$valRes['success']) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code($valRes['code'] ?? 409);
                        echo json_encode([
                            'success' => false,
                            'message' => $valRes['message'] ?? 'El horario seleccionado ya no se encuentra disponible con este profesional.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }
                    $horaCita = $valRes['hora_normalizada'] ?? $horaCita;

                } else {
                    // ── CASO B: "CUALQUIER DISPONIBLE" (id_profesional = 0) ───────
                    $stmtProfsActivos = $db->query("
                        SELECT id_profesional, especialidad 
                        FROM profesionales 
                        WHERE estado = 'activo' 
                        ORDER BY id_profesional ASC
                    ");
                    $profsActivos = $stmtProfsActivos->fetchAll(PDO::FETCH_ASSOC);

                    $candidatosElegibles = [];

                    foreach ($profsActivos as $cand) {
                        $cId  = (int)$cand['id_profesional'];
                        $cEsp = (string)$cand['especialidad'];

                        if (!esProfesionalElegibleParaServicio($db, $idServicio, $cId)) {
                            continue;
                        }

                        if (!$fnValidarJornada($db, $cId, $diaSemanaEsp, $horaInicioSec, $horaFinSec)) {
                            continue;
                        }

                        if ($fnValidarColision($db, $cId, $fechaCita, $horaInicioSec, $horaFinSec)) {
                            continue;
                        }

                        // Contar citas activas asignadas en esa fecha para desempatar determinísticamente
                        $stmtCnt = $db->prepare("
                            SELECT COUNT(*) 
                            FROM citas 
                            WHERE id_profesional = :id_prof 
                              AND fecha_cita = :fecha_cita 
                              AND estado NOT IN ('Cancelada')
                        ");
                        $stmtCnt->execute([':id_prof' => $cId, ':fecha_cita' => $fechaCita]);
                        $citasDia = (int)$stmtCnt->fetchColumn();

                        $candidatosElegibles[] = [
                            'id_profesional' => $cId,
                            'citas_dia'      => $citasDia
                        ];
                    }

                    if (empty($candidatosElegibles)) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'No hay profesionales disponibles para el servicio y horario seleccionados.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    // Criterio determinista: 1° Menor carga en el día, 2° Menor id_profesional
                    usort($candidatosElegibles, function($a, $b) {
                        if ($a['citas_dia'] === $b['citas_dia']) {
                            return $a['id_profesional'] <=> $b['id_profesional'];
                        }
                        return $a['citas_dia'] <=> $b['citas_dia'];
                    });

                    // Iterar candidatos e intentar adquirir bloqueo + validación atómica
                    $asignado = false;
                    foreach ($candidatosElegibles as $cand) {
                        $cId = (int)$cand['id_profesional'];
                        $lockCand = adquirirLockCita($db, $cId, $fechaCita, 10);
                        if (!$lockCand) {
                            continue;
                        }

                        $db->beginTransaction();
                        $valRes = validarDisponibilidadCita($db, $cId, $idServicio, $fechaCita, $horaCita, null, true);
                        if ($valRes['success']) {
                            $idProfesional = $cId;
                            $idProfBloqueado = $cId;
                            $lockAdquirido = true;
                            $horaCita = $valRes['hora_normalizada'] ?? $horaCita;
                            $asignado = true;
                            break;
                        } else {
                            if ($db->inTransaction()) {
                                $db->rollBack();
                            }
                            liberarLockCita($db, $cId, $fechaCita);
                        }
                    }

                    if (!$asignado) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'No hay profesionales disponibles para el servicio y horario seleccionados.'
                        ], JSON_UNESCAPED_UNICODE);
                        break;
                    }
                }

                // Iniciar transacción atómica si aún no ha iniciado
                if (!$db->inTransaction()) {
                    $db->beginTransaction();
                }

                $idClienteFinal = 0;
                $idMascotaFinal = 0;

                $esClienteAutenticado = $autenticado && $idUsuarioSesion && (obtenerIdRol() === 4);

                if ($esClienteAutenticado) {
                    // ── CASO A: USUARIO AUTENTICADO CON ROL CLIENTE (id_rol = 4) ──
                    $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
                    $stmtCli->execute([':id_usuario' => $idUsuarioSesion]);
                    $idClienteFinal = (int)$stmtCli->fetchColumn();

                    if (!$idClienteFinal) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(403);
                        echo json_encode(['success' => false, 'message' => 'Cliente no registrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    if (!$idMascotaInput) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'Selecciona tu mascota registrada.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    // Validación estricta de propiedad
                    $stmtCheckPet = $db->prepare("SELECT id_mascota FROM mascotas WHERE id_mascota = :id_mascota AND id_cliente = :id_cliente AND estado = 'activo' LIMIT 1");
                    $stmtCheckPet->execute([':id_mascota' => $idMascotaInput, ':id_cliente' => $idClienteFinal]);
                    if (!$stmtCheckPet->fetch()) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(403);
                        echo json_encode(['success' => false, 'message' => 'La mascota seleccionada no pertenece a tu cuenta o no está activa.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }
                    $idMascotaFinal = $idMascotaInput;

                } else {
                    // ── CASO B: USUARIO INVITADO (SIN SESIÓN) ───────────────────
                    $tutorNombre   = trim((string)($data['tutor_nombre'] ?? $data['nombre'] ?? ''));
                    $tutorApellido = trim((string)($data['tutor_apellido'] ?? $data['apellido'] ?? ''));
                    $tutorRut      = trim((string)($data['tutor_rut'] ?? $data['rut'] ?? ''));
                    $tutorTelefono = trim((string)($data['tutor_telefono'] ?? $data['telefono'] ?? ''));
                    $tutorEmail    = trim((string)($data['tutor_correo'] ?? $data['tutor_email'] ?? $data['email'] ?? ''));

                    $mascotaNombre  = trim((string)($data['mascota_nombre'] ?? ''));
                    $mascotaEspecie = trim((string)($data['mascota_especie'] ?? 'Canino'));
                    $mascotaRaza    = trim((string)($data['mascota_raza'] ?? 'Mestizo'));
                    $mascotaSexo    = trim((string)($data['mascota_sexo'] ?? 'Macho'));

                    if (empty($tutorNombre) || empty($tutorApellido) || empty($tutorRut) || empty($tutorTelefono) || empty($tutorEmail)) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'Por favor completa todos los datos de contacto del tutor.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    if (!filter_var($tutorEmail, FILTER_VALIDATE_EMAIL)) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'El formato del correo electrónico del tutor es inválido.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    if (empty($mascotaNombre)) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'Por favor indica el nombre de tu mascota.'], JSON_UNESCAPED_UNICODE);
                        break;
                    }

                    // Normalizar RUT
                    $rutLimpio = strtoupper(str_replace(['.', '-', ' '], '', $tutorRut));
                    if (strlen($rutLimpio) >= 8) {
                        $cuerpo = substr($rutLimpio, 0, -1);
                        $dv = substr($rutLimpio, -1);
                        $rutFormateado = number_format((float)$cuerpo, 0, '', '.') . '-' . $dv;
                    } else {
                        $rutFormateado = $tutorRut;
                    }

                    // 1. Buscar si ya existe un usuario con este RUT o email (normalizado)
                    $stmtFindUser = $db->prepare("
                        SELECT id_usuario, id_rol FROM usuarios 
                        WHERE REPLACE(REPLACE(rut, '.', ''), '-', '') = :rut_clean 
                           OR rut = :rut_format 
                           OR LOWER(email) = LOWER(:email) 
                        LIMIT 1
                    ");
                    $stmtFindUser->execute([
                        ':rut_clean'  => $rutLimpio,
                        ':rut_format' => $rutFormateado,
                        ':email'      => $tutorEmail
                    ]);
                    $userFound = $stmtFindUser->fetch();

                    if ($userFound) {
                        $idUsuarioGuest = (int)$userFound['id_usuario'];
                        // Buscar o crear su registro en clientes
                        $stmtFindCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_u LIMIT 1");
                        $stmtFindCli->execute([':id_u' => $idUsuarioGuest]);
                        $cliFound = $stmtFindCli->fetchColumn();

                        if ($cliFound) {
                            $idClienteFinal = (int)$cliFound;
                        } else {
                            $stmtInsCli = $db->prepare("INSERT INTO clientes (id_usuario, comuna, fecha_creacion) VALUES (:id_u, 'Puente Alto', NOW())");
                            $stmtInsCli->execute([':id_u' => $idUsuarioGuest]);
                            $idClienteFinal = (int)$db->lastInsertId();
                        }
                    } else {
                        // Crear nuevo usuario con rol Cliente (id_rol = 4) y hash Argon2id (Fase 5.17.13.5.1)
                        $passTemp = hashPasswordSeguro(generarPasswordProvisoriaSegura());
                        $stmtInsUser = $db->prepare("
                            INSERT INTO usuarios (id_rol, nombre, apellido, rut, email, telefono, password_hash, estado, fecha_registro)
                            VALUES (4, :nombre, :apellido, :rut, :email, :telefono, :pwd, 'activo', NOW())
                        ");
                        $stmtInsUser->execute([
                            ':nombre'   => $tutorNombre,
                            ':apellido' => $tutorApellido,
                            ':rut'      => $rutFormateado,
                            ':email'    => $tutorEmail,
                            ':telefono' => $tutorTelefono,
                            ':pwd'      => $passTemp
                        ]);
                        $idUsuarioGuest = (int)$db->lastInsertId();

                        $stmtInsCli = $db->prepare("INSERT INTO clientes (id_usuario, comuna, fecha_creacion) VALUES (:id_u, 'Puente Alto', NOW())");
                        $stmtInsCli->execute([':id_u' => $idUsuarioGuest]);
                        $idClienteFinal = (int)$db->lastInsertId();
                    }

                    // 2. Buscar o crear la mascota para este cliente
                    $stmtFindPet = $db->prepare("SELECT id_mascota FROM mascotas WHERE id_cliente = :id_c AND LOWER(nombre) = LOWER(:nom) AND estado = 'activo' LIMIT 1");
                    $stmtFindPet->execute([':id_c' => $idClienteFinal, ':nom' => $mascotaNombre]);
                    $petFound = $stmtFindPet->fetchColumn();

                    if ($petFound) {
                        $idMascotaFinal = (int)$petFound;
                    } else {
                        $stmtInsPet = $db->prepare("
                            INSERT INTO mascotas (id_cliente, nombre, especie, raza, sexo, estado, fecha_creacion)
                            VALUES (:id_c, :nom, :esp, :raza, :sexo, 'activo', NOW())
                        ");
                        $stmtInsPet->execute([
                            ':id_c'  => $idClienteFinal,
                            ':nom'   => $mascotaNombre,
                            ':esp'   => $mascotaEspecie ?: 'Canino',
                            ':raza'  => $mascotaRaza ?: 'Mestizo',
                            ':sexo'  => in_array($mascotaSexo, ['Macho', 'Hembra']) ? $mascotaSexo : 'Macho'
                        ]);
                        $idMascotaFinal = (int)$db->lastInsertId();
                    }
                }

                // 3. Insertar la cita médica definitiva
                $stmtInsert = $db->prepare("
                    INSERT INTO citas (
                        id_cliente, id_mascota, id_profesional, id_servicio, fecha_cita, hora_cita, motivo, estado, observaciones, fecha_creacion
                    ) VALUES (
                        :id_cliente, :id_mascota, :id_profesional, :id_servicio, :fecha_cita, :hora_cita, :motivo, 'Pendiente', :observaciones, NOW()
                    )
                ");
                $stmtInsert->execute([
                    ':id_cliente'     => $idClienteFinal,
                    ':id_mascota'     => $idMascotaFinal,
                    ':id_profesional' => $idProfesional,
                    ':id_servicio'    => $idServicio,
                    ':fecha_cita'     => $fechaCita,
                    ':hora_cita'      => $horaCita,
                    ':motivo'         => $motivo,
                    ':observaciones'  => !empty($observaciones) ? $observaciones : null
                ]);

                $newIdCita = (int)$db->lastInsertId();
                $db->commit();

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => '¡Tu cita médica ha sido solicitada exitosamente! Quedó registrada en estado Pendiente para confirmación clínica.',
                    'data'    => [
                        'id_cita'     => $newIdCita,
                        'id_cliente'  => $idClienteFinal,
                        'id_mascota'  => $idMascotaFinal,
                        'fecha_cita'  => $fechaCita,
                        'hora_cita'   => $horaCita,
                        'estado'      => 'Pendiente',
                        'modo'        => $autenticado ? 'autenticado' : 'invitado'
                    ]
                ], JSON_UNESCAPED_UNICODE);
                break;

            } catch (Throwable $eCliente) {
                if (isset($db) && $db->inTransaction()) {
                    $db->rollBack();
                }
                throw $eCliente;
            } finally {
                if ($lockAdquirido && $idProfBloqueado > 0 && !empty($fechaCita)) {
                    liberarLockCita($db, $idProfBloqueado, $fechaCita);
                }
            }
            break;

        case 'DELETE':
            // 1. Autenticación y RBAC estricto
            if (!$autenticado || !$idUsuarioSesion) {
                http_response_code(401);
                echo json_encode(['success' => false, 'message' => 'No autorizado. Debe iniciar sesión.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (obtenerIdRol() !== 4) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Acceso denegado. Este módulo es exclusivo para clientes.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Extraer parámetros (id_cita y motivo_cancelacion)
            $rawInput = file_get_contents('php://input');
            $dataDelete = json_decode($rawInput, true);
            if (!is_array($dataDelete)) {
                $dataDelete = $_POST;
            }

            $idCitaInput = isset($dataDelete['id_cita']) ? (int)$dataDelete['id_cita'] : (isset($_GET['id_cita']) ? (int)$_GET['id_cita'] : 0);
            $motivoCancelacion = trim((string)($dataDelete['motivo_cancelacion'] ?? $dataDelete['motivo'] ?? 'Cancelada por el cliente'));
            if ($motivoCancelacion === '') {
                $motivoCancelacion = 'Cancelada por el cliente desde el panel';
            }

            if ($idCitaInput <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Identificador de cita inválido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Resolver id_cliente del usuario en sesión
            $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
            $stmtCli->execute([':id_usuario' => $idUsuarioSesion]);
            $idClienteSesion = (int)$stmtCli->fetchColumn();

            if ($idClienteSesion <= 0) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Perfil de cliente no encontrado para este usuario.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 4. Obtener cancel_horas dinámico de la clínica
            $minHorasCancelacion = 24;
            try {
                $stmtCfg = $db->query("SELECT cancel_horas FROM configuracion_clinica WHERE id = 1 LIMIT 1");
                $cfgVal = $stmtCfg ? $stmtCfg->fetchColumn() : null;
                if ($cfgVal !== false && $cfgVal !== null && (int)$cfgVal > 0) {
                    $minHorasCancelacion = (int)$cfgVal;
                }
            } catch (Throwable $eCfg) {
                $minHorasCancelacion = 24;
            }

            // 5. Transacción PDO con SELECT ... FOR UPDATE
            $db->beginTransaction();

            try {
                $stmtLock = $db->prepare("
                    SELECT id_cita, id_cliente, estado, fecha_cita, hora_cita, motivo, observaciones
                    FROM citas
                    WHERE id_cita = :id_cita
                    LIMIT 1
                    FOR UPDATE
                ");
                $stmtLock->execute([':id_cita' => $idCitaInput]);
                $cita = $stmtLock->fetch(PDO::FETCH_ASSOC);

                if (!$cita) {
                    $db->rollBack();
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'La cita solicitada no existe.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // IDOR check: asegurar pertenencia de la cita al cliente autenticado
                if ((int)$cita['id_cliente'] !== $idClienteSesion) {
                    $db->rollBack();
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'No tiene permisos para modificar esta cita.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validación de estado de la cita
                $estadoActual = (string)$cita['estado'];
                if ($estadoActual === 'Cancelada') {
                    $db->rollBack();
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La cita ya se encuentra cancelada.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $estadosCancelables = ['Pendiente', 'Confirmada', 'Reprogramada'];
                if (!in_array($estadoActual, $estadosCancelables, true)) {
                    $db->rollBack();
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => "No es posible cancelar una cita con estado '{$estadoActual}'."
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validación de anticipación horaria (America/Santiago)
                $tzSantiago = new DateTimeZone('America/Santiago');
                $fechaHoraCitaStr = trim((string)$cita['fecha_cita']) . ' ' . trim((string)$cita['hora_cita']);
                $dtCita = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $fechaHoraCitaStr, $tzSantiago);
                if (!$dtCita) {
                    $dtCita = DateTimeImmutable::createFromFormat('Y-m-d H:i', $fechaHoraCitaStr, $tzSantiago);
                }

                if (!$dtCita) {
                    $db->rollBack();
                    http_response_code(500);
                    echo json_encode(['success' => false, 'message' => 'Error al procesar la fecha y hora de la cita.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $dtAhora = new DateTimeImmutable('now', $tzSantiago);
                $segundosRestantes = $dtCita->getTimestamp() - $dtAhora->getTimestamp();
                $segundosMinimos = $minHorasCancelacion * 3600;

                if ($segundosRestantes < $segundosMinimos) {
                    $db->rollBack();
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => "Solo es posible cancelar citas con al menos {$minHorasCancelacion} horas de anticipación. Para asistencia comuníquese directamente con la clínica."
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Actualizar estado a 'Cancelada' y registrar observación
                $obsActual = trim((string)($cita['observaciones'] ?? ''));
                $notaCancel = "[Cancelada por cliente el " . $dtAhora->format('d/m/Y H:i') . ": " . $motivoCancelacion . "]";
                $nuevaObs = $obsActual !== '' ? ($obsActual . "\n" . $notaCancel) : $notaCancel;

                $stmtUpdate = $db->prepare("
                    UPDATE citas
                    SET estado = 'Cancelada',
                        observaciones = :obs
                    WHERE id_cita = :id_cita AND id_cliente = :id_cliente
                ");
                $stmtUpdate->execute([
                    ':obs'        => $nuevaObs,
                    ':id_cita'    => $idCitaInput,
                    ':id_cliente' => $idClienteSesion
                ]);

                // Sincronizar finanzas (pagos pendientes anulados atómicamente)
                require_once __DIR__ . '/../utils/pagos_helper.php';
                $syncPagos = sincronizarCancelacionCita($db, $idCitaInput, $motivoCancelacion, $idUsuarioSesion);

                if (!$syncPagos['success']) {
                    $db->rollBack();
                    http_response_code(500);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Error al sincronizar la anulación de cobros asociados a la cita.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $db->commit();

                echo json_encode([
                    'success'               => true,
                    'message'               => 'Cita cancelada con éxito.',
                    'id_cita'               => $idCitaInput,
                    'pagos_anulados'        => $syncPagos['pagos_anulados'] ?? 0,
                    'requiere_atencion_caja'=> $syncPagos['requiere_atencion_caja'] ?? false
                ], JSON_UNESCAPED_UNICODE);
                exit;

            } catch (Throwable $eTrans) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                throw $eTrans;
            }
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
    error_log("[PetLand Citas Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno al procesar la solicitud de citas. Por favor intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
}
