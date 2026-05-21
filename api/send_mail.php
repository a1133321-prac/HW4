<?php
/**
 * api/send_mail.php
 * 後端 API：無狀態單筆任務處理器
 * 接收單一收件人 + 單一模板 → 發信 → 寫入紀錄 → 回傳 JSON
 */

header('Content-Type: application/json; charset=UTF-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

// 處理 CORS preflight
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => '僅接受 POST 請求']);
    exit;
}

require_once __DIR__ . '/../config/db.php';

// ── PHPMailer 載入 ──────────────────────────────────────────────────────────
use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\SMTP;
use PHPMailer\PHPMailer\Exception;

require_once __DIR__ . '/../lib/PHPMailer/Exception.php';
require_once __DIR__ . '/../lib/PHPMailer/PHPMailer.php';
require_once __DIR__ . '/../lib/PHPMailer/SMTP.php';

// ── SMTP 帳號設定（請修改為您的 Gmail 與應用程式密碼）──────────────────────
define('SMTP_USER', '@gmail.com');   // 修改此處為您的 Gmail 地址
define('SMTP_PASS', '');       // 修改此處為您的 Gmail 應用程式密碼
define('MAIL_FROM_NAME', '系統通知');

// ── 解析請求 Body ────────────────────────────────────────────────────────────
$body = json_decode(file_get_contents('php://input'), true);

$batch_no       = trim($body['batch_no']       ?? '');
$to_email       = trim($body['email']          ?? '');
$template_id    = isset($body['template_id']) ? (int)$body['template_id'] : 0;
$custom_subject = trim($body['custom_subject'] ?? '');
$custom_content = trim($body['custom_content'] ?? '');

// 基本驗證
if (empty($batch_no) || empty($to_email)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => '缺少必要參數：batch_no 或 email']);
    exit;
}
if (!filter_var($to_email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => '無效的 Email 格式：' . $to_email]);
    exit;
}

$pdo = get_db();

// ── 步驟 1：若為自訂內容，先寫入 mail_templates ─────────────────────────────
if ($template_id === 0) {
    if (empty($custom_content)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => '自訂模板必須提供郵件內容']);
        exit;
    }
    $subject = empty($custom_subject) ? '(無主旨)' : $custom_subject;
    $ins = $pdo->prepare(
        'INSERT INTO mail_templates (mail_subject, mail_context, is_system) VALUES (?, ?, 0)'
    );
    $ins->execute([$subject, $custom_content]);
    $template_id = (int)$pdo->lastInsertId();
}

// ── 步驟 2：從資料庫讀取模板內容 ─────────────────────────────────────────────
$stmt = $pdo->prepare('SELECT mail_subject, mail_context FROM mail_templates WHERE template_id = ?');
$stmt->execute([$template_id]);
$tpl = $stmt->fetch();

if (!$tpl) {
    http_response_code(404);
    echo json_encode(['success' => false, 'message' => "找不到 template_id={$template_id} 的模板"]);
    exit;
}

$mail_subject = $tpl['mail_subject'];
$mail_body    = $tpl['mail_context'];

// ── 步驟 3：PHPMailer 發信 ────────────────────────────────────────────────────
$status    = 'success';
$error_msg = null;

$mail = new PHPMailer(true);
try {
    // 伺服器設定
    $mail->isSMTP();
    $mail->Host       = 'smtp.gmail.com';
    $mail->SMTPAuth   = true;
    $mail->Username   = SMTP_USER;
    $mail->Password   = SMTP_PASS;
    $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;  // TLS (Port 587)
    $mail->Port       = 587;
    $mail->CharSet    = 'UTF-8';

    // 寄件人 / 收件人
    $mail->setFrom(SMTP_USER, MAIL_FROM_NAME);
    $mail->addAddress($to_email);

    // 內容
    $mail->Subject = $mail_subject;
    $mail->Body    = $mail_body;
    $mail->isHTML(false);  // 純文字；如需 HTML 設為 true

    $mail->send();

} catch (Exception $e) {
    $status    = 'failed';
    $error_msg = $mail->ErrorInfo;
}

// ── 步驟 4：寫入 send_logs（無論成功或失敗）────────────────────────────────
$log = $pdo->prepare(
    'INSERT INTO send_logs (batch_no, email, template_id, status, error_msg)
     VALUES (?, ?, ?, ?, ?)'
);
$log->execute([$batch_no, $to_email, $template_id, $status, $error_msg]);

// ── 步驟 5：回傳 JSON ─────────────────────────────────────────────────────────
echo json_encode([
    'success'     => ($status === 'success'),
    'status'      => $status,
    'email'       => $to_email,
    'template_id' => $template_id,
    'message'     => $status === 'success' ? '發送成功' : ('發送失敗：' . $error_msg),
], JSON_UNESCAPED_UNICODE);
