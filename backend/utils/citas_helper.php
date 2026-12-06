<?php
declare(strict_types=1);

/**
 * Pet Land — Helper Canónico de Validación de Citas, Jornadas y Concurrencia
 * Archivo: backend/utils/citas_helper.php
 * Reorganización ARCH-REC-01: Centraliza la lógica de agendamiento y validación
 * médica para todos los controladores del sistema (Admin, Recepción, Vet, Cliente).
 */

// Zona horaria institucional oficial de Pet Land (Chile)
date_default_timezone_set('America/Santiago');

if (!function_exists('validarDisponibilidadCita')) {
    /**
     * Valida la disponibilidad, jornada laboral y colisiones de una cita médica.
     * 
     * Reglas de negocio Pet Land:
     * - Rechaza fechas pasadas y horas pasadas si la fecha es hoy (zona horaria oficial America/Santiago).
     * - Verifica que el profesional exista y esté en estado 'activo'.
     * - Verifica que el servicio exista, esté en estado 'activo' y tenga una duración válida (minutos > 0).
     * - Obtiene el día de la semana en español y consulta los turnos activos en `horarios`.
     * - Valida que el intervalo completo [inicio, inicio + duracion) quepa dentro de al menos un turno activo (soporta turnos partidos).
     * - Detecta colisiones de solapamiento de intervalos semiabiertos: max(ini1, ini2) < min(fin1, fin2).
     *   (excluye citas 'Cancelada' y la propia cita si es reprogramación).
     * 
     * @param PDO $db
     * @param int $idProfesional
     * @param int $idServicio
     * @param string $fechaCita YYYY-MM-DD
     * @param string $horaCita HH:MM o HH:MM:SS
     * @param int|null $idCitaExcluir ID de la cita a excluir si es reprogramación
     * @param bool $forUpdate Si es true y hay transacción activa, adquiere bloqueos pesimistas FOR UPDATE
     * @return array{success: bool, code?: int, message?: string, hora_normalizada?: string, duracion_minutos?: int, dia_semana?: string}
     */
    function validarDisponibilidadCita(
        PDO $db,
        int $idProfesional,
        int $idServicio,
        string $fechaCita,
        string $horaCita,
        ?int $idCitaExcluir = null,
        bool $forUpdate = false
    ): array {
        // 1. Validar formato de fecha y prohibir fechas pasadas (Zona Horaria Oficial: America/Santiago)
        $tzSantiago = new DateTimeZone('America/Santiago');
        $fechaObj = DateTime::createFromFormat('Y-m-d', $fechaCita, $tzSantiago);
        if (!$fechaObj || $fechaObj->format('Y-m-d') !== $fechaCita) {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'La fecha de la cita no es válida. Debe tener el formato AAAA-MM-DD.'
            ];
        }

        $ahora = new DateTime('now', $tzSantiago);
        $hoyStr = $ahora->format('Y-m-d');

        if ($fechaCita < $hoyStr) {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'No es posible agendar o reprogramar citas en fechas pasadas.'
            ];
        }

        // 2. Normalizar y validar formato de hora
        $horaTrim = trim($horaCita);
        if (strlen($horaTrim) === 5) {
            $horaTrim .= ':00';
        }

        $horaParts = explode(':', $horaTrim);
        if (count($horaParts) < 2) {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'La hora de la cita no tiene un formato válido (HH:MM).'
            ];
        }

        $h = (int)$horaParts[0];
        $m = (int)$horaParts[1];
        $s = (int)($horaParts[2] ?? 0);
        if ($h < 0 || $h > 23 || $m < 0 || $m > 59 || $s < 0 || $s > 59) {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'La hora ingresada está fuera del rango permitido (00:00 a 23:59).'
            ];
        }

        $horaNormalizada = sprintf('%02d:%02d:%02d', $h, $m, $s);

        if ($fechaCita === $hoyStr) {
            $horaActualStr = $ahora->format('H:i:s');
            if ($horaNormalizada <= $horaActualStr) {
                return [
                    'success' => false,
                    'code'    => 400,
                    'message' => 'La hora seleccionada ya ha transcurrido para el día de hoy.'
                ];
            }
        }

        // 3. Validar existencia y estado activo del profesional
        $sqlProf = "
            SELECT id_profesional, especialidad, estado 
            FROM profesionales 
            WHERE id_profesional = :id 
            LIMIT 1
        ";
        if ($forUpdate && $db->inTransaction()) {
            $sqlProf .= " FOR UPDATE";
        }
        $stmtProf = $db->prepare($sqlProf);
        $stmtProf->execute([':id' => $idProfesional]);
        $prof = $stmtProf->fetch(PDO::FETCH_ASSOC);

        if (!$prof) {
            return [
                'success' => false,
                'code'    => 404,
                'message' => 'El médico veterinario seleccionado no existe en el sistema.'
            ];
        }

        if (($prof['estado'] ?? '') !== 'activo') {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'El médico veterinario seleccionado no se encuentra activo.'
            ];
        }

        // 4. Validar existencia, estado activo y duración válida del servicio
        $stmtSrv = $db->prepare("
            SELECT id_servicio, nombre_servicio, duracion_minutos, estado 
            FROM servicios 
            WHERE id_servicio = :id 
            LIMIT 1
        ");
        $stmtSrv->execute([':id' => $idServicio]);
        $srv = $stmtSrv->fetch(PDO::FETCH_ASSOC);

        if (!$srv) {
            return [
                'success' => false,
                'code'    => 404,
                'message' => 'El servicio médico seleccionado no existe en el catálogo.'
            ];
        }

        if (($srv['estado'] ?? '') !== 'activo') {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'El servicio seleccionado no está activo para agendamiento.'
            ];
        }

        $duracionMinutos = (int)($srv['duracion_minutos'] ?? 0);
        if ($duracionMinutos <= 0) {
            return [
                'success' => false,
                'code'    => 400,
                'message' => 'El servicio seleccionado no cuenta con una duración válida configurada.'
            ];
        }

        // 5. Determinar día de la semana en español y consultar turnos en `horarios`
        $timestampCita = strtotime($fechaCita);
        $diasMapa = [
            'Monday'    => 'Lunes',
            'Tuesday'   => 'Martes',
            'Wednesday' => 'Miércoles',
            'Thursday'  => 'Jueves',
            'Friday'    => 'Viernes',
            'Saturday'  => 'Sábado',
            'Sunday'    => 'Domingo'
        ];
        $diaSemanaIngles = $fechaObj ? $fechaObj->format('l') : date('l', $timestampCita);
        $diaSemanaEsp = $diasMapa[$diaSemanaIngles] ?? ($diasMapa[date('l', $timestampCita)] ?? '');

        $stmtH = $db->prepare("
            SELECT id_horario, hora_inicio, hora_fin 
            FROM horarios 
            WHERE id_profesional = :id_prof 
              AND dia_semana = :dia_semana 
              AND activo = 1
            ORDER BY hora_inicio ASC
        ");
        $stmtH->execute([
            ':id_prof'    => $idProfesional,
            ':dia_semana' => $diaSemanaEsp
        ]);
        $turnos = $stmtH->fetchAll(PDO::FETCH_ASSOC);

        if (empty($turnos)) {
            return [
                'success' => false,
                'code'    => 409,
                'message' => "El profesional seleccionado no tiene turnos de atención configurados para el día {$diaSemanaEsp}."
            ];
        }

        // Intervalo de la cita en segundos desde las 00:00:00
        $iniSec = ($h * 3600) + ($m * 60) + $s;
        $finSec = $iniSec + ($duracionMinutos * 60);

        // Verificar si el intervalo completo [iniSec, finSec] cabe en alguno de los turnos del día
        $cabeEnTurno = false;
        foreach ($turnos as $sh) {
            $shIniParts = explode(':', (string)$sh['hora_inicio']);
            $shFinParts = explode(':', (string)$sh['hora_fin']);
            $shIniSec = ((int)($shIniParts[0] ?? 0)) * 3600 + ((int)($shIniParts[1] ?? 0)) * 60 + ((int)($shIniParts[2] ?? 0));
            $shFinSec = ((int)($shFinParts[0] ?? 0)) * 3600 + ((int)($shFinParts[1] ?? 0)) * 60 + ((int)($shFinParts[2] ?? 0));

            if ($shIniSec <= $iniSec && $finSec <= $shFinSec) {
                $cabeEnTurno = true;
                break;
            }
        }

        if (!$cabeEnTurno) {
            $horaInicioFmt = sprintf('%02d:%02d', $h, $m);
            $finH = (int)floor($finSec / 3600);
            $finM = (int)floor(($finSec % 3600) / 60);
            $horaFinFmt = sprintf('%02d:%02d', $finH, $finM);

            return [
                'success' => false,
                'code'    => 409,
                'message' => "El horario seleccionado ({$horaInicioFmt} a {$horaFinFmt}, duración {$duracionMinutos} min) excede la jornada laboral o coincide con el descanso del profesional para el día {$diaSemanaEsp}."
            ];
        }

        // 6. Validar colisión por solapamiento con otras citas activas del profesional
        $sqlCol = "
            SELECT 
                c.id_cita,
                c.hora_cita,
                COALESCE(s.duracion_minutos, 30) AS duracion_minutos,
                s.nombre_servicio
            FROM citas c
            LEFT JOIN servicios s ON c.id_servicio = s.id_servicio
            WHERE c.id_profesional = :id_prof 
              AND c.fecha_cita = :fecha 
              AND c.estado NOT IN ('Cancelada')
        ";
        $paramsCol = [
            ':id_prof' => $idProfesional,
            ':fecha'   => $fechaCita
        ];

        if ($idCitaExcluir !== null && $idCitaExcluir > 0) {
            $sqlCol .= " AND c.id_cita != :id_cita_excluir";
            $paramsCol[':id_cita_excluir'] = $idCitaExcluir;
        }

        if ($forUpdate && $db->inTransaction()) {
            $sqlCol .= " FOR UPDATE";
        }

        $stmtCol = $db->prepare($sqlCol);
        $stmtCol->execute($paramsCol);
        $citasActivas = $stmtCol->fetchAll(PDO::FETCH_ASSOC);

        foreach ($citasActivas as $ex) {
            $exParts = explode(':', (string)$ex['hora_cita']);
            $exIniSec = ((int)($exParts[0] ?? 0)) * 3600 + ((int)($exParts[1] ?? 0)) * 60 + ((int)($exParts[2] ?? 0));
            $exDurMin = max(1, (int)$ex['duracion_minutos']);
            $exFinSec = $exIniSec + ($exDurMin * 60);

            // Cruce de intervalos semiabiertos: max(ini1, ini2) < min(fin1, fin2)
            if (max($iniSec, $exIniSec) < min($finSec, $exFinSec)) {
                $exIniFmt = sprintf('%02d:%02d', (int)($exParts[0] ?? 0), (int)($exParts[1] ?? 0));
                $exFinH = (int)floor($exFinSec / 3600);
                $exFinM = (int)floor(($exFinSec % 3600) / 60);
                $exFinFmt = sprintf('%02d:%02d', $exFinH, $exFinM);
                $srvNombre = $ex['nombre_servicio'] ?? 'Atención médica';

                return [
                    'success' => false,
                    'code'    => 409,
                    'message' => "El horario seleccionado entra en conflicto con otra cita activa de {$srvNombre} ({$exIniFmt} a {$exFinFmt}) para este profesional."
                ];
            }
        }

        return [
            'success'          => true,
            'hora_normalizada' => $horaNormalizada,
            'duracion_minutos' => $duracionMinutos,
            'dia_semana'       => $diaSemanaEsp
        ];
    }
}

