/** Only explicitly published organizer copy belongs in this response. */
export function organizerHistory(current) {
  const releases = [];
  for (const release of current.history.releases) {
    if (typeof release.organizerSummary !== "string" || !release.organizerSummary.trim()) continue;
    releases.push({
      version: release.version,
      summary: release.organizerSummary,
      date: release.version === current.version ? current.date : release.publication?.date ?? null
    });
  }
  return {releases};
}
