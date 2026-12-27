import { describe, expect, it } from 'vitest';
import { requestPasswordResetEmail, secondsLeft } from './accountEmail';

describe('şifre sıfırlama e-postası', () => {
    it('Hub\'a çerezsiz gider; yanıta göre sonuç döner', async () => {
        const calls = [];
        const reply = (status) => async (url, init) => {
            calls.push({ url, init });
            return new Response(null, { status });
        };
        expect(await requestPasswordResetEmail('a@firma.test', reply(204))).toBe('sent');
        expect(calls[0].url).toBe('https://hub.clyrolabs.com/api/account-email/password-reset');
        expect(calls[0].init.credentials).toBe('omit');
        expect(JSON.parse(calls[0].init.body)).toEqual({ email: 'a@firma.test' });
        expect(await requestPasswordResetEmail('a@firma.test', reply(429))).toBe('limited');
        expect(await requestPasswordResetEmail('a@firma.test', reply(503))).toBe('failed');
    });

    it('ağ hatası fırlatmaz: çağıran yedeğe geçer', async () => {
        expect(await requestPasswordResetEmail('a@firma.test', async () => { throw new TypeError('ağ'); })).toBe('failed');
    });

    it('yeniden gönderme süresi', () => {
        expect(secondsLeft(1000, 1000)).toBe(60);
        expect(secondsLeft(1000, 61_000)).toBe(0);
    });
});