if (!function_exists('validarHorarioYColisiones')) {
    /**
     * Alias canónico para validarDisponibilidadCita()
     */
    function validarHorarioYColisiones(
        PDO $db,
        int $idProfesional,
        int $idServicio,
        string $fechaCita,
        string $horaCita,
        ?int $idCitaExcluir = null,
        bool $forUpdate = false
    ): array {
        return validarDisponibilidadCita($db, $idProfesional, $idServicio, $fechaCita, $horaCita, $idCitaExcluir, $forUpdate);
    }
}

if (!function_exists('adquirirLockCita')) {
    /**
     * Adquiere un bloqueo consultivo a nivel de aplicación MySQL (GET_LOCK)
     * por profesional y fecha para serializar el agendamiento y evitar condiciones de carrera.
     *
     * @param PDO $db
     * @param int $idProfesional
     * @param string $fechaCita YYYY-MM-DD
     * @param int $timeoutSegundos Tiempo máximo de espera en segundos (por defecto 10)
     * @return bool True si se adquirió el bloqueo, false si expiró el tiempo de espera o falló
     */
    function adquirirLockCita(PDO $db, int $idProfesional, string $fechaCita, int $timeoutSegundos = 10): bool {
        if ($idProfesional <= 0 || empty($fechaCita)) {
            return false;
        }
        try {
            $lockKey = "petland_citas_{$idProfesional}_{$fechaCita}";
            $stmt = $db->prepare("SELECT GET_LOCK(:k, :t)");
            $stmt->execute([':k' => $lockKey, ':t' => max(1, $timeoutSegundos)]);
            return ((int)$stmt->fetchColumn() === 1);
        } catch (Throwable $e) {
            error_log('[PetLand Concurrency]: Fallo al invocar GET_LOCK: ' . $e->getMessage());
            return false;
        }
    }
}

