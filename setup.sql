-- 大量郵件寄送系統：資料庫初始化腳本
-- 請在 phpMyAdmin 或 MySQL CLI 中執行此腳本

CREATE DATABASE IF NOT EXISTS `email_system`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `email_system`;

-- 1. 郵件內容表 (mail_templates)
CREATE TABLE IF NOT EXISTS `mail_templates` (
  `template_id` INT NOT NULL AUTO_INCREMENT,
  `mail_subject` VARCHAR(255) NOT NULL DEFAULT '(無主旨)',
  `mail_context` TEXT NOT NULL,
  `is_system`    TINYINT NOT NULL DEFAULT 0 COMMENT '1=系統預設, 0=使用者自訂',
  PRIMARY KEY (`template_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. 寄送紀錄表 (send_logs)
CREATE TABLE IF NOT EXISTS `send_logs` (
  `log_id`      INT          NOT NULL AUTO_INCREMENT,
  `batch_no`    VARCHAR(64)  NOT NULL COMMENT '批次任務唯一識別碼',
  `email`       VARCHAR(255) NOT NULL COMMENT '目標收件人信箱',
  `template_id` INT          NOT NULL,
  `status`      VARCHAR(16)  NOT NULL DEFAULT 'success' COMMENT 'success|failed',
  `error_msg`   TEXT                  DEFAULT NULL,
  `sent_at`     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`log_id`),
  FOREIGN KEY (`template_id`) REFERENCES `mail_templates`(`template_id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. 系統預設模板 (範例資料)
INSERT INTO `mail_templates` (`mail_subject`, `mail_context`, `is_system`) VALUES
('【通知】重要系統公告',
 '您好，\n\n感謝您長期以來對我們服務的支持與愛護。\n\n我們謹此通知您系統近期將進行例行性維護作業，期間部分服務可能短暫中斷，造成不便敬請見諒。\n\n如有任何疑問，歡迎隨時與我們聯繫。\n\n敬祝 平安順心\n系統管理團隊 敬上',
 1),
('【活動】限時優惠通知',
 '親愛的會員您好，\n\n感謝您一直以來的支持！\n\n即日起至本月底，我們推出限時專屬優惠活動，精選商品最高享 8 折優惠。把握機會，立即前往選購！\n\n本信件為系統自動發送，請勿直接回覆。\n\n祝您購物愉快\n行銷推廣部門 敬上',
 1),
('【帳戶】密碼變更提醒',
 '您好，\n\n我們偵測到您的帳戶近期已完成密碼變更。\n\n若您未進行此操作，請立即聯繫客服並重設密碼，以確保帳戶安全。\n\n感謝您配合。\n\n資安防護團隊 敬上',
 1);
