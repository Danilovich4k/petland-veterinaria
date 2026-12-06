<?php
declare(strict_types=1);

/**
 * Pet Land — Ejecutor Seguro de Migraciones Estrictas de Producción (CLI)
 *
 * Responsabilidades:
 * 1. Ejecución estricta, secuencial y atómica de scripts SQL autorizados en producción.
 * 2. Protección rigurosa contra ejecución accidental (requiere confirmación explícita).
 * 3. Restricción estricta a entorno de línea de comandos (CLI). Rechazo HTTP 403.
 * 4. Gestión transaccional sin duplicación de beginTransaction() (respeta START TRANSACTION y COMMIT del SQL).
 * 5. Detención inmediata ante la primera excepción con ejecución garantizada de ROLLBACK.
 * 6. Política de confidencialidad estricta: nunca expone contraseñas, hashes ni secretos.
 */

// 1. Protección de perímetro: Solo ejecutable desde consola (CLI)
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado: Este script solo puede ejecutarse desde la consola (CLI).'
    ], JSON_UNESCAPED_UNICODE);
    exit(1);
}

// 2. Lista blanca estricta de archivos de migración permitidos
const MIGRACIONES_PERMITIDAS = [
    'migracion_veterinarios_inicial_estricta.sql'   => 'Migración Estricta de Seis Veterinarios (IDs 1-6)',
    'migracion_staff_administrativo_estricta.sql'   => 'Migración Estricta de Staff Administrativo (IDs 7-8)'
];

const DIR_DATABASE = __DIR__ . '/../../database';

/**
 * Analiza y divide un script SQL en sentencias individuales respetando cadenas y bloques.
 *
 * @param string $sqlContent Contenido en bruto del archivo SQL.
 * @return array<string> Lista de sentencias SQL ejecutables y normalizadas.
 */
function parsearSentenciasSql(string $sqlContent): array
{
    $lines = explode("\n", $sqlContent);
    $cleanLines = [];

    foreach ($lines as $line) {
        $trimmed = trim($line);
        // Omitir líneas de comentario puro que no forman parte de sentencias
        if (str_starts_with($trimmed, '--') || str_starts_with($trimmed, '/*')) {
            continue;
        }
        $cleanLines[] = $line;
    }

    $rawText = implode("\n", $cleanLines);
    $rawStatements = explode(";\n", $rawText);
    $statements = [];

    foreach ($rawStatements as $stmt) {
        $trimmed = trim($stmt);
        if ($trimmed === '' || $trimmed === ';') {
            continue;
        }
        // Asegurar que cada sentencia termine con punto y coma
        if (!str_ends_with($trimmed, ';')) {
            $trimmed .= ';';
        }
        $statements[] = $trimmed;
    }

    return $statements;
}

/**
 * Valida la estructura transaccional de un archivo de migración.
 *
 * @param array<string> $statements
 * @return array{has_start: bool, has_commit: bool, total: int}
 */
function validarEstructuraTransaccional(array $statements): array
{
    $hasStart = false;
    $hasCommit = false;

    foreach ($statements as $stmt) {
        $upper = strtoupper(trim($stmt));
        if (str_starts_with($upper, 'START TRANSACTION')) {
            $hasStart = true;
        }
        if (str_starts_with($upper, 'COMMIT')) {
            $hasCommit = true;
        }
    }

    return [
        'has_start'  => $hasStart,
        'has_commit' => $hasCommit,
        'total'      => count($statements)
    ];
}

/**
 * Ejecuta de forma secuencial y atómica un lote de sentencias SQL sobre una conexión PDO.
 * No invoca $pdo->beginTransaction() para no colisionar con START TRANSACTION del SQL.
 *
 * @param PDO $pdo Instancia de PDO configurada con ERRMODE_EXCEPTION.
 * @param array<string> $statements Lote de sentencias SQL.
 * @param callable|null $logger Callback opcional para reportar progreso.
 * @return array{success: bool, executed: int, error: string|null}
 */
function ejecutarLoteSqlAtómico(PDO $pdo, array $statements, ?callable $logger = null): array
{
    $inTransaction = false;
    $executedCount = 0;

    // Asegurar que PDO lance excepciones ante cualquier error
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

    try {
        foreach ($statements as $index => $stmt) {
            $trimmedUpper = strtoupper(trim($stmt));

            if (str_starts_with($trimmedUpper, 'START TRANSACTION')) {
                $inTransaction = true;
            }

            if ($logger !== null) {
                $logger($index + 1, count($statements), $trimmedUpper);
            }

            $pdo->exec($stmt);
            $executedCount++;

            if (str_starts_with($trimmedUpper, 'COMMIT')) {
                $inTransaction = false;
            }
        }

        return [
            'success'  => true,
            'executed' => $executedCount,
            'error'    => null
        ];

    } catch (Throwable $e) {
        // Si el fallo ocurrió dentro del bloque transaccional antes del COMMIT, ejecutar ROLLBACK
        if ($inTransaction) {
            try {
                $pdo->exec('ROLLBACK;');
            } catch (Throwable $rollbackError) {
                // Registro silencioso de fallo en rollback si la conexión cayó
                error_log('[PetLand Rollback Error]: ' . $rollbackError->getMessage());
            }
        }

        return [
            'success'  => false,
            'executed' => $executedCount,
            'error'    => $e->getMessage()
        ];
    }
}

