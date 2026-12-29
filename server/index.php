<?php
// Приём согласий. Лежит в папке сайта рядом с consent.html, logo.png, logo-full.png и consent-card.jpg (собирает npm run server).
// Данные — в соседней папке consent-data, снаружи сайта: по ссылке их не открыть.
//   ID.json — отправленная ссылка (процедура, дата), ID.signed.json — ответ клиента: создаётся один раз и не меняется.
declare(strict_types=1);
if (PHP_SAPI === 'cli-server' && is_file(__DIR__ . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH))) return false; // локальная проверка
date_default_timezone_set('Europe/Moscow');
umask(0077);

const ID = '[0-9A-Za-z]{10}';
$ORIGIN = getenv('CONSENT_ORIGIN') ?: 'https://zaneck005.github.io'; // приложение администратора
$DATA = getenv('CONSENT_DATA') ?: dirname(__DIR__) . '/consent-data';
$path = trim((string)parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/');
$post = $_SERVER['REQUEST_METHOD'] === 'POST';

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('X-Robots-Tag: noindex');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');
header('Strict-Transport-Security: max-age=31536000');

function out(array $x, int $status = 200): void { // всегда завершает работу
  http_response_code($status);
  header('Content-Type: application/json; charset=utf-8');
  exit(json_encode($x, JSON_UNESCAPED_UNICODE));
}
function body(): array {
  $x = json_decode((string)file_get_contents('php://input', false, null, 0, 65536), true);
  return is_array($x) ? $x : [];
}
function load(string $file): ?array {
  $x = is_file($file) ? json_decode((string)file_get_contents($file), true) : null;
  return is_array($x) ? $x : null;
}
/** Записать целиком или не записать вовсе. $once — отказ, если файл уже есть */
function store(string $file, array $x, bool $once = false): bool {
  $tmp = $file . '.' . bin2hex(random_bytes(6)) . '.tmp';
  if (file_put_contents($tmp, json_encode($x, JSON_UNESCAPED_UNICODE)) === false) out(['error' => 'storage'], 500);
  if (!$once) return rename($tmp, $file);
  $ok = @link($tmp, $file); // link не заменяет существующий файл, даже если два ответа пришли одновременно
  unlink($tmp);
  if (!$ok && !is_file($file)) out(['error' => 'storage'], 500);
  return $ok;
}
$valid = fn($id) => is_string($id) && preg_match('/^' . ID . '$/D', $id) === 1;

if (!is_dir($DATA) && !@mkdir($DATA, 0700, true) && !is_dir($DATA)) out(['error' => 'storage'], 500);

// ================= Приложение администратора =================
if (strncmp($path, "api/", 4) === 0) {
  header("Access-Control-Allow-Origin: $ORIGIN");
  header('Vary: Origin');
  if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    header('Access-Control-Allow-Methods: POST');
    header('Access-Control-Allow-Headers: Content-Type, X-Key');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
  }
  if (!$post) out(['error' => 'method'], 405);
  $key = $_SERVER['HTTP_X_KEY'] ?? '';
  if (strlen($key) < 40) out(['error' => 'key'], 403);
  $hash = hash('sha256', $key); // сам ключ на сервере не хранится

  // первое подключение закрепляет сервер за этим приложением; дальше подходит только его ключ
  if ($path === 'api/connect') store("$DATA/owner.json", ['key' => $hash], true);
  if (!hash_equals(load("$DATA/owner.json")['key'] ?? '-', $hash)) out(['error' => 'key'], 403);
  $in = body();

  if ($path === 'api/connect') out(['ok' => true]);
  if ($path === 'api/create') {
    $id = $in['id'] ?? null; $proc = trim((string)($in['proc'] ?? ''));
    if (!$valid($id) || $proc === '' || strlen($proc) > 400) out(['error' => 'data'], 400);
    if (is_file("$DATA/$id.signed.json")) out(['error' => 'signed'], 409);
    foreach (glob("$DATA/??????????.json") ?: [] as $f) // неотвеченные ссылки живут 90 дней
      if (filemtime($f) < time() - 90 * 86400 && !is_file(substr($f, 0, -5) . '.signed.json')) unlink($f);
    store("$DATA/$id.json", ['proc' => $proc]);
    out(['ok' => true]);
  }
  if ($path === 'api/signed') {
    $found = [];
    foreach (array_filter((array)($in['ids'] ?? []), $valid) as $id)
      if ($x = load("$DATA/$id.signed.json")) $found[$id] = $x;
    out(['signed' => (object)$found]);
  }
  if ($path === 'api/delete') {
    foreach (array_filter((array)($in['ids'] ?? []), $valid) as $id)
      foreach (["$DATA/$id.json", "$DATA/$id.signed.json"] as $f) if (is_file($f) && !unlink($f)) out(['error' => 'storage'], 500);
    out(['ok' => true]);
  }
  out(['error' => 'path'], 404);
}

// ================= Страница клиента =================
$html = (string)file_get_contents(__DIR__ . '/consent.html');
$link = $valid($path) ? load("$DATA/$path.json") : null;

if ($post) {
  if (!$link) out(['error' => 'link'], 404);
  $in = body();
  $fio = trim((string)preg_replace('/\s+/u', ' ', (string)($in['fio'] ?? '')));
  preg_match_all('/<label class="tick"><input[^>]*>([^<]+)<\/label>/u', $html, $ticks);
  if (!preg_match('/^\S{2,}( \S+)+$/u', $fio) || !preg_match('/^.{1,120}$/u', $fio) || ($in['ticks'] ?? null) !== count($ticks[1])) out(['error' => 'data'], 400);
  // вместе с ответом сохраняем сам документ — тем текстом, который видел клиент
  $doc = preg_replace(['/^.*<div id="doc">/su', '/<section class="data">.*$/su', '/<label class="tick">.*?<\/label>/su', '/<li>/u'], ['', '', '', '• '], $html);
  $doc = trim((string)preg_replace('/\s*\n\s*/u', "\n", html_entity_decode(strip_tags((string)$doc), ENT_QUOTES, 'UTF-8')));
  $at = date('d.m.Y, H:i');
  $text = implode("\n", ['Согласие на косметологическую процедуру', "Номер согласия: $path", '',
    "ФИО: $fio", 'Процедура: ' . $link['proc'], "Дата: $at (Москва)", '',
    ...array_map(fn($t) => '✅ ' . trim($t), $ticks[1]), '', 'ТЕКСТ СОГЛАСИЯ', $doc]);
  if (!store("$DATA/$path.signed.json", ['date' => date('Y-m-d'), 'text' => $text], true)) out(['error' => 'signed'], 409);
  out(['ok' => true, 'at' => $at]);
}

if ($path !== '' && !$link) http_response_code(404);
$state = ['proc' => $link['proc'] ?? '', 'signed' => $link && is_file("$DATA/$path.signed.json")];
$host = preg_replace('/[^0-9a-z.:-]/i', '', $_SERVER['HTTP_HOST'] ?? '');
$html = preg_replace('~https://[^"]+/consent-card\.jpg~', "https://$host/consent-card.jpg", $html);
header('Content-Type: text/html; charset=utf-8');
echo str_replace('<script>', '<script>window.CONSENT = ' . json_encode($state, JSON_HEX_TAG | JSON_UNESCAPED_UNICODE) . '</script>' . "\n<script>", $html);
