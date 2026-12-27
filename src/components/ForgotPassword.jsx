import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { secondsLeft } from '../utils/accountEmail';

const linkStyle = {
    alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
    color: '#0F766E', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
};

/** "Şifremi unuttum" bağlantısı; gönderince yerine belirgin kutu çıkar ve bir dakika yeniden gönderilemez. */
export default function ForgotPassword({ email }) {
    const { resetPassword } = useAuth();
    const [sent, setSent] = useState(null);
    const [now, setNow] = useState(() => Date.now());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const wait = sent ? secondsLeft(sent.at, now) : 0;

    useEffect(() => {
        if (wait === 0) return undefined;
        const t = setTimeout(() => setNow(Date.now()), 1000);
        return () => clearTimeout(t);
    }, [wait, now]);

    const send = async (to) => {
        setError(to ? '' : 'Önce e-posta adresini yaz.');
        if (!to) return;
        setBusy(true);
        try {
            await resetPassword(to);
            const at = Date.now();
            setSent({ email: to, at });
            setNow(at);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    const typed = email.trim();
    const boxed = sent && (!typed || typed === sent.email);
    return (
        <>
            {boxed && (
                <div role="status" style={{ padding: '14px', borderRadius: '10px', backgroundColor: '#F0FDFA', border: '1px solid #99F6E4', color: '#1E293B', fontSize: '13px', lineHeight: 1.5 }}>
                    <strong style={{ display: 'block', marginBottom: '4px', fontSize: '14px' }}>E-postanı kontrol et</strong>
                    <strong style={{ wordBreak: 'break-all' }}>{sent.email}</strong> adresiyle bir hesap varsa şifre sıfırlama bağlantısını gönderdik. Birkaç dakika içinde gelmezse istenmeyen klasörüne bak.
                </div>
            )}
            {error && <p role="alert" style={{ color: '#B91C1C', fontSize: '13px', margin: 0 }}>{error}</p>}
            {boxed && wait > 0 ? (
                <p style={{ color: '#64748B', fontSize: '13px', margin: 0 }}>Gelmedi mi? {wait} saniye sonra yeniden gönderebilirsin.</p>
            ) : (
                <button type="button" disabled={busy} style={linkStyle} onClick={() => send(boxed ? sent.email : typed)}>
                    {busy ? 'Gönderiliyor…' : boxed ? 'Yeniden gönder' : 'Şifremi unuttum'}
                </button>
            )}
        </>
    );
}
