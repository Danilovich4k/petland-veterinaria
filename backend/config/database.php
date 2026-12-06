<?php
/**
 * Pet Land — Configuración Centralizada de Base de Datos
 * Conexión mediante PDO con soporte para entorno local (XAMPP), QA Canónico y Azure.
 * 
 * Modo Local Determinista:
 *   LOCAL_PRODUCTION: Conexión determinista y exclusiva a 'petland_produccion' (Ambiente de Producción Local Oficial).
 *   CANONICAL_QA    : Conexión determinista y exclusiva a 'petland_schema_validation' (22 tablas canónicas QA).
 *   LOCAL_DEFAULT   : Conexión estándar según .env o fallback 'pet_land'.
 */

// Zona horaria oficial del sistema Pet Land (Chile)
date_default_timezone_set('America/Santiago');

// Cabeceras de seguridad básicas
if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

// ==============================================================================
// CONFIGURACIÓN DETERMINISTA DE AMBIENTE LOCAL
// ==============================================================================
if (!defined('PETLAND_LOCAL_DB_MODE')) {
    define('PETLAND_LOCAL_DB_MODE', 'LOCAL_PRODUCTION');
}

// Cargar variables de entorno desde el archivo .env en la raíz del proyecto si existe
$envFile = dirname(__DIR__, 2) . '/.env';
if (file_exists($envFile) && is_readable($envFile)) {
    $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (is_array($lines)) {
        foreach ($lines as $line) {
            $lineClean = trim($line);
            if ($lineClean === '' || strpos($lineClean, '#') === 0) {
                continue;
            }
            if (strpos($lineClean, '=') !== false) {
                list($name, $value) = explode('=', $lineClean, 2);
                $name = trim($name);
                $value = trim($value, " \t\n\r\0\x0B\"'");
                if (!empty($name)) {
                    if (getenv($name) === false) {
                        putenv("{$name}={$value}");
                    }
                    if (!isset($_ENV[$name])) {
                        $_ENV[$name] = $value;
                    }
                    if (!isset($_SERVER[$name])) {
                        $_SERVER[$name] = $value;
                    }
                }
            }
        }
    }
}

// Determinar el entorno de ejecución
$appEnv = getenv('APP_ENV') ?: ($_ENV['APP_ENV'] ?? 'local');

if ($appEnv === 'production') {
    // ==============================================================================
    // MODO PRODUCCIÓN ESTRICTO (Hosting / Azure)
    // El modo CANONICAL_QA queda estricta e irrevocablemente bloqueado en producción
    // ==============================================================================
    $dbHost    = getenv('DB_HOST') ?: ($_ENV['DB_HOST'] ?? '');
    $dbPort    = getenv('DB_PORT') ?: ($_ENV['DB_PORT'] ?? '3306');
    $dbName    = getenv('DB_NAME') ?: ($_ENV['DB_NAME'] ?? '');
    $dbUser    = getenv('DB_USER') ?: ($_ENV['DB_USER'] ?? '');
    $dbPass    = getenv('DB_PASS') !== false ? getenv('DB_PASS') : ($_ENV['DB_PASS'] ?? '');
    $dbCharset = 'utf8mb4';

    // Prohibir host vacío, uso de root, nombres vacíos o contraseñas vacías en producción
    if (empty($dbHost) || empty($dbUser) || $dbUser === 'root' || empty($dbName) || $dbPass === '') {
        error_log("[PetLand Security Alert]: Configuración de base de datos de producción inválida (DB_HOST, DB_NAME, DB_USER o DB_PASS faltante, o uso indebido de root).");
        if (isset($_SERVER['HTTP_ACCEPT']) && strpos($_SERVER['HTTP_ACCEPT'], 'application/json') !== false) {
            http_response_code(500);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => false,
                'message' => 'Error de configuración en el servicio de datos.'
            ]);
            exit;
        }
        http_response_code(500);
        die("Error crítico: Configuración de servicio de datos inválida.");
    }
} else {
    // ==============================================================================
    // MODO LOCAL / DESARROLLO / VALIDACIÓN QA
    // ==============================================================================
    
    // Verificación estricta de entorno local autorizado (evita activación accidental en servidores no locales)
    $isCli         = (php_sapi_name() === 'cli');
    $remoteAddr    = $_SERVER['REMOTE_ADDR'] ?? '';
    $serverName    = $_SERVER['SERVER_NAME'] ?? '';
    $httpHost      = $_SERVER['HTTP_HOST'] ?? '';
    $hostOnly      = explode(':', $httpHost)[0];
    
    $isLocalClient = in_array($remoteAddr, ['127.0.0.1', '::1', 'localhost'], true) || $remoteAddr === '';
    $isLocalHost   = in_array($serverName, ['127.0.0.1', '::1', 'localhost'], true)
                  || in_array($hostOnly, ['127.0.0.1', '::1', 'localhost'], true)
                  || ($serverName === '' && $httpHost === '');

    $isAuthorizedLocal = $isCli || ($isLocalClient && $isLocalHost);

    if (!$isAuthorizedLocal) {
        error_log("[PetLand Security Alert]: Intento de acceso a configuración de desarrollo/QA desde entorno no local. REMOTE_ADDR: {$remoteAddr}");
        http_response_code(403);
        die("Acceso denegado: El entorno solicitado no corresponde a un entorno local autorizado.");
    }

    // Resolución determinista del nombre de la base de datos
    if (defined('PETLAND_LOCAL_DB_MODE') && PETLAND_LOCAL_DB_MODE === 'LOCAL_PRODUCTION') {
        // En modo LOCAL_PRODUCTION, la conexión es forzosamente hacia petland_produccion
        // Se descarta cualquier cookie, cabecera, parámetro GET/POST o variable externa
        $dbName = 'petland_produccion';
    } elseif (defined('PETLAND_LOCAL_DB_MODE') && PETLAND_LOCAL_DB_MODE === 'CANONICAL_QA') {
        // En modo CANONICAL_QA, la conexión es forzosamente hacia petland_schema_validation
        $dbName = 'petland_schema_validation';
    } else {
        $dbName = getenv('DB_NAME') ?: 'pet_land';
    }

    // Candado de seguridad: Prohibir expresamente bases históricas o staging cuando se opera en LOCAL_PRODUCTION o CANONICAL_QA
    if (defined('PETLAND_LOCAL_DB_MODE') && in_array(PETLAND_LOCAL_DB_MODE, ['LOCAL_PRODUCTION', 'CANONICAL_QA'], true)) {
        $forbiddenDbs = ['pet_land', 'pet_land_qa', 'petland_qa_test'];
        if (in_array(strtolower($dbName), $forbiddenDbs, true)) {
            error_log("[PetLand Security Alert]: Intento de conexión a base protegida ({$dbName}) en modo " . PETLAND_LOCAL_DB_MODE . ".");
            http_response_code(500);
            die("Error de seguridad: La base solicitada está restringida en modo de aislamiento local.");
        }
    }

    $dbHost    = getenv('DB_HOST')     ?: '127.0.0.1';
    $dbPort    = getenv('DB_PORT')     ?: '3306';
    $dbUser    = getenv('DB_USER')     ?: 'root';
    $dbPass    = getenv('DB_PASS') !== false ? getenv('DB_PASS') : '';
    $dbCharset = 'utf8mb4';
}

