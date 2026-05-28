import { useState, useEffect, useRef, useCallback } from "react";

// ═══════════════════════════════════════════════════════════════
// ⚠  STEP 1: PASTE YOUR GOOGLE MAPS API KEY BELOW
// ═══════════════════════════════════════════════════════════════
const GOOGLE_MAPS_API_KEY = "AIzaSyBQHs5D5jy1bLiRRqdk5mxMLcjOvNyE3es";

// ═══════════════════════════════════════════════════════════════
// SIMULATION CONSTANTS
// ═══════════════════════════════════════════════════════════════
const GRID = 10;
const BASE_LAT = 22.7196, BASE_LNG = 75.8577;
const LAT_STEP = 0.008,   LNG_STEP = 0.010;

const INTERSECTION_NAMES = [
  ["Rajwada Chowk","MG Road North","Palasia Square","Vijay Nagar Sq","Scheme 54","AB Road East"],
  ["Sarafa Bazar",  "LIG Colony",  "Old Palasia",  "Treasure Island","Ring Road N", "Niranjanpur"],
  ["Chhatripura",  "Chhawni",     "Geeta Bhawan", "South Tukoganj","Bhawarkuan",  "Rau Circle"],
  ["Siyaganj",     "Indore Jn",   "Janjir Wala",  "Bombay Hospital","Bicholi Hapsi","Sanwer Road"],
  ["Malwamil",     "Nanda Nagar", "Silicon City", "Nipania",       "Aerodrome Rd","Dewas Naka"],
  ["Mhow Naka",    "Manglia",     "Super Corridor","IIM Indore",   "Bypass Road", "Pithampur Rd"],
];

const SIGNAL_COLORS = {
  red:             "#EF4444",
  yellow:          "#EAB308",
  green:           "#22C55E",
  emergency_green: "#00FF88",
};

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════
function gridCoord(r, c) {
  return { lat: BASE_LAT + r * LAT_STEP, lng: BASE_LNG + c * LNG_STEP };
}

function haversine(a, b) {
  const R = 6371, toR = Math.PI / 180;
  const dlat = (b.lat - a.lat) * toR, dlng = (b.lng - a.lng) * toR;
  const s = Math.sin(dlat / 2) ** 2 +
            Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dlng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

// ML models simulated in JS (mirrors the Python sklearn models)
function mlPriorityScore({ dist, criticality, density, timeDispatched, numAmbulances }) {
  const raw =
    Math.max(0, (5 - dist) / 5) * 0.30 +
    (criticality / 10)           * 0.35 +
    density                      * 0.15 +
    Math.min(1, timeDispatched / 300) * 0.10 -
    numAmbulances * 0.02;
  return Math.min(0.99, Math.max(0.01, raw + (Math.random() - 0.5) * 0.05));
}

function mlPredictETA(dist, density, speed, hour) {
  const isPeak = (hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 19) ? 1 : 0;
  const eff    = Math.max(8, speed * (1 - 0.6 * density) * 0.95);
  return Math.max(
    15,
    (dist / eff) * 3600 +
    Math.ceil(dist / 0.8) * (10 + density * 25) * (1 + 0.4 * isPeak) +
    (Math.random() - 0.5) * 10
  );
}

// ═══════════════════════════════════════════════════════════════
// INITIAL STATE FACTORIES
// ═══════════════════════════════════════════════════════════════
function initGrid() {
  const intersections = {};
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const id  = `INT_${r}_${c}`;
      const pos = gridCoord(r, c);
      const signals = ["N", "S", "E", "W"].map(dir => ({
        id:            `SIG_${r}_${c}_${dir}`,
        intersectionId: id,
        direction:     dir,
        pos,
        state:
          (dir === "N" || dir === "S")
            ? (r + c) % 2 === 0 ? "green" : "red"
            : (r + c) % 2 === 0 ? "red"   : "green",
        timeRemaining: Math.floor(Math.random() * 35 + 10),
        priorityScore: 0,
        isEmergency:   false,
      }));
      intersections[id] = {
        id, pos, signals,
        density:      Math.random() * 0.5 + 0.1,
        hasEmergency: false,
        row: r, col: c,
        name: INTERSECTION_NAMES[r]?.[c] ?? `Zone ${r}-${c}`,
      };
    }
  }
  return intersections;
}

function initAmbulances() {
  return {
    AMB_001: { id:"AMB_001", pos:gridCoord(0,0), dest:gridCoord(5,4), speed:45, criticality:9, status:"en_route", dispatchTime:Date.now(),       color:"#EF4444" },
    AMB_002: { id:"AMB_002", pos:gridCoord(5,0), dest:gridCoord(1,5), speed:38, criticality:6, status:"en_route", dispatchTime:Date.now()-30000, color:"#F97316" },
    AMB_003: { id:"AMB_003", pos:gridCoord(2,5), dest:gridCoord(4,1), speed:52, criticality:8, status:"en_route", dispatchTime:Date.now()-15000, color:"#8B5CF6" },
  };
}

