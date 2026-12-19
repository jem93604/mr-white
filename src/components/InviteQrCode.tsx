import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface InviteQrCodeProps {
  url: string;
  size?: number;
}

export function InviteQrCode({ url, size = 136 }: InviteQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    if (!url) {
      setDataUrl(null);
      return;
    }

    QRCode.toDataURL(url, {
      width: size * 2,
      errorCorrectionLevel: 'M',
      margin: 2,
      color: {
        dark: '#15122B',
        light: '#FFFFFF',
      },
    })
      .then((nextUrl) => {
        if (!cancelled) setDataUrl(nextUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setDataUrl(null);
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url, size]);

  if (failed || !url) return null;

  return (
    <div className="online-qr" data-testid="online-invite-qr">
      <div className="online-qr__frame" style={{ width: size, height: size }}>
        {dataUrl && (
          <img
            className="online-qr__img"
            src={dataUrl}
            width={size}
            height={size}
            alt="QR code to join this room"
          />
        )}
      </div>
      <span className="online-qr__caption">Scan to join</span>
    </div>
  );
}