if (!function_exists('liberarLockCita')) {
    /**
     * Libera el bloqueo consultivo MySQL previamente adquirido.
     *
     * @param PDO $db
     * @param int $idProfesional
     * @param string $fechaCita YYYY-MM-DD
     * @return bool True si se liberó correctamente, false en caso contrario
     */
    function liberarLockCita(PDO $db, int $idProfesional, string $fechaCita): bool {
        if ($idProfesional <= 0 || empty($fechaCita)) {
            return false;
        }
        try {
            $lockKey = "petland_citas_{$idProfesional}_{$fechaCita}";
            $stmt = $db->prepare("SELECT RELEASE_LOCK(:k)");
            $stmt->execute([':k' => $lockKey]);
            return ((int)$stmt->fetchColumn() === 1);
        } catch (Throwable $e) {
            error_log('[PetLand Concurrency]: Error al liberar RELEASE_LOCK: ' . $e->getMessage());
            return false;
        }
    }
}

if (!function_exists('obtenerMapeoEspecialidadesServicios')) {
    /**
     * Mapeo canónico explícito y centralizado entre servicios e identificadores de profesionales autorizados.
     * Basado en la plantilla médica y competencias clínicas reales de MariaDB:
     * - ID 1 (Dr. Andrés Muñoz): Medicina Interna, Cirugía General & Odontología Dental
     * - ID 2 (Dra. Camila Herrera): Medicina Interna, Felina & Ecografía Abdominal
     * - ID 3 (Dra. Valentina Morales): Medicina Felina & Preventiva
     * - ID 4 (Dr. Matías Silva): Cirugía & Traumatología Avanzada
     * - ID 5 (Dra. Camila Fuentes): Dermatología & Nutrición Clínica
     * - ID 6 (Dr. Nicolás Rojas): Neurología & Rehabilitación Motora
     */
    function obtenerMapeoEspecialidadesServicios(): array {
        return [
            1  => [1, 2, 3, 4, 5, 6], // Consulta Veterinaria General (Medicina General: todos)
            2  => [1, 2, 3, 4, 5, 6], // Vacunación y Desparasitación (Preventiva: todos)
            3  => [1, 2, 3, 4, 5, 6], // Control Sano y Preventivo (Preventiva: todos)
            4  => [1, 2, 3, 4, 5, 6], // Consulta de Especialidad (Especialistas según área)
            5  => [1, 4],             // Cirugía y Procedimientos (Cirugía General y Traumatología)
            6  => [],                 // Urgencias (No agendable online)
            7  => [1, 4],             // Control Post-Operatorio (Cirujanos a cargo del seguimiento)
            8  => [1],                // Limpieza Dental por Ultrasonido (Odontología Dental)
            9  => [2],                // Ecografía Abdominal (Ecografía / Imagenología)
            10 => [1, 4],             // Esterilización Quirúrgica Felina / Canina (Cirugía y Pabellón)
        ];
    }
}

