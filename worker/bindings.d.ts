// The database is optional until a D1 binding is enabled in hosting.json.
declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
  }
}
