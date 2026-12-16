// The D1 columns of matrices (the boards table) and the task columns the matrix owns.
import { column, flagColumn, positionColumn } from "../shared/columns.js";
import { DEFAULT_PERSONA } from "../personas/validate.js";
import { DEFAULT_REMIND_BEFORE } from "./quadrants.js";

export const BOARD_COLUMNS = [column("id", "id"), column("name", "name"), column("persona", "persona", DEFAULT_PERSONA), positionColumn];

const remindByColumn = {
  name: "remind_by",
  field: "remindBy",
  toRow: task => task.remindBy.join(","),
  fromRow: row => (row.remind_by ? row.remind_by.split(",") : []),
};

export const TASK_MATRIX_COLUMNS = [
  column("id", "id"), column("board_id", "boardId"), column("q", "q"), column("title", "title"), column("notes", "notes"),
  column("date", "date"), column("time", "time"), column("dur", "dur"), flagColumn("done", "done"), column("created", "created"),
  positionColumn,
  remindByColumn, column("remind_before", "remindBefore", DEFAULT_REMIND_BEFORE), column("remind_at", "remindAt", ""),
];