if (!function_exists('esProfesionalElegibleParaServicio')) {
    /**
     * Valida de forma estricta y determinista si un profesional está clínicamente facultado para un servicio.
     */
    function esProfesionalElegibleParaServicio(PDO $db, int $idServicio, int $idProfesional): bool {
        if ($idServicio <= 0 || $idProfesional <= 0) {
            return false;
        }

        // Si es urgencias (ID 6), siempre false para agendamiento online
        if ($idServicio === 6) {
            return false;
        }

        // Servicios generales (Consulta General 1, Vacunación 2, Control Sano 3, Especialidad 4):
        // Cualquier médico veterinario activo con registro profesional está facultado
        if (in_array($idServicio, [1, 2, 3, 4], true)) {
            return true;
        }

        $mapeo = obtenerMapeoEspecialidadesServicios();
        if (isset($mapeo[$idServicio])) {
            return in_array($idProfesional, $mapeo[$idServicio], true);
        }

        // Regla secundaria para servicios complementarios que no estén en el mapeo estático
        $stmtSrv = $db->prepare("SELECT nombre_servicio FROM servicios WHERE id_servicio = :s LIMIT 1");
        $stmtSrv->execute([':s' => $idServicio]);
        $nomSrv = function_exists('mb_strtolower') ? mb_strtolower((string)$stmtSrv->fetchColumn(), 'UTF-8') : strtolower((string)$stmtSrv->fetchColumn());

        $stmtProf = $db->prepare("SELECT especialidad FROM profesionales WHERE id_profesional = :p AND estado = 'activo' LIMIT 1");
        $stmtProf->execute([':p' => $idProfesional]);
        $espProf = function_exists('mb_strtolower') ? mb_strtolower((string)$stmtProf->fetchColumn(), 'UTF-8') : strtolower((string)$stmtProf->fetchColumn());

        if (strpos($nomSrv, 'cirug') !== false || strpos($nomSrv, 'quirurg') !== false || strpos($nomSrv, 'esteriliz') !== false) {
            return (strpos($espProf, 'cirug') !== false);
        }
        if (strpos($nomSrv, 'dental') !== false || strpos($nomSrv, 'odontol') !== false) {
            return (strpos($espProf, 'dental') !== false || strpos($espProf, 'odontol') !== false);
        }
        if (strpos($nomSrv, 'ecograf') !== false || strpos($nomSrv, 'imagenol') !== false) {
            return (strpos($espProf, 'ecograf') !== false || strpos($espProf, 'imagenol') !== false);
        }

        return true;
    }
}

