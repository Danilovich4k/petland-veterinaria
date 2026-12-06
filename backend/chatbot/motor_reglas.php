<?php
declare(strict_types=1);

/**
 * Pet Land — Motor Determinístico de Reglas e Intenciones para Chatbot Local
 *
 * Este módulo opera al 100% de manera local y determinística en PHP.
 * NO utiliza ni requiere ninguna API externa ni servicio de IA de pago.
 *
 * Funcionalidades:
 * 1. Normalización léxica y fonética (minúsculas, eliminación de tildes, signos, modismos).
 * 2. Matriz completa de intenciones (saludo, despedida, agendamiento, horarios, ubicación,
 *    contacto, servicios, precios, urgencias, especialidades, información general,
 *    agradecimiento, ayuda, consulta médica segura).
 * 3. Detección multivariante de frases y scoring ponderado por palabras clave.
 * 4. Manejo de contexto temporal de conversación previa.
 */

// Polyfills de funciones mb_ para entornos PHP sin extensión mbstring cargada
if (!function_exists('mb_strtolower')) {
    function mb_strtolower(string $str, string $encoding = 'UTF-8'): string {
        return strtolower($str);
    }
}
if (!function_exists('mb_strlen')) {
    function mb_strlen(string $str, string $encoding = 'UTF-8'): int {
        return strlen($str);
    }
}
if (!function_exists('mb_substr')) {
    function mb_substr(string $string, int $start, ?int $length = null, string $encoding = 'UTF-8'): string {
        return $length === null ? substr($string, $start) : substr($string, $start, $length);
    }
}

// Constantes de Intenciones Canónicas
const INTENT_SALUDO                = 'INTENT_SALUDO';
const INTENT_DESPEDIDA             = 'INTENT_DESPEDIDA';
const INTENT_AGRADECIMIENTO         = 'INTENT_AGRADECIMIENTO';
const INTENT_AYUDA                 = 'INTENT_AYUDA';
const INTENT_AGENDAMIENTO          = 'INTENT_AGENDAMIENTO';
const INTENT_HORARIOS              = 'INTENT_HORARIOS';
const INTENT_HORARIOS_ATENCION     = 'INTENT_HORARIOS_ATENCION';
const INTENT_UBICACION             = 'INTENT_UBICACION';
const INTENT_CONTACTO              = 'INTENT_CONTACTO';
const INTENT_SERVICIOS             = 'INTENT_SERVICIOS';
const INTENT_SERVICIOS_PRECIOS     = 'INTENT_SERVICIOS_PRECIOS';
const INTENT_PRECIOS               = 'INTENT_PRECIOS';
const INTENT_URGENCIAS             = 'INTENT_URGENCIAS';
const INTENT_URGENCIAS_CONTACTO    = 'INTENT_URGENCIAS_CONTACTO';
const INTENT_ESPECIALIDADES        = 'INTENT_ESPECIALIDADES';
const INTENT_EQUIPO_MEDICO         = 'INTENT_EQUIPO_MEDICO';
const INTENT_INFORMACION_GENERAL   = 'INTENT_INFORMACION_GENERAL';
const INTENT_FAQ_PREVENTIVA        = 'INTENT_FAQ_PREVENTIVA';
const INTENT_CONSULTA_MEDICA       = 'INTENT_CONSULTA_MEDICA';
const INTENT_CLIENTE_MIS_CITAS     = 'INTENT_CLIENTE_MIS_CITAS';
const INTENT_CONTEXTUAL_AFIRMACION = 'INTENT_CONTEXTUAL_AFIRMACION';
const INTENT_CONTEXTUAL_NEGACION   = 'INTENT_CONTEXTUAL_NEGACION';
const INTENT_FALLBACK              = 'INTENT_FALLBACK';

/**
 * Normaliza un texto de entrada:
 * - Convierte a minúsculas UTF-8.
 * - Reemplaza vocales con tildes, diéresis y caracteres especiales.
 * - Traduce modismos, abreviaciones y errores de tipeo comunes en lenguaje coloquial.
 * - Elimina signos de puntuación e interpolaciones no alfanuméricas.
 * - Normaliza secuencias de espacios en blanco.
 *
 * @param string $texto Texto original del usuario
 * @return string Texto normalizado limpio
 */
