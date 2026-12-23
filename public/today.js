// The Today page: which tasks of every matrix it lists, and under which heading.
const TodayRules = (() => {
  const SCHEDULE_QUADRANT = 2;
  const UNTIMED = "99:99"; // sorts after every clock time
  const STARTED_STATUSES = ["doing", "blocked"];

  const byDateThenTime = (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
  const byTimeThenQuadrant = (a, b) => (a.time || UNTIMED).localeCompare(b.time || UNTIMED) || a.q - b.q;

  // Ticking a started task overwrites its status with "done". Outside Schedule an undated task can only have been
  // listed as in progress, so while it is kept it stays there.
  const isStarted = task => STARTED_STATUSES.includes(task.status)
    || (task.status === "done" && task.q !== SCHEDULE_QUADRANT);

  // The first group that fits, or "" for a task Today does not list.
  function groupNameOf(task, todayIso) {
    if (task.date && task.date < todayIso) return "overdue";
    if (task.date === todayIso) return "today";
    if (isStarted(task)) return "inProgress";
    if (!task.date && task.q === SCHEDULE_QUADRANT) return "makeTimeFor";
    return "";
  }

  // keepDone names the finished tasks that are still on screen, such as one that can still be undone.
  function groupTasks(tasks, todayIso, keepDone = () => false) {
    const groups = { overdue: [], today: [], inProgress: [], makeTimeFor: [] };
    for (const task of tasks) {
      if (task.done && !keepDone(task)) continue;
      const name = groupNameOf(task, todayIso);
      if (name) groups[name].push(task);
    }
    groups.overdue.sort(byDateThenTime);
    groups.today.sort(byTimeThenQuadrant);
    return groups;
  }

  const countLeft = ({ overdue, today }) => [...overdue, ...today].filter(task => !task.done).length;

  return { groupTasks, countLeft };
})();
