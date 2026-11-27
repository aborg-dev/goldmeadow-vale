// A simulated player that plays through the same input object the keyboard and mouse fill in (not
// by calling the simulation directly), for tools/sim-check.mjs and tools/balance.mjs.
//   const brain = makeBrain(game, { skill: 0.6 }); each tick: brain.step(input, target), then updateGame(dt, input).
// skill (0..1): how quickly it reacts to a telegraph and how often it reads it right; 0 mashes buttons.
export function makeBrain(game, o = {}) {
  const { G } = game;
  const skill = o.skill ?? 0.6, useSkills = o.skills ?? true;
  const st = { read: null, blockUntil: 0, dodgeAt: 0, dodgeYaw: 0, holdUntil: 0, releaseAt: 0, next: 0, heldAttack: false };
  const rand = (a, b) => a + Math.random() * (b - a);
  function clear(input) {
    Object.assign(input, { fwd: 0, strafe: 0, jump: false, attack: false, attackUp: false, heavy: false, dodge: false, block: false, skill: null, sprint: false });
  }
  return {
    st,
    step(input, t) {
      const p = G.player; clear(input);
      if (p.dead || !t || t.dead) { if (st.heldAttack) { input.attackUp = true; st.heldAttack = false; } return; }
      const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z, d = Math.hypot(dx, dz) - (t.radius || 0.6) - p.radius;
      const yaw = Math.atan2(dx, dz);
      input.aimYaw = yaw; input.camYaw = yaw; input.aimPitch = 0;
      input.aimPoint = new (p.pos.constructor)(t.pos.x, t.pos.y + 1.0 * (t.def?.scale || 1), t.pos.z);
      // ---- defence: read the wind-up
      const ai = t.ai, threat = ai && ai.phase === 'windup' && ai.target === p ? ai : null;
      if (threat && st.read !== threat.t0) {
        const left = (threat.wu ?? threat.move.windup) - (G.t - threat.t0), react = 0.1 + (1 - skill) * 0.3;
        if (left <= react + 0.3) {
          st.read = threat.t0;
          if (Math.random() < skill * 0.95) {
            const mv = threat.move;
            const melee = p.cls === 'warrior';
            if (mv.block !== false && !mv.guardBreak && (melee ? Math.random() < 0.7 : Math.random() < 0.25)) {
              // block; good players raise it late, in the parry window
              const late = Math.random() < skill ? Math.max(0, left - 0.17) : 0;
              st.blockFrom = G.t + late; st.blockUntil = G.t + left + 0.25;
            } else { st.dodgeAt = G.t + Math.max(0, left - 0.2); st.dodgeYaw = Math.random() < 0.5 ? 1 : -1; }
          }
        }
      }
      if (G.t >= (st.blockFrom || 1e9) && G.t < st.blockUntil) { input.block = true; return; }
      if (st.dodgeAt && G.t >= st.dodgeAt) { input.dodge = true; input.strafe = st.dodgeYaw; st.dodgeAt = 0; return; }
      if (p.act && p.act.kind === 'dodge') return;
      // ---- offence
      if (p.cls === 'warrior') {
        if (d > 1.5) { input.fwd = 1; input.sprint = d > 8 && p.stam > 40; return; }
        const careful = skill > 0.4 && p.stam < 14 && G.t - p.lastStam < 3;
        // out of breath and in reach: hold the shield up while the stamina comes back
        if (skill > 0.3 && p.stam < 25 && !(t.staggerUntil > G.t)) { input.block = true; input.fwd = -0.4; return; }
        if (G.t >= st.next && !careful && !(threat && skill > 0.5)) {
          st.next = G.t + rand(0.08, 0.2);
          const open = t.staggerUntil > G.t || t.guarding || t.def?.shell;
          if (open && Math.random() < 0.5) input.heavy = true; else input.attack = true;
        }
        if (useSkills && G.t > (st.skillAt || 0)) {
          st.skillAt = G.t + rand(2, 5);
          for (const id of ['thunder_clap', 'rend', 'execute', 'second_wind', 'battle_shout']) {
            const lv = { battle_shout: 3, rend: 4, second_wind: 5, thunder_clap: 6, execute: 8 }[id];
            if (p.level < lv || (p.cds[id] || 0) > G.t) continue;
            if (id === 'second_wind' && p.hp > p.maxHp * 0.5) continue;
            if (id === 'execute' && !(t.staggerUntil > G.t || t.hp < t.maxHp * 0.25)) continue;
            input.skill = id; break;
          }
        }
      } else {
        // a mage keeps 8-13 m away, strafing, and casts; the less skilled stand and cast, and notice too late
        if (G.t >= (st.kiteCheck || 0)) { st.kiteCheck = G.t + 0.5; st.kiting = Math.random() < 0.2 + skill * 0.75; }
        if (d < 6 && st.kiting) { input.fwd = -1; input.strafe = Math.sin(G.t * 0.7) > 0 ? 1 : -1; }
        else if (d > 14) input.fwd = 1;
        else if (st.kiting) input.strafe = Math.sin(G.t * 0.5) > 0 ? 0.6 : -0.6;
        if (d < 3 && p.stam > 20 && Math.random() < skill * 0.05) { input.dodge = true; input.fwd = -1; return; }
        const a = p.act;
        if (a && a.kind === 'cast') { if (G.t >= st.releaseAt) { input.attackUp = true; st.heldAttack = false; } return; }
        if (!a && G.t >= st.next) {
          st.next = G.t + rand(0.1, 0.3);
          if ((p.cds.frost_shard || 0) < G.t && Math.random() < 0.3) input.heavy = true;
          else { input.attack = true; st.heldAttack = true; st.releaseAt = G.t + (Math.random() < 0.4 ? rand(0.9, 1.3) : rand(0.3, 0.4)); }
        }
        if (useSkills && G.t > (st.skillAt || 0) && !p.act) {
          st.skillAt = G.t + rand(2, 5);
          for (const id of ['frost_nova', 'flame_burst', 'arcane_ward', 'pyroblast', 'mana_surge']) {
            const lv = { arcane_ward: 3, flame_burst: 4, mana_surge: 5, frost_nova: 6, pyroblast: 8 }[id];
            if (p.level < lv || (p.cds[id] || 0) > G.t) continue;
            if (id === 'frost_nova' && d > 6) continue;
            if (id === 'flame_burst' && d > 6.5) continue;
            if (id === 'mana_surge' && p.res > p.maxRes * 0.4) continue;
            input.skill = id; break;
          }
        }
      }
    },
  };
}
