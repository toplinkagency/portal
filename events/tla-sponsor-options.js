(() => {
  "use strict";
  const names = {tla:"TLA", sponsor:"Sponsor", public:"Público"};
  const key = row => row.sponsor_id || row.category;
  const label = row => row.sponsor_name ? "Sponsor · " + row.sponsor_name : names[row.category];
  function rows(event, round) {
    return (round?.categories || []).flatMap(row => {
      if (row.category !== "sponsor") return [row];
      if (event?.sponsor_mode === "none") return [];
      if (event?.sponsor_mode === "multiple") return round.sponsor_breakdown || [];
      return [row];
    });
  }
  function options(event) {
    const map = new Map();
    for (const round of event?.rounds || []) {
      for (const row of rows(event,round)) {
        if (!map.has(key(row))) map.set(key(row),row);
      }
    }
    return [...map.values()];
  }
  function choice(event,value) {
    return options(event).find(row => key(row) === value);
  }
  window.TLASponsors = Object.freeze({key,label,rows,options,choice});
})();
