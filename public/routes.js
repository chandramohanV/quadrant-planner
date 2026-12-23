// The app's addresses: which persona and view a path shows.
const Routes = (() => {
  const VIEW_SEGMENTS = {matrix:"", goals:"goals", list:"tasks"};
  const TODAY_PATH = "/today";  // covers both personas, so it names neither

  function pathFor(persona, view){
    if (view === "today") return TODAY_PATH;
    return `/${persona}${VIEW_SEGMENTS[view] ? "/" + VIEW_SEGMENTS[view] : ""}`;
  }

  // "/work/goals" → {persona:"work", view:"goals"}; "/today" has persona null; anything else → null.
  function parsePath(pathname){
    if (pathname === TODAY_PATH) return {persona:null, view:"today"};
    const [persona, segment = "", ...extra] = pathname.split("/").filter(Boolean);
    const view = Object.keys(VIEW_SEGMENTS).find(v => VIEW_SEGMENTS[v] === segment);
    return QuadrantSync.PERSONA_IDS.includes(persona) && view && !extra.length ? {persona, view} : null;
  }

  return { pathFor, parsePath };
})();