// ═══════════════════════════════════════════════════════════════
// GOOGLE MAPS SCRIPT LOADER
// ═══════════════════════════════════════════════════════════════
function loadGoogleMaps(apiKey) {
  return new Promise((resolve, reject) => {
    if (window.google?.maps) { resolve(window.google.maps); return; }
    const existing = document.getElementById("gmap-script");
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google.maps));
      return;
    }
    const script    = document.createElement("script");
    script.id       = "gmap-script";
    script.src      = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=geometry`;
    script.async    = true;
    script.onload   = () => resolve(window.google.maps);
    script.onerror  = () => reject(new Error("Google Maps failed to load — check your API key"));
    document.head.appendChild(script);
  });
}

// ═══════════════════════════════════════════════════════════════
// DARK MAP STYLE  (matches the dashboard's navy/slate theme)
// ═══════════════════════════════════════════════════════════════
const DARK_MAP_STYLE = [
  { elementType: "geometry",              stylers: [{ color: "#0a0e1a" }] },
  { elementType: "labels.text.stroke",    stylers: [{ color: "#0a0e1a" }] },
  { elementType: "labels.text.fill",      stylers: [{ color: "#6b7fa3" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#9fb3d4" }] },
  { featureType: "poi",                   elementType: "labels.text.fill",   stylers: [{ color: "#4a5568" }] },
  { featureType: "poi.park",              elementType: "geometry",           stylers: [{ color: "#0d1a14" }] },
  { featureType: "poi.park",              elementType: "labels.text.fill",   stylers: [{ color: "#3a5a42" }] },
  { featureType: "road",                  elementType: "geometry",           stylers: [{ color: "#1a2744" }] },
  { featureType: "road",                  elementType: "geometry.stroke",    stylers: [{ color: "#0d1628" }] },
  { featureType: "road",                  elementType: "labels.text.fill",   stylers: [{ color: "#8899bb" }] },
  { featureType: "road.highway",          elementType: "geometry",           stylers: [{ color: "#1e3a6e" }] },
  { featureType: "road.highway",          elementType: "geometry.stroke",    stylers: [{ color: "#0f2040" }] },
  { featureType: "road.highway",          elementType: "labels.text.fill",   stylers: [{ color: "#a0b8d8" }] },
  { featureType: "transit",               elementType: "geometry",           stylers: [{ color: "#0f1d33" }] },
  { featureType: "transit.station",       elementType: "labels.text.fill",   stylers: [{ color: "#556880" }] },
  { featureType: "water",                 elementType: "geometry",           stylers: [{ color: "#051428" }] },
  { featureType: "water",                 elementType: "labels.text.fill",   stylers: [{ color: "#3d5a78" }] },
  { featureType: "water",                 elementType: "labels.text.stroke", stylers: [{ color: "#051428" }] },
];

// ═══════════════════════════════════════════════════════════════
// GOOGLE MAP VIEW  — crash-proof version
// ═══════════════════════════════════════════════════════════════
function GoogleMapView({ sim, selected, setSelected, mlEnabled }) {
  const mapDivRef     = useRef(null);
  const mapRef        = useRef(null);       // google.maps.Map instance
  const mapsApiRef    = useRef(null);       // google.maps namespace (set once loaded)
  const sigCirclesRef = useRef({});
  const pulseRingsRef = useRef({});
  const ambMarkersRef = useRef({});
  const destMarkersRef= useRef({});
  const routeLinesRef = useRef({});
  const infoWindowRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [noKey, setNoKey] = useState(false);

  // ── helpers ──────────────────────────────────────────────
  // Safe LatLng factory — returns null if values are invalid
  function safeLatLng(pos) {
    if (!pos) return null;
    const lat = typeof pos.lat === "function" ? pos.lat() : pos.lat;
    const lng = typeof pos.lng === "function" ? pos.lng() : pos.lng;
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return { lat, lng };
  }

  // Remove a Google Maps object from the map safely
  function removeOverlay(ref, key) {
    try { ref.current[key]?.setMap(null); } catch (_) {}
    delete ref.current[key];
  }

  // ── init map once ─────────────────────────────────────────
  useEffect(() => {
    if (GOOGLE_MAPS_API_KEY === "YOUR_GOOGLE_MAPS_API_KEY") {
      setNoKey(true);
      return;
    }
    loadGoogleMaps(GOOGLE_MAPS_API_KEY)
      .then(maps => {
        if (!mapDivRef.current) return;
        if (mapRef.current) return; // already initialised (StrictMode double-fire)

        mapsApiRef.current = maps;

        const center = {
          lat: BASE_LAT + (GRID * LAT_STEP) / 2,
          lng: BASE_LNG + (GRID * LNG_STEP) / 2,
        };
        const map = new maps.Map(mapDivRef.current, {
          center,
          zoom: 13,
          styles: DARK_MAP_STYLE,
          mapTypeId: "roadmap",
          zoomControl: true,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
          gestureHandling: "greedy",
        });
        mapRef.current = map;
        infoWindowRef.current = new maps.InfoWindow({ pixelOffset: new maps.Size(0, -8) });
        setReady(true);
      })
      .catch(err => setError(err.message));

    // cleanup on unmount — remove every overlay
    return () => {
      [sigCirclesRef, pulseRingsRef, ambMarkersRef, destMarkersRef, routeLinesRef].forEach(ref => {
        Object.keys(ref.current).forEach(k => { try { ref.current[k]?.setMap(null); } catch (_) {} });
        ref.current = {};
      });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── sync overlays every tick ──────────────────────────────
  useEffect(() => {
    // Guard: need map + api + valid data
    if (!ready) return;
    const maps = mapsApiRef.current;
    const map  = mapRef.current;
    if (!maps || !map) return;

    // ── signal circles ──
    Object.values(sim.intersections).forEach(int => {
      const key    = int.id;
      const active = int.signals.find(s => s.isEmergency) ?? int.signals[0];
      if (!active) return;
      const color = SIGNAL_COLORS[active.state] ?? "#475569";
      const isEM  = int.hasEmergency;
      const center = safeLatLng(int.pos);
      if (!center) return;

      if (sigCirclesRef.current[key]) {
        try {
          sigCirclesRef.current[key].setOptions({
            fillColor: color, strokeColor: color,
            fillOpacity: isEM ? 0.60 : 0.28,
            strokeOpacity: isEM ? 1.0 : 0.55,
            radius: isEM ? 85 : 52,
          });
        } catch (_) {
          removeOverlay(sigCirclesRef, key); // stale — will recreate next tick
        }
      } else {
        const circle = new maps.Circle({
          map, center,
          radius: 52, fillColor: color, fillOpacity: 0.28,
          strokeColor: color, strokeOpacity: 0.55,
          strokeWeight: 1.5, clickable: true, zIndex: 2,
        });
        circle.addListener("click", () => {
          const pct = Math.round(int.density * 100);
          infoWindowRef.current.setContent(infoHtml({
            title: `📍 ${int.name}`, subtitle: int.id,
            rows: [
              ["Density",   `<span style="color:${pct>70?"#ef4444":pct>40?"#eab308":"#22c55e"};font-weight:700">${pct}%</span>`],
              ["Traffic",   pct > 70 ? "🔴 Heavy" : pct > 40 ? "🟡 Moderate" : "🟢 Light"],
              ["Emergency", int.hasEmergency
                ? '<span style="color:#00ff88;font-weight:700">ACTIVE</span>'
                : '<span style="color:#475569">CLEAR</span>'],
              ["Signals", int.signals.map(s =>
                `<span style="background:${SIGNAL_COLORS[s.state]}22;border:1px solid ${SIGNAL_COLORS[s.state]}60;color:${SIGNAL_COLORS[s.state]};padding:1px 5px;border-radius:3px;font-size:9px">${s.direction}</span>`
              ).join(" ")],
            ],
          }));
          infoWindowRef.current.setPosition(center);
          infoWindowRef.current.open(map);
        });
        sigCirclesRef.current[key] = circle;
      }

      // pulse ring
      if (isEM && !pulseRingsRef.current[key]) {
        pulseRingsRef.current[key] = new maps.Circle({
          map, center, radius: 130,
          fillColor: "#00FF88", fillOpacity: 0.06,
          strokeColor: "#00FF88", strokeOpacity: 0.30,
          strokeWeight: 1, clickable: false, zIndex: 1,
        });
      } else if (!isEM && pulseRingsRef.current[key]) {
        removeOverlay(pulseRingsRef, key);
      }
    });

    // ── ambulance markers + routes ──
    Object.values(sim.ambulances).forEach(amb => {
      const isActive   = amb.status === "en_route";
      const isSelected = selected === amb.id;
      const pos  = safeLatLng(amb.pos);
      const dest = safeLatLng(amb.dest);
      if (!pos || !dest) return; // skip if coords not yet valid

      // route polyline — always recreate instead of setPath to avoid the crash
      const routeKey = amb.id;
      if (routeLinesRef.current[routeKey]) {
        removeOverlay(routeLinesRef, routeKey);
      }
      if (isActive) {
        routeLinesRef.current[routeKey] = new maps.Polyline({
          map,
          path: [pos, dest],
          strokeColor:   amb.color,
          strokeOpacity: 0.45,
          strokeWeight:  2,
          icons: [{
            icon:   { path: maps.SymbolPath.FORWARD_OPEN_ARROW, scale: 2.5, strokeColor: amb.color },
            offset: "50%",
          }],
        });
      }

      // ambulance SVG marker
      const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
        ${isSelected ? `<circle cx="24" cy="24" r="22" fill="${amb.color}" fill-opacity="0.18" stroke="${amb.color}" stroke-width="1.5" stroke-dasharray="5 3"/>` : ""}
        <circle cx="24" cy="24" r="17" fill="${isActive ? amb.color : "#1e2d4a"}" stroke="#0a0e1a" stroke-width="2.5"/>
        <text x="24" y="30" text-anchor="middle" font-size="16" font-family="serif">&#x1F691;</text>
      </svg>`;
      const iconUrl = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svgStr)}`;
      const iconObj = { url: iconUrl, scaledSize: new maps.Size(48, 48), anchor: new maps.Point(24, 24) };

      if (ambMarkersRef.current[amb.id]) {
        try {
          ambMarkersRef.current[amb.id].setPosition(pos);
          ambMarkersRef.current[amb.id].setIcon(iconObj);
        } catch (_) {
          removeOverlay(ambMarkersRef, amb.id); // stale marker — recreate below
        }
      }
      if (!ambMarkersRef.current[amb.id]) {
        const marker = new maps.Marker({
          map, position: pos, title: amb.id,
          icon: iconObj, zIndex: 10, optimized: false,
        });
        marker.addListener("click", () => {
          setSelected(p => p === amb.id ? null : amb.id);
          const dist    = haversine(amb.pos, amb.dest);
          const elapsed = Math.round((Date.now() - amb.dispatchTime) / 1000);
          infoWindowRef.current.setContent(infoHtml({
            title: `🚑 ${amb.id}`, titleColor: amb.color,
            rows: [
              ["Speed",       `${amb.speed.toFixed(0)} km/h`],
              ["Criticality", `<span style="color:${amb.criticality>=8?"#ef4444":"#f97316"};font-weight:700">${amb.criticality}/10</span>`],
              ["Distance",    `${dist.toFixed(2)} km to dest`],
              ["Elapsed",     `${elapsed}s since dispatch`],
              ["Status",      `<span style="color:${isActive?"#22c55e":"#64748b"};text-transform:uppercase;font-weight:700">${amb.status.replace("_"," ")}</span>`],
            ],
          }));
          infoWindowRef.current.open(map, marker);
        });
        ambMarkersRef.current[amb.id] = marker;
      }

      // destination marker
      const destKey = `${amb.id}_dest`;
      const destSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">
        <rect x="2" y="2" width="26" height="26" rx="5"
          fill="${amb.color}" fill-opacity="0.12"
          stroke="${amb.color}" stroke-width="1.5" stroke-dasharray="4 2"/>
        <text x="15" y="21" text-anchor="middle" font-size="14" font-family="serif">&#x1F3E5;</text>
      </svg>`;
      const destIconUrl = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(destSvg)}`;
      const destIconObj = { url: destIconUrl, scaledSize: new maps.Size(30, 30), anchor: new maps.Point(15, 15) };

      if (destMarkersRef.current[destKey]) {
        try {
          destMarkersRef.current[destKey].setPosition(dest);
          destMarkersRef.current[destKey].setIcon(destIconObj);
        } catch (_) {
          removeOverlay(destMarkersRef, destKey);
        }
      }
      if (!destMarkersRef.current[destKey] && isActive) {
        const dm = new maps.Marker({
          map, position: dest, title: `${amb.id} destination`,
          icon: destIconObj, zIndex: 5, optimized: false,
        });
        dm.addListener("click", () => {
          infoWindowRef.current.setContent(infoHtml({
            title: "🏥 Destination",
            rows: [["Unit", amb.id], ["Lat", dest.lat.toFixed(5)], ["Lng", dest.lng.toFixed(5)]],
          }));
          infoWindowRef.current.open(map, dm);
        });
        destMarkersRef.current[destKey] = dm;
      }
    });

    // clean up orphaned markers (ambulances that were removed)
    const liveIds = new Set(Object.keys(sim.ambulances));
    [...Object.keys(ambMarkersRef.current)].forEach(id => {
      if (!liveIds.has(id)) removeOverlay(ambMarkersRef, id);
    });
    [...Object.keys(destMarkersRef.current)].forEach(key => {
      const id = key.replace("_dest", "");
      if (!liveIds.has(id)) removeOverlay(destMarkersRef, key);
    });
    [...Object.keys(routeLinesRef.current)].forEach(id => {
      if (!liveIds.has(id)) removeOverlay(routeLinesRef, id);
    });

  }, [sim, selected, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── no API key — show canvas + setup banner ───────────────
  if (noKey) {
    return (
      <div style={{ position:"relative", width:"100%", height:460, borderRadius:8, overflow:"hidden", border:"1px solid #1E2D4A" }}>
        <FallbackCanvas sim={sim} selected={selected} setSelected={setSelected} />
        <div style={{
          position:"absolute", top:0, left:0, right:0, zIndex:20,
          background:"rgba(10,14,26,0.96)", backdropFilter:"blur(6px)",
          borderBottom:"1px solid #1E2D4A", padding:"14px 20px",
        }}>
          <div style={{ fontSize:13, fontWeight:700, color:"#EF4444", marginBottom:5 }}>
            ⚠  Google Maps API Key Required
          </div>
          <div style={{ fontSize:11, color:"#94A3B8", lineHeight:1.7, marginBottom:8 }}>
            Open{" "}
            <code style={{ background:"#1E2D4A", padding:"1px 6px", borderRadius:3, color:"#F97316" }}>frontend/src/App.jsx</code>
            {" "}and replace{" "}
            <code style={{ background:"#1E2D4A", padding:"1px 6px", borderRadius:3, color:"#F97316" }}>YOUR_GOOGLE_MAPS_API_KEY</code>
            {" "}on <strong style={{ color:"#E2E8F0" }}>line 7</strong>.
          </div>
          <div style={{ fontSize:11, color:"#64748B" }}>
            Get a free key →{" "}
            <a href="https://console.cloud.google.com/apis/library/maps-backend.googleapis.com"
               target="_blank" rel="noreferrer" style={{ color:"#60A5FA" }}>Google Cloud Console</a>
            {" "}→ Enable <strong style={{ color:"#E2E8F0" }}>Maps JavaScript API</strong>
            {" "}→{" "}
            <a href="https://console.cloud.google.com/apis/credentials"
               target="_blank" rel="noreferrer" style={{ color:"#60A5FA" }}>Create API Key</a>
          </div>
          <div style={{ marginTop:6, fontSize:10, color:"#475569" }}>
            Showing simulation canvas below. Real Google Map activates immediately after the key is added.
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ height:460, display:"flex", alignItems:"center", justifyContent:"center",
        background:"#0D1220", border:"1px solid #1E2D4A", borderRadius:8,
        color:"#EF4444", fontSize:12, padding:20, textAlign:"center" }}>
        <div>
          <div style={{ fontSize:24, marginBottom:10 }}>⚠</div>
          <div style={{ marginBottom:6 }}>Map error: {error}</div>
          <div style={{ fontSize:10, color:"#64748B" }}>
            Make sure your API key is valid and{" "}
            <strong style={{ color:"#E2E8F0" }}>Maps JavaScript API</strong> is enabled in Google Cloud Console.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ position:"relative", width:"100%", height:460, borderRadius:8, overflow:"hidden", border:"1px solid #1E2D4A" }}>
      {/* Map container */}
      <div ref={mapDivRef} style={{ width:"100%", height:"100%" }} />

      {/* Legend */}
      <div style={{
        position:"absolute", bottom:14, left:14, zIndex:5,
        background:"rgba(13,18,32,0.92)", backdropFilter:"blur(8px)",
        border:"1px solid #1E2D4A", borderRadius:8, padding:"10px 14px",
      }}>
        <div style={{ fontSize:9, color:"#64748B", letterSpacing:"0.1em", marginBottom:6 }}>SIGNAL STATE</div>
        {[
          ["#22C55E","GREEN — clear passage"],
          ["#EAB308","YELLOW — caution"],
          ["#EF4444","RED — stop"],
          ["#00FF88","⚡ EMERGENCY OVERRIDE"],
        ].map(([c, l]) => (
          <div key={l} style={{ display:"flex", alignItems:"center", gap:7, marginBottom:4 }}>
            <div style={{ width:10, height:10, borderRadius:"50%", background:c, flexShrink:0 }} />
            <span style={{ fontSize:10, color:"#94A3B8" }}>{l}</span>
          </div>
        ))}
        <div style={{ borderTop:"1px solid #1E2D4A", marginTop:2, paddingTop:2 }}>
          {[["🚑","Ambulance (click for info)"],["🏥","Destination hospital"]].map(([ico,lbl]) => (
            <div key={lbl} style={{ display:"flex", alignItems:"center", gap:7, marginBottom:3 }}>
              <span style={{ fontSize:12 }}>{ico}</span>
              <span style={{ fontSize:10, color:"#94A3B8" }}>{lbl}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Live badge */}
      <div style={{
        position:"absolute", top:12, right:12, zIndex:5,
        background:"rgba(13,18,32,0.92)", backdropFilter:"blur(6px)",
        border:"1px solid #1E2D4A", borderRadius:6, padding:"5px 12px",
        fontSize:10, color:"#94A3B8",
      }}>
        <span style={{ color:"#22C55E", fontWeight:700 }}>●</span> LIVE · INDORE, MP
        {mlEnabled && <span style={{ marginLeft:10, color:"#8B5CF6" }}>🧠 ML ACTIVE</span>}
      </div>
    </div>
  );
}

