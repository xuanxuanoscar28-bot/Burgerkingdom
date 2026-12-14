#!/bin/bash
set -e

cd /app
php api/setup.php
exec docker-php-entrypoint --config /Caddyfile --adapter caddyfile 2>&1
