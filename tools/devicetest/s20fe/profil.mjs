/**
 * Geräteprofil Samsung Galaxy S20 FE 5G (SM-G781B) – Werte aus ECHTEN Messläufen des Nutzers
 * (Messseite „Lëtz Leistungstest“, Nov. 2026): Bildschirm, Pixeldichte, Grafikchip-Name, Speicher, Kerne.
 * Hardware laut Datenblatt: Snapdragon 865 (1× Cortex-A77 2,84 GHz + 3× A77 2,42 GHz + 4× A55), Adreno 650,
 * LPDDR5 (≈ 44 GB/s), Bildschirm 1080 × 2400.
 */
export const S20FE = {
  name: 'Samsung Galaxy S20 FE (SM-G781B)',
  viewport: { width: 412, height: 765 },       // sichtbare Fläche im Browser (aus echter Messung: Stufe mid, 0,9 MP, Skalierung 1,69)
  screen: { width: 412, height: 915 },         // gemessen: screenW 412, screenH 915
  deviceScaleFactor: 2.625,                     // gemessen: dpr 2.625 → 1081 × 2402 echte Pixel
  isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-G781B Build/TP1A.220624.014) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  gpu: 'Adreno (TM) 650',                       // gemessen (WEBGL_debug_renderer_info)
  vendor: 'Qualcomm',
  deviceMemory: 4,                              // gemessen (Browser meldet höchstens 4 bzw. 8)
  cores: 8,
};