// ── Shared info-window HTML builder ──────────────────────────
function infoHtml({ title, subtitle, titleColor = "#a0b4d0", rows = [] }) {
  return `
    <div style="font-family:'IBM Plex Mono',monospace;background:#0d1220;color:#e2e8f0;
                padding:13px 15px;border-radius:8px;border:1px solid #1e2d4a;min-width:200px;max-width:260px">
      <div style="font-weight:700;font-size:12px;color:${titleColor};margin-bottom:${subtitle ? 2 : 8}px">${title}</div>
      ${subtitle ? `<div style="font-size:10px;color:#64748b;margin-bottom:8px">${subtitle}</div>` : ""}
      <hr style="border:none;border-top:1px solid #1e2d4a;margin:6px 0"/>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:11px">
        ${rows.map(([k, v]) => `<span style="color:#64748b">${k}</span><span>${v}</span>`).join("")}
      </div>
    </div>`;
}

// ═══════════════════════════════════════════════════════════════
// FALLBACK CANVAS MAP (when no API key)
// ═══════════════════════════════════════════════════════════════
function FallbackCanvas({ sim, selected, setSelected }) {
  const ref = useRef(null);
  const W = 600, H = 460;
  const latMin = BASE_LAT - 0.003, latMax = BASE_LAT + GRID * LAT_STEP + 0.003;
  const lngMin = BASE_LNG - 0.004, lngMax = BASE_LNG + GRID * LNG_STEP + 0.004;
  const tx = lng => ((lng - lngMin) / (lngMax - lngMin)) * W;
  const ty = lat => H - ((lat - latMin) / (latMax - latMin)) * H;

  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, W, H);

    // Background
    ctx.fillStyle = "#0A0E1A";
    ctx.fillRect(0, 0, W, H);

    // Roads
    for (let r = 0; r < GRID; r++) {
      const y = ty(BASE_LAT + r * LAT_STEP);
      ctx.strokeStyle = "#1a2744"; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let c = 0; c < GRID; c++) {
      const x = tx(BASE_LNG + c * LNG_STEP);
      ctx.strokeStyle = "#1a2744"; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }

    // Intersections
    Object.values(sim.intersections).forEach(int => {
      const x = tx(int.pos.lng), y = ty(int.pos.lat);
      const isEM   = int.hasEmergency;
      const active = int.signals.find(s => s.isEmergency) ?? int.signals[0];
      const color  = SIGNAL_COLORS[active.state] ?? "#475569";

      if (isEM) {
        ctx.beginPath(); ctx.arc(x, y, 24, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,255,136,0.08)"; ctx.fill();
        ctx.strokeStyle = "#00FF88"; ctx.lineWidth = 1.5; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = color + "44"; ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();

      ctx.font = "7px monospace";
      ctx.fillStyle = "#4a5568";
      ctx.textAlign = "center";
      ctx.fillText(int.name.slice(0, 12), x, y + 22);
    });

    // Routes
    Object.values(sim.ambulances).filter(a => a.status === "en_route").forEach(amb => {
      ctx.beginPath();
      ctx.moveTo(tx(amb.pos.lng), ty(amb.pos.lat));
      ctx.lineTo(tx(amb.dest.lng), ty(amb.dest.lat));
      ctx.strokeStyle = amb.color;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.4;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    });

    // Ambulances
    Object.values(sim.ambulances).forEach(amb => {
      const x = tx(amb.pos.lng), y = ty(amb.pos.lat);
      if (selected === amb.id) {
        ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2);
        ctx.strokeStyle = amb.color; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.5;
        ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fillStyle = amb.status === "arrived" ? "#1E2D4A" : amb.color;
      ctx.fill();
      ctx.strokeStyle = "#0A0E1A"; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.font = "11px serif";
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText("🚑", x, y + 4);
      ctx.font = "bold 8px monospace";
      ctx.fillStyle = amb.color;
      ctx.fillText(amb.id, x, y - 18);
    });

    ctx.textAlign = "left";
  }, [sim, selected]);

  function handleClick(e) {
    const rect = ref.current.getBoundingClientRect();
    const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
    let hit = null;
    Object.values(sim.ambulances).forEach(amb => {
      if (Math.hypot(cx - tx(amb.pos.lng), cy - ty(amb.pos.lat)) < 18) hit = amb.id;
    });
    setSelected(p => p === hit ? null : hit);
  }

  return (
    <canvas
      ref={ref}
      width={W} height={H}
      style={{ width:"100%", height:"100%", cursor:"pointer", marginTop:90 }}
      onClick={handleClick}
    />
  );
}

