// The Today page: which tasks of every matrix it lists, and under which heading.
const TodayRules = (() => {
  const SCHEDULE_QUADRANT = 2;
  const UNTIMED = "99:99"; // sorts after every clock time
  const STARTED_STATUSES = ["doing", "blocked"];

  const byTime = (a, b) => (a.time || UNTIMED).localeCompare(b.time || UNTIMED);
  const byDateThenTime = (a, b) => a.date.localeCompare(b.date) || byTime(a, b);
  const byTimeThenQuadrant = (a, b) => byTime(a, b) || a.q - b.q;
  const isStarted = task => STARTED_STATUSES.includes(task.status);

  // The first group that fits, or "" for a task Today does not list.
  function groupNameOf(task, todayIso) {
    if (task.date && task.date < todayIso) return "overdue";
    if (task.date === todayIso) return "today";
    if (isStarted(task)) return "inProgress";
    if (!task.date && task.q === SCHEDULE_QUADRANT) return "makeTimeFor";
    return "";
  }

  // A task just ticked stays on screen while it can still be undone. statusBeforeDone gives the status it had then, so
  // that it keeps its place, or null for a finished task that is no longer shown.
  function groupTasks(tasks, todayIso, statusBeforeDone = () => null) {
    const groups = { overdue: [], today: [], inProgress: [], makeTimeFor: [] };
    for (const task of tasks) {
      const status = task.done ? statusBeforeDone(task) : task.status;
      if (status === null) continue;
      const name = groupNameOf({ ...task, status }, todayIso);
      if (name) groups[name].push(task);
    }
    groups.overdue.sort(byDateThenTime);
    groups.today.sort(byTimeThenQuadrant);
    return groups;
  }

  const countLeft = ({ overdue, today }) => [...overdue, ...today].filter(task => !task.done).length;

  return { groupTasks, countLeft };
})();
