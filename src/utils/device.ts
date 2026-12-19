export function detectIsTVDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /AFT|TV|BRAVIA|SmartTV|GoogleTV|Tizen|Web0S/i.test(ua) ||
    (!/Mobile/i.test(ua) && /Android/i.test(ua))
  );
}

export function detectIsTvOrWideScreen(): boolean {
  if (typeof window === 'undefined') return detectIsTVDevice();
  return detectIsTVDevice() || window.innerWidth >= 850;
}
