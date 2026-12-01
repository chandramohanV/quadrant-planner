// In-memory stand-in for the D1 binding: records batches and single writes, and serves canned SELECT results
// (filtered by a single "WHERE column = ?" when the query has one).
export function createFakeD1({ boards = [], tasks = [], rev = 0, ...otherTables } = {}) {
  const tables = { boards, tasks, meta: [{ rev }], ...otherTables };
  const batches = [];
  const runs = [];
  return {
    batches,
    runs,
    tables,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { return { ...statement, args }; },
        async all() {
          const rows = tables[/FROM\s+(\w+)/i.exec(sql)[1]] ?? [];
          const where = /WHERE\s+(\w+)\s*=\s*\?/i.exec(sql);
          return { results: where ? rows.filter(row => row[where[1]] === this.args[0]) : rows };
        },
        async run() { runs.push({ sql: this.sql, args: this.args }); return { success: true, meta: { changes: 1 } }; },
      };
      return statement;
    },
    async batch(statements) { batches.push(statements); return []; },
  };
}
