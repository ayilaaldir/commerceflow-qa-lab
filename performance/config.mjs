export const clock = "2026-01-15";

export function numberSetting(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max)
    throw Error(
      name + " must be an integer from " + min + " through " + max + ".",
    );
  return Number(raw);
}
const ramps = {
  load: {
    peak: 15,
    max: 20,
    stages: [
      [5, "half"],
      [5, "peak"],
      [8, "peak"],
      [4, 0],
    ],
  },
  stress: {
    peak: 40,
    max: 50,
    stages: [
      [4, "quarter"],
      [4, "half"],
      [5, "peak"],
      [7, "peak"],
      [4, 0],
    ],
  },
  spike: {
    peak: 25,
    max: 30,
    stages: [
      [4, 1],
      [1, "peak"],
      [5, "peak"],
      [1, 1],
      [5, 1],
      [2, 0],
    ],
  },
};
export function workloadConfig(name) {
  if (
    ![
      "smoke",
      "load",
      "stress",
      "spike",
      "transactions",
      "threshold-probe",
    ].includes(name)
  )
    throw Error("Unknown workload.");
  const pauseMs = numberSetting("CF_PERF_PAUSE_MS", 350, 100, 2000);
  if (name === "smoke" || name === "threshold-probe") {
    const peakVus = numberSetting("CF_PERF_VUS", 1, 1, 2);
    const seconds = numberSetting("CF_PERF_SECONDS", 5, 3, 20);
    return {
      name,
      peakVus,
      pauseMs,
      schedule: {
        executor: "constant-vus",
        vus: peakVus,
        duration: seconds + "s",
        gracefulStop: "4s",
      },
    };
  }
  if (name === "transactions") {
    const peakVus = numberSetting("CF_PERF_VUS", 12, 4, 20);
    return {
      name,
      peakVus,
      pauseMs: 0,
      schedule: {
        executor: "per-vu-iterations",
        vus: peakVus,
        iterations: 1,
        maxDuration: "20s",
        gracefulStop: "4s",
      },
    };
  }
  const ramp = ramps[name];
  const peakVus = numberSetting("CF_PERF_VUS", ramp.peak, 2, ramp.max);
  const scale = numberSetting("CF_PERF_STAGE_SCALE", 1, 1, 2);
  const targets = {
    quarter: Math.max(1, Math.floor(peakVus / 4)),
    half: Math.max(1, Math.floor(peakVus / 2)),
    peak: peakVus,
  };
  const stages = ramp.stages.map(([seconds, target]) => ({
    duration: seconds * scale + "s",
    target: targets[target] ?? target,
  }));
  return {
    name,
    peakVus,
    pauseMs,
    schedule: {
      executor: "ramping-vus",
      startVUs: 1,
      stages,
      gracefulRampDown: "4s",
      gracefulStop: "4s",
    },
  };
}