function normalizarTexto(string $texto): string {
    // 1. Sanitizar caracteres de control y pasar a minúsculas
    $str = mb_strtolower(trim($texto), 'UTF-8');

    // 2. Mapa explícito de sustitución de diacríticos y caracteres latinos
    $mapaTildes = [
        'á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u',
        'à' => 'a', 'è' => 'e', 'ì' => 'i', 'ò' => 'o', 'ù' => 'u',
        'ä' => 'a', 'ë' => 'e', 'ï' => 'i', 'ö' => 'o', 'ü' => 'u',
        'â' => 'a', 'ê' => 'e', 'î' => 'i', 'ô' => 'o', 'û' => 'u',
        'ñ' => 'n', 'ç' => 'c'
    ];
    $str = strtr($str, $mapaTildes);

    // 3. Normalizar expresiones coloquiales, modismos chilenos y abreviaciones comunes de chat
    $reemplazosColoquiales = [
        '/\bxq\b/u'             => 'por que',
        '/\bx que\b/u'          => 'por que',
        '/\bxfa\b/u'            => 'por favor',
        '/\bporfa\b/u'          => 'por favor',
        '/\bporfi\b/u'          => 'por favor',
        '/\bkiero\b/u'          => 'quiero',
        '/\bqiero\b/u'          => 'quiero',
        '/\bq\b/u'              => 'que',
        '/\bk\b/u'              => 'que',
        '/\bpal\b/u'            => 'para el',
        '/\bpa\b/u'             => 'para',
        '/\btbn\b/u'            => 'tambien',
        '/\btmb\b/u'            => 'tambien',
        '/\bdoc\b/u'            => 'doctor',
        '/\bdoctores\b/u'       => 'veterinarios',
        '/\bvet\b/u'            => 'veterinario',
        '/\bvets\b/u'           => 'veterinarios',
        '/\bpeludito\b/u'       => 'mascota',
        '/\bpeluditos\b/u'      => 'mascotas',
        '/\bperrito\b/u'        => 'perro',
        '/\bgatito\b/u'         => 'gato',
        '/\bmichi\b/u'          => 'gato',
        '/\bmichis\b/u'         => 'gatos',
        '/\bklip\b/u'           => 'chip',
        '/\bpuentealto\b/u'     => 'puente alto',
        '/\bcuantocuesta\b/u'   => 'cuanto cuesta',
        '/\bcuantosale\b/u'     => 'cuanto sale',
        '/\bpedirhora\b/u'      => 'pedir hora',
        '/\bagendarcita\b/u'    => 'agendar cita',
        '/\bmishoras\b/u'       => 'mis horas',
        '/\bmiscitas\b/u'       => 'mis citas'
    ];

    $str = preg_replace(array_keys($reemplazosColoquiales), array_values($reemplazosColoquiales), $str) ?? $str;

    // 4. Eliminar toda puntuación y caracteres especiales no alfanuméricos
    $str = preg_replace('/[^a-z0-9\s]/u', ' ', $str) ?? $str;

    // 5. Reducir múltiples espacios a uno solo
    $str = trim(preg_replace('/\s+/', ' ', $str) ?? '');

    return $str;
}

/**
 * Retorna la matriz de definición de intenciones, patrones y pesos de coincidencia.
 *
 * @return array<string, array{peso_base: int, frases_exactas: string[], palabras_clave: array<string, int>, patrones_regex: string[]}>
 */
