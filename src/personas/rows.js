// The D1 columns of personas, and reading both personas back from rows.
import { column, itemFromRow } from "../shared/columns.js";
import { PERSONA_IDS, defaultPersonas } from "./validate.js";

const remindDaysColumn = {
  name: "remind_days",
  field: "remindDays",
  toRow: persona => persona.remindDays.join(","),
  fromRow: row => (row.remind_days ? row.remind_days.split(",").map(Number) : []),
};

export const PERSONA_COLUMNS = [
  column("id", "id"), column("remind_from", "remindFrom", ""), column("remind_to", "remindTo", ""), remindDaysColumn,
  column("default_board_id", "defaultBoardId", ""),
];

// Both personas in a fixed order; a persona without a row (nothing saved yet) gets its defaults.
export function personasFromRows(rows) {
  const defaults = defaultPersonas();
  return PERSONA_IDS.map((id, index) => {
    const row = rows.find(r => r.id === id);
    return row ? itemFromRow(PERSONA_COLUMNS, row) : defaults[index];
  });
}
