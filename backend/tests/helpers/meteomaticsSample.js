// FIXTURES, NOT REAL METEOMATICS OUTPUT. The SHAPE follows the real response the team saw from the Meteomatics probe
// ({ status, dateGenerated, data: [{ parameter, coordinates: [{ lat, lon, dates: [{ date, value }] }] }] }).
// The numbers are invented for tests. Never copy them anywhere as rainfall or temperature.
export const hoursBetween = (from, to) => {
  const out = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 3600000) out.push(new Date(t).toISOString().slice(0, 19) + 'Z');
  return out;
};

export function fixtureForecastResponse({ from, to, precipFor = () => 0, tempFor = () => 20, status = 'OK', dateGenerated = '2026-11-14T14:25:45Z' }) {
  const hours = hoursBetween(from, to);
  const block = (parameter, valueFor) => ({
    parameter,
    coordinates: [{ lat: 24.37, lon: 88.6, dates: hours.map((date, i) => ({ date, value: valueFor(date, i) })) }],
  });
  return {
    version: '3.0',
    user: 'test_account',
    dateGenerated,
    status,
    data: [block('precip_1h:mm', precipFor), block('t_2m:C', tempFor)],
  };
}

// A fetch stand-in that answers with the given Response-like objects in order (the last one repeats).
export function fakeFetch(...answers) {
  const calls = [];
  const fn = async (url, options) => {
    calls.push({ url, options });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a instanceof Error) throw a;
    return { status: a.status ?? 200, ok: (a.status ?? 200) < 400, json: async () => a.body, text: async () => JSON.stringify(a.body ?? '') };
  };
  fn.calls = calls;
  return fn;
}