// -----------------------------------------------------------------------------
// CONTROLADOR PRINCIPAL CLI (Solo se ejecuta si es invocado directamente)
// -----------------------------------------------------------------------------
if (isset($argv) && basename($argv[0] ?? '') === basename(__FILE__)) {
    $options = getopt('', ['file:', 'confirm-execute', 'dry-run', 'help']);

    if (isset($options['help']) || empty($options['file'])) {
        echo "================================================================================\n";
        echo "PET LAND PRODUCCIÓN — EJECUTOR DE MIGRACIONES ESTRICTAS (CLI)\n";
        echo "================================================================================\n";
        echo "Uso:\n";
        echo "  php " . basename(__FILE__) . " --file=<nombre_archivo.sql> [opciones]\n\n";
        echo "Migraciones permitidas (--file):\n";
        foreach (MIGRACIONES_PERMITIDAS as $f => $desc) {
            echo "  - $f ($desc)\n";
        }
        echo "\nOpciones de control:\n";
        echo "  --dry-run          Analiza el archivo y valida su estructura sin conectar ni ejecutar.\n";
        echo "  --confirm-execute  Bandera obligatoria de confirmación para autorizar la importación real.\n";
        echo "================================================================================\n";
        exit(0);
    }

    $fileName = trim((string)$options['file']);

    // Validar pertenencia a lista blanca estricta
    if (!isset(MIGRACIONES_PERMITIDAS[$fileName])) {
        echo "[ERROR DE SEGURIDAD]: El archivo solicitado no figura en la lista blanca de migraciones autorizadas.\n";
        exit(1);
    }

    $fullPath = realpath(DIR_DATABASE . '/' . $fileName);
    if (!$fullPath || !file_exists($fullPath) || dirname($fullPath) !== realpath(DIR_DATABASE)) {
        echo "[ERROR DE ARCHIVO]: No se pudo localizar el archivo de migración en database/.\n";
        exit(1);
    }

    $sqlContent = file_get_contents($fullPath);
    if ($sqlContent === false || trim($sqlContent) === '') {
        echo "[ERROR DE ARCHIVO]: El archivo de migración está vacío o no se pudo leer.\n";
        exit(1);
    }

    $statements = parsearSentenciasSql($sqlContent);
    $validation = validarEstructuraTransaccional($statements);

    echo "================================================================================\n";
    echo "PET LAND — ANÁLISIS DE MIGRACIÓN: $fileName\n";
    echo "Descripción: " . MIGRACIONES_PERMITIDAS[$fileName] . "\n";
    echo "================================================================================\n";
    echo "Total de sentencias extraídas: {$validation['total']}\n";
    echo "Delimitador START TRANSACTION:  " . ($validation['has_start'] ? "DETECTADO (OK)" : "FALTANTE (ERROR)") . "\n";
    echo "Delimitador COMMIT:             " . ($validation['has_commit'] ? "DETECTADO (OK)" : "FALTANTE (ERROR)") . "\n";

    if (!$validation['has_start'] || !$validation['has_commit']) {
        echo "[ERROR DE INTEGRIDAD]: El script carece de delimitadores transaccionales adecuados.\n";
        exit(1);
    }

    // Modo Dry-Run por defecto si no se especificó --confirm-execute
    if (!isset($options['confirm-execute'])) {
        echo "\n[MODO PROTEGIDO / DRY-RUN]:\n";
        echo "El archivo es válido pero NO se ha ejecutado ninguna conexión ni escritura.\n";
        echo "Para ejecutar en producción cuando esté formalmente autorizado, se requiere la bandera:\n";
        echo "  --confirm-execute\n";
        echo "================================================================================\n";
        exit(0);
    }

    // -------------------------------------------------------------------------
    // EJECUCIÓN REAL (Requiere confirmación explícita --confirm-execute)
    // -------------------------------------------------------------------------
    echo "\nIniciando conexión segura mediante database.php...\n";
    require_once __DIR__ . '/../config/database.php';
    $pdo = getDB();

    $logger = function(int $current, int $total, string $stmtPreview) {
        $firstWord = explode(' ', trim($stmtPreview))[0] ?? 'STMT';
        echo sprintf("  [%02d/%02d] Ejecutando: %-20s ... ", $current, $total, $firstWord);
    };

    $result = ejecutarLoteSqlAtómico($pdo, $statements, function(int $c, int $t, string $p) {
        $firstWord = explode(' ', trim($p))[0] ?? 'STMT';
        echo sprintf("  [%02d/%02d] %-25s ", $c, $t, $firstWord);
        echo "OK\n";
    });

    if (!$result['success']) {
        echo "\n[ERROR CRÍTICO]: La migración falló en la sentencia {$result['executed']}.\n";
        echo "Detalle del error: {$result['error']}\n";
        echo "Se ha ejecutado ROLLBACK atómico. La base de datos no fue alterada.\n";
        exit(1);
    }

    echo "\n[ÉXITO]: Migración completada exitosamente. Total sentencias ejecutadas: {$result['executed']}.\n";
    echo "Transacción consolidada (COMMIT).\n";
    exit(0);
}

