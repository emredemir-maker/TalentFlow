// Sistem e-postaları: Resend anahtarı varken noreply@clyrolabs.com'dan çıkar,
// yokken Gmail yolu çalışmaya devam eder; yanıt adresi işe alımcıdır.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

const gmail = vi.hoisted(() => ({ sent: [] }));
vi.mock('nodemailer', () => ({
    default: { createTransport: () => ({ sendMail: async (m) => void gmail.sent.push(m) }) },
}));
vi.mock('../config/firebaseAdmin.js', () => ({
    db: { doc: () => ({ get: async () => ({ exists: true, data: () => ({ role: 'recruiter' }) }) }) },
    admin: { auth: () => ({ verifyIdToken: async () => ({ uid: 'u1', email: 'ik@firma.test', firebase: {} }) }) },
}));
vi.mock('./firestoreRest.js', () => ({ fsGet: vi.fn(), fsPatch: vi.fn(), fsSet: vi.fn() }));

import { formatFrom, isMailConfigured, sendSystemMail } from './mailer.js';
import emailRouter from '../routes/email.js';
import { fsSet } from './firestoreRest.js';

const realFetch = globalThis.fetch;
const mail = { fromName: 'Örnek A.Ş.', to: 'aday@ornek.test', subject: 'Konu', html: '<p>x</p>', replyTo: 'ik@firma.test' };
let calls;
let replies;

beforeEach(() => {
    gmail.sent.length = 0;
    calls = [];
    replies = [];
    vi.stubEnv('RESEND_API_KEY', 're_deneme');
    vi.stubEnv('EMAIL_USER', 'kutu@ornek.test');
    vi.stubEnv('EMAIL_PASS', 'x');
    vi.stubGlobal('fetch', async (url, init) => {
        if (url !== 'https://api.resend.com/emails') return realFetch(url, init);
        calls.push({ headers: init.headers, body: JSON.parse(init.body) });
        const [status, body] = replies.shift() || [200, { id: 'm1' }];
        if (status === 'throw') throw body;
        return new Response(JSON.stringify(body), { status });
    });
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('sendSystemMail', () => {
    it('anahtar varken noreply@clyrolabs.com adresinden, şirket adı ve yanıt adresiyle gönderir', async () => {
        await sendSystemMail(mail);
        expect(calls[0].body).toEqual({
            from: '"Örnek A.Ş." <noreply@clyrolabs.com>',
            to: ['aday@ornek.test'],
            subject: 'Konu',
            html: '<p>x</p>',
            reply_to: 'ik@firma.test',
        });
        expect(gmail.sent).toHaveLength(0);
    });

    it('anahtar yokken Gmail hesabından gönderir', async () => {
        vi.stubEnv('RESEND_API_KEY', ' ');
        await sendSystemMail(mail);
        expect(calls).toHaveLength(0);
        expect(gmail.sent[0]).toMatchObject({ from: '"Örnek A.Ş." <kutu@ornek.test>', replyTo: 'ik@firma.test' });
        vi.stubEnv('EMAIL_PASS', '');
        expect(isMailConfigured()).toBe(false);
    });

    it('takvim ekini base64 olarak iletir', async () => {
        const ics = 'BEGIN:VCALENDAR\nSUMMARY:Görüşme';
        await sendSystemMail({ ...mail, attachments: [{ filename: 'mulakat.ics', content: ics, contentType: 'text/calendar' }] });
        const [ek] = calls[0].body.attachments;
        expect(ek).toMatchObject({ filename: 'mulakat.ics', content_type: 'text/calendar' });
        expect(Buffer.from(ek.content, 'base64').toString('utf8')).toBe(ics);
    });

    it('gönderen adıyla başka bir adres eklenemez', () => {
        expect(formatFrom('A" <x@kotu.test>\r\nBcc: y', 'noreply@clyrolabs.com')).toBe(
            '"A x@kotu.test Bcc: y" <noreply@clyrolabs.com>'
        );
        expect(formatFrom('', 'a@b.test')).toBe('"Clyro Talent" <a@b.test>');
    });

    it('günlük sınır dolunca yeniden denemez ve açık hata verir', async () => {
        replies = [[429, { name: 'daily_quota_exceeded' }]];
        await expect(sendSystemMail(mail)).rejects.toThrow('Günlük e-posta gönderim sınırı doldu');
        expect(calls).toHaveLength(1);
    });

    it('saniyelik hız sınırında bir kez yeniden dener; diğer hatalarda denemez', async () => {
        replies = [[429, { name: 'rate_limit_exceeded' }]];
        await sendSystemMail(mail);
        expect(calls).toHaveLength(2);
        replies = [[500, {}]];
        await expect(sendSystemMail(mail)).rejects.toThrow('500');
        expect(calls).toHaveLength(3);
    });

    it('zaman aşımı anlaşılır hata verir', async () => {
        replies = [['throw', new DOMException('x', 'TimeoutError')]];
        await expect(sendSystemMail(mail)).rejects.toThrow('zamanında yanıt vermedi');
    });
});

describe('e-posta uçları', () => {
    let server;
    beforeAll(async () => {
        const app = express();
        app.use(express.json());
        app.use(emailRouter);
        await new Promise((resolve) => {
            server = app.listen(0, resolve);
        });
    });
    afterAll(() => new Promise((resolve) => server.close(resolve)));

    const post = (route, body) =>
        realFetch(`http://127.0.0.1:${server.address().port}/api/${route}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
            body: JSON.stringify(body),
        });

    it.each([
        ['send-feedback', { to: 'aday@ornek.test', feedbackText: 'x' }, 1],
        ['send-interview-invite', { to: 'aday@ornek.test', html: '<p>x</p>' }, 1],
        ['send-info-request', { to: 'aday@ornek.test', candidateName: 'Aday' }, 1],
        ['send-participant-invite', { participants: ['a@x.test', 'b@x.test'], joinLink: 'https://x.test' }, 2],
    ])('%s: gönderen noreply@, yanıt oturumdaki işe alımcıya', async (route, body, adet) => {
        const res = await post(route, body);
        expect(res.status).toBe(200);
        expect(calls).toHaveLength(adet);
        for (const { body: sent } of calls) {
            expect(sent.from).toMatch(/<noreply@clyrolabs\.com>$/);
            expect(sent.reply_to).toBe('ik@firma.test');
        }
    });

    it('bilgi talebi kaydına sistem kutusunun adresi yazılmaz (aday sayfası bu adresi gösteriyor)', async () => {
        await post('send-info-request', { to: 'aday@ornek.test', candidateName: 'Aday' });
        expect(fsSet.mock.lastCall[2].recruiterEmail).toBe('ik@firma.test');
    });

    it('katılımcı davetinde bir alıcının hatası diğerini durdurmaz', async () => {
        replies = [[422, {}]];
        const res = await post('send-participant-invite', { participants: ['a@x.test', 'b@x.test'], joinLink: 'https://x.test' });
        expect(await res.json()).toMatchObject({ sent: 1, failed: 1 });
    });
});
