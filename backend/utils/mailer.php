<?php
declare(strict_types=1);

/**
 * Pet Land — Módulo Helper de Envío de Correos mediante PHPMailer Directo (SMTP Gmail)
 * 
 * Conecta exclusivamente vía SMTP nativo (smtp.gmail.com:587 con STARTTLS),
 * construye correos profesionales en formato HTML + Texto plano respetando
 * la identidad visual de Pet Land sin exponer credenciales ni tokens en logs.
 */

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

require_once __DIR__ . '/../../vendor/autoload.php';

/**
 * Envia un correo electrónico de recuperación de contraseña utilizando SMTP.
 *
 * @param string $toEmail Dirección de correo de destino
 * @param string $resetUrl Enlace completo de restablecimiento (restablecer-password.html?token=...)
 * @param string $userName Nombre completo opcional del usuario
 * @return bool True si el correo fue enviado con éxito, False en caso contrario.
 */
function enviarCorreoRecuperacion(string $toEmail, string $resetUrl, string $userName = ''): bool {
    $mailConfig = require __DIR__ . '/../config/mail_config.php';

    $smtpHost = $mailConfig['smtp_host'] ?? 'smtp.gmail.com';
    $smtpPort = (int)($mailConfig['smtp_port'] ?? 587);
    $smtpUser = $mailConfig['smtp_user'] ?? '';
    $smtpPass = $mailConfig['smtp_pass'] ?? '';
    $fromEmail = $mailConfig['smtp_from_email'] ?? $smtpUser;
    $fromName = $mailConfig['smtp_from_name'] ?? 'Clínica Veterinaria Pet Land';

    // Si las credenciales SMTP no están configuradas en el servidor, registrar y retornar false
    if (empty($smtpUser) || empty($smtpPass)) {
        error_log("[PetLand Mailer Error]: Las credenciales SMTP (usuario/contraseña) no están configuradas en el servidor.");
        return false;
    }

    $mail = new PHPMailer(true);

    try {
        // 1. Configuración del Servidor SMTP
        $mail->isSMTP();
        $mail->Host       = $smtpHost;
        $mail->SMTPAuth   = true;
        $mail->Username   = $smtpUser;
        $mail->Password   = $smtpPass;
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
        $mail->Port       = $smtpPort;
        $mail->CharSet    = 'UTF-8';
        $mail->Timeout    = 15;

        // 2. Remitente y Destinatario
        $mail->setFrom($fromEmail, $fromName);
        $mail->addAddress($toEmail);

        // 3. Asunto del Correo
        $mail->Subject = 'Pet Land - Recuperación de contraseña';

        // 4. Adjuntar Logo Oficial de Pet Land (CID inline compatible con Gmail y clientes de correo)
        $logoPath = __DIR__ . '/../../assets/images/logo/logo-petland-seal.png';
        $logoHtml = '';
        if (file_exists($logoPath)) {
            $mail->addEmbeddedImage($logoPath, 'petland_logo_seal', 'logo-petland-seal.png');
            $logoHtml = '<img src="cid:petland_logo_seal" alt="Pet Land Logo" width="44" height="44" style="display: block; width: 44px; height: 44px; border: 0; outline: none; text-decoration: none;" />';
        }

        // Formatear Saludo Personalizado
        $safeName = trim($userName);
        $greetingHtml = !empty($safeName) ? 'Hola, ' . htmlspecialchars($safeName, ENT_QUOTES, 'UTF-8') . ':' : 'Hola,';
        $greetingText = !empty($safeName) ? "Hola, {$safeName}:" : "Hola,";

        // 5. Plantilla HTML Fiel a la Identidad Web Pet Land
        $htmlBody = <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Recuperación de contraseña — Pet Land</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F5F1E8; font-family: 'Segoe UI', Arial, sans-serif; color: #1D1D1B;">
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #F5F1E8; padding: 25px 10px;">
        <tr>
            <td align="center">
                <table border="0" cellpadding="0" cellspacing="0" width="560" style="background-color: #FFFDF8; border: 1px solid #E5DDD0; border-radius: 6px; overflow: hidden; margin: 0 auto;">
                    <!-- Cabecera Institucional Centrada (Estilo Web Pet Land) -->
                    <tr>
                        <td align="center" style="background-color: #FFFDF8; padding: 24px 30px; border-bottom: 2px solid #EFE9DE;">
                            <table border="0" cellpadding="0" cellspacing="0" align="center" style="margin: 0 auto;">
                                <tr>
                                    <td valign="middle" style="padding-right: 14px;">
                                        {$logoHtml}
                                    </td>
                                    <td valign="middle" align="left">
                                        <h1 style="color: #26364A; font-family: 'Georgia', serif; font-size: 22px; margin: 0; padding: 0; line-height: 1.1; font-weight: normal; text-transform: uppercase;">
                                            PET <span style="color: #C63C32; font-style: normal;">LAND</span>
                                        </h1>
                                        <p style="color: #26364A; font-size: 10px; margin: 3px 0 0 0; padding: 0; letter-spacing: 0.20em; text-transform: uppercase; font-weight: bold;">
                                            CLÍNICA VETERINARIA
                                        </p>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                    
                    <!-- Contenido Principal -->
                    <tr>
                        <td style="padding: 30px 30px;">
                            <h2 style="color: #C63C32; font-size: 22px; font-weight: 600; margin-top: 0; margin-bottom: 18px; letter-spacing: 0.01em;">
                                Recuperación de contraseña
                            </h2>
                            <p style="font-size: 14px; line-height: 1.6; color: #2D2B28; margin-bottom: 14px;">
                                {$greetingHtml}
                            </p>
                            <p style="font-size: 14px; line-height: 1.6; color: #5F5A52; margin-bottom: 24px;">
                                Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en Pet Land. Para crear una nueva contraseña, utiliza el siguiente botón:
                            </p>
                            
                            <!-- Botón de Acción Principal -->
                            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 24px;">
                                <tr>
                                    <td align="center">
                                        <a href="{$resetUrl}" target="_blank" style="background-color: #C63C32; color: #FFFDF8; font-size: 13px; font-weight: bold; text-decoration: none; padding: 12px 28px; border-radius: 4px; display: inline-block; letter-spacing: 0.06em; text-transform: uppercase;">
                                            RESTABLECER CONTRASEÑA
                                        </a>
                                    </td>
                                </tr>
                            </table>

                            <!-- Cuadro Informativo Expiración -->
                            <p style="font-size: 13px; line-height: 1.5; color: #5F5A52; background-color: #F8F4EC; border-left: 3px solid #B28A4A; padding: 10px 14px; border-radius: 3px; margin: 24px 0 18px 0;">
                                Este enlace será válido durante <strong>20 minutos</strong> y solo podrá utilizarse <strong>una vez</strong>.
                            </p>

                            <!-- Texto de Seguridad -->
                            <p style="font-size: 13px; line-height: 1.5; color: #6E685E; margin-bottom: 20px;">
                                Si no solicitaste este cambio, puedes ignorar este mensaje de forma segura.
                            </p>
                            
                            <hr style="border: none; border-top: 1px solid #EFE9DE; margin: 20px 0 18px 0;">
                            
                            <!-- Enlace Alternativo -->
                            <p style="font-size: 12px; color: #8A847B; margin: 0; line-height: 1.4;">
                                Si el botón no funciona, copia y pega la siguiente URL en tu navegador:<br>
                                <a href="{$resetUrl}" style="color: #26364A; word-break: break-all;">{$resetUrl}</a>
                            </p>
                        </td>
                    </tr>
                    
                    <!-- Pie de Página -->
                    <tr>
                        <td align="center" style="background-color: #F5F1E8; padding: 16px 15px; border-top: 1px solid #E5DDD0; text-align: center;">
                            <p style="font-size: 11px; color: #6E685E; margin: 0; font-weight: bold; letter-spacing: 0.1em; text-transform: uppercase;">
                                PET LAND · CLÍNICA VETERINARIA
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
HTML;

        // 6. Versión en Texto Plano (AltBody)
        $textBody = <<<TEXT
PET LAND - CLÍNICA VETERINARIA
Recuperación de contraseña

{$greetingText}

Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en Pet Land.

Para crear una nueva contraseña, utiliza el siguiente enlace:
{$resetUrl}

Este enlace será válido durante 20 minutos y solo podrá utilizarse una vez.

Si no solicitaste este cambio, puedes ignorar este mensaje de forma segura.

Pet Land · Clínica Veterinaria
TEXT;

        $mail->isHTML(true);
        $mail->Body    = $htmlBody;
        $mail->AltBody = $textBody;

        $mail->send();
        return true;

    } catch (Exception $e) {
        // Registrar el error sin revelar credenciales SMTP ni contraseñas en logs públicos
        error_log("[PetLand SMTP Exception]: Error enviando correo a {$toEmail}. Detalle: " . $mail->ErrorInfo);
        return false;
    }
}