if (!function_exists('obtenerProfesionalesElegiblesParaServicio')) {
    /**
     * Retorna los IDs de profesionales activos elegibles para un servicio específico.
     */
    function obtenerProfesionalesElegiblesParaServicio(PDO $db, int $idServicio, int $idProfesionalSeleccionado = 0): array {
        if ($idServicio === 6) {
            return [];
        }

        if ($idProfesionalSeleccionado > 0) {
            $stmt = $db->prepare("SELECT id_profesional FROM profesionales WHERE id_profesional = :id AND estado = 'activo' LIMIT 1");
            $stmt->execute([':id' => $idProfesionalSeleccionado]);
            $pId = (int)$stmt->fetchColumn();
            if ($pId && esProfesionalElegibleParaServicio($db, $idServicio, $pId)) {
                return [$pId];
            }
            return [];
        }

        $stmt = $db->query("SELECT id_profesional FROM profesionales WHERE estado = 'activo' ORDER BY id_profesional ASC");
        $todos = $stmt->fetchAll(PDO::FETCH_COLUMN);

        $elegibles = [];
        foreach ($todos as $profId) {
            $pId = (int)$profId;
            if (esProfesionalElegibleParaServicio($db, $idServicio, $pId)) {
                $elegibles[] = $pId;
            }
        }
        return $elegibles;
    }
}

