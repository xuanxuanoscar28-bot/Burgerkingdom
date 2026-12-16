<?php
declare(strict_types=1);

function bk_smtp_settings(): array
{
    $host = trim((string)(getenv('BK_SMTP_HOST') ?: ''));
    $port = filter_var(getenv('BK_SMTP_PORT') ?: '587', FILTER_VALIDATE_INT);
    $username = (string)(getenv('BK_SMTP_USERNAME') ?: '');
    $password = (string)(getenv('BK_SMTP_PASSWORD') ?: '');
    $encryption = strtolower(trim((string)(getenv('BK_SMTP_ENCRYPTION') ?: 'tls')));
    $from = trim((string)(getenv('BK_SMTP_FROM_EMAIL') ?: ''));
    $validHost = filter_var($host, FILTER_VALIDATE_IP) !== false ||
        filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) !== false;

    if (!$validHost || !$port || $port < 1 || $port > 65535 ||
        $username === '' || $password === '' ||
        !in_array($encryption, ['tls', 'ssl'], true) ||
        filter_var($from, FILTER_VALIDATE_EMAIL) === false) {
        throw new RuntimeException('Password reset email is not configured. Contact support.');
    }

    return [
        'host' => $host,
        'port' => $port,
        'username' => $username,
        'password' => $password,
        'encryption' => $encryption,
        'from' => $from,
    ];
}

function bk_smtp_write($socket, string $data): void
{
    while ($data !== '') {
        $written = fwrite($socket, $data);
        if ($written === false || $written === 0) {
            throw new RuntimeException('SMTP connection closed while sending data.');
        }
        $data = substr($data, $written);
    }
}

function bk_smtp_response($socket, array $expectedCodes): string
{
    $response = '';
    do {
        $line = fgets($socket, 515);
        if ($line === false) {
            throw new RuntimeException('SMTP server did not return a response.');
        }
        $response .= $line;
    } while (strlen($line) >= 4 && $line[3] === '-');

    $code = (int)substr($line, 0, 3);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException('SMTP server rejected a password reset email: ' . trim($response));
    }
    return $response;
}

function bk_smtp_command($socket, string $command, array $expectedCodes): string
{
    bk_smtp_write($socket, $command . "\r\n");
    return bk_smtp_response($socket, $expectedCodes);
}

function bk_send_password_reset_otp(array $settings, string $recipient, string $otp): void
{
    if (filter_var($recipient, FILTER_VALIDATE_EMAIL) === false || !preg_match('/^\d{6}$/', $otp)) {
        throw new InvalidArgumentException('Password reset email details are invalid.');
    }

    $host = $settings['host'];
    $context = stream_context_create([
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
            'peer_name' => $host,
            'SNI_enabled' => true,
        ],
    ]);
    $scheme = $settings['encryption'] === 'ssl' ? 'ssl://' : 'tcp://';
    $socket = @stream_socket_client(
        $scheme . $host . ':' . $settings['port'],
        $errorNumber,
        $errorMessage,
        15,
        STREAM_CLIENT_CONNECT,
        $context
    );
    if ($socket === false) {
        throw new RuntimeException('Could not connect to the configured SMTP server: ' . $errorMessage, $errorNumber);
    }

    try {
        stream_set_timeout($socket, 15);
        bk_smtp_response($socket, [220]);
        bk_smtp_command($socket, 'EHLO burgerkingdom.local', [250]);
        if ($settings['encryption'] === 'tls') {
            bk_smtp_command($socket, 'STARTTLS', [220]);
            if (stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) {
                throw new RuntimeException('Could not establish a secure SMTP connection.');
            }
            bk_smtp_command($socket, 'EHLO burgerkingdom.local', [250]);
        }

        bk_smtp_command($socket, 'AUTH LOGIN', [334]);
        bk_smtp_command($socket, base64_encode($settings['username']), [334]);
        bk_smtp_command($socket, base64_encode($settings['password']), [235]);
        bk_smtp_command($socket, 'MAIL FROM:<' . $settings['from'] . '>', [250]);
        bk_smtp_command($socket, 'RCPT TO:<' . $recipient . '>', [250, 251]);
        bk_smtp_command($socket, 'DATA', [354]);

        $headers = [
            'From: Burger Kingdom <' . $settings['from'] . '>',
            'To: <' . $recipient . '>',
            'Subject: Your Burger Kingdom password reset code',
            'Date: ' . gmdate('D, d M Y H:i:s') . ' +0000',
            'Message-ID: <' . bin2hex(random_bytes(16)) . '@burgerkingdom.local>',
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: 8bit',
        ];
        $body = "Your one-time password reset code is: $otp\r\n\r\n" .
            "This code expires in 10 minutes and can only be used once.\r\n" .
            "If you did not request a password reset, you can ignore this email.\r\n";
        $message = implode("\r\n", $headers) . "\r\n\r\n" . $body;
        $message = preg_replace('/^\./m', '..', $message);
        bk_smtp_write($socket, $message . ".\r\n");
        bk_smtp_response($socket, [250]);
        bk_smtp_command($socket, 'QUIT', [221]);
    } finally {
        fclose($socket);
    }
}
