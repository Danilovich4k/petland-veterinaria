<?php
declare(strict_types=1);

/**
 * Pet Land — Helper de resolución y gestión de fotografías para mascotas.
 * Base de Datos Oficial: pet_land
 */

if (!function_exists('resolveDefaultPetPhoto')) {
    /**
     * Resuelve la fotografía representativa para una mascota según su especie y raza.
     * Si no existe coincidencia con una raza específica de referencia, devuelve la foto genérica neutral.
     */
    function resolveDefaultPetPhoto(string $especie, string $raza): string
    {
        $normalize = function (string $str): string {
            $str = function_exists('mb_strtolower') ? mb_strtolower($str, 'UTF-8') : strtolower($str);
            $unwanted = [
                'á'=>'a','é'=>'e','í'=>'i','ó'=>'o','ú'=>'u','ü'=>'u','ñ'=>'n',
                'Á'=>'a','É'=>'e','Í'=>'i','Ó'=>'o','Ú'=>'u','Ü'=>'u','Ñ'=>'n'
            ];
            $str = strtr($str, $unwanted);
            return trim(preg_replace('/[^a-z0-9 ]+/', '', $str));
        };

        $espNorm  = $normalize($especie);
        $razaNorm = $normalize($raza);

        $isFelino = (strpos($espNorm, 'felin') !== false || strpos($espNorm, 'gato') !== false);

        if ($isFelino) {
            if (strpos($razaNorm, 'siames') !== false) {
                return 'assets/images/mascotas/siames.jpg';
            }
            if (strpos($razaNorm, 'persa') !== false) {
                return 'assets/images/mascotas/persa.jpg';
            }
            if (strpos($razaNorm, 'angora') !== false) {
                return 'assets/images/mascotas/angora.jpg';
            }
            if (strpos($razaNorm, 'maine') !== false || strpos($razaNorm, 'coon') !== false) {
                return 'assets/images/mascotas/maine-coon.jpg';
            }
            if (strpos($razaNorm, 'bengal') !== false) {
                return 'assets/images/mascotas/bengali.jpg';
            }
            if (strpos($razaNorm, 'europeo') !== false || strpos($razaNorm, 'comun') !== false || strpos($razaNorm, 'domestico') !== false || strpos($razaNorm, 'shorthair') !== false) {
                return 'assets/images/mascotas/gato-europeo.jpg';
            }
            return 'assets/images/mascotas/generic-cat.jpg';
        } else {
            // Canino
            if (strpos($razaNorm, 'rottweiler') !== false) {
                return 'assets/images/mascotas/rottweiler.jpg';
            }
            if (strpos($razaNorm, 'labrador') !== false) {
                return 'assets/images/mascotas/labrador-retriever.jpg';
            }
            if (strpos($razaNorm, 'golden') !== false) {
                return 'assets/images/mascotas/golden-retriever.jpg';
            }
            if (strpos($razaNorm, 'beagle') !== false) {
                return 'assets/images/mascotas/beagle.jpg';
            }
            if (strpos($razaNorm, 'pastor') !== false || strpos($razaNorm, 'aleman') !== false || strpos($razaNorm, 'shepherd') !== false || strpos($razaNorm, 'ovejero') !== false) {
                return 'assets/images/mascotas/pastor-aleman.jpg';
            }
            if (strpos($razaNorm, 'husky') !== false || strpos($razaNorm, 'siberiano') !== false) {
                return 'assets/images/mascotas/husky.jpg';
            }
            if (strpos($razaNorm, 'boxer') !== false) {
                return 'assets/images/mascotas/boxer.jpg';
            }
            if (strpos($razaNorm, 'pomerania') !== false || strpos($razaNorm, 'pomeranian') !== false) {
                return 'assets/images/mascotas/pomerania.jpg';
            }
            if (strpos($razaNorm, 'border') !== false || strpos($razaNorm, 'collie') !== false) {
                return 'assets/images/mascotas/border-collie.jpg';
            }
            if (strpos($razaNorm, 'schnauzer') !== false) {
                return 'assets/images/mascotas/schnauzer.jpg';
            }
            if (strpos($razaNorm, 'bulldog') !== false) {
                return 'assets/images/mascotas/bulldog-frances.jpg';
            }
            if (strpos($razaNorm, 'poodle') !== false || strpos($razaNorm, 'caniche') !== false) {
                return 'assets/images/mascotas/poodle.jpg';
            }
            if (strpos($razaNorm, 'chihuahua') !== false) {
                return 'assets/images/mascotas/chihuahua.jpg';
            }
            if (strpos($razaNorm, 'dachshund') !== false || strpos($razaNorm, 'teckel') !== false || strpos($razaNorm, 'salchicha') !== false) {
                return 'assets/images/mascotas/dachshund.jpg';
            }
            if (strpos($razaNorm, 'akita') !== false) {
                return 'assets/images/mascotas/akita-inu.jpg';
            }
            if (strpos($razaNorm, 'xolo') !== false || strpos($razaNorm, 'xoloitzcuintle') !== false) {
                return 'assets/images/mascotas/xoloitzcuintle.jpg';
            }
            return 'assets/images/mascotas/generic-dog.jpg';
        }
    }
}

