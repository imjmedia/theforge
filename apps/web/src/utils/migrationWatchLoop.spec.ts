import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runMigrationWatchLoop } from "./migrationWatchLoop.js";
import { createSharedPoller } from "./sharedPoller.js";

describe("runMigrationWatchLoop", () => {
  it("relanza el seguimiento si tras onSettled la migración sigue activa (error de red / tope)", async () => {
    const ctrl = new AbortController();
    let follows = 0;
    let settled = 0;
    await runMigrationWatchLoop({
      signal: ctrl.signal,
      follow: async () => {
        follows += 1;
        if (follows === 1) throw new Error("red");
      },
      onSettled: () => void (settled += 1),
      isStillActive: () => follows < 3,
      sleep: async () => undefined,
    });
    assert.equal(follows, 3);
    assert.equal(settled, 3);
  });

  it("termina tras un estado terminal cuando el proyecto ya no la muestra activa", async () => {
    let follows = 0;
    await runMigrationWatchLoop({
      signal: new AbortController().signal,
      follow: async () => void (follows += 1),
      onSettled: () => undefined,
      isStillActive: () => false,
      sleep: async () => undefined,
    });
    assert.equal(follows, 1);
  });

  it("abortar detiene el bucle sin llamar a onSettled", async () => {
    const ctrl = new AbortController();
    let settled = 0;
    await runMigrationWatchLoop({
      signal: ctrl.signal,
      follow: async () => {
        ctrl.abort();
        throw new Error("Cancelado");
      },
      onSettled: () => void (settled += 1),
      isStillActive: () => true,
      sleep: async () => undefined,
    });
    assert.equal(settled, 0);
  });
});

describe("createSharedPoller", () => {
  it("dos suscriptores comparten una sola ejecución y ambos reciben las actualizaciones", async () => {
    const poller = createSharedPoller<number, string>();
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = async (_s: AbortSignal, emit: (n: number) => void) => {
      runs += 1;
      emit(1);
      await gate;
      emit(2);
      return "fin";
    };
    const a: number[] = [];
    const b: number[] = [];
    const pa = poller.subscribe("k", run, { onUpdate: (n) => a.push(n) });
    const pb = poller.subscribe("k", run, { onUpdate: (n) => b.push(n) });
    release();
    assert.deepEqual(await Promise.all([pa, pb]), ["fin", "fin"]);
    assert.equal(runs, 1);
    assert.deepEqual(a, [1, 2]);
    assert.deepEqual(b, [1, 2]);
    assert.equal(poller.size(), 0);
  });

  it("abortar un suscriptor no corta al otro; abortar al último aborta la ejecución", async () => {
    const poller = createSharedPoller<number, string>();
    let aborted = false;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = async (signal: AbortSignal) => {
      signal.addEventListener("abort", () => (aborted = true));
      await gate;
      return "fin";
    };
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = poller.subscribe("k", run, { signal: c1.signal });
    const p2 = poller.subscribe("k", run, { signal: c2.signal });
    c1.abort();
    await assert.rejects(p1, /Cancelado/);
    assert.equal(aborted, false);
    release();
    assert.equal(await p2, "fin");

    const solo = createSharedPoller<number, string>();
    let soloAborted = false;
    const c3 = new AbortController();
    const p3 = solo.subscribe("k", async (s) => new Promise<string>((_, rej) => s.addEventListener("abort", () => { soloAborted = true; rej(new Error("x")); })), { signal: c3.signal });
    c3.abort();
    await assert.rejects(p3, /Cancelado/);
    assert.equal(soloAborted, true);
    assert.equal(solo.size(), 0);
  });
});
