// The app's addresses: which persona and view a path shows.
const Routes = (() => {
  const VIEW_SEGMENTS = {matrix:"", goals:"goals", list:"tasks"};
  const TODAY_PATH = "/today";  // covers both personas, so it names neither

  const QUADRANT_SEGMENT = /^q([1-4])$/;  // one quadrant of the matrix, the page a phone tile opens

  function pathFor(persona, view, quad){
    if (view === "today") return TODAY_PATH;
    const segment = quad ? `q${quad}` : VIEW_SEGMENTS[view];
    return `/${persona}${segment ? "/" + segment : ""}`;
  }

  const viewOfSegment = segment => Object.keys(VIEW_SEGMENTS).find(view => VIEW_SEGMENTS[view] === segment);

  // "/work/goals" → {persona:"work", view:"goals", quad:null}; "/today" has persona null; anything else → null.
  function parsePath(pathname){
    if (pathname === TODAY_PATH) return {persona:null, view:"today", quad:null};
    const [persona, segment = "", ...extra] = pathname.split("/").filter(Boolean);
    const quad = Number(segment.match(QUADRANT_SEGMENT)?.[1]) || null;
    const view = quad ? "matrix" : viewOfSegment(segment);
    return QuadrantSync.PERSONA_IDS.includes(persona) && view && !extra.length ? {persona, view, quad} : null;
  }

  return { pathFor, parsePath };
})();
