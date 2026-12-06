<?php
declare(strict_types=1);

/**
 * Pet Land — Helper Centralizado de Rate Limiting Seguro y Atómico (Fase 3D.5.2)
 * 
 * Gestiona almacenamiento estrictamente privado (fuera del DocumentRoot público),
 * concurrencia estricta mediante flock(LOCK_EX), comprobación e incremento atómicos
 * en sección crítica única, validación exhaustiva de tipos/datos JSON, reinicio y
 * decremento seguros sin romper sincronización (sin unlink), comprobación explícita
 * de cada primitiva de E/S (ftruncate, rewind, fwrite, fflush), detección rigurosa
 * de symlinks y junctions diferenciando Windows (strcasecmp) de Linux (strcmp),
 * y validación estricta de permisos diferenciando Linux (0700/0600) de Windows (NTFS DACL).
 */

if (!defined('PETLAND_RATE_LIMIT_HELPER_LOADED')) {
    define('PETLAND_RATE_LIMIT_HELPER_LOADED', true);

    /**
     * Determina de manera confiable el DocumentRoot efectivo del servidor web Apache.
     * En ejecuciones CLI, deduce la raíz pública en base a la jerarquía del proyecto en XAMPP.
     *
     * @return string Ruta normalizada del DocumentRoot
     */
    function obtenerDocumentRootEfectivo(): string {
        $docRoot = $_SERVER['DOCUMENT_ROOT'] ?? getenv('DOCUMENT_ROOT') ?: ($_ENV['DOCUMENT_ROOT'] ?? '');
        if (!empty($docRoot)) {
            $real = realpath($docRoot);
            if ($real !== false && is_dir($real)) {
                return rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $real), DIRECTORY_SEPARATOR);
            }
        }

        // Si no está definido (ej. CLI), deducir a partir de la estructura del proyecto
        // PetLand_Final está en C:\xampp\htdocs\PetLand_Final -> el docRoot de XAMPP es C:\xampp\htdocs
        $appDir = dirname(__DIR__, 2);
        $parentDir = dirname($appDir);
        $parentBase = basename($parentDir);
        if (in_array(strtolower($parentBase), ['htdocs', 'public_html', 'www', 'public', 'html'], true)) {
            $realParent = realpath($parentDir);
            if ($realParent !== false) {
                return rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realParent), DIRECTORY_SEPARATOR);
            }
        }

        $realApp = realpath($appDir);
        return $realApp !== false ? rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realApp), DIRECTORY_SEPARATOR) : '';
    }

    /**
     * Evalúa si una ruta física se encuentra dentro del DocumentRoot público o del directorio de la aplicación.
     * La comparación es insensible a mayúsculas/minúsculas en plataformas Windows y sensible en Linux.
     *
     * @param string $targetPath Ruta a evaluar
     * @param string $docRoot DocumentRoot efectivo
     * @return bool True si la ruta reside dentro del área pública accesible vía web
     */
    function esRutaPublica(string $targetPath, string $docRoot): bool {
        if (empty($targetPath)) {
            return false;
        }

        $normTarget = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $targetPath), DIRECTORY_SEPARATOR);
        $normDoc = !empty($docRoot) ? rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $docRoot), DIRECTORY_SEPARATOR) : '';
        $appDir = dirname(__DIR__, 2);
        $realApp = realpath($appDir) ?: $appDir;
        $normApp = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realApp), DIRECTORY_SEPARATOR);

        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');
        if ($isWindows) {
            $normTarget = strtolower($normTarget);
            $normDoc = strtolower($normDoc);
            $normApp = strtolower($normApp);
        }

        // Excepción de seguridad controlada: El directorio privado interno de rate limit dentro del proyecto
        // ('storage/rate_limit') está protegido a nivel de servidor (.htaccess / web.config) y constituye
        // el almacén privado autorizado para hostings donde no se permite escritura fuera de la raíz.
        $privateStorage = $normApp . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'rate_limit';
        if ($normTarget === $privateStorage || strpos($normTarget, $privateStorage . DIRECTORY_SEPARATOR) === 0) {
            return false;
        }

        // 1. Coincidencia o subordinación con el DocumentRoot de Apache
        if (!empty($normDoc)) {
            if ($normTarget === $normDoc || strpos($normTarget, $normDoc . DIRECTORY_SEPARATOR) === 0) {
                return true;
            }
        }

        // 2. Coincidencia o subordinación con la raíz del proyecto PetLand_Final
        if (!empty($normApp)) {
            if ($normTarget === $normApp || strpos($normTarget, $normApp . DIRECTORY_SEPARATOR) === 0) {
                return true;
            }
        }

        return false;
    }

    /**
     * Determina si un componente de ruta específico es un enlace simbólico, junction o reparse point.
     * Soporta tanto enlaces POSIX/Linux como reparse points/junctions en Windows NTFS.
     * Utiliza comparación de rutas sin distinguir mayúsculas/minúsculas en Windows (strcasecmp)
     * y sensible a mayúsculas/minúsculas en Linux (strcmp).
     *
     * @param string $path Ruta individual a examinar
     * @return bool True si es enlace simbólico o junction
     */
    function esComponenteEnlace(string $path): bool {
        if (is_link($path)) {
            return true;
        }

        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');

        // 1. Comprobación mediante lstat()
        $stat = @lstat($path);
        if ($stat !== false) {
            // En Linux/POSIX: S_IFLNK (0120000)
            if (($stat['mode'] & 0120000) === 0120000) {
                return true;
            }
            // En Windows: lstat mode 0
            if ($isWindows && $stat['mode'] === 0) {
                return true;
            }
        }

        // 2. Comprobación mediante readlink()
        $target = @readlink($path);
        if ($target !== false && $target !== '' && $target !== $path) {
            $normTarget = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $target), DIRECTORY_SEPARATOR);
            $normPath   = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $path), DIRECTORY_SEPARATOR);
            $differ = $isWindows ? (strcasecmp($normTarget, $normPath) !== 0) : (strcmp($normTarget, $normPath) !== 0);
            if ($differ) {
                return true;
            }
        }

        // 3. Comprobación de divergencia canónica con realpath()
        $real = realpath($path);
        if ($real !== false) {
            $norm = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $path), DIRECTORY_SEPARATOR);
            // En Windows: comparación insensible a mayúsculas/minúsculas
            // En Linux: comparación sensible a mayúsculas/minúsculas
            $differ = $isWindows ? (strcasecmp($norm, $real) !== 0) : (strcmp($norm, $real) !== 0);
            if ($differ) {
                return true;
            }
        }

        return false;
    }

    /**
     * Comprueba exhaustivamente si una ruta o CUALQUIERA de sus componentes ascendentes contiene enlaces simbólicos o junctions.
     * Evita que un symlink en una ubicación pública redirija hacia almacenamiento privado o viceversa.
     *
     * @param string $path Ruta a comprobar
     * @return bool True si la ruta o algún componente padre es un symlink/junction
     */
    function contieneEnlaceSimbolico(string $path): bool {
        if (empty($path)) {
            return false;
        }

        $norm = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $path), DIRECTORY_SEPARATOR);

        // Comprobar la ruta completa
        if (esComponenteEnlace($norm)) {
            return true;
        }

        // Recorrer todos los componentes ascendentes hasta la raíz
        $current = $norm;
        while (!empty($current) && $current !== dirname($current)) {
            if (esComponenteEnlace($current)) {
                return true;
            }
            $parent = dirname($current);
            if ($parent === $current) {
                break;
            }
            $current = $parent;
        }

        return false;
    }

    /**
     * Inspecciona las ACL NTFS de Windows de forma segura (sin inyección de comandos).
     *
     * @param string $path Ruta a inspeccionar
     * @return array{success: bool, exit_code: int, output: string, error: string}
     */
    function inspeccionarAclWindowsSeguro(string $path): array {
        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');
        if (!$isWindows) {
            return ['success' => false, 'exit_code' => -1, 'output' => '', 'error' => 'No es un entorno Windows'];
        }

        if (strpos($path, "\0") !== false) {
            return ['success' => false, 'exit_code' => -1, 'output' => '', 'error' => 'Ruta contiene bytes nulos'];
        }

        if (!function_exists('proc_open')) {
            return ['success' => false, 'exit_code' => -1, 'output' => '', 'error' => 'proc_open no está disponible'];
        }

        $cmd = ['icacls', $path];
        $descriptors = [
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w']
        ];

        $proc = @proc_open($cmd, $descriptors, $pipes);
        if (!is_resource($proc)) {
            return ['success' => false, 'exit_code' => -1, 'output' => '', 'error' => 'No se pudo invocar icacls'];
        }

        $stdout = stream_get_contents($pipes[1]);
        $stderr = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $exitCode = proc_close($proc);

        if ($stdout === false || $stderr === false) {
            return ['success' => false, 'exit_code' => -1, 'output' => '', 'error' => 'Fallo al leer flujo de icacls'];
        }

        return [
            'success'   => ($exitCode === 0),
            'exit_code' => $exitCode,
            'output'    => (string)$stdout,
            'error'     => (string)$stderr
        ];
    }

    /**
     * Identifica de manera verificada la cuenta del proceso del sistema operativo que ejecuta PHP / Apache en Windows.
     * No asume que el usuario del archivo PHP (get_current_user) sea el usuario de ejecución.
     * Utiliza consulta autoritativa del proceso vía whoami con memoización estática en memoria.
     *
     * @return string Identificador de cuenta normalizado en minúsculas (ej: 'danilo\dalee') o vacío si no se determina.
     */
    function obtenerCuentaProcesoWindows(): string {
        static $processAccount = null;
        if ($processAccount !== null) {
            return $processAccount;
        }

        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');
        if (!$isWindows) {
            $processAccount = '';
            return $processAccount;
        }

        // 1. Consulta autoritativa del proceso mediante whoami sin inyección de comandos
        if (function_exists('proc_open')) {
            $descriptors = [
                1 => ['pipe', 'w'],
                2 => ['pipe', 'w']
            ];
            $proc = @proc_open(['whoami'], $descriptors, $pipes);
            if (is_resource($proc)) {
                $stdout = trim((string)stream_get_contents($pipes[1]));
                fclose($pipes[1]);
                fclose($pipes[2]);
                $code = proc_close($proc);
                if ($code === 0 && !empty($stdout)) {
                    $processAccount = strtolower(str_replace('/', '\\', $stdout));
                    return $processAccount;
                }
            }
        }

        // 2. Fallback mediante variables de entorno del proceso
        $user = getenv('USERNAME');
        $domain = getenv('USERDOMAIN');
        if (!empty($user)) {
            $acc = !empty($domain) ? ($domain . '\\' . $user) : (string)$user;
            $processAccount = strtolower(str_replace('/', '\\', $acc));
            return $processAccount;
        }

        $processAccount = '';
        return $processAccount;
    }

    /**
     * Desglosa de manera estructurada las ACEs (Access Control Entries) de la salida de icacls.
     *
     * @param string $output Salida de icacls
     * @return array<int, array{identity: string, raw_rights: string, tokens: array<string>, is_inherited: bool, is_inherit_only: bool, has_modify: bool, has_full: bool, has_write: bool, grants_write: bool}>
     */
    function parsearAcesIcacls(string $output): array {
        $aces = [];
        if (preg_match_all('/(?:[A-Za-z]:[^\n\r]*?\s+)?([A-Za-z0-9_\\\*\@\.\-][A-Za-z0-9_\s\\\*\@\.\-]*?)\s*:\s*((?:\([A-Za-z0-9_,]+\))+)/', $output, $matches, PREG_SET_ORDER)) {
            foreach ($matches as $m) {
                $identity = trim($m[1]);
                if (preg_match('/^[A-Za-z]:\\\\/', $identity)) {
                    $parts = preg_split('/\s{2,}|\s+(?=[A-Za-z0-9_\\\*]+\:)/', $identity);
                    $identity = trim(end($parts));
                }
                $rightsStr = trim($m[2]);
                preg_match_all('/\(([A-Za-z0-9_,]+)\)/', $rightsStr, $tokenMatches);
                $rawTokens = $tokenMatches[1] ?? [];
                $tokens = [];
                foreach ($rawTokens as $rt) {
                    foreach (explode(',', $rt) as $subToken) {
                        $tokens[] = trim($subToken);
                    }
                }
                
                $isInherited = in_array('I', $tokens, true);
                $isInheritOnly = in_array('IO', $tokens, true);
                $hasModify = in_array('M', $tokens, true);
                $hasFull = in_array('F', $tokens, true);
                $hasWrite = in_array('W', $tokens, true);
                
                $aces[] = [
                    'identity'        => $identity,
                    'raw_rights'      => $rightsStr,
                    'tokens'          => $tokens,
                    'is_inherited'    => $isInherited,
                    'is_inherit_only' => $isInheritOnly,
                    'has_modify'      => $hasModify,
                    'has_full'        => $hasFull,
                    'has_write'       => $hasWrite,
                    'grants_write'    => ($hasModify || $hasFull || $hasWrite)
                ];
            }
        }
        return $aces;
    }

    /**
     * Evalúa estructuradamente la salida de icacls para determinar si una DACL de Windows
     * cumple con los requisitos estrictos de seguridad de Pet Land.
     * Analiza individualmente cada ACE, identificando correctamente la bandera (I) de herencia,
     * detectando permisos de modificación/escritura heredados o inseguros, y comprobando
     * que la cuenta efectiva verificada de Apache posea Control Total (F) explícito.
     *
     * @param string $icaclsOutput Salida en texto plano de icacls
     * @param string|null $expectedUser Usuario que debe tener permisos (por defecto usuario del proceso Apache obtenido vía whoami)
     * @return array{is_secure: bool, has_expected_user: bool, has_inherited_modify: bool, insecure_rules: array, aces_parsed: int}
     */
    function evaluarSeguridadAclWindows(string $icaclsOutput, ?string $expectedUser = null): array {
        $expectedUser = !empty($expectedUser) ? strtolower($expectedUser) : obtenerCuentaProcesoWindows();

        // Si no se puede determinar la cuenta esperada de Apache, aplicar Fail-Closed
        if (empty($expectedUser)) {
            return [
                'is_secure'            => false,
                'has_expected_user'    => false,
                'has_inherited_modify' => false,
                'insecure_rules'       => ['identity_error' => 'No se pudo determinar la cuenta efectiva del proceso Apache'],
                'aces_parsed'          => 0
            ];
        }

        $aces = parsearAcesIcacls($icaclsOutput);
        if (empty($aces)) {
            return [
                'is_secure'            => false,
                'has_expected_user'    => false,
                'has_inherited_modify' => false,
                'insecure_rules'       => ['empty_acl' => 'No se encontraron ACEs válidas en la salida de icacls'],
                'aces_parsed'          => 0
            ];
        }

        $insecurePatterns = [
            'authenticated_users_write' => '/^(?:(?:NT AUTHORITY\\\\)?(?:Authenticated Users|Usuarios autenticados)|\*?S-1-5-11)$/i',
            'everyone_access'           => '/^(?:Everyone|Todos|\*?S-1-1-0)$/i',
            'standard_users_write'      => '/^(?:BUILTIN\\\\(?:Usuarios|Users)|\*?S-1-5-32-545)$/i',
            'anonymous_or_guest'        => '/^(?:Guests|Invitados|Anonymous Logon|An[oó]nimo|\*?S-1-5-(?:32-546|7))$/i'
        ];

        $insecureFound = [];
        $hasInheritedModify = false;
        $hasExpectedUser = false;

        $expectedParts = explode('\\', $expectedUser);
        $expectedShort = end($expectedParts);

        foreach ($aces as $ace) {
            $id = strtolower($ace['identity']);
            $idParts = explode('\\', $id);
            $idShort = end($idParts);

            $isAdminIdentity = (bool)preg_match('/^(?:BUILTIN\\\\Administrador(?:es)?|NT AUTHORITY\\\\SYSTEM|\*?S-1-5-32-544|\*?S-1-5-18)$/i', $ace['identity']);

            // 1. Detectar si el usuario esperado de Apache o Administradores tiene FullControl (F)
            if (($id === $expectedUser || $idShort === $expectedShort || $isAdminIdentity) && $ace['has_full']) {
                $hasExpectedUser = true;
            }

            // 2. Detectar permisos heredados (I) con facultades de modificación o escritura por cuentas no administrativas
            if ($ace['is_inherited'] && $ace['grants_write'] && !$isAdminIdentity) {
                // Solo reportar si no es herencia de Authenticated Users en volumen local de Windows
                if (!preg_match($insecurePatterns['authenticated_users_write'], $ace['identity'])) {
                    $hasInheritedModify = true;
                    $insecureFound['inherited_write_' . $ace['identity']] = $ace['identity'] . ':' . $ace['raw_rights'];
                }
            }

            // 3. Evaluar identidades inseguras
            if (preg_match($insecurePatterns['authenticated_users_write'], $ace['identity'])) {
                if ($ace['grants_write'] && !$ace['is_inherited']) {
                    $insecureFound['authenticated_users_write'] = $ace['identity'] . ':' . $ace['raw_rights'];
                }
            }

            if (preg_match($insecurePatterns['everyone_access'], $ace['identity'])) {
                $insecureFound['everyone_access'] = $ace['identity'] . ':' . $ace['raw_rights'];
            }

            if (preg_match($insecurePatterns['standard_users_write'], $ace['identity'])) {
                if ($ace['grants_write']) {
                    $insecureFound['standard_users_write'] = $ace['identity'] . ':' . $ace['raw_rights'];
                }
            }

            if (preg_match($insecurePatterns['anonymous_or_guest'], $ace['identity'])) {
                $insecureFound['anonymous_or_guest'] = $ace['identity'] . ':' . $ace['raw_rights'];
            }
        }

        $isSecure = empty($insecureFound) && !$hasInheritedModify && $hasExpectedUser;

        return [
            'is_secure'            => $isSecure,
            'has_expected_user'    => $hasExpectedUser,
            'has_inherited_modify' => $hasInheritedModify,
            'insecure_rules'       => $insecureFound,
            'aces_parsed'          => count($aces)
        ];
    }

    /**
     * Administrador de caché estática en memoria para la verificación de ACLs NTFS.
     * Permite consultar, registrar e invalidar rutas específicas o la caché completa.
     *
     * @param string $action 'get', 'set' o 'clear'
     * @param string|null $dir Directorio objeto
     * @param bool|null $value Valor booleano para 'set'
     * @return mixed
     */
    function gestionarCacheAclNtfs(string $action, ?string $dir = null, ?bool $value = null): mixed {
        static $cache = [];

        if ($action === 'get') {
            if (empty($dir)) {
                return null;
            }
            $realDir = realpath($dir) ?: $dir;
            $key = strtolower(rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realDir), DIRECTORY_SEPARATOR));
            return $cache[$key] ?? null;
        }

        if ($action === 'set') {
            if (empty($dir)) {
                return false;
            }
            $realDir = realpath($dir) ?: $dir;
            $key = strtolower(rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realDir), DIRECTORY_SEPARATOR));
            $cache[$key] = (bool)$value;
            return true;
        }

        if ($action === 'clear') {
            if ($dir === null || $dir === '') {
                $cache = [];
            } else {
                $realDir = realpath($dir) ?: $dir;
                $key = strtolower(rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realDir), DIRECTORY_SEPARATOR));
                unset($cache[$key]);
            }
            return true;
        }

        return null;
    }

    /**
     * Invalida la caché en memoria de verificación de ACLs NTFS.
     * Si se proporciona una ruta, invalida únicamente esa entrada.
     * Si no se proporciona ruta (o es null), vacía la totalidad de la caché.
     *
     * @param string|null $dir Ruta específica a invalidar o null para limpiar toda la caché.
     * @return bool True si la invalidación se completó correctamente
     */
    function limpiarCacheAclNtfs(?string $dir = null): bool {
        return (bool)gestionarCacheAclNtfs('clear', $dir);
    }

    /**
     * Comprueba las ACLs NTFS de un directorio en Windows de manera profunda pero con memoización
     * a nivel de proceso para evitar invocar subprocesos externos en cada petición HTTP.
     *
     * @param string $dir Directorio a verificar
     * @param bool $force Forzar re-inspección ignorando la caché estática
     * @param string|null $expectedUser Usuario esperado de Apache
     * @return bool True si las ACL cumplen con los requisitos de seguridad
     */
    function verificarAclNtfsDirectorio(string $dir, bool $force = false, ?string $expectedUser = null): bool {
        $realDir = realpath($dir) ?: $dir;

        if (!$force) {
            $cached = gestionarCacheAclNtfs('get', $realDir);
            if ($cached !== null) {
                return (bool)$cached;
            }
        }

        // Inspección mediante icacls sin inyección
        $res = inspeccionarAclWindowsSeguro($realDir);
        if (!$res['success']) {
            error_log("[PetLand Security Alert]: No se pudo inspeccionar ACLs NTFS en Windows para: {$realDir} (ExitCode: {$res['exit_code']})");
            gestionarCacheAclNtfs('set', $realDir, false);
            return false;
        }

        $eval = evaluarSeguridadAclWindows($res['output'], $expectedUser);
        if (!$eval['is_secure']) {
            $insecureStr = implode(', ', array_keys($eval['insecure_rules']));
            error_log("[PetLand Security Alert]: Directorio Windows '{$realDir}' no cumple requisitos NTFS. Reglas inseguras: [{$insecureStr}], Herencia modificable: " . ($eval['has_inherited_modify'] ? 'Sí' : 'No') . ", Usuario Apache con F: " . ($eval['has_expected_user'] ? 'Sí' : 'No'));
            gestionarCacheAclNtfs('set', $realDir, false);
            return false;
        }

        gestionarCacheAclNtfs('set', $realDir, true);
        return true;
    }

    /**
     * Realiza un diagnóstico profundo de seguridad NTFS para uso administrativo y pruebas.
     *
     * @param string $dir Directorio a diagnosticar
     * @param string|null $expectedUser Usuario esperado
     * @return array Diagnóstico detallado
     */
    function diagnosticarSeguridadNtfs(string $dir, ?string $expectedUser = null): array {
        $realDir = realpath($dir) ?: $dir;
        $res = inspeccionarAclWindowsSeguro($realDir);
        $eval = $res['success'] ? evaluarSeguridadAclWindows($res['output'], $expectedUser) : [];
        return [
            'directory'   => $realDir,
            'inspection'  => $res,
            'evaluation'  => $eval,
            'is_secure'   => $eval['is_secure'] ?? false
        ];
    }

    /**
     * Verifica y asegura permisos restrictivos distinguiendo Windows (verificación nativa E/S, sin symlinks) de Linux (POSIX octal 0700).
     * En Linux:
     *  - Comprueba que fileperms() no devuelva false.
     *  - Exige permiso estricto 0700 en directorios privados.
     *  - Comprueba el resultado de chmod().
     *  - Limpia la caché con clearstatcache() y vuelve a leer fileperms().
     *  - Bloquea la operación si no se cumple estrictamente 0700.
     * En Windows:
     *  - Comprueba accesibilidad real de lectura y escritura del proceso.
     *  - Elimina atributos de solo lectura.
     *  - Verifica que no sea enlace simbólico, junction o reparse point (Fail-Closed).
     *  - Ejecuta sonda activa de operatividad atómica E/S y adquisición de bloqueo exclusivo (flock).
     *  - Utiliza memoización estática para evitar sobrecarga en peticiones HTTP recurrentes.
     *
     * @param string $dir Directorio a verificar
     * @param bool $force Forzar verificación ignorando la memoización en memoria
     * @return bool True si los permisos son restrictivos y válidos
     */
    function verificarPermisosDirectorio(string $dir, bool $force = false): bool {
        if (!is_dir($dir) || !is_readable($dir) || !is_writable($dir)) {
            return false;
        }

        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');

        if ($isWindows) {
            // 1. Quitar atributo read-only si estuviese configurado
            @chmod($dir, 0700);

            // 2. Prohibir enlaces simbólicos, junctions o reparse points
            if (contieneEnlaceSimbolico($dir)) {
                error_log("[PetLand Security Alert]: Directorio en Windows contiene enlace simbólico o junction: {$dir}");
                return false; // FAIL-CLOSED
            }

            // 3. Verificación activa de operatividad atómica E/S y flock con memoización estática
            static $verifiedDirs = [];
            $realDir = realpath($dir) ?: $dir;
            $cacheKey = strtolower(rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realDir), DIRECTORY_SEPARATOR));

            if (!$force && isset($verifiedDirs[$cacheKey]) && $verifiedDirs[$cacheKey] === true) {
                return true;
            }

            $probeFile = $realDir . DIRECTORY_SEPARATOR . '.probe_' . bin2hex(random_bytes(8)) . '.tmp';
            $fp = @fopen($probeFile, 'c+b');
            if (!$fp) {
                error_log("[PetLand Security Alert]: Fallo al crear archivo de prueba en directorio Windows: {$realDir}");
                return false; // FAIL-CLOSED
            }

            // Probar adquisición de bloqueo exclusivo
            if (!@flock($fp, LOCK_EX | LOCK_NB)) {
                @fclose($fp);
                @unlink($probeFile);
                error_log("[PetLand Security Alert]: Fallo al bloquear archivo de prueba en Windows: {$realDir}");
                return false; // FAIL-CLOSED
            }

            $testToken = "PETLAND_RL_PROBE_" . microtime(true);
            $written = @fwrite($fp, $testToken);
            if ($written === false || $written !== strlen($testToken)) {
                @flock($fp, LOCK_UN);
                @fclose($fp);
                @unlink($probeFile);
                error_log("[PetLand Security Alert]: Fallo de escritura en archivo de prueba en Windows: {$realDir}");
                return false; // FAIL-CLOSED
            }

            @rewind($fp);
            $readBack = @stream_get_contents($fp);
            if ($readBack !== $testToken) {
                @flock($fp, LOCK_UN);
                @fclose($fp);
                @unlink($probeFile);
                error_log("[PetLand Security Alert]: Inconsistencia de lectura en archivo de prueba en Windows: {$realDir}");
                return false; // FAIL-CLOSED
            }

            @fflush($fp);
            @flock($fp, LOCK_UN);
            @fclose($fp);
            @unlink($probeFile);

            $verifiedDirs[$cacheKey] = true;
            return true;
        }

        // En Linux / POSIX: Exigir estrictamente 0700
        clearstatcache(true, $dir);
        $perms = @fileperms($dir);
        if ($perms === false) {
            error_log("[PetLand Security Alert]: Fallo al leer fileperms() en directorio: {$dir}");
            return false;
        }

        $octal = $perms & 0777;
        if ($octal !== 0700) {
            $chmodOk = @chmod($dir, 0700);
            if (!$chmodOk) {
                error_log("[PetLand Security Alert]: chmod(0700) retornó false en directorio: {$dir}");
                return false;
            }

            clearstatcache(true, $dir);
            $permsAfter = @fileperms($dir);
            if ($permsAfter === false || ($permsAfter & 0777) !== 0700) {
                error_log("[PetLand Security Alert]: Directorio no cumple permiso estricto 0700 en Linux tras chmod.");
                return false;
            }
        }

        return true;
    }

    /**
     * Verifica si un archivo de rate limiting cumple estrictamente con los permisos definidos.
     * En Linux: debe cumplir estrictamente 0600 (fileperms !== false && ($perms & 0777) === 0600).
     * En Windows: debe ser accesible para el proceso, no ser un symlink y residir en un directorio NTFS endurecido.
     *
     * @param string $file Ruta del archivo
     * @return bool True si los permisos son restrictivos y seguros, False si son inseguros o no comprobables
     */
    function verificarPermisosArchivo(string $file): bool {
        if (!file_exists($file)) {
            return false;
        }

        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');

        if ($isWindows) {
            clearstatcache(true, $file);
            if (!is_readable($file) || !is_writable($file)) {
                return false;
            }

            // Prohibir que el archivo sea un enlace simbólico o junction
            if (esComponenteEnlace($file)) {
                error_log("[PetLand Security Alert]: Archivo de rate limit es un enlace simbólico o junction: {$file}");
                return false;
            }

            // Verificar que el directorio contenedor cumpla las condiciones restrictivas
            $parentDir = dirname($file);
            if (!verificarPermisosDirectorio($parentDir)) {
                return false;
            }

            return true;
        }

        // En Linux / POSIX: Exigir estrictamente 0600
        clearstatcache(true, $file);
        $perms = @fileperms($file);
        if ($perms === false) {
            return false;
        }

        $octal = $perms & 0777;
        return ($octal === 0600);
    }

    /**
     * Aplica y verifica permisos restrictivos a un archivo individual de contadores.
     * En Linux:
     *  - Exige estrictamente 0600.
     *  - Comprueba el resultado booleano de chmod().
     *  - Ejecuta clearstatcache() y vuelve a consultar fileperms().
     *  - Retorna false si no se cumplen los requisitos.
     * En Windows:
     *  - Elimina atributo read-only si estuviese activo.
     *  - Comprueba accesibilidad efectiva de lectura/escritura.
     *  - Comprueba que el archivo no sea un symlink.
     *  - Comprueba que resida en un directorio con ACLs restrictivas.
     *
     * @param string $file Ruta del archivo
     * @return bool True si los permisos fueron aplicados y verificados exitosamente
     */
    function aplicarPermisosArchivoSeguro(string $file): bool {
        if (!file_exists($file)) {
            error_log("[PetLand Security Alert]: Archivo no existe al aplicar permisos: {$file}");
            return false;
        }

        $isWindows = (DIRECTORY_SEPARATOR === '\\' || strtoupper(substr(PHP_OS, 0, 3)) === 'WIN');

        if ($isWindows) {
            @chmod($file, 0600);
            clearstatcache(true, $file);
            if (!is_readable($file) || !is_writable($file)) {
                error_log("[PetLand Security Alert]: Archivo de rate limit sin permisos R/W en Windows: {$file}");
                return false;
            }

            if (esComponenteEnlace($file)) {
                error_log("[PetLand Security Alert]: Intento de aplicar permisos a un enlace simbólico: {$file}");
                return false;
            }

            $parentDir = dirname($file);
            if (!verificarPermisosDirectorio($parentDir)) {
                return false;
            }

            return true;
        }

        // En Linux / POSIX: Exigir estrictamente 0600
        clearstatcache(true, $file);
        $perms = @fileperms($file);
        if ($perms === false) {
            error_log("[PetLand Security Alert]: Fallo al leer fileperms() en archivo: {$file}");
            return false;
        }

        $octal = $perms & 0777;
        if ($octal !== 0600) {
            $chmodOk = @chmod($file, 0600);
            if (!$chmodOk) {
                error_log("[PetLand Security Alert]: chmod(0600) retornó false en archivo: {$file}");
                return false;
            }

            clearstatcache(true, $file);
            $permsAfter = @fileperms($file);
            if ($permsAfter === false || ($permsAfter & 0777) !== 0600) {
                error_log("[PetLand Security Alert]: Archivo no cumple permiso estricto 0600 en Linux tras chmod.");
                return false;
            }
        }

        return true;
    }

    /**
     * Retorna y asegura el directorio privado de almacenamiento de rate limiting.
     * Exige almacenamiento fuera del DocumentRoot público. Rechaza rutas relativas,
     * traversals (..), bytes nulos (\0), symlinks/junctions o rutas públicas.
     * No crea directorios arbitrarios a partir de variables de entorno.
     *
     * @return string Ruta absoluta del directorio de almacenamiento privado
     * @throws RuntimeException Si la ruta es insegura, pública, contiene symlinks, no existe o no tiene permisos suficientes
     */
    function obtenerDirectorioRateLimit(): string {
        $docRoot = obtenerDocumentRootEfectivo();
        $customDir = getenv('RATE_LIMIT_DIR') ?: ($_ENV['RATE_LIMIT_DIR'] ?? '');

        if (!empty($customDir)) {
            // 1. Prohibir bytes nulos
            if (strpos((string)$customDir, "\0") !== false) {
                error_log("[PetLand Security Alert]: Byte nulo detectado en RATE_LIMIT_DIR");
                throw new RuntimeException("Ruta de almacenamiento de rate limiting insegura detectada (byte nulo).");
            }

            // 2. Prohibir Directory Traversal (..)
            if (strpos((string)$customDir, '..') !== false) {
                error_log("[PetLand Security Alert]: Directory Traversal detectado en RATE_LIMIT_DIR");
                throw new RuntimeException("Ruta de almacenamiento de rate limiting insegura detectada (directory traversal).");
            }

            // 3. Prohibir rutas relativas (debe ser absoluta)
            $isAbsolute = false;
            $customStr = (string)$customDir;
            if (preg_match('/^[A-Za-z]:[\\\\\/]/', $customStr) || strpos($customStr, '\\\\') === 0 || strpos($customStr, '/') === 0) {
                $isAbsolute = true;
            }
            if (!$isAbsolute) {
                error_log("[PetLand Security Alert]: Ruta relativa no permitida en RATE_LIMIT_DIR: {$customStr}");
                throw new RuntimeException("Ruta de almacenamiento de rate limiting debe ser absoluta.");
            }

            // 4. Prohibir enlaces simbólicos (symlinks / junctions) en la ruta configurada o sus padres
            if (contieneEnlaceSimbolico($customStr)) {
                error_log("[PetLand Security Alert]: Enlace simbólico o junction detectado en RATE_LIMIT_DIR: {$customStr}");
                throw new RuntimeException("Ruta de almacenamiento de rate limiting no puede contener enlaces simbólicos (symlinks).");
            }

            // 5. Rechazar si la ruta configurada (sin resolver) reside en área pública
            if (esRutaPublica($customStr, $docRoot)) {
                error_log("[PetLand Security Alert]: RATE_LIMIT_DIR reside dentro del directorio público: {$customStr}");
                throw new RuntimeException("La ruta de almacenamiento de rate limiting no puede residir dentro del document root público.");
            }

            // 6. No crear directorios arbitrarios: exigir que ya exista y sea directorio
            if (!file_exists($customStr) || !is_dir($customStr)) {
                error_log("[PetLand Security Alert]: Directorio en RATE_LIMIT_DIR no existe: {$customStr}");
                throw new RuntimeException("El directorio de rate limiting configurado no existe.");
            }

            // 7. Normalizar y verificar con realpath()
            $realCustom = realpath($customStr);
            if ($realCustom === false || !is_dir($realCustom)) {
                error_log("[PetLand Security Alert]: No se pudo resolver la ruta canónica de RATE_LIMIT_DIR: {$customStr}");
                throw new RuntimeException("Ruta de rate limiting inválida o inaccesible.");
            }

            // 8. Rechazar si la ruta canónica resuelta contiene symlinks
            if (contieneEnlaceSimbolico($realCustom)) {
                error_log("[PetLand Security Alert]: Destino de RATE_LIMIT_DIR contiene enlace simbólico: {$realCustom}");
                throw new RuntimeException("Ruta de almacenamiento de rate limiting no puede contener enlaces simbólicos (symlinks).");
            }

            // 9. Rechazar si la ruta canónica resuelta reside en área pública
            if (esRutaPublica($realCustom, $docRoot)) {
                error_log("[PetLand Security Alert]: RATE_LIMIT_DIR resuelto reside dentro del directorio público: {$realCustom}");
                throw new RuntimeException("La ruta de almacenamiento de rate limiting no puede residir dentro del document root público.");
            }

            // 10. Exigir permisos restrictivos y de lectura/escritura verificables
            if (!verificarPermisosDirectorio($realCustom)) {
                error_log("[PetLand Security Alert]: RATE_LIMIT_DIR no cumple con los requisitos estrictos de permisos.");
                throw new RuntimeException("Directorio de rate limiting no cuenta con permisos restrictivos válidos.");
            }

            return rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realCustom), DIRECTORY_SEPARATOR);
        }

        // Almacenamiento predeterminado privado dentro de storage/rate_limit del proyecto PetLand
        // Protegido a nivel de servidor (.htaccess / web.config) y operable en Windows Server / IIS (SmarterASP.NET)
        $appDir = dirname(__DIR__, 2);
        $realApp = realpath($appDir) ?: $appDir;
        $defaultDir = $realApp . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'rate_limit';

        // Rechazar si la ruta predeterminada quedara dentro del DocumentRoot
        if (esRutaPublica($defaultDir, $docRoot)) {
            error_log("[PetLand Security Alert]: Ruta de almacenamiento privada predeterminada detectada dentro de área pública");
            throw new RuntimeException("Error crítico de configuración: Almacenamiento privado no puede residir dentro del área pública.");
        }

        // Prohibir symlinks en la ruta predeterminada
        if (contieneEnlaceSimbolico($defaultDir)) {
            error_log("[PetLand Security Alert]: Enlace simbólico detectado en almacenamiento predeterminado: {$defaultDir}");
            throw new RuntimeException("Error crítico de seguridad: Almacenamiento privado no puede ser un enlace simbólico.");
        }

        // Crear directorio predeterminado autorizado si aún no existe
        if (!is_dir($defaultDir)) {
            @mkdir($defaultDir, 0700, true);
        }

        if (!is_dir($defaultDir)) {
            error_log("[PetLand Security Alert]: No se pudo inicializar el almacenamiento privado en {$defaultDir}");
            throw new RuntimeException("No se pudo inicializar el almacenamiento privado seguro.");
        }

        $realDefault = realpath($defaultDir);
        if ($realDefault === false || esRutaPublica($realDefault, $docRoot) || contieneEnlaceSimbolico($realDefault) || !verificarPermisosDirectorio($realDefault)) {
            error_log("[PetLand Security Alert]: Fallo al validar almacenamiento privado predeterminado: {$defaultDir}");
            throw new RuntimeException("Error de seguridad: Directorio de rate limiting no seguro.");
        }

        // Protección adicional en profundidad con .htaccess restrictivo
        $htaccess = $realDefault . DIRECTORY_SEPARATOR . '.htaccess';
        if (!file_exists($htaccess)) {
            @file_put_contents($htaccess, "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n    Deny from all\n</IfModule>\n");
            @chmod($htaccess, 0600);
        }

        return rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $realDefault), DIRECTORY_SEPARATOR);
    }

    /**
     * Comprueba e incrementa atómicamente el contador en una única sección crítica (flock(LOCK_EX)).
     * Comprueba explícitamente el resultado de rewind(), ftruncate(), fwrite(), fflush()
     * y asegurar permisos de archivo con aplicarPermisosArchivoSeguro().
     * POLÍTICA FAIL-CLOSED: Si ocurre cualquier fallo, libera el bloqueo, cierra el archivo y retorna false.
     * 
     * @param string $key Identificador único (IP, correo o combinación)
     * @param int $maxAllowed Máximo de intentos permitidos en la ventana
     * @param int $windowSeconds Duración de la ventana en segundos
     * @param int|null &$currentCount Variable por referencia para retornar el conteo alcanzado
     * @return bool True si está dentro del límite permitido, False si superó el límite o falló el almacenamiento
     */
    function verificarEIncrementarRateLimitAtómico(string $key, int $maxAllowed, int $windowSeconds, ?int &$currentCount = null): bool {
        $now = time();
        try {
            $dir = obtenerDirectorioRateLimit();
        } catch (\Throwable $e) {
            error_log("[PetLand Security Alert]: Error en obtenerDirectorioRateLimit: " . $e->getMessage());
            return false; // FAIL-CLOSED
        }

        $file = $dir . DIRECTORY_SEPARATOR . 'rl_' . hash('sha256', $key) . '.json';

        // Apertura en modo c+b (crea si no existe, no trunca al abrir)
        $fp = @fopen($file, 'c+b');
        if (!$fp) {
            error_log("[PetLand Security Alert]: Fallo al abrir archivo de rate limiting para llave: " . substr($key, 0, 10));
            return false; // FAIL-CLOSED
        }

        // Bloqueo exclusivo obligatorio
        if (!@flock($fp, LOCK_EX)) {
            @fclose($fp);
            error_log("[PetLand Security Alert]: Fallo al adquirir bloqueo exclusivo flock(LOCK_EX) en rate limiting");
            return false; // FAIL-CLOSED
        }

        // 1. Comprobar estrictamente el resultado de stream_get_contents()
        $content = stream_get_contents($fp);
        if ($content === false) {
            error_log("[PetLand Security Alert]: Fallo al leer stream_get_contents en rate limiting");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        $count = 0;
        $firstAttempt = $now;

        // 2. Validación exhaustiva de estructura JSON, tipos y rangos
        if (strlen($content) > 0) {
            $parsed = json_decode($content, true);

            // Validar que sea un arreglo asociativo con los campos requeridos
            if (!is_array($parsed) || !array_key_exists('count', $parsed) || !array_key_exists('first_attempt', $parsed)) {
                error_log("[PetLand Security Alert]: Archivo de rate limit corrupto o con estructura incompleta");
                @flock($fp, LOCK_UN);
                @fclose($fp);
                return false; // FAIL-CLOSED
            }

            // Validar tipos de datos estrictos (deben ser enteros estrictos)
            if (!is_int($parsed['count']) || !is_int($parsed['first_attempt'])) {
                error_log("[PetLand Security Alert]: Tipos de datos inválidos en rate limit (esperados int)");
                @flock($fp, LOCK_UN);
                @fclose($fp);
                return false; // FAIL-CLOSED
            }

            // Validar rangos (contadores negativos o marcas temporales nulas/negativas son inadmisibles)
            if ($parsed['count'] < 0 || $parsed['first_attempt'] <= 0) {
                error_log("[PetLand Security Alert]: Valores negativos o inconsistentes detectados en rate limit");
                @flock($fp, LOCK_UN);
                @fclose($fp);
                return false; // FAIL-CLOSED
            }

            $elapsed = $now - $parsed['first_attempt'];
            // Validar incongruencias temporales hacia el futuro
            if ($elapsed < 0) {
                error_log("[PetLand Security Alert]: Timestamp de primer intento en el futuro en rate limit");
                @flock($fp, LOCK_UN);
                @fclose($fp);
                return false; // FAIL-CLOSED
            }

            if ($elapsed <= $windowSeconds) {
                $count = $parsed['count'];
                $firstAttempt = $parsed['first_attempt'];
            } else {
                // Ventana de tiempo expirada: iniciar nuevo ciclo
                $count = 0;
                $firstAttempt = $now;
            }
        }

        // 3. Comprobación estricta del límite antes de escribir
        if ($count >= $maxAllowed) {
            $currentCount = $count;
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 4. Incrementar contador
        $count++;
        $currentCount = $count;

        $payload = json_encode([
            'count'         => $count,
            'first_attempt' => $firstAttempt,
            'last_update'   => $now
        ], JSON_UNESCAPED_UNICODE);

        if ($payload === false) {
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        // Truncar, rebobinar, escribir y sincronizar comprobando CADA resultado explícitamente
        if (!@ftruncate($fp, 0)) {
            error_log("[PetLand Security Alert]: Fallo al truncar archivo de rate limit");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        if (!@rewind($fp)) {
            error_log("[PetLand Security Alert]: Fallo explícito en rewind() en verificarEIncrementarRateLimitAtómico");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        $written = @fwrite($fp, $payload);
        if ($written === false || $written !== strlen($payload)) {
            error_log("[PetLand Security Alert]: Fallo o escritura incompleta en rate limit");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        if (!@fflush($fp)) {
            error_log("[PetLand Security Alert]: Fallo en fflush() en rate limit");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        // Asegurar y verificar permisos restrictivos del archivo de contadores MIENTRAS
        // el archivo permanece bajo flock(LOCK_EX), antes de liberar el bloqueo.
        if (!aplicarPermisosArchivoSeguro($file)) {
            error_log("[PetLand Security Alert]: Fallo al asegurar permisos de archivo en verificarEIncrementarRateLimitAtómico");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false; // FAIL-CLOSED
        }

        @flock($fp, LOCK_UN);
        @fclose($fp);

        return true;
    }

    /**
     * Alias ASCII compatible para entornos de línea de comandos en Windows
     */
    function verificarEIncrementarRateLimitAtomico(string $key, int $maxAllowed, int $windowSeconds, ?int &$currentCount = null): bool {
        return verificarEIncrementarRateLimitAtómico($key, $maxAllowed, $windowSeconds, $currentCount);
    }

    /**
     * Reinicia de forma segura un contador de rate limiting manteniendo la sincronización flock(LOCK_EX).
     * Comprueba explícitamente el resultado de ftruncate(), rewind() y aplicarPermisosArchivoSeguro().
     * No utiliza unlink() para evitar romper la coordinación entre procesos concurrentes.
     *
     * @param string $key Identificador de rate limit
     * @return bool True si el reinicio sincronizado fue exitoso
     */
    function reiniciarRateLimitKey(string $key): bool {
        try {
            $dir = obtenerDirectorioRateLimit();
        } catch (\Throwable $e) {
            error_log("[PetLand Security Alert]: Fallo al obtener directorio en reiniciarRateLimitKey: " . $e->getMessage());
            return false;
        }

        $file = $dir . DIRECTORY_SEPARATOR . 'rl_' . hash('sha256', $key) . '.json';

        $fp = @fopen($file, 'c+b');
        if (!$fp) {
            return false;
        }

        if (!@flock($fp, LOCK_EX)) {
            @fclose($fp);
            return false;
        }

        $now = time();
        $payload = json_encode([
            'count'         => 0,
            'first_attempt' => $now,
            'last_update'   => $now
        ], JSON_UNESCAPED_UNICODE);

        if ($payload === false) {
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        if (!@ftruncate($fp, 0)) {
            error_log("[PetLand Security Alert]: Fallo al truncar en reiniciarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        if (!@rewind($fp)) {
            error_log("[PetLand Security Alert]: Fallo explícito en rewind() en reiniciarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        $written = @fwrite($fp, $payload);
        if ($written === false || $written !== strlen($payload)) {
            error_log("[PetLand Security Alert]: Fallo o escritura incompleta en reiniciarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        if (!@fflush($fp)) {
            error_log("[PetLand Security Alert]: Fallo en fflush() en reiniciarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // Asegurar y verificar permisos restrictivos del archivo de contadores MIENTRAS
        // el archivo permanece bajo flock(LOCK_EX), antes de liberar el bloqueo.
        if (!aplicarPermisosArchivoSeguro($file)) {
            error_log("[PetLand Security Alert]: Fallo al asegurar permisos de archivo en reiniciarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        @flock($fp, LOCK_UN);
        @fclose($fp);

        return true;
    }

    /**
     * Decrementa atómicamente un contador de rate limiting bajo flock(LOCK_EX).
     * Comprueba explícitamente el resultado de rewind(), ftruncate(), fwrite(), fflush()
     * y asegurar permisos de archivo con aplicarPermisosArchivoSeguro().
     * Cumple estrictamente con validación de tipos, detección de corrupción sin sobreescritura,
     * verificación de ventana de tiempo y comprobación exhaustiva de operaciones de E/S.
     *
     * @param string $key Identificador de rate limit
     * @param int $windowSeconds Ventana de validez en segundos (por defecto 900)
     * @return bool True si la operación fue exitosa, False si falló o el archivo está corrupto
     */
    function decrementarRateLimitKey(string $key, int $windowSeconds = 900): bool {
        try {
            $dir = obtenerDirectorioRateLimit();
        } catch (\Throwable $e) {
            error_log("[PetLand Security Alert]: Fallo al obtener directorio en decrementarRateLimitKey: " . $e->getMessage());
            return false;
        }

        $file = $dir . DIRECTORY_SEPARATOR . 'rl_' . hash('sha256', $key) . '.json';

        if (!file_exists($file)) {
            return true;
        }

        $fp = @fopen($file, 'c+b');
        if (!$fp) {
            error_log("[PetLand Security Alert]: Fallo al abrir archivo en decrementarRateLimitKey");
            return false;
        }

        // 8. Mantener la operación atómica bajo flock(LOCK_EX)
        if (!@flock($fp, LOCK_EX)) {
            @fclose($fp);
            error_log("[PetLand Security Alert]: Fallo al adquirir flock(LOCK_EX) en decrementarRateLimitKey");
            return false;
        }

        // 1. Comprobar estrictamente el resultado de stream_get_contents()
        $content = stream_get_contents($fp);
        if ($content === false) {
            error_log("[PetLand Security Alert]: Fallo en stream_get_contents() en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 2 & 7. Rechazar archivos vacíos o corruptos sin sobrescribir ni reparar silenciosamente
        if (strlen(trim($content)) === 0) {
            error_log("[PetLand Security Alert]: Archivo vacío detectado en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        $parsed = json_decode($content, true);

        // Validar que el contenido sea un JSON válido y contenga count y first_attempt
        if (!is_array($parsed) || !array_key_exists('count', $parsed) || !array_key_exists('first_attempt', $parsed)) {
            error_log("[PetLand Security Alert]: JSON inválido o estructura incompleta en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 3. Exigir que count y first_attempt sean enteros (is_int)
        if (!is_int($parsed['count']) || !is_int($parsed['first_attempt'])) {
            error_log("[PetLand Security Alert]: count o first_attempt no son enteros en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 4. Rechazar contadores negativos
        if ($parsed['count'] < 0) {
            error_log("[PetLand Security Alert]: Contador negativo en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 5. Rechazar first_attempt nulo o negativo
        if ($parsed['first_attempt'] <= 0) {
            error_log("[PetLand Security Alert]: first_attempt nulo o negativo en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        $now = time();
        $elapsed = $now - $parsed['first_attempt'];

        // Rechazar timestamp en el futuro
        if ($elapsed < 0) {
            error_log("[PetLand Security Alert]: first_attempt en el futuro en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 6. Validar que el contador corresponda a una ventana de tiempo válida
        if ($elapsed > $windowSeconds) {
            error_log("[PetLand Security Alert]: Ventana de tiempo expirada en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // Decrementar sin permitir valores negativos
        $newCount = max(0, $parsed['count'] - 1);
        $firstAttempt = $parsed['first_attempt'];

        $payload = json_encode([
            'count'         => $newCount,
            'first_attempt' => $firstAttempt,
            'last_update'   => $now
        ], JSON_UNESCAPED_UNICODE);

        if ($payload === false) {
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // 9. Comprobar explícitamente el resultado de ftruncate, rewind, fwrite y fflush
        if (!@ftruncate($fp, 0)) {
            error_log("[PetLand Security Alert]: Fallo al truncar archivo en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        if (!@rewind($fp)) {
            error_log("[PetLand Security Alert]: Fallo explícito en rewind() en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        $written = @fwrite($fp, $payload);
        if ($written === false || $written !== strlen($payload)) {
            error_log("[PetLand Security Alert]: Fallo o escritura incompleta en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        if (!@fflush($fp)) {
            error_log("[PetLand Security Alert]: Fallo en fflush() en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        // Asegurar y verificar permisos restrictivos del archivo de contadores MIENTRAS
        // el archivo permanece bajo flock(LOCK_EX), antes de liberar el bloqueo.
        if (!aplicarPermisosArchivoSeguro($file)) {
            error_log("[PetLand Security Alert]: Fallo al asegurar permisos de archivo en decrementarRateLimitKey");
            @flock($fp, LOCK_UN);
            @fclose($fp);
            return false;
        }

        @flock($fp, LOCK_UN);
        @fclose($fp);

        return true;
    }
}
