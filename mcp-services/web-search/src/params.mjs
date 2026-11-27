// llama.cpp's web UI (and some models) send numbers/booleans as strings,
// so every tool parameter accepts both forms and is normalised here.

export class ParamError extends Error {}

export function intParam(value, { name, min, max, fallback }) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || (max !== undefined && n > max)) {
    throw new ParamError(`Invalid ${name}: must be an integer${max !== undefined ? ` between ${min} and ${max}` : ` >= ${min}`}`);
  }
  return n;
}

export function boolParam(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true') return true;
    if (v === 'false') return false;
  }
  throw new ParamError('Invalid boolean parameter: use true or false');
}

/** maxContentLength: 0 means "no limit" (returned as undefined). */
export function maxLengthParam(value, fallback) {
  const n = intParam(value, { name: 'maxContentLength', min: 0, fallback });
  return n === 0 ? undefined : n;
}
