// Backup routes behind sign-in: list the daily backups and download one.
import { json, error, API_HEADERS } from "../shared/http.js";
import { listBackups, readBackup, BACKUP_DATE_PATTERN } from "./backup.js";

const LIST_PATH = "/api/backups";
const FILE_PREFIX = "/api/backups/";

// deps: {bucket} — the R2 binding, or undefined when backups aren't set up.
export async function handleBackupApi(request, pathname, { bucket }) {
  if (request.method !== "GET") return error(405, "Use GET");
  if (pathname === LIST_PATH) return json({ configured: Boolean(bucket), backups: bucket ? await listBackups(bucket) : [] });
  const date = pathname.startsWith(FILE_PREFIX) ? pathname.slice(FILE_PREFIX.length) : "";
  if (!bucket || !BACKUP_DATE_PATTERN.test(date)) return error(404, "Not found");
  const body = await readBackup(bucket, date);
  if (body === null) return error(404, `No backup for ${date}`);
  return new Response(body, { headers: { ...API_HEADERS, "Content-Type": "application/json" } });
}
