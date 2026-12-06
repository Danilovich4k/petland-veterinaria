<?php
declare(strict_types=1);

/**
 * Pet Land — Helper Canónico de URLs del Sistema
 * 
 * Centraliza la obtención de la URL base canónica validada contra la variable APP_URL.
 * Previene ataques de envenenamiento de cabecera Host (Host Header Injection),
 * prohíbe dominios inventados y exige configuración explícita de APP_ENV.
 */

if (!function_exists('obtenerAppUrl')) {
    function obtenerAppUrl(): string {
        $rawEnv = getenv('APP_ENV');
        if ($rawEnv === false || $rawEnv === null || trim((string)$rawEnv) === '') {
            $rawEnv = $_ENV['APP_ENV'] ?? ($_SERVER['APP_ENV'] ?? '');
        }
        $appEnv = strtolower(trim((string)$rawEnv));

        // Valores de entorno válidos reconocidos por el sistema Pet Land
        $entornosPermitidos = ['local', 'development', 'testing', 'production'];

        if (empty($appEnv)) {
            error_log("[PetLand Security Alert]: La variable de entorno APP_ENV no está definida.");
            throw new RuntimeException("Configuración de entorno requerida: APP_ENV debe estar configurada explícitamente.");
        }

        if (!in_array($appEnv, $entornosPermitidos, true)) {
            error_log("[PetLand Security Alert]: Valor de entorno APP_ENV desconocido o no permitido: '{$appEnv}'");
            throw new RuntimeException("Configuración de entorno inválida: APP_ENV contiene un valor desconocido ('{$appEnv}').");
        }

        $rawUrl = getenv('APP_URL');
        if ($rawUrl === false || $rawUrl === null || trim((string)$rawUrl) === '') {
            $rawUrl = $_ENV['APP_URL'] ?? ($_SERVER['APP_URL'] ?? '');
        }
        $appUrl = trim((string)$rawUrl);

        if ($appEnv === 'production') {
            // Producción Estricta: Se exige APP_URL explícita, válida y HTTPS sin inventar dominios
            if (empty($appUrl)) {
                error_log("[PetLand Security Alert]: APP_URL no está configurada en entorno de producción.");
                throw new RuntimeException("Configuración de entorno inválida: APP_URL es requerida en producción.");
            }

            if (!filter_var($appUrl, FILTER_VALIDATE_URL)) {
                error_log("[PetLand Security Alert]: APP_URL configurada no es una URL válida.");
                throw new RuntimeException("Configuración de entorno inválida: APP_URL tiene formato inválido.");
            }

            $parsed = parse_url($appUrl);
            $scheme = strtolower($parsed['scheme'] ?? '');
            if ($scheme !== 'https') {
                error_log("[PetLand Security Alert]: En producción APP_URL debe utilizar esquema seguro HTTPS.");
                throw new RuntimeException("Configuración de seguridad inválida: APP_URL debe utilizar protocolo HTTPS.");
            }

            // Rechazar credenciales embebidas (user:pass@) o fragmentos (#hash) o query (?x=y)
            if (!empty($parsed['user']) || !empty($parsed['pass']) || !empty($parsed['fragment']) || !empty($parsed['query'])) {
                error_log("[PetLand Security Alert]: APP_URL contiene componentes prohibidos (credenciales, query o fragmentos).");
                throw new RuntimeException("Configuración de seguridad inválida: APP_URL contiene componentes no permitidos.");
            }

            $host = $parsed['host'] ?? '';
            if (empty($host) || strpos($host, ' ') !== false) {
                error_log("[PetLand Security Alert]: Host inválido en APP_URL de producción.");
                throw new RuntimeException("Configuración de seguridad inválida: Host de APP_URL inválido.");
            }

            return rtrim($appUrl, '/');
        }

        // Entornos locales controlados ('local', 'development', 'testing')
        if (!empty($appUrl)) {
            if (filter_var($appUrl, FILTER_VALIDATE_URL)) {
                $parsed = parse_url($appUrl);
                $host = strtolower($parsed['host'] ?? '');
                if (in_array($host, ['localhost', '127.0.0.1'], true)) {
                    return rtrim($appUrl, '/');
                }
            }
        }

        // Fallback local seguro (solo sobre 127.0.0.1 sin confiar en Host header manipulable)
        $port = $_SERVER['SERVER_PORT'] ?? '80';
        $portSuffix = ($port !== '80' && $port !== '443') ? ":{$port}" : '';
        
        $scriptPath = $_SERVER['SCRIPT_NAME'] ?? '';
        $basePath = '';
        $pos = strpos($scriptPath, '/backend');
        if ($pos !== false) {
            $basePath = substr($scriptPath, 0, $pos);
        }

        return "http://127.0.0.1{$portSuffix}{$basePath}";
    }
}
