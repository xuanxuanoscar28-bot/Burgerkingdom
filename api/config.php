<?php
declare(strict_types=1);

function bk_db_config(): array
{
    return [
        'host' => getenv('BK_DB_HOST') ?: 'localhost',
        'user' => getenv('BK_DB_USER') ?: 'root',
        'password' => getenv('BK_DB_PASSWORD') ?: '',
        'database' => getenv('BK_DB_NAME') ?: 'burger_kingdom',
        'port' => (int)(getenv('BK_DB_PORT') ?: 3306),
    ];
}