function obtenerMatrizIntenciones(): array {
    return [
        // ── 1. SALUDOS ───────────────────────────────────────────────────────
        INTENT_SALUDO => [
            'peso_base' => 10,
            'frases_exactas' => [
                'hola', 'hola buenas', 'buenos dias', 'buenas tardes', 'buenas noches',
                'hola pet land', 'hola asistente', 'buenas', 'que tal', 'hola que tal',
                'hey', 'saludos', 'hola doctor', 'hola doc', 'buen dia'
            ],
            'palabras_clave' => [
                'hola'          => 10,
                'buenos dias'   => 10,
                'buenas tardes' => 10,
                'buenas noches' => 10,
                'buen dia'      => 9,
                'saludos'       => 7,
                'que tal'       => 7,
                'hey'           => 6
            ],
            'patrones_regex' => [
                '/^(hola|buenos? dias?|buenas? tardes?|buenas? noches?|buenas?|que tal|hey|saludos)\b/u'
            ]
        ],

        // ── 2. DESPEDIDAS ────────────────────────────────────────────────────
        INTENT_DESPEDIDA => [
            'peso_base' => 9,
            'frases_exactas' => [
                'chao', 'adios', 'hasta luego', 'nos vemos', 'hasta pronto',
                'que tengas buen dia', 'que este bien', 'me retiro', 'chao gracias',
                'adios gracias', 'hasta la proxima'
            ],
            'palabras_clave' => [
                'chao'          => 10,
                'adios'         => 10,
                'hasta luego'   => 10,
                'hasta pronto'  => 9,
                'nos vemos'     => 9,
                'hasta la proxima' => 9
            ],
            'patrones_regex' => [
                '/^(chao|adios|hasta luego|hasta pronto|nos vemos)\b/u'
            ]
        ],

        // ── 3. AGRADECIMIENTOS ───────────────────────────────────────────────
        INTENT_AGRADECIMIENTO => [
            'peso_base' => 9,
            'frases_exactas' => [
                'gracias', 'muchas gracias', 'te lo agradezco', 'muy amable',
                'excelente gracias', 'genial gracias', 'perfecto gracias',
                'vale gracias', 'muchas gracias por la ayuda', 'agradecido'
            ],
            'palabras_clave' => [
                'gracias'       => 10,
                'muchas gracias'=> 10,
                'agradezco'     => 9,
                'agradecida'    => 9,
                'agradecido'    => 9,
                'muy amable'    => 9
            ],
            'patrones_regex' => [
                '/^(muchas gracias|gracias|te lo agradezco|agradecido|muy amable)\b/u'
            ]
        ],

        // ── 4. AYUDA / INFORMACIÓN GENERAL ───────────────────────────────────
        INTENT_AYUDA => [
            'peso_base' => 8,
            'frases_exactas' => [
                'ayuda', 'necesito ayuda', 'que puedes hacer', 'en que me puedes ayudar',
                'como funciona', 'cuales son tus opciones', 'menu', 'opciones'
            ],
            'palabras_clave' => [
                'ayuda'         => 9,
                'ayudame'       => 9,
                'orientame'     => 8,
                'orientacion'   => 8,
                'opciones'      => 7,
                'menu'          => 7
            ],
            'patrones_regex' => [
                '/\b(necesito|puedes|dar)?\s*(ayuda|orientacion|menu|opciones)\b/u'
            ]
        ],

        // ── 5. URGENCIAS Y EMERGENCIAS CRÍTICAS ─────────────────────────────
        INTENT_URGENCIAS => [
            'peso_base' => 12,
            'frases_exactas' => [
                'es una emergencia',
                'tengo una urgencia',
                'necesito una urgencia',
                'atencion de urgencia',
                'urgencia veterinaria',
                'urgencias veterinarias',
                'mi mascota necesita atencion urgente',
                'urgencias 24 horas',
                'urgencia 24 7',
                'emergencia veterinaria',
                'puedo reservar una urgencia',
                'puedo agendar una urgencia',
                'reservar una urgencia',
                'agendar urgencia',
                'reservar urgencia',
                'pedir hora de urgencia'
            ],
            'palabras_clave' => [
                'urgencia'      => 10,
                'urgencias'     => 10,
                'emergencia'    => 10,
                'emergencias'   => 10,
                'urgente'       => 9,
                'grave'         => 9,
                'muriendo'      => 10,
                'atropellaron'  => 10,
                'atropello'     => 9,
                'intoxicado'    => 9,
                'envenenado'    => 9,
                'sangrando'     => 9,
                'convulsion'    => 9,
                'convulsionando'=> 10,
                'ahogandose'    => 10,
                'accidente'     => 8,
                '24 7'          => 8,
                '24 horas'      => 8,
                'reservar una urgencia' => 11,
                'agendar urgencia'      => 11,
                'reservar urgencia'     => 11
            ],
            'patrones_regex' => [
                '/\b(urgencia|emergencia|urgente|grave|atropellad[oa]|intoxicad[oa]|sangrando|convulsion(ando)?)\b/u'
            ]
        ],

        // ── 6. CONSULTAS MÉDICAS, MEDICAMENTOS Y SÍNTOMAS (Aviso Seguro) ────
        INTENT_CONSULTA_MEDICA => [
            'peso_base' => 12,
            'frases_exactas' => [
                'puedo darle ibuprofeno a mi gato',
                'puedo darle ibuprofeno a mi perro',
                'le puedo dar ibuprofeno a mi gato',
                'le puedo dar ibuprofeno a mi perro',
                'puedo darle ibuprofeno',
                'le puedo dar ibuprofeno',
                'puedo darle paracetamol a mi gato',
                'puedo darle paracetamol a mi perro',
                'le puedo dar paracetamol a mi gato',
                'le puedo dar paracetamol a mi perro',
                'puedo darle paracetamol',
                'le puedo dar paracetamol',
                'puedo darle aspirina a mi gato',
                'puedo darle aspirina a mi perro',
                'le puedo dar aspirina',
                'puedo darle aspirina',
                'medicamentos humanos',
                'medicamentos humanos para mascotas',
                'medicina humana para perros',
                'medicina humana para gatos',
                'puedo darle medicina humana',
                'puedo darle medicamentos humanos',
                'que medicamento darle',
                'que medicamento le doy',
                'que medicamento le puedo dar',
                'que medicamento le puedo dar a mi perro',
                'que medicamento le puedo dar a mi gato',
                'que remedio le puedo dar',
                'que remedio le doy',
                'que dosis darle',
                'que dosis le doy',
                'cuanta dosis le doy',
                'puedo darle remedios',
                'puedo darle remedio',
                'analgesicos para perros o gatos',
                'analgesicos para perros',
                'analgesicos para gatos',
                'analgesico para perros',
                'analgesico para gatos',
                'remedios caseros para mascotas',
                'remedios caseros para perros',
                'remedios caseros para gatos',
                'remedios caseros',
                'remedio casero',
                'mi gato tomo ibuprofeno',
                'mi perro tomo paracetamol',
                'mi gato comio ibuprofeno',
                'mi perro comio paracetamol',
                'mi mascota ingirio medicamentos',
                'mi perro ingirio medicamentos',
                'mi gato ingirio medicamentos',
                'mi perro esta enfermo',
                'mi gato esta enfermo',
                'que le doy para el dolor',
                'mi perro vomito',
                'mi gato tiene diarrea',
                'que hago si mi perro no come',
                'le duele la pata'
            ],
            'palabras_clave' => [
                'ibuprofeno'                 => 16,
                'paracetamol'                => 16,
                'aspirina'                   => 16,
                'ketoprofeno'                => 16,
                'tramadol'                   => 16,
                'medicamento'                => 12,
                'medicamentos'               => 12,
                'medicina'                   => 12,
                'medicinas'                  => 12,
                'remedio'                    => 12,
                'remedios'                   => 12,
                'dosis'                      => 12,
                'analgesico'                 => 12,
                'analgesicos'                => 12,
                'antiinflamatorio'           => 12,
                'antiinflamatorios'          => 12,
                'medicamento humano'         => 16,
                'medicamentos humanos'       => 16,
                'medicina humana'            => 16,
                'medicinas humanas'          => 16,
                'remedio casero'             => 14,
                'remedios caseros'           => 14,
                'automedicacion'             => 14,
                'intoxicacion'               => 14,
                'envenenamiento'             => 14,
                'vomito'                     => 8,
                'vomitando'                  => 8,
                'diarrea'                    => 8,
                'fiebre'                     => 8,
                'dolor'                      => 7,
                'pastilla'                   => 9,
                'pastillas'                  => 9,
                'recetar'                    => 10,
                'receta'                     => 9,
                'sintomas'                   => 8,
                'enfermo'                    => 7,
                'enferma'                    => 7,
                'no come'                    => 8,
                'decaido'                    => 8,
                'decaida'                    => 8,
                'cojeando'                   => 8
            ],
            'patrones_regex' => [
                '/\b(ibuprofeno|paracetamol|aspirina|ketoprofeno|tramadol)\b/u',
                '/\b(medicamentos?|medicinas?|remedios?)\s+human[oa]s?\b/u',
                '/\b(puedo\s+dar(le)?|que\s+(le\s+)?doy|que\s+medicamento|que\s+remedio|que\s+dosis|cuanta\s+dosis)\b.*\b(ibuprofeno|paracetamol|aspirina|analgesico|medicamento|remedio|medicina|pastilla|gotas)\b/u',
                '/\b(mi\s+(gato|perro|mascota)|el\s+(gato|perro))\s+(tomo|comio|ingirio|trago|se\s+comio|se\s+tomo|se\s+trago)\b/u',
                '/\b(remedios?\s+caseros?|analgesicos?)\b.*\b(perro|gato|mascota)s?\b/u',
                '/\b(que le doy|que remedio|puedo dar(le)?|recetar?|dosis)\b/u',
                '/\b(mi (perro|gato|mascota))\b.*\b(vomit(o|ando)|diarrea|fiebre|enferm[oa]|no come|decaid[oa]|cojea)\b/u'
            ]
        ],

        // ── 7. UBICACIÓN Y CÓMO LLEGAR ───────────────────────────────────────
        INTENT_UBICACION => [
            'peso_base' => 9,
            'frases_exactas' => [
                'donde estan',
                'donde estan ubicados',
                'donde quedan',
                'donde queda pet land',
                'donde queda la clinica',
                'donde esta la clinica',
                'donde atienden',
                'como llego',
                'como llegar',
                'cual es la direccion',
                'direccion de la clinica',
                'en que calle estan',
                'donde esta ubicada la clinica',
                'donde estan en puente alto'
            ],
            'palabras_clave' => [
                'direccion'     => 9,
                'ubicacion'     => 9,
                'ubicados'      => 9,
                'ubicada'       => 8,
                'donde estan'   => 9,
                'donde queda'   => 9,
                'donde'         => 5,
                'como llego'    => 9,
                'como llegar'   => 9,
                'llegar'        => 6,
                'mapa'          => 7,
                'concha y toro' => 8,
                'puente alto'   => 7,
                'sucursal'      => 7,
                'calle'         => 6
            ],
            'patrones_regex' => [
                '/\b(donde|como llegar|ubicad[oa]s?|direccion)\b.*\b(clinica|pet land|puente alto|concha)\b/u',
                '/\b(donde|como)\b.*\b(estan?|queda|lleg(ar|o))\b/u'
            ]
        ],

        // ── 8. CONTACTO DIRECTO ──────────────────────────────────────────────
        INTENT_CONTACTO => [
            'peso_base' => 8,
            'frases_exactas' => [
                'telefono de contacto',
                'telefono de urgencias',
                'cual es el telefono',
                'numero de telefono',
                'tienen whatsapp',
                'como los contacto',
                'numero de contacto',
                'fono de la clinica',
                'como contactar',
                'cual es el correo',
                'cual es su correo',
                'tienen correo',
                'correo de contacto',
                'correo electronico',
                'cual es el email',
                'direccion de correo'
            ],
            'palabras_clave' => [
                'telefono'      => 9,
                'fono'          => 9,
                'celular'       => 8,
                'whatsapp'      => 9,
                'contacto'      => 8,
                'contactar'     => 8,
                'llamar'        => 8,
                'numero'        => 6,
                'correo'        => 10,
                'email'         => 10,
                'mail'          => 9,
                'correo electronico' => 10
            ],
            'patrones_regex' => [
                '/\b(telefono|fono|celular|whatsapp|contacto|llamar)\b.*\b(clinica|atencion|urgencia|pet land)\b/u'
            ]
        ],

        // ── 9. AGENDAMIENTO DE CITAS ─────────────────────────────────────────
        INTENT_AGENDAMIENTO => [
            'peso_base' => 8,
            'frases_exactas' => [
                'como agendo una hora',
                'como agendo',
                'como puedo agendar',
                'como agendar una hora',
                'como agendar',
                'donde puedo pedir hora',
                'donde puedo agendar',
                'donde agendar',
                'donde pedir hora',
                'quiero agendar una hora',
                'quiero agendar',
                'quiero pedir hora',
                'quiero reservar una cita',
                'quiero reservar una hora',
                'quiero reservar',
                'necesito agendar una cita',
                'necesito agendar una hora',
                'necesito agendar',
                'necesito reservar una hora',
                'necesito reservar una cita',
                'necesito reservar',
                'necesito una hora',
                'necesito una cita',
                'como reservo una hora',
                'como reservo',
                'como reservar una cita',
                'como reservar una hora',
                'sacar hora de atencion',
                'solicitar una hora medica',
                'agendar cita',
                'pedir una cita',
                'reservar un turno',
                'reservar hora'
            ],
            'palabras_clave' => [
                'agendar'        => 9,
                'agendo'         => 9,
                'agendas'        => 9,
                'agendamos'      => 9,
                'agende'         => 8,
                'agenden'        => 8,
                'agendamiento'   => 9,
                'agendame'       => 8,
                'reservar'       => 8,
                'reservo'        => 8,
                'reservas'       => 8,
                'reserva'        => 8,
                'reservacion'    => 8,
                'pedir hora'     => 9,
                'pido hora'      => 9,
                'pedir cita'     => 9,
                'pido cita'      => 9,
                'sacar hora'     => 9,
                'saco hora'      => 9,
                'sacar cita'     => 9,
                'solicitar hora' => 9,
                'tomar hora'     => 8,
                'cita'           => 6,
                'citas'          => 6,
                'turno'          => 6
            ],
            'patrones_regex' => [
                '/\b(como|donde|puedo|quiero|deseo|necesito|solicito|busco)\b.*\b(agend(ar|o|as|amos|e|en|ame)?|reserv(ar|o|as|amos|e|en)?|ped(ir|o|es|imos)?|sac(ar|o|as|amos)?|solicit(ar|o|as|amos)?|tom(ar|o|as|amos)?)\b/u',
                '/\b(agend(ar|o|as|amos|e|en|ame)?|reserv(ar|o|as|amos|e|en)?|ped(ir|o|es|imos)?|sac(ar|o|as|amos)?|solicit(ar|o|as|amos)?)\b.*\b(hora|cita|turno|atencion)\b/u'
            ]
        ],

        // ── 10. PRECIOS Y ARANCELES ──────────────────────────────────────────
        INTENT_PRECIOS => [
            'peso_base' => 8,
            'frases_exactas' => [
                'cuanto cuesta',
                'cuanto cuesta una consulta',
                'cuanto cuesta la atencion',
                'cuanto sale la consulta',
                'cuanto sale la vacuna',
                'precios de las consultas',
                'lista de precios',
                'valores de atencion',
                'cuales son los precios',
                'aranceles de la clinica',
                'cuanto vale',
                'cuanto cuesta el control preventivo',
                'precio del control preventivo',
                'valor del control preventivo',
                'cuanto cuesta una ecografia',
                'precio de la ecografia',
                'cuanto cuesta la limpieza dental',
                'precio de limpieza dental',
                'cuanto cuesta la cirugia',
                'precio de la cirugia',
                'precio de esterilizacion',
                'cuanto cuesta la esterilizacion',
                'cuanto cuesta la consulta de especialidad'
            ],
            'palabras_clave' => [
                'precio'        => 9,
                'precios'       => 9,
                'costo'         => 9,
                'costos'        => 9,
                'valor'         => 9,
                'valores'       => 9,
                'cuanto cuesta' => 10,
                'cuanto sale'   => 10,
                'cuanto vale'   => 10,
                'arancel'       => 8,
                'aranceles'     => 8,
                'tarifa'        => 8,
                'tarifas'       => 8,
                'control preventivo' => 9,
                'ecografia'     => 8,
                'limpieza dental' => 8,
                'esterilizacion'=> 8
            ],
            'patrones_regex' => [
                '/\b(cuanto|cual(es)?)\b.*\b(cuesta|sale|vale|precio|costo|arancel|tarifa|valor)\b/u',
                '/\b(precios?|valores?|costos?|aranceles?)\b.*\b(consulta|vacuna|control|urgencia|atencion)\b/u'
            ]
        ],

        // ── 11. SERVICIOS Y PRESTACIONES ─────────────────────────────────────
        INTENT_SERVICIOS => [
            'peso_base' => 8,
            'frases_exactas' => [
                'que servicios tienen',
                'que servicios ofrecen',
                'cuales son sus servicios',
                'catalogo de servicios',
                'que atenciones realizan',
                'hacen cirugias',
                'tienen vacunas',
                'hacen desparasitacion',
                'hacen ecografias',
                'hacen radiografias'
            ],
            'palabras_clave' => [
                'servicio'      => 9,
                'servicios'     => 9,
                'ofrecen'       => 7,
                'tienen'        => 5,
                'prestaciones'  => 8,
                'consulta'      => 7,
                'vacunacion'    => 7,
                'vacuna'        => 6,
                'vacunas'       => 6,
                'desparasitacion'=>7,
                'desparasitar'  => 6,
                'control'       => 5,
                'cirugia'       => 8,
                'esterilizacion'=> 8,
                'castracion'    => 8,
                'limpieza'      => 6,
                'ecografia'     => 8,
                'radiografia'   => 8
            ],
            'patrones_regex' => [
                '/\b(que|cuales)\b.*\b(servicio|servicios|prestacion|atenciones|procedimientos)\b/u',
                '/\b(tienen|hacen|realizan)\b.*\b(vacuna|cirugia|ecografia|control|desparasitacion)\b/u'
            ]
        ],

        // ── 12. HORARIOS DE ATENCIÓN ─────────────────────────────────────────
        INTENT_HORARIOS => [
            'peso_base' => 8,
            'frases_exactas' => [
                'cual es el horario',
                'que horario tienen',
                'cual es el horario de atencion',
                'estan abiertos',
                'esta abierto',
                'a que hora abren',
                'a que hora cierran',
                'atienden hoy',
                'atienden los domingos',
                'atienden feriados',
                'dias de atencion',
                'que veterinario esta disponible el domingo',
                'quien atiende el domingo',
                'veterinario disponible el domingo',
                'veterinario de turno el domingo',
                'atienden domingo',
                'abren domingo',
                'horario domingo'
            ],
            'palabras_clave' => [
                'horario'       => 10,
                'horarios'      => 10,
                'hora de atencion'=> 10,
                'abren'         => 8,
                'abierto'       => 8,
                'abierta'       => 8,
                'cierran'       => 8,
                'cerrado'       => 7,
                'atencion'      => 5,
                'atienden'      => 6,
                'domingo'       => 8,
                'domingos'      => 8,
                'sabado'        => 6,
                'sabados'       => 6,
                'festivo'       => 6,
                'festivos'      => 6,
                'feriado'       => 6,
                'feriados'      => 6,
                'veterinario disponible el domingo' => 11,
                'disponible el domingo' => 10,
                'atienden domingo' => 9
            ],
            'patrones_regex' => [
                '/\b(cual|que)\b.*\b(horario|hora de atencion)\b/u',
                '/\b(estan?|esta)\b.*\b(abiert[oa]s?|cerrad[oa]s?)\b/u',
                '/\ba que hora\b.*\b(abren|cierran|atienden)\b/u',
                '/\batienden\b.*\b(hoy|domingos?|sabados?|feriados?)\b/u'
            ]
        ],

        // ── 13. ESPECIALIDADES Y EQUIPO MÉDICO ───────────────────────────────
        INTENT_ESPECIALIDADES => [
            'peso_base' => 7,
            'frases_exactas' => [
                'que veterinarios tienen',
                'que veterinarios trabajan ahi',
                'quienes atienden',
                'quien atiende',
                'quienes son los veterinarios',
                'equipo medico de pet land',
                'doctores disponibles',
                'especialidades medicas',
                'especialistas',
                'quien realiza cirugias',
                'quien hace cirugias',
                'quien opera',
                'quien realiza ecografias',
                'quien hace ecografias',
                'quien atiende dermatologia',
                'quien ve dermatologia',
                'quien atiende neurologia',
                'quien ve neurologia',
                'quien hace limpieza dental',
                'quien atiende medicina felina',
                'quien ve gatos',
                'quien atiende gatos'
            ],
            'palabras_clave' => [
                'veterinario'   => 8,
                'veterinarios'  => 8,
                'veterinaria'   => 7,
                'doctor'        => 7,
                'doctores'      => 7,
                'doctora'       => 7,
                'medico'        => 7,
                'medicos'       => 7,
                'especialista'  => 9,
                'especialistas' => 9,
                'especialidad'  => 8,
                'especialidades'=> 8,
                'profesional'   => 7,
                'profesionales' => 7,
                'staff'         => 7,
                'munoz'         => 8,
                'herrera'       => 8,
                'morales'       => 8,
                'silva'         => 8,
                'fuentes'       => 8,
                'rojas'         => 8,
                'valentina'     => 8,
                'matias'        => 8,
                'nicolas'       => 8,
                'cirugia'       => 8,
                'cirugias'      => 8,
                'cirujano'      => 9,
                'ecografia'     => 8,
                'ecografias'    => 8,
                'dermatologia'  => 9,
                'neurologia'    => 9,
                'dental'        => 8,
                'felina'        => 8
            ],
            'patrones_regex' => [
                '/\b(quien|quienes|cuales)\b.*\b(atienden?|veterinari[oa]s?|doctores?|medicos?|profesionales?)\b/u',
                '/\b(equipo|staff)\b.*\b(medico|veterinario|profesional)\b/u',
                '/\b(que|cuales)\b.*\b(especialistas?|especialidades?)\b/u'
            ]
        ],

        // ── 14. INFORMACIÓN GENERAL Y CUIDADOS PREVENTIVOS ────────────────────
        INTENT_INFORMACION_GENERAL => [
            'peso_base' => 6,
            'frases_exactas' => [
                'que es pet land',
                'informacion de la clinica',
                'cuidados preventivos',
                'cada cuanto vacunar a mi perro',
                'cuando vacunar a mi gato',
                'que vacunas necesita un cachorro',
                'chip obligatorio',
                'ley cholito',
                'como desparasitar a mi mascota',
                'calendario de vacunacion',
                'que vacunas son obligatorias'
            ],
            'palabras_clave' => [
                'microchip'     => 9,
                'chip'          => 8,
                'ley cholito'   => 9,
                'tenencia'      => 7,
                'responsable'   => 7,
                'registro'      => 6,
                'antirrabica'   => 8,
                'rabia'         => 7,
                'octuple'       => 8,
                'sextuple'      => 8,
                'triple felina' => 8,
                'leucemia'      => 8,
                'cachorro'      => 6,
                'cachorros'     => 6,
                'gatitos'       => 6,
                'desparasitacion interna'=> 8,
                'desparasitacion externa'=> 8,
                'pulgas'        => 7,
                'garrapatas'    => 7,
                'filosofia'     => 7,
                'japonesa'      => 6
            ],
            'patrones_regex' => [
                '/\b(cada cuanto|cuando|como)\b.*\b(vacunar|desparasitar|poner chip|implantar)\b/u',
                '/\b(vacunas?|calendario|vacunacion)\b.*\b(cachorro|gatito|perro|gato|obligatoria)\b/u',
                '/\b(ley cholito|microchip|chip obligatorio|registro nacional)\b/u'
            ]
        ],

        // ── 15. RESPUESTA CONTEXTUAL: AFIRMACIÓN ──────────────────────────────
        INTENT_CONTEXTUAL_AFIRMACION => [
            'peso_base' => 10,
            'frases_exactas' => [
                'si', 'claro', 'por favor', 'dale', 'bueno', 'ok', 'vale',
                'me interesa', 'porfa', 'si por favor', 'si claro', 'claro que si',
                'si me gustaria', 'si quiero'
            ],
            'palabras_clave' => [
                'si'            => 10,
                'claro'         => 9,
                'por favor'     => 9,
                'dale'          => 9,
                'bueno'         => 8,
                'ok'            => 8,
                'vale'          => 8,
                'me interesa'   => 9
            ],
            'patrones_regex' => [
                '/^(si|claro|por favor|dale|bueno|ok|vale|me interesa|porfa)\b/u'
            ]
        ],

        // ── 16. RESPUESTA CONTEXTUAL: NEGACIÓN ────────────────────────────────
        INTENT_CONTEXTUAL_NEGACION => [
            'peso_base' => 10,
            'frases_exactas' => [
                'no', 'no gracias', 'ninguna', 'nada', 'paso', 'no por ahora',
                'no muchas gracias', 'nada mas'
            ],
            'palabras_clave' => [
                'no'            => 10,
                'no gracias'    => 10,
                'ninguna'       => 9,
                'nada'          => 8,
                'no por ahora'  => 9
            ],
            'patrones_regex' => [
                '/^(no|no gracias|ninguna|nada|paso|no por ahora)\b/u'
            ]
        ],

        // ── 17. MIS CITAS / HISTORIAL TUTOR ──────────────────────────────────
        INTENT_CLIENTE_MIS_CITAS => [
            'peso_base' => 7,
            'frases_exactas' => [
                'cuando es mi cita',
                'a que hora tengo cita',
                'a que hora es mi cita',
                'mis citas agendadas',
                'consultar mi cita',
                'ver mis citas',
                'cuando tengo hora',
                'tengo alguna cita',
                'mis mascotas registradas',
                'mis horas agendadas'
            ],
            'palabras_clave' => [
                'mi cita'       => 9,
                'mis citas'     => 9,
                'mi hora'       => 9,
                'mis horas'     => 9,
                'mis reservas'  => 8,
                'mi reserva'    => 8,
                'tengo hora'    => 9,
                'tengo cita'    => 9,
                'proxima cita'  => 9,
                'proxima hora'  => 9,
                'consultar cita'=> 8
            ],
            'patrones_regex' => [
                '/\b(cuando|a que hora)\b.*\b(tengo|es)\b.*\b(mi cita|mi hora|hora|cita)\b/u',
                '/\b(ver|consultar|revisar)\b.*\b(mis? citas?|mis? horas?|mis? reservas?)\b/u',
                '/\btengo\b.*\b(hora|cita|reserva)\b.*\b(agendada|confirmada|pendiente|hoy)?\b/u'
            ]
        ]
    ];
}

