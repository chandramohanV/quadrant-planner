// In-memory stand-in for the D1 binding: records batches and single writes, and serves canned SELECT results.
export function createFakeD1({ boards = [], tasks = [], rev = 0, ...otherTables } = {}) {
  const tables = { boards, tasks, meta: [{ rev }], ...otherTables };
  const batches = [];
  const runs = [];
  return {
    batches,
    runs,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { return { ...statement, args }; },
        async all() {
          const table = /FROM\s+(\w+)/i.exec(sql)[1];
          return { results: tables[table] ?? [] };
        },
        async run() { runs.push({ sql: this.sql, args: this.args }); return { success: true }; },
      };
      return statement;
    },
    async batch(statements) { batches.push(statements); return []; },
  };
}
