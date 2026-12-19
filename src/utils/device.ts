export function detectIsTVDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const hasTvUa =
    /AFT|FireTV|TV|BRAVIA|SmartTV|GoogleTV|Tizen|Web0S|Silk|CrKey|Roku|HbbTV|Viera|NetCast/i.test(ua) ||
    (!/Mobile/i.test(ua) && /Android/i.test(ua));
  const isTvScreen =
    typeof window !== 'undefined' &&
    ((window.screen && window.screen.width > window.screen.height && window.screen.width >= 1000) ||
      (window.innerWidth >= 700 && window.innerWidth > window.innerHeight));
  return hasTvUa || isTvScreen;
}

export function detectIsTVOrLandscape(): boolean {
  if (typeof window === 'undefined') return detectIsTVDevice();
  return detectIsTVDevice() || window.innerWidth > window.innerHeight;
}

export function detectIsTvOrWideScreen(): boolean {
  if (typeof window === 'undefined') return detectIsTVDevice();
  return (
    detectIsTVDevice() ||
    window.innerWidth > window.innerHeight ||
    window.innerWidth >= 700
  );
}
