import { PhysicsAggregate, PhysicsShapeType, PBRMaterial, Texture, Color3, type Mesh, type Scene } from '@babylonjs/core';
import { GeoBuilder } from './geo';
import type { WorldData } from './data';
import type { Materials } from './materials';

/**
 * Gelände als Höhenfeld (8-m-Raster) mit Physik-Kollision.
 * Farbe: offizielles Orthofoto 2025 (ACT Luxemburg, CC0; tools/lux/import_ortho.py) genau über das Raster gelegt –
 * echte Rasen, Schotter, Brachen und Plätze statt einheitlicher Wiese. Nah am Boden sorgt eine Detailkarte aus der
 * Gras-Textur für Körnung. ortho = null: wie früher die Gras-Textur.
 */
export function buildTerrain(w: WorldData, scene: Scene, mats: Materials, ortho: 'h' | 'm' | null = null): Mesh {
  const T = w.terrain, g = new GeoBuilder(), ofs = T.ofs || 0;
  const W = T.step * (T.nx - 1), D = T.step * (T.nz - 1);
  for (let j = 0; j < T.nz; j++) for (let i = 0; i < T.nx; i++) {
    const x = T.x0 + i * T.step, z = T.z0 + j * T.step;
    // UV: mit Luftbild 0…1 über das ganze Raster, sonst Meter (Kachel-Textur)
    g.vert(x, T.h[j * T.nx + i] + ofs - 0.05, z, 0, 1, 0, ortho ? i / (T.nx - 1) : x, ortho ? j / (T.nz - 1) : z);
  }
  for (let j = 0; j < T.nz - 1; j++) for (let i = 0; i < T.nx - 1; i++) {
    const a = j * T.nx + i, b = a + 1, c = a + T.nx, d = c + 1;
    g.tri(a, c, b); g.tri(b, c, d);
  }
  let mat = mats.get('grass');
  if (ortho) {
    const m = new PBRMaterial('gelaende_luftbild', scene);
    // invertY = false: Bildzeile 0 = Nordrand (z0) des Rasters
    const t = new Texture(`./data/ortho/boden_${ortho}.webp`, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = ortho === 'h' ? 8 : 4;
    m.albedoTexture = t; m.albedoColor = new Color3(0.74, 0.74, 0.72); m.metallic = 0; m.roughness = 0.95; m.environmentIntensity = 0.8;
    // Detailkarte (R = Helligkeit um 0,5, G/A = Normale, B = Rauheit), 3-m-Kachel. Nur am PC: sie schaltet im
    // PBR-Shader die Normalen-Berechnung je Pixel ein – das Gelände deckt fast den ganzen Bildschirm
    // (S20-FE-Simulator, tools/devicetest/s20fe.mjs).
    if (ortho === 'm' && !new URLSearchParams(location.search).has('bodendetail')) { mat = m; return finish(); }
    const d = new Texture('./data/ortho/detail.webp', scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    d.uScale = W / 3; d.vScale = D / 3;
    m.detailMap.texture = d; m.detailMap.isEnabled = true; m.detailMap.diffuseBlendLevel = 0.5; m.detailMap.bumpLevel = 0.6; m.detailMap.roughnessBlendLevel = 0;
    mat = m;
  }
  return finish();
  function finish() {
    const m = g.build('gelaende', scene, mat, { normals: true })!;
    m.receiveShadows = true;
    new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0, friction: 0.8 }, scene);
    return m;
  }
}
