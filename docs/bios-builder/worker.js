import { analyse, build, compareReads, planMicrocode, readGuardRegister, readUpdates } from './firmware.js';

let first = null, second = null, info = null, updates = [];

const tasks = {
  async first(bytes) {
    first = info = null;
    info = await analyse(bytes);
    first = bytes;
    const m = info.microcode, menus = info.menus;
    return {
      size: info.size, version: info.version, flashed: info.flashed, guard: info.guard, sha256: info.sha256,
      full: info.map?.BIOS?.[1] === info.size,
      microcode: m.error ? m : { slots: m.value.slots.map(({ offset, revision, date, size, room, covers }) => ({ offset, revision, date, size, room, covers })) },
      menus: menus.error ? menus : { vendorFlag: menus.value.vendorFlag,
        rules: menus.value.rules.map(({ kind, gray, menu, entries }) => ({ kind, gray, menu, entries })),
        useful: ['DMI Link ASPM Control', 'ASPM', 'L1 Substates', 'Package C State Limit'].filter(p => menus.value.prompts.has(p)) },
    };
  },
  second(bytes) { second = bytes; },
  compare() { compareReads(first, second, info); return first.every((b, i) => b === second[i]); },
  microcode({ bytes, signature }) {
    updates = [];
    const list = readUpdates(bytes), plan = planMicrocode(info.microcode.value.slots, list).filter(p => p.slot.covers.some(c => c[0] === signature));
    if (plan.every(p => p.state === 'ready')) updates = list;
    return plan.map(p => ({ state: p.state, from: p.slot.revision, to: p.update?.revision, date: p.update?.date, need: p.update?.size, room: p.slot.room }));
  },
  async build({ microcode, menus, guard }) {
    const r = await build(first, { second, updates: microcode ? updates : [], menus, guard: readGuardRegister(guard) }, text => postMessage({ progress: text }));
    return { image: r.image, checks: r.checks, regions: r.regions, layout: r.layout, sha256: r.sha256, moved: r.moved,
      plan: r.plan.map(p => ({ offset: p.slot.offset, from: p.slot.revision, to: p.update.revision, date: p.update.date })) };
  },
};

onmessage = async ({ data: { id, task, input } }) => {
  try {
    const value = await tasks[task](input);
    postMessage({ id, value }, value?.image ? [value.image.buffer] : []);
  } catch (e) {
    postMessage({ id, error: e.message });
  }
};
