/**
 * Şifre sıfırlama e-postası Clyro Hub'dan gider: Clyro tasarımı ve hub.clyrolabs.com bağlantısıyla (Hub-Inn,
 * routes/account-email.ts). Hub yalnız canlı adresten (talent.clyrolabs.com) gelen isteği kabul eder; ulaşılamazsa ya da
 * gönderemezse çağıran Firebase'in düz e-postasını ister.
 */
const HUB_RESET_URL = 'https://hub.clyrolabs.com/api/account-email/password-reset';
/** Hub, Firebase ve e-posta sağlayıcısını bekler; bundan uzun süren istekte yedeğe geçilir. */
const TIMEOUT_MS = 15_000;

/** @returns {Promise<'sent' | 'limited' | 'failed'>} */
export async function requestPasswordResetEmail(email, doFetch = fetch) {
    try {
        const res = await doFetch(HUB_RESET_URL, {
            method: 'POST',
            credentials: 'omit',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) return 'sent';
        // Sınır bilerek konmuştur: yedek yoldan dolanılmaz.
        return res.status === 429 ? 'limited' : 'failed';
    } catch {
        return 'failed';
    }
}

/** Yeniden göndermek için beklenen süre; Hub'daki "adrese dakikada bir" sınırıyla aynı. */
export const RESEND_WAIT_S = 60;

export const secondsLeft = (sentAt, now) => Math.max(0, Math.ceil((sentAt + RESEND_WAIT_S * 1000 - now) / 1000));
