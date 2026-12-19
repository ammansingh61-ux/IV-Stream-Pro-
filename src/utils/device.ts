export function detectIsTVDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isWide =
    typeof window !== 'undefined' &&
    window.innerWidth >= 700 &&
    window.innerWidth > window.innerHeight;
  return (
    /AFT|FireTV|TV|BRAVIA|SmartTV|GoogleTV|Tizen|Web0S|Silk|CrKey|Roku|HbbTV|Viera|NetCast/i.test(ua) ||
    (!/Mobile/i.test(ua) && /Android/i.test(ua)) ||
    isWide
  );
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
