const flybyLayer = (() => {
  const element = id => document.getElementById(id);
  const km = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const precise = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const meanLunarDistanceKm = 384400;
  let events = [];
  let active;
  let loaded = false;
  let loading = false;
  let redraw;
  const picker = element("flyby-picker");
  const status = element("flyby-status");

  function choose(event) {
    active = event;
    element("flyby-details").hidden = !active;
    if (active) {
      element("flyby-time").textContent = event.dateTdb;
      element("flyby-distance").textContent = km.format(event.distanceKm) + " km · " +
        precise.format(event.distanceKm / meanLunarDistanceKm) + " LD";
      element("flyby-speed").textContent = precise.format(event.relativeSpeed) + " km/s";
      element("flyby-size").textContent = event.diameterM == null ? "Unknown" : precise.format(event.diameterM) + " m";
    }
    redraw?.();
  }

  picker.addEventListener("change", () => choose(events[picker.selectedIndex]));

  async function open(requestDraw) {
    redraw = requestDraw;
    if (loaded || loading) return;
    loading = true;
    status.textContent = "Loading close approaches…";
    try {
      const response = await fetch("/api/flybys");
      if (!response.ok) throw new Error("Close approaches unavailable");
      const snapshot = await response.json();
      if (!Array.isArray(snapshot.events) || typeof snapshot.source !== "string") throw new Error("Invalid close approaches snapshot");
      events = snapshot.events;
      const options = events.map(event => new Option(event.dateTdb.slice(0, 11) + " · " + event.name, event.id));
      picker.replaceChildren(...options);
      picker.hidden = events.length === 0;
      const shown = snapshot.total > events.length ? events.length + " of " + snapshot.total : events.length;
      status.textContent = snapshot.source + " · " + (events.length ? shown + " in the 60-day window" : "No encounters in the 60-day window");
      choose(events[0]);
      loaded = true;
    } catch {
      status.textContent = "Close approaches are unavailable. Switch views and try again.";
    } finally {
      loading = false;
    }
  }

  function draw(context, centerX, centerY, earthRadius, extent) {
    if (!active) return;
    const minimumRadius = earthRadius * 1.22;
    const span = Math.max(0, extent - minimumRadius);
    const relativeDistance = Math.log1p(active.distanceKm / 6371) / Math.log1p(7_480_000 / 6371);
    const radius = minimumRadius + Math.min(1, relativeDistance) * span;
    context.save();
    context.setLineDash([4, 6]);
    context.lineWidth = 1;
    context.strokeStyle = "#73dfd6c9";
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, 2 * Math.PI);
    context.stroke();
    context.restore();
  }

  return { open, draw };
})();
