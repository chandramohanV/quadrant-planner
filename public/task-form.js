// The task form's rules that need no page: what the closed "More options" line says and what stops a save.
const TaskForm = (() => {
  function moreSummary({matrixName, goalTitle, repeatLabel, hasReminder, statusLabel, hasNotes}){
    return [matrixName, goalTitle, repeatLabel, hasReminder && "Reminder", statusLabel, hasNotes && "Notes"].filter(Boolean).join(" · ");
  }

  // An empty box means the usual length, so only a number that cannot be a length is refused.
  const minutesProblem = text => (text !== "" && Math.round(Number(text)) < 1 ? "Minutes must be 1 or more" : "");

  return { moreSummary, minutesProblem };
})();
