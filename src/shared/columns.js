// Maps an item field to a D1 column and back, so each feature can describe its own columns of a shared table.

// A column that stores the field as is. Columns added by later migrations are null on old rows, so they take a fallback.
export function column(name, field, fallback) {
  return {
    name,
    toRow: item => item[field],
    fromRow: row => (fallback === undefined ? row[name] : row[name] ?? fallback),
    field,
  };
}

// Booleans are stored as 0 or 1.
export function flagColumn(name, field) {
  return { name, field, toRow: item => (item[field] ? 1 : 0), fromRow: row => row[name] === 1 };
}

export const positionColumn = { name: "position", toRow: (item, position) => position };

export const insertSql = (table, columns) =>
  `INSERT INTO ${table} (${columns.map(c => c.name).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;

export const rowValues = (columns, item, position) => columns.map(c => c.toRow(item, position));

// Builds the item from a row; columns without a field (such as position) are left out.
export const itemFromRow = (columns, row) =>
  Object.fromEntries(columns.filter(c => c.field).map(c => [c.field, c.fromRow(row)]));