if (!function_exists('saveUploadedPetPhoto')) {
    /**
     * Valida y guarda de forma segura un archivo de fotografía real de mascota en img/mascotas/uploads/.
     * @param array $file Entrada de $_FILES['...']
     * @return string Ruta relativa del archivo guardado (ej. 'img/mascotas/uploads/mascota-xxx.jpg')
     * @throws RuntimeException si la validación falla
     */
    function saveUploadedPetPhoto(array $file): string
    {
        if (!isset($file['error']) || is_array($file['error'])) {
            throw new RuntimeException('Parámetros de archivo inválidos.');
        }

        switch ($file['error']) {
            case UPLOAD_ERR_OK:
                break;
            case UPLOAD_ERR_NO_FILE:
                throw new RuntimeException('No se envió ningún archivo.');
            case UPLOAD_ERR_INI_SIZE:
            case UPLOAD_ERR_FORM_SIZE:
                throw new RuntimeException('El archivo excede el tamaño máximo permitido por el servidor.');
            default:
                throw new RuntimeException('Error desconocido al subir el archivo.');
        }

        // Límite de tamaño: 5 MB (5 * 1024 * 1024 bytes)
        if ($file['size'] > 5242880) {
            throw new RuntimeException('El tamaño del archivo excede el límite máximo de 5 MB.');
        }

        // Validación estricta de tipo MIME
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($file['tmp_name']);

        $allowedMimes = [
            'image/jpeg' => 'jpg',
            'image/pjpeg' => 'jpg',
            'image/png'  => 'png',
            'image/webp' => 'webp'
        ];

        if (!isset($allowedMimes[$mime])) {
            throw new RuntimeException('Formato de imagen no permitido. Solo se aceptan JPG, JPEG, PNG y WEBP.');
        }

        $ext = $allowedMimes[$mime];

        // Validar extensión original del nombre de archivo y prevenir doble extensión (ej: foto.php.jpg)
        $origName = strtolower((string)($file['name'] ?? ''));
        $origExt  = pathinfo($origName, PATHINFO_EXTENSION);
        $validExts = ['jpg', 'jpeg', 'png', 'webp'];
        $forbiddenExtensions = ['php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'php8', 'phps', 'pht', 'phar', 'js', 'html', 'htm', 'exe', 'bat', 'cmd', 'sh', 'bash', 'pl', 'py', 'cgi', 'asp', 'aspx', 'jsp'];

        if (!in_array($origExt, $validExts, true)) {
            throw new RuntimeException('Extensión de archivo no permitida.');
        }

        $nameParts = explode('.', $origName);
        if (count($nameParts) > 2) {
            foreach (array_slice($nameParts, 0, -1) as $part) {
                if (in_array($part, $forbiddenExtensions, true)) {
                    throw new RuntimeException('Formato de archivo no permitido (doble extensión rechazada).');
                }
            }
        }

        $uploadDir = __DIR__ . '/../../assets/images/mascotas/uploads';
        if (!is_dir($uploadDir)) {
            if (!mkdir($uploadDir, 0755, true) && !is_dir($uploadDir)) {
                throw new RuntimeException('No se pudo crear el directorio canónico de subidas.');
            }
        }
        if (!is_writable($uploadDir)) {
            @chmod($uploadDir, 0755);
            if (!is_writable($uploadDir)) {
                throw new RuntimeException('El directorio canónico de subidas no tiene permisos de escritura.');
            }
        }

        // Nombre de archivo seguro y único
        $uniqueId = sprintf('mascota-%s-%s.%s', date('YmdHis'), bin2hex(random_bytes(6)), $ext);
        $destination = $uploadDir . '/' . $uniqueId;

        $saved = false;
        if (is_uploaded_file($file['tmp_name'])) {
            $saved = move_uploaded_file($file['tmp_name'], $destination);
        }
        if (!$saved) {
            $saved = copy($file['tmp_name'], $destination);
        }

        if (!$saved || !file_exists($destination) || filesize($destination) === 0) {
            if (file_exists($destination)) {
                @unlink($destination);
            }
            throw new RuntimeException('Error al guardar la fotografía en el servidor.');
        }

        return 'assets/images/mascotas/uploads/' . $uniqueId;
    }
}

if (!function_exists('normalizePetPhotoUrl')) {
    /**
     * Normaliza cualquier ruta de fotografía de mascota (histórica o moderna) hacia su ubicación canónica.
     * Soporta rutas almacenadas en base de datos como img/mascotas/uploads/... resolviendo su equivalente
     * moderno en assets/images/mascotas/uploads/... si el archivo existe.
     * Rechaza traversal (..), protocolos externos y rutas no autorizadas, aplicando fallbacks seguros.
     *
     * @param string|null $fotoUrl Ruta de la fotografía a normalizar
     * @param string $especie Especie para resolución de fallback
     * @param string $raza Raza para resolución de fallback
     * @return string Ruta normalizada y verificada
     */
    function normalizePetPhotoUrl(?string $fotoUrl, string $especie = '', string $raza = ''): string
    {
        $url = trim((string)$fotoUrl);
        if ($url === '') {
            return resolveDefaultPetPhoto($especie, $raza);
        }

        // Rechazar traversal, bytes nulos y esquemas externos no autorizados
        if (
            strpos($url, '..') !== false ||
            strpos($url, "\0") !== false ||
            preg_match('#^[a-z]+://#i', $url) ||
            preg_match('/[<>"\x27`|?*]/', $url)
        ) {
            return resolveDefaultPetPhoto($especie, $raza);
        }

        $baseDir = realpath(__DIR__ . '/../../');
        if ($baseDir === false) {
            $baseDir = dirname(__DIR__, 2);
        }

        // Caso 1: Ruta moderna canónica en assets/images/mascotas/uploads/
        if (strpos($url, 'assets/images/mascotas/uploads/') === 0) {
            $filePath = $baseDir . '/' . $url;
            if (file_exists($filePath) && is_file($filePath)) {
                return $url;
            }
        }

        // Caso 2: Ruta histórica en img/mascotas/uploads/ (ej: Thor #1)
        if (strpos($url, 'img/mascotas/uploads/') === 0) {
            $filename = basename($url);
            $canonicalModern = 'assets/images/mascotas/uploads/' . $filename;
            if (file_exists($baseDir . '/' . $canonicalModern) && is_file($baseDir . '/' . $canonicalModern)) {
                return $canonicalModern;
            }
            // Si no existe aún en assets pero sí en img/mascotas/uploads/, respetar histórica sin romper
            $legacyPath = $baseDir . '/' . $url;
            if (file_exists($legacyPath) && is_file($legacyPath)) {
                return $url;
            }
        }

        // Caso 3: Ruta histórica de raza en img/mascotas/ (ej: img/mascotas/pastor-aleman.jpg)
        if (strpos($url, 'img/mascotas/') === 0 && strpos($url, 'uploads/') === false) {
            $breedModern = str_replace('img/mascotas/', 'assets/images/mascotas/', $url);
            if (file_exists($baseDir . '/' . $breedModern) && is_file($baseDir . '/' . $breedModern)) {
                return $breedModern;
            }
        }

        // Caso 4: Ruta directa de raza en assets/images/mascotas/
        if (strpos($url, 'assets/images/mascotas/') === 0) {
            $breedPath = $baseDir . '/' . $url;
            if (file_exists($breedPath) && is_file($breedPath)) {
                return $url;
            }
        }

        // Fallback por defecto según especie y raza
        return resolveDefaultPetPhoto($especie, $raza);
    }
}
