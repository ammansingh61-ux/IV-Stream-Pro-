declare module 'mux.js' {
  const muxjs: Record<string, unknown>;
  export default muxjs;
}

interface Window {
  muxjs?: Record<string, unknown>;
}
