// In-memory stand-in for the D1 binding: records batches and serves canned SELECT results.
export function createFakeD1({ boards = [], tasks = [], rev = 0 } = {}) {
  const tables = { boards, tasks, meta: [{ rev }] };
  const batches = [];
  return {
    batches,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { return { ...statement, args }; },
        async all() {
          const table = /FROM\s+(\w+)/i.exec(sql)[1];
          return { results: tables[table] };
        },
      };
      return statement;
    },
    async batch(statements) { batches.push(statements); return []; },
  };
}
