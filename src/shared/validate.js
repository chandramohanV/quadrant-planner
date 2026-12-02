// Field checks for validating saved data: each list item keeps only its known fields, or the first bad field is named.
import { isRealDate } from "./dates.js";

export const isString = value => typeof value === "string";
export const isInteger = value => Number.isInteger(value);
export const isBoolean = value => typeof value === "boolean";
export const isCount = value => isInteger(value) && value >= 0;
export const isOptionalDate = value => value === "" || isRealDate(value);
// Ids end up in HTML attributes on every device, so only allow characters that can never break out of one.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const isId = value => isString(value) && ID_PATTERN.test(value);
export const isOptionalId = value => value === "" || isId(value);

export function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Returns the item with only the known fields, or the name of the first field that fails its check.
// Optional fields were added later; older app versions don't send them, so they fall back to defaults.
function pickFields(item, fields, optionalFields) {
  if (!isPlainObject(item)) return { error: "is not an object" };
  const picked = {};
  for (const [name, check] of Object.entries(fields)) {
    if (!check(item[name])) return { error: `has an invalid "${name}"` };
    picked[name] = item[name];
  }
  for (const [name, { check, fallback }] of Object.entries(optionalFields)) {
    if (item[name] === undefined) picked[name] = fallback();
    else if (check(item[name])) picked[name] = item[name];
    else return { error: `has an invalid "${name}"` };
  }
  return { picked };
}

// Checks every item of a list and that ids are unique; returns {items, ids} or {error}.
export function validateList(list, fields, label, optionalFields = {}) {
  if (!Array.isArray(list)) return { error: `${label}s must be an array` };
  const items = [];
  const ids = new Set();
  for (const [index, item] of list.entries()) {
    const { picked, error } = pickFields(item, fields, optionalFields);
    if (error) return { error: `${label} ${index} ${error}` };
    if (ids.has(picked.id)) return { error: `${label} id "${picked.id}" is repeated` };
    ids.add(picked.id);
    items.push(picked);
  }
  return { items, ids };
}
