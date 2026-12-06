<?php
declare(strict_types=1);

/**
 * Herramienta de Diagnóstico Forense y Verificación de Integridad HMAC
 * Clínica Veterinaria Pet Land
 * 
 * Uso: php backend/cli/verificar_integridad_auditoria.php [--checkpoint=RUTA_JSON]
 */

// 1. Prohibir ejecución por canales web HTTP
if (php_sapi_name() !== 'cli' || !empty($_SERVER['REMOTE_ADDR']) || isset($_SERVER['REQUEST_METHOD'])) {
    http_response_code(403);
    die("Acceso denegado: Esta herramienta solo puede ser ejecutada mediante consola de comandos (CLI).\n");
}

require_once dirname(__DIR__) . '/config/database.php';
require_once dirname(__DIR__) . '/utils/AuditCanonicalizer.php';
require_once dirname(__DIR__) . '/utils/AuditCheckpointManager.php';
require_once dirname(__DIR__) . '/utils/AuditHmacHelper.php';

use PetLand\Audit\AuditCanonicalizer;
use PetLand\Audit\AuditCheckpointManager;
use PetLand\Audit\AuditHmacHelper;

echo "====================================================================\n";
echo " PET LAND — HERRAMIENTA CLI DE INTEGRIDAD Y AUDITORÍA CRIPTOGRÁFICA\n";
echo "====================================================================\n\n";

$db = getDB();

// Cargar claves desde entorno (sin imprimirlas jamás en consola)
$rawHmacKeys = getenv('PETLAND_AUDIT_HMAC_KEY') ?: ($_ENV['PETLAND_AUDIT_HMAC_KEY'] ?? '');
$keyStore = [];
if (!empty($rawHmacKeys)) {
    $pairs = explode(',', $rawHmacKeys);
    foreach ($pairs as $p) {
        $parts = explode(':', trim($p), 2);
        if (count($parts) === 2) {
            $keyStore[trim($parts[0])] = trim($parts[1]);
        }
    }
}

if (empty($keyStore)) {
    echo "[ERROR] Variable PETLAND_AUDIT_HMAC_KEY no configurada o vacía en el entorno.\n";
    echo "        Configure las claves en el archivo .env antes de ejecutar la verificación.\n";
    exit(1);
}

$anchorKey = getenv('PETLAND_AUDIT_ANCHOR_KEY') ?: ($_ENV['PETLAND_AUDIT_ANCHOR_KEY'] ?? null);

// Argumentos CLI opcionales
$checkpointFile = null;
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--checkpoint=')) {
        $checkpointFile = substr($arg, 13);
    }
}

$externalCheckpoint = null;
if ($checkpointFile !== null && file_exists($checkpointFile)) {
    $chkRaw = file_get_contents($checkpointFile);
    $externalCheckpoint = json_decode($chkRaw, true);
    echo "[INFO] Anclaje externo cargado desde: $checkpointFile\n";
}

echo "[INFO] Analizando cadena de auditoria_identidad...\n";
$res = AuditHmacHelper::verifyChain($db, $keyStore, $externalCheckpoint, $anchorKey);

echo "\n--- RESULTADO DE LA VERIFICACIÓN ---\n";
echo "Total de registros auditados : " . $res['total_registros'] . "\n";
echo "Estado de la cadena          : " . ($res['es_integra'] ? "INTEGRA (100% VALIDA)" : "CORRUPCION O TAMPERING DETECTADO") . "\n";
echo "Ultimo entry_hash            : " . $res['ultimo_entry_hash'] . "\n";

if ($externalCheckpoint !== null) {
    $anc = $res['anclaje_validacion'];
    echo "Validación de Anclaje        : " . ($anc['valido'] ? "CONFORME ({$anc['mensaje']})" : "FALLIDO ({$anc['mensaje']})") . "\n";
    if (isset($anc['registros_posteriores'])) {
        echo "Registros post-anclaje       : " . $anc['registros_posteriores'] . "\n";
    }
}

if (!empty($res['errores'])) {
    echo "\n[ALERTA DE SEGURIDAD] Discrepancias detectadas:\n";
    foreach ($res['errores'] as $err) {
        echo " - Código: " . ($err['codigo'] ?? 'DESCONOCIDO') . "\n";
        echo "   Detalle: " . ($err['detalle'] ?? '') . "\n";
        if (isset($err['id_auditoria'])) {
            echo "   ID Afectado: " . $err['id_auditoria'] . "\n";
        }
    }
    exit(1);
} else {
    echo "\n[OK] La bitácora cumple con todas las garantías de inmutabilidad criptográfica.\n";
    exit(0);
}