/**
 * Clasifica el mensaje del usuario y determina la intención más probable con su puntuación de confianza.
 *
 * @param string $mensaje Mensaje ingresado por el usuario
 * @param string $contexto Última intención o tema consultado (opcional)
 * @return array{
 *     intencion: string,
 *     confianza: float,
 *     texto_normalizado: string,
 *     coincidencias: string[],
 *     categoria: string
 * }
 */
function clasificarIntencion(string $mensaje, string $contexto = ''): array {
    $textoNorm = normalizarTexto($mensaje);

    // Si el texto está vacío tras la normalización
    if ($textoNorm === '') {
        return [
            'intencion'         => INTENT_FALLBACK,
            'confianza'         => 0.0,
            'texto_normalizado' => '',
            'coincidencias'     => [],
            'categoria'         => 'desconocido'
        ];
    }

    $matriz = obtenerMatrizIntenciones();
    $mejorIntencion = INTENT_FALLBACK;
    $mejorPuntuacion = 0.0;
    $mejorCoincidencias = [];

    foreach ($matriz as $intentNombre => $definicion) {
        $puntos = 0.0;
        $coincidenciasDetectadas = [];

        // 1. Verificación de frase exacta normalizada (máxima prioridad)
        foreach ($definicion['frases_exactas'] as $fraseExacta) {
            $fraseNorm = normalizarTexto($fraseExacta);
            if ($textoNorm === $fraseNorm) {
                $puntos += 40.0;
                $coincidenciasDetectadas[] = "frase_exacta: '{$fraseExacta}' (+40)";
                break;
            } elseif (preg_match('/\b' . preg_quote($fraseNorm, '/') . '\b/u', $textoNorm)) {
                // Solo si coincide como frase o palabra completa delimitada por límites de palabra
                $puntos += 35.0;
                $coincidenciasDetectadas[] = "frase_completa: '{$fraseExacta}' (+35)";
                break;
            }
        }

        // 2. Verificación de patrones RegEx
        foreach ($definicion['patrones_regex'] as $regex) {
            if (preg_match($regex, $textoNorm)) {
                $puntos += 22.0;
                $coincidenciasDetectadas[] = 'patron_regex (+22)';
            }
        }

        // 3. Verificación de palabras clave y sinónimos con pesos
        foreach ($definicion['palabras_clave'] as $palabra => $peso) {
            $palabraNorm = normalizarTexto($palabra);
            if (str_contains($palabraNorm, ' ')) {
                // Frase compuesta de 2 o más palabras
                if (preg_match('/\b' . preg_quote($palabraNorm, '/') . '\b/u', $textoNorm)) {
                    $puntos += ($peso * 2.2);
                    $coincidenciasDetectadas[] = "keyword: '{$palabra}' (+".($peso * 2.2).")";
                }
            } else {
                // Palabra individual (con boundary de palabra estricto para evitar falsos positivos)
                if (preg_match('/\b' . preg_quote($palabraNorm, '/') . '\b/u', $textoNorm)) {
                    $puntos += $peso;
                    $coincidenciasDetectadas[] = "keyword: '{$palabra}' (+{$peso})";
                }
            }
        }

        // Multiplicador de prioridad para Urgencias y Consultas Médicas críticas
        if ($intentNombre === INTENT_URGENCIAS && $puntos > 0) {
            $puntos *= 1.4;
        }

        if ($intentNombre === INTENT_CONSULTA_MEDICA && $puntos > 0) {
            $puntos *= 1.4;
        }

        if ($puntos > $mejorPuntuacion) {
            $mejorPuntuacion = $puntos;
            $mejorIntencion = $intentNombre;
            $mejorCoincidencias = $coincidenciasDetectadas;
        }
    }

    // Prioridad absoluta de seguridad médica: si el texto contiene términos médicos, fármacos o ingestión
    $tieneTerminosMedicos = (bool)preg_match(
        '/\b(ibuprofeno|paracetamol|aspirina|ketoprofeno|tramadol|medicamentos?|medicinas?|remedios?|dosis|analgesicos?|antiinflamatorios?|automedicacion|intoxicad[oa]|envenenad[oa])\b/u',
        $textoNorm
    );

    if ($tieneTerminosMedicos && !in_array($mejorIntencion, [INTENT_CONSULTA_MEDICA, INTENT_URGENCIAS], true)) {
        $mejorIntencion = INTENT_CONSULTA_MEDICA;
        $mejorPuntuacion = max($mejorPuntuacion, 35.0);
    }

    // Si la intención detectada es una afirmación/negación pero no hay contexto, o si el contexto orienta
    if ($mejorIntencion === INTENT_CONTEXTUAL_AFIRMACION && $contexto === '') {
        // Sin contexto previo, una afirmación aislada se atiende como saludo o ayuda
        $mejorIntencion = INTENT_AYUDA;
    } elseif ($mejorIntencion === INTENT_CONTEXTUAL_NEGACION && $contexto === '') {
        // Sin contexto previo, si no es una negación explícita aislada
        if (!preg_match('/^(no|no gracias|ninguna|nada|paso|no por ahora)$/u', $textoNorm)) {
            $mejorIntencion = INTENT_AYUDA;
        }
    }

    // Umbral de corte mínimo para clasificar confiablemente
    $umbralMinimo = 5.0;

    if ($mejorPuntuacion < $umbralMinimo) {
        return [
            'intencion'         => INTENT_FALLBACK,
            'confianza'         => round(max(0.05, $mejorPuntuacion / 20.0), 2),
            'texto_normalizado' => $textoNorm,
            'coincidencias'     => $mejorCoincidencias,
            'categoria'         => 'fallback'
        ];
    }

    // Normalizar score a rango [0.0, 1.0] con tope en 1.0
    $confianza = min(1.0, round($mejorPuntuacion / 35.0, 2));

    return [
        'intencion'         => $mejorIntencion,
        'confianza'         => $confianza,
        'texto_normalizado' => $textoNorm,
        'coincidencias'     => $mejorCoincidencias,
        'categoria'         => strtolower(str_replace('INTENT_', '', $mejorIntencion))
    ];
}