// ═══════════════════════════════════════════════════════════════
// ROOT APP
// ═══════════════════════════════════════════════════════════════
export default function App() {
  const [intersections, setIntersections] = useState(() => initGrid());
  const [ambulances,    setAmbulances]    = useState(() => initAmbulances());
  const [stats, setStats] = useState({
    totalEmergencies: 3, signalsOverridden: 0, minutesSaved: 0, startTime: Date.now(),
  });
  const [log,        setLog]        = useState([]);
  const [selected,   setSelected]   = useState(null);
  const [activeTab,  setActiveTab]  = useState("map");
  const [mlEnabled,  setMlEnabled]  = useState(true);
  const tickRef = useRef(0);
  const mlRef   = useRef(true);
  mlRef.current = mlEnabled;

  const addLog = useCallback((msg, type = "info") =>
    setLog(prev => [{ time: Date.now(), msg, type }, ...prev].slice(0, 60)), []);

  // ── Simulation tick ───────────────────────────────────────
  useEffect(() => {
    const id = setInterval(() => {
      tickRef.current++;
      const now = Date.now();

      // Advance signal timers
      setIntersections(prev => {
        const next = {};
        Object.values(prev).forEach(int => {
          const sigs = int.signals.map(sig => {
            if (sig.isEmergency) {
              const t = Math.max(0, sig.timeRemaining - 1);
              if (t === 0) return { ...sig, isEmergency: false, state: "red", timeRemaining: 40, priorityScore: 0 };
              return { ...sig, timeRemaining: t };
            }
            const t = Math.max(0, sig.timeRemaining - 1);
            if (t > 0) return { ...sig, timeRemaining: t };
            const ns = sig.state === "green" ? "yellow" : sig.state === "yellow" ? "red" : "green";
            const nt = sig.state === "green" ? 5 : sig.state === "yellow" ? 40 : 35;
            return { ...sig, state: ns, timeRemaining: nt };
          });
          next[int.id] = {
            ...int,
            signals:      sigs,
            density:      Math.max(0.05, Math.min(0.95, int.density + (Math.random() - 0.5) * 0.04)),
            hasEmergency: sigs.some(s => s.isEmergency),
          };
        });
        return next;
      });

      // Move ambulances + ML preemption
      setAmbulances(prev => {
        const next = { ...prev };
        const activeCount = Object.values(next).filter(a => a.status === "en_route").length;

        Object.keys(next).forEach(aid => {
          const amb = next[aid];
          if (amb.status !== "en_route") return;
          const dist = haversine(amb.pos, amb.dest);

          if (dist < 0.06) {
            next[aid] = { ...amb, status: "arrived" };
            addLog(`${aid} arrived at destination`, "success");
            setTimeout(() => {
              const r1 = Math.floor(Math.random() * GRID), c1 = Math.floor(Math.random() * GRID);
              const r2 = Math.floor(Math.random() * GRID), c2 = Math.floor(Math.random() * GRID);
              setAmbulances(a => ({
                ...a,
                [aid]: {
                  ...a[aid],
                  pos: gridCoord(r1, c1), dest: gridCoord(r2, c2),
                  speed: 35 + Math.random() * 25,
                  criticality: 5 + Math.floor(Math.random() * 6),
                  status: "en_route", dispatchTime: Date.now(),
                },
              }));
              setStats(s => ({ ...s, totalEmergencies: s.totalEmergencies + 1 }));
            }, 2000);
            return;
          }

          const ratio = Math.min(1, (amb.speed / 3600) / dist);
          next[aid] = {
            ...amb,
            pos: {
              lat: amb.pos.lat + (amb.dest.lat - amb.pos.lat) * ratio,
              lng: amb.pos.lng + (amb.dest.lng - amb.pos.lng) * ratio,
            },
          };

          // ML-driven signal preemption every 3 ticks
          if (mlRef.current && tickRef.current % 3 === 0) {
            const timeD = (now - amb.dispatchTime) / 1000;
            setIntersections(ints => {
              const updated = { ...ints };
              Object.values(updated).forEach(int => {
                const d = haversine(amb.pos, int.pos);
                if (d >= 1.2) return;
                const score = mlPriorityScore({
                  dist: d, criticality: amb.criticality,
                  density: int.density, timeDispatched: timeD,
                  numAmbulances: activeCount - 1,
                });
                const newSigs = int.signals.map(sig => {
                  if (!sig.isEmergency && score > 0.70 && sig.state !== "green") {
                    setStats(s => ({
                      ...s,
                      signalsOverridden: s.signalsOverridden + 1,
                      minutesSaved:      s.minutesSaved + 0.8 + Math.random() * 1.5,
                    }));
                    addLog(
                      `ML override: ${sig.id.slice(0, 16)} → EMERGENCY GREEN (${score.toFixed(2)})`,
                      "emergency"
                    );
                    return { ...sig, state: "emergency_green", isEmergency: true, timeRemaining: 60, priorityScore: score };
                  }
                  return { ...sig, priorityScore: score };
                });
                updated[int.id] = { ...int, signals: newSigs, hasEmergency: newSigs.some(s => s.isEmergency) };
              });
              return updated;
            });
          }
        });
        return next;
      });
    }, 1000);

    return () => clearInterval(id);
  }, [addLog]);

  // ── Dispatch new unit ─────────────────────────────────────
  function dispatchNew() {
    const colors = ["#EC4899", "#06B6D4", "#84CC16", "#F59E0B", "#EF4444"];
    const newId  = `AMB_${Date.now().toString().slice(-4)}`;
    const r1 = Math.floor(Math.random() * GRID), c1 = Math.floor(Math.random() * GRID);
    const r2 = Math.floor(Math.random() * GRID), c2 = Math.floor(Math.random() * GRID);
    setAmbulances(prev => ({
      ...prev,
      [newId]: {
        id: newId,
        pos: gridCoord(r1, c1), dest: gridCoord(r2, c2),
        speed: 40 + Math.random() * 20, criticality: 7 + Math.floor(Math.random() * 4),
        status: "en_route", dispatchTime: Date.now(),
        color: colors[Math.floor(Math.random() * colors.length)],
      },
    }));
    setStats(s => ({ ...s, totalEmergencies: s.totalEmergencies + 1 }));
    addLog(`New dispatch: ${newId}`, "info");
  }

  // ── Derived values ────────────────────────────────────────
  const fmt = s => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sc = s % 60;
    return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sc).padStart(2,"0")}`;
  };
  const uptime     = Math.floor((Date.now() - stats.startTime) / 1000);
  const activeAmbs = Object.values(ambulances).filter(a => a.status === "en_route");
  const selAmb     = selected ? ambulances[selected] : null;
  const hour       = new Date().getHours();
  const etaPreds   = selAmb?.status === "en_route"
    ? Object.values(intersections)
        .map(int => ({
          int,
          dist:  haversine(selAmb.pos, int.pos),
          eta:   mlPredictETA(haversine(selAmb.pos, int.pos), int.density, selAmb.speed, hour),
          score: mlPriorityScore({
            dist:            haversine(selAmb.pos, int.pos),
            criticality:     selAmb.criticality,
            density:         int.density,
            timeDispatched:  (Date.now() - selAmb.dispatchTime) / 1000,
            numAmbulances:   activeAmbs.length - 1,
          }),
        }))
        .filter(p => p.dist < 2.5)
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 5)
    : [];

  const sim = {
    intersections, ambulances, stats,
    mlModels: { etaAccuracy: 0.929, priorityAccuracy: 0.961 },
  };

  // ── Render ─────────────────────────────────────────────────
  return (
    <div style={{ fontFamily:"'IBM Plex Mono','Courier New',monospace", background:"#0A0E1A", minHeight:"100vh", color:"#E2E8F0", fontSize:13 }}>

      {/* HEADER */}
      <div style={{ background:"#0D1220", borderBottom:"1px solid #1E2D4A", padding:"10px 20px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          <div style={{ width:32, height:32, background:"linear-gradient(135deg,#EF4444,#F97316)", borderRadius:8, display:"flex", alignItems:"center", justifyContent:"center", fontSize:16 }}>🚑</div>
          <div>
            <div style={{ fontSize:14, fontWeight:700, color:"#F1F5F9", letterSpacing:"0.05em" }}>SMART AMBULANCE PRIORITY SYSTEM</div>
            <div style={{ fontSize:10, color:"#64748B", letterSpacing:"0.1em" }}>ML-POWERED TRAFFIC SIGNAL CONTROL · INDORE, MADHYA PRADESH</div>
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          <Pill color="#22C55E" label="SYSTEM ONLINE" />
          <Pill color={mlEnabled ? "#8B5CF6" : "#475569"} label={mlEnabled ? "ML ACTIVE" : "ML PAUSED"}
                onClick={() => setMlEnabled(v => !v)} pointer />
          <span style={{ fontSize:10, color:"#64748B" }}>UPTIME: {fmt(uptime)}</span>
        </div>
      </div>

      {/* STATS BAR */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(5,1fr)", borderBottom:"1px solid #1E2D4A" }}>
        {[
          { label:"ACTIVE UNITS",        val: activeAmbs.length,               color:"#EF4444" },
          { label:"SIGNALS OVERRIDDEN",  val: stats.signalsOverridden,          color:"#F97316" },
          { label:"MINUTES SAVED",       val: stats.minutesSaved.toFixed(1),    color:"#22C55E" },
          { label:"EMERGENCIES HANDLED", val: stats.totalEmergencies,           color:"#8B5CF6" },
          { label:"ML ACCURACY",         val: `${((sim.mlModels.etaAccuracy + sim.mlModels.priorityAccuracy) / 2 * 100).toFixed(1)}%`, color:"#06B6D4" },
        ].map((s, i) => (
          <div key={s.label} style={{ background:"#0D1220", padding:"9px 16px", borderRight: i < 4 ? "1px solid #1E2D4A" : "none" }}>
            <div style={{ fontSize:9, color:"#64748B", letterSpacing:"0.1em", marginBottom:3 }}>{s.label}</div>
            <div style={{ fontSize:22, fontWeight:700, color:s.color, fontFamily:"inherit" }}>{s.val}</div>
          </div>
        ))}
      </div>

      {/* TABS */}
      <div style={{ display:"flex", background:"#0D1220", borderBottom:"1px solid #1E2D4A", padding:"0 20px" }}>
        {[["map","🗺  CITY MAP"],["analytics","📊 ANALYTICS"],["ml","🧠 ML ENGINE"]].map(([t, l]) => (
          <button key={t} onClick={() => setActiveTab(t)} style={{
            background:"none", border:"none", borderBottom:`2px solid ${activeTab === t ? "#8B5CF6" : "transparent"}`,
            color: activeTab === t ? "#E2E8F0" : "#64748B", padding:"9px 20px", cursor:"pointer",
            fontSize:10, letterSpacing:"0.1em", fontFamily:"inherit",
          }}>{l}</button>
        ))}
      </div>

      {/* BODY */}
      <div style={{ display:"flex", height:"calc(100vh - 148px)", overflow:"hidden" }}>

        {/* SIDEBAR */}
        <div style={{ width:220, background:"#0D1220", borderRight:"1px solid #1E2D4A", overflow:"auto", flexShrink:0 }}>
          <div style={{ padding:"8px 14px", borderBottom:"1px solid #1E2D4A", fontSize:9, color:"#64748B", letterSpacing:"0.1em" }}>
            ACTIVE UNITS ({activeAmbs.length})
          </div>
          {Object.values(ambulances).map(amb => (
            <AmbCard key={amb.id} amb={amb} selected={selected === amb.id}
              onClick={() => setSelected(p => p === amb.id ? null : amb.id)} />
          ))}
          <div style={{ padding:"10px 12px" }}>
            <button onClick={dispatchNew} style={{
              width:"100%", padding:"7px 0",
              background:"rgba(239,68,68,0.12)", border:"1px solid rgba(239,68,68,0.35)",
              borderRadius:5, color:"#FCA5A5", cursor:"pointer", fontSize:10,
              fontFamily:"inherit", letterSpacing:"0.08em",
            }}>+ DISPATCH NEW UNIT</button>
          </div>

          {/* ML ETA Predictions for selected amb */}
          {etaPreds.length > 0 && (
            <div style={{ borderTop:"1px solid #1E2D4A" }}>
              <div style={{ padding:"8px 14px", fontSize:9, color:"#8B5CF6", letterSpacing:"0.1em" }}>🧠 ML ETA PREDICTIONS</div>
              {etaPreds.map(p => (
                <div key={p.int.id} style={{ padding:"5px 14px", borderBottom:"1px solid rgba(30,45,74,0.4)" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:9 }}>
                    <span style={{ color:"#94A3B8" }}>{p.int.name.slice(0, 15)}</span>
                    <span style={{ color: p.score > 0.7 ? "#EF4444" : p.score > 0.5 ? "#F97316" : "#64748B" }}>
                      {p.score > 0.7 ? "HIGH" : p.score > 0.5 ? "MED" : "LOW"}
                    </span>
                  </div>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:10, marginTop:2 }}>
                    <span style={{ color:"#E2E8F0" }}>{Math.round(p.eta)}s</span>
                    <span style={{ color:"#64748B" }}>{p.dist.toFixed(2)}km</span>
                  </div>
                  <div style={{ height:3, background:"#1E2D4A", borderRadius:2, marginTop:3 }}>
                    <div style={{
                      height:3, borderRadius:2, transition:"width 0.3s",
                      width: `${p.score * 100}%`,
                      background: p.score > 0.7 ? "#EF4444" : p.score > 0.5 ? "#F97316" : "#22C55E",
                    }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* CONTENT */}
        <div style={{ flex:1, overflow:"auto", padding:16 }}>
          {activeTab === "map"       && <GoogleMapView sim={sim} selected={selected} setSelected={setSelected} mlEnabled={mlEnabled} />}
          {activeTab === "analytics" && <AnalyticsView sim={sim} />}
          {activeTab === "ml"        && <MLView sim={sim} mlEnabled={mlEnabled} />}
        </div>

        {/* LOG */}
        <div style={{ width:230, background:"#0D1220", borderLeft:"1px solid #1E2D4A", overflow:"auto", flexShrink:0 }}>
          <div style={{ padding:"8px 14px", borderBottom:"1px solid #1E2D4A", fontSize:9, color:"#64748B", letterSpacing:"0.1em" }}>SYSTEM LOG</div>
          <div style={{ padding:6 }}>
            {log.length === 0 && <div style={{ padding:8, fontSize:9, color:"#475569", textAlign:"center" }}>Awaiting events...</div>}
            {log.slice(0, 35).map((e, i) => (
              <div key={i} style={{ padding:"4px 8px", borderRadius:3, marginBottom:2,
                background: e.type === "emergency" ? "rgba(239,68,68,0.08)" : e.type === "success" ? "rgba(34,197,94,0.08)" : "transparent" }}>
                <div style={{ fontSize:8, color:"#475569", marginBottom:1 }}>{new Date(e.time).toLocaleTimeString()}</div>
                <div style={{ fontSize:9, lineHeight:1.4,
                  color: e.type === "emergency" ? "#FCA5A5" : e.type === "success" ? "#86EFAC" : "#94A3B8" }}>
                  {e.msg}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// SHARED SMALL COMPONENTS
// ═══════════════════════════════════════════════════════════════
function Pill({ color, label, onClick, pointer }) {
  return (
    <div onClick={onClick} style={{
      display:"flex", alignItems:"center", gap:5,
      padding:"3px 10px", background:`${color}15`, border:`1px solid ${color}40`,
      borderRadius:20, cursor: pointer ? "pointer" : "default",
    }}>
      <div style={{ width:6, height:6, borderRadius:"50%", background:color }} />
      <span style={{ fontSize:9, color, letterSpacing:"0.1em" }}>{label}</span>
    </div>
  );
}

function AmbCard({ amb, selected, onClick }) {
  const dist = haversine(amb.pos, amb.dest);
  return (
    <div onClick={onClick} style={{
      padding:"9px 14px", borderBottom:"1px solid #1E2D4A", cursor:"pointer",
      background: selected ? "rgba(139,92,246,0.1)" : "transparent",
      borderLeft: `2px solid ${selected ? amb.color : "transparent"}`,
      transition:"all 0.2s",
    }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:4 }}>
        <span style={{ fontSize:11, color:amb.color, fontWeight:700 }}>{amb.id}</span>
        <span style={{
          fontSize:8, padding:"1px 5px", borderRadius:3, letterSpacing:"0.06em",
          background: amb.status === "en_route" ? "rgba(34,197,94,0.2)" : "rgba(100,116,139,0.2)",
          color:      amb.status === "en_route" ? "#86EFAC" : "#94A3B8",
        }}>
          {amb.status.toUpperCase().replace("_", " ")}
        </span>
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:4, fontSize:9, color:"#64748B" }}>
        <div><div>SPD</div><div style={{ color:"#E2E8F0" }}>{amb.speed.toFixed(0)}km/h</div></div>
        <div><div>CRIT</div><div style={{ color: amb.criticality >= 8 ? "#EF4444" : "#F97316" }}>{amb.criticality}/10</div></div>
        <div><div>DIST</div><div style={{ color:"#E2E8F0" }}>{dist.toFixed(1)}km</div></div>
      </div>
    </div>
  );
}

// ─── Analytics & ML views (unchanged from original) ──────────
function AnalyticsView({ sim }) {
  const ints  = Object.values(sim.intersections);
  const total = ints.reduce((s, i) => s + i.signals.length, 0);
  const counts = { red:0, yellow:0, green:0, emergency_green:0 };
  ints.forEach(i => i.signals.forEach(s => counts[s.state]++));
  const bands = [
    { label:"Low  (0–30%)",  count: ints.filter(i => i.density < 0.3).length,                   color:"#22C55E" },
    { label:"Med  (30–70%)", count: ints.filter(i => i.density >= 0.3 && i.density < 0.7).length, color:"#EAB308" },
    { label:"High (70%+)",   count: ints.filter(i => i.density >= 0.7).length,                   color:"#EF4444" },
  ];
  const maxB = Math.max(...bands.map(b => b.count));
  const ambs = Object.values(sim.ambulances);
  const stateLabels = { red:"RED", yellow:"YELLOW", green:"GREEN", emergency_green:"EMERGENCY" };

  return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
      {[
        {
          title: "SIGNAL STATE DISTRIBUTION",
          content: (
            <div>
              {["red","yellow","green","emergency_green"].map(st => (
                <div key={st} style={{ marginBottom:8 }}>
                  <div style={{ display:"flex", justifyContent:"space-between", marginBottom:2, fontSize:10 }}>
                    <span style={{ color:SIGNAL_COLORS[st] }}>{stateLabels[st]}</span>
                    <span style={{ color:SIGNAL_COLORS[st] }}>{counts[st]}</span>
                  </div>
                  <div style={{ height:5, background:"#1E2D4A", borderRadius:3 }}>
                    <div style={{ height:5, width:`${(counts[st]/total)*100}%`, background:SIGNAL_COLORS[st], borderRadius:3, transition:"width 0.5s" }} />
                  </div>
                </div>
              ))}
              <div style={{ fontSize:9, color:"#475569", marginTop:8 }}>
                Green efficiency: {Math.round(((counts.green + counts.emergency_green) / total) * 100)}%
              </div>
            </div>
          ),
        },
        {
          title: "TRAFFIC DENSITY BANDS",
          content: (
            <div>
              {bands.map(b => (
                <div key={b.label} style={{ marginBottom:10 }}>
                  <div style={{ display:"flex", justifyContent:"space-between", marginBottom:3, fontSize:10 }}>
                    <span style={{ color:"#94A3B8" }}>{b.label}</span>
                    <span style={{ color:b.color }}>{b.count}</span>
                  </div>
                  <div style={{ height:16, background:"#1E2D4A", borderRadius:3, overflow:"hidden" }}>
                    <div style={{ height:16, width:`${(b.count/maxB)*100}%`, background:b.color, borderRadius:3, opacity:0.8, transition:"width 0.5s" }} />
                  </div>
                </div>
              ))}
            </div>
          ),
        },
        {
          title: "SYSTEM PERFORMANCE",
          content: (
            <div>
              {[
                ["Emergency Active",      ints.filter(i => i.hasEmergency).length + "/" + GRID*GRID, "#00FF88"],
                ["High Density Zones",    ints.filter(i => i.density > 0.7).length + " intersections", "#EF4444"],
                ["Avg Criticality",       (ambs.reduce((s,a)=>s+a.criticality,0)/ambs.length).toFixed(1)+"/10", "#F97316"],
                ["Active ML Preemptions", ints.reduce((s,i)=>s+i.signals.filter(sg=>sg.isEmergency).length,0), "#22C55E"],
                ["ETA Model MAE",         "~100 seconds", "#8B5CF6"],
                ["Priority Accuracy",     "96.1%",         "#06B6D4"],
              ].map(([k, v, c]) => (
                <div key={k} style={{ display:"flex", justifyContent:"space-between", padding:"5px 0", borderBottom:"1px solid rgba(30,45,74,0.5)", fontSize:10 }}>
                  <span style={{ color:"#94A3B8" }}>{k}</span>
                  <span style={{ color:c, fontWeight:600 }}>{v}</span>
                </div>
              ))}
            </div>
          ),
        },
        {
          title: "UNIT STATUS TABLE",
          content: (
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:10 }}>
              <thead>
                <tr>{["ID","SPEED","CRIT","STATUS"].map(h => <th key={h} style={{ textAlign:"left", color:"#475569", fontWeight:400, padding:"3px 0", letterSpacing:"0.08em" }}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {ambs.map(a => (
                  <tr key={a.id}>
                    <td style={{ padding:"3px 0", color:a.color, fontWeight:700 }}>{a.id}</td>
                    <td style={{ padding:"3px 0", color:"#94A3B8" }}>{a.speed.toFixed(0)}</td>
                    <td style={{ padding:"3px 0" }}>
                      <span style={{ background:a.criticality>=8?"rgba(239,68,68,0.2)":"rgba(249,115,22,0.2)", color:a.criticality>=8?"#FCA5A5":"#FED7AA", padding:"1px 5px", borderRadius:3 }}>
                        {a.criticality}/10
                      </span>
                    </td>
                    <td style={{ padding:"3px 0", color:a.status==="en_route"?"#22C55E":"#64748B", textTransform:"uppercase" }}>{a.status.replace("_"," ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ),
        },
      ].map(card => (
        <div key={card.title} style={{ background:"#0D1220", border:"1px solid #1E2D4A", borderRadius:8, padding:14 }}>
          <div style={{ fontSize:9, color:"#64748B", letterSpacing:"0.1em", marginBottom:12 }}>{card.title}</div>
          {card.content}
        </div>
      ))}
    </div>
  );
}

function MLView({ sim }) {
  const flow = [
    { id:"A", label:"GPS Input",      desc:"Ambulance + destination",  color:"#3B82F6" },
    { id:"B", label:"Traffic Sensor", desc:"Density data",             color:"#3B82F6" },
    { id:"C", label:"Feature Eng.",   desc:"7 input features",         color:"#8B5CF6" },
    { id:"D", label:"GBT ETA Model",  desc:"n=200, depth=5, lr=0.05",  color:"#EC4899" },
    { id:"E", label:"RF Priority",    desc:"n=150, depth=8, balanced", color:"#EC4899" },
    { id:"F", label:"Priority Engine",desc:"Threshold ≥ 0.70",         color:"#F97316" },
    { id:"G", label:"Signal Override",desc:"Emergency green corridor",  color:"#22C55E" },
    { id:"H", label:"Google Maps UI", desc:"Live markers + overlays",  color:"#06B6D4" },
  ];
  const feats = [
    { name:"distance_km",     imp:0.571, color:"#8B5CF6" },
    { name:"base_speed",      imp:0.281, color:"#3B82F6" },
    { name:"traffic_density", imp:0.125, color:"#EF4444" },
    { name:"weather_factor",  imp:0.018, color:"#22C55E" },
    { name:"num_intersections",imp:0.003,color:"#F97316" },
    { name:"time_of_day",     imp:0.002, color:"#EAB308" },
  ];

  return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
      <div style={{ gridColumn:"1/-1", background:"#0D1220", border:"1px solid #1E2D4A", borderRadius:8, padding:14 }}>
        <div style={{ fontSize:9, color:"#64748B", letterSpacing:"0.1em", marginBottom:14 }}>ML PIPELINE ARCHITECTURE</div>
        <div style={{ display:"flex", flexWrap:"wrap", alignItems:"center" }}>
          {flow.map((f, i) => (
            <div key={f.id} style={{ display:"flex", alignItems:"center" }}>
              <div style={{ background:`${f.color}12`, border:`1px solid ${f.color}35`, borderRadius:6, padding:"6px 10px", minWidth:108 }}>
                <div style={{ fontSize:8, color:f.color, letterSpacing:"0.1em", marginBottom:1, fontWeight:700 }}>{f.id}</div>
                <div style={{ fontSize:10, color:"#E2E8F0", fontWeight:600 }}>{f.label}</div>
                <div style={{ fontSize:8, color:"#64748B", marginTop:1 }}>{f.desc}</div>
              </div>
              {i < flow.length - 1 && <div style={{ color:"#1E2D4A", margin:"0 3px", fontSize:12 }}>→</div>}
            </div>
          ))}
        </div>
      </div>

      <div style={{ background:"#0D1220", border:"1px solid #1E2D4A", borderRadius:8, padding:14 }}>
        <div style={{ fontSize:9, color:"#64748B", letterSpacing:"0.1em", marginBottom:12 }}>MODEL SPECS</div>
        {[
          { name:"ETA Predictor — GradientBoostingRegressor",  rows:[["Estimators","200"],["LR","0.05"],["Depth","5"],["Accuracy","92.9%"],["Metric","MAE ~100s"]] },
          { name:"Priority Classifier — RandomForestClassifier",rows:[["Estimators","150"],["Weight","balanced"],["Depth","8"],["Accuracy","96.1%"],["Classes","LOW/MED/HIGH"]] },
        ].map(m => (
          <div key={m.name} style={{ background:"#0A0E1A", border:"1px solid #1E2D4A", borderRadius:5, padding:10, marginBottom:8 }}>
            <div style={{ fontSize:10, color:"#E2E8F0", fontWeight:600, marginBottom:6 }}>{m.name}</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"3px 0", fontSize:9 }}>
              {m.rows.map(([k,v]) => (
                <><span key={k} style={{ color:"#64748B" }}>{k}</span><span style={{ color:"#E2E8F0" }}>{v}</span></>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div style={{ background:"#0D1220", border:"1px solid #1E2D4A", borderRadius:8, padding:14 }}>
        <div style={{ fontSize:9, color:"#64748B", letterSpacing:"0.1em", marginBottom:12 }}>FEATURE IMPORTANCE — ETA MODEL</div>
        {feats.map(f => (
          <div key={f.name} style={{ marginBottom:7 }}>
            <div style={{ display:"flex", justifyContent:"space-between", marginBottom:2, fontSize:9 }}>
              <span style={{ color:"#94A3B8" }}>{f.name}</span>
              <span style={{ color:f.color }}>{(f.imp*100).toFixed(1)}%</span>
            </div>
            <div style={{ height:4, background:"#1E2D4A", borderRadius:2 }}>
              <div style={{ height:4, width:`${f.imp*100}%`, background:f.color, borderRadius:2 }} />
            </div>
          </div>
        ))}
        <div style={{ marginTop:14, display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, fontSize:9 }}>
          {[["Train Samples","8,000"],["Test Split","80/20"],["Override Threshold","score ≥ 0.70"],["Validation","K-Fold CV"]].map(([k,v]) => (
            <div key={k}><div style={{ color:"#475569" }}>{k}</div><div style={{ color:"#E2E8F0", fontWeight:600 }}>{v}</div></div>
          ))}
        </div>
      </div>
    </div>
  );
}