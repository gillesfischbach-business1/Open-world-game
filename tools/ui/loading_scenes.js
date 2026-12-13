// Browser-Seite der Ladebildschirm-Fotos: stellt eine Szene im laufenden Spiel (window.__letz) auf.
// Wird von tools/ui/capture_loading_shots.mjs eingespielt; Szenen-Werte stehen in tools/ui/loading_shots.json.
// Bilder werden von Hand gerechnet (Spielschleife angehalten, feste Bildzeit) – unabhängig von der Rechnergeschwindigkeit.
window.__ls = (() => {
  const L = window.__letz, P = L.player, V = P.position.constructor, S = L.scene;
  const step = (n, dt = 1 / 30) => { L.engine.stopRenderLoop(); L.engine.getDeltaTime = () => dt * 1000; for (let i = 0; i < n; i++) S.render(); };
  let camOb = null;
  /** feste Kamera; läuft nach dem Spieler-Update, Sichtpyramide wird neu berechnet (sonst falsches Wegschneiden) */
  const cam = (pos, tgt, fov) => {
    if (camOb) S.onBeforeCameraRenderObservable.remove(camOb); camOb = null; if (!pos) return;
    const p = new V(...pos), t = new V(...tgt);
    camOb = S.onBeforeCameraRenderObservable.add(() => { P.camera.position.copyFrom(p); P.camera.setTarget(t); if (fov) P.camera.fov = fov; S.updateTransformMatrix(true); });
  };
  const hour = h => { L.env.hour = h; L.env.setHour(h); };
  const norm = f => { const l = Math.hypot(f[0], f[1]); return [f[0] / l, f[1] / l]; };
  const hidePeople = (p, r) => { for (const q of L.people.list) if (q.pos.subtract(p).length() < r) q.setVisible(false); };
  /** Blëtz hinstellen, Blickrichtung f (x, z); gibt Position zurück */
  const placeBletz = (at, f, y = 19.6) => { P.ctrl.setPosition(new V(at[0], y, at[1])); P.yaw = Math.atan2(f[0], f[1]); P.camYaw = P.yaw + Math.PI; step(40); return P.position.clone(); };
  /** Kamera relativ zu Blëtz: back = hinter ihm (−vorne), side = seitlich, up = Höhe; Ziel: look nach vorne, tside seitlich, th Höhe */
  const relCam = (p, f, c) => { const s = [f[1], -f[0]];
    cam([p.x - f[0] * c.back + s[0] * c.side, p.y + c.up, p.z - f[1] * c.back + s[1] * c.side],
        [p.x + f[0] * c.look + s[0] * (c.tside ?? 0), p.y + c.th, p.z + f[1] * c.look + s[1] * (c.tside ?? 0)], c.fov); };
  /** andere Autos in der Nähe schlafen legen (sonst fliegen sie mit ins Bild) */
  const clearCars = (p, keep, r = 45) => { for (const c of [...L.traffic.cars, ...L.traffic.police]) if (!keep.includes(c) && c.kind !== 'player' && !c.body && c.pos.subtract(p).length() < r) { c.dormant = true; c.root.setEnabled(false); } };
  const putCar = (c, p, f, d, side, yaw) => { const s = [f[1], -f[0]]; c.speed = 0; c.pos.copyFrom(p.add(new V(f[0] * d + s[0] * side, -0.85, f[1] * d + s[1] * side))); c.yaw = yaw; c.body?.place(c.pos, yaw, 0); c.root.position.copyFrom(c.pos); c.root.setEnabled(true); c.sync?.(0); };

  let skyState = null;
  return {
    step, cam,
    /** reine Ansicht: Kamera von → nach */
    view(c) { hour(c.h); if (c.weather) L.env.setWeather(c.weather, 0); if (c.player) placeBletz(c.player, c.f ?? [0, 1]);
      else if (c.near) { P.ctrl.setPosition(new V(c.near[0], 40, c.near[1])); step(5); } // Blëtz außer Sicht nahe am Motiv: dort werden die Fassadenfotos geladen
      else { // Blëtz 8 m hinter die Kamera (außer Sicht), damit die Welt dort geladen/sichtbar ist
        const d = norm([c.target[0] - c.cam[0], c.target[2] - c.cam[2]]); P.ctrl.setPosition(new V(c.cam[0] - d[0] * 8, Math.min(c.cam[1], 40), c.cam[2] - d[1] * 8)); step(5); }
      if (c.hide) hidePeople(new V(c.cam[0], c.cam[1], c.cam[2]), c.hide); cam(c.cam, c.target, c.fov); step(c.warm ?? 40); },
    /** Blëtz schleudert mit dem Donnerblitz ein Auto */
    zap(c) { hour(c.h); cam(null); const f = norm(c.f), p = placeBletz(c.at, f, c.y);
      const car = L.traffic.cars.find(x => x.kind === 'traffic' && !x.bus); clearCars(p, [car]); if (car) { car.kind = 'parked'; putCar(car, p, f, c.carD, c.carSide ?? 0, P.yaw + (c.carYaw ?? 1.2)); }
      hidePeople(p, 15); relCam(p, f, c); step(3); L.combat.energy = 100; L.combat.fire(0); step(c.frames);
      if (c.refire) { L.combat.energy = 100; L.combat.fire(0); step(c.refire); } }, // zweiter Blitz: frischer Strahl, während das Auto fliegt
    /** Polizeijagd: Streifenwagen vor Blëtz, einer wird weggeschleudert */
    jagd(c) { hour(c.h); cam(null); const f = norm(c.f), p = placeBletz(c.at, f, c.y);
      L.crime(4); L.traffic.setWanted(4, p); step(8); hidePeople(p, 45);
      const pol = L.traffic.police; clearCars(p, pol.slice(0, 2)); const back = Math.atan2(-f[0], -f[1]);
      const put = () => { if (pol[0]) putCar(pol[0], p, f, c.d0, c.side0, back + (c.yaw0 ?? 0.3)); if (pol[1]) putCar(pol[1], p, f, c.d1, c.side1, back + (c.yaw1 ?? -0.25)); };
      put(); relCam(p, f, c); step(2); put(); step(1); put();
      hidePeople(p, 60);
      L.combat.energy = 100; L.combat.fire(0); step(c.frames); },
    /** Blëtz-Porträt: Kamera vor ihm */
    portrait(c) { hour(c.h); cam(null); const f = norm(c.f), p = placeBletz(c.at, f, c.y); hidePeople(p, 12); clearCars(p, [], 20); relCam(p, f, c);
      if (c.charge) { L.combat.energy = 100; } step(c.frames ?? 20); },
    /** Himmelsmaske: Himmel aus, magenta Hintergrund, gleiches Bild ohne Weiterlaufen */
    skyOff() { const sky = S.meshes.filter(m => /himmel|sky/i.test(m.name)); skyState = { sky: sky.map(m => [m, m.isEnabled()]), cc: S.clearColor.clone(), fog: S.fogMode };
      sky.forEach(m => m.setEnabled(false)); S.clearColor.set(1, 0, 1, 1); S.fogMode = 0; step(1, 1e-4); },
    skyOn() { if (!skyState) return; skyState.sky.forEach(([m, e]) => m.setEnabled(e)); S.clearColor.copyFrom(skyState.cc); S.fogMode = skyState.fog; step(1, 1e-4); skyState = null; },
  };
})();
