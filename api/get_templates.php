<?php
/**
 * api/get_templates.php
 * 後端 API：從資料庫讀取並回傳現有郵件模板清單
 */

header('Content-Type: application/json; charset=UTF-8');
header('Access-Control-Allow-Origin: *');

require_once __DIR__ . '/../config/db.php';

try {
    $pdo  = get_db();
    $stmt = $pdo->query(
        'SELECT template_id, mail_subject, mail_context, is_system
         FROM mail_templates
         ORDER BY is_system DESC, template_id ASC'
    );
    $templates = $stmt->fetchAll();

    echo json_encode([
        'success'   => true,
        'templates' => $templates,
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
}
