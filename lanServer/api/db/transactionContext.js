const { AsyncLocalStorage } = require("node:async_hooks");

const context = new AsyncLocalStorage();
const currentMysqlConnection = () => context.getStore()?.connection || null;
const withoutMysqlConnection = (run) => context.exit(run);

async function withMysqlConnection(connection, run) {
  const scope = { connection };
  return context.run(scope, async () => {
    try { return await run(); }
    finally { scope.connection = null; }
  });
}

async function inStoreTransaction(store, run) {
  const { pool } = require("./mysql");
  async function locked() {
    await pool.execute("SELECT id FROM restaurantes WHERE id=? FOR UPDATE", [store]);
    return run();
  }
  if (currentMysqlConnection()) return locked();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await withMysqlConnection(connection, locked);
    await connection.commit();
    return result;
  } catch(error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { currentMysqlConnection, withMysqlConnection, withoutMysqlConnection, inStoreTransaction };