$dsn = "mysql:host={$dbHost};port={$dbPort};dbname={$dbName};charset={$dbCharset}";

$pdoOptions = [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    (defined('Pdo\Mysql::ATTR_INIT_COMMAND') ? \Pdo\Mysql::ATTR_INIT_COMMAND : (defined('PDO::MYSQL_ATTR_INIT_COMMAND') ? @PDO::MYSQL_ATTR_INIT_COMMAND : 1002)) => "SET NAMES {$dbCharset} COLLATE utf8mb4_unicode_ci"
];

try {
    $pdo = new PDO($dsn, $dbUser, $dbPass, $pdoOptions);

    // Verificación activa post-conexión en modo LOCAL_PRODUCTION o CANONICAL_QA
    if ($appEnv !== 'production' && defined('PETLAND_LOCAL_DB_MODE')) {
        $activeDb = $pdo->query("SELECT DATABASE()")->fetchColumn();
        if (PETLAND_LOCAL_DB_MODE === 'LOCAL_PRODUCTION' && $activeDb !== 'petland_produccion') {
            error_log("[PetLand Critical Error]: Conexión no apunta a petland_produccion. Base conectada: {$activeDb}");
            $pdo = null;
            http_response_code(500);
            die("Error crítico de aislamiento: La conexión activa no coincide con la base de datos de producción local autorizada.");
        } elseif (PETLAND_LOCAL_DB_MODE === 'CANONICAL_QA' && $activeDb !== 'petland_schema_validation') {
            error_log("[PetLand Critical Error]: Conexión no apunta a petland_schema_validation. Base conectada: {$activeDb}");
            $pdo = null;
            http_response_code(500);
            die("Error crítico de aislamiento: La conexión activa no coincide con la base de datos de validación autorizada.");
        }
    }
} catch (PDOException $e) {
    // Registro interno de la falla sin exponer credenciales
    error_log("[PetLand DB Error]: " . $e->getMessage());

    // Respuesta JSON si la solicitud entrante espera formato JSON
    if (isset($_SERVER['HTTP_ACCEPT']) && strpos($_SERVER['HTTP_ACCEPT'], 'application/json') !== false) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'message' => 'No fue posible conectar con el servicio de base de datos.'
        ]);
        exit;
    }

    // Mensaje controlado sin fallback automático
    http_response_code(500);
    die("Error crítico: No fue posible establecer la conexión con el servicio de datos. Contacte al administrador.");
}

/**
 * Función auxiliar para obtener la instancia PDO en cualquier módulo del backend
 * 
 * @return PDO
 */
function getDB(): PDO {
    global $pdo;
    return $pdo;
}
