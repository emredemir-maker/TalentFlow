// Sistem e-postalarının tek çıkış noktası.
//
// ── GÖNDEREN ────────────────────────────────────────────────────────────────
// RESEND_API_KEY varsa e-posta Resend üzerinden noreply@clyrolabs.com adresinden
// çıkar (docs/coklu-sirket-plani.md K7: gönderen adı şirket, yanıt adresi işe
// alımcı). Anahtar yoksa eski yol, EMAIL_USER Gmail hesabı, çalışmaya devam
// eder: anahtar girilmeden yapılan bir dağıtım aday e-postalarını durdurmasın.
//
// EMAIL_USER / EMAIL_PASS Resend açıkken de gerekli: /api/check-info-replies
// aday yanıtlarını o kutudan IMAP ile okuyor.
//
// ── SINIR ───────────────────────────────────────────────────────────────────
// Resend kotası (ücretsiz planda günde 100 e-posta) Hub ve CX ile ORTAK. Dolunca
// gönderim sessizce düşmez, "günlük sınır doldu" hatası döner.
import nodemailer from 'nodemailer';
import { childLogger } from './logger.js';

const log = childLogger('mailer');

export const SYSTEM_FROM_ADDRESS = 'noreply@clyrolabs.com';
const RESEND_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 20000;

const resendKey = () => (process.env.RESEND_API_KEY || '').trim();

export function isMailConfigured() {
    return Boolean(resendKey() || (process.env.EMAIL_USER && process.env.EMAIL_PASS));
}

/** Gönderen adı istemciden geliyor (şirket adı): başlığı bozabilecek karakterler atılır. */
export function formatFrom(name, address) {
    // eslint-disable-next-line no-control-regex
    const clean = String(name || '').replace(/[\x00-\x1f\x7f"<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    return `"${clean || 'Clyro Talent'}" <${address}>`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendViaResend(key, { fromName, to, subject, html, replyTo, attachments }, retry = true) {
    const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            from: formatFrom(fromName, SYSTEM_FROM_ADDRESS),
            to: [to],
            subject: String(subject).replace(/[\r\n]+/g, ' '),
            html,
            ...(replyTo ? { reply_to: replyTo } : {}),
            ...(attachments?.length
                ? {
                      attachments: attachments.map((a) => ({
                          filename: a.filename,
                          content: Buffer.from(a.content, 'utf8').toString('base64'),
                          content_type: a.contentType,
                      })),
                  }
                : {}),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((err) => {
        log.error({ err: err?.message, sebep: err?.cause?.code }, '❌ Resend isteği tamamlanamadı');
        // Uçlar `error.code || error.message` gösteriyor; zaman aşımının kodu anlamsız bir sayı (23).
        throw new Error(err?.name === 'TimeoutError' ? 'E-posta servisi zamanında yanıt vermedi' : 'E-posta servisine ulaşılamadı');
    });
    if (res.ok) return;
    const body = await res.json().catch(() => null);
    const name = body?.name || '';
    // Resend'in açıklaması yalnız günlüğe yazılır, kullanıcıya gitmez.
    log.error({ status: res.status, name, aciklama: body?.message }, '❌ Resend gönderimi reddetti');
    if (name === 'daily_quota_exceeded' || name === 'monthly_quota_exceeded') {
        throw new Error(`${name === 'daily_quota_exceeded' ? 'Günlük' : 'Aylık'} e-posta gönderim sınırı doldu.`);
    }
    // Saniyelik hız sınırı: ileti kabul EDİLMEDİ, bir kez yeniden denemek çift gönderim yapmaz.
    if (res.status === 429 && retry) {
        await sleep(1000);
        return sendViaResend(key, { fromName, to, subject, html, replyTo, attachments }, false);
    }
    throw new Error(`E-posta servisi ${res.status} döndürdü`);
}

let gmailWarned = false;

/** @param {{fromName?: string, to: string, subject: string, html: string, replyTo?: string, attachments?: {filename: string, content: string, contentType: string}[]}} mail */
export async function sendSystemMail(mail) {
    const key = resendKey();
    if (key) return sendViaResend(key, mail);

    if (!gmailWarned) {
        gmailWarned = true;
        log.warn('RESEND_API_KEY yok: e-postalar EMAIL_USER Gmail hesabından gidiyor');
    }
    const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
        connectionTimeout: 10000,
        greetingTimeout: 5000,
        socketTimeout: TIMEOUT_MS,
    });
    const { fromName, ...rest } = mail;
    await transporter.sendMail({ ...rest, from: formatFrom(fromName, process.env.EMAIL_USER) });
}
