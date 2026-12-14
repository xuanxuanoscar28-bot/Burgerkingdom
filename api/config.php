<?php
declare(strict_types=1);

function bk_db_config(): array
{
    $setting = static function (string $key, string $mysqlKey, string $default): string {
        foreach ([$key, $mysqlKey] as $name) {
            $value = getenv($name);
            if ($value !== false && $value !== '') {
                return $value;
            }
        }
        return $default;
    };

    return [
        'host' => $setting('BK_DB_HOST', 'MYSQLHOST', 'localhost'),
        'user' => $setting('BK_DB_USER', 'MYSQLUSER', 'root'),
        'password' => $setting('BK_DB_PASSWORD', 'MYSQLPASSWORD', ''),
        'database' => $setting('BK_DB_NAME', 'MYSQLDATABASE', 'burger_kingdom'),
        'port' => (int)$setting('BK_DB_PORT', 'MYSQLPORT', '3306'),
    ];
}
